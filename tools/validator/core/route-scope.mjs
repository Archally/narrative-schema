// @ts-check
// Route-scoped presence: an appearance may hold on every visit of its scene, or only on the
// visits that take one of its named transitions. Shared by the validator and the analyses that
// read presence, so every consumer applies one rule.

/** @param {unknown} value @returns {value is Record<string, unknown>} */
const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/** Presence values from strongest to weakest. */
export const presenceOrder = ['on_screen', 'heard', 'in_story_off_stage', 'mentioned'];

/**
 * The strongest of the given presence values, or null when none is a known value.
 * @param {readonly unknown[]} values
 * @returns {string | null}
 */
export function strongestPresence(values) {
  for (const presence of presenceOrder) {
    if (values.includes(presence)) {
      return presence;
    }
  }
  return null;
}

/**
 * The transitions an appearance is scoped to, or null for an entry that holds on every visit.
 * @param {unknown} appearance
 * @returns {string[] | null}
 */
export function appearanceTransitions(appearance) {
  if (!isRecord(appearance) || !Object.hasOwn(appearance, 'on_transitions')) {
    return null;
  }
  const list = Array.isArray(appearance.on_transitions) ? appearance.on_transitions : [];
  return list.filter((item) => typeof item === 'string' && item.length > 0);
}

/**
 * Whether an appearance holds on a visit entered by `arrival` and left by `departure`. An entry
 * without transitions holds on every visit; a scoped entry holds when it names either move.
 * @param {unknown} appearance
 * @param {string | null | undefined} arrival
 * @param {string | null | undefined} departure
 * @returns {boolean}
 */
export function appearanceHolds(appearance, arrival, departure) {
  const transitions = appearanceTransitions(appearance);
  if (transitions === null) {
    return true;
  }
  return transitions.some((id) => id === arrival || id === departure);
}

/**
 * Check the appearance entries of one character: each scene reference, at most one entry without transitions per
 * scene, a transition named by at most one entry of a scene, a story graph for any scoped entry,
 * and each named transition entering or leaving the entry's scene.
 *
 * @param {Record<string, unknown>} character
 * @param {number} characterIndex
 * @param {{
 *   hasGraph: boolean,
 *   transitions: ReadonlyMap<string, Record<string, unknown>>,
 *   checkRef: (target: unknown, kind: string, path: string) => string | null,
 *   issue: (code: string, path: string, message: string) => void,
 * }} context
 */
export function checkAppearanceEntries(character, characterIndex, context) {
  const characterId = typeof character.id === 'string' && character.id.length > 0 ? character.id : '?';
  /** @type {Set<string>} */
  const wholeSceneEntries = new Set();
  /** @type {Map<string, Set<string>>} */
  const scopedTransitionsByScene = new Map();
  const appearances = Array.isArray(character.appearances) ? character.appearances : [];
  appearances.forEach((appearance, appearanceIndex) => {
    if (!isRecord(appearance)) {
      return;
    }
    const basePath = `characters[${characterIndex}].appearances[${appearanceIndex}]`;
    context.checkRef(appearance.scene, 'scene', `${basePath}.scene`);
    const sceneRef = typeof appearance.scene === 'string' && appearance.scene.length > 0 ? appearance.scene : null;
    const transitions = appearanceTransitions(appearance);
    if (transitions === null) {
      if (sceneRef === null) {
        return;
      }
      if (wholeSceneEntries.has(sceneRef)) {
        context.issue(
          'storyworld_duplicate_appearance_scene',
          `${basePath}.scene`,
          `character '${characterId}' declares scene '${sceneRef}' more than once in appearances`,
        );
        return;
      }
      wholeSceneEntries.add(sceneRef);
      return;
    }
    if (!context.hasGraph) {
      context.issue(
        'storyworld_appearance_on_transitions_requires_graph',
        `${basePath}.on_transitions`,
        `character '${characterId}' scopes an appearance in '${sceneRef ?? '?'}' to transitions without orchestration.scenes.graph`,
      );
      return;
    }
    const rawList = Array.isArray(appearance.on_transitions) ? appearance.on_transitions : [];
    rawList.forEach((rawTransition, transitionIndex) => {
      const transitionPath = `${basePath}.on_transitions[${transitionIndex}]`;
      const transitionId = context.checkRef(rawTransition, 'transition', transitionPath);
      if (transitionId === null || sceneRef === null) {
        return;
      }
      const transition = context.transitions.get(transitionId);
      if (transition && transition.from !== sceneRef && transition.to !== sceneRef) {
        context.issue(
          'storyworld_appearance_detached_transition',
          transitionPath,
          `character '${characterId}' scopes an appearance in '${sceneRef}' to transition '${transitionId}' (${String(transition.from ?? '?')} -> ${String(transition.to ?? '?')}), which neither enters nor leaves '${sceneRef}'`,
        );
        return;
      }
      let named = scopedTransitionsByScene.get(sceneRef);
      if (!named) {
        named = new Set();
        scopedTransitionsByScene.set(sceneRef, named);
      }
      if (named.has(transitionId)) {
        context.issue(
          'storyworld_duplicate_appearance_transition',
          transitionPath,
          `character '${characterId}' names transition '${transitionId}' in more than one appearance of '${sceneRef}'`,
        );
        return;
      }
      named.add(transitionId);
    });
  });
}
