// SPDX-License-Identifier: Apache-2.0
// @ts-check

import { releaseAtLeast } from './suite-releases.mjs';

export const NARRATIVE_ID_MIN_WIDTH = 3;
export const NARRATIVE_THREE_DIGIT_MAX_SUFFIX = 999;
export const NARRATIVE_OPEN_ENDED_ID_MIN_RELEASE = '1.8.14';

/** Prefixes whose numeric suffix stays three digits through 999 and then continues at 1000 without leading zeros. */
export const NARRATIVE_OPEN_ENDED_ID_PREFIXES = Object.freeze(/** @type {const} */ (['SB']));

const OPEN_ENDED_PREFIX_SET = new Set(/** @type {readonly string[]} */ (NARRATIVE_OPEN_ENDED_ID_PREFIXES));
const OPEN_ENDED_SUFFIX_SOURCE = '([0-9]{3}|[1-9][0-9]{3,})';
const THREE_DIGIT_SUFFIX_SOURCE = '([0-9]{3})';
const CANDIDATE_ENTITY_ID_RE = /^([A-Z]{1,5})([0-9]{3}|[1-9][0-9]{3,})$/;

/** @param {string} value */
function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** @param {unknown} prefix @returns {boolean} */
export function isOpenEndedNarrativePrefix(prefix) {
  return typeof prefix === 'string' && OPEN_ENDED_PREFIX_SET.has(prefix);
}

/** @param {unknown} release @returns {boolean} */
export function supportsOpenEndedNarrativeIds(release) {
  return releaseAtLeast(release, NARRATIVE_OPEN_ENDED_ID_MIN_RELEASE);
}

/** @param {string} prefix @returns {string} */
export function buildNarrativePrefixIdPatternSource(prefix) {
  const escaped = escapeRegExp(prefix);
  if (isOpenEndedNarrativePrefix(prefix)) {
    return `^${escaped}${OPEN_ENDED_SUFFIX_SOURCE}$`;
  }
  return `^${escaped}[0-9]{${NARRATIVE_ID_MIN_WIDTH}}$`;
}

/** @param {string} prefix @returns {RegExp} */
export function buildNarrativePrefixIdPattern(prefix) {
  const escaped = escapeRegExp(prefix);
  const suffix = isOpenEndedNarrativePrefix(prefix) ? OPEN_ENDED_SUFFIX_SOURCE : THREE_DIGIT_SUFFIX_SOURCE;
  return new RegExp(`^${escaped}${suffix}$`, 'u');
}

/** @param {readonly string[]} prefixes @returns {RegExp} */
export function buildNarrativeMultiPrefixIdPattern(prefixes) {
  const alternatives = prefixes.map((prefix) => {
    const escaped = escapeRegExp(prefix);
    return isOpenEndedNarrativePrefix(prefix)
      ? `${escaped}(?:[0-9]{3}|[1-9][0-9]{3,})`
      : `${escaped}[0-9]{${NARRATIVE_ID_MIN_WIDTH}}`;
  });
  return new RegExp(`^(?:${alternatives.join('|')})$`, 'u');
}

const OPEN_ENDED_ALTERNATIVES = NARRATIVE_OPEN_ENDED_ID_PREFIXES.map(escapeRegExp).join('|');

/** Matches any valid three-digit Narrative entity ID or an open-ended prefix ID beyond 999. */
export const NARRATIVE_ENTITY_ID_PATTERN = new RegExp(
  `^(?:(?:${OPEN_ENDED_ALTERNATIVES})(?:[0-9]{3}|[1-9][0-9]{3,})|[A-Z]{1,5}[0-9]{${NARRATIVE_ID_MIN_WIDTH}})$`,
);

/**
 * Parse a Narrative entity ID into prefix, numeric suffix, and digit string.
 * Returns null for malformed IDs, leading zeros above three digits, or four-digit non-open-ended prefixes.
 * @param {unknown} value
 * @returns {{ prefix: string; suffix: number; digits: string } | null}
 */
export function parseNarrativeEntityId(value) {
  if (typeof value !== 'string') {
    return null;
  }
  const match = CANDIDATE_ENTITY_ID_RE.exec(value);
  if (!match) {
    return null;
  }
  const prefix = match[1];
  const digits = match[2];
  if (digits.length > NARRATIVE_ID_MIN_WIDTH && !OPEN_ENDED_PREFIX_SET.has(prefix)) {
    return null;
  }
  const suffix = Number(digits);
  if (!Number.isSafeInteger(suffix)) {
    return null;
  }
  return { prefix, suffix, digits };
}

/** @param {unknown} value @returns {boolean} */
export function isNarrativeEntityId(value) {
  return parseNarrativeEntityId(value) !== null;
}

/** @param {unknown} value @returns {boolean} */
export function isOpenEndedNarrativeIdBeyondThreeDigits(value) {
  const parsed = parseNarrativeEntityId(value);
  return parsed !== null && OPEN_ENDED_PREFIX_SET.has(parsed.prefix) && parsed.digits.length > NARRATIVE_ID_MIN_WIDTH;
}

/** @param {string} prefix @param {number} suffix @returns {string} */
export function formatNarrativeEntityId(prefix, suffix) {
  return `${prefix}${String(suffix).padStart(NARRATIVE_ID_MIN_WIDTH, '0')}`;
}

/**
 * Extract the single prefix from a schema ID pattern such as `^SC[0-9]{3}$` or `^SB([0-9]{3}|[1-9][0-9]{3,})$`.
 * Only accepts the open-ended pattern for prefixes listed in `NARRATIVE_OPEN_ENDED_ID_PREFIXES`.
 * @param {unknown} pattern
 * @returns {string | null}
 */
export function extractSingleNarrativePrefixFromSchemaPattern(pattern) {
  if (typeof pattern !== 'string') {
    return null;
  }
  const threeDigitMatch = /^\^([A-Z]{1,5})(?:\[0-9\]|\\d)\{3\}\$$/.exec(pattern);
  if (threeDigitMatch) {
    return threeDigitMatch[1];
  }
  const openEndedMatch = /^\^([A-Z]{1,5})\(\[0-9\]\{3\}\|\[1-9\]\[0-9\]\{3,\}\)\$$/.exec(pattern);
  if (openEndedMatch && OPEN_ENDED_PREFIX_SET.has(openEndedMatch[1])) {
    return openEndedMatch[1];
  }
  return null;
}

/**
 * Compare two Narrative entity IDs by prefix and numeric suffix (so SB999 sorts before SB1000).
 * Falls back to `localeCompare` for non-ID strings.
 * @param {string} left
 * @param {string} right
 * @returns {number}
 */
export function compareNarrativeIds(left, right) {
  const leftParsed = parseNarrativeEntityId(left);
  const rightParsed = parseNarrativeEntityId(right);
  if (leftParsed && rightParsed) {
    const prefixDiff = leftParsed.prefix.localeCompare(rightParsed.prefix);
    if (prefixDiff !== 0) {
      return prefixDiff;
    }
    const suffixDiff = leftParsed.suffix - rightParsed.suffix;
    if (suffixDiff !== 0) {
      return suffixDiff;
    }
  }
  return left.localeCompare(right);
}
