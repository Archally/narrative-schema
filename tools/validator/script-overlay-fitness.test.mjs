// @ts-check
// Portable 1.8.6 script-overlay fitness suite: schema-to-inventory parity, 34 x 5 = 170 generated
// cases, nested selector & error/warning edge cases, and frozen legacy example non-regression.

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import { schemaVersionFinding } from './core/suite-releases.mjs';
import { loadNarrativeSchemaRegistry, resolveDefaultSchemasDir, validateNarrative } from './index.mjs';
import {
  ALL_OVERLAY_FIELDS,
  LEGACY_OVERLAY_FIELDS,
  OVERLAY_FIELDS,
  OVERLAY_KINDS,
  checkRecordOverlays,
  matchAppearanceOverlayItem,
  matchObjectEffectOverlayItem,
  readOverlayFieldValue,
  recordOverlayKind,
  recordTitleKind,
} from './core/record-titles.mjs';
import {
  resolveLocalizedEndingField,
  resolveLocalizedNestedNote,
  resolveLocalizedNestedNotes,
  resolveLocalizedRecordField,
  resolveLocalizedRecordList,
} from './core/wave1-checks.mjs';
import { extractNarrativeOccurrences } from './core/occurrences.mjs';
import { readNarrativeSource } from './core/reader.mjs';
import { suppressConditionalWrapper } from './core/story-time.mjs';
import {
  ONE_PIXEL_PNG_BASE64,
  buildModelWithFieldOverlay,
  buildModelWithIneligibleFieldOverlay,
  buildOverlayBaseModel,
  buildPublicOverlayExample,
  buildScriptOverlayFitnessCases,
  cloneData,
  publicExampleCases,
  readPublicOverlayExample,
} from './script-overlay-fitness.cases.mjs';

const VALIDATOR_DIR = path.dirname(fileURLToPath(import.meta.url));
const SCHEMAS_DIR = resolveDefaultSchemasDir(VALIDATOR_DIR);
const MONOREPO_LAYOUT = path.basename(SCHEMAS_DIR) === 'schema';
const EXAMPLES_DIR = path.resolve(SCHEMAS_DIR, MONOREPO_LAYOUT ? '../examples' : '../../examples');
const ONE_PIXEL_PNG = Buffer.from(ONE_PIXEL_PNG_BASE64, 'base64');

/**
 * Write a synthetic model map to a temporary directory and run the standalone portable validator.
 *
 * @param {import('node:test').TestContext} context
 * @param {Record<string, Record<string, unknown>>} files
 */
function validateModel(context, files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'narrative-sol-186-'));
  context.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [relPath, doc] of Object.entries(files)) {
    const full = path.join(dir, relPath);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, YAML.stringify(doc), 'utf8');
  }
  const pngPath = path.join(dir, 'media', 'harbour.png');
  fs.mkdirSync(path.dirname(pngPath), { recursive: true });
  fs.writeFileSync(pngPath, ONE_PIXEL_PNG);
  return validateNarrative({ modelPath: dir, schemasPath: SCHEMAS_DIR });
}

/**
 * Resolve one field from a plain model map through the shared pure resolver functions.
 *
 * @param {Record<string, Record<string, unknown>>} files
 * @param {import('./core/record-titles.mjs').OverlayFieldSpec} spec
 * @param {import('./script-overlay-fitness.cases.mjs').OverlayFieldFixture} fixture
 * @param {'pl-PL' | 'en-US'} language
 */
function resolveFieldOnModel(files, spec, fixture, language) {
  const scriptFile = language === 'pl-PL' ? 'delivery/script.pl-PL.yaml' : undefined;
  const scriptDoc = scriptFile ? files[scriptFile] : undefined;
  const options = {
    ...(scriptFile ? { scriptLanguage: 'pl-PL', scriptFile } : {}),
    authoringLanguage: 'en-US',
    canonicalFile: fixture.canonicalFile,
    canonicalPath: fixture.canonicalPath,
  };

  if (spec.branch === 'ending_labels') {
    const scenesDoc = files['orchestration/scenes.yaml'];
    const endings = /** @type {Record<string, unknown>[]} */ (
      /** @type {Record<string, unknown>} */ (scenesDoc.graph).endings
    );
    const canonicalValue = endings[fixture.canonicalIndex]?.outcome_summary;
    return resolveLocalizedEndingField(fixture.targetId, 'outcome_summary', canonicalValue, scriptDoc, options);
  }

  const canonicalDoc = files[fixture.canonicalFile];
  const canonicalCollection = /** @type {Record<string, unknown>[]} */ (
    readOverlayFieldValue(canonicalDoc, fixture.canonicalCollection)
  );
  const baseRecord = canonicalCollection[fixture.canonicalIndex];
  const canonicalRecord = fixture.nestedCollection !== undefined
    ? (/** @type {Record<string, unknown>[]} */ (baseRecord?.[fixture.nestedCollection])?.[fixture.nestedIndex ?? 0])
    : baseRecord;

  if (spec.shape === 'list') {
    return resolveLocalizedRecordList(
      fixture.targetId,
      spec.path,
      canonicalRecord?.[spec.path],
      scriptDoc,
      options,
    );
  }

  if (spec.shape === 'nested') {
    const canonicalItems = Array.isArray(canonicalRecord?.[spec.containerPath])
      ? /** @type {unknown[]} */ (canonicalRecord[spec.containerPath])
      : [];
    return resolveLocalizedNestedNote(
      fixture.targetId,
      spec.path,
      canonicalItems,
      fixture.itemIndex ?? 0,
      scriptDoc,
      {
        ...(scriptFile ? { scriptLanguage: 'pl-PL', scriptFile } : {}),
        authoringLanguage: 'en-US',
        canonicalFile: fixture.canonicalFile,
        canonicalRecordPath: `${fixture.canonicalCollection}[${fixture.canonicalIndex}]`,
      },
    );
  }

  return resolveLocalizedRecordField(
    fixture.targetId,
    spec.path,
    readOverlayFieldValue(canonicalRecord, spec.path),
    scriptDoc,
    options,
  );
}

test('portable fitness cases module stays workspace-independent and free of em dashes', () => {
  const casesSource = fs.readFileSync(path.join(VALIDATOR_DIR, 'script-overlay-fitness.cases.mjs'), 'utf8');
  assert.doesNotMatch(casesSource, /\bfrom\s+['"]node:/);
  assert.doesNotMatch(casesSource, /\bfrom\s+['"]@archally\//);
  assert.doesNotMatch(casesSource, /\u2014/);
  const recordTitlesSource = fs.readFileSync(path.join(VALIDATOR_DIR, 'core', 'record-titles.mjs'), 'utf8');
  assert.doesNotMatch(recordTitlesSource, /\u2014/);
});

test('OVERLAY_FIELDS and LEGACY_OVERLAY_FIELDS match narrative.script.schema.yaml exactly', () => {
  const scriptSchemaPath = path.join(SCHEMAS_DIR, 'delivery', 'narrative.script.schema.yaml');
  const scriptSchema = YAML.parse(fs.readFileSync(scriptSchemaPath, 'utf8'));
  const defs = scriptSchema.$defs;
  const allOfBranches = scriptSchema.properties.script.properties.record_overlays.items.allOf;

  assert.equal(OVERLAY_KINDS.size, 13);
  assert.equal(OVERLAY_KINDS.get('AQ'), 'question');
  assert.equal(OVERLAY_KINDS.get('SCE'), 'scenic_element');
  assert.equal(OVERLAY_KINDS.get('TR'), 'transition');
  assert.equal(recordOverlayKind('AQ001'), 'question');
  assert.equal(recordOverlayKind('CRL001'), 'character_relation');
  assert.equal(recordOverlayKind('PRM001'), 'dramatic_promise');
  assert.equal(recordOverlayKind('SCE001'), 'scenic_element');
  assert.equal(recordOverlayKind('TR001'), 'transition');
  assert.equal(recordOverlayKind('SC001'), 'scene');
  assert.equal(recordOverlayKind('G001'), undefined);
  assert.equal(recordTitleKind('AQ001'), undefined);
  assert.equal(recordTitleKind('G001'), 'goal');
  assert.equal(recordTitleKind('SC001'), 'scene');
  assert.equal(recordTitleKind('SCE001'), 'scenic_element');

  assert.equal(allOfBranches.length, 13);

  /** @type {Array<{ prefix: string, kind: string, branch: string, path: string, shape: string, requiredKeySelectors: string[], optionalKeySelectors: string[] }>} */
  const schemaPaths = [];

  for (const branch of allOfBranches) {
    const pattern = branch.if.properties.target_ref.pattern;
    const prefixMatch = /^\^([A-Z]+)\[0-9\]\{3\}\$$/.exec(pattern);
    assert.ok(prefixMatch, `Expected prefix pattern, got ${pattern}`);
    const prefix = prefixMatch[1];
    const kind = OVERLAY_KINDS.get(prefix);
    assert.ok(kind, `Prefix ${prefix} must exist in OVERLAY_KINDS`);

    const refName = branch.then.$ref.replace(/^#\/\$defs\//, '');
    const def = defs[refName];
    assert.ok(def, `Missing $defs.${refName}`);
    assert.equal(def.additionalProperties, false, `${refName} must be closed`);
    assert.equal(def.minProperties, 2, `${refName} must require target_ref + at least one field`);

    for (const [propName, propSchema] of Object.entries(def.properties)) {
      if (propName === 'target_ref') continue;
      // Record titles/names/labels/terms/statements stay out of record_overlays.
      assert.ok(
        !['title', 'name', 'label', 'term', 'statement'].includes(propName),
        `Forbidden title property ${propName} leaked into ${refName}`,
      );

      if (propSchema.$ref === '#/$defs/overlay_text') {
        schemaPaths.push({
          prefix,
          kind,
          branch: 'record_overlays',
          path: propName,
          shape: 'text',
          requiredKeySelectors: [],
          optionalKeySelectors: [],
        });
      } else if (propSchema.$ref === '#/$defs/overlay_list') {
        schemaPaths.push({
          prefix,
          kind,
          branch: 'record_overlays',
          path: propName,
          shape: 'list',
          requiredKeySelectors: [],
          optionalKeySelectors: [],
        });
      } else if (propSchema.type === 'object') {
        for (const [childName, childSchema] of Object.entries(propSchema.properties)) {
          assert.equal(childSchema.$ref, '#/$defs/overlay_text');
          schemaPaths.push({
            prefix,
            kind,
            branch: 'record_overlays',
            path: `${propName}.${childName}`,
            shape: 'text',
            requiredKeySelectors: [],
            optionalKeySelectors: [],
          });
        }
      } else if (propSchema.type === 'array' && propSchema.items?.type === 'object') {
        const itemProps = Object.keys(propSchema.items.properties);
        const itemRequired = propSchema.items.required ?? [];
        const noteProp = itemProps.find((name) => propSchema.items.properties[name].$ref === '#/$defs/overlay_text');
        assert.ok(noteProp, `Expected overlay_text leaf in ${refName}.${propName}`);
        const requiredKeys = itemRequired.filter((name) => name !== noteProp);
        const optionalKeys = itemProps.filter((name) => name !== noteProp && !requiredKeys.includes(name));
        schemaPaths.push({
          prefix,
          kind,
          branch: 'record_overlays',
          path: `${propName}[].${noteProp}`,
          shape: 'nested',
          requiredKeySelectors: requiredKeys,
          optionalKeySelectors: optionalKeys,
        });
      } else {
        assert.fail(`Unhandled schema property shape for ${refName}.${propName}`);
      }
    }
  }

  // Ending outcome_summary lives in script.ending_labels[] with required ending_code and text.
  const endingLabelsItems = scriptSchema.properties.script.properties.ending_labels.items;
  assert.deepEqual(endingLabelsItems.required, ['ending_code', 'text']);
  assert.ok(endingLabelsItems.properties.outcome_summary, 'ending_labels must admit outcome_summary');
  schemaPaths.push({
    prefix: 'ending',
    kind: 'ending',
    branch: 'ending_labels',
    path: 'outcome_summary',
    shape: 'text',
    requiredKeySelectors: ['ending_code'],
    optionalKeySelectors: [],
  });

  // Inventory counts: 37 approved + 3 legacy = 40 total.
  assert.equal(OVERLAY_FIELDS.length, 37);
  assert.equal(LEGACY_OVERLAY_FIELDS.length, 3);
  assert.equal(ALL_OVERLAY_FIELDS.length, 40);

  // Explicit legacy path check for idea and legacy summaries vs the 6 newly eligible summary kinds.
  assert.deepEqual(
    LEGACY_OVERLAY_FIELDS.map((spec) => `${spec.prefix}:${spec.path}`),
    ['SC:idea', 'CHR:summary', 'EVT:summary'],
  );
  assert.deepEqual(
    OVERLAY_FIELDS.filter((spec) => spec.path === 'summary').map((spec) => spec.prefix),
    ['LOC', 'OBJ', 'CLM', 'C', 'A', 'SCE'],
  );

  // Exact structural equality between schemaPaths and ALL_OVERLAY_FIELDS.
  const normalize = (rows) =>
    rows
      .map((row) => ({
        prefix: row.prefix,
        kind: row.kind,
        branch: row.branch,
        path: row.path,
        shape: row.shape,
        requiredKeySelectors: [...row.requiredKeySelectors],
        optionalKeySelectors: [...row.optionalKeySelectors],
      }))
      .sort((a, b) => `${a.prefix}:${a.path}`.localeCompare(`${b.prefix}:${b.path}`));

  assert.deepEqual(normalize(ALL_OVERLAY_FIELDS), normalize(schemaPaths));
});

test('occurrence extractor maps all 13 overlay prefixes (including AQ -> question, SCE -> scenic_element, and TR -> transition) cleanly', (t) => {
  const files = buildOverlayBaseModel({
    includeScenicElement: true,
    includeTransitionFeedback: true,
    plOverlays: [
      { target_ref: 'SC001', tension_basis: 'P1' },
      { target_ref: 'CHR001', stakes: 'P2' },
      { target_ref: 'EVT001', summary: 'P3' },
      { target_ref: 'CRL001', tension: 'P4' },
      { target_ref: 'PRM001', basis: 'P5' },
      { target_ref: 'LOC001', summary: 'P6' },
      { target_ref: 'OBJ001', summary: 'P7' },
      { target_ref: 'CLM001', summary: 'P8' },
      { target_ref: 'C001', definition: 'P9' },
      { target_ref: 'A001', summary: 'P10' },
      { target_ref: 'AQ001', question: 'P11' },
      { target_ref: 'SCE001', summary: 'P12' },
      { target_ref: 'TR001', feedback: 'P13' },
    ],
  });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'narrative-sol-occ-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [relPath, doc] of Object.entries(files)) {
    const full = path.join(dir, relPath);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, YAML.stringify(doc), 'utf8');
  }
  const source = readNarrativeSource(dir);
  const occurrences = extractNarrativeOccurrences(source);
  const overlayRefs = occurrences.references.filter((ref) => ref.relationType === 'script_overlays_record');
  assert.equal(overlayRefs.length, 13);
  for (const ref of overlayRefs) {
    const expectedKind = recordOverlayKind(ref.targetId);
    const matchingEntities = occurrences.entityOccurrences.filter(
      (occ) => occ.id === ref.targetId && occ.entityType === expectedKind,
    );
    assert.equal(matchingEntities.length, 1, `${ref.targetId} must resolve to 1 ${expectedKind} entity`);
  }
  const aqEntity = occurrences.entityOccurrences.find((occ) => occ.id === 'AQ001');
  assert.equal(aqEntity?.entityType, 'question');
  const sceEntity = occurrences.entityOccurrences.find((occ) => occ.id === 'SCE001');
  assert.equal(sceEntity?.entityType, 'scenic_element');
  assert.equal(sceEntity?.parentId, 'LOC001');
});

test('37 x 5 = 185 generated script-overlay fitness cases execute with 0 skipped', (t) => {
  const cases = buildScriptOverlayFitnessCases();
  assert.equal(cases.length, 185);

  let executed = 0;
  let m1MatchedFields = 0;

  for (const testCase of cases) {
    const { spec, fixture, caseKind } = testCase;

    if (caseKind === 'legal_shape') {
      const files = buildModelWithFieldOverlay(fixture, spec);
      const report = validateModel(t, files);
      assert.equal(report.valid, true, `${testCase.name} failed: ${JSON.stringify(report.findings)}`);
      assert.equal(report.findings.length, 0, `${testCase.name} unexpected findings: ${JSON.stringify(report.findings)}`);
      executed += 1;
      continue;
    }

    if (caseKind === 'ineligible_rejection') {
      const files = buildModelWithIneligibleFieldOverlay(fixture);
      const report = validateModel(t, files);
      assert.equal(report.valid, false, `${testCase.name} must be rejected by schema`);
      const schemaErrors = report.findings.filter((f) => f.layer === 'schema' && f.severity === 'error');
      assert.ok(schemaErrors.length >= 1, `${testCase.name} must emit at least one schema error`);
      assert.ok(
        schemaErrors.every((f) => !f.message.includes('must match "then" schema')),
        `${testCase.name} leaked conditional wrapper error: ${JSON.stringify(schemaErrors)}`,
      );
      executed += 1;
      continue;
    }

    if (caseKind === 'polish_and_english_provenance') {
      const files = buildModelWithFieldOverlay(fixture, spec);
      const polish = resolveFieldOnModel(files, spec, fixture, 'pl-PL');
      assert.deepEqual(polish, {
        value: fixture.polishValue,
        source: 'script',
        language: 'pl-PL',
        file: 'delivery/script.pl-PL.yaml',
        path: fixture.expectedScriptPath,
      }, `${testCase.name} Polish resolution mismatch`);

      const english = resolveFieldOnModel(files, spec, fixture, 'en-US');
      assert.deepEqual(english, {
        value: fixture.authoredValue,
        source: 'canonical',
        language: 'en-US',
        file: fixture.canonicalFile,
        path: fixture.canonicalPath,
      }, `${testCase.name} English resolution mismatch`);

      m1MatchedFields += 1;
      executed += 1;
      continue;
    }

    if (caseKind === 'authored_fallback_when_omitted') {
      const files = buildOverlayBaseModel({
        ...(fixture.includeScenicElement ? { includeScenicElement: true } : {}),
        ...(fixture.includeTransitionFeedback ? { includeTransitionFeedback: true } : {}),
        ...(fixture.includeEventBasis ? { includeEventBasis: true } : {}),
      });
      const fallback = resolveFieldOnModel(files, spec, fixture, 'pl-PL');
      assert.deepEqual(fallback, {
        value: fixture.authoredValue,
        source: 'canonical',
        language: 'en-US',
        file: fixture.canonicalFile,
        path: fixture.canonicalPath,
      }, `${testCase.name} omitted fallback mismatch`);
      executed += 1;
      continue;
    }

    if (caseKind === 'missing_authored_warning') {
      const files = buildModelWithFieldOverlay(fixture, spec);
      fixture.removeAuthoredField(files);

      if (fixture.requiredCanonicalLeaf) {
        // Full validation preserves the structural schema error on the canonical record.
        const fullReport = validateModel(t, files);
        assert.equal(fullReport.valid, false, `${testCase.name} full validation must keep schema error`);
        assert.ok(
          fullReport.findings.some((f) => f.layer === 'schema' && f.file === fixture.canonicalFile),
          `${testCase.name} must preserve canonical schema error`,
        );

        // Isolate the missing-leaf warning directly at the semantic helper with a resolved target.
        const canonicalCollection = /** @type {Record<string, unknown>[]} */ (
          files[fixture.canonicalFile][fixture.canonicalCollection]
        );
        const targetRecord = canonicalCollection[fixture.canonicalIndex];
        const helperFindings = checkRecordOverlays(
          {
            entityOccurrences: [
              { id: fixture.targetId, entityType: spec.kind, data: targetRecord },
            ],
            references: [
              {
                relationType: 'script_overlays_record',
                targetId: fixture.targetId,
                pointerLabel: 'delivery.scripts[1]',
                location: {
                  file: 'delivery/script.pl-PL.yaml',
                  path: 'script.record_overlays[0].target_ref',
                },
              },
            ],
          },
          [
            {
              label: 'delivery.scripts[1]',
              file: 'delivery/script.pl-PL.yaml',
              language: 'pl-PL',
              doc: files['delivery/script.pl-PL.yaml'],
            },
          ],
          files['orchestration/scenes.yaml'],
        );
        const warnings = helperFindings.filter((f) => f.code === 'script_overlay_field_not_authored');
        assert.equal(warnings.length, 1, `${testCase.name} helper must emit 1 missing-authored warning`);
        assert.equal(warnings[0].severity, 'warning');
        assert.equal(warnings[0].path, fixture.expectedScriptPath);
      } else {
        const report = validateModel(t, files);
        assert.equal(report.valid, true, `${testCase.name} warning must not fail validation: ${JSON.stringify(report.findings)}`);
        const warnings = report.findings.filter((f) => f.code === 'script_overlay_field_not_authored');
        assert.equal(warnings.length, 1, `${testCase.name} must emit 1 warning, got ${JSON.stringify(report.findings)}`);
        assert.equal(warnings[0].severity, 'warning');
        assert.equal(warnings[0].file, 'delivery/script.pl-PL.yaml');
        assert.equal(warnings[0].path, fixture.expectedScriptPath);
      }
      executed += 1;
      continue;
    }

    assert.fail(`Unexpected caseKind ${caseKind}`);
  }

  assert.equal(executed, 185, 'All 185 generated fitness cases must execute');
  assert.equal(m1MatchedFields, 37, 'All 37 approved fields must match M1 resolution checks');
});

test('cross-field rules: duplicates, dangling/wrong-kind refs, blank/empty shapes, and story-time wrapper suppression', (t) => {
  // 1. Duplicate record overlay target.
  const dupModel = buildOverlayBaseModel({
    plOverlays: [
      { target_ref: 'CHR001', stakes: 'Pierwsza stawka.' },
      { target_ref: 'CHR001', flaw: 'Druga próba.' },
    ],
  });
  const dupReport = validateModel(t, dupModel);
  assert.equal(dupReport.valid, false);
  assert.ok(dupReport.findings.some((f) => f.code === 'script_duplicate_record_overlay' && f.severity === 'error'));

  // 2. Dangling targets across old (CHR999) and new (AQ999) prefixes.
  const danglingModel = buildOverlayBaseModel({
    plOverlays: [
      { target_ref: 'CHR999', stakes: 'Nieistniejąca postać.' },
      { target_ref: 'AQ999', question: 'Nieistniejące pytanie?' },
    ],
  });
  const danglingReport = validateModel(t, danglingModel);
  assert.equal(danglingReport.valid, false);
  const missingRefs = danglingReport.findings.filter((f) => f.code === 'missing_reference' && f.severity === 'error');
  assert.equal(missingRefs.length, 2);
  assert.ok(missingRefs.some((f) => f.message.includes('CHR999') && f.message.includes('(character)')));
  assert.ok(missingRefs.some((f) => f.message.includes('AQ999') && f.message.includes('(question)')));

  // 3. Invalid reference kind (semantic helper when entity ID carries mismatched entityType).
  const wrongKindFindings = checkRecordOverlays({
    entityOccurrences: [{ id: 'AQ001', entityType: 'scene', data: { id: 'AQ001' } }],
    references: [
      {
        relationType: 'script_overlays_record',
        targetId: 'AQ001',
        pointerLabel: 'delivery.scripts[1]',
        location: { file: 'delivery/script.pl-PL.yaml', path: 'script.record_overlays[0].target_ref' },
      },
    ],
  });
  assert.equal(wrongKindFindings.length, 1);
  assert.equal(wrongKindFindings[0].code, 'invalid_reference_kind');
  assert.equal(wrongKindFindings[0].severity, 'error');

  // 4. Schema rejections: blank text, empty list, blank list item, target-only entry, empty arc.
  /** @type {Array<[string, Record<string, unknown>]>} */
  const invalidOverlayCases = [
    ['blank text', { target_ref: 'CHR001', stakes: '   ' }],
    ['empty list', { target_ref: 'CHR001', traits: [] }],
    ['blank list item', { target_ref: 'CHR001', traits: ['dobra', '   '] }],
    ['target-only entry', { target_ref: 'CHR001' }],
    ['empty nested container', { target_ref: 'CHR001', arc: {} }],
  ];
  for (const [label, overlay] of invalidOverlayCases) {
    const report = validateModel(t, buildOverlayBaseModel({ plOverlays: [overlay] }));
    assert.equal(report.valid, false, `${label} must fail schema validation`);
    assert.ok(
      report.findings.some((f) => f.layer === 'schema' && f.severity === 'error'),
      `${label} must report a schema error`,
    );
  }

  // 5. story-time.mjs suppresses both legacy items/if and new items/allOf/0..11/if wrappers.
  assert.equal(
    suppressConditionalWrapper(
      { keyword: 'if', schemaPath: '#/properties/script/properties/record_overlays/items/if', params: { failingKeyword: 'then' } },
      'urn:narrative:script:1.0.0',
    ),
    true,
  );
  for (let i = 0; i <= 11; i += 1) {
    assert.equal(
      suppressConditionalWrapper(
        {
          keyword: 'if',
          schemaPath: `#/properties/script/properties/record_overlays/items/allOf/${i}/if`,
          params: { failingKeyword: 'then' },
        },
        'urn:narrative:script:1.0.0',
      ),
      true,
    );
  }
});

test('nested selectors: reordered transitions, partial disambiguation, competing duplicates, siblings, and helper-level ambiguity', (t) => {
  // 1. Reordered on_transitions ['TR002', 'TR001'] matches canonical ['TR001', 'TR002'] while preserving untouched siblings.
  const reorderedModel = buildOverlayBaseModel({
    plOverlays: [
      {
        target_ref: 'CHR001',
        appearances: [
          { scene: 'SC002', on_transitions: ['TR002', 'TR001'], note: 'Polska notatka po przestawieniu przejść.' },
        ],
      },
    ],
  });
  const reorderedReport = validateModel(t, reorderedModel);
  assert.equal(reorderedReport.valid, true, JSON.stringify(reorderedReport.findings));
  assert.equal(reorderedReport.findings.length, 0);

  const chr001 = /** @type {Record<string, unknown>[]} */ (reorderedModel['knowledge/storyworld.yaml'].characters)[0];
  const notes = resolveLocalizedNestedNotes(
    'CHR001',
    'appearances[].note',
    /** @type {unknown[]} */ (chr001.appearances),
    reorderedModel['delivery/script.pl-PL.yaml'],
    {
      scriptLanguage: 'pl-PL',
      scriptFile: 'delivery/script.pl-PL.yaml',
      authoringLanguage: 'en-US',
      canonicalFile: 'knowledge/storyworld.yaml',
      canonicalRecordPath: 'characters[0]',
    },
  );
  assert.deepEqual(notes, [
    {
      value: 'Authored opening appearance note.',
      source: 'canonical',
      language: 'en-US',
      file: 'knowledge/storyworld.yaml',
      path: 'characters[0].appearances[0].note',
    },
    {
      value: 'Polska notatka po przestawieniu przejść.',
      source: 'script',
      language: 'pl-PL',
      file: 'delivery/script.pl-PL.yaml',
      path: 'script.record_overlays[0].appearances[0].note',
    },
    {
      value: 'Authored sibling appearance note.',
      source: 'canonical',
      language: 'en-US',
      file: 'knowledge/storyworld.yaml',
      path: 'characters[0].appearances[2].note',
    },
  ]);

  // 2. Multiple object_effects: ambiguous without participant, uniquely disambiguated by `from` or `to`, unmatched with wrong `by`.
  const ambiguousEffectModel = buildOverlayBaseModel({
    plOverlays: [
      {
        target_ref: 'EVT001',
        object_effects: [{ object: 'OBJ001', action: 'transfer', note: 'Niejednoznaczna notatka.' }],
      },
    ],
  });
  const ambiguousEffectReport = validateModel(t, ambiguousEffectModel);
  assert.equal(ambiguousEffectReport.valid, false);
  const ambFindings = ambiguousEffectReport.findings.filter((f) => f.code === 'script_overlay_item_ambiguous');
  assert.equal(ambFindings.length, 1);
  assert.equal(ambFindings[0].severity, 'error');
  assert.equal(ambFindings[0].path, 'script.record_overlays[0].object_effects[0]');

  const partialDisambigModel = buildOverlayBaseModel({
    plOverlays: [
      {
        target_ref: 'EVT001',
        object_effects: [
          { object: 'OBJ001', action: 'transfer', to: 'CHR003', note: 'Polska notatka drugiego przekazania.' },
        ],
      },
    ],
  });
  const partialReport = validateModel(t, partialDisambigModel);
  assert.equal(partialReport.valid, true, JSON.stringify(partialReport.findings));
  const evt001 = /** @type {Record<string, unknown>[]} */ (partialDisambigModel['knowledge/storyworld.yaml'].story_events)[0];
  const effectNotes = resolveLocalizedNestedNotes(
    'EVT001',
    'object_effects[].note',
    /** @type {unknown[]} */ (evt001.object_effects),
    partialDisambigModel['delivery/script.pl-PL.yaml'],
    {
      scriptLanguage: 'pl-PL',
      scriptFile: 'delivery/script.pl-PL.yaml',
      authoringLanguage: 'en-US',
      canonicalFile: 'knowledge/storyworld.yaml',
      canonicalRecordPath: 'story_events[0]',
    },
  );
  assert.equal(effectNotes[0].source, 'canonical');
  assert.equal(effectNotes[0].value, 'Authored first transfer note.');
  assert.equal(effectNotes[1].source, 'script');
  assert.equal(effectNotes[1].value, 'Polska notatka drugiego przekazania.');
  assert.equal(effectNotes[1].path, 'script.record_overlays[0].object_effects[0].note');

  // 3. Unmatched selectors for both appearances (SC099) and object_effects (wrong participant `by`).
  const unmatchedModel = buildOverlayBaseModel({
    plOverlays: [
      { target_ref: 'CHR001', appearances: [{ scene: 'SC099', note: 'Nieznana scena.' }] },
      { target_ref: 'EVT001', object_effects: [{ object: 'OBJ001', action: 'transfer', by: 'CHR001', note: 'Zły uczestnik.' }] },
    ],
  });
  const unmatchedReport = validateModel(t, unmatchedModel);
  assert.equal(unmatchedReport.valid, false);
  const unmatched = unmatchedReport.findings.filter((f) => f.code === 'script_overlay_item_unmatched' && f.severity === 'error');
  assert.deepEqual(
    unmatched.map((f) => f.path).sort(),
    ['script.record_overlays[0].appearances[0]', 'script.record_overlays[1].object_effects[0]'],
  );

  // 4. Duplicate nested selectors resolving to the same canonical item -> script_overlay_item_ambiguous AND no silent overwrite!
  const competingModel = buildOverlayBaseModel({
    plOverlays: [
      {
        target_ref: 'CHR001',
        appearances: [
          { scene: 'SC002', on_transitions: ['TR001', 'TR002'], note: 'Pierwsze tłumaczenie.' },
          { scene: 'SC002', on_transitions: ['TR002', 'TR001'], note: 'Konkurujące tłumaczenie.' },
        ],
      },
      {
        target_ref: 'EVT001',
        object_effects: [
          { object: 'OBJ001', action: 'transfer', from: 'CHR001', note: 'Pierwsza wersja.' },
          { object: 'OBJ001', action: 'transfer', to: 'CHR002', note: 'Konkurująca wersja.' },
        ],
      },
    ],
  });
  const competingReport = validateModel(t, competingModel);
  assert.equal(competingReport.valid, false);
  const competingFindings = competingReport.findings.filter((f) => f.code === 'script_overlay_item_ambiguous' && f.severity === 'error');
  assert.deepEqual(
    competingFindings.map((f) => f.path).sort(),
    ['script.record_overlays[0].appearances[1]', 'script.record_overlays[1].object_effects[1]'],
  );
  // Competing overlay entries must not silently overwrite one another; resolver falls back to authored note.
  const competingAppNote = resolveLocalizedNestedNote(
    'CHR001',
    'appearances[].note',
    /** @type {unknown[]} */ (chr001.appearances),
    1,
    competingModel['delivery/script.pl-PL.yaml'],
    { scriptLanguage: 'pl-PL', scriptFile: 'delivery/script.pl-PL.yaml', authoringLanguage: 'en-US' },
  );
  assert.equal(competingAppNote.source, 'canonical');
  assert.equal(competingAppNote.value, 'Authored branch appearance note.');

  const competingEffectNote = resolveLocalizedNestedNote(
    'EVT001',
    'object_effects[].note',
    /** @type {unknown[]} */ (evt001.object_effects),
    0,
    competingModel['delivery/script.pl-PL.yaml'],
    { scriptLanguage: 'pl-PL', scriptFile: 'delivery/script.pl-PL.yaml', authoringLanguage: 'en-US' },
  );
  assert.equal(competingEffectNote.source, 'canonical');
  assert.equal(competingEffectNote.value, 'Authored first transfer note.');

  // 5. Helper-level impossible ambiguous canonical state (two unqualified canonical appearances on SC001).
  const dupCanonicalAppearances = [
    { scene: 'SC001', presence: 'on_screen', note: 'First canonical.' },
    { scene: 'SC001', presence: 'heard', note: 'Second canonical.' },
  ];
  assert.deepEqual(matchAppearanceOverlayItem(dupCanonicalAppearances, { scene: 'SC001' }), [0, 1]);
  const helperAmb = checkRecordOverlays(
    {
      entityOccurrences: [
        { id: 'CHR001', entityType: 'character', data: { id: 'CHR001', appearances: dupCanonicalAppearances } },
      ],
      references: [
        {
          relationType: 'script_overlays_record',
          targetId: 'CHR001',
          pointerLabel: 'delivery.scripts[1]',
          location: { file: 'delivery/script.pl-PL.yaml', path: 'script.record_overlays[0].target_ref' },
        },
      ],
    },
    [
      {
        label: 'delivery.scripts[1]',
        file: 'delivery/script.pl-PL.yaml',
        language: 'pl-PL',
        doc: {
          script: {
            record_overlays: [{ target_ref: 'CHR001', appearances: [{ scene: 'SC001', note: 'Polska notatka.' }] }],
          },
        },
      },
    ],
  );
  assert.ok(helperAmb.some((f) => f.code === 'script_overlay_item_ambiguous' && f.severity === 'error'));
  assert.deepEqual(
    matchObjectEffectOverlayItem(
      [
        { object: 'OBJ001', action: 'use', by: 'CHR001' },
        { object: 'OBJ001', action: 'use', by: 'CHR002' },
      ],
      { object: 'OBJ001', action: 'use' },
    ),
    [0, 1],
  );

  // 6. Invalid transition IDs and duplicate transition entries fail to match at runtime.
  const singleTransitionAppearances = [
    { scene: 'SC002', on_transitions: ['TR001'], note: 'Authored single-transition note.' },
    { scene: 'SC002', on_transitions: ['TR001', 'TR002'], note: 'Authored two-transition note.' },
  ];
  assert.deepEqual(
    matchAppearanceOverlayItem(singleTransitionAppearances, { scene: 'SC002', on_transitions: ['TR001', 'TR001'] }),
    [],
  );
  assert.deepEqual(
    matchAppearanceOverlayItem(singleTransitionAppearances, { scene: 'SC002', on_transitions: ['BAD'] }),
    [],
  );
  assert.deepEqual(
    matchAppearanceOverlayItem(singleTransitionAppearances, { scene: 'SC002', on_transitions: ['TR01'] }),
    [],
  );
  assert.deepEqual(
    matchAppearanceOverlayItem(singleTransitionAppearances, { scene: 'SC002', on_transitions: ['SC001'] }),
    [],
  );
  assert.deepEqual(
    matchAppearanceOverlayItem(singleTransitionAppearances, { scene: 'SC002', on_transitions: ['TR001', 'TR9999'] }),
    [],
  );
  assert.deepEqual(
    matchAppearanceOverlayItem(singleTransitionAppearances, { scene: 'SC002', on_transitions: ['TR002', 'TR001'] }),
    [1],
  );
  const duplicateTransitionScript = {
    voice: { language: 'pl-PL' },
    script: {
      record_overlays: [
        {
          target_ref: 'CHR001',
          appearances: [
            { scene: 'SC002', on_transitions: ['TR001', 'TR001'], note: 'Zduplikowane przejście.' },
            { scene: 'SC002', on_transitions: ['BAD'], note: 'Niepoprawne przejście.' },
          ],
        },
      ],
    },
  };
  assert.deepEqual(
    resolveLocalizedNestedNote('CHR001', 'appearances[].note', singleTransitionAppearances, 0, duplicateTransitionScript, {
      scriptLanguage: 'pl-PL',
      scriptFile: 'delivery/script.pl-PL.yaml',
      authoringLanguage: 'en-US',
      canonicalFile: 'knowledge/storyworld.yaml',
      canonicalRecordPath: 'characters[0]',
    }),
    {
      value: 'Authored single-transition note.',
      source: 'canonical',
      language: 'en-US',
      file: 'knowledge/storyworld.yaml',
      path: 'characters[0].appearances[0].note',
    },
  );
});

test('readPublicOverlayExample preserves exact indexed canonical fallback paths for nested notes', () => {
  const readExampleDocs = (relDir) => {
    const root = path.join(EXAMPLES_DIR, relDir);
    /** @type {Record<string, Record<string, unknown>>} */
    const docs = {};
    /** @param {string} dir */
    const walk = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.name.startsWith('.') || entry.name === 'build') continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(full);
        } else if (entry.isFile() && /\.ya?ml$/i.test(entry.name)) {
          const rel = path.relative(root, full).split(path.sep).join('/');
          docs[rel] = YAML.parse(fs.readFileSync(full, 'utf8'));
        }
      }
    };
    walk(root);
    return docs;
  };

  // Little Red Riding Hood: Mother (CHR003) appearance note fallback -> characters[2].appearances[2].note
  const lrrhDocs = readExampleDocs('little-red-riding-hood');
  const lrrhFallbackDocs = cloneData(lrrhDocs);
  const lrrhPlScript = /** @type {{ script: { record_overlays: Array<Record<string, unknown>> } }} */ (
    lrrhFallbackDocs['delivery/script.pl-PL.yaml']
  );
  lrrhPlScript.script.record_overlays = lrrhPlScript.script.record_overlays.filter((row) => row.target_ref !== 'CHR003');
  const motherFallback = readPublicOverlayExample(
    lrrhFallbackDocs,
    'knowledge/storyworld.yaml',
    'characters',
    'CHR003',
    'appearances[].note',
  );
  assert.ok(Array.isArray(motherFallback.resolved));
  assert.deepEqual(motherFallback.resolved[2], {
    value: 'The girl recalls her mother’s warning.',
    source: 'canonical',
    language: 'en-US',
    file: 'knowledge/storyworld.yaml',
    path: 'characters[2].appearances[2].note',
  });

  // Scalar and list paths keep explicit canonicalPath in readPublicOverlayExample.
  const stakesFallback = readPublicOverlayExample(
    lrrhFallbackDocs,
    'knowledge/storyworld.yaml',
    'characters',
    'CHR003',
    'stakes',
  );
  assert.ok(!Array.isArray(stakesFallback.resolved));
  assert.equal(stakesFallback.resolved.path, 'characters[2].stakes');

  if (!MONOREPO_LAYOUT) {
    return;
  }

  // MFS Wave 1 object-effect fixture: EVT003 object_effects[].note fallback -> story_events[2].object_effects[0].note
  const wave1Docs = readExampleDocs('mfs-wave-1/wave1');
  const effectFixture = publicExampleCases.find((entry) => entry.name === 'object-effect-note');
  assert.ok(effectFixture);
  const { files: effectFiles } = buildPublicOverlayExample(wave1Docs, effectFixture);
  const effectLocalized = readPublicOverlayExample(
    effectFiles,
    'knowledge/storyworld.yaml',
    'story_events',
    'EVT003',
    'object_effects[].note',
  );
  assert.ok(Array.isArray(effectLocalized.resolved));
  assert.equal(effectLocalized.resolved[0].source, 'script');
  assert.equal(effectLocalized.resolved[0].language, 'pl-PL');

  const effectFallbackDocs = cloneData(effectFiles);
  const effectPlScript = /** @type {{ script: { record_overlays: Array<Record<string, unknown>> } }} */ (
    effectFallbackDocs['delivery/script.pl-PL.yaml']
  );
  effectPlScript.script.record_overlays = effectPlScript.script.record_overlays.filter(
    (row) => row.target_ref !== 'EVT003',
  );
  const effectFallback = readPublicOverlayExample(
    effectFallbackDocs,
    'knowledge/storyworld.yaml',
    'story_events',
    'EVT003',
    'object_effects[].note',
  );
  assert.ok(Array.isArray(effectFallback.resolved));
  assert.deepEqual(effectFallback.resolved[0], {
    value: 'Julian hands the override key to Nora inside the relay hut.',
    source: 'canonical',
    language: 'en-US',
    file: 'knowledge/storyworld.yaml',
    path: 'story_events[2].object_effects[0].note',
  });
});

test('legacy idea/summary missing-authored warnings, absent values, and ending label preservation', (t) => {
  // 1. Legacy SC.idea, CHR.summary, EVT.summary warn when target does not author them.
  const files = buildOverlayBaseModel({
    plOverlays: [
      { target_ref: 'SC001', idea: 'Polski pomysł sceny.' },
      { target_ref: 'CHR001', summary: 'Polski opis postaci.' },
      { target_ref: 'EVT001', summary: 'Polski opis zdarzenia.' },
    ],
  });
  delete /** @type {Record<string, unknown>[]} */ (files['orchestration/scenes.yaml'].scenes)[0].idea;
  delete /** @type {Record<string, unknown>[]} */ (files['knowledge/storyworld.yaml'].characters)[0].summary;
  delete /** @type {Record<string, unknown>[]} */ (files['knowledge/storyworld.yaml'].story_events)[0].summary;
  const report = validateModel(t, files);
  assert.equal(report.valid, true);
  assert.deepEqual(
    report.findings
      .filter((f) => f.code === 'script_overlay_field_not_authored' && f.severity === 'warning')
      .map((f) => f.path)
      .sort(),
    [
      'script.record_overlays[0].idea',
      'script.record_overlays[1].summary',
      'script.record_overlays[2].summary',
    ],
  );

  // 2. Absent values across scalar, list, nested, and ending lookups.
  assert.deepEqual(resolveLocalizedRecordField('CHR001', 'stakes', undefined, undefined), {
    value: null, source: 'absent', language: null, file: null, path: null,
  });
  assert.deepEqual(resolveLocalizedRecordList('CHR001', 'traits', [], undefined), {
    value: null, source: 'absent', language: null, file: null, path: null,
  });
  assert.deepEqual(resolveLocalizedNestedNote('CHR001', 'appearances[].note', [{ scene: 'SC001' }], 0, undefined), {
    value: null, source: 'absent', language: null, file: null, path: null,
  });
  assert.deepEqual(resolveLocalizedEndingField('relit', 'outcome_summary', undefined, undefined), {
    value: null, source: 'absent', language: null, file: null, path: null,
  });

  // 3. Ending label text preservation when outcome_summary is omitted vs supplied.
  const endingOnlyLabelScript = {
    voice: { language: 'pl-PL' },
    script: { ending_labels: [{ ending_code: 'relit', text: 'Latarnia znów świeci' }] },
  };
  assert.deepEqual(
    resolveLocalizedEndingField('relit', 'label', 'Harbour relit', endingOnlyLabelScript, {
      scriptFile: 'delivery/script.pl-PL.yaml',
      authoringLanguage: 'en-US',
      canonicalFile: 'orchestration/scenes.yaml',
      canonicalPath: 'graph.endings[0].label',
    }),
    {
      value: 'Latarnia znów świeci',
      source: 'script',
      language: 'pl-PL',
      file: 'delivery/script.pl-PL.yaml',
      path: 'script.ending_labels[0].text',
    },
  );
  assert.deepEqual(
    resolveLocalizedEndingField('relit', 'outcome_summary', 'Authored relit outcome summary.', endingOnlyLabelScript, {
      scriptFile: 'delivery/script.pl-PL.yaml',
      authoringLanguage: 'en-US',
      canonicalFile: 'orchestration/scenes.yaml',
      canonicalPath: 'graph.endings[0].outcome_summary',
    }),
    {
      value: 'Authored relit outcome summary.',
      source: 'canonical',
      language: 'en-US',
      file: 'orchestration/scenes.yaml',
      path: 'graph.endings[0].outcome_summary',
    },
  );
});

test('frozen legacy title/idea/summary resolutions remain byte-identical on the example fixtures', () => {
  const frozen = [
    {
      name: 'little-red-riding-hood',
      dir: path.join(EXAMPLES_DIR, 'little-red-riding-hood'),
      total: 116,
      scriptHits: 116,
      canonicalHits: 0,
      absentHits: 0,
      sha256: '05d9f94220ceaf88725a9b53b7e7a7b3b776fa756ec8b03a9cf57b5a2752392b',
    },
    {
      name: 'lighthouse-fork-talk',
      dir: path.join(EXAMPLES_DIR, 'lighthouse-fork-talk'),
      total: 56,
      scriptHits: 30,
      canonicalHits: 4,
      absentHits: 22,
      sha256: '71a809e03a9c134cb9ab01cea789f06456d7cc5c767b3af2915437f566c23796',
    },
  ];
  if (MONOREPO_LAYOUT) {
    frozen.push({
      name: 'mfs-wave-1/wave1',
      dir: path.join(EXAMPLES_DIR, 'mfs-wave-1', 'wave1'),
      total: 22,
      scriptHits: 7,
      canonicalHits: 15,
      absentHits: 0,
      sha256: '6b0b3d89ef4cc92287f86649d6d7492247c1f9048e6fd232bff22ddbfb49e605',
    });
  }

  const { releaseVersion } = loadNarrativeSchemaRegistry(SCHEMAS_DIR);
  assert.ok(typeof releaseVersion === 'string', 'Loaded schema release');
  for (const expected of frozen) {
    // Verify each unchanged fixture also passes portable validation.
    const validation = validateNarrative({ modelPath: expected.dir, schemasPath: SCHEMAS_DIR });
    assert.equal(validation.valid, true, `${expected.name} validation failed`);
    const manifest = YAML.parse(fs.readFileSync(path.join(expected.dir, 'narrative.yaml'), 'utf8'));
    const releaseFinding = schemaVersionFinding(manifest, 'narrative.yaml', releaseVersion);
    assert.deepEqual(validation.findings, releaseFinding ? [releaseFinding] : []);

    const intent = YAML.parse(fs.readFileSync(path.join(expected.dir, 'intent/intent.yaml'), 'utf8'));
    const authoringLanguage = intent.constraints?.language ?? 'en-US';
    const scenes = YAML.parse(fs.readFileSync(path.join(expected.dir, 'orchestration/scenes.yaml'), 'utf8'));
    const swPath = path.join(expected.dir, 'knowledge/storyworld.yaml');
    const storyworld = fs.existsSync(swPath) ? YAML.parse(fs.readFileSync(swPath, 'utf8')) : {};
    const plFile = 'delivery/script.pl-PL.yaml';
    const plScript = YAML.parse(fs.readFileSync(path.join(expected.dir, plFile), 'utf8'));

    const records = [];
    (scenes.scenes ?? []).forEach((s, i) => {
      records.push({ id: s.id, field: 'title', val: s.title, file: 'orchestration/scenes.yaml', path: `scenes[${i}].title` });
      records.push({ id: s.id, field: 'idea', val: s.idea, file: 'orchestration/scenes.yaml', path: `scenes[${i}].idea` });
    });
    (storyworld.characters ?? []).forEach((c, i) => {
      records.push({ id: c.id, field: 'title', val: c.name, file: 'knowledge/storyworld.yaml', path: `characters[${i}].name` });
      records.push({ id: c.id, field: 'summary', val: c.summary, file: 'knowledge/storyworld.yaml', path: `characters[${i}].summary` });
    });
    (storyworld.story_events ?? []).forEach((e, i) => {
      records.push({ id: e.id, field: 'title', val: e.title, file: 'knowledge/storyworld.yaml', path: `story_events[${i}].title` });
      records.push({ id: e.id, field: 'summary', val: e.summary, file: 'knowledge/storyworld.yaml', path: `story_events[${i}].summary` });
    });

    const rows = records.map((r) => ({
      id: r.id,
      field: r.field,
      pl: resolveLocalizedRecordField(r.id, r.field, r.val, plScript, {
        scriptLanguage: 'pl-PL',
        scriptFile: plFile,
        authoringLanguage,
        canonicalFile: r.file,
        canonicalPath: r.path,
      }),
      en: resolveLocalizedRecordField(r.id, r.field, r.val, undefined, {
        authoringLanguage,
        canonicalFile: r.file,
        canonicalPath: r.path,
      }),
    }));

    const digest = crypto.createHash('sha256').update(JSON.stringify(rows)).digest('hex');
    assert.equal(rows.length, expected.total, `${expected.name} row count`);
    assert.equal(rows.filter((r) => r.pl.source === 'script').length, expected.scriptHits, `${expected.name} scriptHits`);
    assert.equal(rows.filter((r) => r.pl.source === 'canonical').length, expected.canonicalHits, `${expected.name} canonicalHits`);
    assert.equal(rows.filter((r) => r.pl.source === 'absent').length, expected.absentHits, `${expected.name} absentHits`);
    assert.equal(digest, expected.sha256, `${expected.name} legacy title/idea/summary digest drifted`);
  }
});
