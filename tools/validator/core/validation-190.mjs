// SPDX-License-Identifier: Apache-2.0
// @ts-check
// Pure, browser-safe Narrative 1.9.0 validation rules: release capability table,
// authored-location provenance resolution, plain messages for removed and calculable
// fields, scene-owned presence checks, F5 conditional duration and scene length,
// 1.9.0 film span rules, and localized overlay matching.

import { createShotSpanInspector, normalizeNarrativeModel } from './normalize-190.mjs';
import { appearanceTransitions } from './route-scope.mjs';
import { isUntimed } from './story-time.mjs';
import { releaseAtLeast } from './suite-releases.mjs';

/**
 * @typedef {import('./normalize-190.mjs').NormalizedNarrativeModel} NormalizedNarrativeModel
 * @typedef {import('./discovery-190.mjs').AuthoredProvenance} AuthoredProvenance
 */

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * @param {unknown} value
 * @returns {value is string}
 */
function isNonBlank(value) {
  return typeof value === 'string' && /\S/.test(value);
}

/**
 * Single release capability table so checks branch on release capabilities
 * instead of scattered version comparisons.
 *
 * @param {unknown} release
 */
export function narrativeReleaseCapabilities(release) {
  const is190 = releaseAtLeast(release, '1.9.0');
  return Object.freeze({
    is190,
    legacySlidesDeprecated: !is190,
    slidesDeclaration: is190 ? 'slides' : 'planes.delivery.slides',
    sceneOwnedPresence: is190,
    plainRemovedAndCalculableMessages: is190,
    sceneLengthMissingCheck: is190,
    newFilmCrossSceneMessage: is190,
    readAloneSkipsTimeboxChecks: is190,
    discoveryOwnsLoadChecks: is190,
  });
}

/**
 * Map a pointer label (`intent`, `knowledge.claims`, `delivery.script`, `delivery.scripts[0]`, ...)
 * and optional normalized script language to its `AuthoredProvenance` document key.
 *
 * @param {string} pointerLabel
 * @param {string | null | undefined} [language]
 * @returns {string | null}
 */
export function provenanceDocKey(pointerLabel, language) {
  if (pointerLabel === 'root') {
    return null;
  }
  if (pointerLabel === 'delivery.script' || pointerLabel.startsWith('delivery.scripts[')) {
    return typeof language === 'string' && language.length > 0 ? `script:${language}` : null;
  }
  const dot = pointerLabel.indexOf('.');
  return dot === -1 ? pointerLabel : pointerLabel.slice(dot + 1);
}

/**
 * Resolve a composed JSON Pointer (`'/scenes/3/appearances/0/character_ref'`) against
 * `AuthoredProvenance` to the authored file and file-local JSON Pointer.
 *
 * @param {AuthoredProvenance | undefined} provenance
 * @param {string | null} docKey
 * @param {string} composedPointer
 * @param {string} fallbackFile
 * @returns {{ file: string, path: string }}
 */
export function resolveAuthoredLocation(provenance, docKey, composedPointer, fallbackFile) {
  const normalizedPointer = composedPointer === '/' ? '' : composedPointer;
  if (!provenance || !docKey) {
    return { file: fallbackFile, path: normalizedPointer || '/' };
  }
  const prefixBase = `${docKey}#`;
  // The nearest entry is the pointer itself or one of its parents, so ask for those keys only.
  let bestPrefix = normalizedPointer;
  while (bestPrefix !== '' && !Object.hasOwn(provenance, prefixBase + bestPrefix)) {
    bestPrefix = bestPrefix.slice(0, Math.max(bestPrefix.lastIndexOf('/'), 0));
  }
  const bestEntry = Object.hasOwn(provenance, prefixBase + bestPrefix) ? provenance[prefixBase + bestPrefix] : null;

  if (!bestEntry) {
    return { file: fallbackFile, path: normalizedPointer || '/' };
  }
  const suffix = normalizedPointer.slice(bestPrefix.length);
  const entryPath = bestEntry.path === '/' ? '' : bestEntry.path;
  const authoredPath = entryPath ? `${entryPath}${suffix}` : (suffix || '/');
  return { file: bestEntry.file, path: authoredPath };
}

/**
 * Convert a YAML dot-bracket path (`scenes[3].pays_off`) to a JSON Pointer (`/scenes/3/pays_off`).
 *
 * @param {string} yamlPath
 * @returns {string}
 */
function yamlPathToPointer(yamlPath) {
  if (!yamlPath || yamlPath === 'root' || yamlPath === '/') {
    return '';
  }
  if (yamlPath.startsWith('/')) {
    return yamlPath;
  }
  const segments = [];
  for (const part of yamlPath.split('.')) {
    const match = /^([^\[]*)(.*)$/.exec(part);
    if (!match) {
      continue;
    }
    if (match[1]) {
      segments.push(match[1]);
    }
    const bracketMatches = match[2].matchAll(/\[(\d+)\]/g);
    for (const bracket of bracketMatches) {
      segments.push(bracket[1]);
    }
  }
  return segments.length > 0 ? `/${segments.join('/')}` : '';
}

/**
 * Convert a JSON Pointer (`/scenes/0/pays_off`) back to YAML dot-bracket notation (`scenes[0].pays_off`).
 *
 * @param {string} pointer
 * @returns {string}
 */
function pointerToYamlPath(pointer) {
  if (!pointer || pointer === '/') {
    return 'root';
  }
  const segments = pointer.slice(1).split('/');
  let out = '';
  for (const seg of segments) {
    if (/^\d+$/.test(seg)) {
      out += `[${seg}]`;
    } else {
      out += out ? `.${seg}` : seg;
    }
  }
  return out;
}

/**
 * Remap any composed-document finding to the authored slice file and local path.
 * Preserves the original path syntax (JSON Pointer vs dot-bracket).
 *
 * @param {any} finding
 * @param {AuthoredProvenance | undefined} provenance
 * @param {ReadonlyMap<string, string | null>} docKeyByLabel
 * @returns {any}
 */
export function remapFindingLocation(finding, provenance, docKeyByLabel) {
  if (!provenance || !finding || finding.layer === 'load') {
    return finding;
  }
  const label = finding.pointerLabel;
  if (typeof label !== 'string' || !docKeyByLabel.has(label)) {
    return finding;
  }
  const docKey = docKeyByLabel.get(label) ?? null;
  if (!docKey || typeof finding.path !== 'string') {
    return finding;
  }
  const isPointer = finding.path.startsWith('/');
  const composedPointer = isPointer ? finding.path : yamlPathToPointer(finding.path);
  if (!composedPointer) {
    return finding;
  }
  const resolved = resolveAuthoredLocation(provenance, docKey, composedPointer, finding.file);
  const nextPath = isPointer ? resolved.path : pointerToYamlPath(resolved.path);
  if (resolved.file === finding.file && nextPath === finding.path) {
    return finding;
  }
  return {
    ...finding,
    file: resolved.file,
    path: nextPath,
  };
}

/**
 * Format a list of scene IDs as "SC001 and SC003" or "SC001, SC002 and SC003".
 *
 * @param {readonly string[]} items
 * @returns {string}
 */
function formatConjunction(items) {
  if (items.length <= 1) {
    return items[0] ?? '';
  }
  if (items.length === 2) {
    return `${items[0]} and ${items[1]}`;
  }
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/**
 * @param {Record<string, unknown>} doc
 * @param {string} listKey
 * @param {number} index
 * @param {string} fallback
 * @returns {string}
 */
function recordIdAt(doc, listKey, index, fallback) {
  const list = doc[listKey];
  if (Array.isArray(list) && isRecord(list[index]) && typeof list[index].id === 'string') {
    return list[index].id;
  }
  return fallback;
}

/**
 * Table of 6 removed fields in 1.9.0 and their plain replacement messages.
 *
 * @type {readonly {
 *   urns: readonly string[],
 *   pathPattern: RegExp,
 *   property: string,
 *   listKey: string,
 *   fallbackId: string,
 *   formatMessage: (id: string) => string,
 * }[]}
 */
const REMOVED_FIELD_RULES = [
  {
    urns: ['urn:narrative:claims:1.0.0'],
    pathPattern: /^\/claims\/(\d+)$/,
    property: 'asset_refs',
    listKey: 'claims',
    fallbackId: 'claim',
    formatMessage: (id) => `${id} writes asset_refs, which release 1.9.0 does not have. Write the claim in illustrates.claims of the asset.`,
  },
  {
    urns: ['urn:narrative:evidence:1.0.0'],
    pathPattern: /^\/evidence\/(\d+)$/,
    property: 'backs_claims',
    listKey: 'evidence',
    fallbackId: 'evidence',
    formatMessage: (id) => `${id} writes backs_claims, which release 1.9.0 does not have. Write the evidence in evidence_refs of the claim.`,
  },
  {
    urns: ['urn:narrative:concepts:1.0.0'],
    pathPattern: /^\/concepts\/(\d+)$/,
    property: 'illustrated_by_assets',
    listKey: 'concepts',
    fallbackId: 'concept',
    formatMessage: (id) => `${id} writes illustrated_by_assets, which release 1.9.0 does not have. Write the concept in illustrates.concepts of the asset.`,
  },
  {
    urns: ['urn:narrative:storyworld:1.0.0'],
    pathPattern: /^\/characters\/(\d+)$/,
    property: 'appearances',
    listKey: 'characters',
    fallbackId: 'character',
    formatMessage: (id) => `${id} writes appearances, which release 1.9.0 does not have. Write who is present in appearances of each scene.`,
  },
  {
    urns: ['urn:narrative:scenes:1.0.0', 'urn:narrative:scenes:1.1.0'],
    pathPattern: /^\/scenes\/(\d+)$/,
    property: 'sequence',
    listKey: 'scenes',
    fallbackId: 'scene',
    formatMessage: (id) => `${id} writes sequence, which release 1.9.0 does not have. The order of the scenes gives the neighbours.`,
  },
  {
    urns: ['urn:narrative:scenes:1.0.0', 'urn:narrative:scenes:1.1.0'],
    pathPattern: /^\/scenes\/(\d+)\/appearances\/\d+$/,
    property: 'presence_sequence',
    listKey: 'scenes',
    fallbackId: 'scene',
    formatMessage: (id) => `${id} writes presence_sequence, which release 1.9.0 does not have. Write the changes in presence, as a list.`,
  },
];

/**
 * Inspect raw Ajv errors for a 1.9.0 document and replace removed-field, calculable-value,
 * shot-scene-missing, and `manifest_lists_files` Ajv noise with single plain findings at the
 * authored file and path.
 *
 * @param {{
 *   urn: string,
 *   doc: Record<string, unknown>,
 *   rawErrors: readonly any[] | null | undefined,
 *   pointerLabel: string,
 *   file: string,
 *   docKey: string | null,
 *   provenance?: AuthoredProvenance,
 *   normalizedModel?: NormalizedNarrativeModel | null,
 *   suppressManifestPlanes?: boolean,
 * }} params
 * @returns {{ findings: any[], remainingErrors: any[] }}
 */
export function rewriteSchemaErrors190(params) {
  const {
    urn,
    doc,
    rawErrors,
    pointerLabel,
    file,
    docKey,
    provenance,
    normalizedModel,
    suppressManifestPlanes = false,
  } = params;

  if (!rawErrors || rawErrors.length === 0) {
    return { findings: [], remainingErrors: [] };
  }

  /** @type {any[]} */
  const findings = [];
  /** @type {any[]} */
  const inspectSpan = urn === 'urn:narrative:film:1.0.0' ? createShotSpanInspector(doc.lines) : null;
  const remainingErrors = [];
  /** @type {Set<string>} */
  const emittedKeys = new Set();

  /**
   * @param {string} code
   * @param {string} composedPointer
   * @param {string} message
   */
  const pushPlain = (code, composedPointer, message) => {
    const key = `${code}\u0000${composedPointer}`;
    if (emittedKeys.has(key)) {
      return;
    }
    emittedKeys.add(key);
    const loc = resolveAuthoredLocation(provenance, docKey, composedPointer, file);
    findings.push({
      layer: 'schema',
      code,
      severity: 'error',
      file: loc.file,
      path: loc.path,
      pointerLabel,
      section: 'schema',
      message,
    });
  };

  for (const error of rawErrors) {
    const instancePath = typeof error.instancePath === 'string' ? error.instancePath : '';
    const schemaPath = typeof error.schemaPath === 'string' ? error.schemaPath : '';

    // 1. Manifest `planes` already reported by discovery as `manifest_lists_files`.
    if (
      suppressManifestPlanes &&
      urn === 'urn:narrative:talk:1.0.0' &&
      error.keyword === 'additionalProperties' &&
      instancePath === '' &&
      error.params?.additionalProperty === 'planes'
    ) {
      continue;
    }

    // 2. Removed fields (6 fields across claims, evidence, concepts, storyworld, scenes).
    if (error.keyword === 'additionalProperties') {
      const prop = error.params?.additionalProperty;
      let matchedRemoved = false;
      for (const rule of REMOVED_FIELD_RULES) {
        if (!rule.urns.includes(urn) || rule.property !== prop) {
          continue;
        }
        const match = rule.pathPattern.exec(instancePath);
        if (!match) {
          continue;
        }
        const recordIndex = Number(match[1]);
        const id = recordIdAt(doc, rule.listKey, recordIndex, rule.fallbackId);
        pushPlain('removed_field', `${instancePath}/${prop}`, rule.formatMessage(id));
        matchedRemoved = true;
        break;
      }
      if (matchedRemoved) {
        continue;
      }
    }

    // 3. Variant `scene_ids` written beside `path_ref` (calculable_value_written).
    if (urn === 'urn:narrative:variants:1.0.0') {
      const sceneIdsMatch = /^\/variants\/(\d+)\/scene_selection\/scene_ids$/.exec(instancePath);
      if (sceneIdsMatch && error.keyword === 'false schema') {
        const variantIndex = Number(sceneIdsMatch[1]);
        const variant = Array.isArray(doc.variants) && isRecord(doc.variants[variantIndex])
          ? doc.variants[variantIndex]
          : null;
        if (variant && typeof variant.path_ref === 'string') {
          const variantId = typeof variant.id === 'string' ? variant.id : '?';
          const pathRef = variant.path_ref;
          const selection = isRecord(variant.scene_selection) ? variant.scene_selection : null;
          const written = Array.isArray(selection?.scene_ids)
            ? selection.scene_ids.filter((item) => typeof item === 'string')
            : [];
          const pathEntry = normalizedModel?.paths?.[pathRef] ?? null;
          const firstVisits = pathEntry?.firstVisits ?? null;
          const isEqual =
            firstVisits !== null &&
            written.length === firstVisits.length &&
            written.every((sceneId, idx) => sceneId === firstVisits[idx]);
          let message;
          if (isEqual) {
            message = `Variant ${variantId} writes scene_ids, which path ${pathRef} already gives. Remove scene_ids.`;
          } else if (firstVisits !== null) {
            message = `Variant ${variantId} selects ${written.join(', ')}, but path ${pathRef} visits ${firstVisits.join(', ')}. Remove scene_ids, or choose another path.`;
          } else {
            message = `Variant ${variantId} selects ${written.join(', ')}, but path ${pathRef} gives no connected scenes. Remove scene_ids, or choose another path.`;
          }
          pushPlain('calculable_value_written', instancePath, message);
          continue;
        }
      }
    }

    // 4. Film shot `oneOf` (`scene_ref` beside `spans`, or neither present).
    if (
      urn === 'urn:narrative:film:1.0.0' &&
      (schemaPath === '#/properties/shots/items/oneOf' ||
        schemaPath === '#/properties/shots/items/oneOf/0/required' ||
        schemaPath === '#/properties/shots/items/oneOf/1/required')
    ) {
      const shotMatch = /^\/shots\/(\d+)$/.exec(instancePath);
      if (shotMatch) {
        const shotIndex = Number(shotMatch[1]);
        const shot = Array.isArray(doc.shots) && isRecord(doc.shots[shotIndex])
          ? doc.shots[shotIndex]
          : null;
        if (shot) {
          const shotId = typeof shot.id === 'string' ? shot.id : '?';
          const hasSceneRef = Object.hasOwn(shot, 'scene_ref') && shot.scene_ref !== undefined;
          const hasSpans = Object.hasOwn(shot, 'spans') && shot.spans !== undefined;
          if (hasSceneRef && hasSpans) {
            const spanCheck = inspectSpan?.(isRecord(shot.spans) ? shot.spans : null);
            const writtenScene = String(shot.scene_ref);
            let message;
            if (spanCheck?.status === 'ok' && spanCheck.singleScene && spanCheck.scenes[0] === writtenScene) {
              message = `Shot ${shotId} writes scene_ref, which its lines already give. Remove scene_ref.`;
            } else if (spanCheck?.status === 'ok' && spanCheck.singleScene) {
              message = `Shot ${shotId} names ${writtenScene}, but its lines belong to ${spanCheck.scenes[0]}. Remove scene_ref, or choose other lines.`;
            } else if (spanCheck?.status === 'ok' && spanCheck.scenes.length > 1) {
              message = `Shot ${shotId} names ${writtenScene}, but its lines belong to ${formatConjunction(spanCheck.scenes)}. Remove scene_ref, or choose other lines.`;
            } else {
              message = `Shot ${shotId} names ${writtenScene}, but its lines give no single scene. Remove scene_ref, or choose other lines.`;
            }
            pushPlain('calculable_value_written', `/shots/${shotIndex}/scene_ref`, message);
            continue;
          }
          if (!hasSceneRef && !hasSpans) {
            pushPlain(
              'shot_scene_missing',
              `/shots/${shotIndex}`,
              `Shot ${shotId} has no scene. Write its scene_ref, or its lines in spans.`,
            );
            continue;
          }
        }
      }
    }

    remainingErrors.push(error);
  }

  return { findings, remainingErrors };
}

/**
 * @param {{ file: string, path: string }} location
 * @param {string} subject
 * @param {string} kind
 * @param {string} id
 */
function missingReferenceMessage(location, subject, kind, id) {
  return `${location.file} ${location.path}: ${subject} names unknown ${kind} ${id}. Correct the ID or add the ${kind}.`;
}

/**
 * Validate 1.9.0 scene-owned appearances: character existence, uniqueness of unconditional entries
 * and transition-scoped entries per `(scene, character)`, graph requirement, and transition attachment.
 *
 * @param {{
 *   scenesDoc: Record<string, unknown> | undefined,
 *   scenesFile: string,
 *   storyworldDoc: Record<string, unknown> | undefined,
 *   provenance?: AuthoredProvenance,
 * }} params
 */
export function checkSceneAppearances190({ scenesDoc, scenesFile, storyworldDoc, provenance }) {
  /** @type {any[]} */
  const findings = [];
  if (!scenesDoc || !Array.isArray(scenesDoc.scenes)) {
    return findings;
  }

  /** @type {Set<string>} */
  const knownCharacters = new Set();
  if (storyworldDoc && Array.isArray(storyworldDoc.characters)) {
    for (const rawChar of storyworldDoc.characters) {
      if (isRecord(rawChar) && typeof rawChar.id === 'string' && rawChar.id.length > 0) {
        knownCharacters.add(rawChar.id);
      }
    }
  }

  const hasGraph = Object.hasOwn(scenesDoc, 'graph') && scenesDoc.graph !== undefined;
  const rawGraph = hasGraph && isRecord(scenesDoc.graph) ? scenesDoc.graph : null;
  /** @type {Map<string, Record<string, unknown>>} */
  const transitionsById = new Map();
  if (rawGraph && Array.isArray(rawGraph.transitions)) {
    for (const rawTr of rawGraph.transitions) {
      if (isRecord(rawTr) && typeof rawTr.id === 'string' && rawTr.id.length > 0 && !transitionsById.has(rawTr.id)) {
        transitionsById.set(rawTr.id, rawTr);
      }
    }
  }

  /**
   * @param {string} layer
   * @param {string} code
   * @param {string} composedPointer
   * @param {string} message
   */
  const push = (layer, code, composedPointer, message) => {
    const loc = resolveAuthoredLocation(provenance, 'scenes', composedPointer, scenesFile);
    findings.push({
      layer,
      code,
      severity: 'error',
      file: loc.file,
      path: loc.path,
      pointerLabel: 'orchestration.scenes',
      section: 'cross',
      message,
    });
  };

  scenesDoc.scenes.forEach((rawScene, sceneIndex) => {
    if (!isRecord(rawScene) || !Array.isArray(rawScene.appearances)) {
      return;
    }
    const sceneId = typeof rawScene.id === 'string' && rawScene.id.length > 0 ? rawScene.id : '?';
    /** @type {Set<string>} */
    const unconditionalByChar = new Set();
    /** @type {Map<string, Set<string>>} */
    const transitionsByChar = new Map();

    rawScene.appearances.forEach((rawApp, appIndex) => {
      if (!isRecord(rawApp)) {
        return;
      }
      const basePointer = `/scenes/${sceneIndex}/appearances/${appIndex}`;
      const charRef = typeof rawApp.character_ref === 'string' && rawApp.character_ref.length > 0
        ? rawApp.character_ref
        : null;

      if (charRef !== null && !knownCharacters.has(charRef)) {
        push(
          'reference',
          'missing_reference',
          `${basePointer}/character_ref`,
          missingReferenceMessage(resolveAuthoredLocation(provenance, 'scenes', `${basePointer}/character_ref`, scenesFile), `Scene ${sceneId}`, 'character', charRef),
        );
      }

      const transitions = appearanceTransitions(rawApp);
      if (transitions === null) {
        if (charRef === null) {
          return;
        }
        if (unconditionalByChar.has(charRef)) {
          push(
            'storyworld',
            'storyworld_duplicate_appearance_scene',
            `${basePointer}/character_ref`,
            `Scene ${sceneId} has more than one appearance of ${charRef} without transitions. Keep one and list the changes of presence in it.`,
          );
          return;
        }
        unconditionalByChar.add(charRef);
        return;
      }

      if (!hasGraph) {
        push(
          'storyworld',
          'storyworld_appearance_on_transitions_requires_graph',
          `${basePointer}/on_transitions`,
          `Scene ${sceneId} limits an appearance of ${charRef ?? '?'} to transitions, but the scenes document declares no story graph.`,
        );
        return;
      }

      const rawList = Array.isArray(rawApp.on_transitions) ? rawApp.on_transitions : [];
      const seenInAppearance = new Set();
      rawList.forEach((rawTr, trIndex) => {
        if (typeof rawTr !== 'string' || rawTr.length === 0 || seenInAppearance.has(rawTr)) {
          return;
        }
        seenInAppearance.add(rawTr);
        const trPointer = `${basePointer}/on_transitions/${trIndex}`;
        const tr = transitionsById.get(rawTr);
        if (!tr) {
          push(
            'reference',
            'missing_reference',
            trPointer,
            missingReferenceMessage(resolveAuthoredLocation(provenance, 'scenes', trPointer, scenesFile), `Scene ${sceneId}`, 'transition', rawTr),
          );
          return;
        }
        if (tr.from !== sceneId && tr.to !== sceneId) {
          push(
            'storyworld',
            'storyworld_appearance_detached_transition',
            trPointer,
            `Scene ${sceneId} limits an appearance of ${charRef ?? '?'} to ${rawTr} (${String(tr.from ?? '?')} -> ${String(tr.to ?? '?')}), which neither enters nor leaves ${sceneId}.`,
          );
          return;
        }
        if (charRef === null) {
          return;
        }
        let named = transitionsByChar.get(charRef);
        if (!named) {
          named = new Set();
          transitionsByChar.set(charRef, named);
        }
        if (named.has(rawTr)) {
          push(
            'storyworld',
            'storyworld_duplicate_appearance_transition',
            trPointer,
            `Scene ${sceneId} names ${rawTr} in more than one appearance of ${charRef}.`,
          );
          return;
        }
        named.add(rawTr);
      });
    });
  });

  return findings;
}

/**
 * Validate F5 conditional scene `duration_seconds` and 1.9.0 `scene_length_missing`.
 *
 * @param {{
 *   scenesDoc: Record<string, unknown> | undefined,
 *   scenesFile: string,
 *   normalizedModel: NormalizedNarrativeModel,
 *   provenance?: AuthoredProvenance,
 * }} params
 */
export function checkSceneDurations190({ scenesDoc, scenesFile, normalizedModel, provenance }) {
  /** @type {any[]} */
  const findings = [];
  if (!scenesDoc || !Array.isArray(scenesDoc.scenes)) {
    return findings;
  }

  const untimed = isUntimed(scenesDoc);

  /**
   * @param {string} layer
   * @param {string} code
   * @param {string} composedPointer
   * @param {string} message
   */
  const push = (layer, code, composedPointer, message) => {
    const loc = resolveAuthoredLocation(provenance, 'scenes', composedPointer, scenesFile);
    findings.push({
      layer,
      code,
      severity: 'error',
      file: loc.file,
      path: loc.path,
      pointerLabel: 'orchestration.scenes',
      section: 'cross',
      message,
    });
  };

  scenesDoc.scenes.forEach((rawScene, sceneIndex) => {
    if (!isRecord(rawScene)) {
      return;
    }
    const sceneId = typeof rawScene.id === 'string' && rawScene.id.length > 0 ? rawScene.id : '?';
    const normScene = normalizedModel.scenes?.[sceneId];
    const segments = normScene?.segments ?? [];
    const allSegmentsTimed = segments.length > 0 && segments.every((seg) => seg.durationMs !== null);
    const segmentSumMs = allSegmentsTimed
      ? segments.reduce((sum, seg) => sum + /** @type {number} */ (seg.durationMs), 0)
      : null;

    const hasWrittenDuration =
      typeof rawScene.duration_seconds === 'number' && Number.isFinite(rawScene.duration_seconds);

    if (hasWrittenDuration && allSegmentsTimed && segmentSumMs !== null) {
      const writtenSeconds = /** @type {number} */ (rawScene.duration_seconds);
      const writtenMs = Math.round(writtenSeconds * 1000);
      const segmentSumSeconds = Number((segmentSumMs / 1000).toFixed(3));
      if (writtenMs === segmentSumMs) {
        push(
          'timing',
          'calculable_value_written',
          `/scenes/${sceneIndex}/duration_seconds`,
          `Scene ${sceneId} writes duration_seconds ${writtenSeconds}, which its timed screenplay segments already give. Remove duration_seconds.`,
        );
      } else {
        push(
          'timing',
          'calculable_value_written',
          `/scenes/${sceneIndex}/duration_seconds`,
          `Scene ${sceneId} writes duration_seconds ${writtenSeconds}, but its timed screenplay segments add up to ${segmentSumSeconds} seconds. Remove duration_seconds, or correct a segment.`,
        );
      }
    }

    if (!untimed) {
      const hasTimebox = isRecord(rawScene.timebox);
      if (!hasTimebox && !hasWrittenDuration && !allSegmentsTimed) {
        push(
          'timing',
          'scene_length_missing',
          `/scenes/${sceneIndex}`,
          `Scene ${sceneId} has no length. Add a timebox, a duration_seconds, or a duration for every screenplay segment.`,
        );
      }
    }
  });

  return findings;
}

/**
 * Validate 1.9.0 film shot span rules (unknown line, backwards span, cross-scene span)
 * using JSON Pointer paths and contract § 6 messages.
 *
 * @param {{
 *   filmDoc: Record<string, unknown> | undefined,
 *   filmFile: string,
 *   addLineOwner?: (shotId: string, lineId: string) => void,
 *   provenance?: AuthoredProvenance,
 * }} params
 */
export function checkFilmSpans190({ filmDoc, filmFile, provenance, addLineOwner }) {
  /** @type {any[]} */
  const findings = [];
  if (!filmDoc || !Array.isArray(filmDoc.shots)) {
    return findings;
  }

  /**
   * @param {string} layer
   * @param {string} code
   * @param {string} composedPointer
   * @param {string} message
   */
  const push = (layer, code, composedPointer, message) => {
    const loc = resolveAuthoredLocation(provenance, 'film', composedPointer, filmFile);
    findings.push({
      layer,
      code,
      severity: 'error',
      file: loc.file,
      path: loc.path,
      pointerLabel: 'orchestration.film',
      section: 'cross',
      message,
    });
  };

  const inspectSpan = createShotSpanInspector(filmDoc.lines);
  filmDoc.shots.forEach((rawShot, shotIndex) => {
    if (!isRecord(rawShot) || !isRecord(rawShot.spans)) {
      return;
    }
    const shotId = typeof rawShot.id === 'string' ? rawShot.id : '?';
    const spansPointer = `/shots/${shotIndex}/spans`;
    const check = inspectSpan(rawShot.spans);
    if (check.status === 'missing_line') {
      const field = check.lineId === rawShot.spans.from_line_ref ? 'from_line_ref' : 'to_line_ref';
      const linePointer = `${spansPointer}/${field}`;
      push(
        'reference',
        'missing_reference',
        linePointer,
        missingReferenceMessage(resolveAuthoredLocation(provenance, 'film', linePointer, filmFile), `Shot ${shotId}`, 'line', check.lineId),
      );
      return;
    }
    if (check.status === 'backwards') {
      push(
        'film',
        'film_span_backwards',
        spansPointer,
        `Film check 3: shot ${shotId} spans runs backwards, from_line_ref ${check.from} to to_line_ref ${check.to}`,
      );
      return;
    }
    if (check.status === 'ok' && typeof rawShot.id === 'string') {
      for (const lineId of check.lineIds) addLineOwner?.(rawShot.id, lineId);
    }
    if (check.status === 'ok' && check.scenes.length > 1) {
      push(
        'film',
        'film_span_cross_scene',
        spansPointer,
        `Film check 3: shot ${shotId} spans lines of ${formatConjunction(check.scenes)}. A shot belongs to one scene. Divide the shot.`,
      );
    }
  });

  return findings;
}

/**
 * Normalize an array of strings to a sorted unique array, or `null` when absent.
 *
 * @param {unknown} raw
 * @returns {string[] | null}
 */
function normalizedStringSet(raw) {
  if (!Array.isArray(raw)) {
    return null;
  }
  const unique = [...new Set(raw.filter((item) => typeof item === 'string' && item.length > 0))].sort();
  return unique;
}

/**
 * @param {readonly string[] | null} left
 * @param {readonly string[] | null} right
 * @returns {boolean}
 */
function setsEqual(left, right) {
  if (left === null || right === null) {
    return left === right;
  }
  return left.length === right.length && left.every((val, idx) => val === right[idx]);
}

/**
 * Validate 1.9.0 `script.record_overlays` nested items:
 * - scene-addressed `appearances` `(scene, character_ref, on_transitions set)`
 * - scene-addressed `scene_intents` `(scene, character_ref)`
 * - event-addressed `false_beliefs` `(event, fact_ref, audience, character_refs set)`
 *
 * @param {{
 *   scenesDoc: Record<string, unknown> | undefined,
 *   storyworldDoc: Record<string, unknown> | undefined,
 *   scripts: readonly { label: string, file: string, language?: string, doc: Record<string, unknown> }[],
 *   provenance?: AuthoredProvenance,
 * }} params
 */
export function checkRecordOverlays190({ scenesDoc, storyworldDoc, scripts, provenance }) {
  /** @type {any[]} */
  const findings = [];
  if (!scripts || scripts.length === 0) {
    return findings;
  }

  /** @type {Map<string, Record<string, unknown>>} */
  const scenesById = new Map();
  /** @type {Map<string, number>} */
  const sceneCounts = new Map();
  for (const rawScene of Array.isArray(scenesDoc?.scenes) ? scenesDoc.scenes : []) {
    if (isRecord(rawScene) && typeof rawScene.id === 'string') {
      sceneCounts.set(rawScene.id, (sceneCounts.get(rawScene.id) ?? 0) + 1);
      if (!scenesById.has(rawScene.id)) {
        scenesById.set(rawScene.id, rawScene);
      }
    }
  }

  /** @type {Map<string, Record<string, unknown>>} */
  const eventsById = new Map();
  /** @type {Map<string, number>} */
  const eventCounts = new Map();
  for (const rawEvent of Array.isArray(storyworldDoc?.story_events) ? storyworldDoc.story_events : []) {
    if (isRecord(rawEvent) && typeof rawEvent.id === 'string') {
      eventCounts.set(rawEvent.id, (eventCounts.get(rawEvent.id) ?? 0) + 1);
      if (!eventsById.has(rawEvent.id)) {
        eventsById.set(rawEvent.id, rawEvent);
      }
    }
  }

  for (const script of scripts) {
    const scriptBody = isRecord(script.doc?.script) ? script.doc.script : null;
    if (!scriptBody || !Array.isArray(scriptBody.record_overlays)) {
      continue;
    }
    const docKey = provenanceDocKey(script.label, script.language);

    /**
     * @param {'reference' | 'variant'} layer
     * @param {string} code
     * @param {'error' | 'warning'} severity
     * @param {string} composedPointer
     * @param {string} message
     */
    const push = (layer, code, severity, composedPointer, message) => {
      const loc = resolveAuthoredLocation(provenance, docKey, composedPointer, script.file);
      findings.push({
        layer,
        code,
        severity,
        file: loc.file,
        path: loc.path,
        pointerLabel: script.label,
        section: severity === 'error' ? 'cross' : 'warnings',
        message,
      });
    };

    /**
     * @param {{
     *   listName: 'appearances' | 'scene_intents' | 'false_beliefs',
     *   targetId: string,
     *   overlayIndex: number,
     *   overlayItems: readonly unknown[],
     *   canonicalItems: readonly unknown[],
     *   describe: (item: Record<string, unknown>) => string,
     *   matches: (canonical: Record<string, unknown>, item: Record<string, unknown>) => boolean,
     *   textFields: readonly string[],
     * }} spec
     */
    const validateCollection = (spec) => {
      /** @type {Set<number>} */
      const claimed = new Set();
      spec.overlayItems.forEach((rawItem, itemIndex) => {
        if (!isRecord(rawItem)) {
          return;
        }
        const itemPointer = `/script/record_overlays/${spec.overlayIndex}/${spec.listName}/${itemIndex}`;
        const desc = spec.describe(rawItem);
        /** @type {number[]} */
        const matchedIndices = [];
        spec.canonicalItems.forEach((rawCand, candIndex) => {
          if (isRecord(rawCand) && spec.matches(rawCand, rawItem)) {
            matchedIndices.push(candIndex);
          }
        });
        if (matchedIndices.length === 0) {
          push(
            'reference',
            'script_overlay_item_unmatched',
            'error',
            itemPointer,
            `${spec.targetId} has no item in ${spec.listName} with ${desc}.`,
          );
          return;
        }
        if (matchedIndices.length > 1) {
          push(
            'reference',
            'script_overlay_item_ambiguous',
            'error',
            itemPointer,
            `${spec.targetId} has ${matchedIndices.length} items in ${spec.listName} with ${desc}.`,
          );
          return;
        }
        const matchedIndex = matchedIndices[0];
        if (claimed.has(matchedIndex)) {
          push(
            'reference',
            'script_overlay_item_ambiguous',
            'error',
            itemPointer,
            `${spec.listName} translates ${spec.targetId} with ${desc} twice.`,
          );
          return;
        }
        claimed.add(matchedIndex);

        const canonicalItem = /** @type {Record<string, unknown>} */ (spec.canonicalItems[matchedIndex]);
        for (const field of spec.textFields) {
          if (Object.hasOwn(rawItem, field) && rawItem[field] !== undefined && !isNonBlank(canonicalItem[field])) {
            push(
              'variant',
              'script_overlay_field_not_authored',
              'warning',
              `${itemPointer}/${field}`,
              `${script.label}.${itemPointer}/${field}: ${spec.targetId}.${spec.listName}[${matchedIndex}] does not author '${field}'.`,
            );
          }
        }
      });
    };

    scriptBody.record_overlays.forEach((rawEntry, overlayIndex) => {
      if (!isRecord(rawEntry) || typeof rawEntry.target_ref !== 'string') {
        return;
      }
      const targetId = rawEntry.target_ref;

      if (sceneCounts.get(targetId) === 1) {
        const scene = /** @type {Record<string, unknown>} */ (scenesById.get(targetId));
        if (Array.isArray(rawEntry.appearances)) {
          validateCollection({
            listName: 'appearances',
            targetId,
            overlayIndex,
            overlayItems: rawEntry.appearances,
            canonicalItems: Array.isArray(scene.appearances) ? scene.appearances : [],
            describe: (item) => {
              const charRef = typeof item.character_ref === 'string' ? item.character_ref : '?';
              const trans = normalizedStringSet(item.on_transitions);
              return trans !== null && trans.length > 0
                ? `character_ref ${charRef} and on_transitions ${trans.join(', ')}`
                : `character_ref ${charRef} and no on_transitions`;
            },
            matches: (cand, item) => {
              if (cand.character_ref !== item.character_ref) {
                return false;
              }
              const candTrans = normalizedStringSet(cand.on_transitions);
              const itemTrans = normalizedStringSet(item.on_transitions);
              return setsEqual(
                candTrans && candTrans.length > 0 ? candTrans : null,
                itemTrans && itemTrans.length > 0 ? itemTrans : null,
              );
            },
            textFields: ['note'],
          });
        }

        if (Array.isArray(rawEntry.scene_intents)) {
          validateCollection({
            listName: 'scene_intents',
            targetId,
            overlayIndex,
            overlayItems: rawEntry.scene_intents,
            canonicalItems: Array.isArray(scene.scene_intents) ? scene.scene_intents : [],
            describe: (item) => `character_ref ${typeof item.character_ref === 'string' ? item.character_ref : '?'}`,
            matches: (cand, item) => cand.character_ref === item.character_ref,
            textFields: ['objective', 'obstacle', 'inner_conflict'],
          });
        }
      }

      if (eventCounts.get(targetId) === 1) {
        const event = /** @type {Record<string, unknown>} */ (eventsById.get(targetId));
        if (Array.isArray(rawEntry.false_beliefs)) {
          validateCollection({
            listName: 'false_beliefs',
            targetId,
            overlayIndex,
            overlayItems: rawEntry.false_beliefs,
            canonicalItems: Array.isArray(event.false_beliefs) ? event.false_beliefs : [],
            describe: (item) => {
              const factRef = typeof item.fact_ref === 'string' ? item.fact_ref : '?';
              const chars = normalizedStringSet(item.character_refs) ?? [];
              const holders = [...(item.audience === true ? ['audience'] : []), ...chars];
              return `fact_ref ${factRef} held by ${holders.join(', ')}`;
            },
            matches: (cand, item) => {
              if (cand.fact_ref !== item.fact_ref) {
                return false;
              }
              if ((cand.audience === true) !== (item.audience === true)) {
                return false;
              }
              const candChars = normalizedStringSet(cand.character_refs) ?? [];
              const itemChars = normalizedStringSet(item.character_refs) ?? [];
              return setsEqual(candChars, itemChars);
            },
            textFields: ['belief'],
          });
        }
      }
    });
  }

  return findings;
}

/**
 * Normalize a loaded 1.9.0 source's composed model for single-source validation checks.
 *
 * @param {any} source
 * @returns {NormalizedNarrativeModel | null}
 */
export function buildNormalizedValidationModel(source) {
  if (!source?.composed) {
    return null;
  }
  return normalizeNarrativeModel(source.composed, source.slides ?? null);
}
