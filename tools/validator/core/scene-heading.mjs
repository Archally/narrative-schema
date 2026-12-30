// @ts-check
/**
 * Scene headings and per-language character wording.
 *
 * A screenplay scene's primary heading takes its location from the screenplay setting, and its
 * place and time from the screenplay setting first and from the scene second, each field on its
 * own. A route setting states its own place and time and takes nothing from the scene.
 *
 * Each script may word a character's age, pronouns and grammatical agreement. Each language is
 * read on its own: no fact is taken from another language's script.
 */

/** @typedef {Record<string, unknown>} Row */

/** @param {unknown} value @returns {value is Row} */
const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/** @param {unknown} value @returns {string | null} */
const text = (value) => (typeof value === 'string' && value.length > 0 ? value : null);

/** @param {unknown} value @returns {Row[]} */
const rows = (value) => (Array.isArray(value) ? value.filter(isRecord) : []);

/** The wording facts a script may state for a character. */
export const CHARACTER_WORDING_FACTS = /** @type {const} */ (['age_text', 'pronouns', 'grammatical_agreement']);

/**
 * The facts every language words when one does. Pronouns and grammatical agreement belong to
 * one language's grammar: English has no agreement of inflected words, and a Polish text may
 * use none of its pronouns, so their absence in another language is not a missing translation.
 */
export const TRANSLATED_WORDING_FACTS = /** @type {const} */ (['age_text']);

/**
 * The effective primary heading of a screenplay scene.
 *
 * @param {unknown} setting the screenplay entry's `setting`
 * @param {unknown} scene the scene's row in the scenes document
 * @returns {{
 *   place: string | null,
 *   place_source: 'setting' | 'scene' | null,
 *   location_ref: string | null,
 *   time: string | null,
 *   time_source: 'setting' | 'scene' | null,
 * }}
 */
export function resolvePrimaryHeading(setting, scene) {
  const own = isRecord(setting) ? setting : {};
  const sceneRow = isRecord(scene) ? scene : {};
  const ownPlace = text(own.place);
  const scenePlace = text(sceneRow.place);
  const ownTime = text(own.time);
  const sceneTime = text(sceneRow.time);
  return {
    place: ownPlace ?? scenePlace,
    place_source: ownPlace !== null ? 'setting' : (scenePlace !== null ? 'scene' : null),
    location_ref: text(own.location_ref),
    time: ownTime ?? sceneTime,
    time_source: ownTime !== null ? 'setting' : (sceneTime !== null ? 'scene' : null),
  };
}

/**
 * The first row of each scene ID in a scenes document.
 *
 * @param {unknown} scenesDoc
 * @returns {Map<string, Row>}
 */
export function indexSceneRows(scenesDoc) {
  /** @type {Map<string, Row>} */
  const byId = new Map();
  for (const scene of rows(isRecord(scenesDoc) ? scenesDoc.scenes : undefined)) {
    const id = text(scene.id);
    if (id !== null && !byId.has(id)) {
      byId.set(id, scene);
    }
  }
  return byId;
}

/** @param {Row} entry @returns {boolean} */
function hasBlocks(entry) {
  if (rows(entry.blocks).length > 0) {
    return true;
  }
  return rows(entry.segments).some((segment) => rows(segment.blocks).length > 0);
}

/**
 * Report each screenplay scene with blocks whose setting states no place while its scene states
 * none either, so its heading cannot print a place.
 *
 * @param {unknown} screenplayDoc
 * @param {unknown} scenesDoc
 * @param {(path: string, message: string) => void} issue
 */
export function checkHeadingPlaces(screenplayDoc, scenesDoc, issue) {
  if (!isRecord(screenplayDoc)) {
    return;
  }
  const scenes = indexSceneRows(scenesDoc);
  const entries = Array.isArray(screenplayDoc.scenes) ? screenplayDoc.scenes : [];
  entries.forEach((entry, index) => {
    if (!isRecord(entry) || !isRecord(entry.setting) || !hasBlocks(entry)) {
      return;
    }
    const sceneId = text(entry.scene_ref);
    const heading = resolvePrimaryHeading(entry.setting, sceneId === null ? undefined : scenes.get(sceneId));
    if (heading.place !== null) {
      return;
    }
    issue(
      `scenes[${index}].setting`,
      `${sceneId ?? '?'} has blocks, but neither its screenplay setting nor its scene states a place, so its heading cannot print one.`,
    );
  });
}

/**
 * @typedef {{
 *   label: string,
 *   file: string,
 *   language: string | undefined,
 *   doc: Record<string, unknown>,
 * }} WordingScript
 */

/**
 * @typedef {{
 *   layer: 'duplicate' | 'reference',
 *   code: string,
 *   severity: 'error' | 'info',
 *   file: string,
 *   path: string,
 *   pointerLabel: string,
 *   section: 'cross' | 'info',
 *   message: string,
 * }} WordingFinding
 */

/**
 * Validate `script.character_wording`: at most one entry per character in each script, and an
 * informational note where another language words a character's age and this one does not.
 *
 * @param {readonly WordingScript[]} scripts
 * @returns {WordingFinding[]}
 * @param {(label: string, file: string, path: string) => string} [authoredAddress]
 */
export function checkCharacterWording(scripts, authoredAddress = undefined) {
  /** @type {WordingFinding[]} */
  const findings = [];
  /** @type {Map<string, Map<string, Set<string>>>} facts stated per script label, per character */
  const statedByScript = new Map();
  /** @type {Map<string, Map<string, string>>} the first language that states each fact, per character */
  const statedAnywhere = new Map();

  for (const script of scripts) {
    /** @type {Map<string, Set<string>>} */
    const stated = new Map();
    /** @type {Map<string, string>} */
    const firstPath = new Map();
    const body = isRecord(script.doc.script) ? script.doc.script : undefined;
    (Array.isArray(body?.character_wording) ? body.character_wording : []).forEach((entry, index) => {
      if (!isRecord(entry)) {
        return;
      }
      const characterId = text(entry.character_ref);
      if (characterId === null) {
        return;
      }
      const path = `script.character_wording[${index}]`;
      const first = firstPath.get(characterId);
      if (first !== undefined) {
        findings.push({
          layer: 'duplicate',
          code: 'script_duplicate_character_wording',
          severity: 'error',
          file: script.file,
          path,
          pointerLabel: script.label,
          section: 'cross',
          message: `${script.label} words ${characterId} twice, at ${authoredAddress?.(script.label, script.file, first) ?? first} and ${authoredAddress?.(script.label, script.file, path) ?? path}.`,
        });
        return;
      }
      firstPath.set(characterId, path);
      const facts = new Set(TRANSLATED_WORDING_FACTS.filter((fact) => entry[fact] !== undefined));
      stated.set(characterId, facts);
      for (const fact of facts) {
        const anywhere = statedAnywhere.get(characterId) ?? new Map();
        if (!anywhere.has(fact)) {
          anywhere.set(fact, script.language ?? script.label);
        }
        statedAnywhere.set(characterId, anywhere);
      }
    });
    statedByScript.set(script.label, stated);
  }

  for (const script of scripts) {
    const stated = statedByScript.get(script.label) ?? new Map();
    for (const [characterId, facts] of statedAnywhere) {
      const own = stated.get(characterId) ?? new Set();
      const missing = [...facts.entries()].filter(([fact]) => !own.has(fact));
      if (missing.length === 0) {
        continue;
      }
      const from = missing.map(([fact, language]) => `${fact} (stated in ${language})`).join(', ');
      findings.push({
        layer: 'reference',
        code: 'character_wording_missing_in_language',
        severity: 'info',
        file: script.file,
        path: 'script.character_wording',
        pointerLabel: script.label,
        section: 'info',
        message: `${script.label}${script.language ? ` (${script.language})` : ''} does not word ${characterId}: ${from}.`,
      });
    }
  }

  return findings;
}
