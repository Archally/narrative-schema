// @ts-check
// Narrative 1.8.7 semantic validation suite for CQ-LOC04..CQ-LOC08:
// nested scenic elements, ownership & picture checks, containment & cycles,
// scene-wide & event-scoped fixture use, world physical connections, SOL SCE localization,
// browser-safety, and 1.8.6 example non-regression.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import { schemaVersionFinding } from './core/suite-releases.mjs';
import { loadNarrativeSchemaRegistry, resolveDefaultSchemasDir, validateNarrative } from './index.mjs';
import { extractNarrativeOccurrences } from './core/occurrences.mjs';
import { readNarrativeSource } from './core/reader.mjs';
import {
  checkLocationSemantics,
  indexLocationGeography,
  resolveEventEffectivePlaces,
  resolveSceneEffectivePlacePhases,
} from './core/route-places.mjs';
import { recordOverlayKind, recordTitleKind } from './core/record-titles.mjs';
import { resolveLocalizedRecordField } from './core/wave1-checks.mjs';
import { ONE_PIXEL_PNG_BASE64, cloneData } from './script-overlay-fitness.cases.mjs';

const VALIDATOR_DIR = path.dirname(fileURLToPath(import.meta.url));
const SCHEMAS_DIR = resolveDefaultSchemasDir(VALIDATOR_DIR);
const MONOREPO_LAYOUT = path.basename(SCHEMAS_DIR) === 'schema';
const EXAMPLES_DIR = path.resolve(SCHEMAS_DIR, MONOREPO_LAYOUT ? '../examples' : '../../examples');
const ONE_PIXEL_PNG = Buffer.from(ONE_PIXEL_PNG_BASE64, 'base64');

/**
 * @param {import('node:test').TestContext} context
 * @param {Record<string, Record<string, unknown>>} files
 * @param {{ writePng?: boolean }} [options]
 */
function runValidation(context, files, options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'narrative-loc187-'));
  context.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [relPath, doc] of Object.entries(files)) {
    const full = path.join(dir, relPath);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, YAML.stringify(doc), 'utf8');
  }
  if (options.writePng !== false) {
    const pngPath = path.join(dir, 'media', 'fixture.png');
    fs.mkdirSync(path.dirname(pngPath), { recursive: true });
    fs.writeFileSync(pngPath, ONE_PIXEL_PNG);
  }
  return { dir, report: validateNarrative({ modelPath: dir, schemasPath: SCHEMAS_DIR }) };
}

/**
 * Build a minimal clean 1.8.7 linear model with locations, containment, scenic elements,
 * physical connections, scenes, screenplay, and EN/PL scripts.
 */
function buildLinearModel() {
  return {
    'narrative.yaml': {
      version: '1.0.0',
      id: 'N187',
      name: 'Cottage Locations 1.8.7',
      planes: {
        intent: { folder: 'intent', intent: 'intent/intent.yaml' },
        knowledge: {
          folder: 'knowledge',
          concepts: 'knowledge/concepts.yaml',
          claims: 'knowledge/claims.yaml',
          evidence: 'knowledge/evidence.yaml',
          assets: 'knowledge/assets.yaml',
          storyworld: 'knowledge/storyworld.yaml',
        },
        orchestration: {
          folder: 'orchestration',
          scenes: 'orchestration/scenes.yaml',
          screenplay: 'orchestration/screenplay.yaml',
        },
        delivery: {
          folder: 'delivery',
          scripts: ['delivery/script.en-US.yaml', 'delivery/script.pl-PL.yaml'],
          variants: 'delivery/variants.yaml',
        },
        assurance: {
          folder: 'assurance',
          qa: 'assurance/qa.yaml',
        },
      },
    },
    'assurance/qa.yaml': { version: '1.0.0', qa: [] },
    'intent/intent.yaml': {
      version: '1.0.0',
      topic_statement: 'Locations, fixed fixtures, and world ways.',
      audience: { level: 'mixed', roles: ['reader'] },
      goals: [{ id: 'G001', statement: 'Track places and fixtures honestly.', priority: 'must' }],
      constraints: { language: 'en-US', format: 'reading_outline' },
      north_star: { statement: 'Places and fixtures stay consistent.' },
    },
    'knowledge/concepts.yaml': { version: '1.0.0', concepts: [] },
    'knowledge/claims.yaml': { version: '1.0.0', claims: [] },
    'knowledge/evidence.yaml': { version: '1.0.0', evidence: [] },
    'knowledge/assets.yaml': {
      version: '1.0.0',
      assets: [
        {
          id: 'A001',
          title: 'Canopy bed picture',
          kind: 'example',
          illustrates: {},
          media: { source: { file: 'media/fixture.png' }, alt: 'Wooden canopy bed.' },
        },
        {
          id: 'A002',
          title: 'Not a picture asset',
          kind: 'example',
          illustrates: {},
          content: 'Just text with no media file.',
        },
      ],
    },
    'knowledge/storyworld.yaml': {
      version: '1.0.0',
      characters: [
        { id: 'CHR001', name: 'Little Red', appearances: [{ scene: 'SC001', presence: 'on_screen' }] },
      ],
      story_objects: [
        { id: 'OBJ001', name: 'Wicker basket', initial_holder: 'CHR001' },
      ],
      locations: [
        { id: 'LOC001', name: 'Woodland Valley' },
        { id: 'LOC002', name: 'Forest Path', part_of_location_ref: 'LOC001' },
        {
          id: 'LOC003',
          name: 'House Beyond the Mill',
          part_of_location_ref: 'LOC001',
          picture_asset: 'A001',
          scenic_elements: [
            {
              id: 'SCE001',
              name: 'Canopy bed',
              summary: 'Heavy wooden bed against the far wall.',
              picture_asset: 'A001',
            },
            {
              id: 'SCE002',
              name: 'Cottage window',
              summary: 'Tall shuttered window facing the mill.',
            },
          ],
        },
        {
          id: 'LOC004',
          name: 'Grandmother Bedroom',
          part_of_location_ref: 'LOC003',
        },
      ],
      physical_connections: [
        { name: 'Forest shortcut', from_location_ref: 'LOC002', to_location_ref: 'LOC003' },
        { name: 'Mill road', from_location_ref: 'LOC002', to_location_ref: 'LOC003' },
        { name: 'Forest shortcut', from_location_ref: 'LOC003', to_location_ref: 'LOC002' },
      ],
      story_events: [
        {
          id: 'EVT006',
          title: 'The wolf hides beneath the quilt',
          occurs_in: 'SC006',
          location_ref: 'LOC004',
          scenic_element_refs: ['SCE001'],
        },
      ],
    },
    'orchestration/scenes.yaml': {
      version: '1.0.0',
      narrative_arc: 'journey',
      timing: 'untimed',
      scenes: [
        {
          id: 'SC001',
          title: 'Walking the path',
          role: 'setup',
          location_ref: 'LOC002',
          supports_goals: ['G001'],
          covers: {},
        },
        {
          id: 'SC006',
          title: 'Inside the bedroom',
          role: 'turn',
          location_ref: 'LOC004',
          supports_goals: ['G001'],
          covers: {},
        },
      ],
    },
    'orchestration/screenplay.yaml': {
      version: '1.0.0',
      scenes: [
        {
          scene_ref: 'SC001',
          setting: { place: 'exterior', location_ref: 'LOC002', time: 'day' },
          blocks: [{ id: 'SB001', kind: 'action' }],
        },
        {
          scene_ref: 'SC006',
          setting: { place: 'interior', location_ref: 'LOC004', time: 'day' },
          blocks: [{ id: 'SB002', kind: 'action' }],
        },
      ],
    },
    'delivery/variants.yaml': {
      version: '1.0.0',
      variants: [
        { id: 'DLV001', name: 'English reading', language: 'en-US', scene_selection: { scene_ids: ['SC001', 'SC006'] } },
        { id: 'DLV002', name: 'Polish reading', language: 'pl-PL', scene_selection: { scene_ids: ['SC001', 'SC006'] } },
      ],
    },
    'delivery/script.en-US.yaml': {
      version: '1.0.0',
      generation: { status: 'approved' },
      voice: { language: 'en-US' },
      script: {
        screenplay: [
          { block_ref: 'SB001', text: 'Red walks along the forest path.' },
          { block_ref: 'SB002', text: 'The wolf climbs into the canopy bed.' },
        ],
      },
    },
    'delivery/script.pl-PL.yaml': {
      version: '1.0.0',
      generation: { status: 'approved' },
      voice: { language: 'pl-PL' },
      script: {
        screenplay: [
          { block_ref: 'SB001', text: 'Kapturek idzie leśną ścieżką.' },
          { block_ref: 'SB002', text: 'Wilk kładzie się w łożu z baldachimem.' },
        ],
        record_titles: [
          { target_ref: 'SCE001', title: 'Łoże z baldachimem' },
        ],
        record_overlays: [
          { target_ref: 'SCE001', summary: 'Ciężkie drewniane łoże pod daleką ścianą.' },
        ],
      },
    },
  };
}

/**
 * Build a branching 1.8.7 model with route_settings for conflicting-phase and scoped-event checks.
 */
function buildBranchingModel() {
  const files = buildLinearModel();
  files['orchestration/scenes.yaml'] = {
    version: '1.1.0',
    narrative_arc: 'journey',
    timing: 'untimed',
    scenes: [
      {
        id: 'SC001',
        title: 'Fork at the house',
        role: 'setup',
        location_ref: 'LOC003',
        supports_goals: ['G001'],
        covers: {},
      },
      {
        id: 'SC006',
        title: 'Ending in the woods',
        role: 'close',
        location_ref: 'LOC002',
        supports_goals: ['G001'],
        covers: {},
      },
    ],
    graph: {
      entry: 'SC001',
      endings: [{ scene_id: 'SC006', code: 'done', label: 'Story ends' }],
      transitions: [
        { id: 'TR001', from: 'SC001', to: 'SC006', kind: 'choice', label: 'Step out onto the path' },
        { id: 'TR002', from: 'SC001', to: 'SC006', kind: 'choice', label: 'Stay by the bed' },
      ],
      paths: [
        { id: 'PTH001', name: 'Path exit', transitions: ['TR001'] },
        { id: 'PTH002', name: 'Bed stay', transitions: ['TR002'] },
      ],
      main_path: 'PTH001',
    },
  };
  files['orchestration/screenplay.yaml'] = {
    version: '1.0.0',
    scenes: [
      {
        scene_ref: 'SC001',
        setting: { place: 'interior', location_ref: 'LOC003', time: 'day' },
        route_settings: [
          {
            story_transition_refs: ['TR001'],
            setting: { place: 'exterior', location_ref: 'LOC002', time: 'day' },
          },
        ],
        blocks: [
          { id: 'SB001', kind: 'action' },
          { id: 'SB003', kind: 'action', story_transition_refs: ['TR001'] },
        ],
      },
      {
        scene_ref: 'SC006',
        setting: { place: 'exterior', location_ref: 'LOC002', time: 'day' },
        blocks: [{ id: 'SB002', kind: 'action' }],
      },
    ],
  };
  files['knowledge/storyworld.yaml'].story_events = [
    {
      id: 'EVT006',
      title: 'Inspect the bed before leaving',
      occurs_in: 'SC001',
      on_transitions: ['TR002'],
      scenic_element_refs: ['SCE001'],
    },
  ];
  files['delivery/script.en-US.yaml'].script.screenplay.push({ block_ref: 'SB003', text: 'Stepping outside.' });
  files['delivery/script.pl-PL.yaml'].script.screenplay.push({ block_ref: 'SB003', text: 'Wyjście na zewnątrz.' });
  files['delivery/variants.yaml'].variants = [
    { id: 'DLV001', name: 'English path', language: 'en-US', path_ref: 'PTH001', scene_selection: { scene_ids: ['SC001', 'SC006'] } },
    { id: 'DLV002', name: 'Polish path', language: 'pl-PL', path_ref: 'PTH002', scene_selection: { scene_ids: ['SC001', 'SC006'] } },
  ];
  return files;
}

test('shared browser-imported validator core modules contain zero node:* imports and zero em dashes', () => {
  const browserCoreFiles = [
    'occurrences.mjs',
    'picture-contract.mjs',
    'route-places.mjs',
    'record-titles.mjs',
    'story-time.mjs',
    'wave1-checks.mjs',
    'wave2-checks.mjs',
  ];
  for (const name of browserCoreFiles) {
    const content = fs.readFileSync(path.join(VALIDATOR_DIR, 'core', name), 'utf8');
    assert.doesNotMatch(content, /\bfrom\s+['"]node:/, `${name} must stay browser-safe`);
    assert.doesNotMatch(content, /\u2014/, `${name} must contain zero em dashes`);
  }
  const extraChecked = [
    path.join(VALIDATOR_DIR, 'core', 'route-places.d.mts'),
    path.join(VALIDATOR_DIR, 'locations-187-semantics.test.mjs'),
    path.resolve(VALIDATOR_DIR, '..', 'model-builder', 'index.mjs'),
    path.resolve(VALIDATOR_DIR, '..', 'next-id', 'index.mjs'),
  ];
  for (const fullPath of extraChecked) {
    const content = fs.readFileSync(fullPath, 'utf8');
    assert.doesNotMatch(content, /\u2014/, `${fullPath} must contain zero em dashes`);
  }
});

test('CQ-LOC04: nested SCE ownership, picture contract, duplicate IDs, ambiguous owners, and SC vs SCE isolation', (t) => {
  // Positive witness: LOC003 owns SCE001 (with valid picture A001) and SCE002 (no picture).
  const base = buildLinearModel();
  const { dir, report } = runValidation(t, base);
  assert.equal(report.valid, true, JSON.stringify(report.findings));
  assert.equal(report.findings.length, 0, JSON.stringify(report.findings));

  const geo = indexLocationGeography(base['knowledge/storyworld.yaml']);
  assert.deepEqual(geo.locationsById.get('LOC003')?.scenicElementIds, ['SCE001', 'SCE002']);
  assert.equal(geo.scenicElementsById.get('SCE001')?.ownerLocationId, 'LOC003');
  assert.equal(geo.scenicElementsById.get('SCE001')?.path, 'locations[2].scenic_elements[0]');
  assert.equal(geo.scenicElementsById.get('SCE002')?.picture_asset, undefined);

  // Exact typed IDs: SCE never resolves as SC.
  assert.equal(recordTitleKind('SCE001'), 'scenic_element');
  assert.equal(recordTitleKind('SC001'), 'scene');
  assert.equal(recordOverlayKind('SCE001'), 'scenic_element');
  assert.equal(recordOverlayKind('SC001'), 'scene');
  const occ = extractNarrativeOccurrences(readNarrativeSource(dir));
  assert.equal(occ.entityOccurrences.find((e) => e.id === 'SCE001')?.entityType, 'scenic_element');
  assert.equal(occ.entityOccurrences.find((e) => e.id === 'SC001')?.entityType, 'scene');

  // Negative 1: duplicate SCE ID within one location.
  const dupSameLoc = cloneData(base);
  dupSameLoc['knowledge/storyworld.yaml'].locations[2].scenic_elements.push({ id: 'SCE001', name: 'Duplicate bed' });
  const dupSameReport = runValidation(t, dupSameLoc).report;
  assert.equal(dupSameReport.valid, false);
  const dupSameFinding = dupSameReport.findings.find((f) => f.code === 'storyworld_duplicate_scenic_element_id');
  assert.ok(dupSameFinding, JSON.stringify(dupSameReport.findings));
  assert.equal(dupSameFinding.severity, 'error');
  assert.equal(dupSameFinding.path, 'locations[2].scenic_elements[2].id');
  assert.equal(dupSameFinding.file, 'knowledge/storyworld.yaml');

  // Negative 2: duplicate SCE ID across two locations + reference becomes ambiguous.
  const dupAcrossLoc = cloneData(base);
  dupAcrossLoc['knowledge/storyworld.yaml'].locations[1].scenic_elements = [{ id: 'SCE001', name: 'Path bench' }];
  const dupAcrossReport = runValidation(t, dupAcrossLoc).report;
  assert.equal(dupAcrossReport.valid, false);
  const dupAcrossFinding = dupAcrossReport.findings.find((f) => f.code === 'storyworld_duplicate_scenic_element_id');
  assert.ok(dupAcrossFinding);
  assert.equal(dupAcrossFinding.severity, 'error');
  assert.equal(dupAcrossFinding.path, 'locations[2].scenic_elements[0].id');
  assert.ok(dupAcrossReport.findings.some((f) => f.code === 'ambiguous_reference' && f.path === 'story_events[0].scenic_element_refs[0]'));

  // Negative 3: ambiguous owner (duplicated LOC003 owning SCE001).
  const dupOwner = cloneData(base);
  dupOwner['knowledge/storyworld.yaml'].locations.push({ id: 'LOC003', name: 'Duplicate house' });
  const dupOwnerReport = runValidation(t, dupOwner).report;
  assert.equal(dupOwnerReport.valid, false);
  assert.ok(dupOwnerReport.findings.some((f) =>
    f.code === 'storyworld_duplicate_location_id' && f.severity === 'error' && f.path === 'locations[4].id'));
  assert.ok(dupOwnerReport.findings.some((f) =>
    f.code === 'storyworld_scenic_element_ambiguous_owner' && f.severity === 'error' && f.path === 'locations[2].scenic_elements[0]'));

  // Negative 4: dangling picture_asset on scenic element.
  const danglingPic = cloneData(base);
  danglingPic['knowledge/storyworld.yaml'].locations[2].scenic_elements[0].picture_asset = 'A999';
  const danglingPicReport = runValidation(t, danglingPic).report;
  assert.equal(danglingPicReport.valid, false);
  assert.ok(danglingPicReport.findings.some((f) =>
    f.code === 'missing_reference' && f.severity === 'error' && f.path === 'locations[2].scenic_elements[0].picture_asset'));

  // Negative 5: non-picture asset (quote) on scenic element.
  const nonPic = cloneData(base);
  nonPic['knowledge/storyworld.yaml'].locations[2].scenic_elements[0].picture_asset = 'A002';
  const nonPicReport = runValidation(t, nonPic).report;
  assert.equal(nonPicReport.valid, false);
  assert.ok(nonPicReport.findings.some((f) =>
    f.code === 'story_picture_asset_not_picture' && f.severity === 'error' && f.path === 'locations[2].scenic_elements[0].picture_asset'));

  // Negative 6: missing local picture file emits warning without failing validation.
  const missingPngReport = runValidation(t, base, { writePng: false }).report;
  assert.equal(missingPngReport.valid, true);
  assert.ok(missingPngReport.findings.some((f) =>
    f.code === 'story_picture_unavailable' && f.severity === 'warning' && f.path === 'locations[2].scenic_elements[0].picture_asset'));
});

test('CQ-LOC05: scene-wide and event-scoped scenic_element_refs across linear, branching, conflicting phases, unknown place, untold events, and wrong-kind OBJ control', (t) => {
  // Positive 1: direct scene-wide use on child location (LOC004 is part of LOC003 which owns SCE001/SCE002).
  const directValid = buildLinearModel();
  directValid['orchestration/scenes.yaml'].scenes[1].scenic_element_refs = ['SCE002'];
  const directValidReport = runValidation(t, directValid).report;
  assert.equal(directValidReport.valid, true, JSON.stringify(directValidReport.findings));
  assert.equal(directValidReport.findings.length, 0);

  // Positive 2: branching scoped event on TR002 uses LOC003 fixture cleanly (TR001 shifts to LOC002, TR002 stays at LOC003).
  const branchingBase = buildBranchingModel();
  const branchingValidReport = runValidation(t, branchingBase).report;
  assert.equal(branchingValidReport.valid, true, JSON.stringify(branchingValidReport.findings));
  assert.equal(branchingValidReport.findings.length, 0);

  // Positive 3: untold event with explicit matching location_ref.
  const untoldValid = buildLinearModel();
  untoldValid['knowledge/storyworld.yaml'].story_events.push({
    id: 'EVT007',
    title: 'Shutters latched earlier off screen',
    untold: 'off_screen',
    location_ref: 'LOC003',
    scenic_element_refs: ['SCE002'],
  });
  const untoldValidReport = runValidation(t, untoldValid).report;
  assert.equal(untoldValidReport.valid, true, JSON.stringify(untoldValidReport.findings));
  assert.equal(untoldValidReport.findings.length, 0);

  // Negative 1: wrong-kind OBJ001 in scenes[].scenic_element_refs (control).
  const wrongObjScene = buildLinearModel();
  wrongObjScene['orchestration/scenes.yaml'].scenes[1].scenic_element_refs = ['OBJ001'];
  const wrongObjReport = runValidation(t, wrongObjScene).report;
  assert.equal(wrongObjReport.valid, false);
  assert.ok(wrongObjReport.findings.some((f) =>
    f.code === 'invalid_reference_kind' && f.severity === 'error' && f.path === 'scenes[1].scenic_element_refs[0]' && f.message.includes('story_object')));

  // Negative 2: wrong-kind SC001 in story_events[].scenic_element_refs (SCE never resolves as SC).
  const wrongScEvent = buildLinearModel();
  wrongScEvent['knowledge/storyworld.yaml'].story_events[0].scenic_element_refs = ['SC001'];
  const wrongScReport = runValidation(t, wrongScEvent).report;
  assert.equal(wrongScReport.valid, false);
  assert.ok(wrongScReport.findings.some((f) =>
    f.code === 'invalid_reference_kind' && f.severity === 'error' && f.path === 'story_events[0].scenic_element_refs[0]' && f.message.includes('scene')));

  // Negative 3: dangling SCE999 on scene and event.
  const danglingRef = buildLinearModel();
  danglingRef['orchestration/scenes.yaml'].scenes[0].scenic_element_refs = ['SCE999'];
  danglingRef['knowledge/storyworld.yaml'].story_events[0].scenic_element_refs = ['SCE998'];
  const danglingRefReport = runValidation(t, danglingRef).report;
  assert.equal(danglingRefReport.valid, false);
  assert.ok(danglingRefReport.findings.some((f) =>
    f.code === 'missing_reference' && f.severity === 'error' && f.path === 'scenes[0].scenic_element_refs[0]'));
  assert.ok(danglingRefReport.findings.some((f) =>
    f.code === 'missing_reference' && f.severity === 'error' && f.path === 'story_events[0].scenic_element_refs[0]'));

  // Negative 4: scene-wide mismatch (SC001 at LOC002 uses SCE001 owned by LOC003).
  const sceneMismatch = buildLinearModel();
  sceneMismatch['orchestration/scenes.yaml'].scenes[0].scenic_element_refs = ['SCE001'];
  const sceneMismatchReport = runValidation(t, sceneMismatch).report;
  assert.equal(sceneMismatchReport.valid, false);
  assert.ok(sceneMismatchReport.findings.some((f) =>
    f.code === 'storyworld_scenic_element_location_mismatch' && f.severity === 'error' && f.path === 'scenes[0].scenic_element_refs[0]'));

  // Negative 5: reverse containment rejected (child LOC004 owns SCE003, parent LOC003 scene uses SCE003).
  const reverseContain = buildLinearModel();
  reverseContain['knowledge/storyworld.yaml'].locations[3].scenic_elements = [{ id: 'SCE003', name: 'Bedside lamp' }];
  reverseContain['orchestration/scenes.yaml'].scenes[1].location_ref = 'LOC003';
  reverseContain['orchestration/screenplay.yaml'].scenes[1].setting.location_ref = 'LOC003';
  reverseContain['knowledge/storyworld.yaml'].story_events[0].location_ref = 'LOC003';
  reverseContain['orchestration/scenes.yaml'].scenes[1].scenic_element_refs = ['SCE003'];
  const reverseReport = runValidation(t, reverseContain).report;
  assert.equal(reverseReport.valid, false);
  assert.ok(reverseReport.findings.some((f) =>
    f.code === 'storyworld_scenic_element_location_mismatch' && f.severity === 'error' && f.path === 'scenes[1].scenic_element_refs[0]'));

  // Negative 6: conflicting phases on branching scene (SC001 base is LOC003, closing route_setting TR001 is LOC002;
  // scene-wide SCE001 owned by LOC003 fails against the TR001 closing override phase).
  const conflictingPhase = buildBranchingModel();
  conflictingPhase['orchestration/scenes.yaml'].scenes[0].scenic_element_refs = ['SCE001'];
  const conflictingReport = runValidation(t, conflictingPhase).report;
  assert.equal(conflictingReport.valid, false);
  const phaseErr = conflictingReport.findings.find((f) =>
    f.code === 'storyworld_scenic_element_location_mismatch' && f.path === 'scenes[0].scenic_element_refs[0]');
  assert.ok(phaseErr, JSON.stringify(conflictingReport.findings));
  assert.equal(phaseErr.severity, 'error');
  assert.match(phaseErr.message, /TR001/);

  // Positive control for conflicting phases: fixture owned by common ancestor LOC001 satisfies BOTH LOC003 and LOC002!
  const ancestorFixture = buildBranchingModel();
  ancestorFixture['knowledge/storyworld.yaml'].locations[0].scenic_elements = [{ id: 'SCE010', name: 'Valley oak canopy' }];
  ancestorFixture['orchestration/scenes.yaml'].scenes[0].scenic_element_refs = ['SCE010'];
  const ancestorReport = runValidation(t, ancestorFixture).report;
  assert.equal(ancestorReport.valid, true, JSON.stringify(ancestorReport.findings));
  assert.equal(ancestorReport.findings.length, 0);

  // Negative 7: scoped event mismatch on route_setting transition TR001 (TR001 plays at LOC002, SCE001 owned by LOC003).
  const scopedEventMismatch = buildBranchingModel();
  scopedEventMismatch['knowledge/storyworld.yaml'].story_events[0].on_transitions = ['TR001'];
  const scopedMismatchReport = runValidation(t, scopedEventMismatch).report;
  assert.equal(scopedMismatchReport.valid, false);
  const scopedErr = scopedMismatchReport.findings.find((f) =>
    f.code === 'storyworld_scenic_element_location_mismatch' && f.path === 'story_events[0].scenic_element_refs[0]');
  assert.ok(scopedErr, JSON.stringify(scopedMismatchReport.findings));
  assert.equal(scopedErr.severity, 'error');
  assert.match(scopedErr.message, /TR001/);

  // Unresolved 1: scene with no known effective place emits warning, stays valid, preserves use, never fills setting.
  const unknownScenePlace = buildLinearModel();
  delete unknownScenePlace['orchestration/scenes.yaml'].scenes[0].location_ref;
  delete unknownScenePlace['orchestration/screenplay.yaml'].scenes[0].setting;
  unknownScenePlace['orchestration/scenes.yaml'].scenes[0].scenic_element_refs = ['SCE001'];
  const unknownSceneReport = runValidation(t, unknownScenePlace).report;
  assert.equal(unknownSceneReport.valid, true, JSON.stringify(unknownSceneReport.findings));
  const sceneWarn = unknownSceneReport.findings.find((f) => f.code === 'storyworld_scenic_element_place_unresolved');
  assert.ok(sceneWarn, JSON.stringify(unknownSceneReport.findings));
  assert.equal(sceneWarn.severity, 'warning');
  assert.equal(sceneWarn.path, 'scenes[0].scenic_element_refs[0]');
  const phasesCheck = resolveSceneEffectivePlacePhases(
    'SC001',
    unknownScenePlace['orchestration/scenes.yaml'],
    unknownScenePlace['orchestration/screenplay.yaml'],
  );
  assert.equal(phasesCheck.base, null, 'fixture ownership must never fill a missing scene setting');
  assert.equal(phasesCheck.hasUnknownBase, true);

  // Unresolved 2: untold event without location_ref emits warning, stays valid, preserves use.
  const untoldUnknown = buildLinearModel();
  untoldUnknown['knowledge/storyworld.yaml'].story_events.push({
    id: 'EVT008',
    title: 'Backstory memory of the bed',
    untold: 'backstory',
    scenic_element_refs: ['SCE001'],
  });
  const untoldUnknownReport = runValidation(t, untoldUnknown).report;
  assert.equal(untoldUnknownReport.valid, true, JSON.stringify(untoldUnknownReport.findings));
  const eventWarn = untoldUnknownReport.findings.find((f) => f.code === 'storyworld_scenic_element_place_unresolved');
  assert.ok(eventWarn, JSON.stringify(untoldUnknownReport.findings));
  assert.equal(eventWarn.severity, 'warning');
  assert.equal(eventWarn.path, 'story_events[1].scenic_element_refs[0]');
  const resolvedEvent = resolveEventEffectivePlaces(
    untoldUnknown['knowledge/storyworld.yaml'].story_events[1],
    untoldUnknown['orchestration/scenes.yaml'],
    untoldUnknown['orchestration/screenplay.yaml'],
  );
  assert.equal(resolvedEvent.hasUnresolvedPlace, true);
  assert.equal(resolvedEvent.places.length, 0);

  // Negative 8: untold event with explicit mismatched location_ref fails as error.
  const untoldMismatch = buildLinearModel();
  untoldMismatch['knowledge/storyworld.yaml'].story_events.push({
    id: 'EVT009',
    title: 'Bed misplaced on the forest path',
    untold: 'off_screen',
    location_ref: 'LOC002',
    scenic_element_refs: ['SCE001'],
  });
  const untoldMismatchReport = runValidation(t, untoldMismatch).report;
  assert.equal(untoldMismatchReport.valid, false);
  assert.ok(untoldMismatchReport.findings.some((f) =>
    f.code === 'storyworld_scenic_element_location_mismatch' && f.severity === 'error' && f.path === 'story_events[1].scenic_element_refs[0]'));

  // Negative 9: scenes.scenic_element_refs checked even when storyworld.yaml is absent.
  const noStoryworldFindings = checkLocationSemantics({
    scenesDoc: { version: '1.0.0', scenes: [{ id: 'SC001', scenic_element_refs: ['SCE001'] }] },
  });
  assert.equal(noStoryworldFindings.length, 1);
  assert.equal(noStoryworldFindings[0].code, 'missing_reference');
  assert.equal(noStoryworldFindings[0].path, 'scenes[0].scenic_element_refs[0]');
});

test('CQ-LOC06: Polish script resolves SCE name and summary with authored fallback, selected-script isolation, and SOL rejections', (t) => {
  const base = buildLinearModel();
  const plScript = base['delivery/script.pl-PL.yaml'];
  const enScript = base['delivery/script.en-US.yaml'];
  const sce1 = base['knowledge/storyworld.yaml'].locations[2].scenic_elements[0];
  const sce2 = base['knowledge/storyworld.yaml'].locations[2].scenic_elements[1];

  // Polish script resolves localized name (record_titles) and summary (record_overlays) for SCE001.
  assert.deepEqual(
    resolveLocalizedRecordField('SCE001', 'title', sce1.name, plScript, {
      scriptLanguage: 'pl-PL',
      scriptFile: 'delivery/script.pl-PL.yaml',
      authoringLanguage: 'en-US',
      canonicalFile: 'knowledge/storyworld.yaml',
      canonicalPath: 'locations[2].scenic_elements[0].name',
    }),
    {
      value: 'Łoże z baldachimem',
      source: 'script',
      language: 'pl-PL',
      file: 'delivery/script.pl-PL.yaml',
      path: 'script.record_titles[0].title',
    },
  );
  assert.deepEqual(
    resolveLocalizedRecordField('SCE001', 'summary', sce1.summary, plScript, {
      scriptLanguage: 'pl-PL',
      scriptFile: 'delivery/script.pl-PL.yaml',
      authoringLanguage: 'en-US',
      canonicalFile: 'knowledge/storyworld.yaml',
      canonicalPath: 'locations[2].scenic_elements[0].summary',
    }),
    {
      value: 'Ciężkie drewniane łoże pod daleką ścianą.',
      source: 'script',
      language: 'pl-PL',
      file: 'delivery/script.pl-PL.yaml',
      path: 'script.record_overlays[0].summary',
    },
  );

  // Selected-script isolation: selecting en-US script ignores pl-PL entries and keeps en-US canonical values.
  assert.deepEqual(
    resolveLocalizedRecordField('SCE001', 'title', sce1.name, enScript, {
      scriptLanguage: 'en-US',
      scriptFile: 'delivery/script.en-US.yaml',
      authoringLanguage: 'en-US',
      canonicalFile: 'knowledge/storyworld.yaml',
      canonicalPath: 'locations[2].scenic_elements[0].name',
    }),
    {
      value: 'Canopy bed',
      source: 'canonical',
      language: 'en-US',
      file: 'knowledge/storyworld.yaml',
      path: 'locations[2].scenic_elements[0].name',
    },
  );

  // Omitted SCE002 in Polish script retains tagged en-US authored fallback.
  assert.deepEqual(
    resolveLocalizedRecordField('SCE002', 'summary', sce2.summary, plScript, {
      scriptLanguage: 'pl-PL',
      scriptFile: 'delivery/script.pl-PL.yaml',
      authoringLanguage: 'en-US',
      canonicalFile: 'knowledge/storyworld.yaml',
      canonicalPath: 'locations[2].scenic_elements[1].summary',
    }),
    {
      value: 'Tall shuttered window facing the mill.',
      source: 'canonical',
      language: 'en-US',
      file: 'knowledge/storyworld.yaml',
      path: 'locations[2].scenic_elements[1].summary',
    },
  );

  // Missing-authored-leaf warning: overlaying SCE002.summary when canonical summary is omitted.
  const missingLeaf = cloneData(base);
  delete missingLeaf['knowledge/storyworld.yaml'].locations[2].scenic_elements[1].summary;
  missingLeaf['delivery/script.pl-PL.yaml'].script.record_overlays.push({
    target_ref: 'SCE002',
    summary: 'Wysokie okno z okiennicami.',
  });
  const missingLeafReport = runValidation(t, missingLeaf).report;
  assert.equal(missingLeafReport.valid, true, JSON.stringify(missingLeafReport.findings));
  const leafWarn = missingLeafReport.findings.find((f) => f.code === 'script_overlay_field_not_authored');
  assert.ok(leafWarn);
  assert.equal(leafWarn.severity, 'warning');
  assert.equal(leafWarn.path, 'script.record_overlays[1].summary');

  // Negative schema controls: target-only, blank summary, structural/picture fields.
  for (const [label, overlay] of [
    ['target-only', { target_ref: 'SCE001' }],
    ['blank summary', { target_ref: 'SCE001', summary: '   ' }],
    ['structural name field', { target_ref: 'SCE001', name: 'Łoże' }],
    ['picture_asset field', { target_ref: 'SCE001', picture_asset: 'A001' }],
  ]) {
    const mutated = cloneData(base);
    mutated['delivery/script.pl-PL.yaml'].script.record_overlays = [overlay];
    const report = runValidation(t, mutated).report;
    assert.equal(report.valid, false, `${label} must fail validation`);
    const schemaErrors = report.findings.filter((f) => f.layer === 'schema' && f.severity === 'error');
    assert.ok(schemaErrors.length >= 1, `${label} must emit a schema error`);
    assert.ok(
      schemaErrors.every((f) => !f.message.includes('must match "then" schema')),
      `${label} must not leak conditional wrapper error`,
    );
  }

  // Duplicate SCE target in record_titles and record_overlays.
  const dupSol = cloneData(base);
  dupSol['delivery/script.pl-PL.yaml'].script.record_titles.push({ target_ref: 'SCE001', title: 'Drugie łoże' });
  dupSol['delivery/script.pl-PL.yaml'].script.record_overlays.push({ target_ref: 'SCE001', summary: 'Drugi opis.' });
  const dupSolReport = runValidation(t, dupSol).report;
  assert.equal(dupSolReport.valid, false);
  assert.ok(dupSolReport.findings.some((f) =>
    f.code === 'script_duplicate_record_title' && f.severity === 'error' && f.path === 'script.record_titles[1].target_ref'));
  assert.ok(dupSolReport.findings.some((f) =>
    f.code === 'script_duplicate_record_overlay' && f.severity === 'error' && f.path === 'script.record_overlays[1].target_ref'));

  // Dangling SCE999 in record_titles and record_overlays.
  const danglingSol = cloneData(base);
  danglingSol['delivery/script.pl-PL.yaml'].script.record_titles.push({ target_ref: 'SCE999', title: 'Nieznany' });
  danglingSol['delivery/script.pl-PL.yaml'].script.record_overlays.push({ target_ref: 'SCE999', summary: 'Nieznany.' });
  const danglingSolReport = runValidation(t, danglingSol).report;
  assert.equal(danglingSolReport.valid, false);
  assert.ok(danglingSolReport.findings.some((f) =>
    f.code === 'missing_reference' && f.path === 'script.record_titles[1].target_ref' && f.message.includes('(scenic_element)')));
  assert.ok(danglingSolReport.findings.some((f) =>
    f.code === 'missing_reference' && f.path === 'script.record_overlays[1].target_ref' && f.message.includes('(scenic_element)')));
});

test('CQ-LOC07: zero-visit authored containment, parent/child/ancestor readings, cycles, self-links, unresolved parents, and route non-inference', (t) => {
  // Zero visits: pure storyworld geography gives both parent and child readings.
  const swOnly = {
    version: '1.0.0',
    locations: [
      { id: 'LOC001', name: 'Valley' },
      { id: 'LOC003', name: 'House', part_of_location_ref: 'LOC001' },
      { id: 'LOC004', name: 'Bedroom', part_of_location_ref: 'LOC003' },
    ],
  };
  const geo = indexLocationGeography(swOnly);
  assert.equal(geo.parentByLocation.get('LOC001'), null);
  assert.equal(geo.parentByLocation.get('LOC003'), 'LOC001');
  assert.equal(geo.parentByLocation.get('LOC004'), 'LOC003');
  assert.deepEqual(geo.childrenByLocation.get('LOC001'), ['LOC003']);
  assert.deepEqual(geo.childrenByLocation.get('LOC003'), ['LOC004']);
  assert.deepEqual(geo.ancestorsByLocation.get('LOC004'), ['LOC003', 'LOC001']);
  assert.equal(geo.locationContainsOrEquals('LOC001', 'LOC004'), true);
  assert.equal(geo.locationContainsOrEquals('LOC004', 'LOC001'), false);

  // Removing part_of_location_ref proves a route transition yields ZERO containment.
  const noParent = buildLinearModel();
  delete noParent['knowledge/storyworld.yaml'].locations[3].part_of_location_ref;
  const noParentGeo = indexLocationGeography(noParent['knowledge/storyworld.yaml']);
  assert.equal(noParentGeo.parentByLocation.get('LOC004'), null);
  assert.deepEqual(noParentGeo.childrenByLocation.get('LOC003'), []);
  assert.equal(noParentGeo.locationContainsOrEquals('LOC003', 'LOC004'), false);
  // And EVT006 (at LOC004) using LOC003-owned SCE001 now fails as a location mismatch!
  const noParentReport = runValidation(t, noParent).report;
  assert.equal(noParentReport.valid, false);
  assert.ok(noParentReport.findings.some((f) =>
    f.code === 'storyworld_scenic_element_location_mismatch' && f.severity === 'error' && f.path === 'story_events[0].scenic_element_refs[0]'));

  // Negative 1: self-containment.
  const selfContain = buildLinearModel();
  selfContain['knowledge/storyworld.yaml'].locations[0].part_of_location_ref = 'LOC001';
  const selfReport = runValidation(t, selfContain).report;
  assert.equal(selfReport.valid, false);
  assert.ok(selfReport.findings.some((f) =>
    f.code === 'storyworld_location_self_containment' && f.severity === 'error' && f.path === 'locations[0].part_of_location_ref'));
  assert.equal(selfReport.findings.some((f) => f.code === 'storyworld_location_containment_cycle'), false);

  // Negative 2: 2-node cycle (LOC001 <-> LOC002).
  const twoCycle = buildLinearModel();
  twoCycle['knowledge/storyworld.yaml'].locations[0].part_of_location_ref = 'LOC002';
  const twoCycleReport = runValidation(t, twoCycle).report;
  assert.equal(twoCycleReport.valid, false);
  const twoCycleFindings = twoCycleReport.findings.filter((f) => f.code === 'storyworld_location_containment_cycle');
  assert.equal(twoCycleFindings.length, 1);
  assert.equal(twoCycleFindings[0].severity, 'error');
  assert.equal(twoCycleFindings[0].path, 'locations[0].part_of_location_ref');

  // Negative 3: 3-node cycle (LOC001 -> LOC004 -> LOC003 -> LOC001).
  const threeCycle = buildLinearModel();
  threeCycle['knowledge/storyworld.yaml'].locations[0].part_of_location_ref = 'LOC004';
  const threeCycleReport = runValidation(t, threeCycle).report;
  assert.equal(threeCycleReport.valid, false);
  const threeCycleFindings = threeCycleReport.findings.filter((f) => f.code === 'storyworld_location_containment_cycle');
  assert.equal(threeCycleFindings.length, 1);
  assert.equal(threeCycleFindings[0].severity, 'error');
  assert.equal(threeCycleFindings[0].path, 'locations[0].part_of_location_ref');

  // Negative 4: unresolved dangling parent (LOC999).
  const danglingParent = buildLinearModel();
  danglingParent['knowledge/storyworld.yaml'].locations[1].part_of_location_ref = 'LOC999';
  const danglingParentReport = runValidation(t, danglingParent).report;
  assert.equal(danglingParentReport.valid, false);
  assert.ok(danglingParentReport.findings.some((f) =>
    f.code === 'missing_reference' && f.severity === 'error' && f.path === 'locations[1].part_of_location_ref'));

  // Negative 5: wrong-kind parent (CHR001).
  const wrongKindParent = buildLinearModel();
  wrongKindParent['knowledge/storyworld.yaml'].locations[1].part_of_location_ref = 'CHR001';
  const wrongKindParentReport = runValidation(t, wrongKindParent).report;
  assert.equal(wrongKindParentReport.valid, false);
  assert.ok(wrongKindParentReport.findings.some((f) =>
    f.code === 'invalid_reference_kind' && f.severity === 'error' && f.path === 'locations[1].part_of_location_ref'));

  // Negative 6: ambiguous parent (duplicated LOC001).
  const ambiguousParent = buildLinearModel();
  ambiguousParent['knowledge/storyworld.yaml'].locations.push({ id: 'LOC001', name: 'Duplicate Valley' });
  const ambiguousParentReport = runValidation(t, ambiguousParent).report;
  assert.equal(ambiguousParentReport.valid, false);
  assert.ok(ambiguousParentReport.findings.some((f) =>
    f.code === 'ambiguous_reference' && f.severity === 'error' && f.path === 'locations[1].part_of_location_ref'));
});

test('CQ-LOC08: world physical_connections with parallel names, directed reverse ways, zero visits, and negative oracles', (t) => {
  // Zero visits: parallel named ways and reverse direction appear cleanly.
  const swOnly = {
    version: '1.0.0',
    locations: [
      { id: 'LOC002', name: 'Forest Path' },
      { id: 'LOC003', name: 'House Beyond the Mill' },
    ],
    physical_connections: [
      { name: 'Forest shortcut', from_location_ref: 'LOC002', to_location_ref: 'LOC003' },
      { name: 'Mill road', from_location_ref: 'LOC002', to_location_ref: 'LOC003' },
      { name: 'Forest shortcut', from_location_ref: 'LOC003', to_location_ref: 'LOC002' },
    ],
  };
  const geo = indexLocationGeography(swOnly);
  assert.equal(geo.physicalConnections.length, 3);
  assert.equal(checkLocationSemantics({ storyworldDoc: swOnly }).length, 0);

  // Full validation passes with parallel ways + reverse direction.
  const base = buildLinearModel();
  const baseReport = runValidation(t, base).report;
  assert.equal(baseReport.valid, true, JSON.stringify(baseReport.findings));

  // Negative 1: self-edge.
  const selfEdge = cloneData(base);
  selfEdge['knowledge/storyworld.yaml'].physical_connections = [
    { name: 'Loop trail', from_location_ref: 'LOC002', to_location_ref: 'LOC002' },
  ];
  const selfEdgeReport = runValidation(t, selfEdge).report;
  assert.equal(selfEdgeReport.valid, false);
  assert.ok(selfEdgeReport.findings.some((f) =>
    f.code === 'storyworld_physical_connection_self_edge' && f.severity === 'error' && f.path === 'physical_connections[0]'));

  // Negative 2: dangling endpoint.
  const danglingEnd = cloneData(base);
  danglingEnd['knowledge/storyworld.yaml'].physical_connections = [
    { name: 'Broken trail', from_location_ref: 'LOC002', to_location_ref: 'LOC999' },
  ];
  const danglingEndReport = runValidation(t, danglingEnd).report;
  assert.equal(danglingEndReport.valid, false);
  assert.ok(danglingEndReport.findings.some((f) =>
    f.code === 'missing_reference' && f.severity === 'error' && f.path === 'physical_connections[0].to_location_ref'));

  // Negative 3: wrong-kind endpoint.
  const wrongKindEnd = cloneData(base);
  wrongKindEnd['knowledge/storyworld.yaml'].physical_connections = [
    { name: 'Bad ref', from_location_ref: 'CHR001', to_location_ref: 'LOC003' },
  ];
  const wrongKindEndReport = runValidation(t, wrongKindEnd).report;
  assert.equal(wrongKindEndReport.valid, false);
  assert.ok(wrongKindEndReport.findings.some((f) =>
    f.code === 'invalid_reference_kind' && f.severity === 'error' && f.path === 'physical_connections[0].from_location_ref'));

  // Negative 4: whitespace-only name.
  const blankName = cloneData(base);
  blankName['knowledge/storyworld.yaml'].physical_connections = [
    { name: '   \t ', from_location_ref: 'LOC002', to_location_ref: 'LOC003' },
  ];
  const blankNameReport = runValidation(t, blankName).report;
  assert.equal(blankNameReport.valid, false);
  assert.ok(blankNameReport.findings.some((f) =>
    f.code === 'storyworld_physical_connection_blank_name' && f.severity === 'error' && f.path === 'physical_connections[0].name'));

  // Negative 5: duplicate tuple after trimming.
  const dupTrimmed = cloneData(base);
  dupTrimmed['knowledge/storyworld.yaml'].physical_connections = [
    { name: 'Forest shortcut', from_location_ref: 'LOC002', to_location_ref: 'LOC003' },
    { name: '  Forest shortcut  ', from_location_ref: 'LOC002', to_location_ref: 'LOC003' },
  ];
  const dupTrimmedReport = runValidation(t, dupTrimmed).report;
  assert.equal(dupTrimmedReport.valid, false);
  assert.ok(dupTrimmedReport.findings.some((f) =>
    f.code === 'storyworld_duplicate_physical_connection' && f.severity === 'error' && f.path === 'physical_connections[1]'));
});

test('example models retain their validation verdicts across patch releases', () => {
  const examples = ['little-red-riding-hood', 'lighthouse-fork-talk', 'poland-talk'];
  if (MONOREPO_LAYOUT) {
    examples.push(path.join('mfs-wave-1', 'wave1'));
  }
  const { releaseVersion } = loadNarrativeSchemaRegistry(SCHEMAS_DIR);
  assert.ok(typeof releaseVersion === 'string', 'Loaded schema release');
  for (const relDir of examples) {
    const modelDir = path.join(EXAMPLES_DIR, relDir);
    const report = validateNarrative({ modelPath: modelDir, schemasPath: SCHEMAS_DIR });
    assert.equal(report.valid, true, `${relDir} failed: ${JSON.stringify(report.findings)}`);
    const manifest = YAML.parse(fs.readFileSync(path.join(modelDir, 'narrative.yaml'), 'utf8'));
    const releaseFinding = schemaVersionFinding(manifest, 'narrative.yaml', releaseVersion);
    assert.deepEqual(report.findings, releaseFinding ? [releaseFinding] : []);
  }
});
