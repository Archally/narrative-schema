// @ts-check
// Shared workspace-independent fixtures for Narrative 1.8.6/1.8.7 script-overlay localization.
// Generates the 35 x 5 = 175 named fitness cases directly from OVERLAY_FIELDS, plus shared
// cross-field edge cases for both the portable validator and Narrative Core parity tests.
// Zero node:* or workspace imports so Node, Core, and browser runtimes reuse one corpus.

import {
  OVERLAY_FIELDS,
  getOverlayFieldSpec,
  readOverlayFieldValue,
  recordOverlayKind,
} from './core/record-titles.mjs';
import {
  resolveLocalizedNestedNote,
  resolveLocalizedRecordField,
  resolveLocalizedRecordList,
} from './core/wave1-checks.mjs';
import { NARRATIVE_CURRENT_SUITE_RELEASE } from './core/suite-releases.mjs';

/**
 * @typedef {Record<string, unknown>} Doc
 * @typedef {Record<string, Doc>} ModelFiles
 */

/** Minimal valid 1x1 PNG so picture checks stay clean in synthetic models. */
export const ONE_PIXEL_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

/**
 * Deep clone plain JSON/YAML data without external imports.
 *
 * @template T
 * @param {T} value
 * @returns {T}
 */
export function cloneData(value) {
  return structuredClone(value);
}

/**
 * Build a clean, valid branching model authoring all overlayable entity kinds and
 * branching endings so every approved prose field has an authored English value.
 * Keeps `scenic_elements` opt-in via `includeScenicElement` so 1.8.6-only fixtures stay valid on 1.8.6,
 * and `includeTransitionFeedback` opt-in so pre-1.8.12 fixtures stay valid on their pins.
 *
 * @param {{
 *   plOverlays?: Doc[],
 *   plEndingLabels?: Doc[],
 *   enOverlays?: Doc[],
 *   includeScenicElement?: boolean,
 *   includeTransitionFeedback?: boolean,
 *   includeEventBasis?: boolean,
 * }} [options]
 * @returns {ModelFiles}
 */
export function buildOverlayBaseModel(options = {}) {
  /** @type {Doc} */
  const plScriptBody = {
    scenes: [
      { scene_id: 'SC001', spoken_text: 'Otwieramy port przed burzą.' },
    ],
    ...(options.plOverlays && options.plOverlays.length > 0
      ? { record_overlays: cloneData(options.plOverlays) }
      : {}),
    ...(options.plEndingLabels && options.plEndingLabels.length > 0
      ? { ending_labels: cloneData(options.plEndingLabels) }
      : {}),
  };

  /** @type {Doc} */
  const enScriptBody = {
    scenes: [
      { scene_id: 'SC001', spoken_text: 'We open the harbour before the storm.' },
    ],
    ...(options.enOverlays && options.enOverlays.length > 0
      ? { record_overlays: cloneData(options.enOverlays) }
      : {}),
  };

  return {
    'narrative.yaml': {
      version: '1.0.0',
      ...(options.includeTransitionFeedback || options.includeEventBasis
        ? { schemaVersion: NARRATIVE_CURRENT_SUITE_RELEASE }
        : {}),
      id: 'N860',
      name: 'Harbour Beacon Overlay Fitness',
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
        orchestration: { folder: 'orchestration', scenes: 'orchestration/scenes.yaml' },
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
    'intent/intent.yaml': {
      version: '1.0.0',
      topic_statement: 'Keep the harbour lamp lit across every route.',
      audience: { level: 'mixed', roles: ['viewer'] },
      goals: [{ id: 'G001', statement: 'Understand every localized prose path.', priority: 'must' }],
      constraints: { duration_minutes: 6, language: 'en-US', format: 'lecture' },
      north_star: { statement: 'Every reader sees coherent localized prose and honest fallback.' },
    },
    'knowledge/concepts.yaml': {
      version: '1.0.0',
      concepts: [
        {
          id: 'C001',
          term: 'Rejoin',
          definition: 'Authored concept definition.',
          summary: 'Authored concept summary.',
          misconceptions: ['Authored misconception one.', 'Authored misconception two.'],
        },
      ],
    },
    'knowledge/claims.yaml': {
      version: '1.0.0',
      claims: [
        {
          id: 'CLM001',
          title: 'The spare lens relights the harbour',
          strength: 'strong',
          summary: 'Authored claim summary.',
          counterpoints: ['Authored counterpoint one.', 'Authored counterpoint two.'],
          scope_conditions: ['Authored scope condition one.'],
          supports_goals: ['G001'],
          key_terms: ['C001'],
          evidence_refs: ['E001'],
          scene_refs: ['SC001'],
        },
      ],
    },
    'knowledge/evidence.yaml': {
      version: '1.0.0',
      evidence: [
        {
          id: 'E001',
          title: 'Harbour keeper log',
          kind: 'internal',
          citation: 'Harbour log entry 12.',
          backs_claims: ['CLM001'],
          used_in_scenes: ['SC001'],
        },
      ],
    },
    'knowledge/assets.yaml': {
      version: '1.0.0',
      assets: [
        {
          id: 'A001',
          title: 'Harbour schematic',
          kind: 'example',
          summary: 'Authored asset summary.',
          content: 'Authored asset content.',
          interaction: {
            type: 'poll',
            prompt: 'Authored interaction prompt.',
          },
          media: {
            source: { file: 'media/harbour.png' },
            alt: 'Authored media alt.',
          },
          deck_picture: {
            uri: 'media/harbour.png',
            alt: 'Authored deck picture alt.',
            caption: 'Authored deck picture caption.',
          },
          illustrates: { concepts: ['C001'], claims: ['CLM001'] },
          used_in_scenes: ['SC001'],
        },
      ],
    },
    'knowledge/storyworld.yaml': {
      version: '1.0.0',
      locations: [
        {
          id: 'LOC001',
          name: 'Harbour pier',
          summary: 'Authored location summary.',
          ...(options.includeScenicElement
            ? {
              scenic_elements: [
                {
                  id: 'SCE001',
                  name: 'Harbour bell',
                  summary: 'Authored scenic element summary.',
                },
              ],
            }
            : {}),
        },
      ],
      story_objects: [
        {
          id: 'OBJ001',
          name: 'Spare lens',
          summary: 'Authored object summary.',
          initial_holder: 'CHR001',
        },
      ],
      characters: [
        {
          id: 'CHR001',
          name: 'Mara',
          summary: 'Authored character summary.',
          story_role: 'protagonist',
          character_archetype: 'Authored character archetype',
          traits: ['curious', 'impulsive', 'kind'],
          stated_goals: ['Authored stated goal one.'],
          hidden_goals: ['Authored hidden goal one.', 'Authored hidden goal two.'],
          stakes: 'Authored character stakes.',
          flaw: 'Authored character flaw.',
          vulnerability: 'Authored character vulnerability.',
          arc: {
            start_state: 'Authored arc start state.',
            end_state: 'Authored arc end state.',
            buildup_event_refs: ['EVT001'],
            turn_event_ref: 'EVT002',
          },
          appearances: [
            { scene: 'SC001', presence: 'on_screen', note: 'Authored opening appearance note.' },
            {
              scene: 'SC002',
              presence: 'on_screen',
              on_transitions: ['TR001', 'TR002'],
              note: 'Authored branch appearance note.',
            },
            { scene: 'SC003', presence: 'on_screen', note: 'Authored sibling appearance note.' },
          ],
        },
        {
          id: 'CHR002',
          name: 'Tomasz',
          summary: 'Authored keeper summary.',
          story_role: 'mentor',
          steadfast: {
            state: 'Authored steadfast state.',
          },
          appearances: [
            { scene: 'SC001', presence: 'on_screen', note: 'Authored keeper appearance note.' },
            { scene: 'SC002', presence: 'on_screen' },
          ],
        },
        {
          id: 'CHR003',
          name: 'Warden',
          summary: 'Authored warden summary.',
          story_role: 'supporting',
          appearances: [
            { scene: 'SC001', presence: 'on_screen' },
            { scene: 'SC002', presence: 'on_screen' },
          ],
        },
      ],
      character_relations: [
        {
          id: 'CRL001',
          from_character_ref: 'CHR001',
          to_character_ref: 'CHR002',
          kind: 'trusts',
          tension: 'Authored relation tension.',
          basis: 'Authored relation basis.',
        },
      ],
      story_events: [
        {
          id: 'EVT001',
          title: 'Lens handoff',
          summary: 'Authored event summary.',
          ...(options.includeEventBasis ? { basis: 'Authored event basis.' } : {}),
          occurs_in: 'SC001',
          required_characters: ['CHR001', 'CHR002', 'CHR003'],
          object_effects: [
            {
              object: 'OBJ001',
              action: 'transfer',
              from: 'CHR001',
              to: 'CHR002',
              note: 'Authored first transfer note.',
            },
            {
              object: 'OBJ001',
              action: 'transfer',
              from: 'CHR002',
              to: 'CHR003',
              note: 'Authored second transfer note.',
            },
          ],
        },
        {
          id: 'EVT002',
          title: 'Lamp test',
          summary: 'Authored second event summary.',
          occurs_in: 'SC002',
          required_characters: ['CHR001'],
          object_effects: [
            {
              object: 'OBJ001',
              action: 'use',
              by: 'CHR001',
              note: 'Authored use effect note.',
            },
          ],
        },
      ],
    },
    'orchestration/scenes.yaml': {
      version: '1.1.0',
      narrative_arc: 'journey',
      dramatic_promises: [
        {
          id: 'PRM001',
          prompt: 'Will the harbour lamp relight before dusk?',
          opened_in_scene_ref: 'SC001',
          expectation: 'answer',
          closed_in_scene_refs: ['SC003', 'SC004'],
          basis: 'Authored promise basis.',
        },
      ],
      scenes: [
        {
          id: 'SC001',
          title: 'Storm gathers',
          idea: 'Authored scene idea.',
          role: 'hook',
          tension_level: 3,
          tension_basis: 'Authored tension basis.',
          supports_goals: ['G001'],
          covers: { concepts: ['C001'], claims: ['CLM001'], evidence: ['E001'] },
          timebox: { target: 2 },
        },
        {
          id: 'SC002',
          title: 'Cliff crossing',
          idea: 'Authored crossing idea.',
          role: 'turn',
          tension_level: 4,
          supports_goals: ['G001'],
          covers: { claims: ['CLM001'] },
          timebox: { target: 2 },
        },
        {
          id: 'SC003',
          title: 'Beacon relit',
          idea: 'Authored relit idea.',
          role: 'payoff',
          tension_level: 2,
          supports_goals: ['G001'],
          covers: { claims: ['CLM001'] },
          timebox: { target: 1 },
        },
        {
          id: 'SC004',
          title: 'Harbour dark',
          idea: 'Authored dark idea.',
          role: 'close',
          tension_level: 5,
          supports_goals: ['G001'],
          covers: { claims: ['CLM001'] },
          timebox: { target: 1 },
        },
      ],
      graph: {
        entry: 'SC001',
        endings: [
          {
            scene_id: 'SC003',
            code: 'relit',
            label: 'Harbour relit',
            outcome_summary: 'Authored relit outcome summary.',
          },
          {
            scene_id: 'SC004',
            code: 'dark',
            label: 'Harbour dark',
            outcome_summary: 'Authored dark outcome summary.',
          },
        ],
        transitions: [
          {
            id: 'TR001',
            from: 'SC001',
            to: 'SC002',
            kind: 'choice',
            label: 'Take cliff road',
            ...(options.includeTransitionFeedback
              ? { assessment: 'expected', feedback: 'Authored choice feedback.' }
              : {}),
          },
          {
            id: 'TR002',
            from: 'SC001',
            to: 'SC002',
            kind: 'choice',
            label: 'Take pier road',
            ...(options.includeTransitionFeedback ? { assessment: 'wrong' } : {}),
          },
          { id: 'TR003', from: 'SC002', to: 'SC003', kind: 'choice', label: 'Fit spare lens' },
          { id: 'TR004', from: 'SC002', to: 'SC004', kind: 'choice', label: 'Wait out storm' },
        ],
        paths: [
          { id: 'PTH001', name: 'Relit path', transitions: ['TR001', 'TR003'] },
          { id: 'PTH002', name: 'Dark path', transitions: ['TR002', 'TR004'] },
        ],
        main_path: 'PTH001',
      },
    },
    'assurance/qa.yaml': {
      version: '1.0.0',
      qa: [
        {
          id: 'AQ001',
          question: 'Authored audience question?',
          short_answer: 'Authored short answer.',
          long_answer: 'Authored long answer.',
          category: 'clarification',
          risk: 'low',
          relevant_scenes: ['SC001'],
          supports_goals: ['G001'],
        },
      ],
    },
    'delivery/variants.yaml': {
      version: '1.0.0',
      variants: [
        {
          id: 'DLV001',
          name: 'English Relit',
          language: 'en-US',
          confidentiality: 'public',
          duration_minutes: 5,
          path_ref: 'PTH001',
          scene_selection: { scene_ids: ['SC001', 'SC002', 'SC003'] },
        },
        {
          id: 'DLV002',
          name: 'Polish Relit',
          language: 'pl-PL',
          confidentiality: 'public',
          duration_minutes: 5,
          path_ref: 'PTH001',
          scene_selection: { scene_ids: ['SC001', 'SC002', 'SC003'] },
        },
      ],
    },
    'delivery/script.en-US.yaml': {
      version: '1.0.0',
      generation: { status: 'approved' },
      voice: { language: 'en-US' },
      script: enScriptBody,
    },
    'delivery/script.pl-PL.yaml': {
      version: '1.0.0',
      generation: { status: 'approved' },
      voice: { language: 'pl-PL' },
      script: plScriptBody,
    },
  };
}

/**
 * Set a nested 1- or 2-segment dot path on an object.
 *
 * @param {Doc} target
 * @param {string} dotPath
 * @param {unknown} value
 */
function setDotPath(target, dotPath, value) {
  const segments = dotPath.split('.');
  if (segments.length === 1) {
    target[segments[0]] = value;
    return;
  }
  const [parent, leaf] = segments;
  if (!target[parent] || typeof target[parent] !== 'object') {
    target[parent] = {};
  }
  /** @type {Doc} */ (target[parent])[leaf] = value;
}

/**
 * Delete a 1- or 2-segment dot path from an object.
 *
 * @param {Doc} target
 * @param {string} dotPath
 */
function deleteDotPath(target, dotPath) {
  const segments = dotPath.split('.');
  if (segments.length === 1) {
    delete target[segments[0]];
    return;
  }
  const [parent, leaf] = segments;
  const child = target[parent];
  if (child && typeof child === 'object' && !Array.isArray(child)) {
    delete /** @type {Doc} */ (child)[leaf];
  }
}

/**
 * @typedef {{
 *   readonly key: string,
 *   readonly targetId: string,
 *   readonly wrongKindTargetId: string,
 *   readonly canonicalFile: string,
 *   readonly canonicalCollection: string,
 *   readonly canonicalIndex: number,
 *   readonly nestedCollection?: string,
 *   readonly nestedIndex?: number,
 *   readonly includeScenicElement?: boolean,
 *   readonly includeTransitionFeedback?: boolean,
 *   readonly includeEventBasis?: boolean,
 *   readonly canonicalPath: string,
 *   readonly authoredValue: string | readonly string[],
 *   readonly polishValue: string | readonly string[],
 *   readonly expectedScriptPath: string,
 *   readonly requiredCanonicalLeaf?: boolean,
 *   readonly itemIndex?: number,
 *   readonly buildValidEntry: () => Doc,
 *   readonly buildWrongKindEntry: () => Doc,
 *   readonly removeAuthoredField: (files: ModelFiles) => void,
 * }} OverlayFieldFixture
 */

/**
 * Build deterministic per-field fixture metadata for every one of the 34 approved fields in OVERLAY_FIELDS.
 *
 * @returns {Record<string, OverlayFieldFixture>}
 */
function createFieldFixtures() {
  /**
   * @param {string} key
   * @param {Omit<OverlayFieldFixture, 'key' | 'buildValidEntry' | 'buildWrongKindEntry' | 'removeAuthoredField'> & {
   *   buildValidEntry?: () => Doc,
   *   buildWrongKindEntry?: () => Doc,
   *   removeAuthoredField?: (files: ModelFiles) => void,
   * }} config
   * @returns {[string, OverlayFieldFixture]}
   */
  const entry = (key, config) => {
    const [, fieldPath] = key.split(':');
    const isEnding = key.startsWith('ending:');
    return [key, {
      key,
      ...config,
      buildValidEntry: config.buildValidEntry ?? (() => {
        if (isEnding) {
          return {
            ending_code: config.targetId,
            text: 'Latarnia znów świeci',
            outcome_summary: config.polishValue,
          };
        }
        /** @type {Doc} */
        const row = { target_ref: config.targetId };
        setDotPath(row, fieldPath, cloneData(config.polishValue));
        return row;
      }),
      buildWrongKindEntry: config.buildWrongKindEntry ?? (() => {
        if (isEnding) {
          // Placing ending outcome_summary on a record overlay target must be rejected.
          return { target_ref: 'SC001', outcome_summary: config.polishValue };
        }
        /** @type {Doc} */
        const row = { target_ref: config.wrongKindTargetId };
        setDotPath(row, fieldPath, cloneData(config.polishValue));
        return row;
      }),
      removeAuthoredField: config.removeAuthoredField ?? ((files) => {
        const doc = files[config.canonicalFile];
        if (isEnding) {
          const graph = /** @type {Doc} */ (doc.graph);
          const endings = /** @type {Doc[]} */ (graph.endings);
          delete endings[config.canonicalIndex].outcome_summary;
          return;
        }
        const collection = /** @type {Doc[]} */ (doc[config.canonicalCollection]);
        deleteDotPath(collection[config.canonicalIndex], fieldPath);
      }),
    }];
  };

  return Object.fromEntries([
    entry('SC:tension_basis', {
      targetId: 'SC001',
      wrongKindTargetId: 'CHR001',
      canonicalFile: 'orchestration/scenes.yaml',
      canonicalCollection: 'scenes',
      canonicalIndex: 0,
      canonicalPath: 'scenes[0].tension_basis',
      authoredValue: 'Authored tension basis.',
      polishValue: 'Polskie uzasadnienie napięcia.',
      expectedScriptPath: 'script.record_overlays[0].tension_basis',
    }),
    entry('CHR:character_archetype', {
      targetId: 'CHR001',
      wrongKindTargetId: 'EVT001',
      canonicalFile: 'knowledge/storyworld.yaml',
      canonicalCollection: 'characters',
      canonicalIndex: 0,
      canonicalPath: 'characters[0].character_archetype',
      authoredValue: 'Authored character archetype',
      polishValue: 'Polski archetyp bohaterki',
      expectedScriptPath: 'script.record_overlays[0].character_archetype',
    }),
    entry('CHR:traits', {
      targetId: 'CHR001',
      wrongKindTargetId: 'EVT001',
      canonicalFile: 'knowledge/storyworld.yaml',
      canonicalCollection: 'characters',
      canonicalIndex: 0,
      canonicalPath: 'characters[0].traits',
      authoredValue: ['curious', 'impulsive', 'kind'],
      polishValue: ['ciekawa', 'odważna'],
      expectedScriptPath: 'script.record_overlays[0].traits',
    }),
    entry('CHR:stated_goals', {
      targetId: 'CHR001',
      wrongKindTargetId: 'SC001',
      canonicalFile: 'knowledge/storyworld.yaml',
      canonicalCollection: 'characters',
      canonicalIndex: 0,
      canonicalPath: 'characters[0].stated_goals',
      authoredValue: ['Authored stated goal one.'],
      polishValue: ['Polski cel jawny jeden.', 'Polski cel jawny dwa.'],
      expectedScriptPath: 'script.record_overlays[0].stated_goals',
    }),
    entry('CHR:hidden_goals', {
      targetId: 'CHR001',
      wrongKindTargetId: 'SC001',
      canonicalFile: 'knowledge/storyworld.yaml',
      canonicalCollection: 'characters',
      canonicalIndex: 0,
      canonicalPath: 'characters[0].hidden_goals',
      authoredValue: ['Authored hidden goal one.', 'Authored hidden goal two.'],
      polishValue: ['Polski cel ukryty jeden.'],
      expectedScriptPath: 'script.record_overlays[0].hidden_goals',
    }),
    entry('CHR:stakes', {
      targetId: 'CHR001',
      wrongKindTargetId: 'EVT001',
      canonicalFile: 'knowledge/storyworld.yaml',
      canonicalCollection: 'characters',
      canonicalIndex: 0,
      canonicalPath: 'characters[0].stakes',
      authoredValue: 'Authored character stakes.',
      polishValue: 'Polska stawka bohaterki.',
      expectedScriptPath: 'script.record_overlays[0].stakes',
    }),
    entry('CHR:flaw', {
      targetId: 'CHR001',
      wrongKindTargetId: 'EVT001',
      canonicalFile: 'knowledge/storyworld.yaml',
      canonicalCollection: 'characters',
      canonicalIndex: 0,
      canonicalPath: 'characters[0].flaw',
      authoredValue: 'Authored character flaw.',
      polishValue: 'Polska słabość bohaterki.',
      expectedScriptPath: 'script.record_overlays[0].flaw',
    }),
    entry('CHR:vulnerability', {
      targetId: 'CHR001',
      wrongKindTargetId: 'EVT001',
      canonicalFile: 'knowledge/storyworld.yaml',
      canonicalCollection: 'characters',
      canonicalIndex: 0,
      canonicalPath: 'characters[0].vulnerability',
      authoredValue: 'Authored character vulnerability.',
      polishValue: 'Polska wrażliwość bohaterki.',
      expectedScriptPath: 'script.record_overlays[0].vulnerability',
    }),
    entry('CHR:arc.start_state', {
      targetId: 'CHR001',
      wrongKindTargetId: 'SC001',
      canonicalFile: 'knowledge/storyworld.yaml',
      canonicalCollection: 'characters',
      canonicalIndex: 0,
      canonicalPath: 'characters[0].arc.start_state',
      authoredValue: 'Authored arc start state.',
      polishValue: 'Polski stan początkowy łuku.',
      expectedScriptPath: 'script.record_overlays[0].arc.start_state',
      removeAuthoredField: (files) => {
        const characters = /** @type {Doc[]} */ (files['knowledge/storyworld.yaml'].characters);
        delete characters[0].arc;
      },
    }),
    entry('CHR:arc.end_state', {
      targetId: 'CHR001',
      wrongKindTargetId: 'SC001',
      canonicalFile: 'knowledge/storyworld.yaml',
      canonicalCollection: 'characters',
      canonicalIndex: 0,
      canonicalPath: 'characters[0].arc.end_state',
      authoredValue: 'Authored arc end state.',
      polishValue: 'Polski stan końcowy łuku.',
      expectedScriptPath: 'script.record_overlays[0].arc.end_state',
      removeAuthoredField: (files) => {
        const characters = /** @type {Doc[]} */ (files['knowledge/storyworld.yaml'].characters);
        delete characters[0].arc;
      },
    }),
    entry('CHR:steadfast.state', {
      targetId: 'CHR002',
      wrongKindTargetId: 'SC001',
      canonicalFile: 'knowledge/storyworld.yaml',
      canonicalCollection: 'characters',
      canonicalIndex: 1,
      canonicalPath: 'characters[1].steadfast.state',
      authoredValue: 'Authored steadfast state.',
      polishValue: 'Polskie przekonanie niezłomnego bohatera.',
      expectedScriptPath: 'script.record_overlays[0].steadfast.state',
      removeAuthoredField: (files) => {
        const characters = /** @type {Doc[]} */ (files['knowledge/storyworld.yaml'].characters);
        delete characters[1].steadfast;
      },
    }),
    entry('CHR:appearances[].note', {
      targetId: 'CHR001',
      wrongKindTargetId: 'EVT001',
      canonicalFile: 'knowledge/storyworld.yaml',
      canonicalCollection: 'characters',
      canonicalIndex: 0,
      canonicalPath: 'characters[0].appearances[0].note',
      authoredValue: 'Authored opening appearance note.',
      polishValue: 'Polska notatka otwierającego pojawienia.',
      expectedScriptPath: 'script.record_overlays[0].appearances[0].note',
      itemIndex: 0,
      buildValidEntry: () => ({
        target_ref: 'CHR001',
        appearances: [{ scene: 'SC001', note: 'Polska notatka otwierającego pojawienia.' }],
      }),
      buildWrongKindEntry: () => ({
        target_ref: 'EVT001',
        appearances: [{ scene: 'SC001', note: 'Niedozwolone pojawienie na zdarzeniu.' }],
      }),
      removeAuthoredField: (files) => {
        const characters = /** @type {Doc[]} */ (files['knowledge/storyworld.yaml'].characters);
        const appearances = /** @type {Doc[]} */ (characters[0].appearances);
        delete appearances[0].note;
      },
    }),
    entry('EVT:basis', {
      targetId: 'EVT001',
      wrongKindTargetId: 'SC001',
      canonicalFile: 'knowledge/storyworld.yaml',
      canonicalCollection: 'story_events',
      canonicalIndex: 0,
      includeEventBasis: true,
      canonicalPath: 'story_events[0].basis',
      authoredValue: 'Authored event basis.',
      polishValue: 'Polska podstawa zdarzenia.',
      expectedScriptPath: 'script.record_overlays[0].basis',
    }),
    entry('EVT:object_effects[].note', {
      targetId: 'EVT001',
      wrongKindTargetId: 'CHR001',
      canonicalFile: 'knowledge/storyworld.yaml',
      canonicalCollection: 'story_events',
      canonicalIndex: 0,
      canonicalPath: 'story_events[0].object_effects[0].note',
      authoredValue: 'Authored first transfer note.',
      polishValue: 'Polska notatka pierwszego przekazania.',
      expectedScriptPath: 'script.record_overlays[0].object_effects[0].note',
      itemIndex: 0,
      buildValidEntry: () => ({
        target_ref: 'EVT001',
        object_effects: [
          {
            object: 'OBJ001',
            action: 'transfer',
            from: 'CHR001',
            note: 'Polska notatka pierwszego przekazania.',
          },
        ],
      }),
      buildWrongKindEntry: () => ({
        target_ref: 'CHR001',
        object_effects: [
          {
            object: 'OBJ001',
            action: 'transfer',
            from: 'CHR001',
            note: 'Niedozwolony efekt na postaci.',
          },
        ],
      }),
      removeAuthoredField: (files) => {
        const events = /** @type {Doc[]} */ (files['knowledge/storyworld.yaml'].story_events);
        const effects = /** @type {Doc[]} */ (events[0].object_effects);
        delete effects[0].note;
      },
    }),
    entry('CRL:tension', {
      targetId: 'CRL001',
      wrongKindTargetId: 'SC001',
      canonicalFile: 'knowledge/storyworld.yaml',
      canonicalCollection: 'character_relations',
      canonicalIndex: 0,
      canonicalPath: 'character_relations[0].tension',
      authoredValue: 'Authored relation tension.',
      polishValue: 'Polskie napięcie w relacji.',
      expectedScriptPath: 'script.record_overlays[0].tension',
    }),
    entry('CRL:basis', {
      targetId: 'CRL001',
      wrongKindTargetId: 'SC001',
      canonicalFile: 'knowledge/storyworld.yaml',
      canonicalCollection: 'character_relations',
      canonicalIndex: 0,
      canonicalPath: 'character_relations[0].basis',
      authoredValue: 'Authored relation basis.',
      polishValue: 'Polska podstawa relacji.',
      expectedScriptPath: 'script.record_overlays[0].basis',
    }),
    entry('PRM:basis', {
      targetId: 'PRM001',
      wrongKindTargetId: 'CHR001',
      canonicalFile: 'orchestration/scenes.yaml',
      canonicalCollection: 'dramatic_promises',
      canonicalIndex: 0,
      canonicalPath: 'dramatic_promises[0].basis',
      authoredValue: 'Authored promise basis.',
      polishValue: 'Polska podstawa obietnicy dramatycznej.',
      expectedScriptPath: 'script.record_overlays[0].basis',
    }),
    entry('LOC:summary', {
      targetId: 'LOC001',
      wrongKindTargetId: 'PRM001',
      canonicalFile: 'knowledge/storyworld.yaml',
      canonicalCollection: 'locations',
      canonicalIndex: 0,
      canonicalPath: 'locations[0].summary',
      authoredValue: 'Authored location summary.',
      polishValue: 'Polski opis miejsca.',
      expectedScriptPath: 'script.record_overlays[0].summary',
    }),
    entry('OBJ:summary', {
      targetId: 'OBJ001',
      wrongKindTargetId: 'PRM001',
      canonicalFile: 'knowledge/storyworld.yaml',
      canonicalCollection: 'story_objects',
      canonicalIndex: 0,
      canonicalPath: 'story_objects[0].summary',
      authoredValue: 'Authored object summary.',
      polishValue: 'Polski opis przedmiotu.',
      expectedScriptPath: 'script.record_overlays[0].summary',
    }),
    entry('CLM:summary', {
      targetId: 'CLM001',
      wrongKindTargetId: 'CRL001',
      canonicalFile: 'knowledge/claims.yaml',
      canonicalCollection: 'claims',
      canonicalIndex: 0,
      canonicalPath: 'claims[0].summary',
      authoredValue: 'Authored claim summary.',
      polishValue: 'Polski opis twierdzenia.',
      expectedScriptPath: 'script.record_overlays[0].summary',
    }),
    entry('CLM:counterpoints', {
      targetId: 'CLM001',
      wrongKindTargetId: 'C001',
      canonicalFile: 'knowledge/claims.yaml',
      canonicalCollection: 'claims',
      canonicalIndex: 0,
      canonicalPath: 'claims[0].counterpoints',
      authoredValue: ['Authored counterpoint one.', 'Authored counterpoint two.'],
      polishValue: ['Polski kontrargument jeden.'],
      expectedScriptPath: 'script.record_overlays[0].counterpoints',
    }),
    entry('CLM:scope_conditions', {
      targetId: 'CLM001',
      wrongKindTargetId: 'C001',
      canonicalFile: 'knowledge/claims.yaml',
      canonicalCollection: 'claims',
      canonicalIndex: 0,
      canonicalPath: 'claims[0].scope_conditions',
      authoredValue: ['Authored scope condition one.'],
      polishValue: ['Polski warunek zakresu jeden.', 'Polski warunek zakresu dwa.'],
      expectedScriptPath: 'script.record_overlays[0].scope_conditions',
    }),
    entry('C:definition', {
      targetId: 'C001',
      wrongKindTargetId: 'CLM001',
      canonicalFile: 'knowledge/concepts.yaml',
      canonicalCollection: 'concepts',
      canonicalIndex: 0,
      canonicalPath: 'concepts[0].definition',
      authoredValue: 'Authored concept definition.',
      polishValue: 'Polska definicja pojęcia.',
      expectedScriptPath: 'script.record_overlays[0].definition',
      requiredCanonicalLeaf: true,
    }),
    entry('C:summary', {
      targetId: 'C001',
      wrongKindTargetId: 'PRM001',
      canonicalFile: 'knowledge/concepts.yaml',
      canonicalCollection: 'concepts',
      canonicalIndex: 0,
      canonicalPath: 'concepts[0].summary',
      authoredValue: 'Authored concept summary.',
      polishValue: 'Polski skrót pojęcia.',
      expectedScriptPath: 'script.record_overlays[0].summary',
    }),
    entry('C:misconceptions', {
      targetId: 'C001',
      wrongKindTargetId: 'CLM001',
      canonicalFile: 'knowledge/concepts.yaml',
      canonicalCollection: 'concepts',
      canonicalIndex: 0,
      canonicalPath: 'concepts[0].misconceptions',
      authoredValue: ['Authored misconception one.', 'Authored misconception two.'],
      polishValue: ['Polskie błędne przekonanie jeden.'],
      expectedScriptPath: 'script.record_overlays[0].misconceptions',
    }),
    entry('A:summary', {
      targetId: 'A001',
      wrongKindTargetId: 'AQ001',
      canonicalFile: 'knowledge/assets.yaml',
      canonicalCollection: 'assets',
      canonicalIndex: 0,
      canonicalPath: 'assets[0].summary',
      authoredValue: 'Authored asset summary.',
      polishValue: 'Polski opis materiału.',
      expectedScriptPath: 'script.record_overlays[0].summary',
    }),
    entry('A:content', {
      targetId: 'A001',
      wrongKindTargetId: 'AQ001',
      canonicalFile: 'knowledge/assets.yaml',
      canonicalCollection: 'assets',
      canonicalIndex: 0,
      canonicalPath: 'assets[0].content',
      authoredValue: 'Authored asset content.',
      polishValue: 'Polska treść materiału.',
      expectedScriptPath: 'script.record_overlays[0].content',
    }),
    entry('A:interaction.prompt', {
      targetId: 'A001',
      wrongKindTargetId: 'SC001',
      canonicalFile: 'knowledge/assets.yaml',
      canonicalCollection: 'assets',
      canonicalIndex: 0,
      canonicalPath: 'assets[0].interaction.prompt',
      authoredValue: 'Authored interaction prompt.',
      polishValue: 'Polskie pytanie interakcji.',
      expectedScriptPath: 'script.record_overlays[0].interaction.prompt',
    }),
    entry('A:media.alt', {
      targetId: 'A001',
      wrongKindTargetId: 'SC001',
      canonicalFile: 'knowledge/assets.yaml',
      canonicalCollection: 'assets',
      canonicalIndex: 0,
      canonicalPath: 'assets[0].media.alt',
      authoredValue: 'Authored media alt.',
      polishValue: 'Polski opis alternatywny obrazu.',
      expectedScriptPath: 'script.record_overlays[0].media.alt',
    }),
    entry('A:deck_picture.alt', {
      targetId: 'A001',
      wrongKindTargetId: 'SC001',
      canonicalFile: 'knowledge/assets.yaml',
      canonicalCollection: 'assets',
      canonicalIndex: 0,
      canonicalPath: 'assets[0].deck_picture.alt',
      authoredValue: 'Authored deck picture alt.',
      polishValue: 'Polski opis alternatywny slajdu.',
      expectedScriptPath: 'script.record_overlays[0].deck_picture.alt',
      removeAuthoredField: (files) => {
        const assets = /** @type {Doc[]} */ (files['knowledge/assets.yaml'].assets);
        delete assets[0].deck_picture;
      },
    }),
    entry('A:deck_picture.caption', {
      targetId: 'A001',
      wrongKindTargetId: 'SC001',
      canonicalFile: 'knowledge/assets.yaml',
      canonicalCollection: 'assets',
      canonicalIndex: 0,
      canonicalPath: 'assets[0].deck_picture.caption',
      authoredValue: 'Authored deck picture caption.',
      polishValue: 'Polski podpis obrazu na slajdzie.',
      expectedScriptPath: 'script.record_overlays[0].deck_picture.caption',
    }),
    entry('AQ:question', {
      targetId: 'AQ001',
      wrongKindTargetId: 'A001',
      canonicalFile: 'assurance/qa.yaml',
      canonicalCollection: 'qa',
      canonicalIndex: 0,
      canonicalPath: 'qa[0].question',
      authoredValue: 'Authored audience question?',
      polishValue: 'Polskie pytanie z sali?',
      expectedScriptPath: 'script.record_overlays[0].question',
      requiredCanonicalLeaf: true,
    }),
    entry('AQ:short_answer', {
      targetId: 'AQ001',
      wrongKindTargetId: 'A001',
      canonicalFile: 'assurance/qa.yaml',
      canonicalCollection: 'qa',
      canonicalIndex: 0,
      canonicalPath: 'qa[0].short_answer',
      authoredValue: 'Authored short answer.',
      polishValue: 'Polska krótka odpowiedź.',
      expectedScriptPath: 'script.record_overlays[0].short_answer',
      requiredCanonicalLeaf: true,
    }),
    entry('AQ:long_answer', {
      targetId: 'AQ001',
      wrongKindTargetId: 'A001',
      canonicalFile: 'assurance/qa.yaml',
      canonicalCollection: 'qa',
      canonicalIndex: 0,
      canonicalPath: 'qa[0].long_answer',
      authoredValue: 'Authored long answer.',
      polishValue: 'Polska rozbudowana odpowiedź.',
      expectedScriptPath: 'script.record_overlays[0].long_answer',
    }),
    entry('SCE:summary', {
      targetId: 'SCE001',
      wrongKindTargetId: 'PRM001',
      canonicalFile: 'knowledge/storyworld.yaml',
      canonicalCollection: 'locations',
      canonicalIndex: 0,
      nestedCollection: 'scenic_elements',
      nestedIndex: 0,
      includeScenicElement: true,
      canonicalPath: 'locations[0].scenic_elements[0].summary',
      authoredValue: 'Authored scenic element summary.',
      polishValue: 'Polski opis elementu scenografii.',
      expectedScriptPath: 'script.record_overlays[0].summary',
      removeAuthoredField: (files) => {
        const locations = /** @type {Doc[]} */ (files['knowledge/storyworld.yaml'].locations);
        const elements = /** @type {Doc[]} */ (locations[0].scenic_elements);
        delete elements[0].summary;
      },
    }),
    entry('TR:feedback', {
      targetId: 'TR001',
      wrongKindTargetId: 'SC001',
      canonicalFile: 'orchestration/scenes.yaml',
      canonicalCollection: 'graph.transitions',
      canonicalIndex: 0,
      includeTransitionFeedback: true,
      canonicalPath: 'graph.transitions[0].feedback',
      authoredValue: 'Authored choice feedback.',
      polishValue: 'Polska informacja zwrotna po wyborze.',
      expectedScriptPath: 'script.record_overlays[0].feedback',
      removeAuthoredField: (files) => {
        const graph = /** @type {Doc} */ (files['orchestration/scenes.yaml'].graph);
        const transitions = /** @type {Doc[]} */ (graph.transitions);
        delete transitions[0].feedback;
      },
    }),
    entry('ending:outcome_summary', {
      targetId: 'relit',
      wrongKindTargetId: 'SC001',
      canonicalFile: 'orchestration/scenes.yaml',
      canonicalCollection: 'graph.endings',
      canonicalIndex: 0,
      canonicalPath: 'graph.endings[0].outcome_summary',
      authoredValue: 'Authored relit outcome summary.',
      polishValue: 'Polskie podsumowanie rozświetlonego portu.',
      expectedScriptPath: 'script.ending_labels[0].outcome_summary',
    }),
  ]);
}

export const OVERLAY_FIELD_FIXTURES = Object.freeze(createFieldFixtures());

export const FITNESS_CASE_KINDS = Object.freeze([
  'legal_shape',
  'ineligible_rejection',
  'polish_and_english_provenance',
  'authored_fallback_when_omitted',
  'missing_authored_warning',
]);

/**
 * Generate the 35 x 5 = 175 named fitness cases directly from OVERLAY_FIELDS.
 */
export function buildScriptOverlayFitnessCases() {
  return OVERLAY_FIELDS.flatMap((spec) => {
    const fieldKey = `${spec.prefix}:${spec.path}`;
    const fixture = OVERLAY_FIELD_FIXTURES[fieldKey];
    if (!fixture) {
      throw new Error(`Missing overlay fitness fixture for ${fieldKey}`);
    }
    return FITNESS_CASE_KINDS.map((caseKind) => ({
      id: `${fieldKey}#${caseKind}`,
      fieldKey,
      spec,
      fixture,
      caseKind,
      name: `[${fieldKey}] ${caseKind}`,
    }));
  });
}

/**
 * Build a valid model with one field's overlay attached to `delivery/script.pl-PL.yaml`.
 *
 * @param {OverlayFieldFixture} fixture
 * @param {import('./core/record-titles.mjs').OverlayFieldSpec} spec
 * @returns {ModelFiles}
 */
export function buildModelWithFieldOverlay(fixture, spec) {
  const baseOpts = {
    ...(fixture.includeScenicElement ? { includeScenicElement: true } : {}),
    ...(fixture.includeTransitionFeedback ? { includeTransitionFeedback: true } : {}),
    ...(fixture.includeEventBasis ? { includeEventBasis: true } : {}),
  };
  if (spec.branch === 'ending_labels') {
    return buildOverlayBaseModel({ ...baseOpts, plEndingLabels: [fixture.buildValidEntry()] });
  }
  return buildOverlayBaseModel({ ...baseOpts, plOverlays: [fixture.buildValidEntry()] });
}

/**
 * Build a negative model placing one field inside an ineligible overlay kind or entry.
 *
 * @param {OverlayFieldFixture} fixture
 * @returns {ModelFiles}
 */
export function buildModelWithIneligibleFieldOverlay(fixture) {
  const baseOpts = {
    ...(fixture.includeScenicElement ? { includeScenicElement: true } : {}),
    ...(fixture.includeTransitionFeedback ? { includeTransitionFeedback: true } : {}),
    ...(fixture.includeEventBasis ? { includeEventBasis: true } : {}),
  };
  return buildOverlayBaseModel({ ...baseOpts, plOverlays: [fixture.buildWrongKindEntry()] });
}

const POLISH_SCRIPT = 'delivery/script.pl-PL.yaml';
const STORYWORLD = 'knowledge/storyworld.yaml';
const SCENES = 'orchestration/scenes.yaml';
const ASSETS = 'knowledge/assets.yaml';
const CLAIMS = 'knowledge/claims.yaml';
const QA = 'assurance/qa.yaml';

/**
 * @param {ModelFiles} files
 * @param {string} file
 * @param {string} collection
 * @param {string} id
 */
function exampleRecord(files, file, collection, id) {
  const records = /** @type {Doc[]} */ (files[file][collection]);
  const index = records.findIndex((record) => record.id === id);
  if (index < 0) throw new Error(`Fixture record ${id} is missing from ${file}`);
  return { record: records[index], index };
}

/**
 * @param {ModelFiles} files
 * @param {string} id
 * @param {Doc} wording
 */
function wordExampleRecord(files, id, wording) {
  const script = /** @type {Doc} */ (files[POLISH_SCRIPT].script);
  const overlays = /** @type {Doc[]} */ (script.record_overlays ??= []);
  const index = overlays.findIndex((entry) => entry.target_ref === id);
  if (index >= 0) {
    Object.assign(overlays[index], wording);
    return index;
  }
  overlays.push({ target_ref: id, ...wording });
  return overlays.length - 1;
}

/**
 * Build a full example copy from parsed public YAML. The caller copies media as-is
 * and writes only the documents changed by each case.
 *
 * @param {ModelFiles} source
 * @param {typeof publicExampleCases[number]} fixture
 */
export function buildPublicOverlayExample(source, fixture) {
  const files = cloneData(source);
  const expectedFindings = fixture.apply(files) ?? [];
  return { files, expectedFindings };
}

export const publicExampleCases = /** @type {const} */ ([
  {
    name: 'claim-scope', example: 'lighthouse-fork-talk', model: 'N004', delivery: 'DLV004',
    route: 'PTH002 (cliff detour), SC018, Arguments and Knowledge > claim Details',
    target: 'CLM001', file: CLAIMS, collection: 'claims', fields: ['scope_conditions'],
    /** @param {ModelFiles} files */
    apply(files) {
      exampleRecord(files, CLAIMS, 'claims', 'CLM001').record.scope_conditions = [
        'Mara takes the cliff path and receives the spare lens from Tomas.',
        'The condition applies at the lighthouse, before Mara decides what to do.',
      ];
      wordExampleRecord(files, 'CLM001', {
        scope_conditions: [
          'Warunek dotyczy wyboru przy latarni: Mara musi wcześniej odebrać od Tomasza zapasową soczewkę na klifie.',
        ],
      });
    },
  },
  {
    name: 'prepared-qa', example: 'lighthouse-fork-talk', model: 'N004', delivery: 'DLV004',
    route: 'PTH002 (cliff detour), SC004, Q&A card and Details',
    target: 'AQ001', file: QA, collection: 'qa', fields: ['question', 'short_answer', 'long_answer'],
    /** @param {ModelFiles} files */
    apply(files) {
      const planes = /** @type {Record<string, Doc>} */ (files['narrative.yaml'].planes);
      planes.assurance.qa = QA;
      files[QA] = {
        version: '1.0.0',
        qa: [{
          id: 'AQ001',
          question: 'Why does Mara take the longer path along the cliff?',
          short_answer: 'Tomas has a spare lens. Mara can pick it up on the cliff and relight the lamp.',
          long_answer: 'Both routes reach the lighthouse. The cliff route opens a choice at the lighthouse because Mara has the spare lens.',
          category: 'clarification',
          relevant_scenes: ['SC004'],
          supports_goals: ['G002'],
          refs: { claims: ['CLM001'] },
        }],
      };
      wordExampleRecord(files, 'AQ001', {
        question: 'Dlaczego Mara wybiera dłuższą drogę przez klif?',
        short_answer: 'Tomasz ma zapasową soczewkę. Mara może odebrać ją na klifie i ponownie zapalić latarnię.',
        long_answer: 'Obie drogi prowadzą do latarni. Jednak dopiero po odebraniu soczewki na klifie Mara może zdecydować, czy zapalić światło.',
      });
    },
  },
  {
    name: 'deck-caption', example: 'lighthouse-fork-talk', model: 'N004', delivery: 'DLV004',
    route: 'PTH002 (cliff detour), TR003 > SC018, cliff handover picture',
    target: 'A005', file: ASSETS, collection: 'assets', fields: ['deck_picture.alt', 'deck_picture.caption'],
    apply() {
      // The public Polish script already supplies both values.
    },
  },
  {
    name: 'film-asset', example: 'film-minimal', model: 'N001', delivery: 'DLV001',
    route: 'Voiceless Polish cut, SC003 > SH007, Film IR',
    target: 'A003', file: ASSETS, collection: 'assets', fields: ['media.alt', 'content'],
    /** @param {ModelFiles} files */
    apply(files) {
      exampleRecord(files, ASSETS, 'assets', 'A003').record.content =
        'Test recording with a visible clock and frame counter.';
      wordExampleRecord(files, 'A003', {
        media: { alt: 'Na nagraniu testowym zegar odmierza milisekundy, a dwa czarno-białe paski kodują numer klatki.' },
        content: 'Nagranie testowe z widocznym zegarem i licznikiem klatek.',
      });
    },
  },
  {
    name: 'object-effect-note', example: 'mfs-wave-1/wave1', model: 'N002', delivery: 'DLV002',
    route: 'Polish abridged briefing, SC003 > EVT003, storyworld event Details',
    target: 'EVT003', file: STORYWORLD, collection: 'story_events', fields: ['object_effects[].note'],
    /** @param {ModelFiles} files */
    apply(files) {
      wordExampleRecord(files, 'EVT003', {
        object_effects: [{
          object: 'OBJ001', action: 'transfer', from: 'CHR002', to: 'CHR001',
          note: 'W budce przekaźnikowej Julian podaje Norze klucz do ręcznego przełączenia obwodu.',
        }],
      });
    },
  },
  {
    name: 'cq-l03-counterexamples', example: 'little-red-riding-hood', model: 'N001', delivery: 'DLV006',
    route: 'Polish Grimm, Studio Diagnostics > CHR001',
    target: 'CHR001', file: STORYWORLD, collection: 'characters', fields: ['steadfast.state', 'appearances[].note'],
    /** @param {ModelFiles} files */
    apply(files) {
      const index = wordExampleRecord(files, 'CHR001', {
        steadfast: { state: 'Dziewczynka zawsze trzyma się tej samej zasady.' },
        appearances: [{ scene: 'SC099', note: 'Dziewczynka pojawia się w tej scenie.' }],
      });
      return [
        { severity: 'warning', code: 'script_overlay_field_not_authored', file: POLISH_SCRIPT,
          path: `script.record_overlays[${index}].steadfast.state` },
        { severity: 'error', code: 'script_overlay_item_unmatched', file: POLISH_SCRIPT,
          path: `script.record_overlays[${index}].appearances[0]` },
      ];
    },
  },
]);

/**
 * @param {ModelFiles} files
 * @param {string} file
 * @param {string} collection
 * @param {string} id
 * @param {string} field
 */
export function readPublicOverlayExample(files, file, collection, id, field) {
  const { record, index } = exampleRecord(files, file, collection, id);
  const canonicalRecordPath = `${collection}[${index}]`;
  const baseOptions = {
    canonicalFile: file,
    authoringLanguage: 'en-US',
    scriptFile: POLISH_SCRIPT,
  };
  const script = files[POLISH_SCRIPT];
  if (field === 'appearances[].note' || field === 'object_effects[].note') {
    const items = /** @type {Doc[]} */ (record[field.split('[')[0]]);
    const nestedOptions = {
      ...baseOptions,
      canonicalRecordPath,
    };
    return {
      canonical: items.map((item) => item.note),
      resolved: items.map((_, itemIndex) =>
        resolveLocalizedNestedNote(id, field, items, itemIndex, script, nestedOptions),
      ),
    };
  }
  const options = {
    ...baseOptions,
    canonicalRecordPath,
    canonicalPath: `${canonicalRecordPath}.${field}`,
  };
  const spec = getOverlayFieldSpec(recordOverlayKind(id), field);
  const canonical = readOverlayFieldValue(record, field);
  if (spec?.shape === 'list' || Array.isArray(canonical)) {
    return {
      canonical,
      resolved: resolveLocalizedRecordList(
        id,
        /** @type {Parameters<typeof resolveLocalizedRecordList>[1]} */ (field),
        canonical,
        script,
        options,
      ),
    };
  }
  return {
    canonical,
    resolved: resolveLocalizedRecordField(
      id,
      /** @type {Parameters<typeof resolveLocalizedRecordField>[1]} */ (field),
      canonical,
      script,
      options,
    ),
  };
}

export const publicOverlayCompetencyCases = /** @type {const} */ ([
  { cq: 'CQ-L02', file: STORYWORLD, collection: 'characters', id: 'CHR003', field: 'stakes', language: 'pl-PL', source: 'script' },
  { cq: 'CQ-L02', file: STORYWORLD, collection: 'characters', id: 'CHR004', field: 'stakes', language: 'en-US', source: 'canonical' },
  { cq: 'CQ-L02', file: STORYWORLD, collection: 'characters', id: 'CHR003', field: 'visual_role', language: 'en-US', source: 'canonical' },
  { cq: 'CQ-W1-L01', file: STORYWORLD, collection: 'story_events', id: 'EVT013', field: 'title', language: 'pl-PL', source: 'script' },
  { cq: 'CQ-W1-L01', file: STORYWORLD, collection: 'story_events', id: 'EVT013', field: 'summary', language: 'pl-PL', source: 'script' },
  { cq: 'CQ-W1-L01', file: STORYWORLD, collection: 'characters', id: 'CHR003', field: 'summary', language: 'pl-PL', source: 'script' },
  { cq: 'CQ-W1-L01', file: SCENES, collection: 'scenes', id: 'SC013', field: 'idea', language: 'pl-PL', source: 'script' },
]);
