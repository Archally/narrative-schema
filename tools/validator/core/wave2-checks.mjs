// @ts-check
// Shared browser-safe checks for kinship relations, steadfast characters, untold events and
// story facts: who learns which fact on a delivered route, and whether an event that needs a
// fact known finds it known in time.
// Intentionally contains ZERO node:* imports so browser bundles and Node validators share one implementation.

import { readValidEventDependencyRefs } from './event-dependencies.mjs';

/** Relation kinds that hold in both directions, so one entry states the pair. */
export const SYMMETRIC_RELATION_KINDS = Object.freeze(new Set(['sibling_of', 'partner_of', 'relative_of']));

/** Every relation kind a family relation can take. */
export const KINSHIP_RELATION_KINDS = Object.freeze(new Set(['parent_of', 'sibling_of', 'partner_of', 'relative_of']));

/** Finding codes the route-aware knowledge check emits. */
export const WAVE2_KNOWLEDGE_CODES = Object.freeze(new Set(['fact_not_known_before_need']));

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * @param {unknown} value
 * @returns {readonly unknown[]}
 */
function rows(value) {
  return Array.isArray(value) ? value : [];
}

/**
 * @param {unknown} value
 * @returns {string | undefined}
 */
function asNonEmptyString(value) {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

/**
 * @param {unknown} value
 * @returns {string[]}
 */
function stringRows(value) {
  return rows(value).filter((item) => typeof item === 'string' && item.length > 0).map(String);
}

/**
 * Check scene assertions against the same typed resolver as storyworld references.
 * @param {Record<string, unknown>} rawScene
 * @param {string} scenePath
 * @param {(target: unknown, kind: string, path: string) => void} checkSceneRef
 * @param {(code: string, path: string, message: string) => void} pushSceneError
 */
export function checkSceneAnnotations(rawScene, scenePath, checkSceneRef, pushSceneError) {
  const intents = rawScene['scene_intents'];
  const intentCharacters = new Set();
  if (Array.isArray(intents)) {
    intents.forEach((intent, intentIndex) => {
      if (!isRecord(intent)) {
        return;
      }
      const intentPath = `${scenePath}.scene_intents[${intentIndex}]`;
      const character = intent['character_ref'];
      checkSceneRef(character, 'character', `${intentPath}.character_ref`);
      if (typeof character === 'string') {
        if (intentCharacters.has(character)) {
          pushSceneError('scene_intent_duplicate_character', `${intentPath}.character_ref`,
            `Character '${character}' has more than one objective entry in this scene`);
        }
        intentCharacters.add(character);
      }
      const opponents = intent['opposed_by_character_refs'];
      if (Array.isArray(opponents)) {
        opponents.forEach((opponent, opponentIndex) => {
          const opponentPath = `${intentPath}.opposed_by_character_refs[${opponentIndex}]`;
          checkSceneRef(opponent, 'character', opponentPath);
          if (typeof opponent === 'string' && opponent === character) {
            pushSceneError('scene_intent_self_opposition', opponentPath,
              `Character '${character}' cannot oppose their own scene objective`);
          }
        });
      }
    });
  }

  const viewpoint = rawScene['viewpoint'];
  if (isRecord(viewpoint)) {
    checkSceneRef(viewpoint['character_ref'], 'character', `${scenePath}.viewpoint.character_ref`);
  }

  const accounts = rawScene['accounts'];
  const accountPairs = new Set();
  if (Array.isArray(accounts)) {
    accounts.forEach((account, accountIndex) => {
      if (!isRecord(account)) {
        return;
      }
      const accountPath = `${scenePath}.accounts[${accountIndex}]`;
      const source = account['source_character_ref'];
      const fact = account['fact_ref'];
      checkSceneRef(source, 'character', `${accountPath}.source_character_ref`);
      checkSceneRef(fact, 'story_fact', `${accountPath}.fact_ref`);
      if (typeof source !== 'string' || typeof fact !== 'string') {
        return;
      }
      const pair = JSON.stringify([source, fact]);
      if (accountPairs.has(pair)) {
        pushSceneError('scene_account_duplicate_pair', accountPath,
          `Character '${source}' has more than one account of fact '${fact}' in this scene`);
      }
      accountPairs.add(pair);
    });
  }
}

/**
 * Kinship checks over authored character relations: a cycle of `parent_of` entries
 * (`relation_parent_cycle`, error, reported once at the entry that closes it) and a symmetric
 * kind stated in both directions for one pair (`relation_symmetric_duplicate`, warning).
 *
 * @param {readonly unknown[] | undefined} relations
 * @param {{ file?: string, pointerLabel?: string }} [context]
 */
export function checkKinshipRelations(relations, context = {}) {
  const file = context.file ?? 'knowledge/storyworld.yaml';
  const pointerLabel = context.pointerLabel ?? 'knowledge.storyworld';
  /** @type {any[]} */
  const findings = [];
  /** @type {Map<string, Set<string>>} */
  const parentEdges = new Map();
  /** @type {Map<string, string>} */
  const symmetricSeen = new Map();

  /**
   * @param {string} from
   * @param {string} to
   */
  const reaches = (from, to) => {
    const stack = [from];
    const seen = new Set();
    while (stack.length > 0) {
      const current = /** @type {string} */ (stack.pop());
      if (current === to) {
        return true;
      }
      if (seen.has(current)) {
        continue;
      }
      seen.add(current);
      for (const next of parentEdges.get(current) ?? []) {
        stack.push(next);
      }
    }
    return false;
  };

  rows(relations).forEach((raw, index) => {
    if (!isRecord(raw)) {
      return;
    }
    const from = asNonEmptyString(raw.from_character_ref);
    const to = asNonEmptyString(raw.to_character_ref);
    const kind = asNonEmptyString(raw.kind);
    const relationId = asNonEmptyString(raw.id) ?? `character_relations[${index}]`;
    if (from === undefined || to === undefined || kind === undefined || from === to) {
      return;
    }
    if (kind === 'parent_of') {
      if (reaches(to, from)) {
        findings.push({
          layer: 'storyworld',
          code: 'relation_parent_cycle',
          severity: 'error',
          file,
          path: `character_relations[${index}].kind`,
          pointerLabel,
          section: 'cross',
          message: `Storyworld: parent_of relation '${relationId}' (${from} -> ${to}) closes a cycle of parent_of relations`,
        });
        return;
      }
      let targets = parentEdges.get(from);
      if (!targets) {
        targets = new Set();
        parentEdges.set(from, targets);
      }
      targets.add(to);
      return;
    }
    if (SYMMETRIC_RELATION_KINDS.has(kind)) {
      const reverseKey = `${kind}\u0000${to}\u0000${from}`;
      const earlier = symmetricSeen.get(reverseKey);
      if (earlier !== undefined) {
        findings.push({
          layer: 'storyworld',
          code: 'relation_symmetric_duplicate',
          severity: 'warning',
          file,
          path: `character_relations[${index}].kind`,
          pointerLabel,
          section: 'warnings',
          message: `Storyworld: ${kind} holds in both directions, and '${earlier}' already states it for ${to} and ${from}; relation '${relationId}' repeats it`,
        });
        return;
      }
      symmetricSeen.set(`${kind}\u0000${from}\u0000${to}`, relationId);
    }
  });

  return findings;
}

/**
 * How the model records each character's change: `changes` (an arc), `steadfast` (a steadfast
 * state) or `not_recorded` (neither).
 *
 * @param {readonly unknown[] | undefined} characters
 * @returns {Array<{ character_id: string, change: 'changes' | 'steadfast' | 'not_recorded', state?: string }>}
 */
export function classifyCharacterChange(characters) {
  /** @type {Array<{ character_id: string, change: 'changes' | 'steadfast' | 'not_recorded', state?: string }>} */
  const result = [];
  rows(characters).forEach((raw, index) => {
    if (!isRecord(raw)) {
      return;
    }
    const characterId = asNonEmptyString(raw.id) ?? `characters[${index}]`;
    if (isRecord(raw.arc)) {
      result.push({ character_id: characterId, change: 'changes' });
      return;
    }
    if (isRecord(raw.steadfast)) {
      const state = asNonEmptyString(raw.steadfast.state);
      result.push({ character_id: characterId, change: 'steadfast', ...(state !== undefined ? { state } : {}) });
      return;
    }
    result.push({ character_id: characterId, change: 'not_recorded' });
  });
  return result;
}

/**
 * Static story fact checks: a duplicate `FCT###` (`fact_duplicate_id`, error) and one fact named
 * twice in one event's `reveals_facts` or `requires_known_facts` (`fact_listed_twice`, warning).
 *
 * @param {readonly unknown[] | undefined} facts
 * @param {readonly unknown[] | undefined} events
 * @param {{ file?: string, pointerLabel?: string }} [context]
 */
export function checkStoryFactsStatic(facts, events, context = {}) {
  const file = context.file ?? 'knowledge/storyworld.yaml';
  const pointerLabel = context.pointerLabel ?? 'knowledge.storyworld';
  /** @type {any[]} */
  const findings = [];
  const seen = new Set();
  rows(facts).forEach((raw, index) => {
    if (!isRecord(raw)) {
      return;
    }
    const factId = asNonEmptyString(raw.id);
    if (factId === undefined) {
      return;
    }
    if (seen.has(factId)) {
      findings.push({
        layer: 'storyworld',
        code: 'fact_duplicate_id',
        severity: 'error',
        file,
        path: `story_facts[${index}].id`,
        pointerLabel,
        section: 'cross',
        message: `Storyworld: duplicate story fact ID '${factId}'`,
      });
      return;
    }
    seen.add(factId);
  });
  rows(events).forEach((raw, eventIndex) => {
    if (!isRecord(raw)) {
      return;
    }
    const eventId = asNonEmptyString(raw.id) ?? `story_events[${eventIndex}]`;
    for (const field of ['reveals_facts', 'requires_known_facts']) {
      const listed = new Set();
      rows(raw[field]).forEach((entry, entryIndex) => {
        if (!isRecord(entry)) {
          return;
        }
        const factRef = asNonEmptyString(entry.fact_ref);
        if (factRef === undefined) {
          return;
        }
        if (listed.has(factRef)) {
          findings.push({
            layer: 'storyworld',
            code: 'fact_listed_twice',
            severity: 'warning',
            file,
            path: `story_events[${eventIndex}].${field}[${entryIndex}].fact_ref`,
            pointerLabel,
            section: 'warnings',
            message: `Storyworld: event '${eventId}' names story fact '${factRef}' twice in ${field}; list each learner once in one entry`,
          });
          return;
        }
        listed.add(factRef);
      });
    }
  });
  return findings;
}

/**
 * @typedef {{
 *   visitIndex: number,
 *   visitNumber: number | null,
 *   sceneId: string | null,
 *   tellingPosition: number | null,
 *   placement: 'told' | 'backstory' | 'off_screen',
 * }} EventOccurrence
 */

/**
 * @param {readonly unknown[] | undefined} visits
 */
function normalizeRouteVisits(visits) {
  /** @type {Array<{ scene_id: string, arrival: string | null, departure: string | null, visitNumber: number }>} */
  const normalized = [];
  for (const raw of rows(visits)) {
    if (!isRecord(raw)) {
      continue;
    }
    const sceneId = asNonEmptyString(raw.scene_id) ?? asNonEmptyString(raw.scene_ref);
    if (sceneId === undefined) {
      continue;
    }
    normalized.push({
      scene_id: sceneId,
      arrival: asNonEmptyString(raw.arrival) ?? null,
      departure: asNonEmptyString(raw.departure) ?? null,
      visitNumber: normalized.length + 1,
    });
  }
  return normalized;
}

/**
 * Where one story event occurs on a delivered route. A told event occurs on each visit to its
 * scene (on visits that take a listed transition when it names `on_transitions`); a backstory event
 * occurs once before the first visit; an off-screen event with `on_transitions` occurs after each
 * visit that leaves by a listed transition; an off-screen event without them has no place in the
 * telling and returns `null` (it belongs to every route, placed only by story time).
 *
 * @param {Record<string, unknown>} eventDoc
 * @param {ReadonlyArray<{ scene_id: string, arrival: string | null, departure: string | null, visitNumber: number }>} visits
 * @returns {EventOccurrence[] | null}
 */
export function locateEventOnRoute(eventDoc, visits) {
  const untold = asNonEmptyString(eventDoc.untold);
  const transitions = stringRows(eventDoc.on_transitions);
  if (untold === 'backstory') {
    return [{ visitIndex: -1, visitNumber: null, sceneId: null, tellingPosition: null, placement: 'backstory' }];
  }
  if (untold === 'off_screen') {
    if (transitions.length === 0) {
      return null;
    }
    /** @type {EventOccurrence[]} */
    const placed = [];
    visits.forEach((visit, visitIndex) => {
      if (visit.departure !== null && transitions.includes(visit.departure)) {
        placed.push({ visitIndex, visitNumber: visit.visitNumber, sceneId: visit.scene_id, tellingPosition: null, placement: 'off_screen' });
      }
    });
    return placed;
  }
  const occursIn = asNonEmptyString(eventDoc.occurs_in);
  if (occursIn === undefined) {
    return [];
  }
  const position = Number.isInteger(eventDoc.telling_position) && /** @type {number} */ (eventDoc.telling_position) >= 1
    ? /** @type {number} */ (eventDoc.telling_position)
    : null;
  /** @type {EventOccurrence[]} */
  const told = [];
  visits.forEach((visit, visitIndex) => {
    if (visit.scene_id !== occursIn) {
      return;
    }
    if (transitions.length > 0 && !transitions.some((id) => id === visit.arrival || id === visit.departure)) {
      return;
    }
    told.push({ visitIndex, visitNumber: visit.visitNumber, sceneId: visit.scene_id, tellingPosition: position, placement: 'told' });
  });
  return told;
}

/**
 * Compare two placed occurrences in telling order: `earlier`, `later`, or `unproven` when both
 * are told in one visit without telling positions to order them.
 *
 * @param {EventOccurrence} left
 * @param {EventOccurrence} right
 * @returns {'earlier' | 'later' | 'unproven'}
 */
function compareTelling(left, right) {
  if (left.visitIndex !== right.visitIndex) {
    return left.visitIndex < right.visitIndex ? 'earlier' : 'later';
  }
  const leftAfter = left.placement === 'off_screen';
  const rightAfter = right.placement === 'off_screen';
  if (leftAfter !== rightAfter) {
    return leftAfter ? 'later' : 'earlier';
  }
  if (leftAfter && rightAfter) {
    return 'unproven';
  }
  if (left.tellingPosition !== null && right.tellingPosition !== null) {
    if (left.tellingPosition < right.tellingPosition) {
      return 'earlier';
    }
    if (left.tellingPosition > right.tellingPosition) {
      return 'later';
    }
  }
  return 'unproven';
}

/**
 * For each event, the events that authored story-time links place earlier: `before`,
 * `requires_events` and `recounts_events`, followed transitively.
 *
 * @param {Map<string, Record<string, unknown>>} eventsById
 */
function buildStoryTimePredecessors(eventsById) {
  /** @type {Map<string, Set<string>>} */
  const direct = new Map();
  /**
   * @param {string} earlier
   * @param {string} later
   */
  const link = (earlier, later) => {
    let set = direct.get(later);
    if (!set) {
      set = new Set();
      direct.set(later, set);
    }
    set.add(earlier);
  };
  for (const [eventId, eventDoc] of eventsById.entries()) {
    for (const target of stringRows(eventDoc.before)) {
      link(eventId, target);
    }
    for (const required of readValidEventDependencyRefs(eventDoc.requires_events)) {
      link(required, eventId);
    }
    for (const recounted of stringRows(eventDoc.recounts_events)) {
      link(recounted, eventId);
    }
  }
  /** @type {Map<string, Set<string>>} */
  const closure = new Map();
  /**
   * @param {string} eventId
   */
  const earlierThan = (eventId) => {
    const cached = closure.get(eventId);
    if (cached) {
      return cached;
    }
    const result = new Set();
    const stack = [...(direct.get(eventId) ?? [])];
    while (stack.length > 0) {
      const current = /** @type {string} */ (stack.pop());
      if (result.has(current) || current === eventId) {
        continue;
      }
      result.add(current);
      stack.push(...(direct.get(current) ?? []));
    }
    closure.set(eventId, result);
    return result;
  };
  return earlierThan;
}

/**
 * Who learns which story fact on a delivered route, and whether each event that requires a
 * fact known finds it known in time (`fact_not_known_before_need`, warning, with reason
 * `unrevealed_on_route`, `revealed_later` or `order_in_scene_unproven`).
 *
 * The audience learns a fact at the told occurrence of an event that reveals it to the audience,
 * ordered inside one visit by `telling_position`. A character learns it when the revealing event
 * occurs: at its visit if told, before the first visit if it is backstory, after the visit that
 * takes a listed transition if it happens off screen. A character also knows a fact that an event
 * on the route reveals to it when authored story-time links place that event earlier than the
 * event that needs it. An event's own revelations never satisfy its own requirements.
 *
 * @param {readonly unknown[] | undefined} facts
 * @param {readonly unknown[] | undefined} events
 * @param {readonly unknown[] | undefined} visits
 * @param {any} [routeContext]
 */
export function evaluateStoryKnowledge(facts, events, visits, routeContext = {}) {
  const ctx = isRecord(routeContext) ? routeContext : {};
  const file = asNonEmptyString(ctx.storyworldFile) ?? 'knowledge/storyworld.yaml';
  const pointerLabel = asNonEmptyString(ctx.storyworldPointerLabel) ?? 'knowledge.storyworld';
  const deliveryId = asNonEmptyString(ctx.deliveryId) ?? asNonEmptyString(ctx.pathId) ?? null;
  const factRows = rows(facts).filter(isRecord);
  if (factRows.length === 0) {
    return { proven: ctx.proven !== false, delivery_id: deliveryId, learnings: [], by_visit: [], requirements: [], findings: [] };
  }
  if (ctx.proven === false) {
    return { proven: false, delivery_id: deliveryId, learnings: [], by_visit: [], requirements: [], findings: [] };
  }

  const routeVisits = normalizeRouteVisits(visits);
  /** @type {Map<string, Record<string, unknown>>} */
  const factsById = new Map();
  for (const fact of factRows) {
    const factId = asNonEmptyString(fact.id);
    if (factId !== undefined && !factsById.has(factId)) {
      factsById.set(factId, fact);
    }
  }
  /** @type {Map<string, Record<string, unknown>>} */
  const eventsById = new Map();
  /** @type {Map<string, number>} */
  const eventIndexById = new Map();
  rows(events).forEach((raw, index) => {
    if (!isRecord(raw)) {
      return;
    }
    const eventId = asNonEmptyString(raw.id);
    if (eventId !== undefined && !eventsById.has(eventId)) {
      eventsById.set(eventId, raw);
      eventIndexById.set(eventId, index);
    }
  });
  /** @type {Map<string, EventOccurrence[] | null>} */
  const occurrencesById = new Map();
  for (const [eventId, eventDoc] of eventsById.entries()) {
    occurrencesById.set(eventId, locateEventOnRoute(eventDoc, routeVisits));
  }
  const earlierThan = buildStoryTimePredecessors(eventsById);

  /** @type {Array<{ factId: string, learner: string, eventId: string }>} */
  const reveals = [];
  for (const [eventId, eventDoc] of eventsById.entries()) {
    for (const entry of rows(eventDoc.reveals_facts)) {
      if (!isRecord(entry)) {
        continue;
      }
      const factId = asNonEmptyString(entry.fact_ref);
      if (factId === undefined || !factsById.has(factId)) {
        continue;
      }
      if (entry.audience === true && eventDoc.untold === undefined) {
        reveals.push({ factId, learner: 'audience', eventId });
      }
      for (const characterId of stringRows(entry.character_refs)) {
        reveals.push({ factId, learner: characterId, eventId });
      }
    }
  }

  /**
   * @param {string} factId
   * @param {string} learner
   */
  const knownFromStart = (factId, learner) => {
    const fact = factsById.get(factId);
    const start = isRecord(fact?.known_from_start) ? fact.known_from_start : undefined;
    if (start === undefined) {
      return false;
    }
    if (learner === 'audience') {
      return start.audience === true;
    }
    return stringRows(start.character_refs).includes(learner);
  };

  /** @type {any[]} */
  const learnings = [];
  for (const [factId] of factsById.entries()) {
    const fact = factsById.get(factId);
    const start = isRecord(fact?.known_from_start) ? fact.known_from_start : undefined;
    if (start?.audience === true) {
      learnings.push({ fact_id: factId, learner: 'audience', event_id: null, visit: null, how: 'from_start' });
    }
    for (const characterId of stringRows(start?.character_refs)) {
      learnings.push({ fact_id: factId, learner: characterId, event_id: null, visit: null, how: 'from_start' });
    }
  }
  for (const reveal of reveals) {
    const occurrences = occurrencesById.get(reveal.eventId);
    if (occurrences === null || occurrences === undefined) {
      learnings.push({ fact_id: reveal.factId, learner: reveal.learner, event_id: reveal.eventId, visit: null, how: 'off_screen_unplaced' });
      continue;
    }
    for (const occurrence of occurrences) {
      learnings.push({
        fact_id: reveal.factId,
        learner: reveal.learner,
        event_id: reveal.eventId,
        visit: occurrence.visitNumber,
        how: occurrence.placement === 'told' ? 'telling' : occurrence.placement,
      });
    }
  }

  /** @type {any[]} */
  const byVisit = [];
  routeVisits.forEach((visit, visitIndex) => {
    /** @type {Set<string>} */
    const audience = new Set();
    /** @type {Map<string, Set<string>>} */
    const characters = new Map();
    for (const learning of learnings) {
      const placedIndex = learning.how === 'from_start' || learning.how === 'backstory'
        ? -1
        : (learning.visit === null ? null : learning.visit - 1);
      if (placedIndex === null || placedIndex > visitIndex) {
        continue;
      }
      if (learning.how === 'off_screen' && placedIndex === visitIndex) {
        continue;
      }
      if (learning.learner === 'audience') {
        audience.add(learning.fact_id);
        continue;
      }
      let known = characters.get(learning.learner);
      if (!known) {
        known = new Set();
        characters.set(learning.learner, known);
      }
      known.add(learning.fact_id);
    }
    byVisit.push({
      visit: visit.visitNumber,
      scene_id: visit.scene_id,
      audience: [...audience].sort(),
      characters: Object.fromEntries([...characters.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([id, set]) => [id, [...set].sort()])),
    });
  });

  /** @type {any[]} */
  const requirements = [];
  /** @type {any[]} */
  const findings = [];
  for (const [eventId, eventDoc] of eventsById.entries()) {
    const eventIndex = eventIndexById.get(eventId) ?? 0;
    const needOccurrences = occurrencesById.get(eventId);
    rows(eventDoc.requires_known_facts).forEach((entry, entryIndex) => {
      if (!isRecord(entry)) {
        return;
      }
      const factId = asNonEmptyString(entry.fact_ref);
      if (factId === undefined || !factsById.has(factId)) {
        return;
      }
      const learners = [
        ...(entry.audience === true ? ['audience'] : []),
        ...stringRows(entry.character_refs),
      ];
      const path = `story_events[${eventIndex}].requires_known_facts[${entryIndex}]`;
      if (needOccurrences === null || needOccurrences === undefined) {
        for (const learner of learners) {
          requirements.push({ event_id: eventId, fact_id: factId, learner, visit: null, status: 'skipped', reason: 'untold_unplaced', witness_visits: [] });
        }
        return;
      }
      for (const need of needOccurrences) {
        for (const learner of learners) {
          const evaluation = evaluateOneRequirement({ eventId, factId, learner, need, reveals, occurrencesById, earlierThan, knownFromStart });
          requirements.push({
            event_id: eventId,
            fact_id: factId,
            learner,
            visit: need.visitNumber,
            scene_id: need.sceneId,
            status: evaluation.status,
            ...(evaluation.reason !== undefined ? { reason: evaluation.reason } : {}),
            ...(evaluation.how !== undefined ? { how: evaluation.how } : {}),
            witness_visits: evaluation.witnessVisits,
          });
          if (evaluation.status === 'satisfied') {
            continue;
          }
          const learnerText = learner === 'audience' ? 'the audience' : learner;
          const where = need.visitNumber !== null ? ` at visit ${need.visitNumber} (${need.sceneId})` : ' before the first scene';
          const why = evaluation.reason === 'unrevealed_on_route'
            ? 'no event on this route reveals it'
            : (evaluation.reason === 'revealed_later'
              ? `it is revealed only later on this route (visit ${evaluation.witnessVisits.join(', ')}), with no story-time link placing that earlier`
              : 'the revealing event shares the visit without telling positions to order the two');
          findings.push({
            layer: 'storyworld',
            code: 'fact_not_known_before_need',
            severity: 'warning',
            file,
            path,
            pointerLabel,
            section: 'warnings',
            reason: evaluation.reason,
            ...(need.visitNumber !== null ? { witness_visit: need.visitNumber } : {}),
            ...(deliveryId !== null ? { delivery_id: deliveryId } : {}),
            message: `Event '${eventId}'${where} needs ${learnerText} to know story fact '${factId}', but ${why}${deliveryId !== null ? ` in ${deliveryId}` : ''}`,
          });
        }
      }
    });
  }

  return { proven: true, delivery_id: deliveryId, learnings, by_visit: byVisit, requirements, findings };
}

/**
 * @param {{
 *   eventId: string,
 *   factId: string,
 *   learner: string,
 *   need: EventOccurrence,
 *   reveals: ReadonlyArray<{ factId: string, learner: string, eventId: string }>,
 *   occurrencesById: Map<string, EventOccurrence[] | null>,
 *   earlierThan: (eventId: string) => Set<string>,
 *   knownFromStart: (factId: string, learner: string) => boolean,
 * }} input
 * @returns {{ status: 'satisfied' | 'violation', reason?: 'unrevealed_on_route' | 'revealed_later' | 'order_in_scene_unproven', how?: string, witnessVisits: number[] }}
 */
function evaluateOneRequirement(input) {
  const { eventId, factId, learner, need, reveals, occurrencesById, earlierThan, knownFromStart } = input;
  if (knownFromStart(factId, learner)) {
    return { status: 'satisfied', how: 'from_start', witnessVisits: [] };
  }
  const candidates = reveals.filter((reveal) => reveal.factId === factId && reveal.learner === learner && reveal.eventId !== eventId);
  let sameVisitUnproven = false;
  /** @type {number[]} */
  const laterVisits = [];
  let onRoute = false;
  for (const reveal of candidates) {
    const occurrences = occurrencesById.get(reveal.eventId);
    const storyEarlier = learner !== 'audience' && earlierThan(eventId).has(reveal.eventId);
    if (occurrences === null || occurrences === undefined) {
      onRoute = true;
      if (storyEarlier) {
        return { status: 'satisfied', how: 'story_time', witnessVisits: [] };
      }
      continue;
    }
    for (const occurrence of occurrences) {
      onRoute = true;
      const order = compareTelling(occurrence, need);
      if (order === 'earlier') {
        return { status: 'satisfied', how: 'telling', witnessVisits: occurrence.visitNumber !== null ? [occurrence.visitNumber] : [] };
      }
      if (storyEarlier) {
        return { status: 'satisfied', how: 'story_time', witnessVisits: occurrence.visitNumber !== null ? [occurrence.visitNumber] : [] };
      }
      if (order === 'unproven') {
        sameVisitUnproven = true;
        continue;
      }
      if (occurrence.visitNumber !== null) {
        laterVisits.push(occurrence.visitNumber);
      }
    }
  }
  if (sameVisitUnproven) {
    return { status: 'violation', reason: 'order_in_scene_unproven', witnessVisits: need.visitNumber !== null ? [need.visitNumber] : [] };
  }
  if (onRoute) {
    return { status: 'violation', reason: 'revealed_later', witnessVisits: [...new Set(laterVisits)].sort((a, b) => a - b) };
  }
  return { status: 'violation', reason: 'unrevealed_on_route', witnessVisits: [] };
}
