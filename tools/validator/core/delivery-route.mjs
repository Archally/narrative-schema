// SPDX-License-Identifier: Apache-2.0
// @ts-check

/** @param {unknown} value @returns {value is Record<string, unknown>} */
function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * @param {Record<string, unknown>} graph
 * @param {Record<string, unknown> | undefined} screenplay
 */
export function createDeliveryGraph(graph, screenplay) {
  const transitions = (Array.isArray(graph.transitions) ? graph.transitions : []).filter(isRecord);
  const endings = (Array.isArray(graph.endings) ? graph.endings : []).filter(isRecord);
  const screenplayScenes = (Array.isArray(screenplay?.scenes) ? screenplay.scenes : []).filter(isRecord);
  const segmentsByScene = new Map(screenplayScenes.map((scene) => [
    scene.scene_ref,
    (Array.isArray(scene.segments) ? scene.segments : []).filter(isRecord).map((segment) => segment.id),
  ]));
  const initial = new Map(Object.entries(isRecord(graph.state) ? graph.state : {}).map(([key, spec]) =>
    [key, isRecord(spec) ? spec.initial : undefined],
  ));

  return {
    transitions,
    initial,
    /**
     * @param {unknown} scene
     * @param {unknown} entrySegment
     * @param {unknown} departureSegment
     */
    playedSegments(scene, entrySegment, departureSegment) {
      const segments = segmentsByScene.get(scene) ?? [];
      const start = Math.max(segments.indexOf(entrySegment), 0);
      const end = segments.indexOf(departureSegment);
      return segments.slice(start, end >= start ? end + 1 : segments.length);
    },
    /**
     * @param {unknown} scene
     * @param {unknown} entrySegment
     * @param {Map<string, unknown>} state
     */
    moves(scene, entrySegment, state) {
      if (endings.some((ending) => ending.scene_id === scene)) {
        return [];
      }
      const outgoing = transitions.filter((move) => move.from === scene);
      const choices = outgoing.filter((move) => move.kind === 'choice' &&
        Object.entries(isRecord(move.when) ? move.when : {}).every(([key, value]) => state.has(key) && state.get(key) === value));
      const segments = segmentsByScene.get(scene) ?? [];
      const start = segments.indexOf(entrySegment);
      for (const segment of segments.slice(Math.max(start, 0))) {
        const anchored = choices.filter((move) => move.from_segment === segment);
        if (anchored.length > 0) {
          return anchored;
        }
      }
      const unanchored = choices.filter((move) => !segments.includes(move.from_segment));
      if (unanchored.length > 0) {
        return unanchored;
      }
      const fallback = outgoing.find((move) => move.kind === 'default' && move.when === undefined);
      return fallback ? [fallback] : [];
    },
  };
}

/**
 * @param {Map<string, unknown>} state
 * @param {unknown} effects
 */
export function applyDeliveryEffects(state, effects) {
  return new Map([...state, ...Object.entries(isRecord(effects) ? effects : {})]);
}

/**
 * @param {Record<string, unknown> | undefined} scenesDoc
 * @param {unknown} pathId
 * @param {{ screenplay?: Record<string, unknown> | undefined, includeSegments?: boolean }} [replay]
 */
export function declaredPathVisits(scenesDoc, pathId, replay) {
  const graph = scenesDoc?.graph;
  if (!isRecord(graph)) return null;
  if (typeof graph.entry !== 'string') return null;
  if (typeof pathId !== 'string') return null;
  const paths = Array.isArray(graph.paths) ? graph.paths : [];
  const path = paths.find((candidate) => isRecord(candidate) && candidate.id === pathId);
  if (!isRecord(path)) return null;
  if (!Array.isArray(path.transitions)) return null;
  const engine = createDeliveryGraph(graph, replay?.screenplay);
  let state = engine.initial;
  /** @type {unknown} */
  let entrySegment;
  /** @type {Array<{ scene_id: string, arrival: string | null, departure: string | null, visitNumber: number, entry_segment?: unknown, played_segments?: unknown[] }>} */
  const visits = [{ scene_id: graph.entry, arrival: null, departure: null, visitNumber: 1 }];
  for (const transitionId of path.transitions) {
    const visit = visits[visits.length - 1];
    const available = replay ? engine.moves(visit.scene_id, entrySegment, state) : engine.transitions;
    const move = available.find((transition) => transition.id === transitionId);
    if (!move) return replay ? null : visits;
    if (typeof move.id !== 'string') return replay ? null : visits;
    if (typeof move.to !== 'string') return replay ? null : visits;
    visit.departure = move.id;
    if (replay?.includeSegments) {
      visit.entry_segment = entrySegment;
      visit.played_segments = engine.playedSegments(visit.scene_id, entrySegment, move.from_segment);
    }
    visits.push({ scene_id: move.to, arrival: move.id, departure: null, visitNumber: visits.length + 1 });
    state = applyDeliveryEffects(state, move.effects);
    entrySegment = move.to_segment;
  }
  if (replay?.includeSegments) {
    const finalVisit = visits[visits.length - 1];
    const available = engine.moves(finalVisit.scene_id, entrySegment, state);
    finalVisit.entry_segment = entrySegment;
    finalVisit.played_segments = engine.playedSegments(finalVisit.scene_id, entrySegment, available[0]?.from_segment);
  }
  return visits;
}

/**
 * Build a one-time transition index for connected path walks across a scenes document.
 *
 * @param {Record<string, unknown> | undefined} scenesDoc
 * @returns {{ entry: string, transitionsById: Map<string, Record<string, unknown>> } | null}
 */
export function indexConnectedTransitions(scenesDoc) {
  const graph = scenesDoc?.graph;
  if (!isRecord(graph) || typeof graph.entry !== 'string') return null;
  /** @type {Map<string, Record<string, unknown>>} */
  const transitionsById = new Map();
  for (const transition of Array.isArray(graph.transitions) ? graph.transitions : []) {
    if (isRecord(transition) && typeof transition.id === 'string' && !transitionsById.has(transition.id)) {
      transitionsById.set(transition.id, transition);
    }
  }
  return { entry: graph.entry, transitionsById };
}

/**
 * Walk one path record against a prebuilt transition index without inspecting story state.
 * A self-loop leaves the prior visit and sets arrival to null on the next.
 *
 * @param {string} entry
 * @param {unknown} path
 * @param {ReadonlyMap<string, Record<string, unknown>>} transitionsById
 * @returns {Array<{ visit: number, sceneId: string, arrival: string | null, departure: string | null }> | null}
 */
export function walkConnectedPath(entry, path, transitionsById) {
  if (!isRecord(path) || !Array.isArray(path.transitions)) return null;
  /** @type {Array<{ visit: number, sceneId: string, arrival: string | null, departure: string | null }>} */
  const visits = [{ visit: 1, sceneId: entry, arrival: null, departure: null }];
  for (const transitionId of path.transitions) {
    if (typeof transitionId !== 'string') return null;
    const prev = visits[visits.length - 1];
    const move = transitionsById.get(transitionId);
    if (!move || move.from !== prev.sceneId || typeof move.to !== 'string') return null;
    prev.departure = /** @type {string} */ (move.id);
    visits.push({
      visit: visits.length + 1,
      sceneId: move.to,
      arrival: move.to === prev.sceneId ? null : /** @type {string} */ (move.id),
      departure: null,
    });
  }
  return visits;
}

/**
 * Follow a declared path strictly by transition connectivity (from/to) without inspecting story
 * state or screenplay segments. Returns null if the graph, path, or any transition does not
 * connect cleanly. A self-loop leaves the prior visit and sets arrival to null on the next.
 *
 * @param {Record<string, unknown> | undefined} scenesDoc
 * @param {unknown} pathId
 * @returns {Array<{ visit: number, sceneId: string, arrival: string | null, departure: string | null }> | null}
 */
export function connectedPathVisits(scenesDoc, pathId) {
  const index = indexConnectedTransitions(scenesDoc);
  if (!index || typeof pathId !== 'string') return null;
  const graph = /** @type {Record<string, unknown>} */ (scenesDoc?.graph);
  const paths = Array.isArray(graph.paths) ? graph.paths : [];
  const path = paths.find((candidate) => isRecord(candidate) && candidate.id === pathId);
  return walkConnectedPath(index.entry, path, index.transitionsById);
}

/** @param {Record<string, unknown>[]} scenes */
export function orderDeliveryScenes(scenes) {
  const byId = new Map(scenes.map((scene) => [scene.id, scene]));
  const first = scenes.find((scene) => !isRecord(scene.sequence) || !byId.has(scene.sequence.prev));
  const ordered = new Set();
  /** @type {Record<string, unknown> | undefined} */
  let scene = first ?? scenes[0];
  while (scene && !ordered.has(scene.id)) {
    ordered.add(scene.id);
    scene = isRecord(scene.sequence) ? byId.get(scene.sequence.next) : undefined;
  }
  return [...new Set([...ordered, ...byId.keys()])].filter((id) => typeof id === 'string');
}
