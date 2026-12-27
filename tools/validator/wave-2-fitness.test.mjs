// @ts-check
// Standalone schema and semantic verdicts over the shared Wave 2 fixtures.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import { resolveDefaultSchemasDir, validateNarrative } from './index.mjs';
import {
  branchingScenes,
  branchingVariants,
  buildModel,
  nar01Storyworld,
  nar02Storyworld,
  nar03Storyworld,
  nar04Scenes,
  nar04Script,
  nar05Storyworld,
  nar06Storyworld,
  nar07Parts,
  nar08Parts,
  nar08FilmModel,
  nar09Parts,
  nar12Parts,
} from './wave-2-fitness.cases.mjs';

const VALIDATOR_DIR = path.dirname(fileURLToPath(import.meta.url));
const SCHEMAS_DIR = resolveDefaultSchemasDir(VALIDATOR_DIR);

/**
 * @param {import('node:test').TestContext} context
 * @param {Record<string, Record<string, unknown>>} files
 */
function validate(context, files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'narrative-wave-2-'));
  context.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [relPath, doc] of Object.entries(files)) {
    const full = path.join(dir, relPath);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, YAML.stringify(doc), 'utf8');
  }
  return validateNarrative({ modelPath: dir, schemasPath: SCHEMAS_DIR });
}

/**
 * @param {{ findings: Array<{ layer: string, severity: string, message: string }> }} report
 */
function schemaErrors(report) {
  return report.findings.filter((finding) => finding.layer === 'schema' && finding.severity === 'error');
}

/**
 * @param {{ findings: Array<{ layer: string, severity: string, message: string }> }} report
 * @param {string} fragment
 */
function refusedAt(report, fragment) {
  return schemaErrors(report).some((finding) => finding.message.includes(fragment));
}

/** @param {any} value */
function clone(value) {
  return structuredClone(value);
}

/** @param {ReturnType<typeof validate>} report @param {string} code */
function findingsFor(report, code) {
  return report.findings.filter((finding) => finding.code === code);
}

test('NAR-01 kinship kinds validate, and a kind outside the vocabulary is refused', (t) => {
  assert.deepEqual(schemaErrors(validate(t, buildModel({ storyworld: nar01Storyworld() }))), []);
  const cycle = nar01Storyworld();
  cycle.character_relations.push({ id: 'CRL004', from_character_ref: 'CHR002', to_character_ref: 'CHR001', kind: 'parent_of' });
  assert.deepEqual(findingsFor(validate(t, buildModel({ storyworld: cycle })), 'relation_parent_cycle')
    .map(({ severity, path }) => [severity, path]), [['error', 'character_relations[3].kind']]);
  const reversed = nar01Storyworld();
  reversed.character_relations.push({ id: 'CRL004', from_character_ref: 'CHR003', to_character_ref: 'CHR002', kind: 'sibling_of' });
  assert.deepEqual(findingsFor(validate(t, buildModel({ storyworld: reversed })), 'relation_symmetric_duplicate')
    .map(({ severity, path }) => [severity, path]), [['warning', 'character_relations[3].kind']]);
  const childOf = nar01Storyworld();
  /** @type {any[]} */ (childOf.character_relations)[0].kind = 'child_of';
  assert.ok(refusedAt(validate(t, buildModel({ storyworld: childOf })), '/character_relations/0/kind'));
});

test('NAR-02 untold events validate without a telling scene, and the four schema counterexamples are refused', (t) => {
  const parts = { scenes: branchingScenes(), variants: branchingVariants() };
  const positive = validate(t, buildModel({ ...parts, storyworld: nar02Storyworld() }));
  assert.deepEqual(schemaErrors(positive), []);
  const [attic, market] = positive.story_deliveries ?? [];
  assert.deepEqual(attic.event_requirements.filter((row) => row.event_id === 'EVT013'), [
    { event_id: 'EVT013', required_event_id: 'EVT012', status: 'satisfied' },
    { event_id: 'EVT013', required_event_id: 'EVT010', status: 'satisfied', reason: 'untold' },
  ]);
  assert.deepEqual(market.event_requirements.find((row) => row.required_event_id === 'EVT012'), {
    event_id: 'EVT013', required_event_id: 'EVT012', status: 'violation', reason: 'absent_in_delivery',
  });
  assert.deepEqual(positive.story_graph_event_requirements?.find((row) => row.required_event_id === 'EVT012'), {
    event_id: 'EVT013',
    required_event_id: 'EVT012',
    status: 'violation',
    witness: { transitionIds: ['TR000', 'TR002', 'TR004'] },
  });
  const missing = nar02Storyworld();
  missing.story_events[1].occurs_in = 'SC999';
  assert.ok(findingsFor(validate(t, buildModel({ ...parts, storyworld: missing })), 'missing_reference')
    .some((finding) => finding.path === 'story_events[1].occurs_in'));
  /** @type {Array<[(events: any[]) => void, string]>} */
  const cases = [
    [(events) => { events[0].occurs_in = 'SC001'; }, '/story_events/0'],
    [(events) => { events[2].required_characters = ['CHR001']; }, '/story_events/2'],
    [(events) => { events[0].on_transitions = ['TR001']; }, '/story_events/0'],
    [(events) => { delete events[0].untold; }, "must have required property 'occurs_in'"],
  ];
  for (const [mutate, fragment] of cases) {
    const storyworld = nar02Storyworld();
    mutate(/** @type {any[]} */ (storyworld.story_events));
    assert.ok(refusedAt(validate(t, buildModel({ ...parts, storyworld })), fragment), fragment);
  }
});

test('NAR-03 dreamed and imagined events validate, an object effect or an unknown modality is refused', (t) => {
  const positive = validate(t, buildModel({ storyworld: nar03Storyworld() }));
  assert.deepEqual(schemaErrors(positive), []);
  assert.deepEqual(positive.story_deliveries?.[0]?.event_requirements, [
    { event_id: 'EVT021', required_event_id: 'EVT020', status: 'satisfied' },
  ]);
  const withEffects = /** @type {any} */ (nar03Storyworld());
  withEffects.story_objects = [{ id: 'OBJ001', name: 'Barn key' }];
  withEffects.story_events[0].object_effects = [{ object: 'OBJ001', action: 'acquire', to: 'CHR001' }];
  assert.ok(refusedAt(validate(t, buildModel({ storyworld: withEffects })), '/story_events/0'));
  const actual = /** @type {any} */ (nar03Storyworld());
  actual.story_events[0].modality = 'actual';
  assert.ok(refusedAt(validate(t, buildModel({ storyworld: actual })), '/story_events/0/modality'));
});

test('NAR-04 a basis and evidence validate on tension, a promise and a wording entry; a basis alone states no wording fact', (t) => {
  assert.deepEqual(schemaErrors(validate(t, buildModel({ scenes: nar04Scenes(), script: nar04Script() }))), []);
  const badScenes = nar04Scenes();
  badScenes.scenes[2].tension_evidence = ['E999'];
  badScenes.dramatic_promises[0].evidence = ['E999'];
  const badScript = nar04Script();
  badScript.script.character_wording[0].evidence = ['E999'];
  const missing = validate(t, buildModel({ scenes: badScenes, script: badScript }));
  assert.deepEqual(findingsFor(missing, 'missing_reference').map((finding) => finding.path).sort(), [
    'dramatic_promises[0].evidence[0]',
    'scenes[2].tension_evidence[0]',
    'script.character_wording[0].evidence[0]',
  ]);
  const withoutLevel = /** @type {any} */ (nar04Scenes());
  delete withoutLevel.scenes[2].tension_level;
  assert.ok(refusedAt(validate(t, buildModel({ scenes: withoutLevel })), '/scenes/2'));
  const basisOnly = /** @type {any} */ (nar04Script());
  basisOnly.script.character_wording = [{ character_ref: 'CHR001', basis: 'Tak opisuje ją powieść.' }];
  assert.ok(refusedAt(validate(t, buildModel({ script: basisOnly })), 'character_wording/0'));
  assert.deepEqual(schemaErrors(validate(t, buildModel({}))), []);
});

test('NAR-05 a steadfast character validates, and a character with an arc and a steadfast state is refused', (t) => {
  const positive = validate(t, buildModel({ storyworld: nar05Storyworld() }));
  assert.deepEqual(schemaErrors(positive), []);
  const statuses = new Map(positive.character_change?.map((row) => [row.character_id, row.change]));
  assert.equal(statuses.get('CHR001'), 'changes');
  assert.equal(statuses.get('CHR004'), 'steadfast');
  assert.equal(statuses.get('CHR005'), 'not_recorded');
  const both = /** @type {any} */ (nar05Storyworld());
  both.characters[0].steadfast = { state: 'Never changes.' };
  assert.ok(refusedAt(validate(t, buildModel({ storyworld: both })), '/characters/0'));
});

test('NAR-06 story facts validate, and an untold event cannot reveal a fact to the audience', (t) => {
  const parts = { scenes: branchingScenes(), variants: branchingVariants() };
  const positive = validate(t, buildModel({ ...parts, storyworld: nar06Storyworld() }));
  assert.deepEqual(schemaErrors(positive), []);
  const [attic, market] = (positive.story_deliveries ?? []).map((delivery) => delivery.story_knowledge);
  assert.deepEqual(attic.learnings.map((row) => [row.fact_id, row.learner, row.visit]), [
    ['FCT001', 'audience', 1], ['FCT001', 'CHR002', 1], ['FCT001', 'CHR001', 3],
  ]);
  assert.deepEqual(attic.by_visit[1].audience, ['FCT001']);
  assert.equal(attic.by_visit[1].characters['CHR001'], undefined);
  assert.deepEqual(attic.requirements.map((row) => [row.status, row.witness_visits]), [['satisfied', [3]]]);
  assert.deepEqual(market.findings.map((row) => [row.code, row.reason, row.delivery_id]), [
    ['fact_not_known_before_need', 'unrevealed_on_route', 'DLV002'],
  ]);

  const badRefs = nar06Storyworld();
  badRefs.story_facts[0].known_from_start = { character_refs: ['CHR999'] };
  badRefs.story_events[2].requires_known_facts[0].fact_ref = 'FCT009';
  badRefs.story_events[2].requires_known_facts[0].character_refs = ['CHR999'];
  assert.deepEqual(findingsFor(validate(t, buildModel({ ...parts, storyworld: badRefs })), 'missing_reference')
    .map((finding) => finding.path).sort(), [
      'story_events[2].requires_known_facts[0].character_refs[0]',
      'story_events[2].requires_known_facts[0].fact_ref',
      'story_facts[0].known_from_start.character_refs[0]',
    ]);
  const duplicate = nar06Storyworld();
  duplicate.story_facts.push({ id: 'FCT001', statement: 'A second statement.' });
  duplicate.story_events[2].requires_known_facts.push({ fact_ref: 'FCT001', character_refs: ['CHR001'] });
  const repeated = validate(t, buildModel({ ...parts, storyworld: duplicate }));
  assert.equal(findingsFor(repeated, 'fact_duplicate_id').length, 1);
  assert.equal(findingsFor(repeated, 'fact_listed_twice').length, 1);

  const sameScene = nar06Storyworld();
  sameScene.story_events[1].occurs_in = 'SC005';
  const unordered = validate(t, buildModel({ ...parts, storyworld: sameScene }));
  assert.equal(unordered.story_deliveries?.[0]?.story_knowledge.findings[0]?.reason, 'order_in_scene_unproven');
  const untoldAudience = /** @type {any} */ (nar06Storyworld());
  untoldAudience.story_events.push({ id: 'EVT004', title: 'An old rumour', untold: 'backstory', reveals_facts: [{ fact_ref: 'FCT001', audience: true }] });
  assert.ok(refusedAt(validate(t, buildModel({ ...parts, storyworld: untoldAudience })), '/story_events/3'));
});

test('NAR-07 a scene location validates', (t) => {
  const parts = nar07Parts();
  assert.deepEqual(schemaErrors(validate(t, buildModel(parts))), []);
  const contained = clone(parts);
  contained.storyworld.locations.push({ id: 'LOC003', name: 'Platform', part_of_location_ref: 'LOC001' });
  contained.storyworld.story_events.push({ id: 'EVT002', title: 'Ticket punched', occurs_in: 'SC001', location_ref: 'LOC003' });
  assert.deepEqual(findingsFor(validate(t, buildModel(contained)), 'storyworld_event_location_mismatch'), []);
  const mismatch = clone(parts);
  mismatch.storyworld.story_events.push({ id: 'EVT002', title: 'A car waits', occurs_in: 'SC001', location_ref: 'LOC002' });
  assert.deepEqual(findingsFor(validate(t, buildModel(mismatch)), 'storyworld_event_location_mismatch')
    .map((finding) => finding.path), ['story_events[1].location_ref']);
  parts.scenes.scenes[0].location_ref = 'LOC999';
  assert.deepEqual(findingsFor(validate(t, buildModel(parts)), 'missing_reference')
    .map((finding) => finding.path), ['scenes[0].location_ref']);
});

test('NAR-08 material outside the scenes validates, and `other` without a note is refused', (t) => {
  const parts = nar08Parts();
  assert.deepEqual(schemaErrors(validate(t, buildModel(parts))), []);
  const unselected = clone(parts);
  unselected.variants.variants[0].film.outside_scenes[2].after_scene_ref = 'SC009';
  assert.deepEqual(findingsFor(validate(t, buildModel(unselected)), 'variant_outside_scene_unselected')
    .map((finding) => finding.path), ['variants[0].film.outside_scenes[2].after_scene_ref']);
  const noNote = clone(parts);
  noNote.variants.variants[0].film.outside_scenes.push({ kind: 'other', seconds: 2 });
  assert.ok(refusedAt(validate(t, buildModel(noNote)), 'outside_scenes/3'));
  const film = validate(t, nar08FilmModel());
  assert.deepEqual(schemaErrors(film), []);
  assert.match(findingsFor(film, 'film_timing_estimate')[0].message, /3 stretch\(es\) outside the scenes = 48 s, total 51.5 s/);
  assert.equal(findingsFor(film, 'film_timing_over_max').length, 1);
});

test('NAR-09 a measured-only timed scene validates, and a timed scene with neither length is refused as before', (t) => {
  const parts = nar09Parts();
  assert.deepEqual(schemaErrors(validate(t, buildModel(parts))), []);
  const positive = validate(t, buildModel(parts));
  assert.equal(findingsFor(positive, 'variant_missing_timebox').length, 0);
  assert.match(findingsFor(positive, 'variant_under_duration')[0].message, /sum to 3.91 minutes/);
  const neither = clone(parts);
  neither.scenes.scenes.push({ id: 'SC004', title: 'Scene 4', role: 'teach', covers: {} });
  const messages = validate(t, buildModel(neither)).findings.map((finding) => finding.message);
  assert.ok(messages.includes("orchestration.scenes: /scenes/3 -> must have required property 'timebox'"));
});

test('NAR-12 a record title for a character relation validates', (t) => {
  const parts = nar12Parts();
  assert.deepEqual(schemaErrors(validate(t, buildModel(parts))), []);
  parts.script.script.record_titles[0].target_ref = 'CRL999';
  assert.deepEqual(findingsFor(validate(t, buildModel(parts)), 'missing_reference')
    .map((finding) => finding.path), ['script.record_titles[0].target_ref']);
});
