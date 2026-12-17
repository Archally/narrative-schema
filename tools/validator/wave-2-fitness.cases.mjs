// @ts-check
// Fixtures for the Narrative 1.8.5 fitness cases: kinship, untold events, dreamed and imagined
// events, basis and evidence, steadfast characters, story facts, scene locations, material outside
// a cut's scenes, measured scene lengths and relation sentences. Each fixture is a whole model as
// plain data (file path -> document); a runner writes it with a YAML serializer and validates it.
// The Narrative validator and Narrative Core both run these cases. No imports, so the module is
// usable from any runner.

/**
 * @typedef {Record<string, unknown>} Doc
 * @typedef {Record<string, Doc>} ModelFiles
 */

/** @param {number} count */
function linearScenes(count) {
  return Array.from({ length: count }, (_, index) => ({
    id: `SC${String(index + 1).padStart(3, '0')}`,
    title: `Scene ${index + 1}`,
    role: index === 0 ? 'hook' : 'teach',
    timebox: { target: 1 },
    supports_goals: ['G001'],
    covers: {},
  }));
}

/**
 * @param {Doc | undefined} scenesDoc
 * @returns {string[]}
 */
function sceneIdsOf(scenesDoc) {
  const scenes = Array.isArray(scenesDoc?.scenes) ? scenesDoc.scenes : linearScenes(6);
  return scenes.map((scene) => String(scene.id));
}

/**
 * A small linear model with evidence and a storyworld; overrides replace whole documents.
 *
 * @param {{ scenes?: Doc, storyworld?: Doc, variants?: Doc, script?: Doc }} [parts]
 * @returns {ModelFiles}
 */
export function buildModel(parts = {}) {
  /** @type {ModelFiles} */
  const files = {
    'narrative.yaml': {
      version: '1.0.0',
      id: 'N001',
      name: 'The Farm',
      planes: {
        intent: { folder: 'intent', intent: 'intent/intent.yaml' },
        knowledge: {
          folder: 'knowledge',
          concepts: 'knowledge/concepts.yaml',
          claims: 'knowledge/claims.yaml',
          evidence: 'knowledge/evidence.yaml',
          storyworld: 'knowledge/storyworld.yaml',
        },
        orchestration: { folder: 'orchestration', scenes: 'orchestration/scenes.yaml' },
        delivery: {
          folder: 'delivery',
          variants: 'delivery/variants.yaml',
          ...(parts.script ? { scripts: ['delivery/script.pl-PL.yaml'] } : {}),
        },
        assurance: { folder: 'assurance' },
      },
    },
    'intent/intent.yaml': {
      version: '1.0.0',
      topic_statement: 'Who keeps the farm.',
      audience: { level: 'intermediate', roles: ['viewer'] },
      goals: [{ id: 'G001', statement: 'Follow who keeps the farm.', priority: 'must' }],
      constraints: { duration_minutes: 10, language: 'en-US', format: 'lecture' },
      north_star: { statement: 'The audience can say who keeps the farm and why.' },
    },
    'knowledge/concepts.yaml': {
      version: '1.0.0',
      concepts: [{ id: 'C001', term: 'Inheritance', definition: 'What passes to the next owner of the farm.' }],
    },
    'knowledge/claims.yaml': {
      version: '1.0.0',
      claims: [{ id: 'CLM001', title: 'The farm stays in the family', strength: 'strong', supports_goals: ['G001'], key_terms: ['C001'], evidence_refs: ['E002'] }],
    },
    'knowledge/evidence.yaml': {
      version: '1.0.0',
      evidence: [
        { id: 'E002', title: 'The novel, chapter one', kind: 'internal', citation: 'Chapter one opens on the question of the farm.' },
        { id: 'E004', title: "Director's notes", kind: 'internal', citation: 'The auction is the turning point of act two.' },
      ],
    },
    'orchestration/scenes.yaml': parts.scenes ?? { version: '1.0.0', narrative_arc: 'journey', scenes: linearScenes(6) },
    'knowledge/storyworld.yaml': parts.storyworld ?? {
      version: '1.0.0',
      characters: [{ id: 'CHR001', name: 'Kasia' }, { id: 'CHR002', name: 'Marek' }],
    },
    'delivery/variants.yaml': parts.variants ?? {
      version: '1.0.0',
      variants: [{
        id: 'DLV001',
        name: 'Full',
        language: 'en-US',
        confidentiality: 'public',
        duration_minutes: 10,
        scene_selection: { scene_ids: sceneIdsOf(parts.scenes) },
      }],
    },
  };
  if (parts.script) {
    files['delivery/script.pl-PL.yaml'] = parts.script;
  }
  return files;
}

/** The farm's characters, used by several storyworld fixtures. */
export const FARM_CHARACTERS = Object.freeze([
  { id: 'CHR001', name: 'Kasia' },
  { id: 'CHR002', name: 'Marek' },
  { id: 'CHR003', name: 'Ola' },
  { id: 'CHR004', name: 'Grandfather' },
  { id: 'CHR005', name: 'The buyer' },
]);

/**
 * A branching scenes document: SC001 -> SC002, then TR001 to SC003 or TR002 to SC004, both
 * ending in SC005; TR003 leaves SC003 for SC005 and TR004 leaves SC004 for SC005.
 * PTH001 takes TR000, TR001, TR003; PTH002 takes TR000, TR002, TR004.
 */
export function branchingScenes() {
  const scenes = linearScenes(5);
  return {
    version: '1.1.0',
    narrative_arc: 'journey',
    scenes,
    graph: {
      entry: 'SC001',
      endings: [{ scene_id: 'SC005', code: 'end', label: 'The end' }],
      transitions: [
        { id: 'TR000', from: 'SC001', to: 'SC002', kind: 'default', label: 'Morning' },
        { id: 'TR001', from: 'SC002', to: 'SC003', kind: 'choice', label: 'Search the attic' },
        { id: 'TR002', from: 'SC002', to: 'SC004', kind: 'choice', label: 'Go to the market' },
        { id: 'TR003', from: 'SC003', to: 'SC005', kind: 'default', label: 'Evening' },
        { id: 'TR004', from: 'SC004', to: 'SC005', kind: 'default', label: 'Evening' },
      ],
      paths: [
        { id: 'PTH001', name: 'Attic', transitions: ['TR000', 'TR001', 'TR003'] },
        { id: 'PTH002', name: 'Market', transitions: ['TR000', 'TR002', 'TR004'] },
      ],
      main_path: 'PTH001',
    },
  };
}

/** Variants that deliver each path of `branchingScenes`. */
export function branchingVariants() {
  return {
    version: '1.0.0',
    variants: [
      { id: 'DLV001', name: 'Attic', language: 'en-US', confidentiality: 'public', path_ref: 'PTH001', scene_selection: { scene_ids: ['SC001', 'SC002', 'SC003', 'SC005'] } },
      { id: 'DLV002', name: 'Market', language: 'en-US', confidentiality: 'public', path_ref: 'PTH002', scene_selection: { scene_ids: ['SC001', 'SC002', 'SC004', 'SC005'] } },
    ],
  };
}

/** NAR-01: kinship relations, from the parent to the child, and one symmetric entry per pair. */
export function nar01Storyworld() {
  return {
    version: '1.0.0',
    characters: FARM_CHARACTERS.slice(0, 3),
    character_relations: [
      { id: 'CRL001', from_character_ref: 'CHR001', to_character_ref: 'CHR002', kind: 'parent_of', basis: 'Adoptive father.' },
      { id: 'CRL002', from_character_ref: 'CHR002', to_character_ref: 'CHR003', kind: 'sibling_of' },
      { id: 'CRL003', from_character_ref: 'CHR002', to_character_ref: 'CHR003', kind: 'opposes', tension: 'Both want the farm.' },
    ],
  };
}

/** NAR-02: a backstory event, a recounting scene, an off-screen decision on TR001 and an event that needs it. */
export function nar02Storyworld() {
  return {
    version: '1.0.0',
    characters: FARM_CHARACTERS.slice(0, 3),
    story_events: [
      { id: 'EVT010', title: 'The brothers quarrel over the inheritance', untold: 'backstory' },
      { id: 'EVT011', title: 'Ola tells Kasia about the old quarrel', occurs_in: 'SC002', recounts_events: ['EVT010'] },
      { id: 'EVT012', title: 'Marek decides to sell the farm', untold: 'off_screen', on_transitions: ['TR001'] },
      { id: 'EVT013', title: 'The buyer arrives', occurs_in: 'SC005', requires_events: ['EVT012', 'EVT010'] },
    ],
  };
}

/** NAR-03: a dreamed event a later event depends on, and an imagined one. */
export function nar03Storyworld() {
  return {
    version: '1.0.0',
    characters: FARM_CHARACTERS.slice(0, 2),
    story_events: [
      { id: 'EVT020', title: 'The barn burns', occurs_in: 'SC003', modality: 'dreamed' },
      { id: 'EVT021', title: 'Kasia moves the horses', occurs_in: 'SC004', requires_events: ['EVT020'] },
      { id: 'EVT022', title: 'Kasia sees herself selling the farm', occurs_in: 'SC005', modality: 'imagined' },
    ],
  };
}

/** NAR-04: a scenes document whose tension and promise carry a basis and evidence. */
export function nar04Scenes() {
  const scenes = linearScenes(6);
  scenes[2] = { ...scenes[2], tension_level: 4, tension_basis: "Director's note: the turning point of act two.", tension_evidence: ['E004'] };
  return {
    version: '1.0.0',
    narrative_arc: 'journey',
    scenes,
    dramatic_promises: [
      {
        id: 'PRM001',
        prompt: 'Will Kasia keep the farm?',
        opened_in_scene_ref: 'SC001',
        expectation: 'answer',
        closed_in_scene_refs: ['SC006'],
        basis: 'The novel opens on this question.',
        evidence: ['E002'],
      },
    ],
  };
}

/** NAR-04: a Polish script that words Kasia with a basis and evidence. */
export function nar04Script() {
  return {
    version: '1.0.0',
    generation: { status: 'draft' },
    voice: { language: 'pl-PL' },
    script: {
      title: 'Gospodarstwo',
      character_wording: [
        { character_ref: 'CHR001', age_text: 'mała dziewczynka', pronouns: 'ona/jej', basis: 'Tak opisuje ją powieść.', evidence: ['E002'] },
      ],
    },
  };
}

/** NAR-05: a character with an arc, a steadfast one and one with neither. */
export function nar05Storyworld() {
  return {
    version: '1.0.0',
    characters: [
      {
        id: 'CHR001',
        name: 'Kasia',
        arc: { start_state: 'Wants to leave the farm.', end_state: 'Chooses to keep the farm.', buildup_event_refs: ['EVT001'], turn_event_ref: 'EVT002' },
      },
      { id: 'CHR004', name: 'Grandfather', steadfast: { state: 'Believes the farm must stay in the family.' } },
      { id: 'CHR005', name: 'The buyer' },
    ],
    story_events: [
      { id: 'EVT001', title: 'Kasia reads the old letters', occurs_in: 'SC002' },
      { id: 'EVT002', title: 'Kasia refuses the offer', occurs_in: 'SC005' },
    ],
  };
}

/** NAR-06: the audience learns FCT001 in SC001, Kasia only in SC003 (PTH001); SC005 needs Kasia to know it. */
export function nar06Storyworld() {
  return {
    version: '1.0.0',
    characters: FARM_CHARACTERS.slice(0, 2),
    story_facts: [{ id: 'FCT001', statement: "Marek is Kasia's father." }],
    story_events: [
      { id: 'EVT001', title: 'Marek reads the birth certificate', occurs_in: 'SC001', reveals_facts: [{ fact_ref: 'FCT001', audience: true, character_refs: ['CHR002'] }] },
      { id: 'EVT002', title: 'Kasia finds the letter', occurs_in: 'SC003', reveals_facts: [{ fact_ref: 'FCT001', character_refs: ['CHR001'] }] },
      { id: 'EVT003', title: 'Kasia confronts Marek', occurs_in: 'SC005', requires_known_facts: [{ fact_ref: 'FCT001', character_refs: ['CHR001'] }] },
    ],
  };
}

/** NAR-07: a scene set at a location without a screenplay, and an event the scene tells. */
export function nar07Parts() {
  const scenes = linearScenes(2);
  scenes[0] = { ...scenes[0], place: 'exterior', time: 'night', location_ref: 'LOC001' };
  scenes[1] = { ...scenes[1], place: 'interior_exterior' };
  return {
    scenes: { version: '1.0.0', narrative_arc: 'journey', scenes },
    storyworld: {
      version: '1.0.0',
      characters: FARM_CHARACTERS.slice(0, 1),
      locations: [{ id: 'LOC001', name: 'Station' }, { id: 'LOC002', name: 'Road' }],
      story_events: [{ id: 'EVT001', title: 'The train leaves', occurs_in: 'SC001' }],
    },
  };
}

/** NAR-08: a released cut with cards and credits outside its two measured scenes. */
export function nar08Parts() {
  const scenes = linearScenes(2).map((scene, index) => ({ ...scene, duration_seconds: index === 0 ? 60 : 30.5 }));
  return {
    scenes: { version: '1.0.0', narrative_arc: 'journey', scenes },
    variants: {
      version: '1.0.0',
      variants: [
        {
          id: 'DLV001',
          name: 'Released cut',
          language: 'en-US',
          confidentiality: 'public',
          scene_selection: { scene_ids: ['SC001', 'SC002'] },
          film: {
            voice: { source: 'recorded' },
            outside_scenes: [
              { kind: 'card', seconds: 5 },
              { kind: 'card', after_scene_ref: 'SC001', seconds: 3 },
              { kind: 'credits', after_scene_ref: 'SC002', seconds: 40 },
            ],
          },
        },
      ],
    },
  };
}

/** NAR-08: a spoken cut with six words, one pause and 48 seconds outside scenes. */
export function nar08FilmModel() {
  const parts = nar08Parts();
  const model = buildModel(parts);
  /** @type {Doc} */ (parts.variants.variants[0].film).max_seconds = 50;
  const manifest = /** @type {{ planes: { orchestration: Doc, delivery: Doc } }} */ (model['narrative.yaml']);
  manifest.planes.orchestration.film = 'orchestration/film.yaml';
  manifest.planes.delivery.scripts = ['delivery/script.en-US.yaml'];
  model['orchestration/film.yaml'] = {
    version: '1.0.0',
    work: { version: 1 },
    lines: [{ id: 'LN001', scene_ref: 'SC001' }, { id: 'LN002', scene_ref: 'SC002' }],
  };
  model['delivery/script.en-US.yaml'] = {
    version: '1.0.0',
    generation: { status: 'draft' },
    voice: { language: 'en-US', pacing: { words_per_minute_target: 120, seconds_between_lines: 0.5 } },
    script: {
      scenes: [
        { scene_id: 'SC001', timebox_minutes: { target: 1 }, lines: [{ line_ref: 'LN001', text: 'The gate opens.' }] },
        { scene_id: 'SC002', timebox_minutes: { target: 1 }, lines: [{ line_ref: 'LN002', text: 'The buyer arrives.' }] },
      ],
    },
  };
  return model;
}

/** NAR-09: a planned scene, a measured-only scene and a scene with both, in one five-minute variant. */
export function nar09Parts() {
  const scenes = linearScenes(3);
  scenes[1] = { ...scenes[1], duration_seconds: 84.6 };
  delete scenes[1].timebox;
  scenes[2] = { ...scenes[2], timebox: { target: 1.5 }, duration_seconds: 100 };
  return {
    scenes: { version: '1.0.0', narrative_arc: 'journey', scenes },
    variants: {
      version: '1.0.0',
      variants: [{ id: 'DLV001', name: 'Talk', language: 'en-US', confidentiality: 'public', duration_minutes: 5, scene_selection: { scene_ids: ['SC001', 'SC002', 'SC003'] } }],
    },
  };
}

/** NAR-12: a Polish script that states one relation as a whole sentence. */
export function nar12Parts() {
  return {
    storyworld: {
      version: '1.0.0',
      characters: FARM_CHARACTERS.slice(0, 3),
      character_relations: [
        { id: 'CRL001', from_character_ref: 'CHR001', to_character_ref: 'CHR002', kind: 'trusts' },
        { id: 'CRL007', from_character_ref: 'CHR003', to_character_ref: 'CHR002', kind: 'trusts' },
      ],
    },
    script: {
      version: '1.0.0',
      generation: { status: 'draft' },
      voice: { language: 'pl-PL' },
      script: { title: 'Gospodarstwo', record_titles: [{ target_ref: 'CRL007', title: 'Siostra ufa bratu' }] },
    },
  };
}
