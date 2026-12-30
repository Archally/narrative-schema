// @ts-check
// SPDX-License-Identifier: FSL-1.1-Apache-2.0

import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import { isSafeRelativePath } from '../validator/core/discovery-190.mjs';
import { legacyAppearancePresence, normalizedAppearanceTransitions } from '../validator/core/normalize-190.mjs';
import { readNarrativeSource, validateNarrative } from '../validator/index.mjs';
import { compareNormalizedModels, loadNormalizedModel, normalizeSourceForComparison } from './compare-190.mjs';
import { UpdatePathError } from './files.mjs';
import { analyzeMigrationRefusals, reportSourceRefusals } from './migration-refusals-190.mjs';
import { planMigrationFiles, writeMigratedFiles } from './migration-publication-190.mjs';
import { compareCodePoint, isRecord, nonEmptyString, normalizeRelative, uniqueStrings, stringArraysEqual } from './migration-values.mjs';
import { bindBoundaryComments, commentLines, findPair, setMapKey, deleteMapKey, replaceSequence, transferComments, updateLinkList } from './migration-yaml.mjs';
import { loadSplitPlan, resolveSplitRecords, checkSplitPlanOrders, applySplitPlan } from './split-plan-190.mjs';

const MANIFEST = 'narrative.yaml';

/** @typedef {{ code: string, file: string, path: string, message: string }} Refusal */
/** @typedef {{ relation: 'claim_evidence' | 'asset_claim' | 'asset_concept', from: string, to: string, held_by: string }} OneSidedLinkReport */
/** @typedef {{ field: string, id: string, written: string[], now: string[] }} LinkOrderChange */
/** @typedef {{ list: string, before: string[], after: string[] }} ListOrderChange */

/**
 * Perform the complete 1.8.15 -> 1.9.0 migration on a staged copy directory.
 *
 * @param {{
 *   root: string,
 *   sourceRelease: string,
 *   schemas190: string,
 *   baselineValidation: ReturnType<typeof validateNarrative>,
 *   splitPlan?: string | Record<string, unknown>,
 *   acceptOrder?: readonly string[],
 *   leaveOut?: readonly string[],
 *   validateCommand?: string,
 * }} options
 */
export function migrateCopyTo190(options) {
  const {
    root,
    sourceRelease,
    schemas190,
    baselineValidation,
    splitPlan: splitPlanInput,
    acceptOrder = [],
    leaveOut = [],
    validateCommand = 'validate',
  } = options;

  /** @type {Refusal[]} */
  const refusals = [];
  /** @param {string} code @param {string} file @param {string} fieldPath @param {string} message */
  const refuse = (code, file, fieldPath, message) => {
    const duplicate = refusals.some((r) => r.code === code && r.file === file && r.path === fieldPath && r.message === message);
    if (!duplicate) {
      refusals.push({ code, file, path: fieldPath, message });
    }
  };

  const splitPlan = loadSplitPlan(splitPlanInput);
  const acceptedOrders = new Set(acceptOrder.map((entry) => entry.trim()).filter(Boolean));
  const leaveOutList = leaveOut.map((entry) => normalizeRelative(entry.trim())).filter(Boolean);
  for (const item of leaveOutList) {
    if (!isSafeRelativePath(item)) {
      throw new UpdatePathError(item, 'leave-out', `Use a safe relative path for --leave-out: "${item}".`);
    }
  }
  const leaveOutSet = new Set(leaveOutList);

  const source = readNarrativeSource(root, sourceRelease);
  const beforeNormalized = normalizeSourceForComparison(source);

  /** @type {Map<string, any>} */
  const loadedByRole = new Map();
  /** @type {any[]} */
  const scriptPointers = [];
  /** @type {Set<string>} */
  const declaredFiles = new Set([MANIFEST]);
  /** @type {any} */
  let slidesPointer = null;

  for (const pointer of source.pointers) {
    if (pointer.relativeFile) {
      declaredFiles.add(normalizeRelative(pointer.relativeFile));
    }
    if (pointer.status !== 'loaded') continue;
    if (pointer.role === 'slides') {
      slidesPointer = pointer;
      continue;
    }
    if (pointer.role === 'script' || pointer.role === 'scripts') {
      scriptPointers.push(pointer);
      continue;
    }
    if (!loadedByRole.has(pointer.role)) {
      loadedByRole.set(pointer.role, pointer);
    }
  }

  for (const item of leaveOutSet) {
    if (declaredFiles.has(item)) {
      throw new UpdatePathError(item, 'leave-out', `"${item}" is part of the model and cannot be left out with --leave-out.`);
    }
  }

  const {
    allDiskFiles, leftOutApplied, sceneOrder, analyzedScripts, dropDurationScenes, matchAppearance,
    dropVariantSceneIdsIndices, dropShotSceneRefIndices,
  } = analyzeMigrationRefusals({ root, source, schemas190, declaredFiles, leaveOutSet, loadedByRole, scriptPointers, refuse });
  const scenesPtr = loadedByRole.get('scenes');
  const screenplayPtr = loadedByRole.get('screenplay');
  const storyworldPtr = loadedByRole.get('storyworld');
  const variantsPtr = loadedByRole.get('variants');
  const filmPtr = loadedByRole.get('film');
  const claimsPtr = loadedByRole.get('claims');
  const evidencePtr = loadedByRole.get('evidence');
  const conceptsPtr = loadedByRole.get('concepts');
  const assetsPtr = loadedByRole.get('assets');

  const targetPathByOld = planMigrationFiles({
    loadedByRole, analyzedScripts, slidesPointer, allDiskFiles, leaveOutSet, splitPlan, refuse,
  });

  reportSourceRefusals({ root, baselineValidation, sourceRelease, validateCommand, refusals, refuse });

  // Check requested split records and authored list order before editing.
  /** @type {ListOrderChange[]} */
  const acceptedOrderChanges = [];
  if (splitPlan) {
    resolveSplitRecords({ splitPlan, loadedByRole, analyzedScripts, sceneOrder, refuse });
    checkSplitPlanOrders({
      splitPlan,
      loadedByRole,
      analyzedScripts,
      scenesPtr,
      screenplayPtr,
      slidesPointer,
      acceptedOrders,
      acceptedOrderChanges,
      refuse,
    });
  }

  const blocked = () => ({
    ok: false,
    refusals,
    renamed: {},
    one_sided_links: [],
    link_order_changes: [],
    left_out: [],
    order_changes: [],
    changed: [],
    created: [],
  });
  if (refusals.length > 0) return blocked();

  // =========================================================================
  // Phase B: Apply 1.9.0 AST transforms (preserving comments & untouched bytes)
  // =========================================================================

  /** @type {Map<string, { source: string, doc: YAML.Document, dirty: boolean }>} */
  const astCache = new Map();
  /** @param {string} relPath */
  const openAst = (relPath) => {
    let entry = astCache.get(relPath);
    if (!entry) {
      const sourceText = fs.readFileSync(path.join(root, ...relPath.split('/')), 'utf8');
      const doc = YAML.parseDocument(sourceText);
      entry = { source: sourceText, doc, dirty: false };
      astCache.set(relPath, entry);
    }
    return entry;
  };

  // B1. Reciprocal links + one-sided link report + link order changes.
  const { oneSidedLinks, linkOrderChanges } = migrateReciprocalLinks({
    claimsPtr,
    evidencePtr,
    conceptsPtr,
    assetsPtr,
    openAst,
  });

  // B2. Scene-owned presence + conditional removals on scenes.
  if (scenesPtr) {
    const scenesFile = normalizeRelative(scenesPtr.relativeFile);
    const scenesEntry = openAst(scenesFile);
    const scenesRoot = /** @type {YAML.YAMLMap} */ (scenesEntry.doc.contents);
    const scenesSeq = /** @type {YAML.YAMLSeq} */ (findPair(scenesRoot, 'scenes')?.value);
    /** @type {Map<string, YAML.YAMLMap>} */
    const sceneNodeById = new Map();

    if (YAML.isSeq(scenesSeq)) {
      for (const item of scenesSeq.items) {
        if (!YAML.isMap(item)) continue;
        const idNode = findPair(item, 'id')?.value;
        const id = YAML.isScalar(idNode) && typeof idNode.value === 'string' ? idNode.value : null;
        if (id !== null) {
          sceneNodeById.set(id, item);
        }
        if (deleteMapKey(item, 'sequence')) {
          scenesEntry.dirty = true;
        }
        if (id !== null && dropDurationScenes.has(id)) {
          if (deleteMapKey(item, 'duration_seconds')) {
            scenesEntry.dirty = true;
          }
        }
      }
    }

    if (storyworldPtr) {
      const swFile = normalizeRelative(storyworldPtr.relativeFile);
      const swEntry = openAst(swFile);
      const swRoot = /** @type {YAML.YAMLMap} */ (swEntry.doc.contents);
      const charsSeq = findPair(swRoot, 'characters')?.value;
      if (YAML.isSeq(charsSeq)) {
        for (const charNode of charsSeq.items) {
          if (!YAML.isMap(charNode)) continue;
          const charIdNode = findPair(charNode, 'id')?.value;
          const charId = YAML.isScalar(charIdNode) && typeof charIdNode.value === 'string' ? charIdNode.value : null;
          const appsPair = findPair(charNode, 'appearances');
          if (!appsPair) continue;
          if (charId !== null && YAML.isSeq(appsPair.value)) {
            const sequence = appsPair.value;
            bindBoundaryComments(sequence);
            sequence.items.forEach((appNode, appIdx) => {
              if (!YAML.isMap(appNode)) return;
              const rawApp = appNode.toJS(swEntry.doc);
              if (!isRecord(rawApp)) return;
              const sceneId = nonEmptyString(rawApp.scene);
              const targetSceneNode = sceneId ? sceneNodeById.get(sceneId) : undefined;
              if (!targetSceneNode) return;

              moveAppearance(scenesEntry.doc, appNode, rawApp, charId, true);
              if (appIdx === 0) {
                transferComments(appsPair.key, appNode);
                transferComments(sequence, appNode, { deep: false });
              }

              let sceneAppsPair = findPair(targetSceneNode, 'appearances');
              /** @type {YAML.YAMLSeq} */
              let sceneAppsSeq;
              if (sceneAppsPair && YAML.isSeq(sceneAppsPair.value)) {
                sceneAppsSeq = sceneAppsPair.value;
              } else {
                sceneAppsSeq = new YAML.YAMLSeq();
                targetSceneNode.items.push(scenesEntry.doc.createPair('appearances', sceneAppsSeq));
              }
              sceneAppsSeq.items.push(appNode);
              scenesEntry.dirty = true;
            });
            if (sequence.items.length === 0) deleteMapKey(charNode, 'appearances');
            else charNode.items.splice(charNode.items.indexOf(appsPair), 1);
          }
          swEntry.dirty = true;
        }
      }
    }
  }

  // B3. Conditional removal: variants[].scene_selection.scene_ids alongside path_ref.
  if (variantsPtr && dropVariantSceneIdsIndices.size > 0) {
    const variantsFile = normalizeRelative(variantsPtr.relativeFile);
    const variantsEntry = openAst(variantsFile);
    const variantsRoot = /** @type {YAML.YAMLMap} */ (variantsEntry.doc.contents);
    const variantsSeq = findPair(variantsRoot, 'variants')?.value;
    if (YAML.isSeq(variantsSeq)) {
      for (const index of dropVariantSceneIdsIndices) {
        const varNode = variantsSeq.items[index];
        if (!YAML.isMap(varNode)) continue;
        const selPair = findPair(varNode, 'scene_selection');
        if (!selPair || !YAML.isMap(selPair.value)) continue;
        if (deleteMapKey(selPair.value, 'scene_ids')) {
          if (selPair.value.items.length === 0) {
            deleteMapKey(varNode, 'scene_selection');
          }
          variantsEntry.dirty = true;
        }
      }
    }
  }

  // B4. Conditional removal: film shots[].scene_ref alongside spans.
  if (filmPtr && dropShotSceneRefIndices.size > 0) {
    const filmFile = normalizeRelative(filmPtr.relativeFile);
    const filmEntry = openAst(filmFile);
    const filmRoot = /** @type {YAML.YAMLMap} */ (filmEntry.doc.contents);
    const shotsSeq = findPair(filmRoot, 'shots')?.value;
    if (YAML.isSeq(shotsSeq)) {
      for (const index of dropShotSceneRefIndices) {
        const shotNode = shotsSeq.items[index];
        if (!YAML.isMap(shotNode)) continue;
        if (deleteMapKey(shotNode, 'scene_ref')) {
          filmEntry.dirty = true;
        }
      }
    }
  }

  // B5. Translated appearance overlays on each script.
  for (const { pointer, file } of analyzedScripts) {
    const overlays = isRecord(pointer.content?.script) && Array.isArray(pointer.content.script.record_overlays)
      ? pointer.content.script.record_overlays
      : null;
    if (!overlays || !overlays.some((row) => isRecord(row) && Array.isArray(row.appearances))) {
      continue;
    }
    const scriptEntry = openAst(file);
    const scriptRoot = /** @type {YAML.YAMLMap} */ (scriptEntry.doc.contents);
    const scriptBody = findPair(scriptRoot, 'script')?.value;
    const overlaysSeq = YAML.isMap(scriptBody) ? findPair(scriptBody, 'record_overlays')?.value : null;
    if (!YAML.isSeq(overlaysSeq)) continue;

    /** @type {Map<string, Array<{ appIndex: number, node: YAML.Node }>>} */
    const movedByScene = new Map();
    /** @type {Set<number>} */
    const removeRowIndices = new Set();

    overlaysSeq.items.forEach((rowNode, rowIdx) => {
      if (!YAML.isMap(rowNode)) return;
      const appsPair = findPair(rowNode, 'appearances');
      if (!appsPair || !YAML.isSeq(appsPair.value)) return;
      const targetRefNode = findPair(rowNode, 'target_ref')?.value;
      const charId = YAML.isScalar(targetRefNode) && typeof targetRefNode.value === 'string' ? targetRefNode.value : null;
      if (!charId) return;

      let firstMoved;
      for (const itemNode of appsPair.value.items) {
        if (!YAML.isMap(itemNode)) continue;
        const rawItem = itemNode.toJS(scriptEntry.doc);
        if (!isRecord(rawItem)) continue;
        const sceneId = nonEmptyString(rawItem.scene);
        if (!sceneId) continue;
        const [appIndex] = matchAppearance(sceneId, charId, normalizedAppearanceTransitions(rawItem));
        moveAppearance(scriptEntry.doc, itemNode, rawItem, charId, false);
        firstMoved ??= itemNode;
        const bucket = movedByScene.get(sceneId) ?? [];
        bucket.push({ appIndex, node: itemNode });
        movedByScene.set(sceneId, bucket);
      }

      if (firstMoved) {
        transferComments(appsPair.key, firstMoved);
        transferComments(appsPair.value, firstMoved, { deep: false });
        rowNode.items.splice(rowNode.items.indexOf(appsPair), 1);
      } else {
        deleteMapKey(rowNode, 'appearances');
      }
      if (firstMoved && rowNode.items.length === 1 && findPair(rowNode, 'target_ref')) {
        transferComments(rowNode, firstMoved);
        removeRowIndices.add(rowIdx);
      }
      scriptEntry.dirty = true;
    });

    // Map existing scene overlay rows by target_ref before appending new ones.
    /** @type {Map<string, YAML.YAMLMap>} */
    const existingSceneRow = new Map();
    for (const rowNode of overlaysSeq.items) {
      if (!YAML.isMap(rowNode)) continue;
      const targetRefNode = findPair(rowNode, 'target_ref')?.value;
      if (YAML.isScalar(targetRefNode) && typeof targetRefNode.value === 'string') {
        existingSceneRow.set(targetRefNode.value, rowNode);
      }
    }

    for (const sceneId of sceneOrder) {
      const moved = movedByScene.get(sceneId);
      if (!moved || moved.length === 0) continue;
      moved.sort((a, b) => a.appIndex - b.appIndex);
      const existing = existingSceneRow.get(sceneId);
      if (existing) {
        const appsSeq = new YAML.YAMLSeq();
        for (const item of moved) appsSeq.items.push(item.node);
        setMapKey(scriptEntry.doc, existing, 'appearances', appsSeq);
      } else {
        const newRow = new YAML.YAMLMap();
        newRow.items.push(scriptEntry.doc.createPair('target_ref', sceneId));
        const appsSeq = new YAML.YAMLSeq();
        for (const item of moved) appsSeq.items.push(item.node);
        newRow.items.push(scriptEntry.doc.createPair('appearances', appsSeq));
        overlaysSeq.items.push(newRow);
      }
      scriptEntry.dirty = true;
    }

    // Remove emptied character rows in reverse index order.
    for (const idx of [...removeRowIndices].sort((a, b) => b - a)) {
      overlaysSeq.items.splice(idx, 1);
    }
  }

  // B6. Update narrative.yaml manifest to 1.9.0 layout.
  const manifestEntry = openAst(MANIFEST);
  const manifestRoot = /** @type {YAML.YAMLMap} */ (manifestEntry.doc.contents);
  setMapKey(manifestEntry.doc, manifestRoot, 'schemaVersion', '1.9.0');
  if (splitPlan && splitPlan.slices.length > 0) {
    setMapKey(manifestEntry.doc, manifestRoot, 'slices', splitPlan.slices, { flow: true });
  }
  const primaryLang = analyzedScripts[0]?.normLang ?? null;
  if (primaryLang !== null) {
    setMapKey(manifestEntry.doc, manifestRoot, 'primary_language', primaryLang);
  }
  const boundSlidesPath = slidesPointer?.relativeFile ? normalizeRelative(slidesPointer.relativeFile) : null;
  if (boundSlidesPath !== null) {
    const planes = findPair(manifestRoot, 'planes')?.value;
    const delivery = YAML.isMap(planes) ? findPair(planes, 'delivery')?.value : null;
    const slides = YAML.isMap(delivery) ? findPair(delivery, 'slides') : null;
    if (slides && YAML.isScalar(slides.value)) {
      slides.value.value = boundSlidesPath;
      delivery.items.splice(delivery.items.indexOf(slides), 1);
      if (YAML.isScalar(slides.key)) slides.key.value = 'slides';
      manifestRoot.items.push(slides);
    } else {
      setMapKey(manifestEntry.doc, manifestRoot, 'slides', boundSlidesPath);
    }
  }
  deleteMapKey(manifestRoot, 'planes');
  manifestEntry.dirty = true;

  // B7. Optional split-plan execution on the 1.9.0 ASTs.
  /** @type {Map<string, YAML.Document>} */
  const createdShards = new Map();
  if (splitPlan && splitPlan.entries.length > 0) {
    applySplitPlan({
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
    });
    if (refusals.length > 0) return blocked();
  }

  // =========================================================================
  // Phase C: Write dirty files, rename moved files, remove left-out files
  // =========================================================================

  const { renamed, changedFiles, createdFiles } = writeMigratedFiles({
    root, leftOutApplied, astCache, targetPathByOld, createdShards,
  });

  // =========================================================================
  // Phase D: Validate migrated copy under 1.9.0 and prove normalized equality
  // =========================================================================

  const postValidation = validateNarrative({
    modelPath: root,
    schemasPath: schemas190,
    compat: false,
  });
  if (postValidation.exit_code !== 0) {
    for (const finding of postValidation.findings) {
      if (finding.severity === 'error') {
        const relFile = path.isAbsolute(finding.file)
          ? normalizeRelative(path.relative(root, finding.file))
          : normalizeRelative(finding.file);
        refuse(finding.code || 'migrate_post_validation_failed', relFile, finding.path || 'root', finding.message);
      }
    }
    if (refusals.length === 0) {
      refuse('migrate_post_validation_failed', MANIFEST, 'root', 'The migrated copy did not pass Narrative 1.9.0 validation.');
    }
    return {
      ok: false,
      refusals,
      renamed,
      one_sided_links: oneSidedLinks,
      link_order_changes: linkOrderChanges,
      left_out: leftOutApplied.sort(compareCodePoint),
      order_changes: acceptedOrderChanges,
      changed: [...new Set(changedFiles)].sort(compareCodePoint),
      created: createdFiles.sort(compareCodePoint),
    };
  }

  const afterNormalized = loadNormalizedModel(root);
  const slidesMoved = beforeNormalized.manifest.slides !== afterNormalized.manifest.slides
    && beforeNormalized.manifest.slides !== null
    && afterNormalized.manifest.slides !== null
    && normalizeRelative(beforeNormalized.manifest.slides) === normalizeRelative(afterNormalized.manifest.slides);
  const equivalence = compareNormalizedModels(beforeNormalized, afterNormalized, {
    slidesMoved,
    orderChanges: acceptedOrderChanges,
  });
  if (!equivalence.equal) {
    throw new UpdatePathError(
      MANIFEST,
      'equivalence',
      `Migrated copy differs from the source normalized model: ${equivalence.differences.join('; ')}`,
    );
  }

  return {
    ok: true,
    refusals: [],
    renamed,
    one_sided_links: oneSidedLinks,
    link_order_changes: linkOrderChanges,
    left_out: leftOutApplied.sort(compareCodePoint),
    order_changes: acceptedOrderChanges,
    changed: [...new Set(changedFiles)].sort(compareCodePoint),
    created: createdFiles.sort(compareCodePoint),
  };
}

// Keep the moved nodes themselves so note text, scalar styles and comments travel together.
function moveAppearance(doc, node, raw, characterId, withPresence) {
  setMapKey(doc, node, 'character_ref', characterId);
  deleteMapKey(node, 'scene');
  if (withPresence) {
    const summary = findPair(node, 'presence');
    const sequence = findPair(node, 'presence_sequence');
    if (sequence) {
      if (summary) deleteMapKey(node, 'presence', sequence.value);
      sequence.key.value = 'presence';
    } else if (YAML.isScalar(summary?.value)) {
      const wrapped = new YAML.YAMLSeq();
      // A block scalar requires a block list.
      wrapped.flow = !['BLOCK_FOLDED', 'BLOCK_LITERAL'].includes(summary.value.type);
      wrapped.items.push(summary.value);
      summary.value = wrapped;
    } else if (!summary) {
      setMapKey(doc, node, 'presence', legacyAppearancePresence(raw), { flow: true });
    }
  }
  const transitions = findPair(node, 'on_transitions')?.value;
  const normalized = normalizedAppearanceTransitions(raw);
  if (YAML.isSeq(transitions) && normalized !== null) replaceSequence(doc, transitions, normalized);
}

/**
 * Migrate the three reciprocal link pairs, recording every one-sided link
 * and every removed list whose own entries change order or lose repeats.
 */
function migrateReciprocalLinks({ claimsPtr, evidencePtr, conceptsPtr, assetsPtr, openAst }) {
  /** @type {OneSidedLinkReport[]} */
  const oneSidedLinks = [];
  /** @type {LinkOrderChange[]} */
  const linkOrderChanges = [];

  const specs = [
    {
      relation: /** @type {const} */ ('claim_evidence'),
      keepPtr: claimsPtr,
      dropPtr: evidencePtr,
      keepListKey: 'claims',
      dropListKey: 'evidence',
      keepField: 'claims.evidence_refs',
      dropField: 'evidence.backs_claims',
      dropKey: 'backs_claims',
      readKeep: (rec) => rec.evidence_refs,
      writeKeepAst: (doc, map, list) => updateLinkList(doc, map, 'evidence_refs', list),
    },
    {
      relation: /** @type {const} */ ('asset_claim'),
      keepPtr: assetsPtr,
      dropPtr: claimsPtr,
      keepListKey: 'assets',
      dropListKey: 'claims',
      keepField: 'assets.illustrates.claims',
      dropField: 'claims.asset_refs',
      dropKey: 'asset_refs',
      readKeep: (rec) => (isRecord(rec.illustrates) ? rec.illustrates.claims : undefined),
      writeKeepAst: (doc, map, list) => {
        let illPair = findPair(map, 'illustrates');
        /** @type {YAML.YAMLMap} */
        let illMap;
        if (illPair && YAML.isMap(illPair.value)) {
          illMap = illPair.value;
        } else {
          illMap = new YAML.YAMLMap();
          illMap.flow = Boolean(map.flow);
          map.items.push(doc.createPair('illustrates', illMap));
        }
        return updateLinkList(doc, illMap, 'claims', list);
      },
    },
    {
      relation: /** @type {const} */ ('asset_concept'),
      keepPtr: assetsPtr,
      dropPtr: conceptsPtr,
      keepListKey: 'assets',
      dropListKey: 'concepts',
      keepField: 'assets.illustrates.concepts',
      dropField: 'concepts.illustrated_by_assets',
      dropKey: 'illustrated_by_assets',
      readKeep: (rec) => (isRecord(rec.illustrates) ? rec.illustrates.concepts : undefined),
      writeKeepAst: (doc, map, list) => {
        let illPair = findPair(map, 'illustrates');
        /** @type {YAML.YAMLMap} */
        let illMap;
        if (illPair && YAML.isMap(illPair.value)) {
          illMap = illPair.value;
        } else {
          illMap = new YAML.YAMLMap();
          illMap.flow = Boolean(map.flow);
          map.items.push(doc.createPair('illustrates', illMap));
        }
        return updateLinkList(doc, illMap, 'concepts', list);
      },
    },
  ];

  for (const spec of specs) {
    const keepList = Array.isArray(spec.keepPtr?.content?.[spec.keepListKey])
      ? spec.keepPtr.content[spec.keepListKey]
      : [];
    const dropList = Array.isArray(spec.dropPtr?.content?.[spec.dropListKey])
      ? spec.dropPtr.content[spec.dropListKey]
      : [];

    /** @type {Set<string>} */
    const forward = new Set();
    /** @type {Set<string>} */
    const reverse = new Set();
    /** @type {Map<string, string[]>} */
    const mergedByFromId = new Map();
    /** @type {Set<string>} */
    const changedKeepId = new Set();
    /** @type {Map<string, number>} */
    const keepIndexById = new Map();

    keepList.forEach((rec, index) => {
      if (!isRecord(rec)) return;
      const fromId = nonEmptyString(rec.id);
      if (!fromId) return;
      if (!keepIndexById.has(fromId)) keepIndexById.set(fromId, index);
      const raw = spec.readKeep(rec);
      if (Array.isArray(raw)) {
        const deduped = uniqueStrings(raw);
        mergedByFromId.set(fromId, [...deduped]);
        if (deduped.length !== raw.length) changedKeepId.add(fromId);
        for (const toId of deduped) {
          forward.add(`${fromId}\0${toId}`);
        }
      } else {
        mergedByFromId.set(fromId, []);
      }
    });

    /** @type {Array<{ id: string, written: string[] }>} */
    const writtenDrops = [];
    let dropFileChanged = false;
    dropList.forEach((rec) => {
      if (!isRecord(rec)) return;
      const toId = nonEmptyString(rec.id);
      const rawDrop = rec[spec.dropKey];
      if (Object.hasOwn(rec, spec.dropKey)) {
        dropFileChanged = true;
      }
      if (!toId || !Array.isArray(rawDrop)) return;
      const rawStrings = rawDrop.filter((item) => typeof item === 'string');
      if (rawStrings.length > 0) {
        writtenDrops.push({ id: toId, written: rawStrings });
      }
      for (const fromId of uniqueStrings(rawStrings)) {
        reverse.add(`${fromId}\0${toId}`);
        const list = mergedByFromId.get(fromId);
        if (!list) continue;
        if (!list.includes(toId)) {
          list.push(toId);
          changedKeepId.add(fromId);
        }
      }
    });

    // Collect one-sided links for this relation, sorted by from then to.
    /** @type {OneSidedLinkReport[]} */
    const relOneSided = [];
    for (const pair of forward) {
      if (!reverse.has(pair)) {
        const [from, to] = pair.split('\0');
        relOneSided.push({ relation: spec.relation, from, to, held_by: spec.keepField });
      }
    }
    for (const pair of reverse) {
      if (!forward.has(pair)) {
        const [from, to] = pair.split('\0');
        relOneSided.push({ relation: spec.relation, from, to, held_by: spec.dropField });
      }
    }
    relOneSided.sort((a, b) => compareCodePoint(a.from, b.from) || compareCodePoint(a.to, b.to));
    oneSidedLinks.push(...relOneSided);

    // Compute final reverse lookup in kept-list record order for link_order_changes.
    /** @type {Map<string, string[]>} */
    const reverseNow = new Map();
    keepList.forEach((rec) => {
      if (!isRecord(rec)) return;
      const fromId = nonEmptyString(rec.id);
      if (!fromId) return;
      for (const toId of mergedByFromId.get(fromId) ?? []) {
        const bucket = reverseNow.get(toId) ?? [];
        if (!bucket.includes(fromId)) bucket.push(fromId);
        reverseNow.set(toId, bucket);
      }
    });

    for (const { id, written } of writtenDrops) {
      const writtenSet = new Set(written);
      const now = (reverseNow.get(id) ?? []).filter((fromId) => writtenSet.has(fromId));
      if (!stringArraysEqual(written, now)) {
        linkOrderChanges.push({ field: spec.dropField, id, written, now });
      }
    }

    const updatedLists = new Map();
    const updateKept = (fromId) => {
      if (updatedLists.has(fromId)) return updatedLists.get(fromId);
      const idx = keepIndexById.get(fromId);
      if (idx === undefined || !spec.keepPtr) return null;
      const keepEntry = openAst(normalizeRelative(spec.keepPtr.relativeFile));
      const keepSeq = findPair(keepEntry.doc.contents, spec.keepListKey)?.value;
      const record = YAML.isSeq(keepSeq) ? keepSeq.items[idx] : null;
      if (!YAML.isMap(record)) return null;
      const updatedList = spec.writeKeepAst(keepEntry.doc, record, mergedByFromId.get(fromId) ?? []);
      updatedLists.set(fromId, updatedList);
      keepEntry.dirty = true;
      return updatedList;
    };
    for (const fromId of changedKeepId) updateKept(fromId);

    if (spec.dropPtr && dropFileChanged) {
      const dropEntry = openAst(normalizeRelative(spec.dropPtr.relativeFile));
      const dropSeq = findPair(dropEntry.doc.contents, spec.dropListKey)?.value;
      if (!YAML.isSeq(dropSeq)) continue;
      for (const node of dropSeq.items) {
        if (!YAML.isMap(node)) continue;
        const pair = findPair(node, spec.dropKey);
        if (!pair) continue;
        const toId = findPair(node, 'id')?.value?.value;
        if (YAML.isSeq(pair.value) && pair.value.items.length > 0 && commentLines(pair).length > 0) {
          let firstDestination;
          for (const reference of pair.value.items) {
            const fromId = YAML.isScalar(reference) ? reference.value : null;
            const keptList = fromId === null ? null : updateKept(fromId);
            const destination = YAML.isSeq(keptList)
              ? keptList.items.find((item) => YAML.isScalar(item) && item.value === toId)
              : null;
            firstDestination ??= destination;
            transferComments(reference, destination ?? node, { after: !destination });
          }
          transferComments(pair.key, firstDestination ?? node, { after: !firstDestination });
          transferComments(pair.value, firstDestination ?? node, { after: !firstDestination, deep: false });
          node.items.splice(node.items.indexOf(pair), 1);
        } else {
          deleteMapKey(node, spec.dropKey);
        }
        dropEntry.dirty = true;
      }
    }
  }

  return { oneSidedLinks, linkOrderChanges };
}
