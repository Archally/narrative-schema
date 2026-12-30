// @ts-check
// SPDX-License-Identifier: FSL-1.1-Apache-2.0
// Normalized read-model comparison for Narrative 1.9.0 migrations.

import { isDeepStrictEqual } from 'node:util';
import {
  compareIdOrKey,
  isLanguageTag,
  normalizeLanguageTag,
} from '../validator/core/discovery-190.mjs';
import { normalizeNarrativeModel } from '../validator/core/normalize-190.mjs';
import { readNarrativeSource } from '../validator/core/reader.mjs';

/** @param {unknown} value @returns {value is Record<string, unknown>} */
function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** @param {unknown} value @returns {string | null} */
function nonEmptyString(value) {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

/** @param {string} left @param {string} right */
function compareCodePoint(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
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

/** @param {string} listName @param {unknown} row @returns {string[]} */
function scriptRowSortParts(listName, row) {
  if (!isRecord(row)) return [''];
  if (listName === 'on_slide') {
    const key = nonEmptyString(row.slide_ref) ?? nonEmptyString(row.scene_ref) ?? '';
    return [key];
  }
  if (listName === 'state_labels') {
    const variable = nonEmptyString(row.variable) ?? '';
    const value = Object.hasOwn(row, 'value') && row.value !== undefined && row.value !== null
      ? String(row.value)
      : '';
    return [variable, value];
  }
  const field = SCRIPT_SIMPLE_KEYS[listName];
  return [field ? (nonEmptyString(row[field]) ?? '') : ''];
}

/** @param {unknown} item @returns {string[]} */
function recordSortParts(item) {
  if (!isRecord(item)) return [''];
  const id = nonEmptyString(item.id);
  if (id !== null) return [id];
  const name = nonEmptyString(item.name);
  if (name !== null) return [name];
  const from = nonEmptyString(item.from_location_ref);
  const to = nonEmptyString(item.to_location_ref);
  if (from !== null || to !== null) return [from ?? '', to ?? ''];
  return [JSON.stringify(item)];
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
 * Convert a loaded NarrativeSource (legacy pointer-based or 1.9.0 composed)
 * into a NormalizedNarrativeModel.
 *
 * @param {ReturnType<typeof readNarrativeSource>} source
 */
export function normalizeSourceForComparison(source) {
  if (source.composed) {
    return normalizeNarrativeModel(source.composed, source.slides ?? null);
  }

  /** @type {Record<string, Record<string, unknown>>} */
  const documents = {};
  /** @type {Record<string, Record<string, unknown>>} */
  const scripts = {};
  /** @type {string | null} */
  let primaryLanguage = null;
  /** @type {unknown} */
  let slides = null;

  for (const pointer of source.pointers) {
    if (pointer.status !== 'loaded') {
      continue;
    }
    if (pointer.role === 'slides' || pointer.label === 'delivery.slides') {
      slides = pointer.content ?? null;
      continue;
    }
    if (!isRecord(pointer.content)) {
      continue;
    }
    if (pointer.role === 'script' || pointer.role === 'scripts') {
      const voice = isRecord(pointer.content.voice) ? pointer.content.voice : null;
      const rawLang = nonEmptyString(voice?.language) ?? pointer.label;
      const lang = isLanguageTag(rawLang) ? normalizeLanguageTag(rawLang) : rawLang;
      if (!Object.hasOwn(scripts, lang)) {
        scripts[lang] = pointer.content;
      }
      if (primaryLanguage === null) {
        primaryLanguage = lang;
      }
      continue;
    }
    const kind = pointer.role;
    if (!Object.hasOwn(documents, kind)) {
      documents[kind] = pointer.content;
    }
  }

  return normalizeNarrativeModel(
    {
      manifest: source.root,
      documents,
      scripts,
      primaryLanguage,
    },
    slides,
  );
}

/**
 * Load a model directory from disk and return its NormalizedNarrativeModel.
 * @param {string} rootDir
 */
export function loadNormalizedModel(rootDir) {
  return normalizeSourceForComparison(readNarrativeSource(rootDir));
}

/** @param {Record<string, string[]>} map */
function sortMapValues(map) {
  if (!isRecord(map)) return;
  for (const key of Object.keys(map)) {
    if (Array.isArray(map[key])) {
      map[key] = [...map[key]].sort(compareIdOrKey);
    }
  }
}

// The kept side is an authored prefix followed by links promoted from the
// removed side. A reordered source list can only change that appended suffix.
function sortPromotedSuffix(values, recordId, relation, promotedLinks) {
  const appended = new Set(promotedLinks
    .filter((link) => link.relation === relation && link.from === recordId)
    .map((link) => link.to));
  const split = values.length - appended.size;
  if (split < 0 || !values.slice(split).every((value) => appended.has(value))) return values;
  return [...values.slice(0, split), ...values.slice(split).sort(compareIdOrKey)];
}

/**
 * Strip allowed migration-only differences and canonicalize any lists whose
 * order change was explicitly accepted by the author.
 *
 * @param {ReturnType<typeof normalizeNarrativeModel>} model
 * @param {{ slidesMoved?: boolean, acceptedLists?: ReadonlySet<string>, promotedLinks: ReturnType<typeof normalizeNarrativeModel>['links']['oneSided'] }} options
 */
function canonicalizeForComparison(model, options) {
  const copy = structuredClone(model);
  copy.sourceRelease = null;
  copy.links.oneSided = [];
  if (options.slidesMoved) {
    copy.manifest.slides = null;
  }

  const accepted = options.acceptedLists ?? new Set();
  for (const listName of accepted) {
    if (listName.startsWith('script:')) {
      const dot = listName.indexOf('.');
      if (dot > 7) {
        const rawLang = listName.slice(7, dot);
        const lang = isLanguageTag(rawLang) ? normalizeLanguageTag(rawLang) : rawLang;
        const listKey = listName.slice(dot + 1);
        const scriptDoc = copy.documents.scripts?.[lang];
        const scriptBody = isRecord(scriptDoc?.script) ? scriptDoc.script : null;
        if (scriptBody && Array.isArray(scriptBody[listKey])) {
          scriptBody[listKey] = [...scriptBody[listKey]].sort((a, b) =>
            compareSortParts(scriptRowSortParts(listKey, a), scriptRowSortParts(listKey, b))
            || compareCodePoint(JSON.stringify(a), JSON.stringify(b)));
        }
      }
      continue;
    }

    const dot = listName.indexOf('.');
    if (dot <= 0) continue;
    const kind = listName.slice(0, dot);
    const listKey = listName.slice(dot + 1);
    const doc = /** @type {Record<string, unknown> | null | undefined} */ (
      /** @type {Record<string, unknown>} */ (copy.documents)[kind]
    );
    if (isRecord(doc) && Array.isArray(doc[listKey])) {
      doc[listKey] = [...doc[listKey]].sort((a, b) =>
        compareSortParts(recordSortParts(a), recordSortParts(b))
        || compareCodePoint(JSON.stringify(a), JSON.stringify(b)));
    }

    if (listName === 'assets.assets') {
      sortMapValues(copy.links.assetsByClaim);
      sortMapValues(copy.links.assetsByConcept);
    } else if (listName === 'claims.claims') {
      sortMapValues(copy.links.claimsByEvidence);
      const assets = Array.isArray(copy.documents.assets?.assets) ? copy.documents.assets.assets : [];
      for (const asset of assets) {
        if (isRecord(asset) && isRecord(asset.illustrates) && Array.isArray(asset.illustrates.claims)) {
          asset.illustrates.claims = sortPromotedSuffix(asset.illustrates.claims, asset.id, 'asset_claim', options.promotedLinks);
        }
      }
    } else if (listName === 'evidence.evidence') {
      const claims = Array.isArray(copy.documents.claims?.claims) ? copy.documents.claims.claims : [];
      for (const claim of claims) {
        if (isRecord(claim) && Array.isArray(claim.evidence_refs)) {
          claim.evidence_refs = sortPromotedSuffix(claim.evidence_refs, claim.id, 'claim_evidence', options.promotedLinks);
        }
      }
    } else if (listName === 'concepts.concepts') {
      const assets = Array.isArray(copy.documents.assets?.assets) ? copy.documents.assets.assets : [];
      for (const asset of assets) {
        if (isRecord(asset) && isRecord(asset.illustrates) && Array.isArray(asset.illustrates.concepts)) {
          asset.illustrates.concepts = sortPromotedSuffix(asset.illustrates.concepts, asset.id, 'asset_concept', options.promotedLinks);
        }
      }
    }
  }

  return copy;
}

/**
 * Collect concise path-level differences between two plain JSON values.
 * @param {unknown} left
 * @param {unknown} right
 * @param {string} currentPath
 * @param {string[]} diffs
 * @param {number} limit
 */
function collectDiffs(left, right, currentPath, diffs, limit) {
  if (diffs.length >= limit || isDeepStrictEqual(left, right)) {
    return;
  }
  if (Array.isArray(left) && Array.isArray(right)) {
    if (left.length !== right.length) {
      diffs.push(`${currentPath || '/'}: array length ${left.length} -> ${right.length}`);
      return;
    }
    for (let i = 0; i < left.length && diffs.length < limit; i += 1) {
      collectDiffs(left[i], right[i], `${currentPath}/${i}`, diffs, limit);
    }
    return;
  }
  if (isRecord(left) && isRecord(right)) {
    const keys = [...new Set([...Object.keys(left), ...Object.keys(right)])].sort(compareCodePoint);
    for (const key of keys) {
      if (diffs.length >= limit) break;
      const childPath = `${currentPath}/${key}`;
      if (!Object.hasOwn(left, key)) {
        diffs.push(`${childPath}: added`);
      } else if (!Object.hasOwn(right, key)) {
        diffs.push(`${childPath}: removed`);
      } else {
        collectDiffs(left[key], right[key], childPath, diffs, limit);
      }
    }
    return;
  }
  diffs.push(`${currentPath || '/'}: ${JSON.stringify(left)} -> ${JSON.stringify(right)}`);
}

/**
 * Compare the normalized read model before and after migration.
 *
 * @param {ReturnType<typeof normalizeNarrativeModel>} before
 * @param {ReturnType<typeof normalizeNarrativeModel>} after
 * @param {{
 *   slidesMoved?: boolean,
 *   orderChanges?: ReadonlyArray<{ list: string }>,
 *   requireEmptyAfterOneSided?: boolean,
 * }} [options]
 * @returns {{ equal: boolean, differences: string[] }}
 */
export function compareNormalizedModels(before, after, options = {}) {
  /** @type {string[]} */
  const differences = [];
  if (options.requireEmptyAfterOneSided !== false && after.links.oneSided.length > 0) {
    differences.push(`/links/oneSided: expected empty after 1.9.0 migration, got ${after.links.oneSided.length}`);
  }
  const acceptedLists = new Set((options.orderChanges ?? []).map((entry) => entry.list));
  const promotedLinks = before.links.oneSided.filter((link) =>
    ['evidence.backs_claims', 'claims.asset_refs', 'concepts.illustrated_by_assets'].includes(link.heldBy));
  const left = canonicalizeForComparison(before, {
    slidesMoved: options.slidesMoved,
    acceptedLists,
    promotedLinks,
  });
  const right = canonicalizeForComparison(after, {
    slidesMoved: options.slidesMoved,
    acceptedLists,
    promotedLinks,
  });
  collectDiffs(left, right, '', differences, 20);
  return { equal: differences.length === 0, differences };
}
