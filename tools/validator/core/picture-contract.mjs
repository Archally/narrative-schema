// @ts-check
// Shared browser-safe picture contract: primary pictures of characters, story objects and
// locations, moodboards with scoped boards and typed pins, visual reference sources and credit.
// Static checks, board selection for a telling and pin indexes live here so the Node validators,
// the browser bundle and every read surface share one implementation.
// Intentionally contains ZERO node:* imports.

import { isPicturePath, resolveAssetPictureCandidate } from './wave1-checks.mjs';

/** Typed relation types whose references this module checks itself. */
export const PICTURE_CONTRACT_REFERENCE_RELATIONS = Object.freeze(new Set([
  'character_portrait_asset',
  'story_object_picture_asset',
  'location_picture_asset',
  'scenic_element_picture_asset',
  'moodboard_entry_asset',
  'moodboard_pin',
  'moodboard_scope_variant',
  'moodboard_scope_film_variant',
  'moodboard_scope_scene',
]));

/** Entity kind each moodboard pin prefix resolves to. */
export const MOODBOARD_PIN_KINDS = Object.freeze({
  CHR: 'character',
  OBJ: 'story_object',
  LOC: 'location',
  SC: 'scene',
  EVT: 'story_event',
});

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * @param {unknown} value
 * @returns {unknown[]}
 */
function rows(value) {
  return Array.isArray(value) ? value : [];
}

/**
 * @param {unknown} value
 * @returns {string | undefined}
 */
function asNonEmptyString(value) {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

/**
 * @param {string} pointerLabel
 * @param {string} yamlPath
 * @returns {string}
 */
function formatLocation(pointerLabel, yamlPath) {
  const normalized = yamlPath.replace(/(\[\d+\])\./g, '.$1.');
  return `${pointerLabel}.${normalized}`;
}

/**
 * The kind a moodboard pin's prefix names, or undefined for an unknown prefix.
 *
 * @param {string} pin
 * @returns {string | undefined}
 */
export function moodboardPinKind(pin) {
  const match = /^(CHR|OBJ|LOC|SC|EVT)[0-9]{3}$/u.exec(pin);
  if (!match) {
    return undefined;
  }
  return MOODBOARD_PIN_KINDS[/** @type {keyof typeof MOODBOARD_PIN_KINDS} */ (match[1])];
}

/**
 * Where an asset's picture comes from and how it is credited, read without fetching anything.
 *
 * @param {unknown} asset
 * @returns {{
 *   source_mode: 'file' | 'link' | 'render' | 'deck_picture' | 'none',
 *   location?: string,
 *   preview_only: boolean,
 *   credit?: { author?: string, licence?: string, origin?: string, origin_uri?: string },
 * }}
 */
export function describePictureSource(asset) {
  const record = isRecord(asset) ? asset : {};
  const media = isRecord(record.media) ? record.media : undefined;
  const source = isRecord(media?.source) ? media.source : undefined;
  const deckPicture = isRecord(record.deck_picture) ? record.deck_picture : undefined;
  const rawCredit = isRecord(media?.credit) ? media.credit : undefined;
  /** @type {{ author?: string, licence?: string, origin?: string, origin_uri?: string } | undefined} */
  let credit;
  if (rawCredit) {
    credit = {};
    for (const key of /** @type {const} */ (['author', 'licence', 'origin', 'origin_uri'])) {
      const value = asNonEmptyString(rawCredit[key]);
      if (value !== undefined) {
        credit[key] = value;
      }
    }
  }
  const withCredit = credit ? { credit } : {};
  if (typeof deckPicture?.uri === 'string') {
    return { source_mode: 'deck_picture', location: deckPicture.uri, preview_only: false, ...withCredit };
  }
  if (typeof source?.file === 'string') {
    return { source_mode: 'file', location: source.file, preview_only: false, ...withCredit };
  }
  if (typeof source?.uri === 'string') {
    return { source_mode: 'link', location: source.uri, preview_only: true, ...withCredit };
  }
  if (isRecord(source?.render)) {
    return { source_mode: 'render', preview_only: false, ...withCredit };
  }
  return { source_mode: 'none', preview_only: false, ...withCredit };
}

/**
 * Resolve the picture a primary picture slot or a board entry shows.
 *
 * @param {Record<string, unknown>} asset
 * @param {string | undefined} language
 * @returns {{ status: 'local', uri: string, fieldPath: string }
 *   | { status: 'link', uri: string, fieldPath: string }
 *   | { status: 'not_picture', fieldPath: string | null }}
 */
export function resolveStoryPicture(asset, language) {
  const media = isRecord(asset.media) ? asset.media : undefined;
  const source = isRecord(media?.source) ? media.source : undefined;
  const hasDeckUri = isRecord(asset.deck_picture) && Object.hasOwn(asset.deck_picture, 'uri');
  if (!hasDeckUri && asset.kind === 'visual_reference' && typeof source?.uri === 'string') {
    return { status: 'link', uri: source.uri, fieldPath: 'media.source.uri' };
  }
  const candidate = resolveAssetPictureCandidate(asset, language);
  if (candidate.eligible) {
    return { status: 'local', uri: candidate.uri, fieldPath: candidate.fieldPath };
  }
  return { status: 'not_picture', fieldPath: candidate.fieldPath };
}

/**
 * @param {any} context
 */
function buildEntityIndex(context) {
  /** @type {Map<string, Set<string>>} */
  const kindsById = new Map();
  /** @type {Map<string, number>} */
  const countByKindAndId = new Map();
  for (const occurrence of rows(context?.occurrences?.entityOccurrences)) {
    if (!isRecord(occurrence)) {
      continue;
    }
    const id = asNonEmptyString(occurrence.id);
    const entityType = asNonEmptyString(occurrence.entityType);
    if (!id || !entityType) {
      continue;
    }
    let kinds = kindsById.get(id);
    if (!kinds) {
      kinds = new Set();
      kindsById.set(id, kinds);
    }
    kinds.add(entityType);
    const key = `${entityType}\u0000${id}`;
    countByKindAndId.set(key, (countByKindAndId.get(key) ?? 0) + 1);
  }
  return { kindsById, countByKindAndId };
}

/**
 * @param {unknown} items
 * @returns {Map<string, { index: number, record: Record<string, unknown> }>}
 */
function firstById(items) {
  /** @type {Map<string, { index: number, record: Record<string, unknown> }>} */
  const map = new Map();
  rows(items).forEach((raw, index) => {
    if (!isRecord(raw)) {
      return;
    }
    const id = asNonEmptyString(raw.id);
    if (id && !map.has(id)) {
      map.set(id, { index, record: raw });
    }
  });
  return map;
}

/**
 * Static checks of the picture contract: primary picture bindings, moodboard boards, entries,
 * pins and scopes. Typed references resolve through the declared-ID index of
 * `context.occurrences`; picture availability and display dimensions are inspected only when
 * the caller supplies probes for them.
 *
 * @param {any} context
 * @returns {any[]}
 */
export function checkPictureContract(context) {
  /** @type {any[]} */
  const findings = [];
  if (!isRecord(context)) {
    return findings;
  }

  const storyworldDoc = isRecord(context.storyworldDoc) ? context.storyworldDoc : undefined;
  const storyworldFile = asNonEmptyString(context.storyworldFile) ?? 'knowledge/storyworld.yaml';
  const storyworldLabel = asNonEmptyString(context.storyworldPointerLabel) ?? 'knowledge.storyworld';
  const assetsDoc = isRecord(context.assetsDoc) ? context.assetsDoc : undefined;
  const assetsFile = asNonEmptyString(context.assetsFile) ?? 'knowledge/assets.yaml';
  const assetsLabel = asNonEmptyString(context.assetsPointerLabel) ?? 'knowledge.assets';
  const variantsDoc = isRecord(context.variantsDoc) ? context.variantsDoc : undefined;
  const authoringLanguage = asNonEmptyString(context.authoringLanguage);
  const availabilityProbe = typeof context.pictureAvailabilityProbe === 'function'
    ? context.pictureAvailabilityProbe
    : undefined;
  const dimensionsProbe = typeof context.pictureDimensionsProbe === 'function'
    ? context.pictureDimensionsProbe
    : undefined;
  const shouldWithholdMissingReference = typeof context.shouldWithholdMissingReference === 'function'
    ? context.shouldWithholdMissingReference
    : undefined;

  const { kindsById, countByKindAndId } = buildEntityIndex(context);
  const assetsById = firstById(assetsDoc?.assets);
  const variantsById = firstById(variantsDoc?.variants);

  /**
   * @param {unknown} rawTarget
   * @param {string} expectedKind
   * @param {string} file
   * @param {string} yamlPath
   * @param {string} pointerLabel
   * @returns {string | null}
   */
  const checkTypedRef = (rawTarget, expectedKind, file, yamlPath, pointerLabel) => {
    if (typeof rawTarget !== 'string' || rawTarget.length === 0) {
      return null;
    }
    const count = countByKindAndId.get(`${expectedKind}\u0000${rawTarget}`) ?? 0;
    if (count === 1) {
      return rawTarget;
    }
    const loc = formatLocation(pointerLabel, context.authoredAddress?.(pointerLabel, file, yamlPath) ?? yamlPath);
    if (count > 1) {
      findings.push({
        layer: 'reference',
        code: 'ambiguous_reference',
        severity: 'error',
        file,
        path: yamlPath,
        pointerLabel,
        section: 'cross',
        message: `Ambiguous reference '${rawTarget}' (${expectedKind}) at ${loc}`,
      });
      return null;
    }
    const actualKinds = kindsById.get(rawTarget);
    if (actualKinds && actualKinds.size > 0) {
      const found = [...actualKinds].sort((left, right) => left.localeCompare(right)).join(', ');
      findings.push({
        layer: 'reference',
        code: 'invalid_reference_kind',
        severity: 'error',
        file,
        path: yamlPath,
        pointerLabel,
        section: 'cross',
        message: `Invalid reference '${rawTarget}' at ${loc}: expected ${expectedKind}, found ${found}`,
      });
      return null;
    }
    if (shouldWithholdMissingReference && shouldWithholdMissingReference(rawTarget)) {
      return null;
    }
    findings.push({
      layer: 'reference',
      code: 'missing_reference',
      severity: 'error',
      file,
      path: yamlPath,
      pointerLabel,
      section: 'cross',
      message: `Missing reference '${rawTarget}' (${expectedKind}) at ${loc}`,
    });
    return null;
  };

  /**
   * Check that a bound asset is a picture, available and, for a portrait, vertical.
   *
   * @param {unknown} rawAssetId
   * @param {{ file: string, path: string, pointerLabel: string, role: 'portrait' | 'picture' | 'entry' }} binding
   */
  const checkPictureBinding = (rawAssetId, binding) => {
    const assetId = checkTypedRef(rawAssetId, 'asset', binding.file, binding.path, binding.pointerLabel);
    if (!assetId) {
      return;
    }
    const indexed = assetsById.get(assetId);
    if (!indexed) {
      return;
    }
    const assetPath = `assets[${indexed.index}]`;
    const picture = resolveStoryPicture(indexed.record, authoringLanguage);
    const relatedPath = picture.fieldPath ? `${assetPath}.${picture.fieldPath}` : assetPath;
    const related = [{ file: assetsFile, path: relatedPath, pointerLabel: assetsLabel }];
    const loc = formatLocation(binding.pointerLabel, context.authoredAddress?.(binding.pointerLabel, binding.file, binding.path) ?? binding.path);
    if (picture.status === 'not_picture') {
      findings.push({
        layer: 'picture',
        code: 'story_picture_asset_not_picture',
        severity: 'error',
        file: binding.file,
        path: binding.path,
        pointerLabel: binding.pointerLabel,
        section: 'cross',
        related,
        message: `${loc}: asset '${assetId}' (${assetsLabel}.${context.authoredAddress?.(assetsLabel, assetsFile, relatedPath) ?? relatedPath}) does not resolve to a picture`,
      });
      return;
    }
    if (picture.status === 'link') {
      return;
    }
    if (!isPicturePath(picture.uri)) {
      return;
    }
    if (availabilityProbe) {
      const status = availabilityProbe(picture.uri, { assetId, language: authoringLanguage });
      if (status === 'unsafe') {
        findings.push({
          layer: 'picture',
          code: 'story_picture_asset_not_picture',
          severity: 'error',
          file: binding.file,
          path: binding.path,
          pointerLabel: binding.pointerLabel,
          section: 'cross',
          related,
          message: `${loc}: picture '${picture.uri}' for '${assetId}' (${assetsLabel}.${context.authoredAddress?.(assetsLabel, assetsFile, relatedPath) ?? relatedPath}) has an unsafe path`,
        });
        return;
      }
      if (status === 'missing') {
        findings.push({
          layer: 'picture',
          code: 'story_picture_unavailable',
          severity: 'warning',
          file: binding.file,
          path: binding.path,
          pointerLabel: binding.pointerLabel,
          section: 'warnings',
          related,
          message: `${loc}: picture '${picture.uri}' for '${assetId}' (${assetsLabel}.${context.authoredAddress?.(assetsLabel, assetsFile, relatedPath) ?? relatedPath}) is unavailable`,
        });
        return;
      }
    }
    if (binding.role !== 'portrait' || !dimensionsProbe) {
      return;
    }
    const size = dimensionsProbe(picture.uri, { assetId, language: authoringLanguage });
    if (!isRecord(size) || typeof size.width !== 'number' || typeof size.height !== 'number') {
      return;
    }
    if (size.width >= size.height) {
      findings.push({
        layer: 'picture',
        code: 'portrait_picture_not_vertical',
        severity: 'error',
        file: binding.file,
        path: binding.path,
        pointerLabel: binding.pointerLabel,
        section: 'cross',
        related,
        message: `${loc}: portrait '${picture.uri}' for '${assetId}' is displayed ${size.width}x${size.height}; a portrait must be taller than wide`,
      });
    }
  };

  if (storyworldDoc) {
    /** @type {Array<[string, string, 'portrait' | 'picture']>} */
    const slots = [
      ['characters', 'portrait_asset', 'portrait'],
      ['story_objects', 'picture_asset', 'picture'],
      ['locations', 'picture_asset', 'picture'],
    ];
    for (const [collection, field, role] of slots) {
      rows(storyworldDoc[collection]).forEach((raw, index) => {
        if (!isRecord(raw) || raw[field] === undefined) {
          return;
        }
        checkPictureBinding(raw[field], {
          file: storyworldFile,
          path: `${collection}[${index}].${field}`,
          pointerLabel: storyworldLabel,
          role,
        });
      });
    }
    rows(storyworldDoc.locations).forEach((rawLocation, locationIndex) => {
      if (!isRecord(rawLocation)) {
        return;
      }
      rows(rawLocation.scenic_elements).forEach((rawElement, elementIndex) => {
        if (!isRecord(rawElement) || rawElement.picture_asset === undefined) {
          return;
        }
        checkPictureBinding(rawElement.picture_asset, {
          file: storyworldFile,
          path: `locations[${locationIndex}].scenic_elements[${elementIndex}].picture_asset`,
          pointerLabel: storyworldLabel,
          role: 'picture',
        });
      });
    });
  }

  /** @type {Map<string, string>} */
  const seenBoards = new Map();
  rows(assetsDoc?.moodboards).forEach((rawBoard, boardIndex) => {
    if (!isRecord(rawBoard)) {
      return;
    }
    const basePath = `moodboards[${boardIndex}]`;
    const boardId = asNonEmptyString(rawBoard.id);
    if (boardId) {
      const firstPath = seenBoards.get(boardId);
      if (firstPath !== undefined) {
        findings.push({
          layer: 'duplicate',
          code: 'duplicate_id',
          severity: 'error',
          file: assetsFile,
          path: `${basePath}.id`,
          pointerLabel: assetsLabel,
          section: 'cross',
          message: `${assetsLabel}.${context.authoredAddress?.(assetsLabel, assetsFile, `${basePath}.id`) ?? `${basePath}.id`}: duplicate moodboard ID '${boardId}' (first declared at ${context.authoredAddress?.(assetsLabel, assetsFile, firstPath) ?? firstPath})`,
        });
      } else {
        seenBoards.set(boardId, `${basePath}.id`);
      }
    }

    const scope = isRecord(rawBoard.scope) ? rawBoard.scope : undefined;
    if (scope) {
      checkTypedRef(scope.variant_ref, 'variant', assetsFile, `${basePath}.scope.variant_ref`, assetsLabel);
      const filmVariant = checkTypedRef(scope.film_variant_ref, 'variant', assetsFile, `${basePath}.scope.film_variant_ref`, assetsLabel);
      if (filmVariant) {
        const variant = variantsById.get(filmVariant);
        if (variant && !isRecord(variant.record.film)) {
          findings.push({
            layer: 'reference',
            code: 'moodboard_scope_not_film',
            severity: 'error',
            file: assetsFile,
            path: `${basePath}.scope.film_variant_ref`,
            pointerLabel: assetsLabel,
            section: 'cross',
            message: `${assetsLabel}.${context.authoredAddress?.(assetsLabel, assetsFile, `${basePath}.scope.film_variant_ref`) ?? `${basePath}.scope.film_variant_ref`}: variant '${filmVariant}' declares no film cut`,
          });
        }
      }
      rows(scope.scene_refs).forEach((sceneRef, sceneIndex) => {
        checkTypedRef(sceneRef, 'scene', assetsFile, `${basePath}.scope.scene_refs[${sceneIndex}]`, assetsLabel);
      });
    }

    rows(rawBoard.entries).forEach((rawEntry, entryIndex) => {
      if (!isRecord(rawEntry)) {
        return;
      }
      const entryPath = `${basePath}.entries[${entryIndex}]`;
      checkPictureBinding(rawEntry.asset_ref, {
        file: assetsFile,
        path: `${entryPath}.asset_ref`,
        pointerLabel: assetsLabel,
        role: 'entry',
      });
      rows(rawEntry.pin_to).forEach((pin, pinIndex) => {
        if (typeof pin !== 'string') {
          return;
        }
        const kind = moodboardPinKind(pin);
        if (!kind) {
          return;
        }
        checkTypedRef(pin, kind, assetsFile, `${entryPath}.pin_to[${pinIndex}]`, assetsLabel);
      });
    });
  });

  return findings;
}

/**
 * Every start position at which `span` occurs as a contiguous run of `visits`.
 *
 * @param {readonly string[]} visits
 * @param {readonly string[]} span
 * @returns {number[]}
 */
function spanStarts(visits, span) {
  /** @type {number[]} */
  const starts = [];
  if (span.length === 0 || span.length > visits.length) {
    return starts;
  }
  for (let start = 0; start + span.length <= visits.length; start += 1) {
    let matches = true;
    for (let offset = 0; offset < span.length; offset += 1) {
      if (visits[start + offset] !== span[offset]) {
        matches = false;
        break;
      }
    }
    if (matches) {
      starts.push(start);
    }
  }
  return starts;
}

/**
 * The boards that apply to one telling: the default board first, then each scoped board that
 * matches the selected variant, the selected film variant or a contiguous run of the telling's
 * scene visits, in source order. A scene span records every visit index it starts at, so a
 * repeated run is reported once per occurrence.
 *
 * @param {unknown} moodboards
 * @param {{ variantId?: string, filmVariantId?: string, sceneVisits?: readonly string[] }} [telling]
 * @returns {Array<{
 *   id: string,
 *   index: number,
 *   board: Record<string, unknown>,
 *   matched_by: 'default' | 'variant' | 'film_variant' | 'scenes',
 *   span_starts?: number[],
 * }>}
 */
export function selectMoodboards(moodboards, telling = {}) {
  /** @type {Array<{ id: string, index: number, board: Record<string, unknown>, matched_by: 'default' | 'variant' | 'film_variant' | 'scenes', span_starts?: number[] }>} */
  const defaults = [];
  /** @type {typeof defaults} */
  const scoped = [];
  const visits = Array.isArray(telling.sceneVisits) ? telling.sceneVisits : [];
  rows(moodboards).forEach((raw, index) => {
    if (!isRecord(raw)) {
      return;
    }
    const id = asNonEmptyString(raw.id) ?? `moodboards[${index}]`;
    const scope = isRecord(raw.scope) ? raw.scope : undefined;
    if (!scope) {
      defaults.push({ id, index, board: raw, matched_by: 'default' });
      return;
    }
    if (typeof scope.variant_ref === 'string') {
      if (scope.variant_ref === telling.variantId) {
        scoped.push({ id, index, board: raw, matched_by: 'variant' });
      }
      return;
    }
    if (typeof scope.film_variant_ref === 'string') {
      if (scope.film_variant_ref === telling.filmVariantId) {
        scoped.push({ id, index, board: raw, matched_by: 'film_variant' });
      }
      return;
    }
    const span = rows(scope.scene_refs).filter((value) => typeof value === 'string');
    const starts = spanStarts(visits, /** @type {string[]} */ (span));
    if (starts.length > 0) {
      scoped.push({ id, index, board: raw, matched_by: 'scenes', span_starts: starts });
    }
  });
  return [...defaults, ...scoped];
}

/**
 * Index every pin by its target: which boards, entries and assets hang beside a story element.
 *
 * @param {unknown} moodboards
 * @returns {Map<string, Array<{ board_id: string, board_index: number, entry_index: number, asset_ref: string, path: string }>>}
 */
export function indexMoodboardPins(moodboards) {
  /** @type {Map<string, Array<{ board_id: string, board_index: number, entry_index: number, asset_ref: string, path: string }>>} */
  const byTarget = new Map();
  rows(moodboards).forEach((rawBoard, boardIndex) => {
    if (!isRecord(rawBoard)) {
      return;
    }
    const boardId = asNonEmptyString(rawBoard.id) ?? `moodboards[${boardIndex}]`;
    rows(rawBoard.entries).forEach((rawEntry, entryIndex) => {
      if (!isRecord(rawEntry)) {
        return;
      }
      const assetRef = asNonEmptyString(rawEntry.asset_ref);
      if (!assetRef) {
        return;
      }
      rows(rawEntry.pin_to).forEach((pin, pinIndex) => {
        if (typeof pin !== 'string' || pin.length === 0) {
          return;
        }
        const list = byTarget.get(pin) ?? [];
        list.push({
          board_id: boardId,
          board_index: boardIndex,
          entry_index: entryIndex,
          asset_ref: assetRef,
          path: `moodboards[${boardIndex}].entries[${entryIndex}].pin_to[${pinIndex}]`,
        });
        byTarget.set(pin, list);
      });
    });
  });
  return byTarget;
}

/**
 * Pinned pictures of the given boards, one per asset and target, each keeping every board it
 * belongs to, in first-seen order.
 *
 * @param {ReadonlyArray<{ id: string, board: Record<string, unknown> }>} boards
 * @returns {Array<{ asset_ref: string, target: string, board_ids: string[] }>}
 */
export function collectPinnedPictures(boards) {
  /** @type {Map<string, { asset_ref: string, target: string, board_ids: string[] }>} */
  const byKey = new Map();
  for (const selected of boards) {
    for (const rawEntry of rows(selected.board.entries)) {
      if (!isRecord(rawEntry)) {
        continue;
      }
      const assetRef = asNonEmptyString(rawEntry.asset_ref);
      if (!assetRef) {
        continue;
      }
      for (const pin of rows(rawEntry.pin_to)) {
        if (typeof pin !== 'string' || pin.length === 0) {
          continue;
        }
        const key = `${assetRef}\u0000${pin}`;
        const existing = byKey.get(key);
        if (existing) {
          if (!existing.board_ids.includes(selected.id)) {
            existing.board_ids.push(selected.id);
          }
        } else {
          byKey.set(key, { asset_ref: assetRef, target: pin, board_ids: [selected.id] });
        }
      }
    }
  }
  return [...byKey.values()];
}
