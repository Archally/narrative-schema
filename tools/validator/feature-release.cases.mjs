// SPDX-License-Identifier: Apache-2.0
// @ts-check
// Fixtures for thread roles, groups and membership, subjects of a fact, false beliefs, headings
// inside a scene, unnamed voices, alleged events, objective results and promise answers. The
// Narrative validator and Narrative Core both run these cases.

import { buildModel } from './wave-2-fitness.cases.mjs';

/**
 * @typedef {any} Doc
 * @typedef {Record<string, Doc>} ModelFiles
 * @typedef {'strict' | 'compat'} Mode
 */

export const FEATURE_RELEASE = '1.8.15';
export const STORY_FILE = 'knowledge/storyworld.yaml';
export const SCENES_FILE = 'orchestration/scenes.yaml';
export const SCREENPLAY_FILE = 'orchestration/screenplay.yaml';
export const VARIANTS_FILE = 'delivery/variants.yaml';
export const SCRIPT_FILE = 'delivery/script.pl-PL.yaml';

const SCENE_IDS = ['SC001', 'SC002', 'SC003'];

/**
 * A short story that uses every field of the release.
 * @param {string | null} [schemaVersion] the pin, or null for a model without one
 * @returns {ModelFiles}
 */
export function ferryModel(schemaVersion = FEATURE_RELEASE) {
  /** @type {ModelFiles} */
  const files = buildModel({
    scenes: {
      version: '1.0.0',
      narrative_arc: 'journey',
      plot_threads: [{ id: 'THD001', label: 'The missing ferry', scene_refs: SCENE_IDS, role: 'main' }],
      dramatic_promises: [{
        id: 'PRM001', prompt: 'Where is the ferry?', opened_in_scene_ref: 'SC001', expectation: 'answer',
        closed_in_scene_refs: ['SC003'], answer_fact_ref: 'FCT002',
      }],
      scenes: SCENE_IDS.map((id, index) => ({
        id, title: `Scene ${index + 1}`, role: index === 0 ? 'hook' : 'teach',
        timebox: { target: 1 }, supports_goals: ['G001'], covers: {},
        ...(index === 1 ? {
          scene_intents: [{
            character_ref: 'CHR001', objective: 'Reach the ferry',
            objective_result: 'abandoned', obstacle: 'The tide has turned.',
          }],
        } : {}),
      })),
    },
    storyworld: {
      version: '1.0.0',
      characters: [
        {
          id: 'CHR001', name: 'Mira', appearances: SCENE_IDS.map((scene) => ({ scene, presence: 'on_screen' })),
          name_forms: [{ text: 'Miranda Vale', language: 'en-US', kind: 'full' }],
        },
        { id: 'CHR002', name: 'Tove', appearances: [{ scene: 'SC001', presence: 'on_screen' }] },
        { id: 'CHR007', name: 'River Patrol', is_group: true, appearances: [{ scene: 'SC002', presence: 'on_screen' }] },
        { id: 'CHR008', name: 'Harbour Authority', is_group: true },
      ],
      character_relations: [
        {
          id: 'CRL001', from_character_ref: 'CHR001', to_character_ref: 'CHR007', kind: 'leads',
          starts_with_event_ref: 'EVT001', ends_with_event_ref: 'EVT003',
        },
        { id: 'CRL002', from_character_ref: 'CHR007', to_character_ref: 'CHR008', kind: 'member_of' },
      ],
      story_facts: [
        { id: 'FCT001', statement: 'The Patrol forged the permits.', about_character_refs: ['CHR007'] },
        { id: 'FCT002', statement: 'The ferry is hidden in the reeds.' },
      ],
      story_events: [
        {
          id: 'EVT001', title: 'Wreckage reaches the quay', occurs_in: 'SC001',
          false_beliefs: [{ fact_ref: 'FCT002', belief: 'The ferry sank.', audience: true, character_refs: ['CHR001'] }],
        },
        { id: 'EVT002', title: 'Someone cuts the cable', untold: 'off_screen', modality: 'alleged' },
        {
          id: 'EVT003', title: 'Mira finds the ferry', occurs_in: 'SC003',
          reveals_facts: [{ fact_ref: 'FCT002', audience: true, character_refs: ['CHR001'] }],
        },
      ],
      locations: [
        { id: 'LOC001', name: 'The quay' },
        { id: 'LOC002', name: 'The cabin', part_of_location_ref: 'LOC001' },
      ],
    },
    variants: {
      version: '1.0.0',
      variants: [{
        id: 'DLV001', name: 'Full', language: 'pl-PL', confidentiality: 'public', duration_minutes: 10,
        scene_selection: {
          scene_ids: SCENE_IDS,
          block_edits: [{
            scene_ref: 'SC002', target_refs: ['SB005', 'SB006'], operation: 'replace',
            blocks: [
              { id: 'SB901', kind: 'heading', setting: { place: 'interior', location_ref: 'LOC002' } },
              { id: 'SB902', kind: 'speech', delivery: 'voice_over' },
              { id: 'SB903', kind: 'speech', speaker_ref: 'CHR007', speaker_member: 2 },
            ],
          }],
        },
      }],
    },
    script: {
      version: '1.0.0',
      generation: { status: 'draft' },
      voice: { language: 'pl-PL' },
      script: {
        title: 'Zaginiony prom',
        character_wording: [{ character_ref: 'CHR007', member_cue: 'Strażnik' }],
        screenplay: [
          { block_ref: 'SB001', text: 'Mira schodzi na nabrzeże.' },
          { block_ref: 'SB003', text: 'Mira zagląda do kabiny.' },
          { block_ref: 'SB004', text: 'Stać!' },
          { block_ref: 'SB005', speaker_cue: 'Dyspozytor', text: 'Wracajcie na brzeg.' },
          { block_ref: 'SB006', text: 'Za późno!' },
          { block_ref: 'SB007', text: 'Prom stoi w trzcinach.' },
          { block_ref: 'SB902', speaker_cue: 'Głos z radia', text: 'Zawracajcie.' },
          { block_ref: 'SB903', text: 'Cisza!' },
        ],
      },
    },
  });
  files['narrative.yaml'].planes.orchestration.screenplay = SCREENPLAY_FILE;
  if (schemaVersion !== null) {
    files['narrative.yaml'].schemaVersion = schemaVersion;
  }
  files[SCREENPLAY_FILE] = {
    version: '1.0.0',
    scenes: [
      {
        scene_ref: 'SC001', setting: { place: 'exterior', location_ref: 'LOC001', time: 'night' },
        blocks: [
          { id: 'SB001', kind: 'action' },
          { id: 'SB002', kind: 'heading', setting: { place: 'interior', location_ref: 'LOC002', time: 'continuous' } },
          { id: 'SB003', kind: 'action' },
        ],
      },
      {
        scene_ref: 'SC002', setting: { place: 'exterior', location_ref: 'LOC001' },
        blocks: [
          { id: 'SB004', kind: 'speech', speaker_ref: 'CHR007', speaker_member: 1 },
          { id: 'SB005', kind: 'speech', delivery: 'voice_over' },
          { id: 'SB006', kind: 'speech', speaker_refs: ['CHR001', 'CHR002'] },
        ],
      },
      {
        scene_ref: 'SC003', setting: { place: 'exterior', location_ref: 'LOC001' },
        blocks: [{ id: 'SB007', kind: 'action' }],
      },
    ],
  };
  return files;
}

/**
 * Every place where the ferry story uses a field of the release, as [file, path].
 * `speech` marks a speech without a speaker, which older releases report as a warning in compat.
 */
export const FEATURE_USES = Object.freeze([
  { file: SCENES_FILE, path: '/plot_threads/0/role' },
  { file: SCENES_FILE, path: '/dramatic_promises/0/answer_fact_ref' },
  { file: SCENES_FILE, path: '/scenes/1/scene_intents/0/objective_result' },
  { file: SCENES_FILE, path: '/scenes/1/scene_intents/0/obstacle' },
  { file: STORY_FILE, path: '/characters/0/name_forms/0/kind' },
  { file: STORY_FILE, path: '/characters/2/is_group' },
  { file: STORY_FILE, path: '/characters/3/is_group' },
  { file: STORY_FILE, path: '/character_relations/0/kind' },
  { file: STORY_FILE, path: '/character_relations/0/starts_with_event_ref' },
  { file: STORY_FILE, path: '/character_relations/0/ends_with_event_ref' },
  { file: STORY_FILE, path: '/character_relations/1/kind' },
  { file: STORY_FILE, path: '/story_events/0/false_beliefs' },
  { file: STORY_FILE, path: '/story_events/1/modality' },
  { file: STORY_FILE, path: '/story_facts/0/about_character_refs' },
  { file: SCREENPLAY_FILE, path: '/scenes/0/blocks/1/kind' },
  { file: SCREENPLAY_FILE, path: '/scenes/0/blocks/1/setting' },
  { file: SCREENPLAY_FILE, path: '/scenes/1/blocks/0/speaker_member' },
  { file: SCREENPLAY_FILE, path: '/scenes/1/blocks/1', speech: true },
  { file: VARIANTS_FILE, path: '/variants/0/scene_selection/block_edits/0/blocks/0/kind' },
  { file: VARIANTS_FILE, path: '/variants/0/scene_selection/block_edits/0/blocks/0/setting' },
  { file: VARIANTS_FILE, path: '/variants/0/scene_selection/block_edits/0/blocks/1', speech: true },
  { file: VARIANTS_FILE, path: '/variants/0/scene_selection/block_edits/0/blocks/2/speaker_member' },
  { file: SCRIPT_FILE, path: '/script/screenplay/3/speaker_cue' },
  { file: SCRIPT_FILE, path: '/script/screenplay/6/speaker_cue' },
  { file: SCRIPT_FILE, path: '/script/character_wording/0/member_cue' },
]);

/**
 * Remove every field of the release, so the story is valid on older pins too.
 * @param {ModelFiles} files
 */
export function removeFeatures(files) {
  const story = files[STORY_FILE];
  for (const character of story.characters) {
    delete character.is_group;
    delete character.name_forms;
  }
  delete story.character_relations;
  delete story.story_events[0].false_beliefs;
  delete story.story_events[1].modality;
  delete story.story_facts[0].about_character_refs;
  const scenes = files[SCENES_FILE];
  delete scenes.plot_threads[0].role;
  delete scenes.dramatic_promises[0].answer_fact_ref;
  delete scenes.scenes[1].scene_intents[0].objective_result;
  delete scenes.scenes[1].scene_intents[0].obstacle;
  const [quay, patrol] = files[SCREENPLAY_FILE].scenes;
  quay.blocks.splice(1, 1);
  delete patrol.blocks[0].speaker_member;
  patrol.blocks[1].speaker_ref = 'CHR001';
  delete files[VARIANTS_FILE].variants[0].scene_selection.block_edits;
  const { script } = files[SCRIPT_FILE];
  script.character_wording = [{ character_ref: 'CHR001', age_text: 'młoda kobieta' }];
  script.screenplay = script.screenplay.filter((/** @type {Doc} */ entry) => !entry.block_ref.startsWith('SB90'));
  delete script.screenplay[3].speaker_cue;
}

/** @param {ModelFiles} files */
const relation = (files) => files[STORY_FILE].character_relations[0];
/** @param {ModelFiles} files */
const belief = (files) => files[STORY_FILE].story_events[0].false_beliefs[0];
/** @param {ModelFiles} files */
const heading = (files) => files[SCREENPLAY_FILE].scenes[0].blocks[1];
/** @param {ModelFiles} files */
const memberSpeech = (files) => files[SCREENPLAY_FILE].scenes[1].blocks[0];
/** @param {ModelFiles} files */
const edited = (files) => files[VARIANTS_FILE].variants[0].scene_selection.block_edits[0].blocks;

/**
 * Wrong uses of the fields. The schema refuses each one, in compat mode too.
 * @type {readonly { name: string, file: string, path: string, change: (files: ModelFiles) => void }[]}
 */
export const WRONG_USES = Object.freeze([
  { name: 'an unknown thread role', file: SCENES_FILE, path: '/plot_threads/0/role', change: (files) => { files[SCENES_FILE].plot_threads[0].role = 'theme'; } },
  { name: 'a null thread role', file: SCENES_FILE, path: '/plot_threads/0/role', change: (files) => { files[SCENES_FILE].plot_threads[0].role = null; } },
  { name: 'an unknown objective result', file: SCENES_FILE, path: '/scenes/1/scene_intents/0/objective_result', change: (files) => { files[SCENES_FILE].scenes[1].scene_intents[0].objective_result = 'won'; } },
  { name: 'a blank obstacle', file: SCENES_FILE, path: '/scenes/1/scene_intents/0/obstacle', change: (files) => { files[SCENES_FILE].scenes[1].scene_intents[0].obstacle = '  '; } },
  { name: 'an answer to a promise that expects none', file: SCENES_FILE, path: '/dramatic_promises/0/expectation', change: (files) => { files[SCENES_FILE].dramatic_promises[0].expectation = 'emotional'; } },
  { name: 'a group marked false', file: STORY_FILE, path: '/characters/2/is_group', change: (files) => { files[STORY_FILE].characters[2].is_group = false; } },
  { name: 'a null group mark', file: STORY_FILE, path: '/characters/2/is_group', change: (files) => { files[STORY_FILE].characters[2].is_group = null; } },
  { name: 'a relationship shift on a membership', file: STORY_FILE, path: '/character_relations/0/shifts_in_scene_ref', change: (files) => { relation(files).shifts_in_scene_ref = 'SC002'; } },
  { name: 'a bound on a relation that is no membership', file: STORY_FILE, path: '/character_relations/0/starts_with_event_ref', change: (files) => { relation(files).kind = 'trusts'; } },
  { name: 'a fact about nobody', file: STORY_FILE, path: '/story_facts/0/about_character_refs', change: (files) => { files[STORY_FILE].story_facts[0].about_character_refs = []; } },
  { name: 'a fact that names a character twice', file: STORY_FILE, path: '/story_facts/0/about_character_refs', change: (files) => { files[STORY_FILE].story_facts[0].about_character_refs = ['CHR007', 'CHR007']; } },
  { name: 'an empty list of false beliefs', file: STORY_FILE, path: '/story_events/0/false_beliefs', change: (files) => { files[STORY_FILE].story_events[0].false_beliefs = []; } },
  { name: 'a false belief that nobody holds', file: STORY_FILE, path: '/story_events/0/false_beliefs/0', change: (files) => { delete belief(files).audience; delete belief(files).character_refs; } },
  { name: 'a blank false belief', file: STORY_FILE, path: '/story_events/0/false_beliefs/0/belief', change: (files) => { belief(files).belief = ' '; } },
  { name: 'an audience misled by an untold event', file: STORY_FILE, path: '/story_events/0/false_beliefs/0/audience', change: (files) => { const [event] = files[STORY_FILE].story_events; delete event.occurs_in; event.untold = 'off_screen'; } },
  { name: 'an object moved by an alleged event', file: STORY_FILE, path: '/story_events/1/object_effects', change: (files) => { files[STORY_FILE].story_events[1].object_effects = [{ object: 'OBJ001', action: 'lose', from: 'CHR001' }]; } },
  { name: 'a heading without a setting', file: SCREENPLAY_FILE, path: '/scenes/0/blocks/1', change: (files) => { delete heading(files).setting; } },
  { name: 'a setting on an action', file: SCREENPLAY_FILE, path: '/scenes/0/blocks/1/kind', change: (files) => { heading(files).kind = 'action'; } },
  { name: 'a heading setting without a place', file: SCREENPLAY_FILE, path: '/scenes/0/blocks/1/setting', change: (files) => { delete heading(files).setting.place; } },
  { name: 'a member of nobody', file: SCREENPLAY_FILE, path: '/scenes/1/blocks/0', change: (files) => { delete memberSpeech(files).speaker_ref; } },
  { name: 'a member numbered zero', file: SCREENPLAY_FILE, path: '/scenes/1/blocks/0/speaker_member', change: (files) => { memberSpeech(files).speaker_member = 0; } },
  { name: 'an empty speaker cue', file: SCRIPT_FILE, path: '/script/screenplay/3/speaker_cue', change: (files) => { files[SCRIPT_FILE].script.screenplay[3].speaker_cue = ''; } },
  { name: 'a null member cue', file: SCRIPT_FILE, path: '/script/character_wording/0/member_cue', change: (files) => { files[SCRIPT_FILE].script.character_wording[0].member_cue = null; } },
  { name: 'a replacement heading without a setting', file: VARIANTS_FILE, path: '/variants/0/scene_selection/block_edits/0/blocks/0', change: (files) => { delete edited(files)[0].setting; } },
  { name: 'a member of nobody in a replacement', file: VARIANTS_FILE, path: '/variants/0/scene_selection/block_edits/0/blocks/2', change: (files) => { delete edited(files)[2].speaker_ref; } },
]);

/**
 * Authored reference, group, heading, cue and contradiction cases checked after schema validation.
 * Each entry mutates one independent copy of `ferryModel()` and names the expected diagnostic.
 * @type {readonly {
 *   name: string,
 *   code: string,
 *   severity: 'error' | 'warning',
 *   file: string,
 *   path: string,
 *   change: (files: ModelFiles) => void,
 * }[]}
 */
export const SEMANTIC_CASES = Object.freeze([
  {
    name: 'unknown membership start event',
    code: 'missing_reference',
    severity: 'error',
    file: STORY_FILE,
    path: 'character_relations[0].starts_with_event_ref',
    change: (files) => { relation(files).starts_with_event_ref = 'EVT999'; },
  },
  {
    name: 'unknown membership end event',
    code: 'missing_reference',
    severity: 'error',
    file: STORY_FILE,
    path: 'character_relations[0].ends_with_event_ref',
    change: (files) => { relation(files).ends_with_event_ref = 'EVT999'; },
  },
  {
    name: 'unknown fact subject',
    code: 'missing_reference',
    severity: 'error',
    file: STORY_FILE,
    path: 'story_facts[0].about_character_refs[0]',
    change: (files) => { files[STORY_FILE].story_facts[0].about_character_refs = ['CHR999']; },
  },
  {
    name: 'unknown false belief fact',
    code: 'missing_reference',
    severity: 'error',
    file: STORY_FILE,
    path: 'story_events[0].false_beliefs[0].fact_ref',
    change: (files) => { belief(files).fact_ref = 'FCT999'; },
  },
  {
    name: 'unknown false belief character',
    code: 'missing_reference',
    severity: 'error',
    file: STORY_FILE,
    path: 'story_events[0].false_beliefs[0].character_refs[0]',
    change: (files) => { belief(files).character_refs = ['CHR999']; },
  },
  {
    name: 'unknown promise answer fact',
    code: 'missing_reference',
    severity: 'error',
    file: SCENES_FILE,
    path: 'dramatic_promises[0].answer_fact_ref',
    change: (files) => { files[SCENES_FILE].dramatic_promises[0].answer_fact_ref = 'FCT999'; },
  },
  {
    name: 'unknown base heading location',
    code: 'missing_reference',
    severity: 'error',
    file: SCREENPLAY_FILE,
    path: 'scenes[0].blocks[1].setting.location_ref',
    change: (files) => { heading(files).setting.location_ref = 'LOC999'; },
  },
  {
    name: 'unknown replacement heading location',
    code: 'missing_reference',
    severity: 'error',
    file: VARIANTS_FILE,
    path: 'variants[0].scene_selection.block_edits[0].blocks[0].setting.location_ref',
    change: (files) => { edited(files)[0].setting.location_ref = 'LOC999'; },
  },
  {
    name: 'membership target that is not a group',
    code: 'membership_target_not_group',
    severity: 'error',
    file: STORY_FILE,
    path: 'character_relations[0].to_character_ref',
    change: (files) => { relation(files).to_character_ref = 'CHR002'; },
  },
  {
    name: 'member_of target that is not a group',
    code: 'membership_target_not_group',
    severity: 'error',
    file: STORY_FILE,
    path: 'character_relations[1].to_character_ref',
    change: (files) => { files[STORY_FILE].character_relations[1].to_character_ref = 'CHR002'; },
  },
  {
    name: 'membership starting and ending on the same event',
    code: 'membership_ends_before_it_starts',
    severity: 'warning',
    file: STORY_FILE,
    path: 'character_relations[0].ends_with_event_ref',
    change: (files) => { relation(files).ends_with_event_ref = 'EVT001'; },
  },
  {
    name: 'numbered speaker member on a non-group character',
    code: 'speaker_member_without_group',
    severity: 'error',
    file: SCREENPLAY_FILE,
    path: 'scenes[1].blocks[0].speaker_member',
    change: (files) => { memberSpeech(files).speaker_ref = 'CHR001'; },
  },
  {
    name: 'numbered speaker member on a non-group in a replacement',
    code: 'speaker_member_without_group',
    severity: 'error',
    file: VARIANTS_FILE,
    path: 'variants[0].scene_selection.block_edits[0].blocks[2].speaker_member',
    change: (files) => { edited(files)[2].speaker_ref = 'CHR001'; },
  },
  {
    name: 'member_cue on a non-group character',
    code: 'member_cue_without_group',
    severity: 'error',
    file: SCRIPT_FILE,
    path: 'script.character_wording[0].member_cue',
    change: (files) => { files[SCRIPT_FILE].script.character_wording[0].character_ref = 'CHR001'; },
  },
  {
    name: 'false belief and reveal for audience in the same event',
    code: 'false_belief_with_reveal',
    severity: 'error',
    file: STORY_FILE,
    path: 'story_events[0].false_beliefs[0]',
    change: (files) => {
      files[STORY_FILE].story_events[0].reveals_facts = [{ fact_ref: 'FCT002', audience: true }];
    },
  },
  {
    name: 'false belief and reveal for the same character in the same event',
    code: 'false_belief_with_reveal',
    severity: 'error',
    file: STORY_FILE,
    path: 'story_events[0].false_beliefs[0]',
    change: (files) => {
      files[STORY_FILE].story_events[0].reveals_facts = [{ fact_ref: 'FCT002', character_refs: ['CHR001'] }];
    },
  },
  {
    name: 'same recipient listed twice for one fact in false_beliefs',
    code: 'fact_listed_twice',
    severity: 'warning',
    file: STORY_FILE,
    path: 'story_events[0].false_beliefs[1].fact_ref',
    change: (files) => {
      files[STORY_FILE].story_events[0].false_beliefs.push({
        fact_ref: 'FCT002', belief: 'The ferry burned.', character_refs: ['CHR001'],
      });
    },
  },
  {
    name: 'heading between a parenthetical and its speech',
    code: 'screenplay_parenthetical_without_speech',
    severity: 'error',
    file: SCREENPLAY_FILE,
    path: 'scenes[0].blocks[0]',
    change: (files) => {
      const blocks = files[SCREENPLAY_FILE].scenes[0].blocks;
      blocks[0].kind = 'parenthetical';
      blocks[2] = { id: 'SB003', kind: 'speech', speaker_ref: 'CHR001' };
    },
  },
  {
    name: 'heading as the first block of a scene',
    code: 'screenplay_heading_without_content',
    severity: 'error',
    file: SCREENPLAY_FILE,
    path: 'scenes[0].blocks[0]',
    change: (files) => {
      const blocks = files[SCREENPLAY_FILE].scenes[0].blocks;
      blocks.unshift(blocks.splice(1, 1)[0]);
    },
  },
  {
    name: 'heading followed directly by another heading',
    code: 'screenplay_heading_without_content',
    severity: 'error',
    file: SCREENPLAY_FILE,
    path: 'scenes[0].blocks[1]',
    change: (files) => {
      files[SCREENPLAY_FILE].scenes[0].blocks.splice(2, 0, {
        id: 'SB008', kind: 'heading', setting: { place: 'exterior', location_ref: 'LOC001' },
      });
    },
  },
  {
    name: 'heading as the last block of a scene',
    code: 'screenplay_heading_without_content',
    severity: 'error',
    file: SCREENPLAY_FILE,
    path: 'scenes[0].blocks[2]',
    change: (files) => {
      const blocks = files[SCREENPLAY_FILE].scenes[0].blocks;
      blocks.push(blocks.splice(1, 1)[0]);
    },
  },
  {
    name: 'heading followed only by a transition',
    code: 'screenplay_heading_without_content',
    severity: 'error',
    file: SCREENPLAY_FILE,
    path: 'scenes[0].blocks[1]',
    change: (files) => {
      files[SCREENPLAY_FILE].scenes[0].blocks[2] = { id: 'SB008', kind: 'transition', transition: 'cut_to' };
      files[SCRIPT_FILE].script.screenplay = files[SCRIPT_FILE].script.screenplay.filter(
        (/** @type {Doc} */ entry) => entry.block_ref !== 'SB003',
      );
    },
  },
  {
    name: 'replacement heading opening a scene',
    code: 'screenplay_heading_without_content',
    severity: 'error',
    file: VARIANTS_FILE,
    path: 'variants[0].scene_selection.block_edits[0].blocks[0]',
    change: (files) => {
      files[VARIANTS_FILE].variants[0].scene_selection.block_edits[0].target_refs = ['SB004', 'SB005', 'SB006'];
    },
  },
  {
    name: 'replacement heading with nothing after it',
    code: 'screenplay_heading_without_content',
    severity: 'error',
    file: VARIANTS_FILE,
    path: 'variants[0].scene_selection.block_edits[0].blocks[0]',
    change: (files) => {
      files[VARIANTS_FILE].variants[0].scene_selection.block_edits[0].blocks = [edited(files)[0]];
      files[SCRIPT_FILE].script.screenplay = files[SCRIPT_FILE].script.screenplay.filter(
        (/** @type {Doc} */ entry) => !['SB902', 'SB903'].includes(entry.block_ref),
      );
    },
  },
  {
    name: 'script entry wording a base heading',
    code: 'screenplay_heading_has_words',
    severity: 'error',
    file: SCRIPT_FILE,
    path: 'script.screenplay[8]',
    change: (files) => {
      files[SCRIPT_FILE].script.screenplay.push({ block_ref: 'SB002', text: 'W kabinie.' });
    },
  },
  {
    name: 'script entry wording a replacement heading',
    code: 'screenplay_heading_has_words',
    severity: 'error',
    file: SCRIPT_FILE,
    path: 'script.screenplay[8]',
    change: (files) => {
      files[SCRIPT_FILE].script.screenplay.push({ block_ref: 'SB901', text: 'W kabinie.' });
    },
  },
  {
    name: 'unnamed speech entry missing speaker_cue',
    code: 'speaker_cue_missing',
    severity: 'error',
    file: SCRIPT_FILE,
    path: 'script.screenplay[3]',
    change: (files) => { delete files[SCRIPT_FILE].script.screenplay[3].speaker_cue; },
  },
  {
    name: 'replacement unnamed speech entry missing speaker_cue',
    code: 'speaker_cue_missing',
    severity: 'error',
    file: SCRIPT_FILE,
    path: 'script.screenplay[6]',
    change: (files) => { delete files[SCRIPT_FILE].script.screenplay[6].speaker_cue; },
  },
  {
    name: 'literal speaker_cue on an action',
    code: 'speaker_cue_without_speech',
    severity: 'error',
    file: SCRIPT_FILE,
    path: 'script.screenplay[0]',
    change: (files) => {
      files[SCRIPT_FILE].script.screenplay[0] = { block_ref: 'SB001', text: 'Run.', speaker_cue: 'Guard' };
    },
  },
  {
    name: 'literal speaker_cue on a joint cast speech',
    code: 'speaker_cue_with_cast_speaker',
    severity: 'error',
    file: SCRIPT_FILE,
    path: 'script.screenplay[4]',
    change: (files) => { files[SCRIPT_FILE].script.screenplay[4].speaker_cue = 'Oboje'; },
  },
  {
    name: 'literal speaker_cue on a single cast speech',
    code: 'speaker_cue_with_cast_speaker',
    severity: 'error',
    file: SCRIPT_FILE,
    path: 'script.screenplay[2]',
    change: (files) => { files[SCRIPT_FILE].script.screenplay[2].speaker_cue = 'Strażnik'; },
  },
  {
    name: 'block edits leaving only a heading in a scene',
    code: 'block_edit_empties_scene',
    severity: 'error',
    file: VARIANTS_FILE,
    path: '/variants/0/scene_selection/block_edits/2',
    change: (files) => {
      files[VARIANTS_FILE].variants[0].scene_selection.block_edits.push(
        { scene_ref: 'SC001', target_refs: ['SB001'], operation: 'omit' },
        { scene_ref: 'SC001', target_refs: ['SB003'], operation: 'omit' },
      );
    },
  },
  {
    name: 'event outside every heading place after a malformed event row',
    code: 'storyworld_event_location_mismatch',
    severity: 'error',
    file: STORY_FILE,
    path: 'story_events[1].location_ref',
    change: (files) => {
      files[STORY_FILE].locations.push({ id: 'LOC003', name: 'The lighthouse' });
      files[STORY_FILE].story_events = [
        null, { id: 'EVT002', title: 'The cable snaps', occurs_in: 'SC001', location_ref: 'LOC003' },
      ];
    },
  },
  {
    name: 'event outside every heading place of its scene',
    code: 'storyworld_event_location_mismatch',
    severity: 'error',
    file: STORY_FILE,
    path: 'story_events[0].location_ref',
    change: (files) => {
      files[STORY_FILE].locations.push({ id: 'LOC003', name: 'The lighthouse' });
      files[STORY_FILE].story_events[0].location_ref = 'LOC003';
    },
  },
]);

/**
 * Valid controls that must stay clean (zero errors, zero new warnings).
 * @type {readonly { name: string, change: (files: ModelFiles) => void }[]}
 */
export const VALID_CONTROLS = Object.freeze([
  {
    name: 'multiple main threads and an unclassified thread',
    change: (files) => {
      files[SCENES_FILE].plot_threads.push(
        { id: 'THD002', label: 'The forged permits', scene_refs: ['SC002'], role: 'main' },
        { id: 'THD003', label: 'Harbour weather', scene_refs: ['SC001'] },
      );
    },
  },
  {
    name: 'family and reporting relations to non-group characters stay silent',
    change: (files) => {
      files[STORY_FILE].character_relations.push(
        { id: 'CRL003', from_character_ref: 'CHR001', to_character_ref: 'CHR002', kind: 'reports_to' },
        { id: 'CRL004', from_character_ref: 'CHR002', to_character_ref: 'CHR001', kind: 'parent_of' },
      );
    },
  },
  {
    name: 'dramatic irony reveal and belief for different recipients in one event',
    change: (files) => {
      files[STORY_FILE].story_events[0].reveals_facts = [{ fact_ref: 'FCT002', audience: true }];
      files[STORY_FILE].story_events[0].false_beliefs = [
        { fact_ref: 'FCT002', belief: 'The ferry sank.', character_refs: ['CHR001'] },
      ];
    },
  },
  {
    name: 'two recipients holding different false beliefs about one fact in one event',
    change: (files) => {
      files[STORY_FILE].story_events[0].false_beliefs.push({
        fact_ref: 'FCT002', belief: 'The ferry drifted out to sea.', character_refs: ['CHR002'],
      });
    },
  },
  {
    name: 'omission leaving a base heading first or terminal is no error',
    change: (files) => {
      files[VARIANTS_FILE].variants[0].scene_selection.block_edits.push(
        { scene_ref: 'SC001', target_refs: ['SB001'], operation: 'omit' },
      );
    },
  },
  {
    name: 'omission removing a base heading keeps the scene valid',
    change: (files) => {
      files[VARIANTS_FILE].variants[0].scene_selection.block_edits.push(
        { scene_ref: 'SC001', target_refs: ['SB002'], operation: 'omit' },
      );
    },
  },
  {
    name: 'event at an inline heading location or a child inside it',
    change: (files) => {
      delete files[STORY_FILE].locations[1].part_of_location_ref;
      files[STORY_FILE].locations.push({ id: 'LOC004', name: 'The chart locker', part_of_location_ref: 'LOC002' });
      files[STORY_FILE].story_events[0].location_ref = 'LOC004';
    },
  },
  {
    name: 'base heading at the end of a segment followed by played content in the next segment',
    change: (files) => {
      delete files[SCREENPLAY_FILE].scenes[0].blocks;
      files[SCREENPLAY_FILE].scenes[0].segments = [
        {
          id: 'SEG001',
          blocks: [
            { id: 'SB001', kind: 'action' },
            { id: 'SB002', kind: 'heading', setting: { place: 'interior', location_ref: 'LOC002', time: 'continuous' } },
          ],
        },
        {
          id: 'SEG002',
          blocks: [{ id: 'SB003', kind: 'action' }],
        },
      ];
    },
  },
  {
    name: 'translated variant sharing a wordless replacement heading',
    change: (files) => {
      const first = files[VARIANTS_FILE].variants[0];
      first.sequence_group = 'cut-a';
      files[VARIANTS_FILE].variants.push({
        id: 'DLV002', name: 'English', language: 'en-US', confidentiality: 'public',
        duration_minutes: 10, sequence_group: 'cut-a',
        scene_selection: structuredClone(first.scene_selection),
      });
      files['narrative.yaml'].planes.delivery.scripts = [
        SCRIPT_FILE,
        'delivery/script.en-US.yaml',
      ];
      files['delivery/script.en-US.yaml'] = {
        version: '1.0.0',
        generation: { status: 'draft' },
        voice: { language: 'en-US' },
        script: {
          title: 'The Missing Ferry',
          record_titles: [{ target_ref: 'LOC002', title: 'Ferry cabin' }],
          character_wording: [{ character_ref: 'CHR007', member_cue: 'Patroller' }],
          screenplay: [
            { block_ref: 'SB001', text: 'Mira steps onto the quay.' },
            { block_ref: 'SB003', text: 'Mira looks inside the cabin.' },
            { block_ref: 'SB004', text: 'Halt!' },
            { block_ref: 'SB005', speaker_cue: 'Dispatcher', text: 'Return to shore.' },
            { block_ref: 'SB006', text: 'Too late!' },
            { block_ref: 'SB007', text: 'The ferry rests in the reeds.' },
            { block_ref: 'SB902', speaker_cue: 'Radio voice', text: 'Turn back.' },
            { block_ref: 'SB903', text: 'Quiet!' },
          ],
        },
      };
    },
  },
]);

/**
 * Branching ferry model for Core derived reads (effective headings, speech identity,
 * group membership & leader intervals, false beliefs & knowledge history, thread roles,
 * promise answers, repeated visits and unresolved-order controls).
 *
 * Routes:
 * - `PTH001` (main): `SC001` (SEG001+SEG002: quay -> cabin -> quay) -> `TR001` -> `SC002`
 *   (numbered patrollers, radio cue, joint speakers, line-ref speech, route closing at pier) -> `TR002` -> `SC003` (answer revealed)
 * - `PTH002` (alt): `SC001` -> `TR003` -> `SC004` (entry at SEG002 skipping SEG001's cabin heading; reveals FCT002 to audience)
 * - `PTH003` (repeat): `SC001` -> `TR004` -> `SC002` -> `TR005` -> `SC001` -> `TR001` -> `SC002` -> `TR002` -> `SC003`
 *
 * @param {string | null} [schemaVersion]
 * @returns {ModelFiles}
 */
export function ferryBranchModel(schemaVersion = FEATURE_RELEASE) {
  const files = ferryModel(schemaVersion);
  files['narrative.yaml'].planes.orchestration.film = 'orchestration/film.yaml';
  files['orchestration/film.yaml'] = {
    version: '1.0.0',
    lines: [
      { id: 'LN001', scene_ref: 'SC002', speaker: 'CHR001' },
    ],
  };

  files[STORY_FILE].locations = [
    { id: 'LOC001', name: 'The quay' },
    { id: 'LOC002', name: 'The cabin' },
    { id: 'LOC003', name: 'The pier' },
    { id: 'LOC004', name: 'The chart locker', part_of_location_ref: 'LOC002' },
  ];
  files[STORY_FILE].characters = [
    {
      id: 'CHR001', name: 'Mira',
      appearances: [
        { scene: 'SC001', presence: 'on_screen' },
        { scene: 'SC002', presence: 'on_screen' },
        { scene: 'SC003', presence: 'on_screen' },
        { scene: 'SC004', presence: 'on_screen' },
      ],
      name_forms: [{ text: 'Miranda Vale', language: 'en-US', kind: 'full' }],
    },
    {
      id: 'CHR002', name: 'Tove',
      appearances: [
        { scene: 'SC001', presence: 'on_screen' },
        { scene: 'SC002', presence: 'on_screen' },
      ],
    },
    {
      id: 'CHR007', name: 'River Patrol', is_group: true,
      appearances: [{ scene: 'SC002', presence: 'on_screen' }],
    },
    { id: 'CHR008', name: 'Harbour Authority', is_group: true },
  ];
  files[STORY_FILE].character_relations = [
    {
      id: 'CRL001', from_character_ref: 'CHR001', to_character_ref: 'CHR007', kind: 'member_of',
      starts_with_event_ref: 'EVT001', ends_with_event_ref: 'EVT003',
    },
    {
      id: 'CRL003', from_character_ref: 'CHR001', to_character_ref: 'CHR007', kind: 'leads',
      starts_with_event_ref: 'EVT003',
    },
    { id: 'CRL002', from_character_ref: 'CHR007', to_character_ref: 'CHR008', kind: 'member_of' },
  ];
  files[STORY_FILE].story_facts = [
    { id: 'FCT001', statement: 'The Patrol forged the permits.', about_character_refs: ['CHR007'] },
    { id: 'FCT002', statement: 'The ferry is hidden in the reeds.' },
    { id: 'FCT003', statement: 'The lock gate is jammed.', known_from_start: { audience: true, character_refs: ['CHR001'] } },
  ];
  files[STORY_FILE].story_events = [
    {
      id: 'EVT001', title: 'Wreckage reaches the quay', occurs_in: 'SC001', location_ref: 'LOC001',
      false_beliefs: [{ fact_ref: 'FCT002', belief: 'The ferry sank.', audience: true, character_refs: ['CHR001', 'CHR002'] }],
    },
    {
      id: 'EVT002', title: 'Someone cuts the cable', untold: 'off_screen', modality: 'alleged',
      reveals_facts: [{ fact_ref: 'FCT002', character_refs: ['CHR002'] }],
      false_beliefs: [{ fact_ref: 'FCT001', belief: 'Tove forged the permits.', character_refs: ['CHR002'] }],
    },
    {
      id: 'EVT005', title: 'Mira reads the logbook', occurs_in: 'SC002', location_ref: 'LOC001',
      reveals_facts: [{ fact_ref: 'FCT002', character_refs: ['CHR001'] }],
    },
    {
      id: 'EVT003', title: 'Mira finds the ferry', occurs_in: 'SC003', location_ref: 'LOC001',
      reveals_facts: [{ fact_ref: 'FCT002', audience: true }],
    },
    {
      id: 'EVT004', title: 'Harbour radio admits the cover-up', occurs_in: 'SC004', location_ref: 'LOC002',
      reveals_facts: [{ fact_ref: 'FCT002', audience: true, character_refs: ['CHR002'] }],
    },
  ];

  files[SCENES_FILE] = {
    version: '1.1.0',
    narrative_arc: 'journey',
    plot_threads: [
      { id: 'THD003', label: 'Harbour weather', scene_refs: ['SC001', 'SC002'] },
      { id: 'THD001', label: 'The missing ferry', scene_refs: ['SC001', 'SC002', 'SC003'], role: 'main' },
      { id: 'THD004', label: 'Tove past', scene_refs: ['SC002', 'SC004'], role: 'subplot' },
      { id: 'THD002', label: 'The forged permits', scene_refs: ['SC001', 'SC003'], role: 'main' },
    ],
    dramatic_promises: [
      {
        id: 'PRM001', prompt: 'Where is the ferry?', opened_in_scene_ref: 'SC001', expectation: 'answer',
        closed_in_scene_refs: ['SC003'], answer_fact_ref: 'FCT002',
      },
      {
        id: 'PRM002', prompt: 'Is the lock gate jammed?', opened_in_scene_ref: 'SC001', expectation: 'answer',
        closed_in_scene_refs: ['SC002'], answer_fact_ref: 'FCT003',
      },
    ],
    scenes: [
      {
        id: 'SC001', title: 'Scene 1', role: 'hook', timebox: { target: 1 }, supports_goals: ['G001'], covers: {},
        accounts: [{ source_character_ref: 'CHR002', fact_ref: 'FCT002', stance: 'denies' }],
      },
      {
        id: 'SC002', title: 'Scene 2', role: 'teach', timebox: { target: 1 }, supports_goals: ['G001'], covers: {},
        scene_intents: [{
          character_ref: 'CHR001', objective: 'Reach the ferry',
          objective_result: 'abandoned', obstacle: 'The tide has turned.',
        }],
      },
      { id: 'SC003', title: 'Scene 3', role: 'teach', timebox: { target: 1 }, supports_goals: ['G001'], covers: {} },
      { id: 'SC004', title: 'Scene 4', role: 'teach', timebox: { target: 1 }, supports_goals: ['G001'], covers: {} },
    ],
    graph: {
      entry: 'SC001',
      main_path: 'PTH001',
      endings: [
        { scene_id: 'SC003', code: 'found', label: 'Ferry found' },
        { scene_id: 'SC004', code: 'radio', label: 'Radio truth' },
      ],
      transitions: [
        { id: 'TR001', from: 'SC001', to: 'SC002', kind: 'choice', label: 'Search the patrol boat' },
        { id: 'TR002', from: 'SC002', to: 'SC003', kind: 'choice', label: 'Follow the reeds' },
        { id: 'TR003', from: 'SC001', to: 'SC004', to_segment: 'SEG002', kind: 'choice', label: 'Check the radio cabin' },
        { id: 'TR004', from: 'SC002', to: 'SC001', kind: 'choice', label: 'Return to the quay' },
      ],
      paths: [
        { id: 'PTH001', name: 'Reeds route', transitions: ['TR001', 'TR002'] },
        { id: 'PTH002', name: 'Radio route', transitions: ['TR003'] },
        { id: 'PTH003', name: 'Loop route', transitions: ['TR001', 'TR004', 'TR001', 'TR002'] },
      ],
    },
  };

  files[SCREENPLAY_FILE] = {
    version: '1.0.0',
    scenes: [
      {
        scene_ref: 'SC001', number: '1', setting: { place: 'exterior', location_ref: 'LOC001', time: 'night' },
        blocks: [
          { id: 'SB001', kind: 'action' },
          { id: 'SB002', kind: 'heading', setting: { place: 'interior', location_ref: 'LOC002', time: 'continuous' } },
          { id: 'SB003', kind: 'action' },
          { id: 'SB008', kind: 'heading', setting: { place: 'exterior', location_ref: 'LOC001' } },
          { id: 'SB009', kind: 'action' },
        ],
      },
      {
        scene_ref: 'SC002', number: '2', setting: { place: 'exterior', location_ref: 'LOC001' },
        route_settings: [
          { story_transition_refs: ['TR002'], setting: { place: 'exterior', location_ref: 'LOC003', time: 'dawn' } },
        ],
        blocks: [
          { id: 'SB004', kind: 'speech', speaker_ref: 'CHR007', speaker_member: 1 },
          { id: 'SB010', kind: 'speech', speaker_ref: 'CHR007', speaker_member: 2 },
          { id: 'SB005', kind: 'speech', delivery: 'voice_over' },
          { id: 'SB006', kind: 'speech', speaker_refs: ['CHR001', 'CHR002'] },
          { id: 'SB011', kind: 'speech', speaker_ref: 'CHR001', line_ref: 'LN001' },
          { id: 'SB012', kind: 'heading', setting: { place: 'interior', location_ref: 'LOC002' } },
          { id: 'SB013', kind: 'action', story_transition_refs: ['TR002'] },
        ],
      },
      {
        scene_ref: 'SC003', number: '3', setting: { place: 'exterior', location_ref: 'LOC001', time: 'dawn' },
        blocks: [{ id: 'SB007', kind: 'action' }],
      },
      {
        scene_ref: 'SC004', number: '4', setting: { place: 'exterior', location_ref: 'LOC001', time: 'night' },
        segments: [
          {
            id: 'SEG001',
            blocks: [
              { id: 'SB014', kind: 'action' },
              { id: 'SB015', kind: 'heading', setting: { place: 'interior', location_ref: 'LOC002', time: 'continuous' } },
            ],
          },
          {
            id: 'SEG002',
            blocks: [{ id: 'SB016', kind: 'action' }],
          },
        ],
      },
    ],
  };

  files[VARIANTS_FILE] = {
    version: '1.0.0',
    variants: [
      { id: 'DLV001', name: 'Reeds cut', language: 'pl-PL', confidentiality: 'public', duration_minutes: 10, path_ref: 'PTH001' },
      { id: 'DLV002', name: 'Radio cut', language: 'pl-PL', confidentiality: 'public', duration_minutes: 10, path_ref: 'PTH002' },
      { id: 'DLV003', name: 'Loop cut', language: 'pl-PL', confidentiality: 'public', duration_minutes: 15, path_ref: 'PTH003' },
    ],
  };

  files[SCRIPT_FILE] = {
    version: '1.0.0',
    generation: { status: 'draft' },
    voice: { language: 'pl-PL' },
    script: {
      title: 'Zaginiony prom',
      character_wording: [{ character_ref: 'CHR007', member_cue: 'Strażnik' }],
      scenes: [
        { scene_id: 'SC002', lines: [{ line_ref: 'LN001', text: 'Sprawdzę trzcinę.' }] },
      ],
      screenplay: [
        { block_ref: 'SB001', text: 'Mira schodzi na nabrzeże.' },
        { block_ref: 'SB003', text: 'Mira zagląda do kabiny.' },
        { block_ref: 'SB009', text: 'Mira wraca na nabrzeże.' },
        { block_ref: 'SB004', text: 'Stać!' },
        { block_ref: 'SB010', text: 'Pokaż dokumenty!' },
        { block_ref: 'SB005', speaker_cue: 'Dyspozytor', text: 'Wracajcie na brzeg.' },
        { block_ref: 'SB006', text: 'Za późno!' },
        { block_ref: 'SB013', text: 'Łódź dobija do pomostu.' },
        { block_ref: 'SB007', text: 'Prom stoi w trzcinach.' },
        { block_ref: 'SB014', text: 'Latarnia miga z brzegu.' },
        { block_ref: 'SB016', text: 'Radio trzeszczy w kabinie.' },
      ],
    },
  };
  return files;
}
