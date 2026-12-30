// @ts-check
// SPDX-License-Identifier: FSL-1.1-Apache-2.0
import path from 'node:path';

/** @param {unknown} value @returns {value is Record<string, unknown>} */
export function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** @param {unknown} value @returns {string | null} */
export function nonEmptyString(value) {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

/** @param {string} left @param {string} right */
export function compareCodePoint(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

/** @param {string} rawPath */
export function normalizeRelative(rawPath) {
  return rawPath.replace(/^\.\//u, '').split(path.sep).join('/');
}

/** @param {unknown} value @returns {string[]} */
export function uniqueStrings(value) {
  if (!Array.isArray(value)) return [];
  /** @type {string[]} */
  const out = [];
  const seen = new Set();
  for (const item of value) {
    if (typeof item === 'string' && item.length > 0 && !seen.has(item)) {
      seen.add(item);
      out.push(item);
    }
  }
  return out;
}

/** @param {string[]} left @param {string[]} right */
export function stringArraysEqual(left, right) {
  return left.length === right.length && left.every((item, idx) => item === right[idx]);
}

