// SPDX-License-Identifier: Apache-2.0
// @ts-check

import { visitScreenplayBlocks } from './screenplay-blocks.mjs';

/** @typedef {Record<string, unknown>} Row */
/** @typedef {{ file: string, path: string, pointerLabel: string }} Site */
/** @typedef {{ id: string, row: Row, source: Site, segment_ref: string | null, edit: Site | null }} Block */
/** @typedef {{ row: Row, source: Site, targets: string[], blocks: Block[] }} Edit */
/** @typedef {(code: string, site: Site, message: string, details?: { severity?: 'warning', related?: Site[], visit?: number, layer?: 'reference' }) => void} Report */

const CONTROL_KINDS = new Set(['decision', 'transition']);

export const object = (/** @type {unknown} */ value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? /** @type {Row} */ (value) : undefined;
export const text = (/** @type {unknown} */ value) => typeof value === 'string' && /\S/u.test(value) ? value : null;
export const list = (/** @type {unknown} */ value) => Array.isArray(value) ? /** @type {unknown[]} */ (value) : [];
/** @param {unknown} value */
export function indexedRows(value) {
  return list(value).flatMap((raw, index) => {
    const row = object(raw);
    return row ? [{ row, index }] : [];
  });
}

/** @param {Site} source @param {string} suffix */
export function at(source, suffix) {
  return { ...source, path: source.path + suffix };
}

/** @param {unknown} value @param {Site} parent @param {string | null} segment @param {Site | null} edit */
function readBlocks(value, parent, segment, edit) {
  return indexedRows(value).flatMap(({ row, index }) => {
    const id = text(row.id);
    return id ? [{ id, row, source: at(parent, `/blocks/${index}`), segment_ref: segment, edit }] : [];
  });
}

/** @param {Row | undefined} screenplay @param {Site} source */
export function indexStageBlocks(screenplay, source) {
  /** @type {Map<string, Block[]>} */
  const scenes = new Map();
  /** @type {Map<string, Block>} */
  const blocks = new Map();
  /** @type {Map<string, Block[]>} */
  const entriesByScenePath = new Map();
  for (const { row, index } of indexedRows(screenplay?.scenes)) {
    const scene = text(row.scene_ref);
    if (!scene) continue;
    if (scenes.has(scene)) continue;
    const entries = /** @type {Block[]} */ ([]);
    scenes.set(scene, entries);
    entriesByScenePath.set(`/scenes/${index}`, entries);
  }
  visitScreenplayBlocks(screenplay, (row, path, scene, segment) => {
    const entries = entriesByScenePath.get(scene.path);
    if (!entries) return;
    const id = text(row.id);
    if (!id) return;
    const block = { id, row, source: at(source, path), segment_ref: text(segment?.id), edit: null };
    entries.push(block);
    if (!blocks.has(id)) {
      blocks.set(id, block);
    }
  });
  return { scenes, blocks };
}

/** @param {Row | undefined} variant @param {Site} site @returns {Edit[]} */
export function readStageEdits(variant, site) {
  return indexedRows(object(variant?.scene_selection)?.block_edits).map(({ row, index }) => {
    const source = at(site, `/scene_selection/block_edits/${index}`);
    const targets = list(row.target_refs).filter(/** @returns {value is string} */ value => typeof value === 'string');
    return { row, source, targets, blocks: readBlocks(row.blocks, source, null, source) };
  });
}

/** @param {unknown} value @returns {unknown} */
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  const row = object(value);
  return row ? Object.fromEntries(Object.keys(row).sort().map(key => [key, canonical(row[key])])) : value;
}

/**
 * Replacement IDs are model-wide, with an exception for translated variants that
 * declare the same block over the same original span.
 * @param {ReturnType<typeof indexStageBlocks>} base
 * @param {readonly { row: Row, edits: Edit[] }[]} variants
 * @param {(variant: Row) => Report} reportFor
 */
export function indexReplacementOwners(base, variants, reportFor) {
  /** @type {Map<string, { variant: Row, scene: string | null, block: Block, signature: string }[]>} */
  const owners = new Map();
  const invalidEdits = new Set();
  for (const { row: variant, edits } of variants) {
    const issue = reportFor(variant);
    for (const edit of edits) {
      if (edit.row.operation !== 'replace') continue;
      for (const block of edit.blocks) {
        const scene = text(edit.row.scene_ref);
        const signature = JSON.stringify([scene, edit.targets, canonical(block.row)]);
        const declarations = owners.get(block.id) ?? [];
        const group = text(variant.sequence_group);
        const language = text(variant.language)?.toLowerCase();
        const collision = declarations.find(owner =>
          owner.variant === variant ||
          !group ||
          owner.variant.sequence_group !== group ||
          !language ||
          text(owner.variant.language)?.toLowerCase() === language ||
          owner.signature !== signature);
        const first = base.blocks.get(block.id) ?? collision?.block;
        if (first) {
          issue('block_edit_id_collision', at(block.source, '/id'),
            `Replacement block ${block.id} is already declared`, { related: [at(first.source, '/id')] });
          invalidEdits.add(edit);
        }
        declarations.push({ variant, scene, block, signature });
        owners.set(block.id, declarations);
      }
    }
  }
  return { owners, invalidEdits };
}

/** @param {Block} block */
function isControl(block) {
  return CONTROL_KINDS.has(text(block.row.kind) ?? '') || list(block.row.story_transition_refs).length > 0;
}

/**
 * Resolve original coordinates before applying any edit. Retain the edit address
 * on removed and added entries so consumers can point back to both declarations.
 * @param {Block[]} base
 * @param {Edit[]} edits
 * @param {ReturnType<typeof indexStageBlocks>} index
 * @param {ReturnType<typeof indexReplacementOwners>} replacements
 * @param {Report} issue
 */
export function applyStageEdits(base, edits, index, replacements, issue) {
  const positions = new Map(base.map((block, position) => [block.id, position]));
  /** @type {Map<string, Edit>} */
  const removed = new Map();
  /** @type {Map<string, Block[]>} */
  const insertions = new Map();
  for (const edit of edits) {
    if (replacements.invalidEdits.has(edit)) continue;
    if (edit.targets.length === 0) continue;
    if (new Set(edit.targets).size !== edit.targets.length) continue;
    const validOperation = edit.row.operation === 'replace'
      ? edit.blocks.length > 0
      : edit.row.operation === 'omit' && !Object.hasOwn(edit.row, 'blocks');
    if (!validOperation) continue;
    const missing = edit.targets.findIndex(id => !positions.has(id));
    if (missing !== -1) {
      const id = edit.targets[missing];
      const replacement = replacements.owners.get(id)?.[0]?.block;
      const declaration = index.blocks.get(id) ?? replacement;
      issue(replacement && !index.blocks.has(id) ? 'block_edit_recursive' : 'block_edit_foreign_target',
        at(edit.source, `/target_refs/${missing}`),
        `Block ${id} is not an original block of ${edit.row.scene_ref}`,
        { layer: 'reference', related: declaration ? [declaration.source] : [] });
      continue;
    }

    const targets = edit.targets.map(id => /** @type {number} */ (positions.get(id)));
    const affected = targets.map(position => base[position]);
    const segment = affected[0].segment_ref;
    const prior = edit.targets.map(id => removed.get(id)).find(Boolean);
    const control = [...affected, ...edit.blocks].find(isControl);
    const related = affected.map(block => block.source);
    const outOfOrder = targets.some((position, offset) => offset > 0 && position < targets[offset - 1]);
    if (outOfOrder) {
      issue('block_edit_out_of_order', at(edit.source, '/target_refs'), 'List targets in original block order', { related });
      continue;
    }
    if (affected.some(block => block.segment_ref !== segment)) {
      issue('block_edit_cross_segment', at(edit.source, '/target_refs'), 'The original span crosses a segment boundary', { related });
      continue;
    }
    if (targets.some((position, offset) => position !== targets[0] + offset)) {
      issue('block_edit_not_contiguous', at(edit.source, '/target_refs'), 'The original span skips a block', { related });
      continue;
    }
    if (prior) {
      issue('block_edit_overlap', at(edit.source, '/target_refs'), 'The original span overlaps another edit in this cut',
        { related: [prior.source, ...related] });
      continue;
    }
    if (control) {
      issue('block_edit_control_block', edit.source, `The edit targets or inserts control block ${control.id}`,
        { related: [control.source] });
      continue;
    }

    for (const id of edit.targets) removed.set(id, edit);
    insertions.set(edit.targets[0], edit.blocks.map(block => ({ ...block, segment_ref: segment })));
  }

  const blocks = base.flatMap(block => insertions.get(block.id) ?? (removed.has(block.id) ? [] : [block]));
  const applied = [...new Set(removed.values())];
  if (applied.length === 0) return { blocks, removed };
  if (blocks.every(block => block.row.kind === 'heading')) {
    const sceneRef = applied[0].row.scene_ref;
    const message = blocks.length === 0
      ? `The edits remove every block in ${sceneRef}`
      : `Retain played content in ${sceneRef}. The edits leave only headings.`;
    issue('block_edit_empties_scene', applied.at(-1)?.source ?? applied[0].source,
      message, { related: base.map(block => block.source) });
  }

  base.forEach((parenthetical, position) => {
    if (parenthetical.row.kind !== 'parenthetical') return;
    const speech = base[position + 1];
    if (speech?.row.kind !== 'speech') return;
    if (speech.segment_ref !== parenthetical.segment_ref) return;
    const parentheticalEdit = removed.get(parenthetical.id);
    const speechEdit = removed.get(speech.id);
    if (Boolean(parentheticalEdit) === Boolean(speechEdit)) return;
    const edit = parentheticalEdit ?? speechEdit;
    if (!edit) return;
    issue('block_edit_breaks_parenthetical', edit.source, `Keep ${parenthetical.id} with its speech ${speech.id}`,
      { related: [parenthetical.source, speech.source] });
  });
  blocks.forEach((block, index) => {
    if (!block.edit) return;
    if (block.row.kind !== 'parenthetical') return;
    const following = blocks[index + 1];
    const paired = following?.row.kind === 'speech' && following.segment_ref === block.segment_ref;
    if (paired) return;
    issue('block_edit_breaks_parenthetical', block.edit, `Replacement parenthetical ${block.id} needs an adjacent speech in its segment`,
      { related: [block.source] });
  });
  return { blocks, removed };
}
