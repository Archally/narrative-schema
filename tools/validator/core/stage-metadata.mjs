// SPDX-License-Identifier: Apache-2.0
// @ts-check

import { releaseAtLeast } from './suite-releases.mjs';

export const STAGE_ANNOTATIONS_MIN_RELEASE = '1.8.12';

/** @param {unknown} release */
export function supportsStageAnnotations(release) {
  return releaseAtLeast(release, STAGE_ANNOTATIONS_MIN_RELEASE);
}

export const TIMEBOX_BASIS_VALUES = /*#__PURE__*/ Object.freeze([
  'estimate',
  'measured',
  'booked',
]);

/**
 * @typedef {'estimate' | 'measured' | 'booked'} TimeboxBasis
 * @typedef {{
 *   layer: 'structure';
 *   code: 'intent_age_range_inverted';
 *   severity: 'error';
 *   file: string;
 *   path: '/audience/age_range';
 *   pointerLabel: 'intent';
 *   section: 'cross';
 *   message: string;
 * }} AudienceAgeRangeFinding
 * @typedef {{
 *   min: number | null;
 *   target: number | null;
 *   max: number | null;
 *   basis: TimeboxBasis | null;
 *   basis_note: string | null;
 * }} AuthoredSceneBudget
 * @typedef {{
 *   minutes: number | null;
 *   source: 'override' | 'timebox' | 'measured' | null;
 *   overridden: boolean;
 *   basis: TimeboxBasis | null;
 *   basis_note: string | null;
 * }} EffectiveSceneBudget
 * @typedef {{
 *   authored: AuthoredSceneBudget;
 *   effective: EffectiveSceneBudget;
 * }} ResolvedSceneBudget
 * @typedef {{
 *   scene_ref: string;
 *   authored: AuthoredSceneBudget;
 *   effective: EffectiveSceneBudget;
 * }} VariantSceneBudgetEntry
 */

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/**
 * @param {unknown} value
 * @returns {value is TimeboxBasis}
 */
export function isTimeboxBasis(value) {
  if (value === 'estimate') {
    return true;
  }
  if (value === 'measured') {
    return true;
  }
  return value === 'booked';
}

/**
 * Reject `min > max` on `intent/intent.yaml` `/audience/age_range`.
 *
 * @param {Record<string, unknown> | undefined} intentDoc
 * @param {string} intentFile
 * @returns {AudienceAgeRangeFinding[]}
 */
export function collectAudienceAgeRangeFindings(intentDoc, intentFile) {
  const ageRange = isRecord(intentDoc?.['audience']) ? intentDoc['audience']['age_range'] : undefined;
  if (!isRecord(ageRange)) {
    return [];
  }
  const min = ageRange['min'];
  const max = ageRange['max'];
  if (!Number.isFinite(min)) {
    return [];
  }
  if (!Number.isFinite(max)) {
    return [];
  }
  if (/** @type {number} */ (min) <= /** @type {number} */ (max)) {
    return [];
  }
  return [{
    layer: 'structure',
    code: 'intent_age_range_inverted',
    severity: 'error',
    file: intentFile,
    path: '/audience/age_range',
    pointerLabel: 'intent',
    section: 'cross',
    message: `Intent: audience.age_range min (${min}) > max (${max})`,
  }];
}

/**
 * Resolve authored and effective scene budgets for a scene and optional variant override.
 * Overriding `timebox_minutes` yields unknown effective basis (`null`) while keeping authored metadata.
 *
 * @param {Record<string, unknown> | undefined} scene
 * @param {Record<string, unknown> | undefined} override
 * @returns {ResolvedSceneBudget}
 */
export function resolveEffectiveSceneBudget(scene, override) {
  const timebox = isRecord(scene) && isRecord(scene['timebox']) ? scene['timebox'] : undefined;
  /** @type {AuthoredSceneBudget} */
  const authored = {
    min: timebox && Number.isFinite(timebox['min']) ? /** @type {number} */ (timebox['min']) : null,
    target: timebox && Number.isFinite(timebox['target']) ? /** @type {number} */ (timebox['target']) : null,
    max: timebox && Number.isFinite(timebox['max']) ? /** @type {number} */ (timebox['max']) : null,
    basis: timebox && isTimeboxBasis(timebox['basis']) ? timebox['basis'] : null,
    basis_note: timebox && typeof timebox['basis_note'] === 'string' ? timebox['basis_note'] : null,
  };

  const overrideMinutes = isRecord(override) ? override['timebox_minutes'] : undefined;
  if (Number.isFinite(overrideMinutes)) {
    return {
      authored,
      effective: { minutes: /** @type {number} */ (overrideMinutes), source: 'override', overridden: true, basis: null, basis_note: null },
    };
  }
  if (authored.target !== null) {
    return {
      authored,
      effective: { minutes: authored.target, source: 'timebox', overridden: false, basis: authored.basis, basis_note: authored.basis_note },
    };
  }
  const measuredSeconds = isRecord(scene) ? scene['duration_seconds'] : undefined;
  if (Number.isFinite(measuredSeconds)) {
    return {
      authored,
      effective: { minutes: /** @type {number} */ (measuredSeconds) / 60, source: 'measured', overridden: false, basis: null, basis_note: null },
    };
  }
  return {
    authored,
    effective: { minutes: null, source: null, overridden: false, basis: null, basis_note: null },
  };
}

/**
 * Resolve authored and effective budgets for every selected scene of one delivery variant.
 *
 * @param {Record<string, unknown> | undefined} scenesDoc
 * @param {Record<string, unknown> | undefined} variantDoc
 * @returns {VariantSceneBudgetEntry[]}
 */
export function resolveVariantSceneBudgets(scenesDoc, variantDoc) {
  /** @type {Map<string, Record<string, unknown>>} */
  const scenesById = new Map();
  const rawScenes = isRecord(scenesDoc) ? scenesDoc['scenes'] : undefined;
  if (Array.isArray(rawScenes)) {
    for (const rawScene of rawScenes) {
      if (!isRecord(rawScene)) {
        continue;
      }
      const id = rawScene['id'];
      if (typeof id !== 'string') {
        continue;
      }
      if (id.length === 0) {
        continue;
      }
      scenesById.set(id, rawScene);
    }
  }
  const selection = isRecord(variantDoc) ? variantDoc['scene_selection'] : undefined;
  if (!isRecord(selection)) {
    return [];
  }
  /** @type {Map<string, Record<string, unknown>>} */
  const overridesByScene = new Map();
  const rawOverrides = selection['overrides'];
  if (Array.isArray(rawOverrides)) {
    for (const rawOverride of rawOverrides) {
      if (!isRecord(rawOverride)) {
        continue;
      }
      const ref = rawOverride['scene_ref'];
      if (typeof ref !== 'string') {
        continue;
      }
      if (ref.length === 0) {
        continue;
      }
      overridesByScene.set(ref, rawOverride);
    }
  }
  const rawSceneIds = selection['scene_ids'];
  if (!Array.isArray(rawSceneIds)) {
    return [];
  }
  /** @type {Set<string>} */
  const seen = new Set();
  /** @type {VariantSceneBudgetEntry[]} */
  const entries = [];
  for (const sceneId of rawSceneIds) {
    if (typeof sceneId !== 'string') {
      continue;
    }
    if (seen.has(sceneId)) {
      continue;
    }
    seen.add(sceneId);
    const resolved = resolveEffectiveSceneBudget(scenesById.get(sceneId), overridesByScene.get(sceneId));
    entries.push({ scene_ref: sceneId, authored: resolved.authored, effective: resolved.effective });
  }
  return entries;
}

/**
 * One authored interaction can have one occurrence per language under its owning scene.
 * @param {readonly { id: string, entityType: string, parentId?: string, language?: string }[]} occurrences
 */
export function isLocalizedStageInteraction(occurrences) {
  const first = occurrences[0];
  if (!first?.parentId) {
    return false;
  }
  if (!/^INT[0-9]{3}$/u.test(first.id)) {
    return false;
  }
  const languages = new Set();
  for (const occurrence of occurrences) {
    if (occurrence.entityType !== 'interaction') {
      return false;
    }
    if (occurrence.parentId !== first.parentId) {
      return false;
    }
    if (!occurrence.language) {
      return false;
    }
    if (languages.has(occurrence.language)) {
      return false;
    }
    languages.add(occurrence.language);
  }
  return true;
}
