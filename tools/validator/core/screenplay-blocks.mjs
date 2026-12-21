// SPDX-License-Identifier: Apache-2.0
// @ts-check

/** @typedef {Record<string, unknown>} Row */
/** @typedef {{ row: Row, path: string }} SceneSite */

/** @param {unknown} value @returns {value is Row} */
export function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * @param {unknown} value
 * @param {string} path
 * @param {(row: Row, path: string) => void} visit
 */
export function forEachRecord(value, path, visit) {
  if (!Array.isArray(value)) {
    return;
  }
  value.forEach((row, index) => {
    if (isRecord(row)) {
      visit(row, `${path}/${index}`);
    }
  });
}

/**
 * Visit the base blocks in authored order, keeping indices from the original YAML arrays.
 * @param {Row | undefined} screenplay
 * @param {(block: Row, path: string, scene: SceneSite, segment?: Row) => void} visit
 */
export function visitScreenplayBlocks(screenplay, visit) {
  forEachRecord(screenplay?.scenes, '/scenes', (row, path) => {
    const scene = { row, path };
    forEachRecord(row.blocks, `${path}/blocks`, (block, blockPath) => visit(block, blockPath, scene));
    forEachRecord(row.segments, `${path}/segments`, (segment, segmentPath) => {
      forEachRecord(segment.blocks, `${segmentPath}/blocks`, (block, blockPath) => visit(block, blockPath, scene, segment));
    });
  });
}
