// SPDX-License-Identifier: Apache-2.0
import { NARRATIVE_BUNDLED_CURRENT_SUITE_RELEASE, NARRATIVE_SUPPORTED_SUITE_RELEASES } from './core/suite-releases.mjs';
import { buildModel } from './wave-2-fitness.cases.mjs';

export const previousRelease = NARRATIVE_SUPPORTED_SUITE_RELEASES.at(-2);
export const sceneFile = 'orchestration/scenes.yaml';
export const storyFile = 'knowledge/storyworld.yaml';
const screenplayFile = 'orchestration/screenplay.yaml';
const reveal = { fact_ref: 'FCT001', audience: true, character_refs: ['CHR001'] };
export const firstRoute = ['TR001', 'TR003', 'TR004', 'TR003', 'TR005'];
export const siblingRoute = ['TR002', 'TR006', 'TR004', 'TR006', 'TR005'];

export function wave4Model() {
  const scenes = ['SC001', 'SC002', 'SC003', 'SC004'].map((id) => ({
    id, title: id, role: 'teach', timebox: { target: 1 }, covers: {}, supports_goals: ['G001'],
  }));
  const edge = (id, from, to, data = {}) => ({
    id, from, to, kind: 'choice', label: id, ...data,
  });
  const transitions = [
    edge('TR001', 'SC001', 'SC002', { effects: { detour: true }, consequence_event_refs: ['EVT002', 'EVT004'] }),
    edge('TR002', 'SC001', 'SC002', { consequence_event_refs: ['EVT005'] }),
    edge('TR003', 'SC002', 'SC003', { when: { detour: true } }),
    edge('TR006', 'SC002', 'SC003', { kind: 'default' }),
    edge('TR004', 'SC003', 'SC002', { when: { returned: false }, effects: { returned: true } }),
    edge('TR005', 'SC003', 'SC004'),
  ];
  const graph = {
    entry: 'SC001',
    endings: [{ scene_id: 'SC004', code: 'done', label: 'The story ends' }],
    state: { detour: { type: 'boolean', initial: false }, returned: { type: 'boolean', initial: false } },
    transitions,
  };
  const sceneDoc = {
    version: '1.1.0', narrative_arc: 'journey', scenes, graph,
    plot_threads: [{ id: 'THD001', label: 'Taking a shortcut', scene_refs: ['SC001', 'SC002'], theme_refs: ['THM001'] }],
  };
  scenes[0].theme_refs = ['THM001'];
  const relation = {
    id: 'CRL001', from_character_ref: 'CHR001', to_character_ref: 'CHR002', kind: 'distrusts',
    shifts_in_scene_ref: 'SC002', on_transitions: ['TR001'],
  };
  const events = [
    { id: 'EVT001', title: 'Mother warns Red', occurs_in: 'SC001' },
    { id: 'EVT002', title: 'Red notices the wolf', occurs_in: 'SC002', on_transitions: ['TR001'],
      causal_expectation: 'prerequisite_expected', requires_events: ['EVT001'], reveals_facts: [reveal] },
    { id: 'EVT003', title: 'Red acts on what she has learned', occurs_in: 'SC003', on_transitions: ['TR003'],
      requires_known_facts: [reveal] },
    { id: 'EVT004', title: 'The wolf slips ahead', untold: 'off_screen', on_transitions: ['TR001'] },
    { id: 'EVT005', title: 'Red meets a woodcutter', occurs_in: 'SC002', on_transitions: ['TR002'] },
  ];
  const pair = { choice_transition_ref: 'TR001', consequence_event_ref: 'EVT002' };
  const theme = {
    id: 'THM001', statement: 'Heeding a warning makes deception easier to spot.', realizations: [pair],
  };
  const facts = [{ id: 'FCT001', statement: 'The wolf knows the way to the cottage.' }];
  const world = {
    version: '1.0.0', characters: [{ id: 'CHR001', name: 'Red' }, { id: 'CHR002', name: 'Wolf' }],
    character_relations: [relation], story_events: events, story_facts: facts, thematic_throughlines: [theme],
  };
  const files = buildModel({ scenes: sceneDoc, storyworld: world });
  const planes = files['narrative.yaml'].planes;
  delete planes.delivery.variants;
  delete files['delivery/variants.yaml'];
  files['narrative.yaml'].schemaVersion = NARRATIVE_BUNDLED_CURRENT_SUITE_RELEASE;
  const claim = files['knowledge/claims.yaml'].claims[0];
  claim.theme_refs = ['THM001'];
  claim.evidence_refs = ['E002', 'E004'];
  return { files, scenes, sceneDoc, world, graph, transitions, relation, events, facts, pair, theme, claim };
}

export function withAuthoredRoutes(f) {
  f.graph.paths = [
    { id: 'PTH001', name: 'Detour', transitions: firstRoute },
    { id: 'PTH002', name: 'Direct', transitions: siblingRoute },
  ];
  f.graph.main_path = 'PTH001';
  f.files['narrative.yaml'].planes.delivery.variants = 'delivery/variants.yaml';
  f.files['delivery/variants.yaml'] = {
    version: '1.0.0',
    variants: f.graph.paths.map(({ id, name }, index) => ({
      id: `DLV00${index + 1}`, name, path_ref: id, language: 'en-US', confidentiality: 'public',
      scene_selection: { scene_ids: ['SC001', 'SC002', 'SC003', 'SC004'] },
    })),
  };
  return f;
}

export function removeTheme(f) {
  delete f.world.thematic_throughlines;
  delete f.scenes[0].theme_refs;
  delete f.claim.theme_refs;
  delete f.sceneDoc.plot_threads[0].theme_refs;
}

export function removeAttributions(f) {
  removeTheme(f);
  for (const edge of f.transitions) delete edge.consequence_event_refs;
}

export function removeWave4(f) {
  delete f.relation.on_transitions;
  delete f.events[1].causal_expectation;
  removeAttributions(f);
}

const error = (code, file, path) => [code, 'error', file, path];
const warning = (code, file, path) => [code, 'warning', file, path];
const shape = (file, path) => error('schema_violation', file, path);
const shift = 'character_relations[0].on_transitions';
const prerequisite = 'story_events[1].requires_events';
const outcome = 'graph.transitions[0].consequence_event_refs';
const evidence = 'thematic_throughlines[0].realizations[0]';
const storyError = (code, path) => error(code, storyFile, path);
const sceneError = (code, path) => error(code, sceneFile, path);
const unprovenOutcome = warning('choice_consequence_reachability_unproven', sceneFile, `${outcome}[0]`);
const arc = (mode) => mode === 'strict'
  ? shape(sceneFile, '/narrative_arc')
  : warning('compat_schema_warning', sceneFile, '/narrative_arc');

export function removeFacts(f) {
  delete f.world.story_facts;
  delete f.events[1].reveals_facts;
  delete f.events[2].requires_known_facts;
}
const danglingRevelation = (f) => {
  f.events[1].reveals_facts = [{ ...reveal, fact_ref: 'FCT999' }];
};
const siblingOnly = (f) => {
  f.transitions[0].consequence_event_refs.push('EVT005');
};
function withScreenplay(fixture, scenes) {
  fixture.files['narrative.yaml'].planes.orchestration.screenplay = screenplayFile;
  fixture.files[screenplayFile] = { version: '1.0.0', scenes };
}
const disclosureControls = [
  ['no story facts', removeFacts, []],
  ['dangling revelation', danglingRevelation, [storyError('missing_reference', 'story_events[1].reveals_facts[0].fact_ref')]],
  ['sibling-only outcome', siblingOnly, [sceneError('choice_consequence_unreachable', `${outcome}[2]`)]],
];

export const wave4Cases = {
  U05: [
    ['scoped shift', () => {}, []],
    ['omitted selector', (f) => { delete f.relation.on_transitions; }, []],
    ['missing anchor', (f) => { delete f.relation.shifts_in_scene_ref; }, [storyError('relation_shift_requires_scene', shift)]],
    ['non-incident selector', (f) => { f.relation.on_transitions = ['TR005']; }, [storyError('relation_shift_transition_not_incident', `${shift}[0]`)]],
    ['unresolved selector', (f) => { f.relation.on_transitions = ['TR999']; }, [storyError('relation_shift_transition_unresolved', `${shift}[0]`)]],
    ['empty selector', (f) => { f.relation.on_transitions = []; }, [shape(storyFile, '/character_relations/0/on_transitions')]],
    ['repeated selector', (f) => { f.relation.on_transitions = ['TR001', 'TR001']; },
      [shape(storyFile, '/character_relations/0/on_transitions')]],
    ['graphless selector', (f) => {
      const relation = f.relation;
      removeWave4(f);
      f.relation.on_transitions = ['TR001'];
      f.files[sceneFile] = buildModel()[sceneFile];
      f.files[storyFile].story_events = [];
      f.files[storyFile].character_relations = [relation];
    }, [storyError('relation_shift_requires_graph', shift)]],
  ],
  U09: [
    ['named prerequisite and unmarked initiating event', () => {}, []],
    ['omitted prerequisite', (f) => { delete f.events[1].requires_events; }, [storyError('event_prerequisite_expected', prerequisite)]],
    ['empty prerequisite list', (f) => { f.events[1].requires_events = []; }, [storyError('event_prerequisite_expected', prerequisite)]],
    ['unresolved prerequisite', (f) => { f.events[1].requires_events = ['EVT999']; }, [storyError('missing_reference', `${prerequisite}[0]`)]],
    ...[null, ''].map((value) => [`malformed prerequisite ${JSON.stringify(value)}`,
      (f) => { f.events[1].requires_events = [value]; }, [shape(storyFile, '/story_events/1/requires_events/0')]]),
    ['unmarked empty list', (f) => {
      delete f.events[1].causal_expectation;
      f.events[1].requires_events = [];
    }, []],
    ['unmarked malformed item', (f) => {
      delete f.events[1].causal_expectation;
      f.events[1].requires_events = [null];
    }, (mode) => [mode === 'strict' ? shape(storyFile, '/story_events/1/requires_events/0')
      : warning('compat_schema_warning', storyFile, '/story_events/1/requires_events/0')]],
  ],
  U10: [
    ['two attributed branches', () => {}, []],
    ['omitted attribution', removeAttributions, []],
    ...disclosureControls,
    ['unresolved consequence', (f) => { f.transitions[0].consequence_event_refs.push('EVT999'); },
      [sceneError('choice_consequence_event_unresolved', `${outcome}[2]`)]],
    ['backstory consequence', (f) => {
      f.events.push({ id: 'EVT006', title: 'An earlier trip', untold: 'backstory' });
      f.transitions[0].consequence_event_refs.push('EVT006');
    }, [sceneError('choice_consequence_backstory', `${outcome}[2]`)]],
    ['guard-blocked consequence', (f) => {
      f.events[3].on_transitions = ['TR006'];
    }, [sceneError('choice_consequence_unreachable', `${outcome}[1]`)]],
    ['earlier telling of the consequence', (f) => {
      f.events[1].occurs_in = 'SC001';
      delete f.events[1].on_transitions;
    }, []],
    ['unplaced off-screen consequence', (f) => { delete f.events[3].on_transitions; },
      [warning('choice_consequence_reachability_unproven', sceneFile, `${outcome}[1]`)], 'unplaced_off_screen'],
    ['unsupported endpoint', (f) => { f.transitions[0].to = 'SC999'; }, [
      sceneError('graph_missing_scene_ref', 'graph.transitions[0].to'),
      warning('choice_consequence_reachability_unproven', sceneFile, `${outcome}[0]`),
    ], 'unsupported_delivery_context'],
    ['unknown transition segment', (f) => { f.transitions[0].to_segment = 'SEG999'; }, [
      sceneError('graph_segment_not_in_scene', 'graph.transitions[0].to_segment'),
      warning('choice_consequence_reachability_unproven', sceneFile, `${outcome}[0]`),
    ], 'unsupported_delivery_context'],
    ['unknown transition segment without attributions', (f) => {
      removeAttributions(f);
      f.transitions[0].to_segment = 'SEG999';
    }, [sceneError('graph_segment_not_in_scene', 'graph.transitions[0].to_segment')]],
    ['duplicate screenplay segment ID without segment anchors', (f) => {
      withScreenplay(f, ['SC001', 'SC002'].map((scene_ref, index) => ({
        scene_ref,
        segments: [{ id: 'SEG001', blocks: [{ id: `SB00${index + 1}`, kind: 'action' }] }],
      })));
    }, [
      error('screenplay_duplicate_segment_id', screenplayFile, 'scenes[1].segments[0].id'),
      unprovenOutcome,
    ], 'unsupported_delivery_context'],
    ['repeated screenplay scene entry without segment anchors', (f) => {
      withScreenplay(f, [
        { scene_ref: 'SC001', blocks: [{ id: 'SB001', kind: 'action' }] },
        { scene_ref: 'SC001', blocks: [{ id: 'SB002', kind: 'action' }] },
      ]);
    }, [
      error('screenplay_duplicate_scene_entry', screenplayFile, 'scenes[1].scene_ref'),
      unprovenOutcome,
    ], 'unsupported_delivery_context'],
    ['unrelated scene schema error', (f) => {
      siblingOnly(f);
      f.sceneDoc.narrative_arc = 'unknown_arc';
    }, (mode) => [arc(mode), ...disclosureControls[2][2]]],
    ['default transition attribution', (f) => { f.transitions[3].consequence_event_refs = ['EVT004']; },
      [shape(sceneFile, '/graph/transitions/3/consequence_event_refs')]],
    ['wrong-kind consequence', (f) => { f.transitions[0].consequence_event_refs.push('FCT001'); },
      [shape(sceneFile, '/graph/transitions/0/consequence_event_refs/2')]],
  ],
  U12: [
    ['exact theme pair', () => {}, []],
    ['omitted theme', removeTheme, []],
    ...disclosureControls,
    ['mismatched pair', (f) => { f.pair.choice_transition_ref = 'TR002'; },
      [storyError('theme_realization_not_attributed', `${evidence}.consequence_event_ref`)]],
    ['unresolved choice', (f) => { f.pair.choice_transition_ref = 'TR999'; },
      [storyError('theme_realization_choice_unresolved', `${evidence}.choice_transition_ref`)]],
    ['unresolved outcome', (f) => { f.pair.consequence_event_ref = 'EVT999'; },
      [storyError('theme_realization_event_unresolved', `${evidence}.consequence_event_ref`)]],
    ['default choice', (f) => { f.pair.choice_transition_ref = 'TR006'; },
      [storyError('theme_realization_requires_choice', `${evidence}.choice_transition_ref`)]],
    ['unresolved theme citation', (f) => { f.claim.theme_refs = ['THM999']; },
      [error('theme_ref_unresolved', 'knowledge/claims.yaml', 'claims[0].theme_refs[0]')]],
    ['wrong-kind realization', (f) => { f.pair.consequence_event_ref = 'FCT001'; },
      [shape(storyFile, '/thematic_throughlines/0/realizations/0/consequence_event_ref')]],
    ['duplicate realization', (f) => { f.theme.realizations.push({ ...f.pair }); },
      [shape(storyFile, '/thematic_throughlines/0/realizations')]],
    ['graphless theme', (f) => {
      const theme = f.theme;
      removeWave4(f);
      f.files[sceneFile] = buildModel()[sceneFile];
      f.files[storyFile].story_events = [];
      f.files[storyFile].thematic_throughlines = [theme];
    }, [storyError('theme_realization_requires_graph', 'thematic_throughlines')]],
    ['duplicate theme identity', (f) => {
      f.world.thematic_throughlines.push({ ...f.theme, statement: 'A different statement.' });
    }, [storyError('theme_duplicate_id', 'thematic_throughlines[1].id')]],
  ],
};

export function diagnosticKeys(report) {
  return report.findings.map(({ code, severity, file, path }) => [code, severity, file, path]);
}
