// @ts-check
// SPDX-License-Identifier: FSL-1.1-Apache-2.0
import fs from 'node:fs';
import path from 'node:path';
import { isLanguageTag, normalizeLanguageTag } from '../validator/core/discovery-190.mjs';
import { loadNarrativeSchemaRegistry } from '../validator/core/native-schema.mjs';
import {
  createAppearanceOverlayMatcher, createShotSpanInspector, normalizedAppearanceTransitions,
  secondsToMilliseconds, sumTimedSegments,
} from '../validator/core/normalize-190.mjs';
import { indexConnectedTransitions, walkConnectedPath } from '../validator/core/delivery-route.mjs';
import { strongestPresence } from '../validator/core/route-scope.mjs';
import { isNarrativeSideDirectory, isNarrativeSideFile } from '../validator/core/unread-files.mjs';
import { compareCodePoint, isRecord, nonEmptyString, normalizeRelative, uniqueStrings, stringArraysEqual } from './migration-values.mjs';

const MANIFEST = 'narrative.yaml';
const YAML_ANY_CASE = /\.ya?ml$/i;

/** @param {number} ms */
function formatSeconds(ms) {
  const seconds = ms / 1000;
  return Number.isInteger(seconds) ? String(seconds) : String(Number(seconds.toFixed(6)));
}

/** @param {string[]} items */
function formatSceneList(items) {
  if (items.length <= 1) return items[0] ?? '';
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;
}

/** @param {unknown} doc @param {string} pointer */
function getAtJsonPointer(doc, pointer) {
  if (!pointer || pointer === '/' || pointer === 'root') return doc;
  const parts = pointer.replace(/^\//u, '').split('/').map((s) => s.replace(/~1/g, '/').replace(/~0/g, '~'));
  /** @type {any} */
  let current = doc;
  for (const part of parts) {
    if (current === null || current === undefined) return undefined;
    current = Array.isArray(current) ? current[Number(part)] : current[part];
  }
  return current;
}

/** @param {string} root */
function collectAllDiskFiles(root) {
  /** @type {string[]} */
  const files = [];
  /** @param {string} relDir */
  function walk(relDir) {
    const absDir = relDir ? path.join(root, ...relDir.split('/')) : root;
    const entries = fs.readdirSync(absDir, { withFileTypes: true })
      .sort((a, b) => compareCodePoint(a.name, b.name));
    if (relDir !== '' && entries.some((e) => e.name === MANIFEST && e.isFile())) {
      return;
    }
    for (const entry of entries) {
      if (!relDir && isNarrativeSideDirectory(entry.name)) {
        continue;
      }
      const rel = relDir ? `${relDir}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        walk(rel);
      } else if (entry.isFile()) {
        files.push(rel);
      }
    }
  }
  walk('');
  return files;
}

export function analyzeMigrationRefusals({ root, source, schemas190, declaredFiles, leaveOutSet, loadedByRole, scriptPointers, refuse }) {
  // 1. Unread YAML files and stray folders.
  const allDiskFiles = collectAllDiskFiles(root);
  /** @type {string[]} */
  const leftOutApplied = [];
  for (const rel of allDiskFiles) {
    if (!YAML_ANY_CASE.test(rel)) continue;
    if (declaredFiles.has(rel)) continue;
    if (isNarrativeSideFile(rel, { includeSlides: false, presentationPlane: true, caseSensitiveYaml: true })) {
      continue;
    }
    if (leaveOutSet.has(rel)) {
      leftOutApplied.push(rel);
      continue;
    }
    refuse(
      'migrate_unread_file',
      rel,
      'root',
      `"${rel}" is no part of the model. Name it under planes.delivery.slides, or leave it out of the copy with --leave-out ${rel}.`,
    );
  }

  const scenesPtr = loadedByRole.get('scenes');
  const screenplayPtr = loadedByRole.get('screenplay');
  const storyworldPtr = loadedByRole.get('storyworld');
  const variantsPtr = loadedByRole.get('variants');
  const filmPtr = loadedByRole.get('film');
  const claimsPtr = loadedByRole.get('claims');
  const evidencePtr = loadedByRole.get('evidence');
  const conceptsPtr = loadedByRole.get('concepts');
  const assetsPtr = loadedByRole.get('assets');

  const scenesList = Array.isArray(scenesPtr?.content?.scenes) ? scenesPtr.content.scenes : [];
  /** @type {string[]} */
  const sceneOrder = [];
  /** @type {Map<string, number>} */
  const sceneIndexById = new Map();
  scenesList.forEach((scene, index) => {
    const id = isRecord(scene) ? nonEmptyString(scene.id) : null;
    if (id !== null && !sceneIndexById.has(id)) {
      sceneIndexById.set(id, index);
      sceneOrder.push(id);
    }
  });

  // 2. Scene sequence.prev / sequence.next conflicts.
  if (scenesPtr) {
    const scenesFile = normalizeRelative(scenesPtr.relativeFile);
    scenesList.forEach((scene, index) => {
      if (!isRecord(scene) || !isRecord(scene.sequence)) return;
      const id = nonEmptyString(scene.id) ?? `scenes[${index}]`;
      const expectedPrev = index > 0 && isRecord(scenesList[index - 1]) ? nonEmptyString(scenesList[index - 1].id) : null;
      const expectedNext = index < scenesList.length - 1 && isRecord(scenesList[index + 1]) ? nonEmptyString(scenesList[index + 1].id) : null;
      const writtenPrev = nonEmptyString(scene.sequence.prev);
      const writtenNext = nonEmptyString(scene.sequence.next);
      if (writtenPrev !== null && writtenPrev !== expectedPrev) {
        const reason = expectedPrev === null
          ? `Scene ${id} names ${writtenPrev} as the previous scene, but it is the first scene in the list. Put the scenes in the order you mean, or correct sequence.`
          : `Scene ${id} names ${writtenPrev} as the previous scene, but ${expectedPrev} precedes it in the list. Put the scenes in the order you mean, or correct sequence.`;
        refuse('migrate_scene_order_conflict', scenesFile, `/scenes/${index}/sequence/prev`, reason);
      }
      if (writtenNext !== null && writtenNext !== expectedNext) {
        const reason = expectedNext === null
          ? `Scene ${id} names ${writtenNext} as the next scene, but it is the last scene in the list. Put the scenes in the order you mean, or correct sequence.`
          : `Scene ${id} names ${writtenNext} as the next scene, but ${expectedNext} follows it in the list. Put the scenes in the order you mean, or correct sequence.`;
        refuse('migrate_scene_order_conflict', scenesFile, `/scenes/${index}/sequence/next`, reason);
      }
    });
  }

  // 3. Character appearance order & presence summary conflicts.
  /** @type {Map<string, Array<{ characterId: string, onTransitions: string[] | null, index: number }>>} */
  const plannedSceneAppearances = new Map();
  if (storyworldPtr && Array.isArray(storyworldPtr.content?.characters)) {
    const swFile = normalizeRelative(storyworldPtr.relativeFile);
    storyworldPtr.content.characters.forEach((character, charIndex) => {
      if (!isRecord(character) || !Array.isArray(character.appearances)) return;
      const charId = nonEmptyString(character.id) ?? `characters[${charIndex}]`;
      let prevPos = -1;
      /** @type {string | null} */
      let prevSceneId = null;

      character.appearances.forEach((app, appIndex) => {
        if (!isRecord(app)) return;
        const sceneId = nonEmptyString(app.scene);
        if (sceneId !== null) {
          const pos = sceneIndexById.get(sceneId);
          if (pos !== undefined) {
            if (prevPos > pos && prevSceneId !== null) {
              refuse(
                'migrate_appearance_order_lost',
                swFile,
                `/characters/${charIndex}/appearances/${appIndex}`,
                `${charId} lists ${prevSceneId} before ${sceneId}, but the scenes run ${sceneId}, ${prevSceneId}. Put the appearances of ${charId} in the order of the scenes.`,
              );
            }
            if (pos > prevPos) {
              prevPos = pos;
              prevSceneId = sceneId;
            }
          }
          const bucket = plannedSceneAppearances.get(sceneId) ?? [];
          bucket.push({
            characterId: charId,
            onTransitions: normalizedAppearanceTransitions(app),
            index: bucket.length,
          });
          plannedSceneAppearances.set(sceneId, bucket);
        }

        if (Array.isArray(app.presence_sequence) && app.presence_sequence.length > 0 && typeof app.presence === 'string') {
          const expected = strongestPresence(app.presence_sequence);
          if (expected !== null && expected !== app.presence) {
            refuse(
              'migrate_presence_conflict',
              swFile,
              `/characters/${charIndex}/appearances/${appIndex}/presence`,
              `${charId} in ${sceneId ?? '?'} has presence ${app.presence}, but its presence_sequence ${app.presence_sequence.join(', ')} gives ${expected}. Correct one of them.`,
            );
          }
        }
      });
    });
  }

  // 4. Scene manual duration vs timed screenplay segments.
  /** @type {Set<string>} */
  const dropDurationScenes = new Set();
  if (scenesPtr && screenplayPtr && Array.isArray(screenplayPtr.content?.scenes)) {
    const scenesFile = normalizeRelative(scenesPtr.relativeFile);
    /** @type {Map<string, number>} */
    const timedSegmentSumByScene = new Map();
    for (const spScene of screenplayPtr.content.scenes) {
      if (!isRecord(spScene)) continue;
      const sceneRef = nonEmptyString(spScene.scene_ref);
      if (!sceneRef || !Array.isArray(spScene.segments) || spScene.segments.length === 0) continue;
      const sumMs = sumTimedSegments(spScene.segments.map((seg) => ({
        durationMs: secondsToMilliseconds(isRecord(seg) ? seg.duration_seconds : null),
      })));
      if (sumMs !== null) timedSegmentSumByScene.set(sceneRef, sumMs);
    }
    scenesList.forEach((scene, index) => {
      if (!isRecord(scene)) return;
      const id = nonEmptyString(scene.id);
      const writtenMs = secondsToMilliseconds(scene.duration_seconds);
      if (!id || writtenMs === null) return;
      const sumMs = timedSegmentSumByScene.get(id);
      if (sumMs === undefined) return;
      if (writtenMs !== sumMs) {
        refuse(
          'migrate_duration_conflict',
          scenesFile,
          `/scenes/${index}/duration_seconds`,
          `Scene ${id} has duration_seconds ${scene.duration_seconds}, but its segments add up to ${formatSeconds(sumMs)} seconds. Correct one of them.`,
        );
      } else {
        dropDurationScenes.add(id);
      }
    });
  }

  // 5. Variant scene_ids alongside path_ref.
  /** @type {Set<number>} */
  const dropVariantSceneIdsIndices = new Set();
  if (variantsPtr && Array.isArray(variantsPtr.content?.variants)) {
    const variantsFile = normalizeRelative(variantsPtr.relativeFile);
    const connectedIndex = indexConnectedTransitions(scenesPtr?.content);
    const graphPaths = isRecord(scenesPtr?.content?.graph) && Array.isArray(scenesPtr.content.graph.paths)
      ? scenesPtr.content.graph.paths
      : [];
    /** @type {Map<string, string[] | null>} */
    const firstVisitsByPath = new Map();
    for (const pathObj of graphPaths) {
      if (!isRecord(pathObj)) continue;
      const pathId = nonEmptyString(pathObj.id);
      if (!pathId) continue;
      const visits = connectedIndex
        ? walkConnectedPath(connectedIndex.entry, pathObj, connectedIndex.transitionsById)
        : null;
      firstVisitsByPath.set(pathId, visits === null ? null : uniqueStrings(visits.map((v) => v.sceneId)));
    }

    variantsPtr.content.variants.forEach((variant, index) => {
      if (!isRecord(variant)) return;
      const pathRef = nonEmptyString(variant.path_ref);
      const selection = isRecord(variant.scene_selection) ? variant.scene_selection : null;
      if (pathRef === null || !selection || !Array.isArray(selection.scene_ids)) return;
      const writtenIds = selection.scene_ids.filter((id) => typeof id === 'string');
      const firstVisits = firstVisitsByPath.get(pathRef) ?? null;
      if (firstVisits !== null && stringArraysEqual(writtenIds, firstVisits)) {
        dropVariantSceneIdsIndices.add(index);
      } else {
        const varId = nonEmptyString(variant.id) ?? `variants[${index}]`;
        const visitsLabel = firstVisits ? firstVisits.join(', ') : 'no connected scenes';
        refuse(
          'migrate_path_scenes_conflict',
          variantsFile,
          `/variants/${index}/scene_selection/scene_ids`,
          `Variant ${varId} selects ${writtenIds.join(', ')}, but path ${pathRef} visits ${visitsLabel}. Correct the list, or remove path_ref.`,
        );
      }
    });
  }

  // 6. Film shots scene_ref alongside spans.
  /** @type {Set<number>} */
  const dropShotSceneRefIndices = new Set();
  if (filmPtr && Array.isArray(filmPtr.content?.shots)) {
    const filmFile = normalizeRelative(filmPtr.relativeFile);
    const inspectSpan = createShotSpanInspector(filmPtr.content.lines);
    filmPtr.content.shots.forEach((shot, index) => {
      if (!isRecord(shot) || !isRecord(shot.spans)) return;
      const shotId = nonEmptyString(shot.id) ?? `shots[${index}]`;
      const writtenScene = nonEmptyString(shot.scene_ref);
      const span = inspectSpan(shot.spans);
      if (span.status === 'none') return;
      if (span.status === 'backwards') {
        refuse(
          'migrate_shot_scene_conflict',
          filmFile,
          `/shots/${index}/spans`,
          `Shot ${shotId} has spans from ${span.from} to ${span.to} running backwards. Divide the shot, or correct its lines.`,
        );
        return;
      }
      if (span.status === 'missing_line') {
        refuse(
          'migrate_shot_scene_conflict',
          filmFile,
          `/shots/${index}/spans`,
          `Shot ${shotId} references unknown line ${span.lineId}. Divide the shot, or correct its lines.`,
        );
        return;
      }
      if (!span.singleScene) {
        const prefix = writtenScene !== null ? `Shot ${shotId} belongs to ${writtenScene}` : `Shot ${shotId} has spans`;
        refuse(
          'migrate_shot_scene_conflict',
          filmFile,
          `/shots/${index}/spans`,
          `${prefix}, but its lines belong to ${formatSceneList(span.scenes)}. Divide the shot, or correct its lines.`,
        );
        return;
      }
      const derivedScene = span.scenes[0];
      if (writtenScene !== null && writtenScene !== derivedScene) {
        refuse(
          'migrate_shot_scene_conflict',
          filmFile,
          `/shots/${index}/spans`,
          `Shot ${shotId} belongs to ${writtenScene}, but its lines belong to ${derivedScene}. Divide the shot, or correct its lines.`,
        );
        return;
      }
      if (writtenScene !== null) {
        dropShotSceneRefIndices.add(index);
      }
    });
  }

  // 7. Script language tags and appearance overlay matching.
  /** @type {Map<string, string>} */
  const scriptFileByNormalizedLang = new Map();
  /** @type {Array<{ pointer: any, file: string, normLang: string | null }>} */
  const analyzedScripts = [];
  const matchAppearance = createAppearanceOverlayMatcher((id) => plannedSceneAppearances.get(id) ?? []);
  for (const ptr of scriptPointers) {
    const file = normalizeRelative(ptr.relativeFile);
    const voice = isRecord(ptr.content?.voice) ? ptr.content.voice : null;
    const rawLang = voice?.language;
    /** @type {string | null} */
    let normLang = null;
    if (typeof rawLang !== 'string' || !isLanguageTag(rawLang)) {
      const shown = typeof rawLang === 'string' ? rawLang : String(rawLang ?? '');
      refuse(
        'migrate_language_invalid',
        file,
        '/voice/language',
        `"${shown}" in "${file}" is no language tag. Write a tag such as "pl-PL" there and in the variants that use it.`,
      );
    } else {
      normLang = normalizeLanguageTag(rawLang);
      const previousFile = scriptFileByNormalizedLang.get(normLang);
      if (previousFile !== undefined) {
        refuse(
          'migrate_language_invalid',
          file,
          '/voice/language',
          `More than one script uses language "${normLang}" ("${previousFile}" and "${file}"). Give each script a distinct language tag.`,
        );
      } else {
        scriptFileByNormalizedLang.set(normLang, file);
      }
    }
    analyzedScripts.push({ pointer: ptr, file, normLang });

    // Check translated appearance overlays.
    const overlays = isRecord(ptr.content?.script) && Array.isArray(ptr.content.script.record_overlays)
      ? ptr.content.script.record_overlays
      : [];
    /** @type {Set<string>} */
    const seenOverlayTargets = new Set();
    overlays.forEach((row, rowIdx) => {
      if (!isRecord(row) || !Array.isArray(row.appearances)) return;
      const charId = nonEmptyString(row.target_ref) ?? '?';
      row.appearances.forEach((item, appIdx) => {
        if (!isRecord(item)) return;
        const sceneId = nonEmptyString(item.scene) ?? '?';
        const candidates = matchAppearance(sceneId, charId, normalizedAppearanceTransitions(item));
        const uniqueKey = `${sceneId}\0${candidates[0]}`;
        if (candidates.length !== 1 || seenOverlayTargets.has(uniqueKey)) {
          refuse(
            'migrate_overlay_unmatched',
            file,
            `/script/record_overlays/${rowIdx}/appearances/${appIdx}`,
            `The note for ${charId} in ${sceneId} matches no appearance. Correct its scene or its transitions.`,
          );
        } else {
          seenOverlayTargets.add(uniqueKey);
        }
      });
    });
  }

  // 8. 1.9.0 format checks (date, date-time, uri, HTTP(S) CTA url).
  const registry190 = loadNarrativeSchemaRegistry(schemas190);
  if (registry190.checkFormats) {
    /** @type {Array<{ file: string, path: string, message: string }>} */
    const formatFindings = [];
    for (const pointer of source.pointers) {
      if (pointer.status !== 'loaded' || !pointer.schemaUrn || !isRecord(pointer.content)) continue;
      registry190.checkFormats(
        pointer.schemaUrn,
        pointer.content,
        normalizeRelative(pointer.relativeFile),
        pointer.label,
        formatFindings,
      );
    }
    for (const finding of formatFindings) {
      const ptr = source.pointers.find((p) => p.relativeFile && normalizeRelative(p.relativeFile) === finding.file);
      const rawValue = ptr ? getAtJsonPointer(ptr.content, finding.path) : undefined;
      const marker = 'must match ';
      const markerIdx = finding.message.indexOf(marker);
      const requirement = markerIdx >= 0 ? finding.message.slice(markerIdx + marker.length) : 'the required format';
      const valueText = typeof rawValue === 'string' ? rawValue : String(rawValue ?? '');
      refuse(
        'migrate_format_invalid',
        finding.file,
        finding.path,
        `"${valueText}" must match ${requirement}. Correct the value, or remove it.`,
      );
    }
  }

  return {
    allDiskFiles, leftOutApplied, sceneOrder, analyzedScripts, dropDurationScenes, matchAppearance,
    dropVariantSceneIdsIndices, dropShotSceneRefIndices,
  };
}

const COVERED_SOURCE_FINDINGS = new Map([
  ['duration_segment_sum_mismatch', 'migrate_duration_conflict'],
  ['storyworld_presence_summary_mismatch', 'migrate_presence_conflict'],
  ['film_span_cross_scene', 'migrate_shot_scene_conflict'],
  ['film_span_backwards', 'migrate_shot_scene_conflict'],
  ['script_overlay_item_unmatched', 'migrate_overlay_unmatched'],
  ['script_overlay_item_ambiguous', 'migrate_overlay_unmatched'],
  ['unread_model_file', 'migrate_unread_file'],
]);

function fieldPointer(field) {
  if (!field || field === 'root') return 'root';
  if (field.startsWith('/')) return field;
  return '/' + field.replace(/\[(\d+)\]/gu, '.$1').replace(/\./gu, '/');
}

export function reportSourceRefusals({ root, baselineValidation, sourceRelease, validateCommand, refusals, refuse }) {
  for (const finding of baselineValidation.findings) {
    if (finding.severity !== 'error') continue;
    const file = normalizeRelative(path.isAbsolute(finding.file) ? path.relative(root, finding.file) : finding.file);
    const field = fieldPointer(finding.path);
    const coveredBy = COVERED_SOURCE_FINDINGS.get(finding.code);
    if (coveredBy && refusals.some((entry) => entry.code === coveredBy && entry.file === file && entry.path === field)) {
      continue;
    }
    refuse(
      'migrate_source_invalid',
      file,
      finding.path || 'root',
      `The model does not pass its release ${sourceRelease}. Repair the errors that ${validateCommand} names, then run the command again.`,
    );
  }
}
