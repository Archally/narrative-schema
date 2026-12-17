// @ts-check
import { branchingScenes, branchingVariants, buildModel, nar06Storyworld } from './wave-2-fitness.cases.mjs';

export const WAVE_3_BASELINE_SOURCE_REF = 'ec805eef7b055baa0e8926e53bd3463da452ff4d';
export const SCENES_FILE = 'orchestration/scenes.yaml';
export const STORYWORLD_FILE = 'knowledge/storyworld.yaml';

export const sceneIntents = [
  {
    character_ref: 'CHR001',
    objective: 'Find the deed before the auction.',
    opposed_by_character_refs: ['CHR002', 'CHR004'],
    inner_conflict: 'She wants to expose the truth but fears losing her family.',
  },
  {
    character_ref: 'CHR002',
    objective: 'Keep the deed hidden until the auction ends.',
    opposed_by_character_refs: ['CHR001'],
  },
];
export const viewpoint = { mode: 'internal', character_ref: 'CHR001' };
export const accounts = [
  { source_character_ref: 'CHR001', fact_ref: 'FCT001', stance: 'asserts' },
  { source_character_ref: 'CHR002', fact_ref: 'FCT001', stance: 'denies' },
];

/** @param {'linear' | 'graph'} dispatch @param {Record<string, unknown>} [annotations] */
export function wave3Model(dispatch, annotations = {}) {
  const branching = dispatch === 'graph';
  const world = nar06Storyworld();
  const files = buildModel({
    ...(branching ? { scenes: branchingScenes(), variants: branchingVariants() } : {}),
    storyworld: {
      version: world.version,
      characters: [
        { ...world.characters[0], appearances: [{ scene: 'SC001', presence: 'on_screen' }] },
        { ...world.characters[1], appearances: [{ scene: 'SC001', presence: 'on_screen' }] },
        { id: 'CHR003', name: 'Ola', story_role: 'narrator' },
        { id: 'CHR004', name: 'The auctioneer', appearances: [{ scene: 'SC002', presence: 'on_screen' }] },
      ],
      story_facts: [
        ...world.story_facts,
        { id: 'FCT002', statement: 'The auction will take place in the market.' },
      ],
    },
  });
  const scenes = /** @type {Record<string, unknown>[]} */ (files[SCENES_FILE].scenes);
  Object.assign(scenes[0], structuredClone(annotations));
  return files;
}

/** @param {boolean} withAccounts */
export function wave3RouteModel(withAccounts) {
  const scenes = branchingScenes();
  if (withAccounts) {
    Object.assign(scenes.scenes[4], { accounts: structuredClone(accounts) });
  }
  return buildModel({ scenes, storyworld: nar06Storyworld(), variants: branchingVariants() });
}

/** @param {string} character_ref @param {string[]} [opponents] */
const intent = (character_ref, opponents) => ({
  character_ref,
  objective: 'Find the deed.',
  ...(opponents ? { opposed_by_character_refs: opponents } : {}),
});

export const sceneIntentCases = {
  positive: [
    { scene_intents: sceneIntents },
    { scene_intents: [intent('CHR001'), intent('CHR002')] },
    {},
  ],
  shape: [
    { value: { scene_intents: [] }, path: '/scenes/0/scene_intents' },
    { value: { scene_intents: [{ ...intent('CHR001'), objective: ' \n\t' }] }, path: '/scenes/0/scene_intents/0/objective' },
    { value: { scene_intents: [{ ...intent('CHR001'), inner_conflict: ' \t' }] }, path: '/scenes/0/scene_intents/0/inner_conflict' },
    { value: { scene_intents: [intent('CHR001', [])] }, path: '/scenes/0/scene_intents/0/opposed_by_character_refs' },
    { value: { scene_intents: [intent('CHR001', ['CHR002', 'CHR002'])] }, path: '/scenes/0/scene_intents/0/opposed_by_character_refs' },
    { value: { scene_intents: [{ ...intent('CHR001'), extra: true }] }, path: '/scenes/0/scene_intents/0' },
  ],
  semantic: [
    { value: { scene_intents: [intent('CHR999')] }, code: 'missing_reference', path: 'scenes[0].scene_intents[0].character_ref', kind: 'character' },
    { value: { scene_intents: [intent('CHR001', ['CHR999'])] }, code: 'missing_reference', path: 'scenes[0].scene_intents[0].opposed_by_character_refs[0]', kind: 'character' },
    { value: { scene_intents: [intent('CHR001', ['CHR001'])] }, code: 'scene_intent_self_opposition', path: 'scenes[0].scene_intents[0].opposed_by_character_refs[0]' },
    { value: { scene_intents: [...sceneIntents, intent('CHR001')] }, code: 'scene_intent_duplicate_character', path: 'scenes[0].scene_intents[2].character_ref' },
  ],
};

export const viewpointCases = {
  positive: [{ viewpoint }, { viewpoint: { mode: 'external' } }, { viewpoint: { mode: 'unrestricted' } }, {}],
  shape: [
    { value: { viewpoint: { mode: 'external', character_ref: 'CHR001' } }, path: '/scenes/0/viewpoint/character_ref' },
    { value: { viewpoint: { mode: 'unrestricted', character_ref: 'CHR001' } }, path: '/scenes/0/viewpoint/character_ref' },
    { value: { viewpoint: { mode: 'internal' } }, path: '/scenes/0/viewpoint' },
    { value: { viewpoint: { mode: 'omniscient' } }, path: '/scenes/0/viewpoint/mode' },
    { value: { viewpoint: { ...viewpoint, extra: true } }, path: '/scenes/0/viewpoint' },
  ],
  semantic: [
    { value: { viewpoint: { ...viewpoint, character_ref: 'CHR999' } }, code: 'missing_reference', path: 'scenes[0].viewpoint.character_ref', kind: 'character' },
    { value: { viewpoint: { ...viewpoint, character_ref: 'FCT001' } }, code: 'invalid_reference_kind', path: 'scenes[0].viewpoint.character_ref', kind: 'character' },
  ],
};

export const accountCases = {
  positive: [
    { accounts },
    { accounts: [...accounts, { source_character_ref: 'CHR001', fact_ref: 'FCT002', stance: 'questions' }] },
    {},
  ],
  shape: [
    { value: { accounts: [] }, path: '/scenes/0/accounts' },
    { value: { accounts: [accounts[0], { ...accounts[1], fact_ref: 'CHR001' }] }, path: '/scenes/0/accounts/1/fact_ref' },
    { value: { accounts: [accounts[0], { ...accounts[1], source_character_ref: 'FCT001' }] }, path: '/scenes/0/accounts/1/source_character_ref' },
    { value: { accounts: [accounts[0], { ...accounts[1], stance: 'knows' }] }, path: '/scenes/0/accounts/1/stance' },
    { value: { accounts: [{ ...accounts[0], extra: true }] }, path: '/scenes/0/accounts/0' },
  ],
  semantic: [
    { value: { accounts: [accounts[0], { ...accounts[1], source_character_ref: 'CHR999' }] }, code: 'missing_reference', path: 'scenes[0].accounts[1].source_character_ref', kind: 'character' },
    { value: { accounts: [accounts[0], { ...accounts[1], fact_ref: 'FCT999' }] }, code: 'missing_reference', path: 'scenes[0].accounts[1].fact_ref', kind: 'story_fact' },
    { value: { accounts: [accounts[0], { ...accounts[1], fact_ref: 'CHR001' }] }, code: 'invalid_reference_kind', path: 'scenes[0].accounts[1].fact_ref', kind: 'story_fact' },
    { value: { accounts: [accounts[0], { ...accounts[1], source_character_ref: 'FCT001' }] }, code: 'invalid_reference_kind', path: 'scenes[0].accounts[1].source_character_ref', kind: 'character' },
    { value: { accounts: [...accounts, accounts[0]] }, code: 'scene_account_duplicate_pair', path: 'scenes[0].accounts[2]' },
    { value: { accounts: [...accounts, { ...accounts[0], stance: 'questions' }] }, code: 'scene_account_duplicate_pair', path: 'scenes[0].accounts[2]' },
  ],
};

export const descriptionPointers = {
  'intent/narrative.intent.schema.yaml': [
    '/properties/constraints/properties/accessibility',
    '/properties/constraints/properties/language',
  ],
  'knowledge/narrative.claims.schema.yaml': [
    '/properties/claims/items/properties/depends_on_claims',
    '/properties/claims/items/properties/evidence_refs',
    '/properties/claims/items/properties/scope_conditions',
    '/properties/claims/items/properties/x-sources',
  ],
  'knowledge/narrative.concepts.schema.yaml': [
    '/properties/concepts',
    '/properties/concepts/items/properties/anticipated_questions',
    '/properties/concepts/items/properties/prerequisites',
    '/properties/concepts/items/properties/taught_in_scenes',
    '/properties/concepts/items/properties/used_in_claims',
    '/properties/concepts/items/properties/x-sources',
  ],
  'delivery/narrative.script.schema.yaml': [
    '/properties/script/properties/character_wording/items/properties/character_ref',
    '/properties/script/properties/character_wording/items/properties/evidence',
    '/properties/script/properties/character_wording/items/properties/grammatical_agreement/properties/gender',
    '/properties/script/properties/record_titles/items/properties/title',
  ],
};
