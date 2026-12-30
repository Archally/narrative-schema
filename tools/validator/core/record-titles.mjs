// @ts-check

import { selectedVariantScenes } from './normalize-190.mjs';

const TARGET_KINDS = new Map([
  ['SC', 'scene'],
  ['CLM', 'claim'],
  ['E', 'evidence'],
  ['G', 'goal'],
  ['EVT', 'story_event'],
  ['THD', 'plot_thread'],
  ['PRM', 'dramatic_promise'],
  ['C', 'concept'],
  ['A', 'asset'],
  ['MBD', 'moodboard'],
  ['OBJ', 'story_object'],
  ['FCT', 'story_fact'],
  ['CRL', 'character_relation'],
  ['SCE', 'scenic_element'],
]);

export const OVERLAY_KINDS = new Map([
  ['SC', 'scene'],
  ['CHR', 'character'],
  ['EVT', 'story_event'],
  ['CRL', 'character_relation'],
  ['PRM', 'dramatic_promise'],
  ['LOC', 'location'],
  ['OBJ', 'story_object'],
  ['CLM', 'claim'],
  ['C', 'concept'],
  ['A', 'asset'],
  ['AQ', 'question'],
  ['SCE', 'scenic_element'],
  ['TR', 'transition'],
]);

const TRANSITION_ID_PATTERN = /^TR[0-9]{3}$/;

/**
 * @typedef {'text' | 'list' | 'nested'} OverlayFieldShape
 * @typedef {'record_overlays' | 'ending_labels'} OverlayBranch
 * @typedef {import('./wave1-checks.mjs').NarrativeRecordTextField} NarrativeRecordTextField
 * @typedef {import('./wave1-checks.mjs').NarrativeRecordListField} NarrativeRecordListField
 * @typedef {import('./wave1-checks.mjs').NarrativeRecordNestedField} NarrativeRecordNestedField
 * @typedef {{
 *   readonly prefix: string,
 *   readonly kind: string,
 *   readonly keySelectors: readonly string[],
 *   readonly requiredKeySelectors: readonly string[],
 *   readonly optionalKeySelectors: readonly string[],
 *   readonly legacy?: boolean,
 * }} OverlayFieldSpecBase
 * @typedef {OverlayFieldSpecBase & {
 *   readonly branch: 'record_overlays',
 *   readonly shape: 'text',
 *   readonly path: NarrativeRecordTextField,
 *   readonly containerPath?: undefined,
 *   readonly itemField?: undefined,
 * }} RecordTextOverlayFieldSpec
 * @typedef {OverlayFieldSpecBase & {
 *   readonly branch: 'ending_labels',
 *   readonly shape: 'text',
 *   readonly path: 'outcome_summary',
 *   readonly containerPath?: undefined,
 *   readonly itemField?: undefined,
 * }} EndingTextOverlayFieldSpec
 * @typedef {OverlayFieldSpecBase & {
 *   readonly branch: 'record_overlays',
 *   readonly shape: 'list',
 *   readonly path: NarrativeRecordListField,
 *   readonly containerPath?: undefined,
 *   readonly itemField?: undefined,
 * }} RecordListOverlayFieldSpec
 * @typedef {OverlayFieldSpecBase & {
 *   readonly branch: 'record_overlays',
 *   readonly shape: 'nested',
 *   readonly path: NarrativeRecordNestedField,
 *   readonly containerPath: 'appearances' | 'object_effects',
 *   readonly itemField: 'note',
 * }} RecordNestedOverlayFieldSpec
 * @typedef {RecordTextOverlayFieldSpec | EndingTextOverlayFieldSpec | RecordListOverlayFieldSpec | RecordNestedOverlayFieldSpec} OverlayFieldSpec
 */

/**
 * @param {string} prefix
 * @param {string} kind
 * @param {NarrativeRecordTextField} path
 * @param {{ legacy?: boolean }} [options]
 * @returns {RecordTextOverlayFieldSpec}
 */
function recordTextOverlayField(prefix, kind, path, options = {}) {
  const empty = Object.freeze([]);
  return Object.freeze({
    prefix,
    kind,
    branch: /** @type {const} */ ('record_overlays'),
    path,
    shape: /** @type {const} */ ('text'),
    keySelectors: empty,
    requiredKeySelectors: empty,
    optionalKeySelectors: empty,
    ...(options.legacy ? { legacy: true } : {}),
  });
}

/**
 * @param {string} prefix
 * @param {string} kind
 * @param {NarrativeRecordListField} path
 * @returns {RecordListOverlayFieldSpec}
 */
function recordListOverlayField(prefix, kind, path) {
  const empty = Object.freeze([]);
  return Object.freeze({
    prefix,
    kind,
    branch: /** @type {const} */ ('record_overlays'),
    path,
    shape: /** @type {const} */ ('list'),
    keySelectors: empty,
    requiredKeySelectors: empty,
    optionalKeySelectors: empty,
  });
}

/**
 * @param {string} prefix
 * @param {string} kind
 * @param {NarrativeRecordNestedField} path
 * @param {{
 *   containerPath: 'appearances' | 'object_effects',
 *   itemField: 'note',
 *   requiredKeySelectors: readonly string[],
 *   optionalKeySelectors: readonly string[],
 * }} options
 * @returns {RecordNestedOverlayFieldSpec}
 */
function recordNestedOverlayField(prefix, kind, path, options) {
  const requiredKeySelectors = Object.freeze([...options.requiredKeySelectors]);
  const optionalKeySelectors = Object.freeze([...options.optionalKeySelectors]);
  const keySelectors = Object.freeze([...requiredKeySelectors, ...optionalKeySelectors]);
  return Object.freeze({
    prefix,
    kind,
    branch: /** @type {const} */ ('record_overlays'),
    path,
    shape: /** @type {const} */ ('nested'),
    containerPath: options.containerPath,
    itemField: options.itemField,
    keySelectors,
    requiredKeySelectors,
    optionalKeySelectors,
  });
}

/**
 * @param {'outcome_summary'} path
 * @param {readonly string[]} requiredKeySelectors
 * @returns {EndingTextOverlayFieldSpec}
 */
function endingTextOverlayField(path, requiredKeySelectors) {
  const required = Object.freeze([...requiredKeySelectors]);
  const optional = Object.freeze([]);
  return Object.freeze({
    prefix: 'ending',
    kind: 'ending',
    branch: /** @type {const} */ ('ending_labels'),
    path,
    shape: /** @type {const} */ ('text'),
    keySelectors: required,
    requiredKeySelectors: required,
    optionalKeySelectors: optional,
  });
}

/** Legacy 1.8.2-1.8.5 record_overlays fields kept distinct from the 34 approved 1.8.6 fields. */
/** @type {readonly OverlayFieldSpec[]} */
export const LEGACY_OVERLAY_FIELDS = Object.freeze([
  recordTextOverlayField('SC', 'scene', 'idea', { legacy: true }),
  recordTextOverlayField('CHR', 'character', 'summary', { legacy: true }),
  recordTextOverlayField('EVT', 'story_event', 'summary', { legacy: true }),
]);

/** Single authoritative inventory of the 37 approved reader-facing prose overlay fields (36 record paths + ending outcome_summary). */
/** @type {readonly OverlayFieldSpec[]} */
export const OVERLAY_FIELDS = Object.freeze([
  recordTextOverlayField('SC', 'scene', 'tension_basis'),
  recordTextOverlayField('CHR', 'character', 'character_archetype'),
  recordListOverlayField('CHR', 'character', 'traits'),
  recordListOverlayField('CHR', 'character', 'stated_goals'),
  recordListOverlayField('CHR', 'character', 'hidden_goals'),
  recordTextOverlayField('CHR', 'character', 'stakes'),
  recordTextOverlayField('CHR', 'character', 'flaw'),
  recordTextOverlayField('CHR', 'character', 'vulnerability'),
  recordTextOverlayField('CHR', 'character', 'arc.start_state'),
  recordTextOverlayField('CHR', 'character', 'arc.end_state'),
  recordTextOverlayField('CHR', 'character', 'steadfast.state'),
  recordNestedOverlayField('CHR', 'character', 'appearances[].note', {
    containerPath: 'appearances',
    itemField: 'note',
    requiredKeySelectors: ['scene'],
    optionalKeySelectors: ['on_transitions'],
  }),
  recordTextOverlayField('EVT', 'story_event', 'basis'),
  recordNestedOverlayField('EVT', 'story_event', 'object_effects[].note', {
    containerPath: 'object_effects',
    itemField: 'note',
    requiredKeySelectors: ['object', 'action'],
    optionalKeySelectors: ['from', 'to', 'by'],
  }),
  recordTextOverlayField('CRL', 'character_relation', 'tension'),
  recordTextOverlayField('CRL', 'character_relation', 'basis'),
  recordTextOverlayField('PRM', 'dramatic_promise', 'basis'),
  recordTextOverlayField('LOC', 'location', 'summary'),
  recordTextOverlayField('OBJ', 'story_object', 'summary'),
  recordTextOverlayField('CLM', 'claim', 'summary'),
  recordListOverlayField('CLM', 'claim', 'counterpoints'),
  recordListOverlayField('CLM', 'claim', 'scope_conditions'),
  recordTextOverlayField('C', 'concept', 'definition'),
  recordTextOverlayField('C', 'concept', 'summary'),
  recordListOverlayField('C', 'concept', 'misconceptions'),
  recordTextOverlayField('A', 'asset', 'summary'),
  recordTextOverlayField('A', 'asset', 'content'),
  recordTextOverlayField('A', 'asset', 'interaction.prompt'),
  recordTextOverlayField('A', 'asset', 'media.alt'),
  recordTextOverlayField('A', 'asset', 'deck_picture.alt'),
  recordTextOverlayField('A', 'asset', 'deck_picture.caption'),
  recordTextOverlayField('AQ', 'question', 'question'),
  recordTextOverlayField('AQ', 'question', 'short_answer'),
  recordTextOverlayField('AQ', 'question', 'long_answer'),
  recordTextOverlayField('SCE', 'scenic_element', 'summary'),
  recordTextOverlayField('TR', 'transition', 'feedback'),
  endingTextOverlayField('outcome_summary', ['ending_code']),
]);

/** Every overlay field admitted by the script schema (3 legacy record fields + 37 approved fields). */
/** @type {readonly OverlayFieldSpec[]} */
export const ALL_OVERLAY_FIELDS = Object.freeze([
  ...LEGACY_OVERLAY_FIELDS,
  ...OVERLAY_FIELDS,
]);

/** @type {Map<string, Map<string, OverlayFieldSpec>>} */
const OVERLAY_FIELDS_BY_KIND = new Map();
for (const spec of ALL_OVERLAY_FIELDS) {
  let byPath = OVERLAY_FIELDS_BY_KIND.get(spec.kind);
  if (!byPath) {
    byPath = new Map();
    OVERLAY_FIELDS_BY_KIND.set(spec.kind, byPath);
  }
  byPath.set(spec.path, spec);
}

/** @param {string} id */
export function recordTitleKind(id) {
  return TARGET_KINDS.get(/^(SCE|SC|CLM|E|G|EVT|THD|PRM|C|A|MBD|OBJ|FCT|CRL)[0-9]{3}$/.exec(id)?.[1] ?? '');
}

/** @param {string} id */
export function recordOverlayKind(id) {
  return OVERLAY_KINDS.get(/^(SCE|CLM|CHR|CRL|EVT|PRM|LOC|OBJ|SC|AQ|TR|C|A)[0-9]{3}$/.exec(id)?.[1] ?? '');
}

/**
 * Look up the field specification for a record kind (or `'ending'`) and field path.
 *
 * @param {string | undefined} kind
 * @param {string} fieldPath
 * @returns {OverlayFieldSpec | undefined}
 */
export function getOverlayFieldSpec(kind, fieldPath) {
  if (!kind) return undefined;
  return OVERLAY_FIELDS_BY_KIND.get(kind)?.get(fieldPath);
}

/**
 * Read a 1- or 2-segment dot-separated field path from a plain record without throwing.
 *
 * @param {unknown} record
 * @param {string} dotPath
 * @returns {unknown}
 */
export function readOverlayFieldValue(record, dotPath) {
  let current = record;
  for (const segment of dotPath.split('.')) {
    const obj = asRecord(current);
    if (!obj || !Object.hasOwn(obj, segment)) {
      return undefined;
    }
    current = obj[segment];
  }
  return current;
}

/**
 * Match a character appearance overlay selector (`scene` + optional unordered unique `on_transitions`)
 * against the canonical appearances of one character. Omitting `on_transitions` selects only
 * appearances without transitions.
 *
 * @param {readonly unknown[] | undefined} canonicalAppearances
 * @param {unknown} selector
 * @returns {number[]} matching indices in `canonicalAppearances`
 */
export function matchAppearanceOverlayItem(canonicalAppearances, selector) {
  const sel = asRecord(selector);
  if (!sel || typeof sel.scene !== 'string' || sel.scene.length === 0 || !Array.isArray(canonicalAppearances)) {
    return [];
  }
  /** @type {Set<string> | null} */
  let selectorTransitions = null;
  if (Object.hasOwn(sel, 'on_transitions') && sel.on_transitions !== undefined) {
    if (!Array.isArray(sel.on_transitions) || sel.on_transitions.length === 0) {
      return [];
    }
    /** @type {Set<string>} */
    const transitions = new Set();
    for (const entry of sel.on_transitions) {
      if (typeof entry !== 'string' || !TRANSITION_ID_PATTERN.test(entry) || transitions.has(entry)) {
        return [];
      }
      transitions.add(entry);
    }
    selectorTransitions = transitions;
  }

  /** @type {number[]} */
  const matched = [];
  for (let index = 0; index < canonicalAppearances.length; index += 1) {
    const candidate = asRecord(canonicalAppearances[index]);
    if (!candidate || candidate.scene !== sel.scene) {
      continue;
    }
    const rawTransitions = candidate.on_transitions;
    /** @type {Set<string> | null} */
    let candidateTransitions = null;
    if (Array.isArray(rawTransitions) && rawTransitions.length > 0) {
      candidateTransitions = new Set(
        rawTransitions.filter((entry) => typeof entry === 'string' && entry.length > 0),
      );
    }
    if (selectorTransitions === null) {
      if (candidateTransitions === null) {
        matched.push(index);
      }
      continue;
    }
    if (
      candidateTransitions !== null &&
      candidateTransitions.size === selectorTransitions.size &&
      [...selectorTransitions].every((transitionId) => candidateTransitions.has(transitionId))
    ) {
      matched.push(index);
    }
  }
  return matched;
}

/**
 * Match a story-event object_effects overlay selector (`object` + canonical `action` enum,
 * filtered by every supplied `from`, `to`, or `by` character reference) against the canonical
 * object_effects of one story event.
 *
 * @param {readonly unknown[] | undefined} canonicalEffects
 * @param {unknown} selector
 * @returns {number[]} matching indices in `canonicalEffects`
 */
export function matchObjectEffectOverlayItem(canonicalEffects, selector) {
  const sel = asRecord(selector);
  if (
    !sel ||
    typeof sel.object !== 'string' ||
    sel.object.length === 0 ||
    typeof sel.action !== 'string' ||
    sel.action.length === 0 ||
    !Array.isArray(canonicalEffects)
  ) {
    return [];
  }
  /** @type {number[]} */
  const matched = [];
  for (let index = 0; index < canonicalEffects.length; index += 1) {
    const candidate = asRecord(canonicalEffects[index]);
    if (!candidate || candidate.object !== sel.object || candidate.action !== sel.action) {
      continue;
    }
    let participantsMatch = true;
    for (const participantKey of ['from', 'to', 'by']) {
      if (Object.hasOwn(sel, participantKey) && sel[participantKey] !== undefined) {
        if (typeof sel[participantKey] !== 'string' || candidate[participantKey] !== sel[participantKey]) {
          participantsMatch = false;
          break;
        }
      }
    }
    if (participantsMatch) {
      matched.push(index);
    }
  }
  return matched;
}

/**
 * Dispatch nested overlay item matching using the field specification.
 *
 * @param {OverlayFieldSpec} spec
 * @param {readonly unknown[] | undefined} canonicalItems
 * @param {unknown} selector
 * @returns {number[]}
 */
export function matchNestedOverlayItem(spec, canonicalItems, selector) {
  if (spec.containerPath === 'appearances') {
    return matchAppearanceOverlayItem(canonicalItems, selector);
  }
  if (spec.containerPath === 'object_effects') {
    return matchObjectEffectOverlayItem(canonicalItems, selector);
  }
  return [];
}

/**
 * The goals that head the parts of a deck, in order, or an empty list when the deck has no parts.
 * A part is a run of consecutive delivered scenes that each support the same single goal. A deck
 * has parts when it has two or more runs, every scene supports exactly one goal and no goal
 * returns after another part. The deck generator derives its parts by the same rule.
 * @param {readonly string[]} sceneIds delivered scenes in delivery order
 * @param {Readonly<Record<string, readonly string[] | undefined>>} sceneGoals goals each scene supports
 * @returns {string[]}
 */
export function deckPartGoals(sceneIds, sceneGoals) {
  /** @type {string[]} */
  const goals = [];
  for (const sceneId of sceneIds) {
    const supported = sceneGoals[sceneId];
    if (!supported || supported.length !== 1) return [];
    const goal = supported[0];
    if (goals.at(-1) === goal) continue;
    goals.push(goal);
  }
  if (goals.length < 2) return [];
  if (new Set(goals).size !== goals.length) return [];
  return goals;
}

/** @param {unknown} value */
function asRecord(value) {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? /** @type {Record<string, unknown>} */ (value)
    : undefined;
}

/** @param {unknown} value */
function records(value) {
  if (!Array.isArray(value)) return [];
  return value.map(asRecord).filter((entry) => entry !== undefined);
}

/** @param {unknown} value */
function strings(value) {
  if (!Array.isArray(value)) return [];
  return value.filter((entry) => typeof entry === 'string');
}

/** @param {unknown} value */
function nonblank(value) {
  return typeof value === 'string' && /\S/.test(value);
}

/**
 * Select the record IDs displayed by default traces in the variant's projected slides.
 * Explicit trace references take priority over slide wording, up to three delivered subjects.
 * The fallback uses the first other slide named in the wording, or the trace slide itself.
 * @param {Map<string, Record<string, unknown>>} scenes
 * @param {string[]} selection
 * @param {Record<string, unknown>[]} wording
 * @param {ReadonlySet<string>} includedSlideIds
 */
function displayedTitles(scenes, selection, wording, includedSlideIds) {
  const selectedScenes = selection.map((id) => scenes.get(id)).filter((scene) => scene !== undefined);
  const suggestions = selectedScenes.map((scene) => records(asRecord(scene.slide_hooks)?.suggested_slides));
  const reservedIds = new Set(suggestions.flat().map((slide) => slide.id));
  const slides = selectedScenes.flatMap((scene, index) =>
    (suggestions[index].length ? suggestions[index] : [undefined]).map((slide) => ({ scene, slide })),
  );
  const usedIds = new Set(reservedIds);
  const projected = slides.map(({ scene, slide }, index) => {
    const authoredId = typeof slide?.id === 'string' ? slide.id : undefined;
    let id = authoredId;
    if (id === undefined) {
      let next = index + 1;
      do {
        id = `SL${String(next++).padStart(3, '0')}`;
      } while (usedIds.has(id));
      usedIds.add(id);
    }
    const words = wording.find((entry) => slide ? entry.slide_ref === slide.id : entry.scene_ref === scene.id);
    const sceneRefs = asRecord(scene.covers);
    const slideRefs = asRecord(slide?.refs);
    const visual = asRecord(slide?.visual);
    return {
      id,
      authored: authoredId !== undefined,
      diagram: slide?.kind === 'diagram' || visual?.kind === 'trace',
      traceRefs: visual?.kind === 'trace' ? strings(visual.trace_refs) : [],
      title: words?.title ?? slide?.title ?? scene.title,
      bullets: strings(words ? words.bullets : slide?.bullets),
      records: [
        scene.id,
        ...strings(sceneRefs?.claims), ...strings(slideRefs?.claims),
        ...strings(sceneRefs?.evidence), ...strings(slideRefs?.evidence),
      ],
    };
  }).filter((slide) => includedSlideIds.size === 0 || (slide.authored && includedSlideIds.has(slide.id)));
  const byId = new Map(projected.map((slide) => [slide.id, slide]));
  const shown = new Set();
  for (const slide of projected) {
    if (!slide.diagram) continue;
    const subjects = [...new Set(slide.traceRefs)].flatMap((id) => {
      const subject = byId.get(id);
      return subject?.authored && id !== slide.id ? [subject] : [];
    }).slice(0, 3);
    if (subjects.length === 0) {
      // When all explicit subjects are excluded, derived projection discards ID-only bullets.
      const bullets = slide.traceRefs.length && slide.bullets.every((line) => /^SL[0-9]{3}$/.test(line))
        ? [] : slide.bullets;
      const subjectId = [slide.title, ...bullets].flatMap((line) =>
        typeof line === 'string' ? [...line.matchAll(/\bSL[0-9]{3}\b/g)].map(([id]) => id) : [],
      ).find((id) => id !== slide.id && byId.has(id));
      subjects.push(subjectId === undefined ? slide : byId.get(subjectId) ?? slide);
    }
    for (const id of subjects.flatMap((subject) => subject.records)) {
      const kind = typeof id === 'string' ? recordTitleKind(id) : undefined;
      if (kind && kind !== 'goal') shown.add(id);
    }
  }
  return [...shown].sort();
}

/**
 * @typedef {{ id: string, entityType: string, data: Record<string, unknown> }} Entity
 * @typedef {{ label: string, file?: string, language: string | undefined, doc: Record<string, unknown> }} Script
 * @typedef {{ relationType: string, targetId: string, pointerLabel: string, location: { file: string, path: string } }} Reference
 * @typedef {{ entityOccurrences: readonly Entity[], references: readonly Reference[] }} Occurrences
 * @typedef {{ layer: 'reference' | 'duplicate' | 'variant', code: string, severity: 'error' | 'warning',
 *   file: string, path: string, pointerLabel: string, section: 'cross' | 'warnings', message: string }} Finding
 */

/**
 * Index entity occurrences by ID, entityType counts, and unique scene data.
 *
 * @param {readonly Entity[]} entityOccurrences
 */
function indexEntities(entityOccurrences) {
  /** @type {Map<string, Map<string, Record<string, unknown>>>} */
  const entities = new Map();
  /** @type {Map<string, Map<string, number>>} */
  const countsByKind = new Map();
  /** @type {Map<string, Record<string, unknown>>} */
  const scenes = new Map();
  for (const entity of entityOccurrences) {
    const definitions = entities.get(entity.id) ?? new Map();
    if (!definitions.has(entity.entityType)) {
      definitions.set(entity.entityType, entity.data);
    }
    entities.set(entity.id, definitions);

    const kindCounts = countsByKind.get(entity.id) ?? new Map();
    kindCounts.set(entity.entityType, (kindCounts.get(entity.entityType) ?? 0) + 1);
    countsByKind.set(entity.id, kindCounts);

    if (entity.entityType === 'scene' && !scenes.has(entity.id)) {
      scenes.set(entity.id, entity.data);
    }
  }
  return { entities, countsByKind, scenes };
}

/**
 * Resolve one typed reference against indexed entity occurrences.
 *
 * @param {Reference} ref
 * @param {string | undefined} expectedKind
 * @param {Map<string, Map<string, number>>} countsByKind
 * @param {Map<string, Map<string, Record<string, unknown>>>} entities
 * @returns {Finding | undefined}
 * @param {(label: string, file: string, path: string) => string} [authoredAddress]
 */
function checkTypedTargetReference(ref, expectedKind, countsByKind, entities, authoredAddress) {
  if (!expectedKind) {
    return undefined;
  }
  const { targetId, pointerLabel, location } = ref;
  const { file, path } = location;
  const matchCount = countsByKind.get(targetId)?.get(expectedKind) ?? 0;
  if (matchCount === 1) {
    return undefined;
  }
  const address = authoredAddress?.(pointerLabel, file, path) ?? path;
  if (matchCount > 1) {
    return {
      layer: 'reference',
      code: 'ambiguous_reference',
      severity: 'error',
      file,
      path,
      pointerLabel,
      section: 'cross',
      message: `Ambiguous reference '${targetId}' (${expectedKind}) at ${pointerLabel}.${address}`,
    };
  }
  const actualKinds = entities.get(targetId);
  return {
    layer: 'reference',
    code: actualKinds ? 'invalid_reference_kind' : 'missing_reference',
    severity: 'error',
    file,
    path,
    pointerLabel,
    section: 'cross',
    message: actualKinds
      ? `Invalid reference '${targetId}' at ${pointerLabel}.${address}: expected ${expectedKind}, found ${[...actualKinds.keys()].sort().join(', ')}`
      : `Missing reference '${targetId}' (${expectedKind}) at ${pointerLabel}.${address}`,
  };
}

/**
 * @param {Occurrences} occurrences
 * @param {readonly Script[]} scripts
 * @param {unknown} authoringLanguage
 * @param {unknown} variants
 * @param {string} variantsFile
 * @param {import('./normalize-190.mjs').NormalizedNarrativeModel | null} [normalizedModel]
 * @returns {Finding[]}
 * @param {(label: string, file: string, path: string) => string} [authoredAddress]
 */
export function checkRecordTitles(occurrences, scripts, authoringLanguage, variants, variantsFile, normalizedModel = null, authoredAddress = undefined) {
  /** @type {Finding[]} */
  const findings = [];
  const { entities, countsByKind, scenes } = indexEntities(occurrences.entityOccurrences);

  /** @type {Map<string, Map<string, string>>} */
  const seenByScript = new Map();
  for (const ref of occurrences.references) {
    if (ref.relationType !== 'script_titles_record') continue;

    const { targetId, pointerLabel, location } = ref;
    const { file, path } = location;
    const seen = seenByScript.get(pointerLabel) ?? new Map();
    const first = seen.get(targetId);
    if (first) {
      findings.push({
        layer: 'duplicate', code: 'script_duplicate_record_title', severity: 'error',
        file, path, pointerLabel, section: 'cross',
        message: `${pointerLabel} titles ${targetId} twice at ${authoredAddress?.(pointerLabel, file, first) ?? first} and ${authoredAddress?.(pointerLabel, file, path) ?? path}.`,
      });
    } else {
      seen.set(targetId, path);
      seenByScript.set(pointerLabel, seen);
    }

    const refFinding = checkTypedTargetReference(ref, recordTitleKind(targetId), countsByKind, entities, authoredAddress);
    if (refFinding) {
      findings.push(refFinding);
    }
  }

  if (typeof authoringLanguage !== 'string' || !Array.isArray(variants)) return findings;

  findings.push(...checkPartTitles(scenes, scripts, authoringLanguage, variants, variantsFile, normalizedModel));

  const includedSlideIds = new Set(occurrences.references
    .filter((ref) => ref.relationType === 'orders_deck_slide').map((ref) => ref.targetId));
  const hasExplicitTraces = occurrences.references.some((ref) => ref.relationType === 'traces_deck_slide');
  variants.forEach((rawVariant, index) => {
    const variant = asRecord(rawVariant);
    if (!variant || Object.hasOwn(variant, 'film')) return;

    const language = variant.language;
    if (typeof language !== 'string' || language === authoringLanguage) return;

    const matchingScript = scripts.find((script) => script.language === language);
    const body = asRecord(matchingScript?.doc.script);
    const localized = new Set(records(body?.record_titles)
      .filter((entry) => nonblank(entry.title))
      .map((entry) => entry.target_ref));
    const selection = selectedVariantScenes(variant, normalizedModel);
    const sceneIds = selection.field === null && (includedSlideIds.size > 0 || hasExplicitTraces)
      ? [...scenes.keys()] : strings(selection.ids);
    const shown = displayedTitles(scenes, sceneIds, records(body?.on_slide), includedSlideIds);
    const missing = shown.filter((id) => !localized.has(id));
    if (missing.length === 0) return;

    const fallbacks = missing.map((id) => {
      const model = entities.get(id)?.get(recordTitleKind(id) ?? '');
      const languageOrId = nonblank(model?.title) || nonblank(model?.name) ? authoringLanguage : 'ID only';
      return `${id} (${languageOrId})`;
    });
    const scriptNote = matchingScript ? '' : ` No script declares ${language}.`;
    findings.push({
      layer: 'variant', code: 'deck_trace_missing_title', severity: 'warning',
      file: variantsFile, path: `variants[${index}].${selection.field ?? 'scene_selection.scene_ids'}`,
      pointerLabel: 'delivery.variants', section: 'warnings',
      message: `Deck variant ${String(variant.id ?? '?')} has no ${language} trace titles for ${fallbacks.join(', ')}.${scriptNote}`,
    });
  });

  return findings;
}

/**
 * Format a compact human-readable label for a nested overlay item selector.
 *
 * @param {OverlayFieldSpec} spec
 * @param {Record<string, unknown>} overlayItem
 * @returns {string}
 */
function describeNestedSelector(spec, overlayItem) {
  const parts = [];
  for (const key of spec.keySelectors) {
    if (Object.hasOwn(overlayItem, key) && overlayItem[key] !== undefined) {
      const value = Array.isArray(overlayItem[key]) ? `[${overlayItem[key].join(', ')}]` : String(overlayItem[key]);
      parts.push(`${key}=${value}`);
    }
  }
  return parts.length > 0 ? parts.join(', ') : '(empty selector)';
}

/**
 * Build a `script_overlay_field_not_authored` warning finding.
 *
 * @param {string} scriptFile
 * @param {string} pointerLabel
 * @param {string} path
 * @param {string} subjectDescription
 * @param {string} fieldName
 * @returns {Finding}
 * @param {(label: string, file: string, path: string) => string} [authoredAddress]
 */
function createMissingAuthoredFieldWarning(scriptFile, pointerLabel, path, subjectDescription, fieldName, authoredAddress) {
  return {
    layer: 'variant',
    code: 'script_overlay_field_not_authored',
    severity: 'warning',
    file: scriptFile,
    path,
    pointerLabel,
    section: 'warnings',
    message: `${pointerLabel}.${authoredAddress?.(pointerLabel, scriptFile, path) ?? path}: ${subjectDescription} does not author '${fieldName}'.`,
  };
}

/**
 * Validate one nested keyed overlay collection (`appearances` or `object_effects`) against its
 * canonical target array, emitting unmatched/ambiguous errors and missing-authored warnings.
 *
 * @param {RecordNestedOverlayFieldSpec} spec
 * @param {Record<string, unknown>} entry
 * @param {Record<string, unknown>} targetData
 * @param {string} targetId
 * @param {number} overlayIndex
 * @param {string} scriptFile
 * @param {string} pointerLabel
 * @param {Finding[]} findings
 * @param {(label: string, file: string, path: string) => string} [authoredAddress]
 */
function checkNestedOverlayItems(
  spec,
  entry,
  targetData,
  targetId,
  overlayIndex,
  scriptFile,
  pointerLabel,
  findings,
  authoredAddress,
) {
  const rawOverlayItems = entry[spec.containerPath];
  if (!Array.isArray(rawOverlayItems)) return;
  const canonicalItems = Array.isArray(targetData[spec.containerPath])
    ? /** @type {unknown[]} */ (targetData[spec.containerPath])
    : [];
  /** @type {Map<number, string>} */
  const claimedCanonicalIndexes = new Map();

  rawOverlayItems.forEach((rawItem, itemIndex) => {
    const overlayItem = asRecord(rawItem);
    if (!overlayItem) return;
    const itemPath = `script.record_overlays[${overlayIndex}].${spec.containerPath}[${itemIndex}]`;
    const matches = matchNestedOverlayItem(spec, canonicalItems, overlayItem);
    if (matches.length === 0) {
      findings.push({
        layer: 'reference',
        code: 'script_overlay_item_unmatched',
        severity: 'error',
        file: scriptFile,
        path: itemPath,
        pointerLabel,
        section: 'cross',
        message: `${pointerLabel}.${authoredAddress?.(pointerLabel, scriptFile, itemPath) ?? itemPath}: selector (${describeNestedSelector(spec, overlayItem)}) matches no canonical item in ${targetId}.${spec.containerPath}.`,
      });
      return;
    }
    if (matches.length > 1) {
      findings.push({
        layer: 'reference',
        code: 'script_overlay_item_ambiguous',
        severity: 'error',
        file: scriptFile,
        path: itemPath,
        pointerLabel,
        section: 'cross',
        message: `${pointerLabel}.${authoredAddress?.(pointerLabel, scriptFile, itemPath) ?? itemPath}: selector (${describeNestedSelector(spec, overlayItem)}) matches ${matches.length} canonical items in ${targetId}.${spec.containerPath}.`,
      });
      return;
    }

    const matchedIndex = matches[0];
    const earlierPath = claimedCanonicalIndexes.get(matchedIndex);
    if (earlierPath !== undefined) {
      findings.push({
        layer: 'reference',
        code: 'script_overlay_item_ambiguous',
        severity: 'error',
        file: scriptFile,
        path: itemPath,
        pointerLabel,
        section: 'cross',
        message: `${pointerLabel}.${authoredAddress?.(pointerLabel, scriptFile, itemPath) ?? itemPath}: selector (${describeNestedSelector(spec, overlayItem)}) resolves to ${targetId}.${spec.containerPath}[${matchedIndex}], which is already localized at ${authoredAddress?.(pointerLabel, scriptFile, earlierPath) ?? earlierPath}.`,
      });
      return;
    }
    claimedCanonicalIndexes.set(matchedIndex, itemPath);

    const canonicalItem = asRecord(canonicalItems[matchedIndex]);
    if (!canonicalItem || !nonblank(canonicalItem[spec.itemField])) {
      findings.push(
        createMissingAuthoredFieldWarning(
          scriptFile,
          pointerLabel,
          `${itemPath}.${spec.itemField}`,
          `${targetId}.${spec.containerPath}[${matchedIndex}]`,
          spec.itemField,
          authoredAddress,
        ),
      );
    }
  });
}

/**
 * Validate `script.record_overlays[]` and `script.ending_labels[].outcome_summary`:
 * - At most one overlay per target per script document (`script_duplicate_record_overlay`, error).
 * - Every overlay target must uniquely resolve to a declared entity of the expected overlay kind
 *   (`missing_reference`, `invalid_reference_kind`, `ambiguous_reference`, error).
 * - Nested keyed collections (`appearances[].note`, `object_effects[].note`) must match exactly
 *   one canonical item on the resolved target and must not compete for the same canonical item
 *   (`script_overlay_item_unmatched`, `script_overlay_item_ambiguous`, error).
 * - Overlaying any approved or legacy field absent from the resolved canonical target emits
 *   `script_overlay_field_not_authored` (warning).
 *
 * @param {Occurrences} occurrences
 * @param {readonly Script[]} [scripts]
 * @param {Record<string, unknown> | undefined} [scenesDoc]
 * @returns {Finding[]}
 * @param {{ authoredAddress?: (label: string, file: string, path: string) => string, sceneOwnedPresence?: boolean }} [options]
 */
export function checkRecordOverlays(occurrences, scripts = [], scenesDoc = undefined, options = {}) {
  const skipCharacterAppearances = options.sceneOwnedPresence === true;
  const { authoredAddress } = options;
  /** @type {Finding[]} */
  const findings = [];
  const { entities, countsByKind } = indexEntities(occurrences.entityOccurrences);

  /** @type {Map<string, string>} */
  const fileByPointerLabel = new Map();
  /** @type {Map<string, Map<string, string>>} */
  const seenByScript = new Map();
  for (const ref of occurrences.references) {
    if (ref.relationType !== 'script_overlays_record') continue;

    const { targetId, pointerLabel, location } = ref;
    const { file, path } = location;
    if (!fileByPointerLabel.has(pointerLabel) && file) {
      fileByPointerLabel.set(pointerLabel, file);
    }
    const seen = seenByScript.get(pointerLabel) ?? new Map();
    const first = seen.get(targetId);
    if (first) {
      findings.push({
        layer: 'duplicate',
        code: 'script_duplicate_record_overlay',
        severity: 'error',
        file,
        path,
        pointerLabel,
        section: 'cross',
        message: `${pointerLabel} declares duplicate record overlay for ${targetId} at ${authoredAddress?.(pointerLabel, file, first) ?? first} and ${authoredAddress?.(pointerLabel, file, path) ?? path}.`,
      });
    } else {
      seen.set(targetId, path);
      seenByScript.set(pointerLabel, seen);
    }

    const refFinding = checkTypedTargetReference(ref, recordOverlayKind(targetId), countsByKind, entities, authoredAddress);
    if (refFinding) {
      findings.push(refFinding);
    }
  }

  if (!Array.isArray(scripts) || scripts.length === 0) {
    return findings;
  }

  // Index canonical endings from scenesDoc.graph.endings for ending_labels[].outcome_summary checks.
  /** @type {Map<string, { count: number, ending: Record<string, unknown> }>} */
  const endingsByCode = new Map();
  const rawGraph = asRecord(scenesDoc?.graph);
  if (rawGraph && Array.isArray(rawGraph.endings)) {
    for (const rawEnding of rawGraph.endings) {
      const ending = asRecord(rawEnding);
      if (!ending || typeof ending.code !== 'string' || ending.code.length === 0) {
        continue;
      }
      const existing = endingsByCode.get(ending.code);
      if (existing) {
        existing.count += 1;
      } else {
        endingsByCode.set(ending.code, { count: 1, ending });
      }
    }
  }

  for (const script of scripts) {
    const scriptBody = asRecord(script?.doc?.script);
    if (!scriptBody) continue;
    const pointerLabel = script.label;
    const scriptFile = (typeof script.file === 'string' && script.file.length > 0)
      ? script.file
      : (fileByPointerLabel.get(pointerLabel) ?? pointerLabel);

    const overlayEntries = Array.isArray(scriptBody.record_overlays) ? scriptBody.record_overlays : [];
    overlayEntries.forEach((rawEntry, overlayIndex) => {
      const entry = asRecord(rawEntry);
      if (!entry || typeof entry.target_ref !== 'string') return;
      const targetId = entry.target_ref;
      const expectedKind = recordOverlayKind(targetId);
      if (!expectedKind) return;
      if ((countsByKind.get(targetId)?.get(expectedKind) ?? 0) !== 1) {
        return;
      }
      const targetData = entities.get(targetId)?.get(expectedKind);
      if (!targetData) return;

      const specs = OVERLAY_FIELDS_BY_KIND.get(expectedKind);
      if (!specs) return;

      for (const spec of specs.values()) {
        if (spec.branch !== 'record_overlays') continue;

        if (spec.shape === 'text') {
          const overlayValue = readOverlayFieldValue(entry, spec.path);
          if (overlayValue === undefined) continue;
          const canonicalValue = readOverlayFieldValue(targetData, spec.path);
          if (!nonblank(canonicalValue)) {
            findings.push(
              createMissingAuthoredFieldWarning(
                scriptFile,
                pointerLabel,
                `script.record_overlays[${overlayIndex}].${spec.path}`,
                targetId,
                spec.path,
                authoredAddress,
              ),
            );
          }
          continue;
        }

        if (spec.shape === 'list') {
          if (!Object.hasOwn(entry, spec.path) || entry[spec.path] === undefined) continue;
          const canonicalList = targetData[spec.path];
          const hasAuthoredItems = Array.isArray(canonicalList) && canonicalList.some((item) => nonblank(item));
          if (!hasAuthoredItems) {
            findings.push(
              createMissingAuthoredFieldWarning(
                scriptFile,
                pointerLabel,
                `script.record_overlays[${overlayIndex}].${spec.path}`,
                targetId,
                spec.path,
                authoredAddress,
              ),
            );
          }
          continue;
        }

        if (spec.shape === 'nested') {
          if (skipCharacterAppearances && spec.kind === 'character' && spec.containerPath === 'appearances') {
            continue;
          }
          checkNestedOverlayItems(spec, entry, targetData, targetId, overlayIndex, scriptFile, pointerLabel, findings, authoredAddress);
        }
      }
    });

    const endingLabelEntries = Array.isArray(scriptBody.ending_labels) ? scriptBody.ending_labels : [];
    endingLabelEntries.forEach((rawEntry, endingIndex) => {
      const entry = asRecord(rawEntry);
      if (!entry || typeof entry.ending_code !== 'string') return;
      if (!Object.hasOwn(entry, 'outcome_summary') || entry.outcome_summary === undefined) return;
      const resolved = endingsByCode.get(entry.ending_code);
      if (!resolved || resolved.count !== 1) return;
      if (!nonblank(resolved.ending.outcome_summary)) {
        findings.push(
          createMissingAuthoredFieldWarning(
            scriptFile,
            pointerLabel,
            `script.ending_labels[${endingIndex}].outcome_summary`,
            `ending '${entry.ending_code}'`,
            'outcome_summary',
            authoredAddress,
          ),
        );
      }
    });
  }

  return findings;
}

/**
 * Warn once per deck variant and goal when a goal that heads a part of the deck has no title in
 * the variant's language. A goal has no model title, so the authoring language is checked too.
 * @param {Map<string, Record<string, unknown>>} scenes
 * @param {readonly Script[]} scripts
 * @param {string} authoringLanguage
 * @param {unknown[]} variants
 * @param {string} variantsFile
 * @param {import('./normalize-190.mjs').NormalizedNarrativeModel | null} [normalizedModel]
 * @returns {Finding[]}
 */
function checkPartTitles(scenes, scripts, authoringLanguage, variants, variantsFile, normalizedModel = null) {
  /** @type {Record<string, string[]>} */
  const sceneGoals = {};
  for (const [id, scene] of scenes) {
    sceneGoals[id] = strings(scene.supports_goals);
  }
  /** @type {Finding[]} */
  const findings = [];
  variants.forEach((rawVariant, index) => {
    const variant = asRecord(rawVariant);
    if (!variant || Object.hasOwn(variant, 'film')) return;

    const language = typeof variant.language === 'string' ? variant.language : authoringLanguage;
    const selection = selectedVariantScenes(variant, normalizedModel);
    const sceneIds = selection.field === null ? [...scenes.keys()] : strings(selection.ids);
    const goals = deckPartGoals(sceneIds, sceneGoals);
    if (goals.length === 0) return;

    const matchingScript = scripts.find((script) => script.language === language);
    const body = asRecord(matchingScript?.doc.script);
    const titled = new Set(records(body?.record_titles)
      .filter((entry) => nonblank(entry.title))
      .map((entry) => entry.target_ref));
    const scriptNote = matchingScript ? '' : ` No script declares ${language}.`;
    for (const goal of goals) {
      if (titled.has(goal)) continue;
      findings.push({
        layer: 'variant', code: 'deck_part_missing_title', severity: 'warning',
        file: variantsFile, path: selection.field ? `variants[${index}].${selection.field}` : `variants[${index}]`,
        pointerLabel: 'delivery.variants', section: 'warnings',
        message: `Deck variant ${String(variant.id ?? '?')} has no ${language} title for ${goal}, which heads a part; the part shows no title.${scriptNote}`,
      });
    }
  });
  return findings;
}
