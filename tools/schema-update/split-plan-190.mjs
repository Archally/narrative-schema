// @ts-check
// SPDX-License-Identifier: FSL-1.1-Apache-2.0
import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import {
  DIVISIBLE_LISTS, KIND_TO_PLANE, NARRATIVE_PLANE_ORDER, SCRIPT_ROW_LISTS,
  compareIdOrKey, isLanguageTag, isSafeRelativePath, normalizeLanguageTag,
} from '../validator/core/discovery-190.mjs';
import { isNarrativeSideDirectory } from '../validator/core/unread-files.mjs';
import { UpdatePathError } from './files.mjs';
import { compareCodePoint, isRecord, nonEmptyString, normalizeRelative, stringArraysEqual } from './migration-values.mjs';
import { bindBoundaryComments, findPair, deleteMapKey } from './migration-yaml.mjs';

const YAML_LOWER = /\.ya?ml$/;
const PLANE_FOLDER_SET = new Set(NARRATIVE_PLANE_ORDER);
const SLICE_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
const KIND_SET = new Set(Object.keys(KIND_TO_PLANE));

/**
 * Parse and validate an optional split-plan YAML/JSON file.
 * @param {string | Record<string, unknown> | undefined} splitPlanInput
 */
export function loadSplitPlan(splitPlanInput) {
  if (splitPlanInput === undefined) return null;
  let parsed;
  if (typeof splitPlanInput === 'string') {
    let raw;
    try {
      raw = fs.readFileSync(path.resolve(splitPlanInput), 'utf8');
    } catch (error) {
      throw new UpdatePathError(
        splitPlanInput,
        'split-plan',
        `Cannot read split plan "${splitPlanInput}": ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    try {
      parsed = YAML.parse(raw);
    } catch (error) {
      throw new UpdatePathError(
        splitPlanInput,
        'split-plan',
        `Cannot parse split plan "${splitPlanInput}": ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  } else {
    parsed = splitPlanInput;
  }
  if (!isRecord(parsed)) {
    throw new UpdatePathError('split-plan', 'root', 'Split plan must be a YAML or JSON object.');
  }
  /** @type {string[]} */
  const slices = [];
  if (parsed.slices !== undefined) {
    if (!Array.isArray(parsed.slices) || !parsed.slices.every((s) => typeof s === 'string')) {
      throw new UpdatePathError('split-plan', '/slices', 'Split plan slices must be a list of slice folder names.');
    }
    for (const slice of parsed.slices) {
      if (!SLICE_NAME_RE.test(slice) || PLANE_FOLDER_SET.has(slice) || isNarrativeSideDirectory(slice)) {
        throw new UpdatePathError('split-plan', '/slices', `Invalid slice name "${slice}" in split plan.`);
      }
      if (!slices.includes(slice)) slices.push(slice);
    }
  }
  const rawFiles = parsed.files ?? {};
  if (!isRecord(rawFiles)) {
    throw new UpdatePathError('split-plan', '/files', 'Split plan files must be a map of target paths to ID lists.');
  }
  /** @type {Array<{ target: string, kind: string, language: string | null, ids: string[] }>} */
  const entries = [];
  const sliceSet = new Set(slices);
  for (const [rawTarget, rawIds] of Object.entries(rawFiles)) {
    const target = normalizeRelative(rawTarget);
    if (!isSafeRelativePath(target) || !YAML_LOWER.test(target)) {
      throw new UpdatePathError('split-plan', `/files/${rawTarget}`, `Unsafe or non-YAML split target "${rawTarget}".`);
    }
    if (!Array.isArray(rawIds) || rawIds.length === 0 || !rawIds.every((id) => typeof id === 'string' && id.length > 0)) {
      throw new UpdatePathError('split-plan', `/files/${rawTarget}`, `Split target "${rawTarget}" must list one or more record IDs.`);
    }
    const parts = target.split('/');
    if (parts.length > 2) {
      throw new UpdatePathError('split-plan', `/files/${rawTarget}`, `Split target "${target}" lies more than one folder deep.`);
    }
    const folder = parts.length === 2 ? parts[0] : null;
    const base = parts[parts.length - 1].replace(YAML_LOWER, '');
    const tokens = base.split('.');
    const last = tokens[tokens.length - 1];
    if (!KIND_SET.has(last)) {
      throw new UpdatePathError('split-plan', `/files/${rawTarget}`, `Unknown model kind in split target "${target}".`);
    }
    /** @type {string} */
    const kind = last;
    /** @type {string | null} */
    let language = null;
    if (kind === 'script') {
      if (tokens.length < 3) {
        throw new UpdatePathError('split-plan', `/files/${rawTarget}`, `Split script target "${target}" must be <subject>.<language>.script.yaml.`);
      }
      const rawLang = tokens[tokens.length - 2];
      if (!isLanguageTag(rawLang)) {
        throw new UpdatePathError('split-plan', `/files/${rawTarget}`, `Invalid language tag "${rawLang}" in split target "${target}".`);
      }
      language = normalizeLanguageTag(rawLang);
    } else {
      if (!Object.hasOwn(DIVISIBLE_LISTS, kind)) {
        throw new UpdatePathError('split-plan', `/files/${rawTarget}`, `Model kind "${kind}" cannot be divided across files.`);
      }
      if (tokens.length < 2) {
        throw new UpdatePathError('split-plan', `/files/${rawTarget}`, `Split target "${target}" must include a subject prefix (<subject>.${kind}.yaml).`);
      }
    }
    const expectedPlane = KIND_TO_PLANE[/** @type {keyof typeof KIND_TO_PLANE} */ (kind)];
    if (folder !== null && folder !== expectedPlane && !sliceSet.has(folder)) {
      throw new UpdatePathError('split-plan', `/files/${rawTarget}`, `Folder "${folder}" for "${target}" is neither "${expectedPlane}" nor a declared slice.`);
    }
    entries.push({ target, kind, language, ids: rawIds });
  }
  return { slices, entries };
}

/** @type {Readonly<Record<string, string>>} */
const SCRIPT_SIMPLE_KEYS = Object.freeze({
  scenes: 'scene_id',
  on_screen: 'text_ref',
  screenplay: 'block_ref',
  record_titles: 'target_ref',
  record_overlays: 'target_ref',
  character_wording: 'character_ref',
  ending_labels: 'ending_code',
  posts: 'scene_ref',
  infographics: 'infographic_ref',
});

/** @param {string} listKey @param {unknown} row @returns {{ display: string, sortParts: string[] }} */
function scriptRowOrderKey(listKey, row) {
  if (!isRecord(row)) return { display: '', sortParts: [''] };
  if (listKey === 'on_slide') {
    const key = nonEmptyString(row.slide_ref) ?? nonEmptyString(row.scene_ref) ?? '';
    return { display: key, sortParts: [key] };
  }
  if (listKey === 'state_labels') {
    const variable = nonEmptyString(row.variable) ?? '';
    const value = Object.hasOwn(row, 'value') && row.value !== undefined && row.value !== null ? String(row.value) : '';
    return { display: `${variable}=${value}`, sortParts: [variable, value] };
  }
  const field = SCRIPT_SIMPLE_KEYS[listKey];
  const val = field ? (nonEmptyString(row[field]) ?? '') : '';
  return { display: val, sortParts: [val] };
}

/** @param {unknown} item @returns {{ display: string, sortParts: string[] }} */
function recordOrderKey(item) {
  if (!isRecord(item)) return { display: '', sortParts: [''] };
  const id = nonEmptyString(item.id);
  if (id !== null) return { display: id, sortParts: [id] };
  const name = nonEmptyString(item.name);
  if (name !== null) return { display: name, sortParts: [name] };
  const from = nonEmptyString(item.from_location_ref);
  const to = nonEmptyString(item.to_location_ref);
  if (from !== null || to !== null) return { display: `${from ?? ''}->${to ?? ''}`, sortParts: [from ?? '', to ?? ''] };
  return { display: '', sortParts: [''] };
}

/** @param {string[]} left @param {string[]} right */
function compareSortParts(left, right) {
  const len = Math.min(left.length, right.length);
  for (let i = 0; i < len; i += 1) {
    const cmp = compareIdOrKey(left[i], right[i]);
    if (cmp !== 0) return cmp;
  }
  return left.length - right.length;
}

/**
 * Determine whether dividing `items` changes their authored order compared to 1.9.0 canonical order.
 * @param {unknown[]} items
 * @param {(item: unknown) => { display: string, sortParts: string[] }} keyOf
 */
function computeOrderChange(items, keyOf) {
  const keyed = items.map((item, idx) => ({ idx, ...keyOf(item) }));
  const before = keyed.map((k) => k.display);
  const sorted = [...keyed].sort((a, b) => compareSortParts(a.sortParts, b.sortParts) || a.idx - b.idx);
  const after = sorted.map((k) => k.display);
  return { changed: !stringArraysEqual(before, after), before, after };
}

/**
 * Find the YAML.Pair in a YAMLMap matching a key string.
 * @param {YAML.YAMLMap} map
 * @param {string} key
 */
/**
 * Index screenplay blocks, on-screen texts, and slides belonging to each scene ID.
 */
function buildSceneOwnedAssets(scenesPtr, screenplayPtr, slidesPointer) {
  /** @type {Map<string, Set<string>>} */
  const blocksByScene = new Map();
  /** @type {Map<string, Set<string>>} */
  const textsByScene = new Map();
  /** @type {Map<string, Set<string>>} */
  const slidesByScene = new Map();
  /** @param {Map<string, Set<string>>} map @param {string} sceneId @param {string | null} id */
  const add = (map, sceneId, id) => {
    if (!id) return;
    let set = map.get(sceneId);
    if (!set) {
      set = new Set();
      map.set(sceneId, set);
    }
    set.add(id);
  };

  if (Array.isArray(screenplayPtr?.content?.scenes)) {
    for (const spScene of screenplayPtr.content.scenes) {
      if (!isRecord(spScene)) continue;
      const sceneRef = nonEmptyString(spScene.scene_ref);
      if (!sceneRef) continue;
      const segments = Array.isArray(spScene.segments) ? spScene.segments : [];
      for (const seg of segments) {
        if (!isRecord(seg) || !Array.isArray(seg.blocks)) continue;
        for (const block of seg.blocks) {
          if (isRecord(block)) add(blocksByScene, sceneRef, nonEmptyString(block.id));
        }
      }
      const directBlocks = Array.isArray(spScene.blocks) ? spScene.blocks : [];
      for (const block of directBlocks) {
        if (isRecord(block)) add(blocksByScene, sceneRef, nonEmptyString(block.id));
      }
    }
  }

  if (Array.isArray(scenesPtr?.content?.scenes)) {
    for (const scene of scenesPtr.content.scenes) {
      if (!isRecord(scene)) continue;
      const sceneId = nonEmptyString(scene.id);
      if (!sceneId) continue;
      const suggested = isRecord(scene.slide_hooks) && Array.isArray(scene.slide_hooks.suggested_slides)
        ? scene.slide_hooks.suggested_slides
        : [];
      for (const slide of suggested) {
        if (isRecord(slide)) add(slidesByScene, sceneId, nonEmptyString(slide.id));
      }
      const texts = Array.isArray(scene.on_screen_text) ? scene.on_screen_text : [];
      for (const textEntry of texts) {
        if (isRecord(textEntry)) add(textsByScene, sceneId, nonEmptyString(textEntry.id));
      }
    }
  }

  if (Array.isArray(slidesPointer?.content?.slides)) {
    for (const slide of slidesPointer.content.slides) {
      if (!isRecord(slide)) continue;
      const sceneId = nonEmptyString(slide.scene_id);
      if (sceneId) add(slidesByScene, sceneId, nonEmptyString(slide.id));
    }
  }

  return { blocksByScene, textsByScene, slidesByScene };
}

/**
 * Return true when a script row in `listKey` belongs to one of the given scene IDs.
 */
function scriptRowMatchesScenes(listKey, row, sceneIdSet, owned) {
  if (!isRecord(row)) return false;
  if (listKey === 'scenes') {
    const id = nonEmptyString(row.scene_id);
    return id !== null && sceneIdSet.has(id);
  }
  if (listKey === 'screenplay') {
    const blockRef = nonEmptyString(row.block_ref);
    if (!blockRef) return false;
    for (const sceneId of sceneIdSet) {
      if (owned.blocksByScene.get(sceneId)?.has(blockRef)) return true;
    }
    return false;
  }
  if (listKey === 'on_screen') {
    const textRef = nonEmptyString(row.text_ref);
    if (!textRef) return false;
    for (const sceneId of sceneIdSet) {
      if (owned.textsByScene.get(sceneId)?.has(textRef)) return true;
    }
    return false;
  }
  if (listKey === 'on_slide') {
    const sceneRef = nonEmptyString(row.scene_ref);
    if (sceneRef && sceneIdSet.has(sceneRef)) return true;
    const slideRef = nonEmptyString(row.slide_ref);
    if (!slideRef) return false;
    for (const sceneId of sceneIdSet) {
      if (owned.slidesByScene.get(sceneId)?.has(slideRef)) return true;
    }
    return false;
  }
  if (listKey === 'posts') {
    const sceneRef = nonEmptyString(row.scene_ref);
    return sceneRef !== null && sceneIdSet.has(sceneRef);
  }
  if (listKey === 'record_titles' || listKey === 'record_overlays') {
    const targetRef = nonEmptyString(row.target_ref);
    return targetRef !== null && sceneIdSet.has(targetRef);
  }
  return false;
}

/**
 * Check whether any non-scene list divided by the split plan changes order,
 * refusing unless accepted via --accept-order.
 */
export function checkSplitPlanOrders({
  splitPlan,
  loadedByRole,
  analyzedScripts,
  scenesPtr,
  screenplayPtr,
  slidesPointer,
  acceptedOrders,
  acceptedOrderChanges,
  refuse,
}) {
  const owned = buildSceneOwnedAssets(scenesPtr, screenplayPtr, slidesPointer);
  /** @type {Set<string>} */
  const checkedLists = new Set();

  for (const entry of splitPlan.entries) {
    if (entry.kind === 'scenes') continue;

    if (entry.kind === 'script') {
      const scriptInfo = analyzedScripts.find((s) => s.normLang === entry.language);
      if (!scriptInfo || !isRecord(scriptInfo.pointer.content?.script)) continue;
      const sceneSet = new Set(entry.ids);
      const scriptBody = scriptInfo.pointer.content.script;
      for (const listKey of SCRIPT_ROW_LISTS) {
        const list = scriptBody[listKey];
        if (!Array.isArray(list) || list.length === 0) continue;
        if (!list.some((row) => scriptRowMatchesScenes(listKey, row, sceneSet, owned))) continue;
        const listName = `script:${entry.language}.${listKey}`;
        if (checkedLists.has(listName)) continue;
        checkedLists.add(listName);
        const order = computeOrderChange(list, (row) => scriptRowOrderKey(listKey, row));
        if (!order.changed) continue;
        if (acceptedOrders.has(listName)) {
          acceptedOrderChanges.push({ list: listName, before: order.before, after: order.after });
        } else {
          refuse(
            'migrate_list_order_changes',
            scriptInfo.file,
            `/script/${listKey}`,
            `Dividing ${listName} would change its order from ${order.before.join(', ')} to ${order.after.join(', ')}. Keep the list in one file, or accept the new order with --accept-order ${listName}.`,
          );
        }
      }
      continue;
    }

    const ptr = loadedByRole.get(entry.kind);
    if (!ptr || !isRecord(ptr.content)) continue;
    const listKeys = DIVISIBLE_LISTS[entry.kind] ?? [];
    const idSet = new Set(entry.ids);
    const ownerFile = normalizeRelative(ptr.relativeFile);

    for (const listKey of listKeys) {
      const list = ptr.content[listKey];
      if (!Array.isArray(list) || list.length === 0) continue;
      if (!list.some((rec) => isRecord(rec) && typeof rec.id === 'string' && idSet.has(rec.id))) continue;
      const listName = `${entry.kind}.${listKey}`;
      if (checkedLists.has(listName)) continue;
      checkedLists.add(listName);
      const order = computeOrderChange(list, recordOrderKey);
      if (!order.changed) continue;
      if (acceptedOrders.has(listName)) {
        acceptedOrderChanges.push({ list: listName, before: order.before, after: order.after });
      } else {
        refuse(
          'migrate_list_order_changes',
          ownerFile,
          `/${listKey}`,
          `Dividing ${listName} would change its order from ${order.before.join(', ')} to ${order.after.join(', ')}. Keep the list in one file, or accept the new order with --accept-order ${listName}.`,
        );
      }
    }
  }
}

export function resolveSplitRecords({ splitPlan, loadedByRole, analyzedScripts, sceneOrder, refuse }) {
  if (splitPlan.entries.length === 0) {
    refuse('migrate_split_plan_invalid', 'split-plan', '/files', 'Name at least one record to move in split plan files.');
  }

  const assignments = new Set();
  const targets = new Set();
  for (const entry of splitPlan.entries) {
    const field = `/files/${entry.target}`;
    if (targets.has(entry.target)) {
      refuse('migrate_split_plan_invalid', 'split-plan', field, `Give each split target a distinct path. "${entry.target}" is listed twice.`);
    }
    targets.add(entry.target);
    const script = entry.kind === 'script' && analyzedScripts.some(({ normLang }) => normLang === entry.language);
    const owner = loadedByRole.get(entry.kind)?.content;
    const records = entry.kind === 'script'
      ? (script ? sceneOrder : [])
      : (DIVISIBLE_LISTS[entry.kind] ?? []).flatMap((key) => (
          Array.isArray(owner?.[key]) ? owner[key].map((record) => record?.id) : []
        ));

    for (const id of entry.ids) {
      const identity = JSON.stringify([entry.kind, entry.language, id]);
      const matches = records.filter((candidate) => candidate === id).length;
      if (assignments.has(identity)) {
        refuse('migrate_split_plan_invalid', 'split-plan', field, `Assign ${id} to one split target only. It is listed more than once for ${entry.language ?? entry.kind}.`);
      } else if (matches !== 1) {
        refuse('migrate_split_plan_invalid', 'split-plan', field, `Choose an unambiguous ${entry.language ?? entry.kind} record. ${id} resolves to ${matches} records for "${entry.target}".`);
      }
      assignments.add(identity);
    }
  }
}

/**
 * Move AST nodes from owner documents into split-plan shard documents.
 */
export function applySplitPlan({
  splitPlan,
  loadedByRole,
  analyzedScripts,
  scenesPtr,
  screenplayPtr,
  slidesPointer,
  sceneOrder,
  openAst,
  createdShards,
  refuse,
}) {
  const owned = buildSceneOwnedAssets(scenesPtr, screenplayPtr, slidesPointer);
  let scenesSplit = false;
  const refuseEmpty = ({ target, ids }) => refuse(
    'migrate_split_plan_invalid', 'split-plan', `/files/${target}`,
    `Choose records with rows to move. ${ids.join(', ')} move nothing into "${target}".`,
  );

  for (const entry of splitPlan.entries) {
    if (entry.kind === 'script') {
      const scriptInfo = analyzedScripts.find((s) => s.normLang === entry.language);
      if (!scriptInfo) continue;
      const ownerEntry = openAst(scriptInfo.file);
      const ownerRoot = /** @type {YAML.YAMLMap} */ (ownerEntry.doc.contents);
      const ownerScriptBody = findPair(ownerRoot, 'script')?.value;
      if (!YAML.isMap(ownerScriptBody)) {
        refuseEmpty(entry);
        continue;
      }

      const sceneSet = new Set(entry.ids);
      const shardDoc = new YAML.Document(new YAML.YAMLMap());
      const shardScriptBody = new YAML.YAMLMap();
      let movedAny = false;

      for (const listKey of SCRIPT_ROW_LISTS) {
        const listPair = findPair(ownerScriptBody, listKey);
        if (!listPair || !YAML.isSeq(listPair.value)) continue;
        const seq = listPair.value;
        bindBoundaryComments(seq);
        const movedSeq = new YAML.YAMLSeq();
        /** @type {unknown[]} */
        const remaining = [];
        for (const item of seq.items) {
          const js = YAML.isNode(item) ? item.toJS(ownerEntry.doc) : item;
          if (scriptRowMatchesScenes(listKey, js, sceneSet, owned)) {
            movedSeq.items.push(item);
            movedAny = true;
          } else {
            remaining.push(item);
          }
        }
        if (movedSeq.items.length > 0) {
          seq.items = remaining;
          if (remaining.length === 0) {
            deleteMapKey(ownerScriptBody, listKey, movedSeq);
          }
          shardScriptBody.items.push(shardDoc.createPair(listKey, movedSeq));
          ownerEntry.dirty = true;
        }
      }

      if (movedAny) {
        /** @type {YAML.YAMLMap} */ (shardDoc.contents).items.push(shardDoc.createPair('script', shardScriptBody));
        createdShards.set(entry.target, shardDoc);
      } else {
        refuseEmpty(entry);
      }
      continue;
    }

    const ptr = loadedByRole.get(entry.kind);
    if (!ptr) continue;
    const ownerFile = normalizeRelative(ptr.relativeFile);
    const ownerEntry = openAst(ownerFile);
    const ownerRoot = /** @type {YAML.YAMLMap} */ (ownerEntry.doc.contents);
    const listKeys = DIVISIBLE_LISTS[entry.kind] ?? [];
    const idSet = new Set(entry.ids);

    const shardDoc = new YAML.Document(new YAML.YAMLMap());
    const shardRoot = /** @type {YAML.YAMLMap} */ (shardDoc.contents);
    let movedAny = false;

    for (const listKey of listKeys) {
      const listPair = findPair(ownerRoot, listKey);
      if (!listPair || !YAML.isSeq(listPair.value)) continue;
      const seq = listPair.value;
      bindBoundaryComments(seq);
      const movedSeq = new YAML.YAMLSeq();
      /** @type {unknown[]} */
      const remaining = [];
      for (const item of seq.items) {
        const idNode = YAML.isMap(item) ? findPair(item, 'id')?.value : null;
        const id = YAML.isScalar(idNode) && typeof idNode.value === 'string' ? idNode.value : null;
        if (id !== null && idSet.has(id)) {
          movedSeq.items.push(item);
          movedAny = true;
        } else {
          remaining.push(item);
        }
      }
      if (movedSeq.items.length > 0) {
        seq.items = remaining;
        shardRoot.items.push(shardDoc.createPair(listKey, movedSeq));
        ownerEntry.dirty = true;
        if (entry.kind === 'scenes') scenesSplit = true;
      }
    }

    if (movedAny) {
      createdShards.set(entry.target, shardDoc);
    } else {
      refuseEmpty(entry);
    }
  }

  // Add linear_scene_order on owner scenes file when scenes are divided across files.
  if (scenesSplit && scenesPtr) {
    const scenesEntry = openAst(normalizeRelative(scenesPtr.relativeFile));
    const scenesRoot = /** @type {YAML.YAMLMap} */ (scenesEntry.doc.contents);
    const orderNode = scenesEntry.doc.createNode(sceneOrder);
    if (YAML.isSeq(orderNode)) orderNode.flow = true;
    const scenesPairIdx = scenesRoot.items.findIndex(
      (pair) => (YAML.isScalar(pair.key) ? pair.key.value : pair.key) === 'scenes',
    );
    const orderPair = scenesEntry.doc.createPair('linear_scene_order', orderNode);
    if (scenesPairIdx >= 0) {
      scenesRoot.items.splice(scenesPairIdx, 0, orderPair);
    } else {
      scenesRoot.items.push(orderPair);
    }
    scenesEntry.dirty = true;
  }
}
