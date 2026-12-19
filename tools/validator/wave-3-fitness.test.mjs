// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import YAML from 'yaml';
import { projectSchemaFile } from '../port/project-schema.mjs';
import { extractNarrativeOccurrences, readNarrativeSource, resolveDefaultSchemasDir, validateNarrative } from './index.mjs';
import {
  accountCases, accounts, descriptionPointers, SCENES_FILE, sceneIntentCases, STORYWORLD_FILE,
  viewpointCases, wave3Model, wave3RouteModel,
} from './wave-3-fitness.cases.mjs';

const schemasPath = resolveDefaultSchemasDir();
const dispatches = ['linear', 'graph'];

function validate(context, files) {
  const modelPath = fs.mkdtempSync(path.join(os.tmpdir(), 'narrative-wave-3-'));
  context.after(() => fs.rmSync(modelPath, { recursive: true, force: true }));
  for (const [relative, doc] of Object.entries(files)) {
    const file = path.join(modelPath, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, YAML.stringify(doc));
  }
  return {
    report: validateNarrative({ modelPath, schemasPath }),
    source: readNarrativeSource(modelPath),
  };
}

function findingsAt(report, code) {
  return report.findings.filter((finding) => finding.file === SCENES_FILE && finding.code === code)
    .map(({ code: findingCode, path: yamlPath, severity }) => [findingCode, yamlPath, severity]);
}

for (const [name, cases] of Object.entries({
  'Scene intents': sceneIntentCases,
  Viewpoint: viewpointCases,
  Accounts: accountCases,
})) {
  test(`${name} preserves authored scene values and rejects invalid annotations on both scene dispatches`, (context) => {
    for (const dispatch of dispatches) {
      for (const annotations of cases.positive) {
        const files = wave3Model(dispatch, annotations);
        const { report, source } = validate(context, files);
        assert.equal(report.exit_code, 0, JSON.stringify(report.findings));
        const occurrences = extractNarrativeOccurrences(source);
        const scene = occurrences.entityOccurrences.find((item) => item.id === 'SC001');
        assert.deepEqual(scene.data, files[SCENES_FILE].scenes[0]);
        if (annotations.scene_intents?.length === 2 && annotations.scene_intents[0].opposed_by_character_refs) {
          const opponents = occurrences.references.filter((ref) => ref.relationType === 'scene_intent_opposed_by');
          assert.deepEqual(opponents.map((ref) => ref.targetId), annotations.scene_intents.flatMap((intent) => intent.opposed_by_character_refs ?? []));
        }
        if (annotations.viewpoint?.mode === 'internal') {
          const focal = occurrences.references.find((ref) => ref.relationType === 'scene_viewpoint_character');
          assert.equal(focal.targetId, 'CHR001');
          assert.equal(occurrences.entityOccurrences.find((item) => item.id === 'CHR003').data.story_role, 'narrator');
        }
      }
      for (const fixture of cases.shape) {
        const { report } = validate(context, wave3Model(dispatch, fixture.value));
        assert.equal(report.exit_code, 1);
        assert.ok(findingsAt(report, 'schema_violation').some(([, location, severity]) =>
          location === fixture.path && severity === 'error'), JSON.stringify(report.findings));
      }
      for (const fixture of cases.semantic) {
        const { report } = validate(context, wave3Model(dispatch, fixture.value));
        assert.equal(report.exit_code, 1);
        assert.deepEqual(findingsAt(report, fixture.code), [[fixture.code, fixture.path, 'error']]);
      }
    }
  });
}

test('scopes account pairs by scene and leaves disclosure and facts unchanged', (context) => {
  for (const dispatch of dispatches) {
    const files = wave3Model(dispatch, { accounts });
    files[SCENES_FILE].scenes[1].accounts = [accounts[0]];
    const { report, source } = validate(context, files);
    assert.equal(report.exit_code, 0, JSON.stringify(report.findings));
    const references = extractNarrativeOccurrences(source).references.filter((ref) => ref.relationType === 'scene_account_fact');
    assert.deepEqual(references.map((ref) => [ref.location.path, ref.targetId]), [
      ['scenes[0].accounts[0].fact_ref', 'FCT001'],
      ['scenes[0].accounts[1].fact_ref', 'FCT001'],
      ['scenes[1].accounts[0].fact_ref', 'FCT001'],
    ]);

    files[STORYWORLD_FILE].story_facts.push({ id: 'FCT001', statement: 'A second fact.' });
    files[STORYWORLD_FILE].characters.push({ id: 'CHR001', name: 'Another character' });
    const ambiguous = validate(context, files).report;
    assert.deepEqual(findingsAt(ambiguous, 'ambiguous_reference').map(([, location]) => location), [
      'scenes[0].accounts[0].source_character_ref', 'scenes[0].accounts[0].fact_ref',
      'scenes[0].accounts[1].fact_ref', 'scenes[1].accounts[0].source_character_ref',
      'scenes[1].accounts[0].fact_ref',
    ]);
  }

  const before = validate(context, wave3RouteModel(false));
  const after = validate(context, wave3RouteModel(true));
  assert.deepEqual(after.report.findings, before.report.findings);
  assert.deepEqual(after.report.story_deliveries, before.report.story_deliveries);
  assert.deepEqual(after.source.pointers.find((pointer) => pointer.label === 'knowledge.storyworld').content,
    before.source.pointers.find((pointer) => pointer.label === 'knowledge.storyworld').content);
  const [attic, market] = after.report.story_deliveries;
  for (const [delivery, id, status] of [[attic, 'DLV001', 'satisfied'], [market, 'DLV002', 'violation']]) {
    assert.equal(delivery.delivery_id, id);
    assert.deepEqual(delivery.story_knowledge.by_visit.find(({ visit }) => visit === 4).audience, ['FCT001']);
    assert.equal(delivery.story_knowledge.requirements[0].status, status);
  }
  assert.equal(attic.story_knowledge.findings.length, 0);
  assert.ok(market.story_knowledge.findings.some(({ code, path: location, reason }) =>
    code === 'fact_not_known_before_need' && location === 'story_events[2].requires_known_facts[0]' && reason === 'unrevealed_on_route'));
});

// Keyword hashes come from the public 1.8.7 schemas. The snapshot checked against them
// is from 1.8.8, the release that expanded these descriptions.
const baseline = {
  'intent/narrative.intent.schema.yaml': {
    schema: '34fa3271607ea0e0b4da9507d0facc8e0027d4bd422ff6c5576dbda4c489d1da',
    descriptions: ["01fe010b5fdf7fda","5f1cb650f2341226"],
  },
  'knowledge/narrative.claims.schema.yaml': {
    schema: 'f2ae241b0ddab4010cef0f5ddd2b097c7dd9614492348045a00f29403c651bda',
    descriptions: ["8f20e12dca54335b","ce39fb37f1cd5c54","18bccc58ef5b647a","44bd311a6fc4606a"],
  },
  'knowledge/narrative.concepts.schema.yaml': {
    schema: 'c4d064aff5ee0cfcbe2911539a32ab6281df3d9fae6f172671b9fff10e584663',
    descriptions: ["523ccc71ca31f1c8","5cbdfd297250738e","dc2990f8dab288ef","e654db05a085474f","1bc08c705c4ce184","44bd311a6fc4606a"],
  },
  'delivery/narrative.script.schema.yaml': {
    schema: 'bd27ec17ed0190fe2c54231e6681098db9877949923527d641dfae99f3cbf5c9',
    descriptions: ["7d0f9e5ecd753d1c","56d915af1d3593cd","f0cdf8b8ea643236","be8a84eb539c87e5"],
  },
};

const hash = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

// Traverse subschemas so a property named "description" or literal data keeps its meaning.
function removeDescriptionProse(schema) {
  if (schema === null) return;
  if (typeof schema !== 'object') return;
  delete schema.description;
  for (const keyword of ['properties', 'patternProperties', '$defs', 'dependentSchemas']) {
    for (const child of Object.values(schema[keyword] ?? {})) {
      removeDescriptionProse(child);
    }
  }
  for (const keyword of [
    'items', 'additionalProperties', 'contains', 'propertyNames', 'not', 'if', 'then', 'else',
    'unevaluatedItems', 'unevaluatedProperties', 'contentSchema',
  ]) {
    removeDescriptionProse(schema[keyword]);
  }
  for (const keyword of ['prefixItems', 'allOf', 'anyOf', 'oneOf']) {
    for (const child of schema[keyword] ?? []) {
      removeDescriptionProse(child);
    }
  }
}

test('descriptions improve the approved fields while preserving validation keywords', () => {
  const snapshot = new URL('./wave-3-public-1.8.8.schemas.json', import.meta.url);
  const historical = JSON.parse(fs.readFileSync(snapshot, 'utf8'));
  const historicalById = new Map(historical.map((schema) => [schema.$id, schema]));
  assert.equal(historicalById.size, Object.keys(baseline).length);

  for (const [file, pointers] of Object.entries(descriptionPointers)) {
    const current = YAML.parse(projectSchemaFile(path.join(schemasPath, file)));
    const snapshotSchema = historicalById.get(current.$id);
    assert.ok(snapshotSchema, file);
    for (const schema of [current, snapshotSchema]) {
      for (const [index, pointer] of pointers.entries()) {
        const field = pointer.slice(1).split('/').reduce((node, key) => node[key], schema);
        assert.ok(field.description.trim().split(/\s+/u).length >= 8, `${file}${pointer}`);
        assert.notEqual(hash(field.description).slice(0, 16), baseline[file].descriptions[index], `${file}${pointer}`);
      }
    }
    delete snapshotSchema['x-gdsm'];
    removeDescriptionProse(snapshotSchema);
    assert.equal(hash(snapshotSchema), baseline[file].schema, file);
  }
});
