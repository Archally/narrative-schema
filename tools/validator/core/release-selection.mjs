// @ts-check
// SPDX-License-Identifier: Apache-2.0
// Pure, browser-safe Narrative release selection for manifests across all disk and browser tools.

import {
  NARRATIVE_SUPPORTED_SUITE_RELEASES,
  releaseAtLeast,
} from './suite-releases.mjs';

export const NARRATIVE_HISTORICAL_MAX_RELEASE = '1.8.15';
export const NARRATIVE_SCHEMA_VERSION_MISSING_CODE = 'schema_version_missing';

export const NARRATIVE_UNPINNED_LEGACY_NOTICE_MESSAGE =
  'narrative.yaml has no schemaVersion, and its planes list files as releases up to 1.8.15 do. ' +
  'Write schemaVersion: "1.8.15" to keep the model as it is, or run schema-update --from 1.8.15 --to 1.9.0 to bring it to 1.9.0.';

export const NARRATIVE_UNPINNED_1_9_FINDING_MESSAGE =
  'narrative.yaml has no schemaVersion, and its files follow release 1.9.0. Write schemaVersion: "1.9.0".';

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Return true when `release` is a supported Narrative schema release up to 1.8.15.
 *
 * @param {unknown} release
 * @returns {boolean}
 */
export function isHistoricalNarrativeRelease(release) {
  return (
    typeof release === 'string' &&
    NARRATIVE_SUPPORTED_SUITE_RELEASES.includes(release) &&
    !releaseAtLeast(release, '1.9.0')
  );
}

/**
 * Return true when a parsed manifest declares `planes` (releases up to 1.8.15).
 *
 * @param {unknown} manifest
 * @returns {boolean}
 */
export function manifestHasLegacyPlanes(manifest) {
  return isRecord(manifest) && Object.hasOwn(manifest, 'planes') && manifest.planes !== undefined;
}

/**
 * Determine which Narrative schema release governs a parsed manifest and whether a
 * missing-pin notice or finding applies.
 *
 * The declared `schemaVersion` pin always decides when present; manifest shape (`planes`)
 * is inspected only when `schemaVersion` is absent.
 *
 * @param {unknown} manifest
 * @param {string} [manifestFile]
 */
export function selectNarrativeRelease(manifest, manifestFile = 'narrative.yaml') {
  const hasSchemaVersion =
    isRecord(manifest) &&
    Object.hasOwn(manifest, 'schemaVersion') &&
    manifest.schemaVersion !== undefined;

  if (hasSchemaVersion) {
    const rawRelease = manifest.schemaVersion;
    if (isHistoricalNarrativeRelease(rawRelease)) {
      return {
        kind: /** @type {const} */ ('pinned_historical'),
        release: /** @type {string} */ (rawRelease),
        schemaTarget: NARRATIVE_HISTORICAL_MAX_RELEASE,
        useHistoricalSchemas: true,
        notice: null,
        missingReleaseFinding: null,
      };
    }
    if (rawRelease === '1.9.0') {
      return {
        kind: /** @type {const} */ ('pinned_1_9'),
        release: '1.9.0',
        schemaTarget: '1.9.0',
        useHistoricalSchemas: false,
        notice: null,
        missingReleaseFinding: null,
      };
    }
    return {
      kind: /** @type {const} */ ('pinned_other'),
      release: typeof rawRelease === 'string' ? rawRelease : null,
      schemaTarget: /** @type {const} */ ('live'),
      useHistoricalSchemas: false,
      notice: null,
      missingReleaseFinding: null,
    };
  }

  if (manifestHasLegacyPlanes(manifest)) {
    return {
      kind: /** @type {const} */ ('unpinned_legacy'),
      release: null,
      schemaTarget: NARRATIVE_HISTORICAL_MAX_RELEASE,
      useHistoricalSchemas: true,
      notice: {
        code: NARRATIVE_SCHEMA_VERSION_MISSING_CODE,
        file: manifestFile,
        path: /** @type {const} */ ('/schemaVersion'),
        message: NARRATIVE_UNPINNED_LEGACY_NOTICE_MESSAGE,
      },
      missingReleaseFinding: null,
    };
  }

  return {
    kind: /** @type {const} */ ('unpinned_1_9'),
    release: '1.9.0',
    schemaTarget: '1.9.0',
    useHistoricalSchemas: false,
    notice: null,
    missingReleaseFinding: {
      layer: /** @type {const} */ ('load'),
      code: NARRATIVE_SCHEMA_VERSION_MISSING_CODE,
      severity: /** @type {const} */ ('error'),
      file: manifestFile,
      path: /** @type {const} */ ('/schemaVersion'),
      pointerLabel: /** @type {const} */ ('root'),
      section: /** @type {const} */ ('schema'),
      message: NARRATIVE_UNPINNED_1_9_FINDING_MESSAGE,
    },
  };
}
