// @ts-check
// Pure shared evaluators for the four order-independent / transition-scoped Narrative 1.8.14
// story integrity checks:
//   - character_kinship_conflict
//   - event_cause_not_real
//   - scene_bearer_absent
//   - story_fact_unused
//
// Consumed directly by `evaluate.mjs` (portable semantic checker) AND by Core `lenses.ts`
// so both surfaces run one browser-safe implementation with zero duplicated rule or event
// normalization logic.

import { readStructuredEventDependencies } from '../../validator/core/event-dependencies.mjs';
import { appearanceTransitions, presenceOrder, strongestPresence } from '../../validator/core/route-scope.mjs';

export const SHARED_STORY_INTEGRITY_RULE_IDS = Object.freeze([
  'character_kinship_conflict',
  'event_cause_not_real',
  'scene_bearer_absent',
  'story_fact_unused',
]);

const VALID_PRESENCE_SET = new Set(presenceOrder);

/** Kinship kinds that cannot hold together for one unordered character pair. */
const EXCLUSIVE_KINSHIP_KINDS = new Set(['parent_of', 'sibling_of', 'partner_of']);

/** @type {Record<string, string>} */
const KINSHIP_AUTHOR_LABELS = {
  parent_of: 'parent and child',
  sibling_of: 'siblings',
  partner_of: 'partners',
};

/**
 * @typedef {{
 *   ruleId: 'character_kinship_conflict' | 'event_cause_not_real' | 'scene_bearer_absent' | 'story_fact_unused',
 *   code: 'character_kinship_conflict' | 'event_cause_not_real' | 'scene_bearer_absent' | 'story_fact_unused',
 *   severity: 'warn',
 *   file: string,
 *   path: string,
 *   entityId: string,
 *   targetId?: string,
 *   message: string,
 *   details: Record<string, unknown>,
 * }} SharedStoryIntegrityFinding
 */

/**
 * @typedef {{
 *   scene: string,
 *   presence: string,
 *   onTransitions: string[] | null,
 * }} NormalizedAppearance
 */

/**
 * @typedef {{
 *   id: string,
 *   name: string,
 *   appearances: NormalizedAppearance[],
 * }} NormalizedCharacter
 */

/**
 * @typedef {{
 *   id: string,
 *   from: string,
 *   to: string,
 *   kind: string,
 *   file: string,
 *   path: string,
 * }} NormalizedRelation
 */

/**
 * @typedef {{
 *   index: number,
 *   factRef: string,
 *   audience: boolean,
 *   characterRefs: string[],
 * }} NormalizedFactReveal
 */

/**
 * @typedef {{
 *   id: string,
 *   title: string,
 *   index: number,
 *   occursIn: string | null,
 *   untold: 'backstory' | 'off_screen' | null,
 *   modality: string | null,
 *   onTransitions: string[] | null,
 *   tellingPosition: number | null,
 *   requiresEvents: unknown,
 *   revealsFacts: NormalizedFactReveal[],
 *   requiresKnownFacts: Array<{ index: number, factRef: string }>,
 *   falseBeliefs: Array<{ index: number, factRef: string }>,
 *   file: string,
 *   path: string,
 * }} NormalizedStoryEvent
 */

/**
 * @typedef {{
 *   id: string,
 *   statement: string,
 *   file: string,
 *   path: string,
 * }} NormalizedStoryFact
 */

/**
 * @typedef {{
 *   id: string,
 *   title: string,
 *   sceneIntents: Array<{ index: number, characterRef: string }>,
 *   internalViewpointCharacterRef: string | null,
 *   accounts: Array<{ index: number, sourceCharacterRef: string, factRef: string }>,
 *   file: string,
 *   path: string,
 * }} NormalizedScene
 */

/**
 * @typedef {{
 *   id: string,
 *   from: string | null,
 *   to: string | null,
 *   kind: string | null,
 *   when: Record<string, unknown> | null,
 *   effects: Record<string, unknown> | null,
 *   fromSegment: string | null,
 *   toSegment: string | null,
 * }} NormalizedTransition
 */

/**
 * @typedef {{
 *   id: string,
 *   transitions: string[],
 * }} NormalizedStoryPath
 */

/**
 * @typedef {{
 *   id: string,
 *   pathRef: string | null,
 *   sceneIds: string[] | null,
 * }} NormalizedVariant
 */

/**
 * @typedef {{
 *   sceneId: string,
 *   arrival: string | null,
 *   departure: string | null,
 * }} StoryIntegrityVisit
 */

/**
 * @typedef {{
 *   deliveryVisits?: readonly StoryIntegrityVisit[] | null,
 *   selectedSceneIds?: ReadonlySet<string> | readonly string[] | null,
 * }} SharedStoryIntegrityOptions
 */

/**
 * @typedef {{
 *   characters: NormalizedCharacter[],
 *   relations: NormalizedRelation[],
 *   events: NormalizedStoryEvent[],
 *   facts: NormalizedStoryFact[],
 *   scenes: NormalizedScene[],
 *   promiseAnswerFactRefs: string[],
 *   transitions: NormalizedTransition[],
 *   paths: NormalizedStoryPath[],
 *   variants: NormalizedVariant[],
 *   entrySceneId: string | null,
 *   endingSceneIds: Set<string>,
 * }} StoryIntegrityData
 */

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * @param {unknown} value
 * @returns {string | null}
 */
function asNonEmptyString(value) {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * @param {unknown} value
 * @returns {string[]}
 */
function asStringArray(value) {
  if (!Array.isArray(value)) {
    return [];
  }
  /** @type {string[]} */
  const out = [];
  for (const item of value) {
    const text = asNonEmptyString(item);
    if (text !== null) {
      out.push(text);
    }
  }
  return out;
}

/**
 * @param {string} path
 * @param {number} fallback
 * @returns {number}
 */
function parseIndexFromPath(path, fallback) {
  const match = /\[(\d+)\]$/.exec(path);
  if (!match) {
    return fallback;
  }
  const parsed = Number.parseInt(match[1], 10);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : fallback;
}

/**
 * @param {unknown} rawAppearances
 * @returns {NormalizedAppearance[]}
 */
function normalizeAppearances(rawAppearances) {
  if (!Array.isArray(rawAppearances)) {
    return [];
  }
  /** @type {NormalizedAppearance[]} */
  const out = [];
  for (const raw of rawAppearances) {
    if (!isRecord(raw)) {
      continue;
    }
    const scene = asNonEmptyString(raw.scene);
    const rawPresence = Array.isArray(raw.presence)
      ? raw.presence.filter((item) => typeof item === 'string')
      : typeof raw.presence === 'string'
        ? [raw.presence]
        : [];
    const presence = strongestPresence(rawPresence);
    if (scene === null || presence === null || !VALID_PRESENCE_SET.has(presence)) {
      continue;
    }
    out.push({
      scene,
      presence,
      onTransitions: appearanceTransitions(raw),
    });
  }
  return out;
}

/**
 * Append scene-owned 1.9.0 appearances onto matching characters, deduplicating against
 * any identical entry already recorded for that character.
 *
 * @param {NormalizedCharacter[]} characters
 * @param {readonly { sceneId: string, rawAppearances: unknown }[]} sceneAppearances
 */
function mergeSceneOwnedAppearances(characters, sceneAppearances) {
  if (sceneAppearances.length === 0) {
    return;
  }
  const byCharId = new Map(characters.map((character) => [character.id, character]));
  /** @type {Map<string, Set<string>>} */
  const seenByChar = new Map();
  const keyOf = (/** @type {NormalizedAppearance} */ entry) =>
    `${entry.scene}\u0000${entry.presence}\u0000${entry.onTransitions ? [...entry.onTransitions].sort().join(',') : ''}`;
  for (const character of characters) {
    seenByChar.set(character.id, new Set(character.appearances.map(keyOf)));
  }

  for (const { sceneId, rawAppearances } of sceneAppearances) {
    if (!Array.isArray(rawAppearances)) {
      continue;
    }
    for (const raw of rawAppearances) {
      if (!isRecord(raw)) {
        continue;
      }
      const charId = asNonEmptyString(raw.character_ref);
      if (charId === null) {
        continue;
      }
      const character = byCharId.get(charId);
      if (character === undefined) {
        continue;
      }
      const rawPresence = Array.isArray(raw.presence)
        ? raw.presence.filter((item) => typeof item === 'string')
        : typeof raw.presence === 'string'
          ? [raw.presence]
          : [];
      const presence = strongestPresence(rawPresence);
      if (presence === null || !VALID_PRESENCE_SET.has(presence)) {
        continue;
      }
      const normalized = {
        scene: sceneId,
        presence,
        onTransitions: appearanceTransitions(raw),
      };
      const seen = seenByChar.get(charId);
      const entryKey = keyOf(normalized);
      if (seen !== undefined && seen.has(entryKey)) {
        continue;
      }
      seen?.add(entryKey);
      character.appearances.push(normalized);
    }
  }
}

/**
 * Single browser-safe event normalizer shared by the portable semantic checker and Core
 * story-integrity lenses.
 *
 * @param {Record<string, unknown>} rawEvent
 * @param {string} id
 * @param {number} index
 * @param {string} file
 * @param {string} path
 * @returns {NormalizedStoryEvent}
 */
export function normalizeStoryEvent(rawEvent, id, index, file, path) {
  const rawUntold = asNonEmptyString(rawEvent.untold);
  /** @type {'backstory' | 'off_screen' | null} */
  const untold = rawUntold === 'backstory' || rawUntold === 'off_screen' ? rawUntold : null;
  const rawTransitions = Object.hasOwn(rawEvent, 'on_transitions')
    ? asStringArray(rawEvent.on_transitions)
    : null;
  const onTransitions = rawTransitions !== null && rawTransitions.length > 0 ? rawTransitions : null;
  const rawPosition = rawEvent.telling_position;
  const tellingPosition =
    typeof rawPosition === 'number' && Number.isInteger(rawPosition) && rawPosition >= 1
      ? rawPosition
      : null;

  /** @type {NormalizedFactReveal[]} */
  const revealsFacts = [];
  if (Array.isArray(rawEvent.reveals_facts)) {
    rawEvent.reveals_facts.forEach((entry, revealIndex) => {
      if (!isRecord(entry)) {
        return;
      }
      const factRef = asNonEmptyString(entry.fact_ref);
      if (factRef === null) {
        return;
      }
      revealsFacts.push({
        index: revealIndex,
        factRef,
        audience: entry.audience === true,
        characterRefs: asStringArray(entry.character_refs),
      });
    });
  }

  /** @type {Array<{ index: number, factRef: string }>} */
  const requiresKnownFacts = [];
  if (Array.isArray(rawEvent.requires_known_facts)) {
    rawEvent.requires_known_facts.forEach((entry, reqIndex) => {
      if (!isRecord(entry)) {
        return;
      }
      const factRef = asNonEmptyString(entry.fact_ref);
      if (factRef === null) {
        return;
      }
      requiresKnownFacts.push({ index: reqIndex, factRef });
    });
  }

  /** @type {Array<{ index: number, factRef: string }>} */
  const falseBeliefs = [];
  if (Array.isArray(rawEvent.false_beliefs)) {
    rawEvent.false_beliefs.forEach((entry, beliefIndex) => {
      if (!isRecord(entry)) {
        return;
      }
      const factRef = asNonEmptyString(entry.fact_ref);
      if (factRef === null) {
        return;
      }
      falseBeliefs.push({ index: beliefIndex, factRef });
    });
  }

  return {
    id,
    title: asNonEmptyString(rawEvent.title) ?? 'this event',
    index,
    occursIn: asNonEmptyString(rawEvent.occurs_in),
    untold,
    modality: asNonEmptyString(rawEvent.modality),
    onTransitions,
    tellingPosition,
    requiresEvents: rawEvent.requires_events,
    revealsFacts,
    requiresKnownFacts,
    falseBeliefs,
    file,
    path,
  };
}

/**
 * Whether a transition-scoped entry (`onTransitions === null` means unscoped) holds on a visit
 * defined by `(arrival, departure)`.
 *
 * @param {readonly string[] | null} onTransitions
 * @param {string | null} arrival
 * @param {string | null} departure
 * @returns {boolean}
 */
export function transitionsHoldOnVisit(onTransitions, arrival, departure) {
  if (onTransitions === null) {
    return true;
  }
  return onTransitions.some((id) => id === arrival || id === departure);
}

/**
 * Whether a told story event occurs on a visit `(sceneId, arrival, departure)`.
 *
 * @param {Pick<NormalizedStoryEvent, 'untold' | 'occursIn' | 'onTransitions'>} event
 * @param {string} sceneId
 * @param {string | null} arrival
 * @param {string | null} departure
 * @returns {boolean}
 */
export function toldEventOccursOnVisit(event, sceneId, arrival, departure) {
  if (event.untold !== null || event.occursIn !== sceneId) {
    return false;
  }
  return transitionsHoldOnVisit(event.onTransitions, arrival, departure);
}

/**
 * @param {Record<string, unknown>} rawScene
 * @param {string} id
 * @param {string} file
 * @param {string} path
 * @returns {NormalizedScene}
 */
function normalizeScene(rawScene, id, file, path) {
  /** @type {Array<{ index: number, characterRef: string }>} */
  const sceneIntents = [];
  if (Array.isArray(rawScene.scene_intents)) {
    rawScene.scene_intents.forEach((entry, index) => {
      if (!isRecord(entry)) {
        return;
      }
      const characterRef = asNonEmptyString(entry.character_ref);
      if (characterRef !== null) {
        sceneIntents.push({ index, characterRef });
      }
    });
  }

  let internalViewpointCharacterRef = null;
  if (isRecord(rawScene.viewpoint) && rawScene.viewpoint.mode === 'internal') {
    internalViewpointCharacterRef = asNonEmptyString(rawScene.viewpoint.character_ref);
  }

  /** @type {Array<{ index: number, sourceCharacterRef: string, factRef: string }>} */
  const accounts = [];
  if (Array.isArray(rawScene.accounts)) {
    rawScene.accounts.forEach((entry, index) => {
      if (!isRecord(entry)) {
        return;
      }
      const sourceCharacterRef = asNonEmptyString(entry.source_character_ref);
      const factRef = asNonEmptyString(entry.fact_ref);
      if (sourceCharacterRef !== null && factRef !== null) {
        accounts.push({ index, sourceCharacterRef, factRef });
      }
    });
  }

  return {
    id,
    title: asNonEmptyString(rawScene.title) ?? 'this scene',
    sceneIntents,
    internalViewpointCharacterRef,
    accounts,
    file,
    path,
  };
}

/**
 * @param {Record<string, unknown>} rawTransition
 * @param {string} id
 * @returns {NormalizedTransition}
 */
function normalizeTransition(rawTransition, id) {
  return {
    id,
    from: asNonEmptyString(rawTransition.from),
    to: asNonEmptyString(rawTransition.to),
    kind: asNonEmptyString(rawTransition.kind),
    when: isRecord(rawTransition.when) ? rawTransition.when : null,
    effects: isRecord(rawTransition.effects) ? rawTransition.effects : null,
    fromSegment: asNonEmptyString(rawTransition.from_segment),
    toSegment: asNonEmptyString(rawTransition.to_segment),
  };
}

/**
 * @param {Record<string, unknown>} rawVariant
 * @param {string} id
 * @returns {NormalizedVariant}
 */
function normalizeVariant(rawVariant, id) {
  const selection = isRecord(rawVariant.scene_selection) ? rawVariant.scene_selection : undefined;
  const rawSceneIds = selection ? asStringArray(selection.scene_ids) : [];
  return {
    id,
    pathRef: asNonEmptyString(rawVariant.path_ref),
    sceneIds: rawSceneIds.length > 0 ? rawSceneIds : null,
  };
}

/**
 * Extract normalized story-integrity inputs from a built Narrative model snapshot or graph payload.
 *
 * @param {any} builtModel
 * @returns {StoryIntegrityData}
 */
export function extractStoryIntegrityDataFromBuiltModel(builtModel) {
  /** @type {NormalizedCharacter[]} */
  const characters = [];
  /** @type {NormalizedRelation[]} */
  const relations = [];
  /** @type {NormalizedStoryEvent[]} */
  const events = [];
  /** @type {NormalizedStoryFact[]} */
  const facts = [];
  /** @type {NormalizedScene[]} */
  const scenes = [];
  /** @type {Array<{ sceneId: string, rawAppearances: unknown }>} */
  const sceneAppearances = [];
  /** @type {string[]} */
  const promiseAnswerFactRefs = [];
  /** @type {NormalizedTransition[]} */
  const transitions = [];
  /** @type {NormalizedStoryPath[]} */
  const paths = [];
  /** @type {NormalizedVariant[]} */
  const variants = [];
  /** @type {string | null} */
  let entrySceneId = null;
  /** @type {Set<string>} */
  const endingSceneIds = new Set();

  const rawEntities = Array.isArray(builtModel?.entities) ? builtModel.entities : [];
  for (const entity of rawEntities) {
    if (!isRecord(entity)) {
      continue;
    }
    const id = asNonEmptyString(entity.id);
    const type = asNonEmptyString(entity.type);
    const data = isRecord(entity.data) ? entity.data : null;
    if (id === null || type === null || data === null) {
      continue;
    }
    const location = isRecord(entity.location) ? entity.location : {};
    const file = asNonEmptyString(location.file) ?? '';
    const entityPath = asNonEmptyString(location.path) ?? '';

    if (type === 'character') {
      characters.push({
        id,
        name: asNonEmptyString(data.name) ?? asNonEmptyString(entity.name) ?? 'this character',
        appearances: normalizeAppearances(data.appearances),
      });
      continue;
    }

    if (type === 'character_relation') {
      const from = asNonEmptyString(data.from_character_ref);
      const to = asNonEmptyString(data.to_character_ref);
      const kind = asNonEmptyString(data.kind);
      if (from !== null && to !== null && kind !== null) {
        relations.push({
          id,
          from,
          to,
          kind,
          file: file || 'knowledge/storyworld.yaml',
          path: entityPath,
        });
      }
      continue;
    }

    if (type === 'story_event') {
      const eventIndex = parseIndexFromPath(entityPath, events.length);
      events.push(
        normalizeStoryEvent(data, id, eventIndex, file || 'knowledge/storyworld.yaml', entityPath),
      );
      continue;
    }

    if (type === 'story_fact') {
      facts.push({
        id,
        statement: asNonEmptyString(data.statement) ?? asNonEmptyString(entity.name) ?? 'this story fact',
        file: file || 'knowledge/storyworld.yaml',
        path: entityPath,
      });
      continue;
    }

    if (type === 'scene') {
      scenes.push(normalizeScene(data, id, file || 'orchestration/scenes.yaml', entityPath));
      if (Array.isArray(data.appearances)) {
        sceneAppearances.push({ sceneId: id, rawAppearances: data.appearances });
      }
      continue;
    }

    if (type === 'dramatic_promise') {
      const answerFactRef = asNonEmptyString(data.answer_fact_ref);
      if (answerFactRef !== null) {
        promiseAnswerFactRefs.push(answerFactRef);
      }
      continue;
    }

    if (type === 'transition') {
      transitions.push(normalizeTransition(data, id));
      continue;
    }

    if (type === 'story_path') {
      paths.push({
        id,
        transitions: asStringArray(data.transitions),
      });
      continue;
    }

    if (type === 'variant') {
      variants.push(normalizeVariant(data, id));
    }
  }

  // `model-builder` keeps document-level graph.entry and graph.endings[] in
  // `occurrences.resolvedReferencesWithoutSource`, separate from scene declaration locations.
  const sourceLessRefs = Array.isArray(builtModel?.occurrences?.resolvedReferencesWithoutSource)
    ? builtModel.occurrences.resolvedReferencesWithoutSource
    : [];
  for (const ref of sourceLessRefs) {
    if (!isRecord(ref)) {
      continue;
    }
    const targetId = asNonEmptyString(ref.targetId);
    if (targetId === null) {
      continue;
    }
    const relationType = asNonEmptyString(ref.relationType);
    const refPath = isRecord(ref.location) ? asNonEmptyString(ref.location.path) : null;
    if (relationType === 'graph_entry_scene' || refPath === 'graph.entry') {
      entrySceneId = targetId;
    } else if (
      relationType === 'graph_ending_scene' ||
      (refPath !== null && refPath.startsWith('graph.endings['))
    ) {
      endingSceneIds.add(targetId);
    }
  }

  mergeSceneOwnedAppearances(characters, sceneAppearances);

  return {
    characters,
    relations,
    events,
    facts,
    scenes,
    promiseAnswerFactRefs,
    transitions,
    paths,
    variants,
    entrySceneId,
    endingSceneIds,
  };
}

/**
 * Extract normalized story-integrity inputs directly from loaded storyworld and scenes documents.
 *
 * @param {{
 *   storyworldDoc?: Record<string, unknown>,
 *   storyworldFile?: string,
 *   scenesDoc?: Record<string, unknown>,
 *   scenesFile?: string,
 *   variantsDoc?: Record<string, unknown>,
 * }} input
 * @returns {StoryIntegrityData}
 */
export function extractStoryIntegrityDataFromDocs(input) {
  const storyworldDoc = isRecord(input.storyworldDoc) ? input.storyworldDoc : undefined;
  const storyworldFile = input.storyworldFile ?? 'knowledge/storyworld.yaml';
  const scenesDoc = isRecord(input.scenesDoc) ? input.scenesDoc : undefined;
  const scenesFile = input.scenesFile ?? 'orchestration/scenes.yaml';
  const variantsDoc = isRecord(input.variantsDoc) ? input.variantsDoc : undefined;

  /** @type {NormalizedCharacter[]} */
  const characters = [];
  if (Array.isArray(storyworldDoc?.characters)) {
    for (const raw of storyworldDoc.characters) {
      if (!isRecord(raw)) {
        continue;
      }
      const id = asNonEmptyString(raw.id);
      if (id === null) {
        continue;
      }
      characters.push({
        id,
        name: asNonEmptyString(raw.name) ?? 'this character',
        appearances: normalizeAppearances(raw.appearances),
      });
    }
  }

  /** @type {NormalizedRelation[]} */
  const relations = [];
  if (Array.isArray(storyworldDoc?.character_relations)) {
    storyworldDoc.character_relations.forEach((raw, index) => {
      if (!isRecord(raw)) {
        return;
      }
      const id = asNonEmptyString(raw.id);
      const from = asNonEmptyString(raw.from_character_ref);
      const to = asNonEmptyString(raw.to_character_ref);
      const kind = asNonEmptyString(raw.kind);
      if (id === null || from === null || to === null || kind === null) {
        return;
      }
      relations.push({
        id,
        from,
        to,
        kind,
        file: storyworldFile,
        path: `character_relations[${index}]`,
      });
    });
  }

  /** @type {NormalizedStoryEvent[]} */
  const events = [];
  if (Array.isArray(storyworldDoc?.story_events)) {
    storyworldDoc.story_events.forEach((raw, index) => {
      if (!isRecord(raw)) {
        return;
      }
      const id = asNonEmptyString(raw.id);
      if (id === null) {
        return;
      }
      events.push(normalizeStoryEvent(raw, id, index, storyworldFile, `story_events[${index}]`));
    });
  }

  /** @type {NormalizedStoryFact[]} */
  const facts = [];
  if (Array.isArray(storyworldDoc?.story_facts)) {
    storyworldDoc.story_facts.forEach((raw, index) => {
      if (!isRecord(raw)) {
        return;
      }
      const id = asNonEmptyString(raw.id);
      if (id === null) {
        return;
      }
      facts.push({
        id,
        statement: asNonEmptyString(raw.statement) ?? 'this story fact',
        file: storyworldFile,
        path: `story_facts[${index}]`,
      });
    });
  }

  /** @type {NormalizedScene[]} */
  const scenes = [];
  /** @type {Array<{ sceneId: string, rawAppearances: unknown }>} */
  const docSceneAppearances = [];
  if (Array.isArray(scenesDoc?.scenes)) {
    scenesDoc.scenes.forEach((raw, index) => {
      if (!isRecord(raw)) {
        return;
      }
      const id = asNonEmptyString(raw.id);
      if (id === null) {
        return;
      }
      scenes.push(normalizeScene(raw, id, scenesFile, `scenes[${index}]`));
      if (Array.isArray(raw.appearances)) {
        docSceneAppearances.push({ sceneId: id, rawAppearances: raw.appearances });
      }
    });
  }
  mergeSceneOwnedAppearances(characters, docSceneAppearances);

  /** @type {string[]} */
  const promiseAnswerFactRefs = [];
  if (Array.isArray(scenesDoc?.dramatic_promises)) {
    for (const raw of scenesDoc.dramatic_promises) {
      if (!isRecord(raw)) {
        continue;
      }
      const answerFactRef = asNonEmptyString(raw.answer_fact_ref);
      if (answerFactRef !== null) {
        promiseAnswerFactRefs.push(answerFactRef);
      }
    }
  }

  /** @type {NormalizedTransition[]} */
  const transitions = [];
  /** @type {NormalizedStoryPath[]} */
  const paths = [];
  /** @type {string | null} */
  let entrySceneId = null;
  /** @type {Set<string>} */
  const endingSceneIds = new Set();

  const graph = isRecord(scenesDoc?.graph) ? scenesDoc.graph : undefined;
  if (graph !== undefined) {
    entrySceneId = asNonEmptyString(graph.entry);
    if (Array.isArray(graph.endings)) {
      for (const ending of graph.endings) {
        if (!isRecord(ending)) {
          continue;
        }
        const endingScene = asNonEmptyString(ending.scene_id);
        if (endingScene !== null) {
          endingSceneIds.add(endingScene);
        }
      }
    }
    if (Array.isArray(graph.transitions)) {
      for (const rawTr of graph.transitions) {
        if (!isRecord(rawTr)) {
          continue;
        }
        const trId = asNonEmptyString(rawTr.id);
        if (trId === null) {
          continue;
        }
        transitions.push(normalizeTransition(rawTr, trId));
      }
    }
    if (Array.isArray(graph.paths)) {
      for (const rawPath of graph.paths) {
        if (!isRecord(rawPath)) {
          continue;
        }
        const pathId = asNonEmptyString(rawPath.id);
        if (pathId === null) {
          continue;
        }
        paths.push({
          id: pathId,
          transitions: asStringArray(rawPath.transitions),
        });
      }
    }
  }

  /** @type {NormalizedVariant[]} */
  const variants = [];
  if (Array.isArray(variantsDoc?.variants)) {
    for (const rawVariant of variantsDoc.variants) {
      if (!isRecord(rawVariant)) {
        continue;
      }
      const id = asNonEmptyString(rawVariant.id);
      if (id === null) {
        continue;
      }
      variants.push(normalizeVariant(rawVariant, id));
    }
  }

  return {
    characters,
    relations,
    events,
    facts,
    scenes,
    promiseAnswerFactRefs,
    transitions,
    paths,
    variants,
    entrySceneId,
    endingSceneIds,
  };
}

/**
 * Resolve delivery-scoped visit filter options for a selected variant from normalized data.
 *
 * @param {StoryIntegrityData} data
 * @param {string | null | undefined} variantId
 * @returns {SharedStoryIntegrityOptions}
 */
export function resolveDeliveryScopeOptions(data, variantId) {
  if (!variantId) {
    return {};
  }
  const variant = data.variants.find((item) => item.id === variantId);
  if (variant === undefined) {
    return {};
  }
  if (variant.pathRef !== null && data.entrySceneId !== null) {
    const storyPath = data.paths.find((item) => item.id === variant.pathRef);
    if (storyPath !== undefined) {
      const transitionById = new Map(data.transitions.map((tr) => [tr.id, tr]));
      /** @type {StoryIntegrityVisit[]} */
      const visits = [{ sceneId: data.entrySceneId, arrival: null, departure: null }];
      let valid = true;
      for (const transitionId of storyPath.transitions) {
        const current = visits[visits.length - 1];
        const transition = transitionById.get(transitionId);
        if (
          transition === undefined ||
          transition.from !== current.sceneId ||
          transition.to === null
        ) {
          valid = false;
          break;
        }
        current.departure = transition.id;
        visits.push({ sceneId: transition.to, arrival: transition.id, departure: null });
      }
      if (valid) {
        return { deliveryVisits: visits };
      }
    }
  }
  if (variant.sceneIds !== null && variant.sceneIds.length > 0) {
    return { selectedSceneIds: new Set(variant.sceneIds) };
  }
  return {};
}

/**
 * `character_kinship_conflict`: for one unordered character pair, more than one distinct kind
 * among `parent_of`, `sibling_of`, `partner_of` (`relative_of` and non-kinship kinds ignored).
 *
 * @param {StoryIntegrityData} data
 * @returns {SharedStoryIntegrityFinding[]}
 */
export function evaluateCharacterKinshipConflict(data) {
  const charNameById = new Map(data.characters.map((character) => [character.id, character.name]));
  /** @type {Map<string, { firstRelation: NormalizedRelation, kinds: Set<string> }>} */
  const seenByPair = new Map();
  /** @type {SharedStoryIntegrityFinding[]} */
  const findings = [];

  for (const relation of data.relations) {
    if (relation.from === relation.to) {
      continue;
    }
    if (!EXCLUSIVE_KINSHIP_KINDS.has(relation.kind)) {
      continue;
    }
    const orderedIds = relation.from < relation.to
      ? [relation.from, relation.to]
      : [relation.to, relation.from];
    const pairKey = `${orderedIds[0]}\u0000${orderedIds[1]}`;
    const existing = seenByPair.get(pairKey);
    if (existing === undefined) {
      seenByPair.set(pairKey, {
        firstRelation: relation,
        kinds: new Set([relation.kind]),
      });
      continue;
    }
    if (existing.kinds.has(relation.kind)) {
      continue;
    }

    const firstKind = existing.firstRelation.kind;
    existing.kinds.add(relation.kind);

    const firstCharName = charNameById.get(existing.firstRelation.from) ?? 'one character';
    const secondCharName = charNameById.get(existing.firstRelation.to) ?? 'another character';
    const firstLabel = KINSHIP_AUTHOR_LABELS[firstKind] ?? firstKind;
    const secondLabel = KINSHIP_AUTHOR_LABELS[relation.kind] ?? relation.kind;

    findings.push({
      ruleId: 'character_kinship_conflict',
      code: 'character_kinship_conflict',
      severity: 'warn',
      file: relation.file,
      path: relation.path,
      entityId: relation.id,
      targetId: existing.firstRelation.id,
      message: `${firstCharName} and ${secondCharName} are described as both ${firstLabel} and ${secondLabel}. Keep only the relationship that holds in the story, or switch this check off if the overlap is intentional.`,
      details: {
        relation_id: relation.id,
        earlier_relation_id: existing.firstRelation.id,
        character_ids: orderedIds,
        kinds: [firstKind, relation.kind],
      },
    });
  }

  return findings;
}

/**
 * `event_cause_not_real`: an event without `modality` has a typed dependency of `kind: cause`
 * on an event with `modality` (`motivation`, `necessary_condition`, and bare refs pass).
 *
 * @param {StoryIntegrityData} data
 * @returns {SharedStoryIntegrityFinding[]}
 */
export function evaluateEventCauseNotReal(data) {
  const eventById = new Map(data.events.map((event) => [event.id, event]));
  /** @type {SharedStoryIntegrityFinding[]} */
  const findings = [];

  for (const event of data.events) {
    if (event.modality !== null) {
      continue;
    }
    const dependencies = readStructuredEventDependencies(event.requiresEvents);
    for (const dependency of dependencies) {
      if (dependency.form !== 'typed' || dependency.kind !== 'cause') {
        continue;
      }
      const requiredEvent = eventById.get(dependency.event_ref);
      if (requiredEvent === undefined || requiredEvent.modality === null) {
        continue;
      }
      findings.push({
        ruleId: 'event_cause_not_real',
        code: 'event_cause_not_real',
        severity: 'warn',
        file: event.file,
        path: `${event.path}.requires_events[${dependency.index}]`,
        entityId: event.id,
        targetId: requiredEvent.id,
        message: `Event "${event.title}" treats the ${requiredEvent.modality} event "${requiredEvent.title}" as a direct cause. Change the link to a motivation or necessary condition, or mark "${event.title}" as non-real too.`,
        details: {
          event_id: event.id,
          required_event_id: requiredEvent.id,
          required_modality: requiredEvent.modality,
        },
      });
    }
  }

  return findings;
}

/**
 * Check whether an arrival transition and a departure transition of the same scene form a
 * locally feasible visit pair given their `when` guards, `effects`, and choice fallback rules.
 *
 * @param {NormalizedTransition | null} arrival
 * @param {NormalizedTransition | null} departure
 * @param {readonly NormalizedTransition[]} outgoingChoices
 * @returns {boolean}
 */
function isTransitionPairFeasible(arrival, departure, outgoingChoices) {
  if (arrival === null || departure === null) {
    return true;
  }

  /** @type {Map<string, unknown>} */
  const knownState = new Map();
  if (arrival.when !== null) {
    for (const [key, value] of Object.entries(arrival.when)) {
      knownState.set(key, value);
    }
  }
  if (arrival.effects !== null) {
    for (const [key, value] of Object.entries(arrival.effects)) {
      knownState.set(key, value);
    }
  }

  if (departure.when !== null) {
    for (const [key, expected] of Object.entries(departure.when)) {
      if (knownState.has(key) && knownState.get(key) !== expected) {
        return false;
      }
    }
  }

  // A `default` fallback cannot fire when an outgoing choice is already guaranteed eligible.
  if (departure.kind === 'default' && departure.when === null) {
    for (const choice of outgoingChoices) {
      if (choice.fromSegment !== null && choice.fromSegment !== arrival.toSegment) {
        continue;
      }
      if (choice.when === null) {
        return false;
      }
      const entries = Object.entries(choice.when);
      if (
        entries.length === 0 ||
        entries.every(([key, expected]) => knownState.has(key) && knownState.get(key) === expected)
      ) {
        return false;
      }
    }
  }

  return true;
}

/**
 * Compute the feasible `(arrival, departure)` visits for each scene in scope.
 *
 * @param {StoryIntegrityData} data
 * @param {SharedStoryIntegrityOptions | undefined} options
 * @returns {Map<string, StoryIntegrityVisit[]>}
 */
function computeFeasibleVisitsByScene(data, options) {
  /** @type {Map<string, StoryIntegrityVisit[]>} */
  const visitsByScene = new Map();

  if (Array.isArray(options?.deliveryVisits)) {
    /** @type {Map<string, Set<string>>} */
    const seenByScene = new Map();
    for (const visit of options.deliveryVisits) {
      let seen = seenByScene.get(visit.sceneId);
      if (seen === undefined) {
        seen = new Set();
        seenByScene.set(visit.sceneId, seen);
      }
      const key = `${visit.arrival ?? ''}\u0000${visit.departure ?? ''}`;
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      let list = visitsByScene.get(visit.sceneId);
      if (list === undefined) {
        list = [];
        visitsByScene.set(visit.sceneId, list);
      }
      list.push({
        sceneId: visit.sceneId,
        arrival: visit.arrival ?? null,
        departure: visit.departure ?? null,
      });
    }
    return visitsByScene;
  }

  /** @type {Set<string> | null} */
  const selectedSceneIds = options?.selectedSceneIds
    ? new Set(options.selectedSceneIds)
    : null;

  const hasGraph =
    data.entrySceneId !== null ||
    data.endingSceneIds.size > 0 ||
    data.transitions.length > 0;

  if (!hasGraph) {
    for (const scene of data.scenes) {
      if (selectedSceneIds !== null && !selectedSceneIds.has(scene.id)) {
        continue;
      }
      visitsByScene.set(scene.id, [{ sceneId: scene.id, arrival: null, departure: null }]);
    }
    return visitsByScene;
  }

  // Structural reachability from `entrySceneId` when declared.
  /** @type {Set<string> | null} */
  let reachableScenes = null;
  if (data.entrySceneId !== null) {
    reachableScenes = new Set([data.entrySceneId]);
    const queue = [data.entrySceneId];
    let head = 0;
    while (head < queue.length) {
      const current = queue[head];
      head += 1;
      if (data.endingSceneIds.has(current)) {
        continue;
      }
      for (const transition of data.transitions) {
        if (transition.from !== current || transition.to === null) {
          continue;
        }
        if (!reachableScenes.has(transition.to)) {
          reachableScenes.add(transition.to);
          queue.push(transition.to);
        }
      }
    }
  }

  /** @type {Map<string, NormalizedTransition[]>} */
  const incomingByScene = new Map();
  /** @type {Map<string, NormalizedTransition[]>} */
  const outgoingByScene = new Map();
  for (const transition of data.transitions) {
    if (
      reachableScenes !== null &&
      (transition.from === null ||
        !reachableScenes.has(transition.from) ||
        data.endingSceneIds.has(transition.from))
    ) {
      continue;
    }
    if (transition.to !== null) {
      let list = incomingByScene.get(transition.to);
      if (list === undefined) {
        list = [];
        incomingByScene.set(transition.to, list);
      }
      list.push(transition);
    }
    if (transition.from !== null) {
      let list = outgoingByScene.get(transition.from);
      if (list === undefined) {
        list = [];
        outgoingByScene.set(transition.from, list);
      }
      list.push(transition);
    }
  }

  for (const scene of data.scenes) {
    if (selectedSceneIds !== null && !selectedSceneIds.has(scene.id)) {
      continue;
    }
    if (reachableScenes !== null && !reachableScenes.has(scene.id)) {
      visitsByScene.set(scene.id, []);
      continue;
    }

    /** @type {Array<NormalizedTransition | null>} */
    const arrivals = [];
    if (scene.id === data.entrySceneId) {
      arrivals.push(null);
    }
    for (const transition of incomingByScene.get(scene.id) ?? []) {
      arrivals.push(transition);
    }
    if (arrivals.length === 0 && data.entrySceneId === null) {
      arrivals.push(null);
    }

    /** @type {Array<NormalizedTransition | null>} */
    const departures = [];
    if (data.endingSceneIds.has(scene.id)) {
      departures.push(null);
    } else {
      for (const transition of outgoingByScene.get(scene.id) ?? []) {
        departures.push(transition);
      }
      if (departures.length === 0) {
        departures.push(null);
      }
    }

    const outgoingChoices = departures.filter(
      /** @returns {transition is NormalizedTransition} */
      (transition) => transition !== null && transition.kind === 'choice',
    );

    /** @type {StoryIntegrityVisit[]} */
    const visits = [];
    for (const arrival of arrivals) {
      for (const departure of departures) {
        if (!isTransitionPairFeasible(arrival, departure, outgoingChoices)) {
          continue;
        }
        visits.push({
          sceneId: scene.id,
          arrival: arrival?.id ?? null,
          departure: departure?.id ?? null,
        });
      }
    }
    visitsByScene.set(scene.id, visits);
  }

  return visitsByScene;
}

/**
 * `scene_bearer_absent`: for each feasible `(arrival, departure)` visit that records at least
 * one applicable character appearance (per-visit presence guard), every learner of an applicable
 * told event, owner of a scene objective, internal viewpoint character, or source of a scene
 * account must have an applicable appearance on that same visit.
 * All four presence values (`on_screen`, `heard`, `in_story_off_stage`, `mentioned`) count.
 *
 * @param {StoryIntegrityData} data
 * @param {SharedStoryIntegrityOptions} [options]
 * @returns {SharedStoryIntegrityFinding[]}
 */
export function evaluateSceneBearerAbsent(data, options) {
  const charById = new Map(data.characters.map((character) => [character.id, character]));
  const sceneById = new Map(data.scenes.map((scene) => [scene.id, scene]));
  const factById = new Map(data.facts.map((fact) => [fact.id, fact]));

  /** @type {Map<string, NormalizedAppearance[]>} */
  const appearancesByScene = new Map();
  /** @type {Map<string, Map<string, NormalizedAppearance[]>>} */
  const appearancesBySceneAndChar = new Map();

  for (const character of data.characters) {
    for (const appearance of character.appearances) {
      let sceneList = appearancesByScene.get(appearance.scene);
      if (sceneList === undefined) {
        sceneList = [];
        appearancesByScene.set(appearance.scene, sceneList);
      }
      sceneList.push(appearance);

      let byChar = appearancesBySceneAndChar.get(appearance.scene);
      if (byChar === undefined) {
        byChar = new Map();
        appearancesBySceneAndChar.set(appearance.scene, byChar);
      }
      let charList = byChar.get(character.id);
      if (charList === undefined) {
        charList = [];
        byChar.set(character.id, charList);
      }
      charList.push(appearance);
    }
  }

  const visitsByScene = computeFeasibleVisitsByScene(data, options);

  /**
   * Per-visit presence guard: true only when at least one character has an applicable
   * appearance on this `(arrival, departure)` visit.
   *
   * @param {string} sceneId
   * @param {StoryIntegrityVisit} visit
   * @returns {boolean}
   */
  const visitHasAnyAppearance = (sceneId, visit) => {
    const entries = appearancesByScene.get(sceneId);
    if (entries === undefined || entries.length === 0) {
      return false;
    }
    return entries.some((entry) =>
      transitionsHoldOnVisit(entry.onTransitions, visit.arrival, visit.departure),
    );
  };

  /**
   * Whether `characterId` has an applicable appearance on `visit` of `sceneId`.
   *
   * @param {string} sceneId
   * @param {string} characterId
   * @param {StoryIntegrityVisit} visit
   * @returns {boolean}
   */
  const characterAppearsOnVisit = (sceneId, characterId, visit) => {
    const entries = appearancesBySceneAndChar.get(sceneId)?.get(characterId);
    if (entries === undefined || entries.length === 0) {
      return false;
    }
    return entries.some((entry) =>
      transitionsHoldOnVisit(entry.onTransitions, visit.arrival, visit.departure),
    );
  };

  /**
   * Collect the feasible visits of `sceneId` that pass the per-visit appearance guard.
   *
   * @param {string} sceneId
   * @returns {StoryIntegrityVisit[]}
   */
  const guardedVisitsOf = (sceneId) => {
    const visits = visitsByScene.get(sceneId) ?? [];
    return visits.filter((visit) => visitHasAnyAppearance(sceneId, visit));
  };

  /** @type {SharedStoryIntegrityFinding[]} */
  const findings = [];

  // 1. Told event fact learners (reveals_facts[].character_refs).
  for (const event of data.events) {
    if (event.untold !== null || event.occursIn === null) {
      continue;
    }
    const sceneId = event.occursIn;
    const guardedVisits = guardedVisitsOf(sceneId);
    if (guardedVisits.length === 0) {
      continue;
    }
    const applicableVisits = guardedVisits.filter((visit) =>
      toldEventOccursOnVisit(event, sceneId, visit.arrival, visit.departure),
    );
    if (applicableVisits.length === 0) {
      continue;
    }
    const sceneTitle = sceneById.get(sceneId)?.title ?? 'this scene';

    for (const reveal of event.revealsFacts) {
      const fact = factById.get(reveal.factRef);
      if (fact === undefined) {
        continue;
      }
      for (const characterId of reveal.characterRefs) {
        const character = charById.get(characterId);
        if (character === undefined) {
          continue;
        }
        const missingVisits = applicableVisits.filter(
          (visit) => !characterAppearsOnVisit(sceneId, characterId, visit),
        );
        if (missingVisits.length === 0) {
          continue;
        }

        if (event.onTransitions === null) {
          findings.push({
            ruleId: 'scene_bearer_absent',
            code: 'scene_bearer_absent',
            severity: 'warn',
            file: event.file,
            path: `${event.path}.reveals_facts[${reveal.index}].character_refs`,
            entityId: event.id,
            targetId: characterId,
            message: `${character.name} learns "${fact.statement}" during "${event.title}" in "${sceneTitle}", but has no recorded appearance in that scene. Add an appearance for ${character.name} there, or move the reveal to a scene where ${character.name} appears.`,
            details: {
              bearer_kind: 'event_fact_learner',
              scene_id: sceneId,
              event_id: event.id,
              fact_id: reveal.factRef,
              character_id: characterId,
            },
          });
        } else {
          /** @type {string[]} */
          const missingTransitions = [];
          const seenTransitions = new Set();
          for (const visit of missingVisits) {
            for (const transitionId of event.onTransitions) {
              if (
                (transitionId === visit.arrival || transitionId === visit.departure) &&
                !seenTransitions.has(transitionId)
              ) {
                seenTransitions.add(transitionId);
                missingTransitions.push(transitionId);
              }
            }
          }
          findings.push({
            ruleId: 'scene_bearer_absent',
            code: 'scene_bearer_absent',
            severity: 'warn',
            file: event.file,
            path: `${event.path}.reveals_facts[${reveal.index}].character_refs`,
            entityId: event.id,
            targetId: characterId,
            message: `${character.name} learns "${fact.statement}" during "${event.title}" in "${sceneTitle}", but has no recorded appearance on that branch of the scene. Add an appearance for ${character.name} on the matching branch, or move the event to the branch where ${character.name} appears.`,
            details: {
              bearer_kind: 'event_fact_learner',
              scene_id: sceneId,
              event_id: event.id,
              fact_id: reveal.factRef,
              character_id: characterId,
              missing_transitions: missingTransitions,
            },
          });
        }
      }
    }
  }

  // 2. Scene objectives, internal viewpoint, and scene accounts.
  for (const scene of data.scenes) {
    const guardedVisits = guardedVisitsOf(scene.id);
    if (guardedVisits.length === 0) {
      continue;
    }

    const isAbsentOnSomeGuardedVisit = (/** @type {string} */ characterId) =>
      guardedVisits.some((visit) => !characterAppearsOnVisit(scene.id, characterId, visit));

    for (const intent of scene.sceneIntents) {
      const character = charById.get(intent.characterRef);
      if (character === undefined) {
        continue;
      }
      if (!isAbsentOnSomeGuardedVisit(intent.characterRef)) {
        continue;
      }
      findings.push({
        ruleId: 'scene_bearer_absent',
        code: 'scene_bearer_absent',
        severity: 'warn',
        file: scene.file,
        path: `${scene.path}.scene_intents[${intent.index}].character_ref`,
        entityId: scene.id,
        targetId: intent.characterRef,
        message: `${character.name} has an objective in "${scene.title}", but has no recorded appearance in that scene. Add an appearance for ${character.name} there, or remove the objective from this scene.`,
        details: {
          bearer_kind: 'scene_intent',
          scene_id: scene.id,
          character_id: intent.characterRef,
        },
      });
    }

    if (scene.internalViewpointCharacterRef !== null) {
      const character = charById.get(scene.internalViewpointCharacterRef);
      if (character !== undefined && isAbsentOnSomeGuardedVisit(scene.internalViewpointCharacterRef)) {
        findings.push({
          ruleId: 'scene_bearer_absent',
          code: 'scene_bearer_absent',
          severity: 'warn',
          file: scene.file,
          path: `${scene.path}.viewpoint.character_ref`,
          entityId: scene.id,
          targetId: scene.internalViewpointCharacterRef,
          message: `"${scene.title}" uses the internal viewpoint of ${character.name}, who has no recorded appearance in that scene. Add an appearance for ${character.name} there, or change the scene viewpoint.`,
          details: {
            bearer_kind: 'internal_viewpoint',
            scene_id: scene.id,
            character_id: scene.internalViewpointCharacterRef,
          },
        });
      }
    }

    for (const account of scene.accounts) {
      const character = charById.get(account.sourceCharacterRef);
      if (character === undefined) {
        continue;
      }
      if (!isAbsentOnSomeGuardedVisit(account.sourceCharacterRef)) {
        continue;
      }
      findings.push({
        ruleId: 'scene_bearer_absent',
        code: 'scene_bearer_absent',
        severity: 'warn',
        file: scene.file,
        path: `${scene.path}.accounts[${account.index}].source_character_ref`,
        entityId: scene.id,
        targetId: account.sourceCharacterRef,
        message: `${character.name} gives an account in "${scene.title}", but has no recorded appearance in that scene. Add an appearance for ${character.name} there, or move the account to a scene where ${character.name} appears.`,
        details: {
          bearer_kind: 'scene_account',
          scene_id: scene.id,
          character_id: account.sourceCharacterRef,
          fact_id: account.factRef,
        },
      });
    }
  }

  return findings;
}

/**
 * `story_fact_unused`: a story fact that no story event reveals or requires and no scene account
 * names.
 *
 * @param {StoryIntegrityData} data
 * @returns {SharedStoryIntegrityFinding[]}
 */
export function evaluateStoryFactUnused(data) {
  /** @type {Set<string>} */
  const usedFactIds = new Set();

  for (const event of data.events) {
    for (const reveal of event.revealsFacts) {
      usedFactIds.add(reveal.factRef);
    }
    for (const requirement of event.requiresKnownFacts) {
      usedFactIds.add(requirement.factRef);
    }
    for (const belief of event.falseBeliefs) {
      usedFactIds.add(belief.factRef);
    }
  }

  for (const scene of data.scenes) {
    for (const account of scene.accounts) {
      usedFactIds.add(account.factRef);
    }
  }

  for (const answerFactRef of data.promiseAnswerFactRefs ?? []) {
    usedFactIds.add(answerFactRef);
  }

  /** @type {SharedStoryIntegrityFinding[]} */
  const findings = [];
  for (const fact of data.facts) {
    if (usedFactIds.has(fact.id)) {
      continue;
    }
    findings.push({
      ruleId: 'story_fact_unused',
      code: 'story_fact_unused',
      severity: 'warn',
      file: fact.file,
      path: fact.path,
      entityId: fact.id,
      message: `Story fact "${fact.statement}" is never revealed, required by an event, or spoken of in any scene account. Link it to an event or scene account, or remove the unused fact.`,
      details: {
        fact_id: fact.id,
      },
    });
  }

  return findings;
}

/**
 * Evaluate one of the four shared story integrity rules by ID against normalized data.
 *
 * @param {string} ruleId
 * @param {StoryIntegrityData} data
 * @param {SharedStoryIntegrityOptions} [options]
 * @returns {SharedStoryIntegrityFinding[]}
 */
export function evaluateSharedStoryIntegrityRule(ruleId, data, options) {
  if (ruleId === 'character_kinship_conflict') {
    return evaluateCharacterKinshipConflict(data);
  }
  if (ruleId === 'event_cause_not_real') {
    return evaluateEventCauseNotReal(data);
  }
  if (ruleId === 'scene_bearer_absent') {
    return evaluateSceneBearerAbsent(data, options);
  }
  if (ruleId === 'story_fact_unused') {
    return evaluateStoryFactUnused(data);
  }
  return [];
}
