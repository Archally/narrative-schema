// @ts-check
// Pure shared evaluator for Narrative semantic profiles, rule overrides, and finding normalization.
// Runtime imports stay within this unit and the @archally/semantic-checker engine (zero filesystem I/O).

import { runChecker } from '@archally/semantic-checker';
import {
  INTERNAL_SUBSTITUTION_SUBJECT_TYPE,
  INTERNAL_TIMEBOX_SUBJECT_TYPE,
  toNarrativeCheckableModel,
} from './adapter.mjs';
import checkAssetSubstitutionTargetType from './rules/asset-substitution-target-type.mjs';
import {
  SHARED_STORY_INTEGRITY_RULE_IDS,
  evaluateSharedStoryIntegrityRule,
  extractStoryIntegrityDataFromBuiltModel,
  resolveDeliveryScopeOptions,
} from './rules/story-integrity.mjs';
import checkTimeboxOrdering from './rules/timebox-ordering.mjs';
import checkUnusedSceneInVariants from './rules/unused-scene-in-variants.mjs';

export const SEMANTIC_FACTS_VERSION = 1;

export const SEMANTIC_PROFILES = Object.freeze(['auto', 'base', 'film']);

export const FILM_TRIGGER_ROLES = Object.freeze(['film', 'storyworld', 'screenplay']);
export const FILM_TRIGGER_PLANES = Object.freeze([
  'orchestration.film',
  'knowledge.storyworld',
  'orchestration.screenplay',
]);

export const BASE_DECLARATIVE_RULE_IDS = Object.freeze([
  'orphan-concepts',
  'orphan-assets',
  'orphan-evidence',
  'unlinked-qa',
  'scene-without-goal-or-claim',
]);

export const BASE_CUSTOM_RULE_IDS = Object.freeze([
  'unused-scene-in-variants',
  'asset-substitution-target-type',
  'timebox-ordering',
]);

export const FILM_CONTINUITY_RULE_IDS = Object.freeze([
  'character-entrance-after-need',
  'character-absent-from-event',
  'event-before-its-requirement',
  'character_kinship_conflict',
  'event_cause_not_real',
  'scene_bearer_absent',
  'story_fact_unused',
  'fact_revealed_again',
  'account_before_knowledge',
]);

export const STRUCTURAL_LENS_RULE_IDS = Object.freeze([
  'claim-without-evidence',
  'payoff-without-earlier-setup',
  'broken-scene-sequence',
  'character-entrance-after-need',
  'character-absent-from-event',
  'event-before-its-requirement',
  'character_kinship_conflict',
  'event_cause_not_real',
  'scene_bearer_absent',
  'story_fact_unused',
  'fact_revealed_again',
  'account_before_knowledge',
  'prerequisite-untaught',
  'story-chronology',
  'object-continuity',
]);

const VALID_PROFILES_SET = new Set(SEMANTIC_PROFILES);
const VALID_SEVERITIES_SET = new Set(['error', 'warn', 'info']);
const VALID_ORDER_SOURCES_SET = new Set(['variant.scene_ids', 'sequence', 'file', 'graph']);
const VALID_AVAILABILITY_STATUS_SET = new Set(['defined', 'empty', 'unavailable']);
const FILM_TRIGGER_ROLES_SET = new Set(FILM_TRIGGER_ROLES);
const FILM_TRIGGER_PLANES_SET = new Set(FILM_TRIGGER_PLANES);
const FILM_CONTINUITY_RULE_SET = new Set(FILM_CONTINUITY_RULE_IDS);
const STRUCTURAL_LENS_SET = new Set(STRUCTURAL_LENS_RULE_IDS);
const SHARED_STORY_INTEGRITY_RULE_SET = new Set(SHARED_STORY_INTEGRITY_RULE_IDS);

/** @type {Record<string, number>} */
const SEVERITY_RANK = {
  error: 0,
  warn: 1,
  info: 2,
};

const UNUSED_SCENE_CUSTOM_SPEC = { module: './unused-scene-in-variants.mjs' };
const ASSET_SUB_CUSTOM_SPEC = { module: './asset-substitution-target-type.mjs' };
const TIMEBOX_CUSTOM_SPEC = { module: './timebox-ordering.mjs' };

const BUILTIN_BASE_CUSTOM_RULES = Object.freeze([
  {
    id: 'unused-scene-in-variants',
    severity: /** @type {'warn'} */ ('warn'),
    description:
      'Authored scenes not selected by any variant when at least one variant declares explicit scene_selection.scene_ids.',
    find: { entity_type: 'scene' },
    check: { custom: UNUSED_SCENE_CUSTOM_SPEC },
    message: "Scene {id} ({name|'unnamed'}) is not included in any variant's explicit scene_selection.scene_ids.",
  },
  {
    id: 'asset-substitution-target-type',
    severity: /** @type {'warn'} */ ('warn'),
    description:
      'Variant asset_substitutions replace_ref and with_ref targets must resolve to Narrative asset entities (missing IDs are left to baseline validation).',
    find: { entity_type: INTERNAL_SUBSTITUTION_SUBJECT_TYPE },
    check: { custom: ASSET_SUB_CUSTOM_SPEC },
    message: 'Variant substitution target must resolve to an asset.',
  },
  {
    id: 'timebox-ordering',
    severity: /** @type {'warn'} */ ('warn'),
    description:
      'Authored scene timebox bounds must satisfy min <= target <= max whenever optional min or max is specified.',
    find: { entity_type: INTERNAL_TIMEBOX_SUBJECT_TYPE },
    check: { custom: TIMEBOX_CUSTOM_SPEC },
    message: 'Scene timebox bounds must satisfy min <= target <= max.',
  },
]);

const BUILTIN_BASE_EXTENSIONS = new Map([
  [UNUSED_SCENE_CUSTOM_SPEC, checkUnusedSceneInVariants],
  [ASSET_SUB_CUSTOM_SPEC, checkAssetSubstitutionTargetType],
  [TIMEBOX_CUSTOM_SPEC, checkTimeboxOrdering],
]);

/**
 * Canonical descriptors for provider-backed continuity and structural lenses.
 * `profiles` marks membership in `base` or `film`; empty array denotes an opt-in lens.
 */
export const LENS_RULE_DESCRIPTORS = Object.freeze([
  {
    id: 'character-entrance-after-need',
    severity: /** @type {'warn'} */ ('warn'),
    description:
      'Characters required by a story event must have an earlier on-screen entrance in the selected delivery or story graph.',
    kind: /** @type {'lens'} */ ('lens'),
    profiles: Object.freeze(['film']),
    requiresFacts: /** @type {'storyworld_continuity'} */ ('storyworld_continuity'),
  },
  {
    id: 'character-absent-from-event',
    severity: /** @type {'warn'} */ ('warn'),
    description:
      'Characters required by a story event must be on screen or heard in the event scene on applicable visits.',
    kind: /** @type {'lens'} */ ('lens'),
    profiles: Object.freeze(['film']),
    requiresFacts: /** @type {'storyworld_continuity'} */ ('storyworld_continuity'),
  },
  {
    id: 'event-before-its-requirement',
    severity: /** @type {'warn'} */ ('warn'),
    description:
      'Story events with requires_events must occur after their prerequisite events in the selected delivery or story graph.',
    kind: /** @type {'lens'} */ ('lens'),
    profiles: Object.freeze(['film']),
    requiresFacts: /** @type {'storyworld_continuity'} */ ('storyworld_continuity'),
  },
  {
    id: 'character_kinship_conflict',
    severity: /** @type {'warn'} */ ('warn'),
    description:
      'One pair of characters should not combine conflicting kinship roles (parent, sibling, or partner).',
    kind: /** @type {'lens'} */ ('lens'),
    profiles: Object.freeze(['film']),
    requiresFacts: /** @type {'graph'} */ ('graph'),
  },
  {
    id: 'event_cause_not_real',
    severity: /** @type {'warn'} */ ('warn'),
    description:
      'A real story event should not name a dreamed or imagined event as a direct cause.',
    kind: /** @type {'lens'} */ ('lens'),
    profiles: Object.freeze(['film']),
    requiresFacts: /** @type {'graph'} */ ('graph'),
  },
  {
    id: 'scene_bearer_absent',
    severity: /** @type {'warn'} */ ('warn'),
    description:
      'In a scene that records character appearances, a character who learns a fact, holds an objective, carries an internal viewpoint, or gives an account should have an applicable appearance there.',
    kind: /** @type {'lens'} */ ('lens'),
    profiles: Object.freeze(['film']),
    requiresFacts: /** @type {'graph'} */ ('graph'),
  },
  {
    id: 'story_fact_unused',
    severity: /** @type {'warn'} */ ('warn'),
    description:
      'Declared story facts should be revealed or required by a story event or referenced by a scene account.',
    kind: /** @type {'lens'} */ ('lens'),
    profiles: Object.freeze(['film']),
    requiresFacts: /** @type {'graph'} */ ('graph'),
  },
  {
    id: 'fact_revealed_again',
    severity: /** @type {'info'} */ ('info'),
    description:
      'Core-only telling-order advice: two distinct events reveal the same story fact to the audience on one selected telling or reachable route.',
    kind: /** @type {'lens'} */ ('lens'),
    profiles: Object.freeze(['film']),
    requiresFacts: /** @type {'storyworld_continuity'} */ ('storyworld_continuity'),
  },
  {
    id: 'account_before_knowledge',
    severity: /** @type {'info'} */ ('info'),
    description:
      'Core-only telling-order advice: a character asserts a story fact on a visit strictly earlier than the visit where that character first learns it.',
    kind: /** @type {'lens'} */ ('lens'),
    profiles: Object.freeze(['film']),
    requiresFacts: /** @type {'storyworld_continuity'} */ ('storyworld_continuity'),
  },
  {
    id: 'claim-without-evidence',
    severity: /** @type {'warn'} */ ('warn'),
    description:
      'Claims should have at least one resolved supporting evidence record in the authored graph.',
    kind: /** @type {'lens'} */ ('lens'),
    profiles: Object.freeze([]),
    requiresFacts: /** @type {'graph'} */ ('graph'),
  },
  {
    id: 'payoff-without-earlier-setup',
    severity: /** @type {'warn'} */ ('warn'),
    description:
      'Scene pays_off targets should appear earlier in the selected delivery order.',
    kind: /** @type {'lens'} */ ('lens'),
    profiles: Object.freeze([]),
    requiresFacts: /** @type {'graph'} */ ('graph'),
  },
  {
    id: 'broken-scene-sequence',
    severity: /** @type {'warn'} */ ('warn'),
    description:
      'Declared scene sequence.prev and sequence.next links should resolve inside the selected delivery and keep scenes reachable.',
    kind: /** @type {'lens'} */ ('lens'),
    profiles: Object.freeze([]),
    requiresFacts: /** @type {'graph'} */ ('graph'),
  },
  {
    id: 'prerequisite-untaught',
    severity: /** @type {'warn'} */ ('warn'),
    description:
      'Concept prerequisites covered in a scene should be taught earlier in the delivery or listed under assumed_concepts.',
    kind: /** @type {'lens'} */ ('lens'),
    profiles: Object.freeze([]),
    requiresFacts: /** @type {'storyworld_continuity'} */ ('storyworld_continuity'),
  },
  {
    id: 'story-chronology',
    severity: /** @type {'warn'} */ ('warn'),
    description:
      'Events linked by before or overlaps should appear together in at least one delivery or feasible run.',
    kind: /** @type {'lens'} */ ('lens'),
    profiles: Object.freeze([]),
    requiresFacts: /** @type {'storyworld_continuity'} */ ('storyworld_continuity'),
  },
  {
    id: 'object-continuity',
    severity: /** @type {'warn'} */ ('warn'),
    description:
      'Story object transfer, acquire, lose, regain, and use effects should follow a consistent possession order.',
    kind: /** @type {'lens'} */ ('lens'),
    profiles: Object.freeze([]),
    requiresFacts: /** @type {'storyworld_continuity'} */ ('storyworld_continuity'),
  },
]);

const LENS_DESCRIPTOR_BY_ID = new Map(LENS_RULE_DESCRIPTORS.map((descriptor) => [descriptor.id, descriptor]));

/**
 * Input, configuration, version-boundary, or unavailable-provider error for semantic evaluation.
 */
export class NarrativeSemanticInputError extends Error {
  /**
   * @param {
   *   | 'unknown_profile'
   *   | 'unknown_lens'
   *   | 'unknown_rule'
   *   | 'unknown_variant'
   *   | 'invalid_rule_config'
   *   | 'invalid_semantic_facts'
   *   | 'unsupported_semantic_facts_version'
   *   | 'unavailable_facts'
   *   | 'unavailable_provider'
   * } code
   * @param {string} message
   * @param {Record<string, unknown>} [details]
   */
  constructor(code, message, details) {
    super(message);
    this.name = 'NarrativeSemanticInputError';
    this.code = code;
    if (details !== undefined) {
      this.details = details;
    }
  }
}

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * @param {unknown} value
 * @returns {string | undefined}
 */
function asNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

/**
 * @typedef {{
 *   scene_ids: string[] | null,
 *   language: string | null,
 * }} SemanticFactsVariantRoute
 */

/**
 * @typedef {{
 *   version: 1,
 *   loaded_planes: string[],
 *   loaded_roles: string[],
 *   timing:
 *     | { available: true, reason: null, diagnostic: null }
 *     | { available: false, reason: 'untimed', diagnostic: 'timing_unavailable_untimed' },
 *   selection: {
 *     variant_id: string | null,
 *     delivery_id: string | null,
 *     language: string | null,
 *     order_source: 'variant.scene_ids' | 'sequence' | 'file' | 'graph' | null,
 *     scene_order: string[],
 *     available_variants: string[],
 *     available_languages: string[],
 *     variants?: Record<string, SemanticFactsVariantRoute>,
 *   },
 *   source_files: Record<string, string>,
 *   availability: {
 *     graph: 'defined',
 *     timing: 'defined' | 'unavailable',
 *     storyworld_continuity: 'defined' | 'empty' | 'unavailable',
 *   },
 * }} SemanticFactsV1
 */

/**
 * @param {unknown} value
 * @param {string} fieldPath
 * @returns {string[]}
 */
function parseNonEmptyStringArray(value, fieldPath) {
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string' || item.trim().length === 0)) {
    throw new NarrativeSemanticInputError(
      'invalid_semantic_facts',
      `${fieldPath} must be an array of non-empty strings.`,
      { field: fieldPath },
    );
  }
  return value.map((item) => item.trim());
}

/**
 * @param {unknown} value
 * @param {string} fieldPath
 * @returns {string | null}
 */
function parseNullableNonEmptyString(value, fieldPath) {
  if (value === null) {
    return null;
  }
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new NarrativeSemanticInputError(
      'invalid_semantic_facts',
      `${fieldPath} must be a non-empty string or null.`,
      { field: fieldPath },
    );
  }
  return value.trim();
}

/**
 * @param {unknown} rawTiming
 * @returns {SemanticFactsV1['timing']}
 */
function parseSemanticFactsTiming(rawTiming) {
  if (!isRecord(rawTiming) || typeof rawTiming.available !== 'boolean') {
    throw new NarrativeSemanticInputError(
      'invalid_semantic_facts',
      'semantic_facts.timing must be an object with boolean "available".',
      { field: 'semantic_facts.timing' },
    );
  }
  if (rawTiming.available === true) {
    if (rawTiming.reason !== null) {
      throw new NarrativeSemanticInputError(
        'invalid_semantic_facts',
        `semantic_facts.timing.reason must be null when timing.available is true (got ${JSON.stringify(rawTiming.reason)}).`,
        { field: 'semantic_facts.timing.reason', value: rawTiming.reason },
      );
    }
    if (rawTiming.diagnostic !== null) {
      throw new NarrativeSemanticInputError(
        'invalid_semantic_facts',
        `semantic_facts.timing.diagnostic must be null when timing.available is true (got ${JSON.stringify(rawTiming.diagnostic)}).`,
        { field: 'semantic_facts.timing.diagnostic', value: rawTiming.diagnostic },
      );
    }
    return { available: true, reason: null, diagnostic: null };
  }

  if (rawTiming.reason !== 'untimed') {
    throw new NarrativeSemanticInputError(
      'invalid_semantic_facts',
      `semantic_facts.timing.reason must be "untimed" when timing.available is false (got ${JSON.stringify(rawTiming.reason)}).`,
      { field: 'semantic_facts.timing.reason', value: rawTiming.reason },
    );
  }
  if (rawTiming.diagnostic !== 'timing_unavailable_untimed') {
    throw new NarrativeSemanticInputError(
      'invalid_semantic_facts',
      `semantic_facts.timing.diagnostic must be "timing_unavailable_untimed" when timing.available is false (got ${JSON.stringify(rawTiming.diagnostic)}).`,
      { field: 'semantic_facts.timing.diagnostic', value: rawTiming.diagnostic },
    );
  }
  return {
    available: false,
    reason: 'untimed',
    diagnostic: 'timing_unavailable_untimed',
  };
}

/**
 * @param {unknown} rawSelection
 * @returns {SemanticFactsV1['selection']}
 */
function parseSemanticFactsSelection(rawSelection) {
  if (!isRecord(rawSelection)) {
    throw new NarrativeSemanticInputError(
      'invalid_semantic_facts',
      'semantic_facts.selection must be an object.',
      { field: 'semantic_facts.selection' },
    );
  }

  const variantId = parseNullableNonEmptyString(rawSelection.variant_id, 'semantic_facts.selection.variant_id');
  const deliveryId = parseNullableNonEmptyString(rawSelection.delivery_id, 'semantic_facts.selection.delivery_id');
  const language = parseNullableNonEmptyString(rawSelection.language, 'semantic_facts.selection.language');

  /** @type {'variant.scene_ids' | 'sequence' | 'file' | 'graph' | null} */
  let orderSource = null;
  if (rawSelection.order_source !== null) {
    if (typeof rawSelection.order_source !== 'string' || !VALID_ORDER_SOURCES_SET.has(rawSelection.order_source)) {
      throw new NarrativeSemanticInputError(
        'invalid_semantic_facts',
        `semantic_facts.selection.order_source must be one of "variant.scene_ids", "sequence", "file", "graph", or null (got ${JSON.stringify(rawSelection.order_source)}).`,
        { field: 'semantic_facts.selection.order_source', value: rawSelection.order_source },
      );
    }
    orderSource = /** @type {'variant.scene_ids' | 'sequence' | 'file' | 'graph'} */ (rawSelection.order_source);
  }

  const sceneOrder = parseNonEmptyStringArray(rawSelection.scene_order, 'semantic_facts.selection.scene_order');
  const availableVariants = parseNonEmptyStringArray(
    rawSelection.available_variants,
    'semantic_facts.selection.available_variants',
  );
  const availableLanguages = parseNonEmptyStringArray(
    rawSelection.available_languages,
    'semantic_facts.selection.available_languages',
  );

  /** @type {Record<string, SemanticFactsVariantRoute> | undefined} */
  let variants;
  if (rawSelection.variants !== undefined) {
    if (!isRecord(rawSelection.variants)) {
      throw new NarrativeSemanticInputError(
        'invalid_semantic_facts',
        'semantic_facts.selection.variants must be an object mapping variant IDs to route metadata.',
        { field: 'semantic_facts.selection.variants' },
      );
    }
    variants = {};
    for (const [id, rawRoute] of Object.entries(rawSelection.variants)) {
      if (id.trim().length === 0 || !isRecord(rawRoute)) {
        throw new NarrativeSemanticInputError(
          'invalid_semantic_facts',
          `semantic_facts.selection.variants[${JSON.stringify(id)}] must be an object.`,
          { field: `semantic_facts.selection.variants.${id}` },
        );
      }
      const routeSceneIds = rawRoute.scene_ids === null
        ? null
        : parseNonEmptyStringArray(rawRoute.scene_ids, `semantic_facts.selection.variants.${id}.scene_ids`);
      const routeLanguage = parseNullableNonEmptyString(
        rawRoute.language,
        `semantic_facts.selection.variants.${id}.language`,
      );
      variants[id] = {
        scene_ids: routeSceneIds,
        language: routeLanguage,
      };
    }
  }

  return {
    variant_id: variantId,
    delivery_id: deliveryId,
    language,
    order_source: orderSource,
    scene_order: sceneOrder,
    available_variants: availableVariants,
    available_languages: availableLanguages,
    ...(variants !== undefined ? { variants } : {}),
  };
}

/**
 * @param {unknown} rawSourceFiles
 * @returns {Record<string, string>}
 */
function parseSemanticFactsSourceFiles(rawSourceFiles) {
  if (!isRecord(rawSourceFiles)) {
    throw new NarrativeSemanticInputError(
      'invalid_semantic_facts',
      'semantic_facts.source_files must be an object mapping plane labels to relative file paths.',
      { field: 'semantic_facts.source_files' },
    );
  }
  /** @type {Record<string, string>} */
  const sourceFiles = {};
  for (const [label, filePath] of Object.entries(rawSourceFiles)) {
    if (label.trim().length === 0 || typeof filePath !== 'string' || filePath.trim().length === 0) {
      throw new NarrativeSemanticInputError(
        'invalid_semantic_facts',
        `semantic_facts.source_files[${JSON.stringify(label)}] must be a non-empty string.`,
        { field: `semantic_facts.source_files.${label}` },
      );
    }
    sourceFiles[label] = filePath;
  }
  return sourceFiles;
}

/**
 * @param {unknown} rawAvailability
 * @param {SemanticFactsV1['timing']} timing
 * @returns {SemanticFactsV1['availability']}
 */
function parseSemanticFactsAvailability(rawAvailability, timing) {
  if (!isRecord(rawAvailability)) {
    throw new NarrativeSemanticInputError(
      'invalid_semantic_facts',
      'semantic_facts.availability must be an object.',
      { field: 'semantic_facts.availability' },
    );
  }
  if (rawAvailability.graph !== 'defined') {
    throw new NarrativeSemanticInputError(
      'invalid_semantic_facts',
      `semantic_facts.availability.graph must be "defined" (got ${JSON.stringify(rawAvailability.graph)}).`,
      { field: 'semantic_facts.availability.graph', value: rawAvailability.graph },
    );
  }
  if (rawAvailability.timing !== 'defined' && rawAvailability.timing !== 'unavailable') {
    throw new NarrativeSemanticInputError(
      'invalid_semantic_facts',
      `semantic_facts.availability.timing must be "defined" or "unavailable" (got ${JSON.stringify(rawAvailability.timing)}).`,
      { field: 'semantic_facts.availability.timing', value: rawAvailability.timing },
    );
  }
  const expectedTimingAvailability = timing.available ? 'defined' : 'unavailable';
  if (rawAvailability.timing !== expectedTimingAvailability) {
    throw new NarrativeSemanticInputError(
      'invalid_semantic_facts',
      `semantic_facts.availability.timing (${JSON.stringify(rawAvailability.timing)}) disagrees with semantic_facts.timing.available (${String(timing.available)}).`,
      { field: 'semantic_facts.availability.timing', value: rawAvailability.timing },
    );
  }
  if (
    typeof rawAvailability.storyworld_continuity !== 'string' ||
    !VALID_AVAILABILITY_STATUS_SET.has(rawAvailability.storyworld_continuity)
  ) {
    throw new NarrativeSemanticInputError(
      'invalid_semantic_facts',
      `semantic_facts.availability.storyworld_continuity must be "defined", "empty", or "unavailable" (got ${JSON.stringify(rawAvailability.storyworld_continuity)}).`,
      {
        field: 'semantic_facts.availability.storyworld_continuity',
        value: rawAvailability.storyworld_continuity,
      },
    );
  }
  return {
    graph: 'defined',
    timing: rawAvailability.timing,
    storyworld_continuity: /** @type {'defined' | 'empty' | 'unavailable'} */ (
      rawAvailability.storyworld_continuity
    ),
  };
}

/**
 * Validate an optional `semantic_facts` object against the full supported version 1 contract.
 * Returns `null` when absent (legacy snapshot), or a validated typed `SemanticFactsV1` object.
 *
 * @param {unknown} rawFacts
 * @returns {SemanticFactsV1 | null}
 */
export function validateSemanticFacts(rawFacts) {
  if (rawFacts === undefined || rawFacts === null) {
    return null;
  }
  if (!isRecord(rawFacts)) {
    throw new NarrativeSemanticInputError(
      'invalid_semantic_facts',
      'semantic_facts must be an object when present.',
    );
  }
  if (rawFacts.version !== SEMANTIC_FACTS_VERSION) {
    throw new NarrativeSemanticInputError(
      'unsupported_semantic_facts_version',
      `Unsupported semantic_facts.version (${JSON.stringify(rawFacts.version)}). Supported version: ${SEMANTIC_FACTS_VERSION}.`,
      { version: rawFacts.version, supportedVersion: SEMANTIC_FACTS_VERSION },
    );
  }

  const loadedPlanes = parseNonEmptyStringArray(rawFacts.loaded_planes, 'semantic_facts.loaded_planes');
  const loadedRoles = parseNonEmptyStringArray(rawFacts.loaded_roles, 'semantic_facts.loaded_roles');
  const timing = parseSemanticFactsTiming(rawFacts.timing);
  const selection = parseSemanticFactsSelection(rawFacts.selection);
  const sourceFiles = parseSemanticFactsSourceFiles(rawFacts.source_files);
  const availability = parseSemanticFactsAvailability(rawFacts.availability, timing);

  return {
    version: 1,
    loaded_planes: loadedPlanes,
    loaded_roles: loadedRoles,
    timing,
    selection,
    source_files: sourceFiles,
    availability,
  };
}

/**
 * Determine whether declared loaded planes/roles indicate a film, storyworld, or screenplay model.
 *
 * @param {SemanticFactsV1 | null} semanticFacts
 * @returns {boolean}
 */
export function hasFilmTriggerPlane(semanticFacts) {
  if (!semanticFacts) {
    return false;
  }
  if (semanticFacts.loaded_roles.some((role) => FILM_TRIGGER_ROLES_SET.has(role))) {
    return true;
  }
  return semanticFacts.loaded_planes.some((plane) => FILM_TRIGGER_PLANES_SET.has(plane));
}

/**
 * Validate a profile value.
 *
 * @param {unknown} raw
 * @param {string} sourceLabel
 * @returns {'auto' | 'base' | 'film'}
 */
function parseProfileValue(raw, sourceLabel) {
  if (typeof raw !== 'string' || !VALID_PROFILES_SET.has(raw)) {
    throw new NarrativeSemanticInputError(
      'unknown_profile',
      `Unknown semantic profile ${JSON.stringify(raw)} from ${sourceLabel}. Valid profiles: ${SEMANTIC_PROFILES.join(', ')}.`,
      { profile: raw, validProfiles: [...SEMANTIC_PROFILES] },
    );
  }
  return /** @type {'auto' | 'base' | 'film'} */ (raw);
}

/**
 * Resolve requested profile, precedence source, and concrete effective profile.
 * Precedence: explicit profile > config profile > 'auto'.
 *
 * @param {{
 *   requestedProfile?: unknown,
 *   configProfile?: unknown,
 *   semanticFacts: SemanticFactsV1 | null,
 * }} params
 * @returns {{
 *   profile: 'auto' | 'base' | 'film',
 *   profileSource: 'explicit' | 'config' | 'auto',
 *   effectiveProfile: 'base' | 'film',
 *   explicitFilmRequest: boolean,
 * }}
 */
export function resolveSemanticProfile(params) {
  /** @type {'auto' | 'base' | 'film'} */
  let profile = 'auto';
  /** @type {'explicit' | 'config' | 'auto'} */
  let profileSource = 'auto';

  if (params.requestedProfile !== undefined) {
    profile = parseProfileValue(params.requestedProfile, 'profile option');
    profileSource = 'explicit';
  } else if (params.configProfile !== undefined) {
    profile = parseProfileValue(params.configProfile, 'config.profile');
    profileSource = 'config';
  }

  if (profile === 'base') {
    return {
      profile,
      profileSource,
      effectiveProfile: 'base',
      explicitFilmRequest: false,
    };
  }
  if (profile === 'film') {
    return {
      profile,
      profileSource,
      effectiveProfile: 'film',
      explicitFilmRequest: true,
    };
  }

  // `auto` inspects declared loaded film/storyworld/screenplay planes when semantic_facts is present.
  const effectiveProfile = hasFilmTriggerPlane(params.semanticFacts) ? 'film' : 'base';
  return {
    profile: 'auto',
    profileSource,
    effectiveProfile,
    explicitFilmRequest: false,
  };
}

/**
 * Build the combined base engine rules (declarative YAML + built-in custom rules when not already provided).
 *
 * @param {readonly any[]} loadedRules
 * @param {Map<any, any> | undefined} loadedExtensions
 * @param {boolean} includeBuiltinCustomRules
 */
function assembleBaseEngineRules(loadedRules, loadedExtensions, includeBuiltinCustomRules) {
  const existingIds = new Set(loadedRules.map((rule) => rule.id));
  const rules = [...loadedRules];
  const extensions = new Map(loadedExtensions ?? []);

  if (includeBuiltinCustomRules) {
    for (const customRule of BUILTIN_BASE_CUSTOM_RULES) {
      if (!existingIds.has(customRule.id)) {
        rules.push(customRule);
        existingIds.add(customRule.id);
      }
    }
  }
  for (const [spec, fn] of BUILTIN_BASE_EXTENSIONS.entries()) {
    if (!extensions.has(spec)) {
      extensions.set(spec, fn);
    }
  }

  return { rules, extensions };
}

/**
 * List the canonical rule catalog from parsed base rules plus continuity/lens descriptors.
 *
 * @param {readonly any[]} loadedRules
 * @param {{
 *   includeBuiltinCustomRules?: boolean,
 *   customKindLabel?: 'custom' | 'programmatic',
 *   profile?: 'all' | 'base' | 'film',
 * }} [options]
 */
export function listCatalogRules(loadedRules, options = {}) {
  const includeBuiltinCustomRules = options.includeBuiltinCustomRules ?? true;
  const customKindLabel = options.customKindLabel ?? 'custom';
  const profileFilter = options.profile ?? 'all';

  const { rules: baseRules } = assembleBaseEngineRules(loadedRules, undefined, includeBuiltinCustomRules);
  const catalog = baseRules.map((rule) => ({
    id: rule.id,
    severity: rule.severity,
    description: rule.description,
    kind: /** @type {'declarative' | 'custom' | 'programmatic' | 'lens'} */ (
      rule.check?.custom ? customKindLabel : 'declarative'
    ),
    profiles: ['base', 'film'],
  }));

  for (const lens of LENS_RULE_DESCRIPTORS) {
    catalog.push({
      id: lens.id,
      severity: lens.severity,
      description: lens.description,
      kind: 'lens',
      profiles: [...lens.profiles],
    });
  }

  if (profileFilter === 'base') {
    return catalog.filter((entry) => entry.profiles.includes('base'));
  }
  if (profileFilter === 'film') {
    return catalog.filter((entry) => entry.profiles.includes('film'));
  }
  return catalog;
}

/**
 * Validate and normalize requested lens IDs in canonical catalog order.
 *
 * @param {unknown} lenses
 * @param {string} sourceLabel
 * @returns {string[]}
 */
function normalizeRequestedLenses(lenses, sourceLabel) {
  if (lenses === undefined) {
    return [];
  }
  if (!Array.isArray(lenses)) {
    throw new NarrativeSemanticInputError(
      'unknown_lens',
      `${sourceLabel} must be an array of lens ID strings.`,
    );
  }
  /** @type {string[]} */
  const unknown = [];
  const requested = new Set();

  for (const item of lenses) {
    if (typeof item !== 'string' || !STRUCTURAL_LENS_SET.has(item)) {
      unknown.push(String(item));
    } else {
      requested.add(item);
    }
  }

  if (unknown.length > 0) {
    throw new NarrativeSemanticInputError(
      'unknown_lens',
      `Unknown semantic lens(es): ${unknown.join(', ')}. Valid lenses: ${STRUCTURAL_LENS_RULE_IDS.join(', ')}.`,
      { unknownLenses: unknown, validLenses: [...STRUCTURAL_LENS_RULE_IDS] },
    );
  }

  return LENS_RULE_DESCRIPTORS.map((d) => d.id).filter((id) => requested.has(id));
}

/**
 * Validate a config's `rules` override map against known rule IDs and valid severities.
 *
 * @param {Record<string, any>} config
 * @param {ReadonlySet<string>} knownRuleIds
 * @returns {Map<string, 'off' | 'error' | 'warn' | 'info'>}
 */
function parseRuleOverrides(config, knownRuleIds) {
  /** @type {Map<string, 'off' | 'error' | 'warn' | 'info'>} */
  const overrides = new Map();
  if (config.rules === undefined || config.rules === null) {
    return overrides;
  }
  if (!isRecord(config.rules)) {
    throw new NarrativeSemanticInputError(
      'invalid_rule_config',
      'Semantic config "rules" must be a mapping of rule IDs to severities.',
    );
  }

  /** @type {string[]} */
  const unknownRules = [];
  for (const [ruleId, rawValue] of Object.entries(config.rules)) {
    if (!knownRuleIds.has(ruleId)) {
      unknownRules.push(ruleId);
      continue;
    }
    const effective = typeof rawValue === 'string'
      ? rawValue
      : isRecord(rawValue)
        ? rawValue.severity
        : undefined;
    if (effective !== 'off' && !VALID_SEVERITIES_SET.has(/** @type {string} */ (effective))) {
      throw new NarrativeSemanticInputError(
        'invalid_rule_config',
        `Invalid severity override for rule "${ruleId}": ${JSON.stringify(rawValue)}. Expected "off", "error", "warn", "info", or { severity }.`,
        { ruleId, value: rawValue },
      );
    }
    overrides.set(ruleId, /** @type {'off' | 'error' | 'warn' | 'info'} */ (effective));
  }

  if (unknownRules.length > 0) {
    throw new NarrativeSemanticInputError(
      'unknown_rule',
      `Unknown semantic rule(s) in config: ${unknownRules.join(', ')}. Valid rules: ${[...knownRuleIds].join(', ')}.`,
      { unknownRules, validRules: [...knownRuleIds] },
    );
  }

  return overrides;
}

/**
 * Deterministic issue comparator shared by all Narrative semantic checker surfaces.
 *
 * @param {any} a
 * @param {any} b
 * @returns {number}
 */
export function compareSemanticIssues(a, b) {
  return (
    (SEVERITY_RANK[a.severity] ?? 99) - (SEVERITY_RANK[b.severity] ?? 99) ||
    a.ruleId.localeCompare(b.ruleId) ||
    (a.file ?? '').localeCompare(b.file ?? '') ||
    (a.path ?? '').localeCompare(b.path ?? '') ||
    (a.entityId ?? '').localeCompare(b.entityId ?? '') ||
    (a.targetId ?? '').localeCompare(b.targetId ?? '') ||
    a.message.localeCompare(b.message)
  );
}

/**
 * Resolve the selected delivery scope from validated `semantic_facts` and caller selectors.
 * Validates unknown variant IDs, projects per-variant scene order and language from common
 * `semantic_facts.selection.variants`, and explicitly marks route facts unavailable when a
 * snapshot lacks per-variant route facts rather than silently falling back to defaults.
 *
 * @param {SemanticFactsV1 | null} semanticFacts
 * @param {{ variantId?: string | null, language?: string | null }} selection
 * @returns {{
 *   variant_id: string | null,
 *   language: string | null,
 *   order_source: 'variant.scene_ids' | 'sequence' | 'file' | 'graph' | null,
 *   scene_order: string[],
 *   route_facts_status: 'defined' | 'unavailable',
 *   route_facts_reason: 'missing_semantic_facts' | 'missing_variant_route_facts' | null,
 *   available_variants: string[],
 *   available_languages: string[],
 *   variant_omission_reason: string | null,
 *   language_omission_reason: string | null,
 * }}
 */
export function resolveSelectedScope(semanticFacts, selection) {
  const requestedVariantId = asNonEmptyString(selection.variantId) ?? null;
  const requestedLanguage = asNonEmptyString(selection.language) ?? null;

  if (semanticFacts === null) {
    return {
      variant_id: requestedVariantId,
      language: requestedLanguage,
      order_source: null,
      scene_order: [],
      route_facts_status: 'unavailable',
      route_facts_reason: 'missing_semantic_facts',
      available_variants: [],
      available_languages: [],
      variant_omission_reason: requestedVariantId !== null ? null : 'missing_semantic_facts',
      language_omission_reason: requestedLanguage !== null ? null : 'missing_semantic_facts',
    };
  }

  const factSelection = semanticFacts.selection;
  const availableVariants = [...factSelection.available_variants];
  const availableLanguages = [...factSelection.available_languages];

  if (requestedVariantId !== null && !availableVariants.includes(requestedVariantId)) {
    const note = availableVariants.length > 0
      ? ` Available variants: ${availableVariants.join(', ')}.`
      : ' No variants are declared in delivery.variants.';
    throw new NarrativeSemanticInputError(
      'unknown_variant',
      `Unknown variant_id "${requestedVariantId}".${note}`,
      { variantId: requestedVariantId, availableVariants },
    );
  }

  const effectiveVariantId = requestedVariantId ?? factSelection.variant_id;
  /** @type {'variant.scene_ids' | 'sequence' | 'file' | 'graph' | null} */
  let orderSource = factSelection.order_source;
  /** @type {string[]} */
  let sceneOrder = [...factSelection.scene_order];
  /** @type {string | null} */
  let effectiveLanguage = requestedLanguage ?? factSelection.language;
  /** @type {'defined' | 'unavailable'} */
  let routeFactsStatus = 'defined';
  /** @type {'missing_semantic_facts' | 'missing_variant_route_facts' | null} */
  let routeFactsReason = null;

  if (requestedVariantId !== null) {
    const variantRoutes = factSelection.variants;
    if (variantRoutes && Object.hasOwn(variantRoutes, requestedVariantId)) {
      const variantRoute = variantRoutes[requestedVariantId];
      if (variantRoute.scene_ids !== null) {
        orderSource = 'variant.scene_ids';
        sceneOrder = [...variantRoute.scene_ids];
      } else {
        orderSource = factSelection.order_source;
        sceneOrder = [...factSelection.scene_order];
      }
      effectiveLanguage = requestedLanguage ?? variantRoute.language;
    } else if (factSelection.variant_id === requestedVariantId) {
      orderSource = factSelection.order_source;
      sceneOrder = [...factSelection.scene_order];
      effectiveLanguage = requestedLanguage ?? factSelection.language;
    } else {
      orderSource = null;
      sceneOrder = [];
      effectiveLanguage = requestedLanguage;
      routeFactsStatus = 'unavailable';
      routeFactsReason = 'missing_variant_route_facts';
    }
  }

  const variantOmissionReason = effectiveVariantId !== null
    ? null
    : availableVariants.length === 0
      ? 'no_variants_declared'
      : 'not_selected';

  const languageOmissionReason = effectiveLanguage !== null
    ? null
    : routeFactsReason !== null
      ? routeFactsReason
      : availableLanguages.length === 0
        ? 'no_languages_declared'
        : 'not_selected';

  return {
    variant_id: effectiveVariantId,
    language: effectiveLanguage,
    order_source: orderSource,
    scene_order: sceneOrder,
    route_facts_status: routeFactsStatus,
    route_facts_reason: routeFactsReason,
    available_variants: availableVariants,
    available_languages: availableLanguages,
    variant_omission_reason: variantOmissionReason,
    language_omission_reason: languageOmissionReason,
  };
}

/**
 * Evaluate Narrative semantic rules across profiles, overrides, and registered pure rule providers.
 *
 * @param {{
 *   model: any,
 *   semanticFacts?: Record<string, any> | null,
 *   rules: readonly any[],
 *   extensions?: Map<any, any>,
 *   includeBuiltinCustomRules?: boolean,
 *   config?: Record<string, any>,
 *   configPath?: string | null,
 *   profile?: 'auto' | 'base' | 'film' | string,
 *   lenses?: readonly string[],
 *   strict?: boolean,
 *   variantId?: string | null,
 *   language?: string | null,
 *   providers?: ReadonlyMap<string, (context: {
 *     ruleId: string,
 *     severity: 'error' | 'warn' | 'info',
 *     overrideApplied: boolean,
 *     semanticFacts: SemanticFactsV1 | null,
 *     selectedScope: ReturnType<typeof resolveSelectedScope>,
 *   }) =>
 *     | Array<{
 *         ruleId?: string,
 *         severity?: 'error' | 'warn' | 'info',
 *         message: string,
 *         entityId?: string,
 *         targetId?: string,
 *         file?: string,
 *         path?: string,
 *         code?: string,
 *         status?: 'violation' | 'indeterminate' | 'incomplete' | 'unreachable',
 *         coverage?: 'complete' | 'partial',
 *         scope?: Record<string, unknown>,
 *         details?: Record<string, unknown>,
 *       }>
 *     | {
 *         findings: Array<{
 *           ruleId?: string,
 *           severity?: 'error' | 'warn' | 'info',
 *           message: string,
 *           entityId?: string,
 *           targetId?: string,
 *           file?: string,
 *           path?: string,
 *           code?: string,
 *           status?: 'violation' | 'indeterminate' | 'incomplete' | 'unreachable',
 *           coverage?: 'complete' | 'partial',
 *           scope?: Record<string, unknown>,
 *           details?: Record<string, unknown>,
 *         }>,
 *         coverage?: 'complete' | 'partial',
 *         status?: 'complete' | 'incomplete',
 *       }>,
 * }} input
 */
export function evaluateNarrativeSemantics(input) {
  const config = isRecord(input.config) ? input.config : {};
  const strict = Boolean(input.strict);
  const includeBuiltinCustomRules = input.includeBuiltinCustomRules ?? true;
  const semanticFacts = validateSemanticFacts(
    input.semanticFacts !== undefined ? input.semanticFacts : input.model?.semantic_facts,
  );

  const { rules: baseRules, extensions } = assembleBaseEngineRules(
    input.rules,
    input.extensions,
    includeBuiltinCustomRules,
  );
  const baseRuleIds = baseRules.map((rule) => rule.id);
  const knownRuleIds = new Set([...baseRuleIds, ...STRUCTURAL_LENS_RULE_IDS]);

  const overrides = parseRuleOverrides(config, knownRuleIds);
  const configLenses = normalizeRequestedLenses(config.lenses, 'config.lenses');
  const explicitLenses = normalizeRequestedLenses(input.lenses, 'lenses');
  const requestedLensesSet = new Set([...configLenses, ...explicitLenses]);

  const profileResolution = resolveSemanticProfile({
    requestedProfile: input.profile,
    configProfile: config.profile,
    semanticFacts,
  });

  // Determine ordered candidate rule IDs in canonical catalog order:
  // 1. Base rules (in rule-pack order)
  // 2. Film continuity + requested opt-in lenses (in LENS_RULE_DESCRIPTORS canonical order, deduplicated against base rules)
  const baseRuleIdSet = new Set(baseRuleIds);
  const selectedLensIds = LENS_RULE_DESCRIPTORS
    .map((descriptor) => descriptor.id)
    .filter((id) => {
      if (baseRuleIdSet.has(id)) {
        return false;
      }
      if (requestedLensesSet.has(id)) {
        return true;
      }
      return profileResolution.effectiveProfile === 'film' && FILM_CONTINUITY_RULE_SET.has(id);
    });

  const resolvedRuleIds = [...baseRuleIds, ...selectedLensIds];
  const providers = input.providers ?? new Map();
  /** @type {ReturnType<typeof extractStoryIntegrityDataFromBuiltModel> | null} */
  let cachedStoryIntegrityData = null;

  /**
   * Built-in provider fallback for the four shared story-integrity checks when the caller
   * (such as the portable CLI) does not override them in `input.providers`.
   *
   * @param {string} lensId
   */
  const getBuiltinSharedProvider = (lensId) => {
    if (!SHARED_STORY_INTEGRITY_RULE_SET.has(lensId)) {
      return undefined;
    }
    return (/** @type {any} */ context) => {
      if (cachedStoryIntegrityData === null) {
        cachedStoryIntegrityData = extractStoryIntegrityDataFromBuiltModel(input.model);
      }
      const isVisitScoped = lensId === 'scene_bearer_absent';
      const deliveryScope = isVisitScoped
        ? resolveDeliveryScopeOptions(cachedStoryIntegrityData, context.selectedScope.variant_id)
        : undefined;
      const hasGraph =
        cachedStoryIntegrityData.entrySceneId !== null ||
        cachedStoryIntegrityData.endingSceneIds.size > 0 ||
        cachedStoryIntegrityData.transitions.length > 0;
      const evaluationMode = isVisitScoped
        ? deliveryScope?.deliveryVisits !== undefined || deliveryScope?.selectedSceneIds !== undefined
          ? 'linear'
          : hasGraph
            ? 'graph'
            : 'linear'
        : null;
      return evaluateSharedStoryIntegrityRule(lensId, cachedStoryIntegrityData, deliveryScope).map(
        (finding) => ({
          ...finding,
          scope: {
            variant_id: isVisitScoped ? context.selectedScope.variant_id : null,
            language: context.selectedScope.language,
            order_source: isVisitScoped ? context.selectedScope.order_source : null,
            evaluation_mode: evaluationMode,
          },
        }),
      );
    };
  };

  // Check timing availability from validated semantic_facts.
  /** @type {{ available: false, reason: 'untimed', diagnostic: 'timing_unavailable_untimed' } | undefined} */
  const timingUnavailable = semanticFacts !== null && !semanticFacts.timing.available
    ? {
      available: false,
      reason: semanticFacts.timing.reason,
      diagnostic: semanticFacts.timing.diagnostic,
    }
    : undefined;

  const selectedScope = resolveSelectedScope(semanticFacts, {
    variantId: input.variantId ?? null,
    language: input.language ?? null,
  });

  /** @type {string[]} */
  const activeRules = [];
  /** @type {Array<{ id: string, reason: 'disabled' }>} */
  const skippedRules = [];
  /** @type {Array<{ id: string, reason: 'provider_unavailable' | 'missing_semantic_facts' | 'timing_unavailable_untimed' }>} */
  const unavailableRules = [];

  /** @type {any[]} */
  const activeBaseEngineRules = [];
  /** @type {Array<{ id: string, severity: 'error' | 'warn' | 'info', overrideApplied: boolean, provider: any }>} */
  const activeProviderRules = [];
  /** @type {Array<{ id: string, reason: 'provider_unavailable' | 'missing_semantic_facts' }>} */
  const blockingExplicitUnavailable = [];

  // 1. Partition base engine rules (declarative + built-in custom).
  for (const rule of baseRules) {
    const override = overrides.get(rule.id);
    if (override === 'off') {
      skippedRules.push({ id: rule.id, reason: 'disabled' });
      continue;
    }
    if (rule.id === 'timebox-ordering' && timingUnavailable) {
      unavailableRules.push({ id: rule.id, reason: 'timing_unavailable_untimed' });
      continue;
    }
    activeRules.push(rule.id);
    activeBaseEngineRules.push(rule);
  }

  // 2. Partition film continuity and opt-in lens rules.
  for (const lensId of selectedLensIds) {
    const descriptor = LENS_DESCRIPTOR_BY_ID.get(lensId);
    if (!descriptor) {
      continue;
    }
    const override = overrides.get(lensId);
    if (override === 'off') {
      skippedRules.push({ id: lensId, reason: 'disabled' });
      continue;
    }

    const isExplicitlyRequested = requestedLensesSet.has(lensId)
      || (profileResolution.explicitFilmRequest && FILM_CONTINUITY_RULE_SET.has(lensId));
    const provider = providers.get(lensId) ?? getBuiltinSharedProvider(lensId);
    const factsStatus = semanticFacts === null
      ? 'missing'
      : descriptor.requiresFacts === 'storyworld_continuity'
        ? (semanticFacts.availability?.storyworld_continuity ?? 'unavailable')
        : 'defined';

    if (semanticFacts === null && descriptor.requiresFacts === 'storyworld_continuity') {
      unavailableRules.push({ id: lensId, reason: 'missing_semantic_facts' });
      if (isExplicitlyRequested) {
        blockingExplicitUnavailable.push({ id: lensId, reason: 'missing_semantic_facts' });
      }
      continue;
    }

    if (!provider || (descriptor.requiresFacts === 'storyworld_continuity' && factsStatus === 'unavailable')) {
      const reason = !provider ? 'provider_unavailable' : 'missing_semantic_facts';
      unavailableRules.push({ id: lensId, reason });
      if (isExplicitlyRequested) {
        blockingExplicitUnavailable.push({ id: lensId, reason });
      }
      continue;
    }

    const effectiveSeverity = override ?? descriptor.severity;
    activeRules.push(lensId);
    activeProviderRules.push({
      id: lensId,
      severity: effectiveSeverity,
      overrideApplied: override !== undefined,
      provider,
    });
  }

  // Legacy snapshot in `auto` mode: report film continuity rules explicitly as unavailable coverage.
  if (semanticFacts === null && profileResolution.profile === 'auto') {
    const alreadyListed = new Set(unavailableRules.map((item) => item.id));
    for (const filmRuleId of FILM_CONTINUITY_RULE_IDS) {
      if (overrides.get(filmRuleId) === 'off' || alreadyListed.has(filmRuleId)) {
        continue;
      }
      unavailableRules.push({ id: filmRuleId, reason: 'missing_semantic_facts' });
    }
  }

  // Explicit request for unavailable profile/lenses/facts -> fail loudly (exit 2), no passing verdict.
  if (blockingExplicitUnavailable.length > 0) {
    const firstReason = blockingExplicitUnavailable[0].reason;
    const missingIds = blockingExplicitUnavailable.map((entry) => entry.id);
    if (firstReason === 'missing_semantic_facts') {
      throw new NarrativeSemanticInputError(
        'unavailable_facts',
        `Requested semantic rule(s) require semantic_facts version ${SEMANTIC_FACTS_VERSION}, which is unavailable: ${missingIds.join(', ')}.`,
        { unavailableRules: blockingExplicitUnavailable },
      );
    }
    throw new NarrativeSemanticInputError(
      'unavailable_provider',
      `Requested semantic rule(s) have no registered provider in this runtime: ${missingIds.join(', ')}.`,
      { unavailableRules: blockingExplicitUnavailable },
    );
  }

  // 3. Evaluate active base rules through @archally/semantic-checker.
  const adapted = toNarrativeCheckableModel(input.model);
  /** @type {Record<string, any>} */
  const engineRuleConfig = {};
  for (const [ruleId, severity] of overrides.entries()) {
    engineRuleConfig[ruleId] = severity;
  }
  const rawBaseIssues = activeBaseEngineRules.length > 0
    ? runChecker(adapted.checkableModel, activeBaseEngineRules, { rules: engineRuleConfig }, extensions)
    : [];

  /** @type {any[]} */
  const projectedIssues = rawBaseIssues.map((issue) => {
    const mapped = issue.entityId ? adapted.subjectMap.get(issue.entityId) : undefined;
    if (mapped) {
      return {
        ruleId: issue.ruleId,
        severity: issue.severity,
        message: issue.message,
        entityId: mapped.entityId,
        ...(mapped.targetId !== undefined ? { targetId: mapped.targetId } : {}),
        ...(mapped.file !== undefined ? { file: mapped.file } : {}),
        ...(mapped.path !== undefined ? { path: mapped.path } : {}),
      };
    }

    const authored = issue.entityId ? adapted.authoredById.get(issue.entityId) : undefined;
    const file = issue.file !== undefined ? issue.file : authored?.location?.file;
    const yamlPath = authored?.location?.path;

    return {
      ruleId: issue.ruleId,
      severity: issue.severity,
      message: issue.message,
      ...(issue.entityId !== undefined ? { entityId: issue.entityId } : {}),
      ...(file !== undefined ? { file } : {}),
      ...(yamlPath !== undefined ? { path: yamlPath } : {}),
    };
  });

  // 4. Evaluate active provider-backed continuity and lens rules.
  /** @type {Set<string>} */
  const incompleteRuleSet = new Set();
  for (const entry of activeProviderRules) {
    const outcome = entry.provider({
      ruleId: entry.id,
      severity: entry.severity,
      overrideApplied: entry.overrideApplied,
      semanticFacts,
      selectedScope,
    });
    const emitted = Array.isArray(outcome)
      ? outcome
      : isRecord(outcome) && Array.isArray(outcome.findings)
        ? outcome.findings
        : [];
    if (
      !Array.isArray(outcome) &&
      isRecord(outcome) &&
      (outcome.coverage === 'partial' || outcome.status === 'incomplete')
    ) {
      incompleteRuleSet.add(entry.id);
    }
    for (const rawFinding of emitted) {
      if (rawFinding.status === 'incomplete' || rawFinding.coverage === 'partial') {
        incompleteRuleSet.add(entry.id);
      }
      const findingSeverity = entry.overrideApplied
        ? entry.severity
        : (rawFinding.severity ?? entry.severity);
      projectedIssues.push({
        ruleId: rawFinding.ruleId ?? entry.id,
        severity: findingSeverity,
        message: rawFinding.message,
        ...(rawFinding.entityId !== undefined ? { entityId: rawFinding.entityId } : {}),
        ...(rawFinding.targetId !== undefined ? { targetId: rawFinding.targetId } : {}),
        ...(rawFinding.file !== undefined ? { file: rawFinding.file } : {}),
        ...(rawFinding.path !== undefined ? { path: rawFinding.path } : {}),
        ...(rawFinding.code !== undefined ? { code: rawFinding.code } : {}),
        ...(rawFinding.status !== undefined ? { status: rawFinding.status } : {}),
        ...(rawFinding.coverage !== undefined ? { coverage: rawFinding.coverage } : {}),
        ...(rawFinding.scope !== undefined ? { scope: rawFinding.scope } : {}),
        ...(rawFinding.details !== undefined ? { details: rawFinding.details } : {}),
      });
    }
  }

  // 5. Deduplicate within the report by rule + occurrence (file, path, entityId) + related target.
  /** @type {Set<string>} */
  const seenIssueKeys = new Set();
  /** @type {any[]} */
  const issues = [];
  for (const issue of projectedIssues) {
    const dedupeKey = `${issue.ruleId}|${issue.file ?? ''}|${issue.path ?? ''}|${issue.entityId ?? ''}|${issue.targetId ?? ''}`;
    if (seenIssueKeys.has(dedupeKey)) {
      continue;
    }
    seenIssueKeys.add(dedupeKey);
    issues.push(issue);
  }

  issues.sort(compareSemanticIssues);

  const counts = {
    error: issues.filter((issue) => issue.severity === 'error').length,
    warn: issues.filter((issue) => issue.severity === 'warn').length,
    info: issues.filter((issue) => issue.severity === 'info').length,
  };

  const passed = counts.error === 0 && (!strict || counts.warn === 0);
  const declarativeRulesCount = baseRules.filter((rule) => !rule.check?.custom).length;
  const customRulesCount = baseRules.length - declarativeRulesCount;

  // Compute film continuity coverage status.
  const filmUnavailableEntries = unavailableRules.filter((entry) => FILM_CONTINUITY_RULE_SET.has(entry.id));
  const incompleteRules = selectedLensIds.filter((id) => incompleteRuleSet.has(id));
  const incompleteFilmRules = incompleteRules.filter((id) => FILM_CONTINUITY_RULE_SET.has(id));
  const filmCoverage = filmUnavailableEntries.length > 0
    ? {
      film: /** @type {const} */ ('unavailable'),
      reason: filmUnavailableEntries[0].reason,
      ...(incompleteRules.length > 0 ? { incomplete_rules: incompleteRules } : {}),
    }
    : incompleteFilmRules.length > 0
      ? {
        film: /** @type {const} */ ('partial'),
        reason: /** @type {const} */ ('search_budget_exhausted'),
        incomplete_rules: incompleteRules,
      }
      : profileResolution.effectiveProfile === 'film'
        ? {
          film: /** @type {const} */ ('complete'),
          ...(incompleteRules.length > 0 ? { incomplete_rules: incompleteRules } : {}),
        }
        : {
          film: /** @type {const} */ ('not_applicable'),
          ...(incompleteRules.length > 0 ? { incomplete_rules: incompleteRules } : {}),
        };

  return {
    status: /** @type {const} */ ('checked'),
    profile: profileResolution.profile,
    profile_source: profileResolution.profileSource,
    effective_profile: profileResolution.effectiveProfile,
    selected_scope: selectedScope,
    facts_version: semanticFacts ? SEMANTIC_FACTS_VERSION : null,
    ...(timingUnavailable ? { timing: timingUnavailable } : {}),
    rules_loaded: resolvedRuleIds.length,
    declarative_rules: declarativeRulesCount,
    custom_rules: customRulesCount,
    programmatic_rules: customRulesCount,
    rules_evaluated: activeRules.length,
    rules_disabled: skippedRules.length,
    rules_unavailable: unavailableRules.length,
    rule_ids: resolvedRuleIds,
    active_rules: activeRules,
    skipped_rules: skippedRules,
    unavailable_rules: unavailableRules,
    coverage: filmCoverage,
    entities: adapted.authoredEntityCount,
    relations: adapted.authoredRelationCount,
    strict,
    config_path: input.configPath ?? null,
    counts,
    passed,
    exit_code: /** @type {0 | 1} */ (passed ? 0 : 1),
    issues,
  };
}
