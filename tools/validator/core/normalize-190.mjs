// SPDX-License-Identifier: Apache-2.0
// @ts-check
// Pure, browser-safe normalized read model for Narrative (1.9.0 and earlier releases).
// Zero Node built-ins and zero workspace imports.

import {
  declaredPathVisits,
  indexConnectedTransitions,
  orderDeliveryScenes,
  walkConnectedPath,
} from './delivery-route.mjs';
import {
  appearanceHolds,
  appearanceTransitions,
  presenceOrder,
  strongestPresence,
} from './route-scope.mjs';

const DOCUMENT_KINDS = Object.freeze([
  'intent', 'concepts', 'claims', 'evidence', 'assets', 'storyworld', 'infographics',
  'scenes', 'film', 'screenplay', 'variants', 'qa', 'rehearsal', 'views',
]);

/** @type {ReadonlySet<string>} */
const PRESENCE_SET = new Set(presenceOrder);

/** @param {unknown} value @returns {value is Record<string, unknown>} */
function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** @param {unknown} value @returns {Record<string, unknown>[]} */
function recordList(value) {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

/** @type {WeakMap<object, { presence: string | null, onTransitions: string[] | null }>} */
const authoredLegacyAppearances = new WeakMap();

/**
 * Presentation of a composed appearance in the author's words and qualifier
 * order. Route readers use the normalized presence and transition set instead.
 * @param {unknown} scene
 */
export function authoredSceneAppearanceDetails(scene) {
  return recordList(isRecord(scene) ? scene.appearances : undefined).map((appearance) =>
    authoredLegacyAppearances.get(appearance) ?? {
      presence: null,
      onTransitions: appearanceTransitions(appearance),
    });
}

/** @param {string} left @param {string} right */
function compareCodePoint(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

/** @param {unknown} value @returns {string | null} */
function nonEmptyString(value) {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

/** @param {unknown} record @returns {string | null} */
function usableId(record) {
  return isRecord(record) ? nonEmptyString(record.id) : null;
}

/** @template T @param {Record<string, T> | null | undefined} obj @param {string} key @returns {T | undefined} */
function getOwn(obj, key) {
  return obj && Object.hasOwn(obj, key) ? obj[key] : undefined;
}

/** @param {Record<string, unknown>} obj @param {string} key @param {unknown} value */
function setOwn(obj, key, value) {
  if (key === '__proto__') {
    Object.defineProperty(obj, key, { value, enumerable: true, writable: true, configurable: true });
  } else {
    obj[key] = value;
  }
}

/**
 * Tree-clone any JSON/YAML value so shared YAML aliases become independent objects.
 * @param {unknown} value
 * @param {Set<unknown>} [ancestors]
 * @returns {any}
 */
function detachClone(value, ancestors = new Set()) {
  if (value === null || typeof value !== 'object') return value;
  if (ancestors.has(value)) return null;
  ancestors.add(value);
  let out;
  if (Array.isArray(value)) {
    out = value.map((item) => detachClone(item, ancestors));
  } else {
    out = {};
    for (const key of Object.keys(value)) {
      const val = /** @type {Record<string, unknown>} */ (value)[key];
      if (val !== undefined) setOwn(out, key, detachClone(val, ancestors));
    }
  }
  ancestors.delete(value);
  return out;
}

/** @param {unknown} value @returns {string[]} */
function uniqueStrings(value) {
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

/** @param {string[] | null} left @param {string[] | null} right */
function stringArraysEqual(left, right) {
  if (left === null || right === null || left.length !== right.length) return false;
  for (let i = 0; i < left.length; i += 1) {
    if (left[i] !== right[i]) return false;
  }
  return true;
}

/** @param {string | null} sourceRelease @param {Record<string, unknown>} manifest */
function isLegacyRelease(sourceRelease, manifest) {
  if (sourceRelease !== null) {
    const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(sourceRelease);
    if (match) return Number(match[1]) < 1 || (Number(match[1]) === 1 && Number(match[2]) < 9);
  }
  return Object.hasOwn(manifest, 'planes');
}

/** @param {Record<string, unknown>} appearance */
export function legacyAppearancePresence(appearance) {
  const values = Array.isArray(appearance.presence_sequence) && appearance.presence_sequence.length > 0
    ? appearance.presence_sequence
    : appearance.presence;
  return Array.isArray(values) ? values.filter((value) => typeof value === 'string')
    : typeof values === 'string' ? [values] : [];
}

/** @param {Record<string, unknown>} appearance */
export function normalizedAppearanceTransitions(appearance) {
  const transitions = appearanceTransitions(appearance);
  return transitions === null ? null : [...new Set(transitions)].sort(compareCodePoint);
}

/** @param {unknown} seconds */
export function secondsToMilliseconds(seconds) {
  return typeof seconds === 'number' && Number.isFinite(seconds) ? Math.round(seconds * 1000) : null;
}

/** @param {{ durationMs: number | null }[]} segments */
export function sumTimedSegments(segments) {
  return segments.length > 0 && segments.every((segment) => segment.durationMs !== null)
    ? segments.reduce((sum, segment) => sum + (segment.durationMs ?? 0), 0)
    : null;
}

/** @param {(sceneId: string) => ReadonlyArray<{ characterId: string, onTransitions: string[] | null, index: number }>} readAppearances */
export function createAppearanceOverlayMatcher(readAppearances) {
  /** @type {Map<string, Map<string, number[]>>} */
  const sceneIndex = new Map();
  /** @param {string} characterId @param {string[] | null} transitions */
  const keyOf = (characterId, transitions) => `${characterId}\0${[...new Set(transitions ?? [])].sort(compareCodePoint).join('\0')}`;

  return (sceneId, characterId, transitions) => {
    let index = sceneIndex.get(sceneId);
    if (!index) {
      index = new Map();
      for (const app of readAppearances(sceneId)) {
        const key = keyOf(app.characterId, app.onTransitions);
        const matches = index.get(key) ?? [];
        matches.push(app.index);
        index.set(key, matches);
      }
      sceneIndex.set(sceneId, index);
    }
    return index.get(keyOf(characterId, transitions)) ?? [];
  };
}

/** @type {ReadonlyArray<{ relation: 'claim_evidence' | 'asset_claim' | 'asset_concept', keepField: string, dropField: string, dropKey: string, reverseKey: 'claimsByEvidence' | 'assetsByClaim' | 'assetsByConcept', getKeepList: (docs: Record<string, Record<string, unknown> | null>) => Record<string, unknown>[], getDropList: (docs: Record<string, Record<string, unknown> | null>) => Record<string, unknown>[], readKeep: (rec: Record<string, unknown>) => unknown, writeKeep: (rec: Record<string, unknown>, list: string[]) => void }>} */
const LINK_RELATIONS = Object.freeze([
  {
    relation: 'claim_evidence',
    keepField: 'claims.evidence_refs',
    dropField: 'evidence.backs_claims',
    dropKey: 'backs_claims',
    reverseKey: 'claimsByEvidence',
    getKeepList: (docs) => recordList(docs.claims?.claims),
    getDropList: (docs) => recordList(docs.evidence?.evidence),
    readKeep: (rec) => rec.evidence_refs,
    writeKeep: (rec, list) => { rec.evidence_refs = list; },
  },
  {
    relation: 'asset_claim',
    keepField: 'assets.illustrates.claims',
    dropField: 'claims.asset_refs',
    dropKey: 'asset_refs',
    reverseKey: 'assetsByClaim',
    getKeepList: (docs) => recordList(docs.assets?.assets),
    getDropList: (docs) => recordList(docs.claims?.claims),
    readKeep: (rec) => (isRecord(rec.illustrates) ? rec.illustrates.claims : undefined),
    writeKeep: (rec, list) => {
      const target = isRecord(rec.illustrates) ? rec.illustrates : (rec.illustrates = {});
      target.claims = list;
    },
  },
  {
    relation: 'asset_concept',
    keepField: 'assets.illustrates.concepts',
    dropField: 'concepts.illustrated_by_assets',
    dropKey: 'illustrated_by_assets',
    reverseKey: 'assetsByConcept',
    getKeepList: (docs) => recordList(docs.assets?.assets),
    getDropList: (docs) => recordList(docs.concepts?.concepts),
    readKeep: (rec) => (isRecord(rec.illustrates) ? rec.illustrates.concepts : undefined),
    writeKeep: (rec, list) => {
      const target = isRecord(rec.illustrates) ? rec.illustrates : (rec.illustrates = {});
      target.concepts = list;
    },
  },
]);

/**
 * Normalize reciprocal links across claims/evidence, assets/claims and assets/concepts
 * into single-source 1.9.0 form and derive prototype-safe reverse maps in O(N).
 * @param {Record<string, Record<string, unknown> | null>} documents
 * @param {boolean} trackOneSided
 */
function normalizeLinks(documents, trackOneSided) {
  /** @type {Array<{ relation: 'claim_evidence' | 'asset_claim' | 'asset_concept', from: string, to: string, heldBy: string }>} */
  const oneSided = [];
  /** @type {{ claimsByEvidence: Record<string, string[]>, assetsByClaim: Record<string, string[]>, assetsByConcept: Record<string, string[]> }} */
  const reverseMaps = { claimsByEvidence: {}, assetsByClaim: {}, assetsByConcept: {} };

  for (const spec of LINK_RELATIONS) {
    const keepList = spec.getKeepList(documents);
    const dropList = spec.getDropList(documents);
    /** @type {Map<string, Record<string, unknown>>} */
    const keepById = new Map();
    /** @type {Map<Record<string, unknown>, Set<string>>} */
    const targetSets = new Map();
    /** @type {Set<string>} */
    const forward = new Set();
    /** @type {Set<string>} */
    const reverse = new Set();

    for (const rec of keepList) {
      const fromId = usableId(rec);
      if (!fromId) continue;
      if (!keepById.has(fromId)) keepById.set(fromId, rec);
      const raw = spec.readKeep(rec);
      if (Array.isArray(raw)) {
        const deduped = uniqueStrings(raw);
        spec.writeKeep(rec, deduped);
        targetSets.set(rec, new Set(deduped));
        for (const toId of deduped) forward.add(`${fromId}\0${toId}`);
      }
    }

    for (const rec of dropList) {
      const toId = usableId(rec);
      const rawDrop = rec[spec.dropKey];
      if (toId && Array.isArray(rawDrop)) {
        for (const fromId of uniqueStrings(rawDrop)) {
          reverse.add(`${fromId}\0${toId}`);
          const target = keepById.get(fromId);
          if (!target) continue;
          const current = spec.readKeep(target);
          /** @type {string[]} */
          const list = Array.isArray(current) ? current : [];
          let set = targetSets.get(target);
          if (!set) {
            set = new Set(list);
            targetSets.set(target, set);
          }
          if (!set.has(toId)) {
            set.add(toId);
            list.push(toId);
            spec.writeKeep(target, list);
          }
        }
      }
      delete rec[spec.dropKey];
    }

    if (trackOneSided) {
      for (const pair of forward) {
        if (!reverse.has(pair)) {
          const [from, to] = pair.split('\0');
          oneSided.push({ relation: spec.relation, from, to, heldBy: spec.keepField });
        }
      }
      for (const pair of reverse) {
        if (!forward.has(pair)) {
          const [from, to] = pair.split('\0');
          oneSided.push({ relation: spec.relation, from, to, heldBy: spec.dropField });
        }
      }
    }

    /** @type {Map<string, Set<string>>} */
    const revBuckets = new Map();
    for (const rec of keepList) {
      const fromId = usableId(rec);
      if (!fromId) continue;
      for (const toId of uniqueStrings(spec.readKeep(rec))) {
        let bucket = revBuckets.get(toId);
        if (!bucket) {
          bucket = new Set();
          revBuckets.set(toId, bucket);
        }
        bucket.add(fromId);
      }
    }
    /** @type {Record<string, string[]>} */
    const revObj = {};
    for (const [toId, bucket] of revBuckets) setOwn(revObj, toId, [...bucket]);
    reverseMaps[spec.reverseKey] = revObj;
  }

  oneSided.sort((a, b) => compareCodePoint(a.relation, b.relation) || compareCodePoint(a.from, b.from) || compareCodePoint(a.to, b.to));
  return { ...reverseMaps, oneSided };
}

/**
 * Migrate character-owned appearance overlays onto scene overlay rows per script.
 * Moves an item only when it matches one scene appearance uniquely and no second
 * translation names the same entry; every other item stays as written in its row.
 *
 * @param {Record<string, Record<string, unknown>>} scripts
 * @param {string[]} sceneOrder
 * @param {Record<string, { appearances: Array<{ index: number, characterId: string, onTransitions: string[] | null }> }>} scenesMap
 */
function normalizeAppearanceOverlays(scripts, sceneOrder, scenesMap) {
  const orderPos = new Map(sceneOrder.map((id, idx) => [id, idx]));
  const lookupMatches = createAppearanceOverlayMatcher((id) => getOwn(scenesMap, id)?.appearances ?? []);

  for (const scriptDoc of Object.values(scripts)) {
    const scriptBody = isRecord(scriptDoc?.script) ? scriptDoc.script : null;
    if (!scriptBody || !Array.isArray(scriptBody.record_overlays)) continue;

    /** @type {Map<string, number>} */
    const translationCount = new Map();
    /** @type {Map<number, Map<number, { sceneId: string, appIndex: number, sortedTransitions: string[] | null, item: Record<string, unknown> }>>} */
    const candidatesByRow = new Map();

    scriptBody.record_overlays.forEach((rawRow, rowIdx) => {
      if (!isRecord(rawRow) || !Array.isArray(rawRow.appearances)) return;
      const targetRef = nonEmptyString(rawRow.target_ref);
      if (!targetRef) return;
      const isSceneRow = getOwn(scenesMap, targetRef) !== undefined;

      rawRow.appearances.forEach((item, itemIdx) => {
        if (!isRecord(item)) return;
        const legacySceneId = nonEmptyString(item.scene);
        if (legacySceneId !== null && typeof item.character_ref !== 'string') {
          const sortedTransitions = normalizedAppearanceTransitions(item);
          const matches = lookupMatches(legacySceneId, targetRef, sortedTransitions);
          if (matches.length === 1) {
            const entryKey = `${legacySceneId}\0${matches[0]}`;
            translationCount.set(entryKey, (translationCount.get(entryKey) ?? 0) + 1);
            let rowMap = candidatesByRow.get(rowIdx);
            if (!rowMap) {
              rowMap = new Map();
              candidatesByRow.set(rowIdx, rowMap);
            }
            rowMap.set(itemIdx, { sceneId: legacySceneId, appIndex: matches[0], sortedTransitions, item });
          }
          return;
        }
        if (isSceneRow) {
          const charRef = nonEmptyString(item.character_ref);
          if (charRef !== null) {
            const matches = lookupMatches(targetRef, charRef, appearanceTransitions(item));
            if (matches.length === 1) {
              const entryKey = `${targetRef}\0${matches[0]}`;
              translationCount.set(entryKey, (translationCount.get(entryKey) ?? 0) + 1);
            }
          }
        }
      });
    });

    if (candidatesByRow.size === 0) continue;

    /** @type {Map<string, Map<number, Record<string, unknown>>>} */
    const movedByScene = new Map();
    /** @type {unknown[]} */
    const keptRows = [];

    scriptBody.record_overlays.forEach((rawRow, rowIdx) => {
      const rowCandidates = candidatesByRow.get(rowIdx);
      if (!rowCandidates || !isRecord(rawRow) || !Array.isArray(rawRow.appearances)) {
        keptRows.push(rawRow);
        return;
      }
      const targetRef = /** @type {string} */ (rawRow.target_ref);
      /** @type {unknown[]} */
      const keptItems = [];
      let anyMoved = false;

      rawRow.appearances.forEach((item, itemIdx) => {
        const cand = rowCandidates.get(itemIdx);
        if (cand && translationCount.get(`${cand.sceneId}\0${cand.appIndex}`) === 1) {
          /** @type {Record<string, unknown>} */
          const migratedItem = { character_ref: targetRef };
          if (cand.sortedTransitions !== null) migratedItem.on_transitions = cand.sortedTransitions;
          if (typeof cand.item.note === 'string') migratedItem.note = cand.item.note;
          let bucket = movedByScene.get(cand.sceneId);
          if (!bucket) {
            bucket = new Map();
            movedByScene.set(cand.sceneId, bucket);
          }
          bucket.set(cand.appIndex, migratedItem);
          anyMoved = true;
        } else {
          keptItems.push(item);
        }
      });

      if (!anyMoved) {
        keptRows.push(rawRow);
      } else if (keptItems.length > 0) {
        rawRow.appearances = keptItems;
        keptRows.push(rawRow);
      } else {
        delete rawRow.appearances;
        if (Object.keys(rawRow).some((key) => key !== 'target_ref')) keptRows.push(rawRow);
      }
    });

    if (movedByScene.size === 0) continue;

    /** @type {Map<string, Record<string, unknown>>} */
    const existingSceneRows = new Map();
    for (const row of keptRows) {
      if (isRecord(row) && typeof row.target_ref === 'string' && getOwn(scenesMap, row.target_ref)) {
        existingSceneRows.set(row.target_ref, row);
      }
    }

    /** @type {string[]} */
    const newSceneIds = [];
    for (const [sceneId, byIndex] of movedByScene) {
      const orderedItems = [...byIndex.entries()].sort(([a], [b]) => a - b).map(([, item]) => item);
      const existing = existingSceneRows.get(sceneId);
      if (existing) {
        existing.appearances = Array.isArray(existing.appearances) ? [...existing.appearances, ...orderedItems] : orderedItems;
      } else {
        newSceneIds.push(sceneId);
      }
    }

    newSceneIds.sort((a, b) => (orderPos.get(a) ?? Number.MAX_SAFE_INTEGER) - (orderPos.get(b) ?? Number.MAX_SAFE_INTEGER));
    for (const sceneId of newSceneIds) {
      const orderedItems = [...(movedByScene.get(sceneId)?.entries() ?? [])].sort(([a], [b]) => a - b).map(([, item]) => item);
      keptRows.push({ target_ref: sceneId, appearances: orderedItems });
    }

    scriptBody.record_overlays = keptRows;
  }
}

/**
 * True when a delivery variant is read without a speaker:
 * read_alone === true, posts, or film.voice.source === 'none'.
 * @param {Record<string, unknown>} variant
 */
export function isSpeakerIndependentDelivery(variant) {
  if (!isRecord(variant)) return false;
  if (variant.read_alone === true || isRecord(variant.posts)) return true;
  return isRecord(variant.film) && isRecord(variant.film.voice) && variant.film.voice.source === 'none';
}

/**
 * Normalize a composed Narrative model (1.9.0 or earlier) into one plain-JSON read model.
 * @param {{ manifest?: Record<string, unknown>, documents?: Record<string, unknown>, scripts?: Record<string, unknown>, primaryLanguage?: string | null }} composed
 * @param {unknown} [slides]
 */
export function normalizeNarrativeModel(composed, slides) {
  const rawManifest = isRecord(composed?.manifest) ? composed.manifest : {};
  const rawDocs = isRecord(composed?.documents) ? composed.documents : {};
  const rawScripts = isRecord(composed?.scripts) ? composed.scripts : {};

  const sourceRelease = typeof rawManifest.schemaVersion === 'string' && rawManifest.schemaVersion.trim().length > 0
    ? rawManifest.schemaVersion.trim()
    : null;
  const legacy = isLegacyRelease(sourceRelease, rawManifest);

  /** @type {Record<string, Record<string, unknown> | null>} */
  const documents = {};
  for (const kind of DOCUMENT_KINDS) {
    const doc = getOwn(rawDocs, kind);
    documents[kind] = isRecord(doc) ? detachClone(doc) : null;
  }

  /** @type {Record<string, Record<string, unknown>>} */
  const scripts = {};
  for (const lang of Object.keys(rawScripts)) {
    const doc = rawScripts[lang];
    if (isRecord(doc)) setOwn(scripts, lang, detachClone(doc));
  }

  const planesDelivery = isRecord(rawManifest.planes) && isRecord(rawManifest.planes.delivery)
    ? rawManifest.planes.delivery
    : null;
  const manifest = {
    id: nonEmptyString(rawManifest.id),
    name: typeof rawManifest.name === 'string' ? rawManifest.name : '',
    version: typeof rawManifest.version === 'string' ? rawManifest.version : '',
    primaryLanguage: nonEmptyString(composed?.primaryLanguage),
    slides: nonEmptyString(rawManifest.slides) ?? nonEmptyString(planesDelivery?.slides),
  };

  if (documents.scenes && Object.hasOwn(documents.scenes, 'linear_scene_order')) {
    delete documents.scenes.linear_scene_order;
  }

  const rawSceneRecords = recordList(documents.scenes?.scenes).filter((scene) => usableId(scene) !== null);
  const hasSequence = legacy && rawSceneRecords.some((scene) => isRecord(scene.sequence));
  const sceneOrder = hasSequence
    ? orderDeliveryScenes(rawSceneRecords)
    : uniqueStrings(rawSceneRecords.map((scene) => scene.id));

  /** @type {Map<string, Record<string, unknown>>} */
  const sceneDocById = new Map();
  for (const scene of rawSceneRecords) {
    const id = /** @type {string} */ (scene.id);
    if (!sceneDocById.has(id)) sceneDocById.set(id, scene);
    delete scene.sequence;
  }

  const characterRecords = recordList(documents.storyworld?.characters);
  for (const character of characterRecords) {
    const charId = usableId(character);
    if (charId && Array.isArray(character.appearances)) {
      for (const rawApp of character.appearances) {
        if (!isRecord(rawApp)) continue;
        const sceneId = nonEmptyString(rawApp.scene);
        const targetScene = sceneId ? sceneDocById.get(sceneId) : undefined;
        if (!targetScene) continue;
        const transitions = normalizedAppearanceTransitions(rawApp);
        /** @type {Record<string, unknown>} */
        const normalizedApp = { character_ref: charId, presence: legacyAppearancePresence(rawApp) };
        if (transitions !== null) normalizedApp.on_transitions = transitions;
        authoredLegacyAppearances.set(normalizedApp, {
          presence: nonEmptyString(rawApp.presence),
          onTransitions: appearanceTransitions(rawApp),
        });
        if (typeof rawApp.note === 'string') normalizedApp.note = rawApp.note;
        const targetApps = Array.isArray(targetScene.appearances)
          ? targetScene.appearances
          : (targetScene.appearances = []);
        targetApps.push(normalizedApp);
      }
    }
    delete character.appearances;
  }

  const links = normalizeLinks(documents, legacy);

  /** @type {Map<string, Array<{ id: string, durationMs: number | null }>>} */
  const segmentsByScene = new Map();
  for (const spScene of recordList(documents.screenplay?.scenes)) {
    const sceneRef = nonEmptyString(spScene.scene_ref);
    if (!sceneRef || segmentsByScene.has(sceneRef)) continue;
    segmentsByScene.set(
      sceneRef,
      recordList(spScene.segments)
        .filter((seg) => usableId(seg) !== null)
        .map((seg) => ({
          id: /** @type {string} */ (seg.id),
          durationMs: secondsToMilliseconds(seg.duration_seconds),
        })),
    );
  }

  /** @type {Record<string, { id: string, position: number, prev: string | null, next: string | null, durationMs: number | null, durationSource: 'segments' | 'written' | null, segments: Array<{ id: string, durationMs: number | null }>, appearances: Array<{ index: number, characterId: string, presence: Array<'on_screen' | 'heard' | 'in_story_off_stage' | 'mentioned'>, strongest: 'on_screen' | 'heard' | 'in_story_off_stage' | 'mentioned' | null, onTransitions: string[] | null, note: string | null }> }>} */
  const scenes = {};
  sceneOrder.forEach((sceneId, position) => {
    const rawScene = sceneDocById.get(sceneId) ?? {};
    const segments = segmentsByScene.get(sceneId) ?? [];
    const segmentSumMs = sumTimedSegments(segments);
    const writtenMs = secondsToMilliseconds(rawScene.duration_seconds);

    /** @type {number | null} */
    let durationMs = null;
    /** @type {'segments' | 'written' | null} */
    let durationSource = null;

    if (segmentSumMs !== null) {
      if (writtenMs !== null && writtenMs !== segmentSumMs) {
        durationMs = writtenMs;
        durationSource = 'written';
      } else {
        durationMs = segmentSumMs;
        durationSource = 'segments';
        if (writtenMs !== null) delete rawScene.duration_seconds;
      }
    } else if (writtenMs !== null) {
      durationMs = writtenMs;
      durationSource = 'written';
    }

    const appearances = recordList(rawScene.appearances).map((app, index) => {
      const presence = Array.isArray(app.presence)
        ? app.presence.filter((value) => PRESENCE_SET.has(value))
        : typeof app.presence === 'string' && PRESENCE_SET.has(app.presence) ? [app.presence] : [];
      const rawTransitions = appearanceTransitions(app);
      return {
        index,
        characterId: typeof app.character_ref === 'string' ? app.character_ref : '',
        presence: /** @type {Array<'on_screen' | 'heard' | 'in_story_off_stage' | 'mentioned'>} */ (presence),
        strongest: /** @type {'on_screen' | 'heard' | 'in_story_off_stage' | 'mentioned' | null} */ (strongestPresence(presence)),
        onTransitions: rawTransitions === null ? null : [...new Set(rawTransitions)].sort(compareCodePoint),
        note: typeof app.note === 'string' ? app.note : null,
      };
    });

    setOwn(scenes, sceneId, {
      id: sceneId,
      position,
      prev: position > 0 ? sceneOrder[position - 1] : null,
      next: position < sceneOrder.length - 1 ? sceneOrder[position + 1] : null,
      durationMs,
      durationSource,
      segments,
      appearances,
    });
  });

  normalizeAppearanceOverlays(scripts, sceneOrder, scenes);

  /** @type {Record<string, { id: string, appearances: Array<{ sceneId: string, index: number }> }>} */
  const characters = {};
  for (const character of characterRecords) {
    const id = usableId(character);
    if (id && !Object.hasOwn(characters, id)) setOwn(characters, id, { id, appearances: [] });
  }
  for (const sceneId of sceneOrder) {
    const scene = getOwn(scenes, sceneId);
    if (!scene) continue;
    for (const app of scene.appearances) {
      if (!app.characterId) continue;
      let charEntry = getOwn(characters, app.characterId);
      if (!charEntry) {
        charEntry = { id: app.characterId, appearances: [] };
        setOwn(characters, app.characterId, charEntry);
      }
      charEntry.appearances.push({ sceneId, index: app.index });
    }
  }

  /** @type {Record<string, { visits: Array<{ visit: number, sceneId: string, arrival: string | null, departure: string | null }>, firstVisits: string[] } | null>} */
  const paths = {};
  const graphPaths = isRecord(documents.scenes?.graph) ? recordList(documents.scenes.graph.paths) : [];
  const connectedIndex = indexConnectedTransitions(documents.scenes ?? undefined);
  for (const pathObj of graphPaths) {
    const pathId = usableId(pathObj);
    if (!pathId) continue;
    const visits = connectedIndex ? walkConnectedPath(connectedIndex.entry, pathObj, connectedIndex.transitionsById) : null;
    setOwn(paths, pathId, visits === null ? null : { visits, firstVisits: uniqueStrings(visits.map((visit) => visit.sceneId)) });
  }

  /** @type {Record<string, { id: string, pathId: string | null, sceneIds: string[] | null, sceneSource: 'path' | 'written', readAlone: boolean, speakerIndependent: boolean }>} */
  const variants = {};
  for (const variant of recordList(documents.variants?.variants)) {
    const id = usableId(variant);
    if (!id) continue;
    const pathId = nonEmptyString(variant.path_ref);
    const selection = isRecord(variant.scene_selection) ? variant.scene_selection : null;
    const writtenSceneIds = selection && Array.isArray(selection.scene_ids)
      ? selection.scene_ids.filter((s) => typeof s === 'string')
      : null;

    /** @type {string[] | null} */
    let sceneIds = writtenSceneIds ? [...writtenSceneIds] : null;
    /** @type {'path' | 'written'} */
    let sceneSource = 'written';

    if (pathId !== null) {
      const pathFirstVisits = getOwn(paths, pathId)?.firstVisits ?? null;
      if (writtenSceneIds === null) {
        sceneIds = pathFirstVisits ? [...pathFirstVisits] : null;
        sceneSource = 'path';
      } else if (stringArraysEqual(writtenSceneIds, pathFirstVisits)) {
        sceneIds = [.../** @type {string[]} */ (pathFirstVisits)];
        sceneSource = 'path';
        delete selection.scene_ids;
        if (Object.keys(selection).length === 0) delete variant.scene_selection;
      }
    }

    setOwn(variants, id, {
      id,
      pathId,
      sceneIds,
      sceneSource,
      readAlone: variant.read_alone === true,
      speakerIndependent: isSpeakerIndependentDelivery(variant),
    });
  }

  /** @type {Record<string, { id: string, sceneId: string | null, sceneSource: 'written' | 'spans', lineIds: string[] }>} */
  const shots = {};
  const inspectSpan = createShotSpanInspector(documents.film?.lines);

  for (const shot of recordList(documents.film?.shots)) {
    const id = usableId(shot);
    if (!id) continue;
    const writtenSceneId = nonEmptyString(shot.scene_ref);
    const spans = isRecord(shot.spans) ? shot.spans : null;
    const span = inspectSpan(spans);

    if (span.status !== 'none') {
      const lineIds = span.status === 'ok' ? span.lineIds : [];
      const derivedSceneId = span.status === 'ok' && span.singleScene ? span.scenes[0] : null;

      if (writtenSceneId !== null && (derivedSceneId === null || writtenSceneId !== derivedSceneId)) {
        setOwn(shots, id, { id, sceneId: writtenSceneId, sceneSource: 'written', lineIds });
      } else {
        if (writtenSceneId !== null) delete shot.scene_ref;
        setOwn(shots, id, { id, sceneId: derivedSceneId, sceneSource: 'spans', lineIds });
      }
    } else {
      setOwn(shots, id, { id, sceneId: writtenSceneId, sceneSource: 'written', lineIds: [] });
    }
  }

  return {
    shape: /** @type {const} */ (1),
    sourceRelease,
    manifest,
    documents: /** @type {any} */ ({ ...documents, scripts, slides: slides === undefined ? null : detachClone(slides) }),
    sceneOrder,
    scenes,
    characters,
    links,
    paths,
    variants,
    shots,
  };
}

/**
 * Index a film's lines once and inspect its shots in authored line order.
 * @param {unknown} rawLines
 */
export function createShotSpanInspector(rawLines) {
  const lines = recordList(rawLines);
  /** @type {Map<string, number>} */
  const lineIndexById = new Map();
  lines.forEach((line, index) => {
    const id = usableId(line);
    if (id && !lineIndexById.has(id)) lineIndexById.set(id, index);
  });

  /**
   * @param {Record<string, unknown> | null} spans
   * @returns {{ status: 'none' } | { status: 'missing_line', lineId: string }
   *   | { status: 'backwards', from: string, to: string }
   *   | { status: 'ok', scenes: string[], singleScene: boolean, lineIds: string[] }}
   */
  return (spans) => {
    const from = nonEmptyString(spans?.from_line_ref);
    if (from === null) return { status: 'none' };
    const to = nonEmptyString(spans?.to_line_ref) ?? from;
    const start = lineIndexById.get(from);
    const end = lineIndexById.get(to);
    if (start === undefined) return { status: 'missing_line', lineId: from };
    if (end === undefined) return { status: 'missing_line', lineId: to };
    if (end < start) return { status: 'backwards', from, to };

    const spanLines = lines.slice(start, end + 1);
    const refs = spanLines.map((line) => nonEmptyString(line.scene_ref));
    const scenes = uniqueStrings(refs.filter((ref) => ref !== null));
    const lineIds = spanLines.map(usableId).filter((id) => id !== null);
    return { status: 'ok', scenes, singleScene: scenes.length === 1 && !refs.includes(null), lineIds };
  };
}

/**
 * Read the effective scene selection and its authored field.
 * Historical callers may supply no normalized model and retain their own implicit selection.
 * @param {Record<string, unknown>} variant
 * @param {ReturnType<typeof normalizeNarrativeModel> | null} [model]
 * @returns {{ ids: unknown[] | null, field: 'path_ref' | 'scene_selection.scene_ids' | null }}
 */
export function selectedVariantScenes(variant, model) {
  const written = isRecord(variant.scene_selection) ? variant.scene_selection.scene_ids : null;
  const normalized = model && typeof variant.id === 'string' ? getOwn(model.variants, variant.id) : undefined;
  if (normalized?.sceneSource === 'path') {
    return { ids: normalized.sceneIds, field: 'path_ref' };
  }
  return {
    ids: normalized?.sceneIds ?? (Array.isArray(written) ? written : null),
    field: Array.isArray(written) ? 'scene_selection.scene_ids' : null,
  };
}

/** @param {ReturnType<typeof normalizeNarrativeModel>} model */
export function linearVisits(model) {
  const order = Array.isArray(model?.sceneOrder) ? model.sceneOrder : [];
  return order.map((sceneId, index) => ({ visit: index + 1, sceneId, arrival: null, departure: null }));
}

/** @param {ReturnType<typeof normalizeNarrativeModel>} model @param {string} pathId */
export function playedVisits(model, pathId) {
  const raw = declaredPathVisits(model?.documents?.scenes ?? undefined, pathId, {
    screenplay: model?.documents?.screenplay ?? undefined,
    includeSegments: true,
  });
  if (raw === null) return null;
  return raw.map((visit, index) => ({
    visit: visit.visitNumber,
    sceneId: visit.scene_id,
    arrival: index > 0 && raw[index - 1].scene_id === visit.scene_id ? null : (visit.arrival ?? null),
    departure: visit.departure ?? null,
    entrySegment: typeof visit.entry_segment === 'string' ? visit.entry_segment : null,
    playedSegments: Array.isArray(visit.played_segments) ? visit.played_segments.filter((seg) => typeof seg === 'string') : [],
  }));
}

/**
 * Resolve ordered character appearances on a route (or written documents.scenes.scenes order when visits is null).
 * @param {ReturnType<typeof normalizeNarrativeModel>} model
 * @param {string} characterId
 * @param {Array<{ visit: number, sceneId: string, arrival: string | null, departure: string | null }> | null} visits
 */
export function appearancesOnRoute(model, characterId, visits) {
  const scenesMap = isRecord(model?.scenes) ? model.scenes : {};
  /** @type {Array<{ visit: number | null, sceneId: string, index: number, presence: Array<'on_screen' | 'heard' | 'in_story_off_stage' | 'mentioned'>, strongest: 'on_screen' | 'heard' | 'in_story_off_stage' | 'mentioned' | null, takenTransition: string | null }>} */
  const rows = [];

  if (visits === null) {
    const writtenScenes = recordList(model?.documents?.scenes?.scenes);
    const order = writtenScenes.length > 0
      ? uniqueStrings(writtenScenes.map((scene) => scene.id))
      : (Array.isArray(model?.sceneOrder) ? model.sceneOrder : []);
    for (const sceneId of order) {
      const scene = getOwn(scenesMap, sceneId);
      if (!scene || !Array.isArray(scene.appearances)) continue;
      for (const app of scene.appearances) {
        if (app.characterId !== characterId) continue;
        rows.push({ visit: null, sceneId, index: app.index, presence: [...app.presence], strongest: app.strongest, takenTransition: null });
      }
    }
    return rows;
  }

  for (const visit of visits) {
    const scene = getOwn(scenesMap, visit.sceneId);
    if (!scene || !Array.isArray(scene.appearances)) continue;
    const enteredBy = [];
    const wholeScene = [];
    const leftBy = [];

    for (const app of scene.appearances) {
      if (app.characterId !== characterId) continue;
      if (!appearanceHolds(app.onTransitions === null ? {} : { on_transitions: app.onTransitions }, visit.arrival, visit.departure)) {
        continue;
      }
      const makeRow = (takenTransition) => ({
        visit: visit.visit,
        sceneId: visit.sceneId,
        index: app.index,
        presence: [...app.presence],
        strongest: app.strongest,
        takenTransition,
      });
      if (app.onTransitions === null) wholeScene.push(makeRow(null));
      else if (visit.arrival !== null && app.onTransitions.includes(visit.arrival)) enteredBy.push(makeRow(visit.arrival));
      else if (visit.departure !== null && app.onTransitions.includes(visit.departure)) leftBy.push(makeRow(visit.departure));
    }

    rows.push(...enteredBy, ...wholeScene, ...leftBy);
  }

  return rows;
}

/** @param {ReturnType<typeof normalizeNarrativeModel>} model @param {string} characterId @param {Array<{ visit: number, sceneId: string, arrival: string | null, departure: string | null }> | null} visits */
export function firstEntrance(model, characterId, visits) {
  for (const row of appearancesOnRoute(model, characterId, visits)) {
    if (row.presence.includes('on_screen')) {
      return { sceneId: row.sceneId, visit: row.visit, takenTransition: row.takenTransition };
    }
  }
  return null;
}

/** @param {ReturnType<typeof normalizeNarrativeModel>} model @param {string} characterId @param {Array<{ visit: number, sceneId: string, arrival: string | null, departure: string | null }> | null} visits */
export function presenceCounts(model, characterId, visits) {
  const rows = appearancesOnRoute(model, characterId, visits);
  const distinctScenes = new Set();
  const byRank = { on_screen: new Set(), heard: new Set(), in_story_off_stage: new Set(), mentioned: new Set() };

  for (const row of rows) {
    distinctScenes.add(row.sceneId);
    if (row.strongest !== null && Object.hasOwn(byRank, row.strongest)) byRank[row.strongest].add(row.sceneId);
  }

  return {
    distinctSceneCount: distinctScenes.size,
    totalAppearances: rows.length,
    onScreenCount: byRank.on_screen.size,
    heardCount: byRank.heard.size,
    inStoryOffStageCount: byRank.in_story_off_stage.size,
    mentionedCount: byRank.mentioned.size,
  };
}

/** @param {ReturnType<typeof normalizeNarrativeModel>} model @param {string} sceneId @param {string[] | null} playedSegments */
export function visitDuration(model, sceneId, playedSegments) {
  const scene = isRecord(model?.scenes) ? getOwn(model.scenes, sceneId) : undefined;
  if (!scene) return { durationMs: null, partial: false };
  const segments = Array.isArray(scene.segments) ? scene.segments : [];
  if (playedSegments === null || segments.length === 0) return { durationMs: scene.durationMs, partial: false };
  if (playedSegments.length === segments.length && playedSegments.every((id, index) => id === segments[index].id)) {
    return { durationMs: scene.durationMs, partial: false };
  }
  if (playedSegments.length === 0) return { durationMs: null, partial: true };

  const segDurationById = new Map(segments.map((seg) => [seg.id, seg.durationMs]));
  let total = 0;
  for (const segId of playedSegments) {
    const ms = segDurationById.get(segId);
    if (ms === undefined || ms === null) return { durationMs: null, partial: true };
    total += ms;
  }
  return { durationMs: total, partial: true };
}
