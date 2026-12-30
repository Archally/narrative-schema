// @ts-check
// Conformance and unit tests for Narrative schema validation, occurrence extraction,
// route/arc evaluation, pacing projections, playback timing, localization, grouping, and covers.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import { resolveDefaultSchemasDir, validateNarrative } from './index.mjs';
import { loadNarrativeSchemaRegistry, formatAjvErrors } from './core/native-schema.mjs';
import { extractNarrativeOccurrences } from './core/occurrences.mjs';
import { readNarrativeSource } from './core/reader.mjs';
import {
  TENSION_LEVEL_LABELS,
  checkWave1Static,
  evaluateCharacterArcs,
  evaluateDramaticPromises,
  evaluatePlaybackTiming,
  groupDeliveryVariants,
  isPlaybackMediaCallbackCurrent,
  projectPlotThreads,
  projectSceneTension,
  resolveLocalizedRecordField,
  resolveScenePictures,
  selectVariantInGroup,
} from './core/wave1-checks.mjs';

const VALIDATOR_DIR = path.dirname(fileURLToPath(import.meta.url));
const CORE_DIR = path.join(VALIDATOR_DIR, 'core');
const SCHEMAS_DIR = resolveDefaultSchemasDir(VALIDATOR_DIR);

const BROWSER_SAFE_CORE_FILES = [
  'wave1-checks.mjs',
  'record-titles.mjs',
  'occurrences.mjs',
  'story-time.mjs',
  'graph-pictures.mjs',
  'deck-bindings.mjs',
  'route-scope.mjs',
  'route-places.mjs',
  'validation-190.mjs',
];

/**
 * @param {string} root
 * @param {string} relPath
 * @param {string} content
 */
function put(root, relPath, content) {
  const full = path.join(root, relPath);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, 'utf8');
}

/**
 * @param {import('node:test').TestContext} context
 * @param {{ withGraph?: boolean, withScreenplay?: boolean, withStoryworld?: boolean, withAssets?: boolean, withScripts?: string[] }} [options]
 */
function createWave1Fixture(context, options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'narrative-wave1-'));
  context.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const withGraph = Boolean(options.withGraph);
  const scripts = options.withScripts ?? ['en-US', 'pl-PL'];

  /** @type {Record<string, unknown>} */
  const planes = {
    intent: { folder: 'intent', intent: 'intent/intent.yaml' },
    knowledge: {
      folder: 'knowledge',
      concepts: 'knowledge/concepts.yaml',
      claims: 'knowledge/claims.yaml',
      evidence: 'knowledge/evidence.yaml',
      assets: 'knowledge/assets.yaml',
      ...(options.withStoryworld !== false ? { storyworld: 'knowledge/storyworld.yaml' } : {}),
    },
    orchestration: {
      folder: 'orchestration',
      scenes: 'orchestration/scenes.yaml',
      ...(options.withScreenplay ? { screenplay: 'orchestration/screenplay.yaml' } : {}),
    },
    delivery: {
      folder: 'delivery',
      variants: 'delivery/variants.yaml',
      ...(scripts.length === 1 ? { script: `delivery/script.${scripts[0]}.yaml` } : {}),
      ...(scripts.length > 1 ? { scripts: scripts.map((lang) => `delivery/script.${lang}.yaml`) } : {}),
    },
    assurance: { folder: 'assurance', qa: 'assurance/qa.yaml' },
  };

  put(dir, 'narrative.yaml', YAML.stringify({
    version: '1.0.0',
    id: 'N001',
    name: 'Story Conformance Fixture',
    planes,
  }));

  put(dir, 'intent/intent.yaml', YAML.stringify({
    version: '1.0.0',
    topic_statement: 'Verify Narrative rules.',
    audience: { level: 'intermediate' },
    constraints: { format: 'lecture', duration_minutes: 5, language: 'en-US' },
    north_star: { statement: 'Deterministic narrative checks.' },
    goals: [{ id: 'G001', statement: 'Understand deterministic narrative checks.', priority: 'must' }],
  }));

  put(dir, 'knowledge/concepts.yaml', YAML.stringify({
    version: '1.0.0',
    concepts: [{ id: 'C001', term: 'Promise', definition: 'An expectation raised for later resolution.' }],
  }));

  put(dir, 'knowledge/claims.yaml', YAML.stringify({
    version: '1.0.0',
    claims: [{
      id: 'CLM001',
      title: 'Models preserve route continuity.',
      strength: 'moderate',
      supports_goals: ['G001'],
      key_terms: ['C001'],
      evidence_refs: ['E001'],
    }],
  }));

  put(dir, 'knowledge/evidence.yaml', YAML.stringify({
    version: '1.0.0',
    evidence: [{
      id: 'E001',
      title: 'Synthetic continuity benchmark',
      kind: 'benchmark',
      citation: 'Synthetic story fixture',
      backs_claims: ['CLM001'],
    }],
  }));

  put(dir, 'knowledge/assets.yaml', YAML.stringify({
    version: '1.0.0',
    assets: [
      {
        id: 'A001',
        title: 'Cover diagram',
        kind: 'example',
        illustrates: { concepts: ['C001'] },
        deck_picture: { uri: 'media/cover.svg', alt: 'Cover visual' },
      },
      {
        id: 'A002',
        title: 'Linked scene diagram',
        kind: 'example',
        illustrates: { concepts: ['C001'] },
        used_in_scenes: ['SC001'],
        media: { source: { file: 'media/linked.png' }, alt: 'Linked visual' },
      },
    ],
  }));

  put(dir, 'media/cover.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>\n');
  put(dir, 'media/linked.png', 'png-placeholder\n');

  if (options.withStoryworld !== false) {
    put(dir, 'knowledge/storyworld.yaml', YAML.stringify({
      version: '1.0.0',
      characters: [{
        id: 'CHR001',
        name: 'Elena',
        summary: 'Maintainer investigating the incident.',
        appearances: [
          { scene: 'SC001', presence: 'on_screen' },
          { scene: 'SC002', presence: 'on_screen' },
          { scene: 'SC003', presence: 'on_screen' },
          { scene: 'SC004', presence: 'on_screen' },
        ],
        arc: {
          start_state: 'Assumes logs suffice.',
          end_state: 'Trusts verified traces.',
          buildup_event_refs: ['EVT001'],
          turn_event_ref: 'EVT002',
        },
      }],
      story_events: [
        {
          id: 'EVT001',
          title: 'Initial clue',
          summary: 'Elena spots a discrepancy in the queue.',
          occurs_in: 'SC002',
        },
        {
          id: 'EVT002',
          title: 'Root cause turn',
          summary: 'Elena adopts route-level checks.',
          occurs_in: 'SC003',
        },
      ],
    }));
  }

  /** @type {Record<string, unknown>} */
  const scenesDoc = {
    version: withGraph ? '1.1.0' : '1.0.0',
    narrative_arc: 'problem_solution',
    dramatic_promises: [{
      id: 'PRM001',
      prompt: 'Will the hidden queue cause an outage?',
      opened_in_scene_ref: 'SC001',
      expectation: 'answer',
      closed_in_scene_refs: ['SC004'],
    }],
    plot_threads: [{
      id: 'THD001',
      label: 'Queue diagnostics',
      scene_refs: ['SC002', 'SC004'],
    }],
    scenes: [
      {
        id: 'SC001',
        title: 'Opening',
        idea: 'The service stalls under retry traffic.',
        role: 'hook',
        timebox: { target: 1 },
        supports_goals: ['G001'],
        covers: { concepts: ['C001'], claims: ['CLM001'] },
        tension_level: 1,
        cover_asset: 'A001',
      },
      {
        id: 'SC002',
        title: 'Inspection',
        role: 'setup',
        timebox: { target: 1 },
        covers: {},
      },
      {
        id: 'SC003',
        title: 'Turn',
        role: 'turn',
        timebox: { target: 1 },
        covers: {},
        tension_level: 5,
      },
      {
        id: 'SC004',
        title: 'Resolution',
        role: 'close',
        timebox: { target: 1 },
        covers: {},
      },
    ],
  };

  if (withGraph) {
    scenesDoc.graph = {
      entry: 'SC001',
      endings: [{ scene_id: 'SC004', code: 'resolved', label: 'Resolved' }],
      transitions: [
        { id: 'TR001', from: 'SC001', to: 'SC002', kind: 'default', label: 'Inspect' },
        { id: 'TR002', from: 'SC002', to: 'SC003', kind: 'default', label: 'Pivot' },
        { id: 'TR003', from: 'SC003', to: 'SC004', kind: 'default', label: 'Close' },
      ],
      paths: [{ id: 'PTH001', name: 'Main path', transitions: ['TR001', 'TR002', 'TR003'] }],
      main_path: 'PTH001',
    };
  }
  put(dir, 'orchestration/scenes.yaml', YAML.stringify(scenesDoc));

  if (options.withScreenplay) {
    put(dir, 'orchestration/screenplay.yaml', YAML.stringify({
      version: '1.0.0',
      scenes: [{
        scene_ref: 'SC001',
        segments: [
          { id: 'SEG001', duration_seconds: 2, blocks: [{ id: 'SB001', kind: 'action' }] },
          { id: 'SEG002', duration_seconds: 3, blocks: [{ id: 'SB002', kind: 'action' }] },
        ],
      }],
    }));
  }

  for (const lang of scripts) {
    put(dir, `delivery/script.${lang}.yaml`, YAML.stringify({
      version: '1.0.0',
      generation: { status: 'draft' },
      voice: { language: lang },
      script: {
        scenes: [],
        record_titles: [{ target_ref: 'EVT001', title: `Event (${lang})` }],
        record_overlays: [{ target_ref: 'SC001', idea: `Scene idea (${lang})` }],
      },
    }));
  }

  put(dir, 'delivery/variants.yaml', YAML.stringify({
    version: '1.0.0',
    variants: [
      {
        id: 'DLV001',
        name: 'English cut',
        language: 'en-US',
        sequence_group: 'main',
        ...(withGraph ? { path_ref: 'PTH001' } : {}),
        scene_selection: { scene_ids: ['SC001', 'SC002', 'SC003', 'SC004'] },
      },
      {
        id: 'DLV002',
        name: 'Polish cut',
        language: 'pl-PL',
        sequence_group: 'main',
        ...(withGraph ? { path_ref: 'PTH001' } : {}),
        scene_selection: { scene_ids: ['SC001', 'SC002', 'SC003', 'SC004'] },
      },
    ],
  }));

  put(dir, 'assurance/qa.yaml', YAML.stringify({
    version: '1.0.0',
    qa: [{
      id: 'AQ001',
      question: 'Are promises checked?',
      category: 'clarification',
      relevant_scenes: ['SC001'],
      short_answer: 'Yes.',
    }],
  }));

  return dir;
}

/**
 * @param {string} dir
 * @param {string} relPath
 * @param {(doc: Record<string, any>) => void} mutator
 */
function editYaml(dir, relPath, mutator) {
  const full = path.join(dir, relPath);
  const doc = YAML.parse(fs.readFileSync(full, 'utf8'));
  mutator(doc);
  fs.writeFileSync(full, YAML.stringify(doc), 'utf8');
}

test('browser-safe core helpers contain zero node:*, @archally/*, or tsx imports and zero em dashes', () => {
  for (const fileName of BROWSER_SAFE_CORE_FILES) {
    const filePath = path.join(CORE_DIR, fileName);
    const content = fs.readFileSync(filePath, 'utf8');
    assert.equal(content.includes('\u2014'), false, `${fileName} must not contain em dashes`);
    const importLines = content.split('\n').filter((line) => /^\s*import\s/.test(line));
    for (const line of importLines) {
      assert.doesNotMatch(line, /node:|@archally\/|tsx/, `Browser-safe module ${fileName} has disallowed import: ${line}`);
    }
  }
  const wave1Decl = fs.readFileSync(path.join(CORE_DIR, 'wave1-checks.d.mts'), 'utf8');
  assert.equal(wave1Decl.includes('\u2014'), false);
});

test('multipleOfPrecision: 6 is scoped to metamodel >= 1.8.2 (accepts full 0.001..86400 ms grid including 86399.911, rejects off-grid fractions, uses strict precision through 1.8.1)', (context) => {
  const canonicalRegistry = loadNarrativeSchemaRegistry(SCHEMAS_DIR);
  /** @type {Array<[string, (dur: unknown) => Record<string, unknown>]>} */
  const durationTargets = [
    [
      'urn:narrative:scenes:1.0.0',
      (dur) => ({
        version: '1.0.0',
        narrative_arc: 'problem_solution',
        timing: 'untimed',
        scenes: [{ id: 'SC001', title: 'S1', role: 'hook', covers: {}, duration_seconds: dur }],
      }),
    ],
    [
      'urn:narrative:scenes:1.1.0',
      (dur) => ({
        version: '1.1.0',
        narrative_arc: 'problem_solution',
        timing: 'untimed',
        scenes: [{ id: 'SC001', title: 'S1', role: 'hook', covers: {}, duration_seconds: dur }],
        graph: { entry: 'SC001', endings: [{ scene_id: 'SC001', code: 'end', label: 'End' }], transitions: [] },
      }),
    ],
    [
      'urn:narrative:screenplay:1.0.0',
      (dur) => ({
        version: '1.0.0',
        scenes: [{ scene_ref: 'SC001', segments: [{ id: 'SEG001', duration_seconds: dur }] }],
      }),
    ],
  ];
  for (const [urn, docFactory] of durationTargets) {
    const validate = canonicalRegistry.getValidator(/** @type {string} */ (urn));
    assert.ok(validate);
    const pointerPrefix = urn === 'urn:narrative:screenplay:1.0.0'
      ? '/scenes/0/segments/0/duration_seconds'
      : '/scenes/0/duration_seconds';

    for (const validDuration of [0.001, 1.001, 43200.123, 86399.911, 86399.999, 86400]) {
      const ok = validate(docFactory(validDuration));
      assert.equal(ok, true, `${String(urn)} should accept ${validDuration}`);
    }
    for (const invalidDuration of [0, -1, 0.0001, 0.0005, 1.0001, 86399.9111, 86399.9115, 86400.001, '3']) {
      const ok = validate(docFactory(invalidDuration));
      assert.equal(ok, false, `${String(urn)} should reject ${JSON.stringify(invalidDuration)}`);
      const formatted = formatAjvErrors(validate.errors, /** @type {string} */ (urn));
      assert.ok(formatted.some((err) => err.instancePath === pointerPrefix));
    }
  }

  // Non-finite YAML scalars (e.g., .inf, .nan) fail strict validation.
  const scenesValidate = canonicalRegistry.getValidator('urn:narrative:scenes:1.0.0');
  const parsedInf = YAML.parse('version: "1.0.0"\nnarrative_arc: problem_solution\ntiming: untimed\nscenes:\n  - id: SC001\n    title: S1\n    role: hook\n    covers: {}\n    duration_seconds: .inf\n');
  assert.equal(scenesValidate(parsedInf), false);

  // Prerelease semver >= 1.8.2 receives millisecond precision; <= 1.8.1 uses strict precision.
  const prereleaseSchemaDir = fs.mkdtempSync(path.join(os.tmpdir(), 'narrative-schema-182rc-'));
  context.after(() => fs.rmSync(prereleaseSchemaDir, { recursive: true, force: true }));
  fs.cpSync(SCHEMAS_DIR, prereleaseSchemaDir, { recursive: true });
  editYaml(prereleaseSchemaDir, 'narrative.metamodel.schema.yaml', (doc) => {
    doc['x-gdsm'].version = '1.8.2-rc.1';
  });
  const prereleaseRegistry = loadNarrativeSchemaRegistry(prereleaseSchemaDir);
  const prereleaseScenes = prereleaseRegistry.getValidator('urn:narrative:scenes:1.0.0');
  assert.equal(prereleaseScenes({
    version: '1.0.0',
    narrative_arc: 'problem_solution',
    timing: 'untimed',
    scenes: [{ id: 'SC001', title: 'S1', role: 'hook', covers: {}, duration_seconds: 86399.911 }],
  }), true);

  // Scoped check: a schema bundle with x-gdsm.version "1.8.1" does NOT receive multipleOfPrecision: 6.
  const olderSchemaDir = fs.mkdtempSync(path.join(os.tmpdir(), 'narrative-schema-181-'));
  context.after(() => fs.rmSync(olderSchemaDir, { recursive: true, force: true }));
  fs.cpSync(SCHEMAS_DIR, olderSchemaDir, { recursive: true });
  editYaml(olderSchemaDir, 'narrative.metamodel.schema.yaml', (doc) => {
    doc['x-gdsm'].version = '1.8.1';
  });
  const olderRegistry = loadNarrativeSchemaRegistry(olderSchemaDir);
  const olderScenes = olderRegistry.getValidator('urn:narrative:scenes:1.0.0');
  assert.equal(olderScenes({
    version: '1.0.0',
    narrative_arc: 'problem_solution',
    timing: 'untimed',
    scenes: [{ id: 'SC001', title: 'S1', role: 'hook', covers: {}, duration_seconds: 1.001 }],
  }), false);

  // Tension scale on S and G: 1..5 pass; 0, 6, 2.5, "3" fail at /scenes/0/tension_level.
  for (const urn of ['urn:narrative:scenes:1.0.0', 'urn:narrative:scenes:1.1.0']) {
    const v = canonicalRegistry.getValidator(urn);
    const makeDoc = (/** @type {unknown} */ level) => ({
      version: urn.endsWith('1.1.0') ? '1.1.0' : '1.0.0',
      narrative_arc: 'problem_solution',
      timing: 'untimed',
      scenes: [{ id: 'SC001', title: 'S1', role: 'hook', covers: {}, tension_level: level }],
      ...(urn.endsWith('1.1.0')
        ? { graph: { entry: 'SC001', endings: [{ scene_id: 'SC001', code: 'end', label: 'End' }], transitions: [] } }
        : {}),
    });
    for (const valid of [1, 2, 3, 4, 5]) {
      assert.equal(v(makeDoc(valid)), true, `${urn} accepts tension ${valid}`);
    }
    for (const invalid of [0, 6, 2.5, '3']) {
      assert.equal(v(makeDoc(invalid)), false, `${urn} rejects tension ${JSON.stringify(invalid)}`);
      const errs = formatAjvErrors(v.errors, urn);
      assert.ok(errs.some((err) => err.instancePath === '/scenes/0/tension_level'));
    }
  }
});

test('conditional wrapper suppression, schema shapes, dependentSchemas, and title/overlay constraints', (context) => {
  const registry = loadNarrativeSchemaRegistry(SCHEMAS_DIR);

  // null materialized on omitted optional parent fields fails; complete omission passes.
  const cleanLinear = createWave1Fixture(context, { withGraph: false, withScreenplay: true });
  assert.equal(validateNarrative({ modelPath: cleanLinear, schemasPath: SCHEMAS_DIR }).exit_code, 0);
  const cleanGraph = createWave1Fixture(context, { withGraph: true, withScreenplay: true });
  assert.equal(validateNarrative({ modelPath: cleanGraph, schemasPath: SCHEMAS_DIR }).exit_code, 0);

  for (const [urn, doc, badPointer] of [
    [
      'urn:narrative:scenes:1.0.0',
      { version: '1.0.0', narrative_arc: 'problem_solution', dramatic_promises: null, scenes: [{ id: 'SC001', title: 'S1', role: 'hook', timebox: { target: 1 }, covers: {} }] },
      '/dramatic_promises',
    ],
    [
      'urn:narrative:scenes:1.1.0',
      { version: '1.1.0', narrative_arc: 'problem_solution', plot_threads: null, scenes: [{ id: 'SC001', title: 'S1', role: 'hook', timebox: { target: 1 }, covers: {}, cover_asset: null }], graph: { entry: 'SC001', endings: [{ scene_id: 'SC001', code: 'e', label: 'E' }], transitions: [] } },
      '/plot_threads',
    ],
  ]) {
    const v = registry.getValidator(/** @type {string} */ (urn));
    assert.equal(v(doc), false);
    const errs = formatAjvErrors(v.errors, /** @type {string} */ (urn));
    assert.ok(errs.some((err) => err.instancePath === badPointer));
  }

  // dramatic_promises conditional errors suppress `if` wrapper noise on both S and G.
  for (const urn of ['urn:narrative:scenes:1.0.0', 'urn:narrative:scenes:1.1.0']) {
    const v = registry.getValidator(urn);
    const extra = urn.endsWith('1.1.0')
      ? { version: '1.1.0', graph: { entry: 'SC001', endings: [{ scene_id: 'SC001', code: 'e', label: 'End' }], transitions: [] } }
      : { version: '1.0.0' };
    assert.equal(v({
      ...extra,
      narrative_arc: 'problem_solution',
      timing: 'untimed',
      dramatic_promises: [{ id: 'PRM001', prompt: 'Open?', opened_in_scene_ref: 'SC001', expectation: 'answer' }],
      scenes: [{ id: 'SC001', title: 'S1', role: 'hook', covers: {} }],
    }), false);
    assert.deepEqual(
      formatAjvErrors(v.errors, urn).map((e) => e.instancePath),
      ['/dramatic_promises/0'],
    );

    assert.equal(v({
      ...extra,
      narrative_arc: 'problem_solution',
      timing: 'untimed',
      dramatic_promises: [{
        id: 'PRM001',
        prompt: 'Stay open?',
        opened_in_scene_ref: 'SC001',
        expectation: 'deliberately_open',
        closed_in_scene_refs: ['SC001'],
      }],
      scenes: [{ id: 'SC001', title: 'S1', role: 'hook', covers: {} }],
    }), false);
    assert.deepEqual(
      formatAjvErrors(v.errors, urn).map((e) => e.instancePath),
      ['/dramatic_promises/0/closed_in_scene_refs'],
    );
  }

  // record_overlays conditional rules suppress `if` noise; all 11 title prefixes pass; malformed fail.
  const scriptV = registry.getValidator('urn:narrative:script:1.0.0');
  const baseScript = { version: '1.0.0', generation: { status: 'draft' }, voice: { language: 'pl-PL' } };
  assert.equal(scriptV({
    ...baseScript,
    script: {
      record_titles: [
        'SC001', 'CLM001', 'E001', 'G001', 'CHR001', 'LOC001', 'TR001', 'PTH001', 'PKT001', 'SEG001', 'EVT001',
      ].map((targetRef) => ({ target_ref: targetRef, title: `Label ${targetRef}` })),
      record_overlays: [
        { target_ref: 'SC001', idea: 'Scena' },
        { target_ref: 'CHR001', summary: 'Bohaterka' },
        { target_ref: 'EVT001', summary: 'Zdarzenie' },
      ],
    },
  }), true);

  assert.equal(scriptV({
    ...baseScript,
    script: { record_overlays: [{ target_ref: 'SC001' }] },
  }), false);
  assert.deepEqual(formatAjvErrors(scriptV.errors, 'urn:narrative:script:1.0.0').map((e) => e.instancePath), ['/script/record_overlays/0']);

  assert.equal(scriptV({
    ...baseScript,
    script: { record_overlays: [{ target_ref: 'SC001', idea: 'Ok', summary: 'Forbidden' }] },
  }), false);
  assert.deepEqual(formatAjvErrors(scriptV.errors, 'urn:narrative:script:1.0.0').map((e) => e.instancePath), ['/script/record_overlays/0']);

  assert.equal(scriptV({
    ...baseScript,
    script: { record_overlays: [{ target_ref: 'EVT001', summary: 'Ok', idea: 'Forbidden' }] },
  }), false);
  assert.deepEqual(formatAjvErrors(scriptV.errors, 'urn:narrative:script:1.0.0').map((e) => e.instancePath), ['/script/record_overlays/0']);

  // Direct 1.8.6 JSON-Schema contract table: new target kinds, legacy-field omission, cross-kind
  // rejection, empty record_overlays rejection, and required ending_labels[].text.
  const scriptOverlayContractCases = [
    {
      label: 'admits all 8 new target kinds and omits legacy idea/summary on SC/CHR/EVT',
      valid: true,
      script: {
        record_overlays: [
          { target_ref: 'SC001', tension_basis: 'Podstawa napięcia bez pola idea.' },
          { target_ref: 'CHR001', stakes: 'Stawka bez pola summary.', traits: ['ciekawa'] },
          {
            target_ref: 'EVT001',
            object_effects: [{ object: 'OBJ001', action: 'transfer', note: 'Notatka bez summary.' }],
          },
          { target_ref: 'CRL001', tension: 'Napięcie relacji.', basis: 'Podstawa relacji.' },
          { target_ref: 'PRM001', basis: 'Podstawa obietnicy.' },
          { target_ref: 'LOC001', summary: 'Opis miejsca.' },
          { target_ref: 'OBJ001', summary: 'Opis przedmiotu.' },
          { target_ref: 'CLM001', summary: 'Opis tezy.', counterpoints: ['Kontrargument.'] },
          { target_ref: 'C001', definition: 'Definicja pojęcia.', misconceptions: ['Błędne rozumienie.'] },
          { target_ref: 'A001', summary: 'Opis materiału.', deck_picture: { alt: 'Opis obrazu.' } },
          { target_ref: 'AQ001', question: 'Pytanie?', short_answer: 'Krótka odpowiedź.' },
        ],
        ending_labels: [{ ending_code: 'relit', text: 'Latarnia świeci', outcome_summary: 'Port ma światło.' }],
      },
    },
    {
      label: 'rejects cross-kind field on CRL (summary belongs to LOC/OBJ/CLM/C/A)',
      valid: false,
      script: { record_overlays: [{ target_ref: 'CRL001', summary: 'Błędne pole.' }] },
    },
    {
      label: 'rejects cross-kind field on PRM (tension belongs to CRL)',
      valid: false,
      script: { record_overlays: [{ target_ref: 'PRM001', tension: 'Błędne pole.' }] },
    },
    {
      label: 'rejects cross-kind field on AQ (summary not allowed on question)',
      valid: false,
      script: { record_overlays: [{ target_ref: 'AQ001', summary: 'Błędne pole.' }] },
    },
    {
      label: 'rejects title field inside record_overlays',
      valid: false,
      script: { record_overlays: [{ target_ref: 'C001', term: 'Zabroniony tytuł.' }] },
    },
    {
      label: 'rejects empty record_overlays array (minItems: 1)',
      valid: false,
      script: { record_overlays: [] },
    },
    {
      label: 'rejects ending_labels entry with outcome_summary when required text is missing',
      valid: false,
      script: { ending_labels: [{ ending_code: 'relit', outcome_summary: 'Brak pola text.' }] },
    },
    {
      label: 'rejects blank ending_labels[].outcome_summary',
      valid: false,
      script: { ending_labels: [{ ending_code: 'relit', text: 'Latarnia świeci', outcome_summary: '   ' }] },
    },
  ];
  for (const contractCase of scriptOverlayContractCases) {
    assert.equal(
      scriptV({ ...baseScript, script: contractCase.script }),
      contractCase.valid,
      contractCase.label,
    );
    if (!contractCase.valid) {
      const formatted = formatAjvErrors(scriptV.errors, 'urn:narrative:script:1.0.0');
      assert.ok(formatted.length >= 1, `${contractCase.label}: expected formatted schema error`);
      assert.ok(
        formatted.every((entry) => !entry.message.includes('must match "then" schema')),
        `${contractCase.label}: leaked conditional wrapper error`,
      );
    }
  }

  assert.equal(scriptV({
    ...baseScript,
    script: { record_titles: [
      { target_ref: 'THD001', title: 'Wątek' }, { target_ref: 'PRM001', title: 'Obietnica' },
      { target_ref: 'C001', title: 'Pojęcie' }, { target_ref: 'A001', title: 'Materiał' },
      { target_ref: 'MBD001', title: 'Tablica' }, { target_ref: 'OBJ001', title: 'Przedmiot' },
    ] },
  }), true);

  // An infographic's title is worded in script.infographics, so a record title cannot name it.
  assert.equal(scriptV({
    ...baseScript,
    script: { record_titles: [{ target_ref: 'IG001', title: 'Disallowed' }] },
  }), false);
  assert.deepEqual(formatAjvErrors(scriptV.errors, 'urn:narrative:script:1.0.0').map((e) => e.instancePath), ['/script/record_titles/0/target_ref']);

  // arc, plot_threads, dramatic_promises required/additional/array/scalar constraints.
  const storyworldV = registry.getValidator('urn:narrative:storyworld:1.0.0');
  assert.equal(storyworldV({
    version: '1.0.0',
    characters: [{
      id: 'CHR001',
      name: 'Elena',
      arc: { start_state: '   ', end_state: 'After', buildup_event_refs: ['EVT001'], turn_event_ref: 'EVT002', bogus: true },
    }],
  }), false);
  const arcErrs = formatAjvErrors(storyworldV.errors, 'urn:narrative:storyworld:1.0.0').map((e) => e.instancePath);
  assert.ok(arcErrs.includes('/characters/0/arc'));
  assert.ok(arcErrs.includes('/characters/0/arc/start_state'));

  assert.equal(storyworldV({
    version: '1.0.0',
    characters: [{
      id: 'CHR001',
      name: 'Elena',
      arc: { start_state: 'Before', end_state: 'After', buildup_event_refs: ['EVT001', 'EVT001'], turn_event_ref: 'EVT002' },
    }],
  }), false);
  assert.ok(formatAjvErrors(storyworldV.errors, 'urn:narrative:storyworld:1.0.0').some((e) => e.instancePath === '/characters/0/arc/buildup_event_refs'));

  // variants dependentSchemas + closed object checks.
  const variantsV = registry.getValidator('urn:narrative:variants:1.0.0');
  assert.equal(variantsV({
    version: '1.0.0',
    variants: [{ id: 'DLV001', name: 'Ungrouped', scene_selection: { scene_ids: ['SC001'] } }],
  }), true);
  assert.equal(variantsV({
    version: '1.0.0',
    variants: [{ id: 'DLV001', name: 'Grouped missing lang', sequence_group: 'main', scene_selection: { scene_ids: ['SC001'] } }],
  }), false);
  assert.deepEqual(formatAjvErrors(variantsV.errors, 'urn:narrative:variants:1.0.0').map((e) => e.instancePath), ['/variants/0']);

  assert.equal(variantsV({
    version: '1.0.0',
    variants: [{ id: 'DLV001', name: 'Grouped bad lang', sequence_group: 'main', language: 'en_US', scene_selection: { scene_ids: ['SC001'] } }],
  }), false);
  assert.deepEqual(formatAjvErrors(variantsV.errors, 'urn:narrative:variants:1.0.0').map((e) => e.instancePath), ['/variants/0/language']);
});

test('end-to-end occurrences and static story checks (no double-reporting)', (context) => {
  // Missing targets on promises, threads, arcs, EVT title, screenplay prefix title, and overlays.
  const missingDir = createWave1Fixture(context, { withGraph: false, withScreenplay: true, withScripts: ['pl-PL'] });
  editYaml(missingDir, 'orchestration/scenes.yaml', (doc) => {
    doc.dramatic_promises[0].opened_in_scene_ref = 'SC999';
    doc.dramatic_promises[0].closed_in_scene_refs = ['SC998'];
    doc.plot_threads[0].scene_refs = ['SC002', 'SC997'];
    doc.scenes[0].cover_asset = 'A999';
  });
  editYaml(missingDir, 'knowledge/storyworld.yaml', (doc) => {
    doc.characters[0].arc.buildup_event_refs = ['EVT999'];
    doc.characters[0].arc.turn_event_ref = 'EVT998';
  });
  editYaml(missingDir, 'delivery/script.pl-PL.yaml', (doc) => {
    doc.script.record_titles = [
      { target_ref: 'EVT997', title: 'Brak zdarzenia' },
      { target_ref: 'CHR999', title: 'Brak postaci' },
      { target_ref: 'LOC999', title: 'Brak miejsca' },
      { target_ref: 'TR999', title: 'Brak przejscia' },
      { target_ref: 'PTH999', title: 'Brak sciezki' },
      { target_ref: 'PKT999', title: 'Brak pakietu' },
      { target_ref: 'SEG999', title: 'Brak segmentu' },
    ];
    doc.script.record_overlays = [
      { target_ref: 'SC996', idea: 'Brak sceny' },
      { target_ref: 'CHR998', summary: 'Brak postaci' },
      { target_ref: 'EVT996', summary: 'Brak zdarzenia' },
    ];
  });
  const missingReport = validateNarrative({ modelPath: missingDir, schemasPath: SCHEMAS_DIR });
  assert.equal(missingReport.exit_code, 1);
  const missingEntries = missingReport.findings
    .filter(({ layer }) => layer === 'reference' || layer === 'picture')
    .map(({ code, severity, file, path: p }) => [code, severity, file, p]);
  assert.deepEqual(
    missingEntries.sort(),
    [
      ['cover_asset_missing', 'error', 'orchestration/scenes.yaml', 'scenes[0].cover_asset'],
      ['missing_reference', 'error', 'delivery/script.pl-PL.yaml', 'script.record_overlays[0].target_ref'],
      ['missing_reference', 'error', 'delivery/script.pl-PL.yaml', 'script.record_overlays[1].target_ref'],
      ['missing_reference', 'error', 'delivery/script.pl-PL.yaml', 'script.record_overlays[2].target_ref'],
      ['missing_reference', 'error', 'delivery/script.pl-PL.yaml', 'script.record_titles[0].target_ref'],
      ['missing_reference', 'error', 'delivery/script.pl-PL.yaml', 'script.record_titles[1].target_ref'],
      ['missing_reference', 'error', 'delivery/script.pl-PL.yaml', 'script.record_titles[2].target_ref'],
      ['missing_reference', 'error', 'delivery/script.pl-PL.yaml', 'script.record_titles[3].target_ref'],
      ['missing_reference', 'error', 'delivery/script.pl-PL.yaml', 'script.record_titles[4].target_ref'],
      ['missing_reference', 'error', 'delivery/script.pl-PL.yaml', 'script.record_titles[5].target_ref'],
      ['missing_reference', 'error', 'delivery/script.pl-PL.yaml', 'script.record_titles[6].target_ref'],
      ['missing_reference', 'error', 'knowledge/storyworld.yaml', 'characters[0].arc.buildup_event_refs[0]'],
      ['missing_reference', 'error', 'knowledge/storyworld.yaml', 'characters[0].arc.turn_event_ref'],
      ['missing_reference', 'error', 'orchestration/scenes.yaml', 'dramatic_promises[0].closed_in_scene_refs[0]'],
      ['missing_reference', 'error', 'orchestration/scenes.yaml', 'dramatic_promises[0].opened_in_scene_ref'],
      ['missing_reference', 'error', 'orchestration/scenes.yaml', 'plot_threads[0].scene_refs[1]'],
    ],
  );
  // Ensure each path reported exactly once (no double reporting from generic loop).
  const pathsOnly = missingEntries.map(([, , file, p]) => `${file}:${p}`);
  assert.equal(new Set(pathsOnly).size, pathsOnly.length);

  // Ambiguous declarations + duplicate IDs + self preparation + segment duration mismatch + grouped duplicate language.
  const dupDir = createWave1Fixture(context, { withGraph: false, withScreenplay: true, withScripts: ['en-US', 'pl-PL'] });
  editYaml(dupDir, 'orchestration/scenes.yaml', (doc) => {
    doc.dramatic_promises.push({ ...doc.dramatic_promises[0] });
    doc.plot_threads.push({ ...doc.plot_threads[0] });
    doc.scenes[0].duration_seconds = 5.001;
    doc.scenes.push({ id: 'SC001', title: 'Duplicate scene', role: 'hook', timebox: { target: 1 }, covers: {} });
  });
  editYaml(dupDir, 'knowledge/assets.yaml', (doc) => {
    doc.assets.push({ id: 'A001', title: 'Duplicate asset', kind: 'example', illustrates: { concepts: ['C001'] } });
  });
  editYaml(dupDir, 'knowledge/storyworld.yaml', (doc) => {
    doc.characters.push({ id: 'CHR001', name: 'Duplicate character' });
    doc.story_events.push({ ...doc.story_events[0] });
    doc.characters[0].arc.buildup_event_refs = ['EVT002'];
  });
  editYaml(dupDir, 'delivery/script.pl-PL.yaml', (doc) => {
    doc.script.record_titles = [
      { target_ref: 'EVT001', title: 'Pierwsze' },
      { target_ref: 'EVT001', title: 'Drugie' },
    ];
    doc.script.record_overlays = [
      { target_ref: 'SC001', idea: 'Jeden' },
      { target_ref: 'SC001', idea: 'Dwa' },
      { target_ref: 'EVT001', summary: 'Zdarzenie' },
      { target_ref: 'CHR001', summary: 'Postac' },
    ];
  });
  editYaml(dupDir, 'delivery/variants.yaml', (doc) => {
    doc.variants[1].language = 'en-us';
  });
  const dupReport = validateNarrative({ modelPath: dupDir, schemasPath: SCHEMAS_DIR });
  assert.equal(dupReport.exit_code, 1);
  const codesAndPaths = dupReport.findings.map(({ code, path: p, severity }) => [code, p, severity]);
  assert.ok(codesAndPaths.some(([c, p, s]) => c === 'promise_duplicate_id' && p === 'dramatic_promises[1].id' && s === 'error'));
  assert.ok(codesAndPaths.some(([c, p, s]) => c === 'thread_duplicate_id' && p === 'plot_threads[1].id' && s === 'error'));
  assert.ok(!dupReport.findings.some(({ code, path: p }) => code === 'duplicate_id' && (p.startsWith('dramatic_promises') || p.startsWith('plot_threads'))));
  assert.ok(codesAndPaths.some(([c, p, s]) => c === 'variant_duplicate_group_language' && p === 'variants[1].language' && s === 'error'));
  assert.ok(codesAndPaths.some(([c, p, s]) => c === 'arc_self_preparation' && p === 'characters[0].arc.buildup_event_refs[0]' && s === 'error'));
  assert.ok(codesAndPaths.some(([c, p, s]) => c === 'script_duplicate_record_title' && p === 'script.record_titles[1].target_ref' && s === 'error'));
  assert.ok(codesAndPaths.some(([c, p, s]) => c === 'script_duplicate_record_overlay' && p === 'script.record_overlays[1].target_ref' && s === 'error'));
  assert.ok(codesAndPaths.some(([c, p, s]) => c === 'ambiguous_reference' && p === 'script.record_titles[0].target_ref' && s === 'error'));
  assert.ok(codesAndPaths.some(([c, p, s]) => c === 'ambiguous_reference' && p === 'script.record_overlays[0].target_ref' && s === 'error'));
  assert.ok(codesAndPaths.some(([c, p, s]) => c === 'ambiguous_reference' && p === 'script.record_overlays[2].target_ref' && s === 'error'));
  assert.ok(codesAndPaths.some(([c, p, s]) => c === 'ambiguous_reference' && p === 'script.record_overlays[3].target_ref' && s === 'error'));
  assert.ok(codesAndPaths.some(([c, p, s]) => c === 'cover_asset_ambiguous' && p === 'scenes[0].cover_asset' && s === 'error'));
  assert.ok(codesAndPaths.some(([c, p, s]) => c === 'duration_segment_sum_mismatch' && p === 'scenes[0].duration_seconds' && s === 'error'));

  // Segment timing also enforces the sum on branching (G) and accepts exact 5 against [2, 3].
  const gTimingDir = createWave1Fixture(context, { withGraph: true, withScreenplay: true });
  editYaml(gTimingDir, 'orchestration/scenes.yaml', (doc) => {
    doc.scenes[0].duration_seconds = 5;
  });
  assert.equal(validateNarrative({ modelPath: gTimingDir, schemasPath: SCHEMAS_DIR }).exit_code, 0);
  editYaml(gTimingDir, 'orchestration/scenes.yaml', (doc) => {
    doc.scenes[0].duration_seconds = 5.001;
  });
  const gTimingBad = validateNarrative({ modelPath: gTimingDir, schemasPath: SCHEMAS_DIR });
  assert.equal(gTimingBad.exit_code, 1);
  assert.ok(gTimingBad.findings.some(({ code, path: p, severity }) =>
    code === 'duration_segment_sum_mismatch' && p === 'scenes[0].duration_seconds' && severity === 'error'));

  // Cover probes distinguish non-picture assets, unavailable bytes, and unknown formats.
  for (const withGraph of [false, true]) {
    const coverDir = createWave1Fixture(context, { withGraph });
    editYaml(coverDir, 'knowledge/assets.yaml', (doc) => {
      doc.assets[0].deck_picture = { uri: 'media/clip.mp4' };
    });
    const mp4Report = validateNarrative({ modelPath: coverDir, schemasPath: SCHEMAS_DIR });
    assert.ok(mp4Report.findings.some(({ code, path: p, severity }) =>
      code === 'cover_asset_not_picture' && p === 'scenes[0].cover_asset' && severity === 'error'));

    editYaml(coverDir, 'knowledge/assets.yaml', (doc) => {
      doc.assets[0] = { id: 'A001', title: 'Excerpt', kind: 'example', illustrates: { concepts: ['C001'] }, media: { source: { file: 'media/note.txt' } } };
    });
    const txtReport = validateNarrative({ modelPath: coverDir, schemasPath: SCHEMAS_DIR });
    assert.ok(txtReport.findings.some(({ code, path: p, severity }) =>
      code === 'cover_asset_not_picture' && p === 'scenes[0].cover_asset' && severity === 'error'));

    editYaml(coverDir, 'knowledge/assets.yaml', (doc) => {
      doc.assets[0] = { id: 'A001', title: 'Restored', kind: 'example', illustrates: { concepts: ['C001'] }, deck_picture: { uri: 'media/missing-cover.svg' } };
    });
    const missingBytes = validateNarrative({ modelPath: coverDir, schemasPath: SCHEMAS_DIR });
    assert.equal(missingBytes.exit_code, 0);
    const unavailableFinding = missingBytes.findings.find(({ code }) => code === 'cover_picture_unavailable');
    assert.equal(unavailableFinding?.severity, 'warning');
    assert.equal(unavailableFinding?.path, 'scenes[0].cover_asset');
    assert.equal(unavailableFinding?.related?.[0]?.path, 'assets[0].deck_picture.uri');

    const unknownBytes = validateNarrative({
      modelPath: coverDir,
      schemasPath: SCHEMAS_DIR,
      pictureProbe: () => 'unknown',
    });
    assert.equal(unknownBytes.exit_code, 0);
    const unverifiedFinding = unknownBytes.findings.find(({ code }) => code === 'cover_picture_unverified');
    assert.equal(unverifiedFinding?.severity, 'info');
    assert.equal(unverifiedFinding?.path, 'scenes[0].cover_asset');
    assert.equal(unverifiedFinding?.related?.[0]?.path, 'assets[0].deck_picture.uri');
  }

  // Occurrences index captures story entities and refs.
  const occDir = createWave1Fixture(context, { withGraph: false });
  const occIndex = extractNarrativeOccurrences(readNarrativeSource(occDir));
  assert.ok(occIndex.entityOccurrences.some((occ) => occ.entityType === 'dramatic_promise' && occ.id === 'PRM001'));
  assert.ok(occIndex.entityOccurrences.some((occ) => occ.entityType === 'plot_thread' && occ.id === 'THD001'));
  assert.ok(occIndex.references.some((ref) => ref.relationType === 'scene_cover_asset' && ref.targetId === 'A001'));
  assert.ok(occIndex.references.some((ref) => ref.relationType === 'script_overlays_record' && ref.targetId === 'SC001'));
  assert.ok(occIndex.references.some((ref) => ref.relationType === 'character_arc_buildup_event' && ref.targetId === 'EVT001'));
  assert.ok(occIndex.references.some((ref) => ref.relationType === 'character_arc_turn_event' && ref.targetId === 'EVT002'));
});

test('dramatic promises and route coverage evaluation', () => {
  const visitsOf = (/** @type {number[]} */ numbers) => numbers.map((n) => ({ scene_id: `SC00${n}` }));
  const answerPromise = [{
    id: 'PRM001',
    prompt: 'Will it pass?',
    opened_in_scene_ref: 'SC001',
    expectation: 'answer',
    closed_in_scene_refs: ['SC004'],
  }];

  // 1,2,3,4 closed; 1,2,3 & 4,1,3 unclosed.
  const p01Closed = evaluateDramaticPromises(answerPromise, visitsOf([1, 2, 3, 4]), { deliveryId: 'DLV001' });
  assert.equal(p01Closed.promises[0].status, 'closed');
  assert.deepEqual(p01Closed.promises[0].witness_visits, [1, 4]);
  assert.deepEqual(p01Closed.findings, []);

  for (const seq of [[1, 2, 3], [4, 1, 3]]) {
    const res = evaluateDramaticPromises(answerPromise, visitsOf(seq), { deliveryId: 'DLV001' });
    assert.equal(res.promises[0].status, 'unclosed');
    assert.equal(res.findings.length, 1);
    assert.equal(res.findings[0].code, 'promise_unclosed');
    assert.equal(res.findings[0].severity, 'warning');
    assert.equal(res.findings[0].path, 'dramatic_promises[0].closed_in_scene_refs');
  }

  // 2,3,4 not_opened; deliberate 1,3 deliberately_open.
  const notOpened = evaluateDramaticPromises(answerPromise, visitsOf([2, 3, 4]));
  assert.equal(notOpened.promises[0].status, 'not_opened');
  assert.deepEqual(notOpened.findings, []);

  const deliberate = [{
    id: 'PRM002',
    prompt: 'What comes next?',
    opened_in_scene_ref: 'SC001',
    expectation: 'deliberately_open',
  }];
  const deliberateOk = evaluateDramaticPromises(deliberate, visitsOf([1, 3]));
  assert.equal(deliberateOk.promises[0].status, 'deliberately_open');
  assert.deepEqual(deliberateOk.findings, []);

  // closers [SC003, SC004], 1,4,1 stays closed at visit 2 even when opener is revisited.
  const multiCloser = [{
    id: 'PRM001',
    prompt: 'Resolve',
    opened_in_scene_ref: 'SC001',
    expectation: 'emotional',
    closed_in_scene_refs: ['SC003', 'SC004'],
  }];
  const revisitClosed = evaluateDramaticPromises(multiCloser, visitsOf([1, 4, 1]));
  assert.equal(revisitClosed.promises[0].status, 'closed');
  assert.deepEqual(revisitClosed.promises[0].witness_visits, [1, 2]);
  assert.deepEqual(revisitClosed.findings, []);
  const guardEndsEarly = evaluateDramaticPromises(multiCloser, visitsOf([1, 2]));
  assert.equal(guardEndsEarly.promises[0].status, 'unclosed');
  assert.equal(guardEndsEarly.findings[0].code, 'promise_unclosed');

  // opener SC001 nominated as closer -> 1,2,1 closes at visit 3; 1,2 unclosed.
  const selfCloser = [{
    id: 'PRM001',
    prompt: 'Return changed?',
    opened_in_scene_ref: 'SC001',
    expectation: 'answer',
    closed_in_scene_refs: ['SC001'],
  }];
  const selfClosed = evaluateDramaticPromises(selfCloser, visitsOf([1, 2, 1]));
  assert.equal(selfClosed.promises[0].status, 'closed');
  assert.deepEqual(selfClosed.promises[0].witness_visits, [1, 3]);
  const selfUnclosed = evaluateDramaticPromises(selfCloser, visitsOf([1, 2]));
  assert.equal(selfUnclosed.promises[0].status, 'unclosed');

  // live prefix [1] -> pending OK; unproven routes emit wave_route_unproven W0 & preserve errors.
  const livePrefix = evaluateDramaticPromises(answerPromise, visitsOf([1]), { complete: false });
  assert.equal(livePrefix.coverage, 'partial');
  assert.equal(livePrefix.promises[0].status, 'pending');
  assert.deepEqual(livePrefix.findings, []);

  const underlying = {
    layer: /** @type {const} */ ('variant'),
    code: 'variant_unknown_path_ref',
    severity: /** @type {const} */ ('error'),
    file: 'delivery/variants.yaml',
    path: 'variants[0].path_ref',
    pointerLabel: 'delivery.variants',
    section: /** @type {const} */ ('cross'),
    message: 'Unknown path_ref PTH999',
  };
  const unproven = evaluateDramaticPromises(answerPromise, visitsOf([1]), {
    proven: false,
    reason: 'rejected_transition',
    deliveryId: 'DLV001',
    acceptedVisits: visitsOf([1]),
    underlyingErrors: [underlying],
  });
  assert.equal(unproven.proven, false);
  assert.equal(unproven.coverage, 'partial');
  assert.equal(unproven.promises[0].status, 'unproven');
  assert.ok(unproven.findings.some((f) => f.code === 'variant_unknown_path_ref' && f.severity === 'error'));
  const unprovenWarn = unproven.findings.find((f) => f.code === 'wave_route_unproven');
  assert.equal(unprovenWarn?.severity, 'warning');
  assert.equal(unprovenWarn?.path, 'graph');
});

test('character arc evaluation across routes, positions, transitions, revisits, and self-loops', () => {
  const visitsOf = (/** @type {number[]} */ numbers) => numbers.map((n) => ({ scene_id: `SC00${n}` }));
  const baseChars = [{
    id: 'CHR001',
    name: 'Elena',
    arc: {
      start_state: 'Before',
      end_state: 'After',
      buildup_event_refs: ['EVT001'],
      turn_event_ref: 'EVT002',
    },
  }];
  const baseEvents = [
    { id: 'EVT001', title: 'Buildup', occurs_in: 'SC002' },
    { id: 'EVT002', title: 'Turn', occurs_in: 'SC003' },
  ];

  // 1,2,3,4 prepared; omit 2 or 1,3,2,4 unprepared; missing buildup declaration suppresses W0.
  const a01Ok = evaluateCharacterArcs(baseChars, baseEvents, visitsOf([1, 2, 3, 4]));
  assert.equal(a01Ok.arcs[0].status, 'prepared');
  assert.deepEqual(a01Ok.findings, []);

  for (const route of [[1, 3, 4], [1, 3, 2, 4]]) {
    const res = evaluateCharacterArcs(baseChars, baseEvents, visitsOf(route));
    assert.equal(res.arcs[0].status, 'unprepared');
    assert.equal(res.findings[0].code, 'arc_turn_unprepared');
    assert.equal(res.findings[0].severity, 'warning');
    assert.equal(res.findings[0].path, 'characters[0].arc.buildup_event_refs[0]');
  }

  const missingDecl = evaluateCharacterArcs(baseChars, [baseEvents[1]], visitsOf([1, 3, 4]));
  assert.deepEqual(missingDecl.findings, []);

  // 1,2,4 unavailable (I0); 1,3,4 unprepared (W0).
  const a02Unavail = evaluateCharacterArcs(baseChars, baseEvents, visitsOf([1, 2, 4]));
  assert.equal(a02Unavail.arcs[0].status, 'unavailable');
  assert.equal(a02Unavail.findings[0].code, 'arc_turn_unavailable');
  assert.equal(a02Unavail.findings[0].severity, 'info');
  assert.equal(a02Unavail.findings[0].path, 'characters[0].arc.turn_event_ref');

  // same-visit telling_position; swapped YAML order still prepared; swapped positions unprepared; omitted position order_unproven.
  const sameVisitPrepared = evaluateCharacterArcs(
    baseChars,
    [
      { id: 'EVT002', title: 'Turn', occurs_in: 'SC003', telling_position: 2 },
      { id: 'EVT001', title: 'Buildup', occurs_in: 'SC003', telling_position: 1 },
    ],
    visitsOf([1, 3, 4]),
  );
  assert.equal(sameVisitPrepared.arcs[0].status, 'prepared');
  assert.deepEqual(sameVisitPrepared.findings, []);

  const sameVisitSwapped = evaluateCharacterArcs(
    baseChars,
    [
      { id: 'EVT001', title: 'Buildup', occurs_in: 'SC003', telling_position: 2 },
      { id: 'EVT002', title: 'Turn', occurs_in: 'SC003', telling_position: 1 },
    ],
    visitsOf([1, 3, 4]),
  );
  assert.equal(sameVisitSwapped.arcs[0].status, 'unprepared');
  assert.equal(sameVisitSwapped.findings[0].code, 'arc_turn_unprepared');
  assert.equal(sameVisitSwapped.findings[0].path, 'characters[0].arc.buildup_event_refs[0]');

  const sameVisitOmitted = evaluateCharacterArcs(
    baseChars,
    [
      { id: 'EVT001', title: 'Buildup', occurs_in: 'SC003' },
      { id: 'EVT002', title: 'Turn', occurs_in: 'SC003', telling_position: 2 },
    ],
    visitsOf([1, 3, 4]),
  );
  assert.equal(sameVisitOmitted.arcs[0].status, 'order_unproven');
  assert.equal(sameVisitOmitted.findings[0].code, 'arc_order_unproven');
  assert.equal(sameVisitOmitted.findings[0].severity, 'warning');
  assert.equal(sameVisitOmitted.findings[0].path, 'characters[0].arc.buildup_event_refs[0]');

  // on_transitions arrival / departure scoping.
  const scopedEvents = [
    { id: 'EVT001', title: 'Buildup on TR001', occurs_in: 'SC002', on_transitions: ['TR001'] },
    { id: 'EVT002', title: 'Turn on TR004', occurs_in: 'SC003', on_transitions: ['TR004'] },
  ];
  const scopedOk = evaluateCharacterArcs(baseChars, scopedEvents, [
    { scene_id: 'SC001', departure: 'TR001' },
    { scene_id: 'SC002', arrival: 'TR001', departure: 'TR002' },
    { scene_id: 'SC003', arrival: 'TR002', departure: 'TR004' },
    { scene_id: 'SC004', arrival: 'TR004' },
  ]);
  assert.equal(scopedOk.arcs[0].status, 'prepared');

  const scopedWrongArrival = evaluateCharacterArcs(baseChars, scopedEvents, [
    { scene_id: 'SC001', departure: 'TR099' },
    { scene_id: 'SC002', arrival: 'TR099', departure: 'TR002' },
    { scene_id: 'SC003', arrival: 'TR002', departure: 'TR004' },
    { scene_id: 'SC004', arrival: 'TR004' },
  ]);
  assert.equal(scopedWrongArrival.arcs[0].status, 'unprepared');
  assert.equal(scopedWrongArrival.findings[0].code, 'arc_turn_unprepared');

  const scopedUntakenTurn = evaluateCharacterArcs(baseChars, scopedEvents, [
    { scene_id: 'SC001', departure: 'TR001' },
    { scene_id: 'SC002', arrival: 'TR001', departure: 'TR002' },
    { scene_id: 'SC003', arrival: 'TR002', departure: 'TR005' },
    { scene_id: 'SC004', arrival: 'TR005' },
  ]);
  assert.equal(scopedUntakenTurn.arcs[0].status, 'unavailable');
  assert.equal(scopedUntakenTurn.findings[0].code, 'arc_turn_unavailable');

  // 1,3,2,3 revisit history and self-loop single departure occurrence.
  const revisitRes = evaluateCharacterArcs(baseChars, baseEvents, visitsOf([1, 3, 2, 3]));
  assert.deepEqual(revisitRes.arcs[0].turn_visits.map((v) => v.status), ['unprepared', 'prepared']);
  assert.equal(revisitRes.findings.length, 1);
  assert.equal(revisitRes.findings[0].code, 'arc_turn_unprepared');
  assert.equal(revisitRes.findings[0].witness_visit, 2);

  // Self-loop: event occurs ONLY ONCE on departure, NOT a second time on arrival of replayPath-style visit 2.
  const selfLoopEvents = [
    { id: 'EVT001', title: 'Buildup on TR_LOOP', occurs_in: 'SC001', on_transitions: ['TR_LOOP'], telling_position: 1 },
    { id: 'EVT002', title: 'Turn on TR_LOOP', occurs_in: 'SC001', on_transitions: ['TR_LOOP'], telling_position: 2 },
  ];
  const selfLoopVisits = [
    { scene_ref: 'SC001', arrival: null, departure: 'TR_LOOP' },
    { scene_ref: 'SC001', arrival: 'TR_LOOP', departure: 'TR_OUT' },
    { scene_ref: 'SC004', arrival: 'TR_OUT', departure: null },
  ];
  const selfLoopRes = evaluateCharacterArcs(baseChars, selfLoopEvents, selfLoopVisits);
  assert.equal(selfLoopRes.arcs[0].turn_visits.length, 1, 'self-loop creates only one occurrence on departure');
  assert.equal(selfLoopRes.arcs[0].turn_visits[0].visit, 1);
  assert.equal(selfLoopRes.arcs[0].turn_visits[0].status, 'prepared');
});

test('plot thread filtering and scene tension pacing projection preserve order, repetitions, and null gaps', () => {
  const visits = [1, 2, 4, 2].map((n) => ({ scene_id: `SC00${n}` }));
  const threads = [
    { id: 'THD001', label: 'Primary', scene_refs: ['SC004', 'SC002'] },
    { id: 'THD002', label: 'Secondary', scene_refs: ['SC002'] },
    { id: 'THD003', label: 'Filtered out', scene_refs: ['SC003'] },
  ];
  const projected = projectPlotThreads(threads, visits);
  assert.deepEqual(
    projected.map((row) => [row.id, row.scene_ids]),
    [
      ['THD001', ['SC002', 'SC004', 'SC002']],
      ['THD002', ['SC002', 'SC002']],
    ],
  );
  assert.deepEqual(
    projectPlotThreads(threads, [{ scene_id: 'SC001' }, { scene_id: 'SC005' }]),
    [],
  );

  assert.equal(TENSION_LEVEL_LABELS[1], 'Very low');
  assert.equal(TENSION_LEVEL_LABELS[5], 'Very high');
  const scenes = [
    { id: 'SC001', tension_level: 1 },
    { id: 'SC002' },
    { id: 'SC003', tension_level: 5 },
  ];
  assert.deepEqual(
    projectSceneTension(scenes, [{ scene_id: 'SC001' }, { scene_id: 'SC002' }, { scene_id: 'SC003' }]).map((p) => p.tension_level),
    [1, null, 5],
  );
  assert.deepEqual(
    projectSceneTension(scenes, [{ scene_id: 'SC003' }, { scene_id: 'SC002' }, { scene_id: 'SC001' }]).map((p) => [p.tension_level, p.label]),
    [[5, 'Very high'], [null, null], [1, 'Very low']],
  );
  assert.deepEqual(
    projectSceneTension([{ id: 'SC001', tension_level: 1 }, { id: 'SC002' }, { id: 'SC003' }], [
      { scene_id: 'SC001' }, { scene_id: 'SC002' }, { scene_id: 'SC003' },
    ]).map((p) => p.tension_level),
    [1, null, null],
  );
});

test('millisecond playback timing, partial segment visits, video agreement, and stale callback rejection', () => {
  const scenes = [
    { id: 'SC001', duration_seconds: 5 },
    { id: 'SC002' },
  ];
  const screenplayTimed = [{
    scene_ref: 'SC001',
    segments: [
      { id: 'SEG001', duration_seconds: 2 },
      { id: 'SEG002', duration_seconds: 3 },
    ],
  }];

  // whole scene with all segments timed uses sum once; same without scene duration.
  const d01 = evaluatePlaybackTiming(scenes, screenplayTimed, [{ scene_id: 'SC001' }]);
  assert.equal(d01.known_ms, 5000);
  assert.equal(d01.complete, true);
  assert.equal(d01.total_ms, 5000);
  assert.equal(d01.visits[0].mode, 'segments');

  const d01NoSceneDur = evaluatePlaybackTiming([{ id: 'SC001' }], screenplayTimed, [{ scene_id: 'SC001' }]);
  assert.equal(d01NoSceneDur.total_ms, 5000);

  // Full visit entered via to_segment targeting the first segment is NOT partial.
  const firstSegmentFullVisit = evaluatePlaybackTiming(scenes, screenplayTimed, [{
    scene_ref: 'SC001',
    entry_segment: 'SEG001',
    played_segments: ['SEG001', 'SEG002'],
  }]);
  assert.equal(firstSegmentFullVisit.visits[0].partial, false);
  assert.equal(firstSegmentFullVisit.visits[0].mode, 'segments');
  assert.equal(firstSegmentFullVisit.total_ms, 5000);
  assert.equal(firstSegmentFullVisit.complete, true);

  const firstSegmentFullAggregate = evaluatePlaybackTiming(
    [{ id: 'SC001', duration_seconds: 5 }],
    [{ scene_ref: 'SC001', segments: [{ id: 'SEG001', duration_seconds: 2 }, { id: 'SEG002' }] }],
    [{ scene_ref: 'SC001', entry_segment: 'SEG001', played_segments: ['SEG001', 'SEG002'] }],
  );
  assert.equal(firstSegmentFullAggregate.visits[0].partial, false);
  assert.equal(firstSegmentFullAggregate.visits[0].mode, 'aggregate_scene');
  assert.equal(firstSegmentFullAggregate.total_ms, 5000);

  // Conflicting scene duration vs fully timed segment sum emits duration_segment_sum_mismatch
  // and withholds derived clock boundaries rather than silently picking one side.
  const conflictingTiming = evaluatePlaybackTiming(
    [{ id: 'SC001', duration_seconds: 5.001 }],
    screenplayTimed,
    [{ scene_id: 'SC001' }],
  );
  assert.equal(conflictingTiming.complete, false);
  assert.equal(conflictingTiming.total_ms, null);
  assert.equal(conflictingTiming.known_ms, 0);
  assert.equal(conflictingTiming.visits[0].mode, 'conflict');
  assert.equal(conflictingTiming.visits[0].complete, false);
  assert.equal(conflictingTiming.visits[0].duration_ms, null);
  assert.equal(conflictingTiming.visits[0].derived_boundaries, false);
  assert.equal(conflictingTiming.visits[0].segments.every((seg) => seg.manual && seg.duration_ms === null), true);
  assert.equal(conflictingTiming.findings.length, 1);
  assert.equal(conflictingTiming.findings[0].code, 'duration_segment_sum_mismatch');
  assert.equal(conflictingTiming.findings[0].severity, 'error');
  assert.equal(conflictingTiming.findings[0].path, 'scenes[0].duration_seconds');
  assert.equal(conflictingTiming.findings[0].witness_visit, 1);
  assert.equal(conflictingTiming.findings[0].related?.length, 2);

  // Zero duration is rejected as untimed rather than treated as a valid positive clock.
  const zeroDurationTiming = evaluatePlaybackTiming(
    [{ id: 'SC001', duration_seconds: 0 }],
    [],
    [{ scene_id: 'SC001' }],
  );
  assert.equal(zeroDurationTiming.has_authored_timing, false);
  assert.equal(zeroDurationTiming.complete, false);
  assert.equal(zeroDurationTiming.total_ms, null);
  assert.equal(zeroDurationTiming.visits[0].mode, 'manual');

  // partial visits + repeated SEG002 + partial untimed segment never prorates scene duration.
  const entrySeg2 = evaluatePlaybackTiming(scenes, screenplayTimed, [{
    scene_ref: 'SC001',
    entry_segment: 'SEG002',
    played_segments: ['SEG002'],
  }]);
  assert.equal(entrySeg2.total_ms, 3000);

  const leaveAfterSeg1 = evaluatePlaybackTiming(scenes, screenplayTimed, [{
    scene_ref: 'SC001',
    entry_segment: null,
    played_segments: ['SEG001'],
  }]);
  assert.equal(leaveAfterSeg1.total_ms, 2000);

  const repeatedSeg2 = evaluatePlaybackTiming(scenes, screenplayTimed, [
    { scene_ref: 'SC001', entry_segment: 'SEG002', played_segments: ['SEG002'] },
    { scene_ref: 'SC001', entry_segment: 'SEG002', played_segments: ['SEG002'] },
  ]);
  assert.equal(repeatedSeg2.total_ms, 6000);

  const partialUntimed = evaluatePlaybackTiming(
    [{ id: 'SC001', duration_seconds: 5 }],
    [{ scene_ref: 'SC001', segments: [{ id: 'SEG001', duration_seconds: 2 }, { id: 'SEG002' }] }],
    [{ scene_ref: 'SC001', entry_segment: 'SEG002', played_segments: ['SEG002'] }],
  );
  assert.equal(partialUntimed.known_ms, 0);
  assert.equal(partialUntimed.complete, false);
  assert.equal(partialUntimed.total_ms, null);
  assert.equal(partialUntimed.visits[0].segments[0].manual, true);

  // incomplete segments [2, absent] + scene 5 gives aggregate 5000 without invented boundary.
  const screenplayIncomplete = [{
    scene_ref: 'SC001',
    segments: [{ id: 'SEG001', duration_seconds: 2 }, { id: 'SEG002' }],
  }];
  const d03Agg = evaluatePlaybackTiming(scenes, screenplayIncomplete, [{ scene_id: 'SC001' }]);
  assert.equal(d03Agg.total_ms, 5000);
  assert.equal(d03Agg.visits[0].mode, 'aggregate_scene');
  assert.equal(d03Agg.visits[0].derived_boundaries, false);
  assert.equal(d03Agg.visits[0].segments[1].manual, true);

  const d03Mixed = evaluatePlaybackTiming(
    [{ id: 'SC001' }, { id: 'SC002' }],
    screenplayIncomplete,
    [{ scene_id: 'SC001' }, { scene_id: 'SC002' }],
  );
  assert.equal(d03Mixed.known_ms, 2000);
  assert.equal(d03Mixed.complete, false);
  assert.equal(d03Mixed.total_ms, null);
  assert.equal(d03Mixed.visits[0].segments[1].manual, true);
  assert.equal(d03Mixed.visits[1].mode, 'manual');

  const d03AllUntimed = evaluatePlaybackTiming([{ id: 'SC002' }], [], [{ scene_id: 'SC002' }]);
  assert.equal(d03AllUntimed.has_authored_timing, false);
  assert.equal(d03AllUntimed.total_ms, null);

  // video agreement +/- 50ms, range validity, unverified, unrelated attachments ignored.
  for (const okEvidence of [
    [{ unitKind: /** @type {const} */ ('scene'), unitId: 'SC001', whole_clip: true, source_duration_ms: 5050, verified: true, sourceFile: 'media/v.mp4' }],
    [{ unitKind: /** @type {const} */ ('scene'), unitId: 'SC001', in_ms: 12000, out_ms: 17000, source_duration_ms: 30000, verified: true, sourceFile: 'media/v.mp4' }],
    [{ unitKind: /** @type {const} */ ('segment'), unitId: 'SEG001', in_ms: 1000, out_ms: 3050, source_duration_ms: 10000, verified: true, sourceFile: 'media/s.mp4' }],
    [{ unitKind: /** @type {const} */ ('scene'), unitId: 'SC001', bindingKind: /** @type {const} */ ('gallery_attachment'), source_duration_ms: 99999 }],
    [{ unitKind: /** @type {const} */ ('scene'), unitId: 'SC001', bindingKind: /** @type {const} */ ('audio_cue'), source_duration_ms: 99999 }],
  ]) {
    const res = evaluatePlaybackTiming(scenes, screenplayTimed, [{ scene_id: 'SC001' }], okEvidence);
    assert.deepEqual(res.findings, []);
  }

  const mismatchScene = evaluatePlaybackTiming(scenes, screenplayTimed, [{ scene_id: 'SC001' }], [
    { unitKind: 'scene', unitId: 'SC001', whole_clip: true, source_duration_ms: 5051, verified: true },
  ]);
  assert.equal(mismatchScene.findings[0].code, 'duration_video_mismatch');
  assert.equal(mismatchScene.findings[0].severity, 'error');
  assert.equal(mismatchScene.findings[0].path, 'scenes[0].duration_seconds');
  assert.equal(mismatchScene.total_ms, 5000, 'authored clock remains visible');

  const mismatchSegment = evaluatePlaybackTiming(scenes, screenplayTimed, [{ scene_id: 'SC001' }], [
    { unitKind: 'segment', unitId: 'SEG001', in_ms: 12000, out_ms: 14051, source_duration_ms: 20000, verified: true },
  ]);
  assert.equal(mismatchSegment.findings[0].code, 'duration_video_mismatch');
  assert.equal(mismatchSegment.findings[0].path, 'scenes[0].segments[0].duration_seconds');

  for (const badRange of [
    { in_ms: 5000, out_ms: 5000, source_duration_ms: 10000 },
    { in_ms: -100, out_ms: 4900, source_duration_ms: 10000 },
    { in_ms: 6000, out_ms: 11000, source_duration_ms: 10000 },
  ]) {
    const res = evaluatePlaybackTiming(scenes, [], [{ scene_id: 'SC001' }], [
      { unitKind: 'scene', unitId: 'SC001', ...badRange },
    ]);
    assert.equal(res.findings[0].code, 'duration_video_range_invalid');
    assert.equal(res.findings[0].severity, 'error');
  }

  for (const unverifiedBindings of [
    [{ unitKind: /** @type {const} */ ('scene'), unitId: 'SC001', whole_clip: true, verified: false }],
    [
      { unitKind: /** @type {const} */ ('scene'), unitId: 'SC001', whole_clip: true, source_duration_ms: 5000, verified: true },
      { unitKind: /** @type {const} */ ('scene'), unitId: 'SC001', whole_clip: true, source_duration_ms: 5000, verified: true },
    ],
  ]) {
    const res = evaluatePlaybackTiming(scenes, [], [{ scene_id: 'SC001' }], unverifiedBindings);
    assert.equal(res.findings[0].code, 'duration_video_unverified');
    assert.equal(res.findings[0].severity, 'warning');
  }

  // stale callbacks filtered cleanly; revision/visit mismatch leaves clock untouched.
  assert.equal(isPlaybackMediaCallbackCurrent(
    { modelRevision: 1, visit: 1 },
    { modelRevision: 2, visit: 1 },
  ), false);
  const d06StaleIgnored = evaluatePlaybackTiming(
    scenes,
    [],
    [{ scene_id: 'SC001' }],
    {
      modelRevision: 2,
      deliveryId: 'DLV001',
      bindings: [
        { unitKind: 'scene', unitId: 'SC001', whole_clip: true, source_duration_ms: 9999, verified: true, modelRevision: 1, visit: 1 },
      ],
    },
  );
  assert.deepEqual(d06StaleIgnored.findings, []);
  assert.equal(d06StaleIgnored.total_ms, 5000);
});

test('localization fallback, delivery variant grouping, and scene picture cover resolution', () => {
  // Localized records.
  const plScript = {
    voice: { language: 'pl-PL' },
    script: {
      record_titles: [{ target_ref: 'EVT001', title: 'Powrot' }],
      record_overlays: [
        { target_ref: 'SC001', idea: 'Scena po polsku' },
        { target_ref: 'CHR001', summary: 'Postac po polsku' },
        { target_ref: 'EVT001', summary: 'Zdarzenie po polsku' },
      ],
    },
  };
  const localizedSummary = resolveLocalizedRecordField('EVT001', 'summary', 'Canonical summary', plScript, {
    scriptFile: 'delivery/script.pl-PL.yaml',
    authoringLanguage: 'en-US',
    canonicalFile: 'knowledge/storyworld.yaml',
    canonicalPath: 'story_events[0].summary',
  });
  assert.equal(localizedSummary.source, 'script');
  assert.equal(localizedSummary.language, 'pl-PL');
  assert.equal(localizedSummary.path, 'script.record_overlays[2].summary');

  const localizedOnlyWhenCanonicalAbsent = resolveLocalizedRecordField('EVT001', 'summary', undefined, plScript);
  assert.equal(localizedOnlyWhenCanonicalAbsent.source, 'script');
  assert.equal(localizedOnlyWhenCanonicalAbsent.value, 'Zdarzenie po polsku');

  const withoutOverlay = {
    ...plScript,
    script: { ...plScript.script, record_overlays: plScript.script.record_overlays.slice(0, 2) },
  };
  const canonicalFallback = resolveLocalizedRecordField('EVT001', 'summary', 'Canonical summary', withoutOverlay, {
    authoringLanguage: 'en-US',
    canonicalFile: 'knowledge/storyworld.yaml',
    canonicalPath: 'story_events[0].summary',
  });
  assert.equal(canonicalFallback.source, 'canonical');
  assert.equal(canonicalFallback.language, 'en-US');
  assert.equal(canonicalFallback.value, 'Canonical summary');
  const titleRemainsLocalized = resolveLocalizedRecordField('EVT001', 'title', 'Canonical title', withoutOverlay);
  assert.equal(titleRemainsLocalized.source, 'script');
  assert.equal(titleRemainsLocalized.value, 'Powrot');

  const absentBoth = resolveLocalizedRecordField('EVT001', 'summary', undefined, withoutOverlay);
  assert.deepEqual(absentBoth, { value: null, source: 'absent', language: null, file: null, path: null });

  // Delivery variant groups.
  const groupedVariants = groupDeliveryVariants([
    { id: 'DLV001', name: 'EN US', language: 'en-US', sequence_group: 'main', scene_selection: { scene_ids: ['SC001', 'SC002'] } },
    { id: 'DLV002', name: 'PL', language: 'pl-PL', sequence_group: 'main', scene_selection: { scene_ids: ['SC001', 'SC003'] } },
    { id: 'DLV003', name: 'Ungrouped copy', scene_selection: { scene_ids: ['SC001', 'SC002'] } },
    { id: 'DLV004', name: 'EN UK', language: 'en-GB', sequence_group: 'main', scene_selection: { scene_ids: ['SC001', 'SC002'] } },
  ]);
  assert.equal(groupedVariants.length, 2);
  assert.equal(groupedVariants[0].explicit, true);
  assert.equal(groupedVariants[0].sequence_group, 'main');
  assert.equal(selectVariantInGroup(groupedVariants[0], 'pl-PL')?.id, 'DLV002');
  assert.equal(selectVariantInGroup(groupedVariants[0], 'en-GB')?.id, 'DLV004');
  assert.equal(groupedVariants[1].explicit, false);
  assert.deepEqual(groupedVariants[1].variants.map((v) => v.id), ['DLV003']);

  // Separate explicit groups remain distinct.
  const twoExplicit = groupDeliveryVariants([
    { id: 'DLV001', name: 'EN', language: 'en-US', sequence_group: 'main', scene_selection: { scene_ids: ['SC001'] } },
    { id: 'DLV002', name: 'PL', language: 'pl-PL', sequence_group: 'short', scene_selection: { scene_ids: ['SC001'] } },
  ]);
  assert.equal(twoExplicit.length, 2);

  // Removing group metadata restores predecessor scene_ids-equality grouping.
  const ungrouped = groupDeliveryVariants([
    { id: 'DLV001', name: 'A', language: 'en-US', scene_selection: { scene_ids: ['SC001', 'SC002'] } },
    { id: 'DLV002', name: 'B', language: 'pl-PL', scene_selection: { scene_ids: ['SC001', 'SC002'] } },
  ]);
  assert.equal(ungrouped.length, 1);
  assert.equal(ungrouped[0].explicit, false);

  // explicit independent cover precedes linked picture, deduplicates reverse membership, and falls back.
  const assets = [
    { id: 'A001', kind: 'diagram', deck_picture: { uri: 'media/cover.{language}.svg', alt: 'Cover' } },
    { id: 'A002', kind: 'example', used_in_scenes: ['SC001'], media: { source: { file: 'media/gallery.png' } } },
  ];
  const explicitCover = resolveScenePictures({ id: 'SC001', cover_asset: 'A001' }, assets, 'pl-PL');
  assert.deepEqual(explicitCover.map((p) => [p.id, p.uri, p.role]), [
    ['A001', 'media/cover.pl-PL.svg', 'cover'],
    ['A002', 'media/gallery.png', 'gallery'],
  ]);

  const alsoLinkedCover = resolveScenePictures(
    { id: 'SC001', cover_asset: 'A001' },
    [{ ...assets[0], used_in_scenes: ['SC001'] }, assets[1]],
    'en-US',
  );
  assert.deepEqual(alsoLinkedCover.map((p) => p.id), ['A001', 'A002']);

  const legacyFallback = resolveScenePictures({ id: 'SC001' }, assets, 'en-US');
  assert.deepEqual(legacyFallback.map((p) => [p.id, p.role]), [['A002', 'cover']]);

  assert.deepEqual(resolveScenePictures({ id: 'SC002' }, assets, 'en-US'), []);
});
