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

// Public schema hashes omit the listed descriptions, which have separate comparison pins.
const baseline = {
  'intent/narrative.intent.schema.yaml': {
    schema: '6706b557435e24717f5ee738692a98ec5b0ae4bc1c6e925779886fd025c50c1d',
    descriptions: ["01fe010b5fdf7fda","5f1cb650f2341226"],
  },
  'knowledge/narrative.claims.schema.yaml': {
    schema: '70ca6a4cc18018528b78404a82b5dd2a625007c6bdee75a3b45634eb815d0cdc',
    descriptions: ["8f20e12dca54335b","ce39fb37f1cd5c54","18bccc58ef5b647a","44bd311a6fc4606a"],
  },
  'knowledge/narrative.concepts.schema.yaml': {
    schema: 'a5e72a5766a4970b4333d1869d5d694dbe9c009363e272eca78459e87094484f',
    descriptions: ["523ccc71ca31f1c8","5cbdfd297250738e","dc2990f8dab288ef","e654db05a085474f","1bc08c705c4ce184","44bd311a6fc4606a"],
  },
  'delivery/narrative.script.schema.yaml': {
    schema: 'ce0393d9065a8bfa17a4632bf4033bab45574fe54a09b04726031bfd5bb9d235',
    descriptions: ["7d0f9e5ecd753d1c","56d915af1d3593cd","f0cdf8b8ea643236","be8a84eb539c87e5"],
  },
};

const hash = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

test('descriptions improve the approved fields while preserving validation keywords', () => {
  for (const [file, pointers] of Object.entries(descriptionPointers)) {
    const schema = YAML.parse(projectSchemaFile(path.join(schemasPath, file)));
    for (const [index, pointer] of pointers.entries()) {
      const field = pointer.slice(1).split('/').reduce((node, key) => node[key], schema);
      assert.ok(field.description.trim().split(/\s+/u).length >= 8, `${file}${pointer}`);
      assert.notEqual(hash(field.description).slice(0, 16), baseline[file].descriptions[index], `${file}${pointer}`);
      delete field.description;
    }
    if (file === 'knowledge/narrative.claims.schema.yaml' && schema.properties.claims.items.properties.theme_refs) {
      // The next additive release lets a claim cite a theme. Compare the original Wave 3 shape.
      delete schema.properties.claims.items.properties.theme_refs;
      assert.equal(schema['x-gdsm'].version, '1.1.0');
      schema['x-gdsm'].version = '1.0.0';
    }
    assert.equal(hash(schema), baseline[file].schema, file);
  }
});
