// @ts-check
// Shared browser-safe Wave 1 policy, static cross-reference checks, route evaluators,
// playback timing resolution, localization helpers, variant grouping, and cover resolution.
// Intentionally contains ZERO node:* imports so browser bundles and Node validators share one implementation.

import { locateEventOnRoute } from './wave2-checks.mjs';
import {
  getOverlayFieldSpec,
  matchNestedOverlayItem,
  readOverlayFieldValue,
  recordOverlayKind,
} from './record-titles.mjs';

/** Ordered tension levels (1..5) paired with their published display labels. */
export const TENSION_LEVEL_LABELS = Object.freeze({
  1: 'Very low',
  2: 'Low',
  3: 'Moderate',
  4: 'High',
  5: 'Very high',
});

/** Typed relation types handled directly by Wave 1 static validation. */
export const WAVE1_REFERENCE_RELATIONS = Object.freeze(new Set([
  'promise_opens_in_scene',
  'promise_closes_in_scene',
  'thread_includes_scene',
  'character_arc_buildup_event',
  'character_arc_turn_event',
  'scene_cover_asset',
]));

const PICTURE_EXTENSION = /\.(?:svg|png|jpe?g|gif|webp)$/iu;
const UNSAFE_PATH_CHARACTERS = /[\\:%?#{}\p{Cc}]/u;
const LANGUAGE_TAG_PATTERN = /^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/u;
const VIDEO_TOLERANCE_MS = 50;
const UNRELATED_MEDIA_KINDS = new Set(['gallery_attachment', 'audio_cue', 'shot']);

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
 * @param {unknown} value
 * @returns {value is string}
 */
function isNonBlank(value) {
  return typeof value === 'string' && /\S/.test(value);
}

/**
 * @param {unknown} seconds
 * @returns {number | null}
 */
function toMilliseconds(seconds) {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) {
    return null;
  }
  const ms = Math.round(seconds * 1000);
  return ms > 0 ? ms : null;
}

/**
 * Build a `duration_segment_sum_mismatch` finding when a scene's authored duration
 * differs from the exact millisecond sum of its fully timed screenplay segments.
 *
 * @param {{
 *   sceneId: string,
 *   sceneIndex: number,
 *   sceneMs: number,
 *   segmentSumMs: number,
 *   scenesFile: string,
 *   scenesLabel: string,
 *   relatedSegments: readonly { file: string, path: string, pointerLabel: string }[],
 *   witnessVisit?: number,
 * }} params
 */
function buildDurationSegmentSumMismatchFinding(params) {
  const {
    sceneId,
    sceneIndex,
    sceneMs,
    segmentSumMs,
    scenesFile,
    scenesLabel,
    relatedSegments,
    witnessVisit,
  } = params;
  const basePath = `scenes[${sceneIndex}]`;
  const segmentPointerSummary = relatedSegments
    .map((entry) => `${entry.pointerLabel}.${entry.path}`)
    .join(', ');
  return {
    layer: /** @type {const} */ ('timing'),
    code: 'duration_segment_sum_mismatch',
    severity: /** @type {const} */ ('error'),
    file: scenesFile,
    path: `${basePath}.duration_seconds`,
    pointerLabel: scenesLabel,
    section: /** @type {const} */ ('cross'),
    ...(witnessVisit !== undefined ? { witness_visit: witnessVisit } : {}),
    related: [...relatedSegments],
    message: `${scenesLabel}.${basePath}.duration_seconds: scene '${sceneId}' declares ${sceneMs} ms, while its screenplay segments sum to ${segmentSumMs} ms (${segmentPointerSummary})`,
  };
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
 * @param {string} uri
 * @returns {boolean}
 */
export function isPicturePath(uri) {
  return (
    PICTURE_EXTENSION.test(uri) &&
    !UNSAFE_PATH_CHARACTERS.test(uri) &&
    uri
      .split('/')
      .every((part) => part !== '' && part !== '.' && part !== '..' && part === part.trim())
  );
}

/**
 * @param {Record<string, unknown>} asset
 * @param {string | undefined} language
 * @returns {{ eligible: true, uri: string, alt: string | undefined, caption: string | undefined, fieldPath: string } | { eligible: false, fieldPath: string | null, template: unknown }}
 */
export function resolveAssetPictureCandidate(asset, language) {
  const picture = isRecord(asset.deck_picture) ? asset.deck_picture : undefined;
  const media = isRecord(asset.media) ? asset.media : undefined;
  const mediaSource = isRecord(media?.source) ? media.source : undefined;
  const hasUri = picture !== undefined && Object.hasOwn(picture, 'uri');
  const template = hasUri ? picture.uri : mediaSource?.file;
  const fieldPath = hasUri ? 'deck_picture.uri' : (mediaSource && Object.hasOwn(mediaSource, 'file') ? 'media.source.file' : null);

  if ((!hasUri && template === undefined) || typeof template !== 'string' || fieldPath === null) {
    return { eligible: false, fieldPath, template };
  }

  const effectiveLanguage = language ?? 'en-US';
  const containsLanguagePlaceholder = hasUri && template.includes('{language}');
  const localeValid = !containsLanguagePlaceholder || LANGUAGE_TAG_PATTERN.test(effectiveLanguage);
  const localized = hasUri ? template.replaceAll('{language}', () => effectiveLanguage) : template;
  const uri = localized.replace(/^\.\//u, '');
  if (!localeValid || !isPicturePath(uri)) {
    return { eligible: false, fieldPath, template };
  }

  const rawAlt = picture?.alt ?? media?.alt;
  const rawCaption = picture?.caption;
  return {
    eligible: true,
    uri,
    alt: typeof rawAlt === 'string' ? rawAlt : undefined,
    caption: typeof rawCaption === 'string' ? rawCaption : undefined,
    fieldPath,
  };
}

/**
 * True when an asset's only picture is a preview link (`media.source.uri`) with no local file
 * or deck picture a delivery could use.
 *
 * @param {Record<string, unknown>} asset
 * @returns {boolean}
 */
export function isLinkOnlyPicture(asset) {
  const media = isRecord(asset.media) ? asset.media : undefined;
  const source = isRecord(media?.source) ? media.source : undefined;
  if (typeof source?.uri !== 'string') {
    return false;
  }
  const picture = isRecord(asset.deck_picture) ? asset.deck_picture : undefined;
  return !(picture !== undefined && Object.hasOwn(picture, 'uri'));
}

/**
 * @param {unknown} items
 * @returns {Map<string, { count: number, firstIndex: number, firstRecord: Record<string, unknown> }>}
 */
function indexRecordsById(items) {
  /** @type {Map<string, { count: number, firstIndex: number, firstRecord: Record<string, unknown> }>} */
  const map = new Map();
  rows(items).forEach((raw, index) => {
    if (!isRecord(raw)) {
      return;
    }
    const id = asNonEmptyString(raw.id);
    if (!id) {
      return;
    }
    const existing = map.get(id);
    if (existing) {
      existing.count += 1;
    } else {
      map.set(id, { count: 1, firstIndex: index, firstRecord: raw });
    }
  });
  return map;
}

/**
 * @param {any} context
 */
function buildEntityIndex(context) {
  /** @type {Map<string, Set<string>>} */
  const kindsById = new Map();
  /** @type {Map<string, number>} */
  const countByKindAndId = new Map();

  /** @param {string} id @param {string} entityType */
  const recordOccurrence = (id, entityType) => {
    let kinds = kindsById.get(id);
    if (!kinds) {
      kinds = new Set();
      kindsById.set(id, kinds);
    }
    kinds.add(entityType);
    const key = `${entityType}\u0000${id}`;
    countByKindAndId.set(key, (countByKindAndId.get(key) ?? 0) + 1);
  };

  if (Array.isArray(context?.occurrences?.entityOccurrences)) {
    for (const occ of context.occurrences.entityOccurrences) {
      if (occ && typeof occ.id === 'string' && occ.id.length > 0 && typeof occ.entityType === 'string') {
        recordOccurrence(occ.id, occ.entityType);
      }
    }
    return { kindsById, countByKindAndId };
  }

  for (const rawScene of rows(context?.scenesDoc?.scenes)) {
    const id = isRecord(rawScene) ? asNonEmptyString(rawScene.id) : undefined;
    if (id) {
      recordOccurrence(id, 'scene');
    }
  }
  for (const rawEvent of rows(context?.storyworldDoc?.story_events)) {
    const id = isRecord(rawEvent) ? asNonEmptyString(rawEvent.id) : undefined;
    if (id) {
      recordOccurrence(id, 'story_event');
    }
  }
  for (const rawAsset of rows(context?.assetsDoc?.assets)) {
    const id = isRecord(rawAsset) ? asNonEmptyString(rawAsset.id) : undefined;
    if (id) {
      recordOccurrence(id, 'asset');
    }
  }
  return { kindsById, countByKindAndId };
}

/**
 * Run all static/structural Wave 1 checks across loaded Narrative plane documents:
 * duplicate promise/thread IDs, grouped variant language uniqueness, arc self-preparation,
 * typed reference checks for promises/threads/arcs, cover asset validity and availability,
 * and scene vs screenplay segment millisecond agreement.
 *
 * @param {any} context
 */
export function checkWave1Static(context) {
  /** @type {any[]} */
  const findings = [];
  if (!isRecord(context)) {
    return findings;
  }

  const scenesDoc = isRecord(context.scenesDoc) ? context.scenesDoc : undefined;
  const scenesFile = asNonEmptyString(context.scenesFile) ?? 'orchestration/scenes.yaml';
  const scenesLabel = asNonEmptyString(context.scenesPointerLabel) ?? 'orchestration.scenes';

  const screenplayDoc = isRecord(context.screenplayDoc) ? context.screenplayDoc : undefined;
  const screenplayFile = asNonEmptyString(context.screenplayFile) ?? 'orchestration/screenplay.yaml';
  const screenplayLabel = asNonEmptyString(context.screenplayPointerLabel) ?? 'orchestration.screenplay';

  const storyworldDoc = isRecord(context.storyworldDoc) ? context.storyworldDoc : undefined;
  const storyworldFile = asNonEmptyString(context.storyworldFile) ?? 'knowledge/storyworld.yaml';
  const storyworldLabel = asNonEmptyString(context.storyworldPointerLabel) ?? 'knowledge.storyworld';

  const assetsDoc = isRecord(context.assetsDoc) ? context.assetsDoc : undefined;
  const assetsFile = asNonEmptyString(context.assetsFile) ?? 'knowledge/assets.yaml';
  const assetsLabel = asNonEmptyString(context.assetsPointerLabel) ?? 'knowledge.assets';

  const variantsDoc = isRecord(context.variantsDoc) ? context.variantsDoc : undefined;
  const variantsFile = asNonEmptyString(context.variantsFile) ?? 'delivery/variants.yaml';
  const variantsLabel = asNonEmptyString(context.variantsPointerLabel) ?? 'delivery.variants';

  const authoringLanguage = asNonEmptyString(context.authoringLanguage);
  const pictureAvailabilityProbe = typeof context.pictureAvailabilityProbe === 'function'
    ? context.pictureAvailabilityProbe
    : undefined;
  const shouldWithholdMissingReference = typeof context.shouldWithholdMissingReference === 'function'
    ? context.shouldWithholdMissingReference
    : undefined;

  const { kindsById, countByKindAndId } = buildEntityIndex(context);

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

  if (scenesDoc) {
    /** @type {Map<string, string>} */
    const seenPromises = new Map();
    rows(scenesDoc.dramatic_promises).forEach((rawPromise, promiseIndex) => {
      if (!isRecord(rawPromise)) {
        return;
      }
      const basePath = `dramatic_promises[${promiseIndex}]`;
      const promiseId = asNonEmptyString(rawPromise.id);
      if (promiseId) {
        const firstPath = seenPromises.get(promiseId);
        if (firstPath !== undefined) {
          findings.push({
            layer: 'duplicate',
            code: 'promise_duplicate_id',
            severity: 'error',
            file: scenesFile,
            path: `${basePath}.id`,
            pointerLabel: scenesLabel,
            section: 'cross',
            message: `${scenesLabel}.${context.authoredAddress?.(scenesLabel, scenesFile, `${basePath}.id`) ?? `${basePath}.id`}: duplicate dramatic promise ID '${promiseId}' (first declared at ${context.authoredAddress?.(scenesLabel, scenesFile, firstPath) ?? firstPath})`,
          });
        } else {
          seenPromises.set(promiseId, `${basePath}.id`);
        }
      }
      checkTypedRef(
        rawPromise.opened_in_scene_ref,
        'scene',
        scenesFile,
        `${basePath}.opened_in_scene_ref`,
        scenesLabel,
      );
      rows(rawPromise.closed_in_scene_refs).forEach((closerRef, closerIndex) => {
        checkTypedRef(
          closerRef,
          'scene',
          scenesFile,
          `${basePath}.closed_in_scene_refs[${closerIndex}]`,
          scenesLabel,
        );
      });
    });

    /** @type {Map<string, string>} */
    const seenThreads = new Map();
    rows(scenesDoc.plot_threads).forEach((rawThread, threadIndex) => {
      if (!isRecord(rawThread)) {
        return;
      }
      const basePath = `plot_threads[${threadIndex}]`;
      const threadId = asNonEmptyString(rawThread.id);
      if (threadId) {
        const firstPath = seenThreads.get(threadId);
        if (firstPath !== undefined) {
          findings.push({
            layer: 'duplicate',
            code: 'thread_duplicate_id',
            severity: 'error',
            file: scenesFile,
            path: `${basePath}.id`,
            pointerLabel: scenesLabel,
            section: 'cross',
            message: `${scenesLabel}.${context.authoredAddress?.(scenesLabel, scenesFile, `${basePath}.id`) ?? `${basePath}.id`}: duplicate plot thread ID '${threadId}' (first declared at ${context.authoredAddress?.(scenesLabel, scenesFile, firstPath) ?? firstPath})`,
          });
        } else {
          seenThreads.set(threadId, `${basePath}.id`);
        }
      }
      rows(rawThread.scene_refs).forEach((sceneRef, refIndex) => {
        checkTypedRef(
          sceneRef,
          'scene',
          scenesFile,
          `${basePath}.scene_refs[${refIndex}]`,
          scenesLabel,
        );
      });
    });

    const assetsById = indexRecordsById(assetsDoc?.assets);
    /** @type {Map<string, { sceneIndex: number, entry: Record<string, unknown> }>} */
    const screenplayBySceneRef = new Map();
    rows(screenplayDoc?.scenes).forEach((rawEntry, spIndex) => {
      if (!isRecord(rawEntry)) {
        return;
      }
      const sceneRef = asNonEmptyString(rawEntry.scene_ref);
      if (sceneRef && !screenplayBySceneRef.has(sceneRef)) {
        screenplayBySceneRef.set(sceneRef, { sceneIndex: spIndex, entry: rawEntry });
      }
    });

    rows(scenesDoc.scenes).forEach((rawScene, sceneIndex) => {
      if (!isRecord(rawScene)) {
        return;
      }
      const basePath = `scenes[${sceneIndex}]`;
      const sceneId = asNonEmptyString(rawScene.id) ?? basePath;

      const coverAssetId = asNonEmptyString(rawScene.cover_asset);
      if (coverAssetId) {
        const coverPath = `${basePath}.cover_asset`;
        const coverAddress = context.authoredAddress?.(scenesLabel, scenesFile, coverPath) ?? coverPath;
        const indexedAsset = assetsById.get(coverAssetId);
        const assetCount = countByKindAndId.get(`asset\u0000${coverAssetId}`) ?? (indexedAsset?.count ?? 0);
        if (assetCount === 0) {
          if (!shouldWithholdMissingReference || !shouldWithholdMissingReference(coverAssetId)) {
            findings.push({
              layer: 'picture',
              code: 'cover_asset_missing',
              severity: 'error',
              file: scenesFile,
              path: coverPath,
              pointerLabel: scenesLabel,
              section: 'cross',
              message: `${scenesLabel}.${coverAddress}: cover asset '${coverAssetId}' is not declared in ${assetsLabel}`,
            });
          }
        } else if (assetCount > 1) {
          findings.push({
            layer: 'picture',
            code: 'cover_asset_ambiguous',
            severity: 'error',
            file: scenesFile,
            path: coverPath,
            pointerLabel: scenesLabel,
            section: 'cross',
            message: `${scenesLabel}.${coverAddress}: cover asset '${coverAssetId}' is declared ${assetCount} times in ${assetsLabel}`,
          });
        } else if (indexedAsset && isLinkOnlyPicture(indexedAsset.firstRecord)) {
          const linkPath = `assets[${indexedAsset.firstIndex}].media.source.uri`;
          findings.push({
            layer: 'picture',
            code: 'picture_requires_local_copy',
            severity: 'error',
            file: scenesFile,
            path: coverPath,
            pointerLabel: scenesLabel,
            section: 'cross',
            related: [{ file: assetsFile, path: linkPath, pointerLabel: assetsLabel }],
            message: `${scenesLabel}.${coverAddress}: cover asset '${coverAssetId}' (${assetsLabel}.${context.authoredAddress?.(assetsLabel, assetsFile, linkPath) ?? linkPath}) is a preview link; a delivery needs a local copy in the media folder`,
          });
        } else if (indexedAsset) {
          const assetPath = `assets[${indexedAsset.firstIndex}]`;
          const candidate = resolveAssetPictureCandidate(indexedAsset.firstRecord, authoringLanguage);
          const relatedPath = candidate.fieldPath ? `${assetPath}.${candidate.fieldPath}` : assetPath;
          const related = [{ file: assetsFile, path: relatedPath, pointerLabel: assetsLabel }];
          if (!candidate.eligible) {
            findings.push({
              layer: 'picture',
              code: 'cover_asset_not_picture',
              severity: 'error',
              file: scenesFile,
              path: coverPath,
              pointerLabel: scenesLabel,
              section: 'cross',
              related,
              message: `${scenesLabel}.${coverAddress}: cover asset '${coverAssetId}' at ${assetsLabel}.${context.authoredAddress?.(assetsLabel, assetsFile, relatedPath) ?? relatedPath} does not resolve to an eligible picture path`,
            });
          } else if (pictureAvailabilityProbe) {
            const status = pictureAvailabilityProbe(candidate.uri, {
              assetId: coverAssetId,
              sceneId,
              language: authoringLanguage,
            });
            if (status === 'unsafe') {
              findings.push({
                layer: 'picture',
                code: 'cover_asset_not_picture',
                severity: 'error',
                file: scenesFile,
                path: coverPath,
                pointerLabel: scenesLabel,
                section: 'cross',
                related,
                message: `${scenesLabel}.${coverAddress}: cover picture '${candidate.uri}' for '${coverAssetId}' (${assetsLabel}.${context.authoredAddress?.(assetsLabel, assetsFile, relatedPath) ?? relatedPath}) has an unsafe path`,
              });
            } else if (status === 'missing') {
              findings.push({
                layer: 'picture',
                code: 'cover_picture_unavailable',
                severity: 'warning',
                file: scenesFile,
                path: coverPath,
                pointerLabel: scenesLabel,
                section: 'warnings',
                related,
                message: `${scenesLabel}.${coverAddress}: cover picture '${candidate.uri}' for '${coverAssetId}' (${assetsLabel}.${context.authoredAddress?.(assetsLabel, assetsFile, relatedPath) ?? relatedPath}) is unavailable`,
              });
            } else if (status === 'unknown') {
              findings.push({
                layer: 'picture',
                code: 'cover_picture_unverified',
                severity: 'info',
                file: scenesFile,
                path: coverPath,
                pointerLabel: scenesLabel,
                section: 'info',
                related,
                message: `${scenesLabel}.${coverAddress}: cover picture '${candidate.uri}' for '${coverAssetId}' (${assetsLabel}.${context.authoredAddress?.(assetsLabel, assetsFile, relatedPath) ?? relatedPath}) availability is unverified`,
              });
            }
          }
        }
      }

      const sceneMs = toMilliseconds(rawScene.duration_seconds);
      const spEntry = screenplayBySceneRef.get(sceneId);
      if (sceneMs !== null && spEntry && !context?.skipStaticDurationSumCheck) {
        const rawSegments = rows(spEntry.entry.segments).filter(isRecord);
        if (rawSegments.length > 0 && rawSegments.every((seg) => toMilliseconds(seg.duration_seconds) !== null)) {
          let segmentSumMs = 0;
          /** @type {Array<{ file: string, path: string, pointerLabel: string }>} */
          const relatedSegments = [];
          rawSegments.forEach((seg, segIndex) => {
            const segMs = toMilliseconds(seg.duration_seconds) ?? 0;
            segmentSumMs += segMs;
            relatedSegments.push({
              file: screenplayFile,
              path: `scenes[${spEntry.sceneIndex}].segments[${segIndex}].duration_seconds`,
              pointerLabel: screenplayLabel,
            });
          });
          if (segmentSumMs !== sceneMs) {
            findings.push(
              buildDurationSegmentSumMismatchFinding({
                sceneId,
                sceneIndex,
                sceneMs,
                segmentSumMs,
                scenesFile,
                scenesLabel,
                relatedSegments,
              }),
            );
          }
        }
      }
    });
  }

  if (storyworldDoc) {
    rows(storyworldDoc.characters).forEach((rawCharacter, charIndex) => {
      if (!isRecord(rawCharacter) || !isRecord(rawCharacter.arc)) {
        return;
      }
      const charId = asNonEmptyString(rawCharacter.id) ?? `characters[${charIndex}]`;
      const arc = rawCharacter.arc;
      const arcPath = `characters[${charIndex}].arc`;
      const turnRef = asNonEmptyString(arc.turn_event_ref);

      rows(arc.buildup_event_refs).forEach((rawBuildup, buildupIndex) => {
        const buildupPath = `${arcPath}.buildup_event_refs[${buildupIndex}]`;
        checkTypedRef(rawBuildup, 'story_event', storyworldFile, buildupPath, storyworldLabel);
        if (typeof rawBuildup === 'string' && turnRef && rawBuildup === turnRef) {
          findings.push({
            layer: 'storyworld',
            code: 'arc_self_preparation',
            severity: 'error',
            file: storyworldFile,
            path: buildupPath,
            pointerLabel: storyworldLabel,
            section: 'cross',
            message: `Storyworld: character '${charId}' arc buildup_event_refs[${buildupIndex}] names turn_event_ref '${turnRef}'; an event cannot prepare itself`,
          });
        }
      });

      if (arc.turn_event_ref !== undefined) {
        checkTypedRef(arc.turn_event_ref, 'story_event', storyworldFile, `${arcPath}.turn_event_ref`, storyworldLabel);
      }
    });
  }

  if (variantsDoc) {
    /** @type {Map<string, string>} */
    const seenGroupLanguages = new Map();
    rows(variantsDoc.variants).forEach((rawVariant, variantIndex) => {
      if (!isRecord(rawVariant)) {
        return;
      }
      const group = asNonEmptyString(rawVariant.sequence_group);
      const language = asNonEmptyString(rawVariant.language);
      if (!group || !language) {
        return;
      }
      const key = `${group}\u0000${language.toLowerCase()}`;
      const langPath = `variants[${variantIndex}].language`;
      const firstPath = seenGroupLanguages.get(key);
      if (firstPath !== undefined) {
        findings.push({
          layer: 'variant',
          code: 'variant_duplicate_group_language',
          severity: 'error',
          file: variantsFile,
          path: langPath,
          pointerLabel: variantsLabel,
          section: 'cross',
          message: `Variant sequence_group '${group}' declares duplicate language tag '${language}' (conflicts with ${firstPath})`,
        });
      } else {
        seenGroupLanguages.set(key, langPath);
      }
    });
  }

  return findings;
}

/**
 * Extract the scene ID and self-loop-normalized arrival/departure from a visit sequence.
 * Preserves the convention that a taken self-transition counts on departure and creates
 * no extra scoped arrival occurrence on re-entry.
 *
 * @param {readonly any[]} visits
 * @returns {{ scene_id: string, arrival: string | null, departure: string | null, visitNumber: number, entry_segment: string | null, played_segments: readonly string[] | undefined }[]}
 */
export function normalizeVisits(visits) {
  const list = rows(visits);
  /** @type {{ scene_id: string, arrival: string | null, departure: string | null, visitNumber: number, entry_segment: string | null, played_segments: readonly string[] | undefined }[]} */
  const normalized = [];
  for (let index = 0; index < list.length; index += 1) {
    const raw = list[index];
    if (!isRecord(raw)) {
      continue;
    }
    const sceneId = asNonEmptyString(raw.scene_id) ?? asNonEmptyString(raw.scene_ref);
    if (!sceneId) {
      continue;
    }
    const rawArrival = asNonEmptyString(raw.arrival) ?? null;
    const rawDeparture = asNonEmptyString(raw.departure) ?? null;
    const previous = normalized.at(-1);
    const isSelfLoopReentry = previous !== undefined &&
      previous.scene_id === sceneId &&
      rawArrival !== null &&
      previous.departure === rawArrival;
    normalized.push({
      scene_id: sceneId,
      arrival: isSelfLoopReentry ? null : rawArrival,
      departure: rawDeparture,
      visitNumber: normalized.length + 1,
      entry_segment: asNonEmptyString(raw.entry_segment) ?? null,
      played_segments: Array.isArray(raw.played_segments)
        ? raw.played_segments.filter((seg) => typeof seg === 'string' && seg.length > 0)
        : undefined,
    });
  }
  return normalized;
}

/**
 * @param {any} routeContext
 */
function createUnprovenRouteReport(routeContext) {
  const ctx = isRecord(routeContext) ? routeContext : {};
  const scenesFile = asNonEmptyString(ctx.scenesFile) ?? 'orchestration/scenes.yaml';
  const scenesPointerLabel = asNonEmptyString(ctx.scenesPointerLabel) ?? 'orchestration.scenes';
  const graphPath = asNonEmptyString(ctx.graphPath) ?? 'graph';
  const deliveryId = asNonEmptyString(ctx.deliveryId) ?? asNonEmptyString(ctx.pathId) ?? null;
  const reason = asNonEmptyString(ctx.reason) ?? 'route_unproven';
  const acceptedVisits = Array.isArray(ctx.acceptedVisits) ? normalizeVisits(ctx.acceptedVisits) : [];
  /** @type {any[]} */
  const findings = [];
  for (const underlying of rows(ctx.underlyingErrors)) {
    findings.push(underlying);
  }
  findings.push({
    layer: 'graph',
    code: 'wave_route_unproven',
    severity: 'warning',
    file: scenesFile,
    path: graphPath,
    pointerLabel: scenesPointerLabel,
    section: 'warnings',
    ...(deliveryId ? { delivery_id: deliveryId } : {}),
    reason,
    accepted_prefix_length: acceptedVisits.length,
    message: `Graph route${deliveryId ? ` (${deliveryId})` : ''} could not be proven (${reason}; ${acceptedVisits.length} accepted prefix visit(s))`,
  });
  return {
    deliveryId,
    scenesFile,
    scenesPointerLabel,
    graphPath,
    reason,
    acceptedVisits,
    findings,
  };
}

/**
 * Evaluate dramatic promises along a selected delivery sequence or graph path prefix.
 *
 * @param {readonly unknown[] | undefined} promises
 * @param {readonly unknown[] | undefined} visits
 * @param {any} [routeContext]
 */
export function evaluateDramaticPromises(promises, visits, routeContext = {}) {
  const ctx = isRecord(routeContext) ? routeContext : {};
  const scenesFile = asNonEmptyString(ctx.scenesFile) ?? 'orchestration/scenes.yaml';
  const scenesLabel = asNonEmptyString(ctx.scenesPointerLabel) ?? 'orchestration.scenes';
  const basePath = asNonEmptyString(ctx.promisesBasePath) ?? 'dramatic_promises';
  const deliveryId = asNonEmptyString(ctx.deliveryId) ?? asNonEmptyString(ctx.pathId) ?? null;

  const isRouteUnproven = ctx.proven === false || ctx.coverage === 'unproven';
  if (isRouteUnproven) {
    const unproven = createUnprovenRouteReport({
      ...ctx,
      acceptedVisits: ctx.acceptedVisits ?? visits,
    });
    const evaluated = rows(promises).flatMap((rawPromise, index) => {
      if (!isRecord(rawPromise)) {
        return [];
      }
      const id = asNonEmptyString(rawPromise.id);
      if (!id) {
        return [];
      }
      return [{
        id,
        expectation: asNonEmptyString(rawPromise.expectation) ?? null,
        opened_in_scene_ref: asNonEmptyString(rawPromise.opened_in_scene_ref) ?? null,
        closed_in_scene_refs: rows(rawPromise.closed_in_scene_refs).filter((ref) => typeof ref === 'string'),
        status: /** @type {const} */ ('unproven'),
        opener_visit: null,
        closer_visit: null,
        witness_visits: [],
        path: `${basePath}[${index}]`,
      }];
    });
    return {
      coverage: /** @type {const} */ ('partial'),
      proven: false,
      reason: unproven.reason,
      delivery_id: deliveryId,
      accepted_visits: unproven.acceptedVisits,
      promises: evaluated,
      findings: unproven.findings,
    };
  }

  const normalizedVisits = normalizeVisits(visits);
  const isComplete = typeof ctx.complete === 'boolean'
    ? ctx.complete
    : (ctx.coverage !== 'partial' && ctx.coverage !== 'live_prefix');
  const coverage = isComplete ? /** @type {const} */ ('complete') : /** @type {const} */ ('partial');

  /** @type {Set<string> | null} */
  let knownSceneIds = null;
  if (Array.isArray(ctx.scenes)) {
    const counts = indexRecordsById(ctx.scenes);
    knownSceneIds = new Set([...counts.entries()].filter(([, entry]) => entry.count === 1).map(([id]) => id));
  }

  /** @type {any[]} */
  const findings = [];
  /** @type {any[]} */
  const evaluated = [];

  rows(promises).forEach((rawPromise, promiseIndex) => {
    if (!isRecord(rawPromise)) {
      return;
    }
    const id = asNonEmptyString(rawPromise.id);
    if (!id) {
      return;
    }
    const promisePath = `${basePath}[${promiseIndex}]`;
    const opener = asNonEmptyString(rawPromise.opened_in_scene_ref) ?? null;
    const expectation = asNonEmptyString(rawPromise.expectation) ?? null;
    const closerRefs = rows(rawPromise.closed_in_scene_refs).filter((ref) => typeof ref === 'string');

    if (knownSceneIds && (!opener || !knownSceneIds.has(opener) || closerRefs.some((ref) => !knownSceneIds.has(ref)))) {
      return;
    }

    const firstOpenerIdx = opener ? normalizedVisits.findIndex((visit) => visit.scene_id === opener) : -1;
    if (firstOpenerIdx === -1) {
      evaluated.push({
        id,
        expectation,
        opened_in_scene_ref: opener,
        closed_in_scene_refs: closerRefs,
        status: isComplete ? /** @type {const} */ ('not_opened') : /** @type {const} */ ('pending'),
        opener_visit: null,
        closer_visit: null,
        witness_visits: [],
        path: promisePath,
      });
      return;
    }

    const openerVisit = normalizedVisits[firstOpenerIdx].visitNumber;
    if (expectation === 'deliberately_open') {
      evaluated.push({
        id,
        expectation,
        opened_in_scene_ref: opener,
        closed_in_scene_refs: closerRefs,
        status: /** @type {const} */ ('deliberately_open'),
        opener_visit: openerVisit,
        closer_visit: null,
        witness_visits: [openerVisit],
        path: promisePath,
      });
      return;
    }

    const closerSet = new Set(closerRefs);
    let closerIdx = -1;
    for (let visitIdx = firstOpenerIdx + 1; visitIdx < normalizedVisits.length; visitIdx += 1) {
      if (closerSet.has(normalizedVisits[visitIdx].scene_id)) {
        closerIdx = visitIdx;
        break;
      }
    }

    if (closerIdx !== -1) {
      const closerVisit = normalizedVisits[closerIdx].visitNumber;
      evaluated.push({
        id,
        expectation,
        opened_in_scene_ref: opener,
        closed_in_scene_refs: closerRefs,
        status: /** @type {const} */ ('closed'),
        opener_visit: openerVisit,
        closer_visit: closerVisit,
        witness_visits: [openerVisit, closerVisit],
        path: promisePath,
      });
      return;
    }

    if (!isComplete) {
      evaluated.push({
        id,
        expectation,
        opened_in_scene_ref: opener,
        closed_in_scene_refs: closerRefs,
        status: /** @type {const} */ ('pending'),
        opener_visit: openerVisit,
        closer_visit: null,
        witness_visits: [openerVisit],
        path: promisePath,
      });
      return;
    }

    evaluated.push({
      id,
      expectation,
      opened_in_scene_ref: opener,
      closed_in_scene_refs: closerRefs,
      status: /** @type {const} */ ('unclosed'),
      opener_visit: openerVisit,
      closer_visit: null,
      witness_visits: [openerVisit],
      path: promisePath,
    });

    const closerPath = Object.hasOwn(rawPromise, 'closed_in_scene_refs')
      ? `${promisePath}.closed_in_scene_refs`
      : promisePath;
    findings.push({
      layer: 'structure',
      code: 'promise_unclosed',
      severity: 'warning',
      file: scenesFile,
      path: closerPath,
      pointerLabel: scenesLabel,
      section: 'warnings',
      witness_visit: openerVisit,
      ...(deliveryId ? { delivery_id: deliveryId } : {}),
      message: `Dramatic promise ${id} opens at visit ${openerVisit} (${opener}) and never reaches nominated closing scene(s) ${closerRefs.join(', ') || '(none)'}${deliveryId ? ` in ${deliveryId}` : ''}`,
    });
  });

  return {
    coverage,
    proven: true,
    reason: null,
    delivery_id: deliveryId,
    accepted_visits: normalizedVisits,
    promises: evaluated,
    findings,
  };
}

/**
 * Evaluate character transformation arcs (`characters[].arc`) against delivered story visits
 * and story events, respecting `occurs_in`, `on_transitions`, self-loop single departure,
 * witnessed buildup history across revisits, and explicit same-visit `telling_position`.
 *
 * @param {readonly unknown[] | undefined} characters
 * @param {readonly unknown[] | undefined} events
 * @param {readonly unknown[] | undefined} visits
 * @param {any} [routeContext]
 */
export function evaluateCharacterArcs(characters, events, visits, routeContext = {}) {
  const ctx = isRecord(routeContext) ? routeContext : {};
  const storyworldFile = asNonEmptyString(ctx.storyworldFile) ?? 'knowledge/storyworld.yaml';
  const storyworldLabel = asNonEmptyString(ctx.storyworldPointerLabel) ?? 'knowledge.storyworld';
  const deliveryId = asNonEmptyString(ctx.deliveryId) ?? asNonEmptyString(ctx.pathId) ?? null;

  if (ctx.proven === false || ctx.coverage === 'unproven') {
    const unproven = createUnprovenRouteReport({
      ...ctx,
      acceptedVisits: ctx.acceptedVisits ?? visits,
    });
    const arcs = rows(characters).flatMap((rawCharacter, charIndex) => {
      if (!isRecord(rawCharacter) || !isRecord(rawCharacter.arc)) {
        return [];
      }
      const characterId = asNonEmptyString(rawCharacter.id) ?? `characters[${charIndex}]`;
      return [{
        character_id: characterId,
        turn_event_ref: asNonEmptyString(rawCharacter.arc.turn_event_ref) ?? null,
        buildup_event_refs: rows(rawCharacter.arc.buildup_event_refs).filter((ref) => typeof ref === 'string'),
        status: /** @type {const} */ ('unproven'),
        turn_visits: [],
      }];
    });
    return {
      coverage: /** @type {const} */ ('partial'),
      proven: false,
      reason: unproven.reason,
      delivery_id: deliveryId,
      arcs,
      findings: unproven.findings,
    };
  }

  const normalizedVisits = normalizeVisits(visits);
  const isComplete = typeof ctx.complete === 'boolean'
    ? ctx.complete
    : (ctx.coverage !== 'partial' && ctx.coverage !== 'live_prefix');
  const coverage = isComplete ? /** @type {const} */ ('complete') : /** @type {const} */ ('partial');

  const indexedEvents = indexRecordsById(events);
  /** @type {Map<string, Array<{ visitIndex: number, visitNumber: number, sceneId: string, tellingPosition: number | null, offScreen?: boolean }>>} */
  const occurrencesByEvent = new Map();
  /** Untold off-screen events without transitions: on every route, placed only by story time. */
  const unplacedEvents = new Set();

  for (const [eventId, entry] of indexedEvents.entries()) {
    if (entry.count !== 1) {
      continue;
    }
    const eventDoc = entry.firstRecord;
    if (asNonEmptyString(eventDoc.untold) !== undefined) {
      const located = locateEventOnRoute(eventDoc, normalizedVisits);
      if (located === null) {
        unplacedEvents.add(eventId);
        continue;
      }
      occurrencesByEvent.set(eventId, located.map((occ) => ({
        visitIndex: occ.visitIndex,
        visitNumber: occ.visitNumber ?? 0,
        sceneId: occ.sceneId ?? '',
        tellingPosition: null,
        ...(occ.placement === 'off_screen' ? { offScreen: true } : {}),
      })));
      continue;
    }
    const occursIn = asNonEmptyString(eventDoc.occurs_in);
    if (!occursIn) {
      continue;
    }
    const scopedTransitions = rows(eventDoc.on_transitions).filter((item) => typeof item === 'string' && item.length > 0);
    const tellingPosition = Number.isInteger(eventDoc.telling_position) && /** @type {number} */ (eventDoc.telling_position) >= 1
      ? /** @type {number} */ (eventDoc.telling_position)
      : null;

    /** @type {Array<{ visitIndex: number, visitNumber: number, sceneId: string, tellingPosition: number | null }>} */
    const eventOccurrences = [];
    normalizedVisits.forEach((visit, visitIndex) => {
      if (visit.scene_id !== occursIn) {
        return;
      }
      if (scopedTransitions.length > 0) {
        const matchesScoped = scopedTransitions.some((trId) => trId === visit.arrival || trId === visit.departure);
        if (!matchesScoped) {
          return;
        }
      }
      eventOccurrences.push({
        visitIndex,
        visitNumber: visit.visitNumber,
        sceneId: visit.scene_id,
        tellingPosition,
      });
    });
    occurrencesByEvent.set(eventId, eventOccurrences);
  }

  /** @type {any[]} */
  const arcs = [];
  /** @type {any[]} */
  const findings = [];

  rows(characters).forEach((rawCharacter, charIndex) => {
    if (!isRecord(rawCharacter) || !isRecord(rawCharacter.arc)) {
      return;
    }
    const characterId = asNonEmptyString(rawCharacter.id) ?? `characters[${charIndex}]`;
    const arc = rawCharacter.arc;
    const arcPath = `characters[${charIndex}].arc`;
    const turnRef = asNonEmptyString(arc.turn_event_ref) ?? null;
    const rawBuildups = rows(arc.buildup_event_refs).filter((ref) => typeof ref === 'string');

    if (!turnRef || indexedEvents.get(turnRef)?.count !== 1) {
      return;
    }

    if (unplacedEvents.has(turnRef)) {
      arcs.push({
        character_id: characterId,
        turn_event_ref: turnRef,
        buildup_event_refs: rawBuildups,
        status: /** @type {const} */ ('skipped'),
        reason: 'untold_turn_unplaced',
        turn_visits: [],
      });
      return;
    }

    const turnOccurrences = occurrencesByEvent.get(turnRef) ?? [];
    if (turnOccurrences.length === 0) {
      const status = isComplete ? /** @type {const} */ ('unavailable') : /** @type {const} */ ('pending');
      arcs.push({
        character_id: characterId,
        turn_event_ref: turnRef,
        buildup_event_refs: rawBuildups,
        status,
        turn_visits: [],
      });
      if (isComplete) {
        findings.push({
          layer: 'storyworld',
          code: 'arc_turn_unavailable',
          severity: 'info',
          file: storyworldFile,
          path: `${arcPath}.turn_event_ref`,
          pointerLabel: storyworldLabel,
          section: 'info',
          ...(deliveryId ? { delivery_id: deliveryId } : {}),
          message: `Character '${characterId}' arc turn event '${turnRef}' does not occur in the selected delivery${deliveryId ? ` (${deliveryId})` : ''}`,
        });
      }
      return;
    }

    /** @type {Array<{ visit: number, scene_id: string, status: 'prepared' | 'unprepared' | 'order_unproven', unprepared_buildup_refs: string[], order_unproven_buildup_refs: string[] }>} */
    const turnVisits = [];

    for (const turnOcc of turnOccurrences) {
      /** @type {Array<{ index: number, id: string, reason: 'missing' | 'later' }>} */
      const unprepared = [];
      /** @type {Array<{ index: number, id: string }>} */
      const orderUnproven = [];

      rawBuildups.forEach((buildupId, buildupIndex) => {
        if (buildupId === turnRef || indexedEvents.get(buildupId)?.count !== 1) {
          return;
        }
        if (unplacedEvents.has(buildupId)) {
          return;
        }
        const buildupOccs = occurrencesByEvent.get(buildupId) ?? [];
        const hasEarlierVisit = buildupOccs.some((occ) => occ.visitIndex < turnOcc.visitIndex ||
          (occ.visitIndex === turnOcc.visitIndex && turnOcc.offScreen === true && occ.offScreen !== true));
        if (hasEarlierVisit) {
          return;
        }

        const sameVisitOccs = buildupOccs.filter((occ) => occ.visitIndex === turnOcc.visitIndex &&
          occ.offScreen !== true && turnOcc.offScreen !== true);
        if (sameVisitOccs.length > 0) {
          const sameOcc = sameVisitOccs[0];
          if (sameOcc.tellingPosition !== null && turnOcc.tellingPosition !== null) {
            if (sameOcc.tellingPosition < turnOcc.tellingPosition) {
              return;
            }
            if (sameOcc.tellingPosition > turnOcc.tellingPosition) {
              unprepared.push({ index: buildupIndex, id: buildupId, reason: 'later' });
              return;
            }
          }
          orderUnproven.push({ index: buildupIndex, id: buildupId });
          return;
        }

        const hasLaterVisit = buildupOccs.some((occ) => occ.visitIndex >= turnOcc.visitIndex);
        unprepared.push({ index: buildupIndex, id: buildupId, reason: hasLaterVisit ? 'later' : 'missing' });
      });

      const visitStatus = unprepared.length > 0
        ? /** @type {const} */ ('unprepared')
        : (orderUnproven.length > 0 ? /** @type {const} */ ('order_unproven') : /** @type {const} */ ('prepared'));

      turnVisits.push({
        visit: turnOcc.visitNumber,
        scene_id: turnOcc.sceneId,
        status: visitStatus,
        unprepared_buildup_refs: unprepared.map((item) => item.id),
        order_unproven_buildup_refs: orderUnproven.map((item) => item.id),
      });

      if (visitStatus === 'unprepared') {
        for (const item of unprepared) {
          findings.push({
            layer: 'storyworld',
            code: 'arc_turn_unprepared',
            severity: 'warning',
            file: storyworldFile,
            path: `${arcPath}.buildup_event_refs[${item.index}]`,
            pointerLabel: storyworldLabel,
            section: 'warnings',
            witness_visit: turnOcc.visitNumber,
            ...(deliveryId ? { delivery_id: deliveryId } : {}),
            message: `Character '${characterId}' turn event '${turnRef}' at visit ${turnOcc.visitNumber} (${turnOcc.sceneId}) lacks an earlier witnessed occurrence of buildup event '${item.id}'${deliveryId ? ` in ${deliveryId}` : ''}`,
          });
        }
      } else if (visitStatus === 'order_unproven') {
        for (const item of orderUnproven) {
          findings.push({
            layer: 'storyworld',
            code: 'arc_order_unproven',
            severity: 'warning',
            file: storyworldFile,
            path: `${arcPath}.buildup_event_refs[${item.index}]`,
            pointerLabel: storyworldLabel,
            section: 'warnings',
            witness_visit: turnOcc.visitNumber,
            ...(deliveryId ? { delivery_id: deliveryId } : {}),
            message: `Character '${characterId}' buildup event '${item.id}' and turn event '${turnRef}' share visit ${turnOcc.visitNumber} (${turnOcc.sceneId}) without explicit telling_position order`,
          });
        }
      }
    }

    const overallStatus = turnVisits.some((entry) => entry.status === 'unprepared')
      ? /** @type {const} */ ('unprepared')
      : (turnVisits.some((entry) => entry.status === 'order_unproven')
        ? /** @type {const} */ ('order_unproven')
        : /** @type {const} */ ('prepared'));

    arcs.push({
      character_id: characterId,
      turn_event_ref: turnRef,
      buildup_event_refs: rawBuildups,
      status: overallStatus,
      turn_visits: turnVisits,
    });
  });

  return {
    coverage,
    proven: true,
    reason: null,
    delivery_id: deliveryId,
    arcs,
    findings,
  };
}

/**
 * Intersect authored plot threads (in author declaration order) with delivered visits
 * in delivery order, preserving repetitions and omitting threads with zero delivered visits.
 *
 * @param {readonly unknown[] | undefined} plotThreads
 * @param {readonly unknown[] | undefined} visits
 */
export function projectPlotThreads(plotThreads, visits) {
  const normalizedVisits = normalizeVisits(visits);
  /** @type {Array<{ id: string, label: string, scene_refs: string[], scene_ids: string[], visits: Array<{ visit: number, scene_id: string }> }>} */
  const displayed = [];

  for (const rawThread of rows(plotThreads)) {
    if (!isRecord(rawThread)) {
      continue;
    }
    const id = asNonEmptyString(rawThread.id);
    const label = asNonEmptyString(rawThread.label) ?? id;
    if (!id || !label) {
      continue;
    }
    const sceneRefs = rows(rawThread.scene_refs)
      .filter((ref) => typeof ref === 'string' && ref.length > 0)
      .map((ref) => String(ref));
    const memberSet = new Set(sceneRefs);
    /** @type {Array<{ visit: number, scene_id: string }>} */
    const matchedVisits = [];
    for (const visit of normalizedVisits) {
      if (memberSet.has(visit.scene_id)) {
        matchedVisits.push({ visit: visit.visitNumber, scene_id: visit.scene_id });
      }
    }
    if (matchedVisits.length === 0) {
      continue;
    }
    displayed.push({
      id,
      label,
      scene_refs: sceneRefs,
      scene_ids: matchedVisits.map((entry) => entry.scene_id),
      visits: matchedVisits,
    });
  }

  return displayed;
}

/**
 * Project authored tension levels across delivered visits in visit order, preserving
 * repeated visits and `null` gaps whenever `tension_level` is absent.
 *
 * @param {readonly unknown[] | undefined} scenes
 * @param {readonly unknown[] | undefined} visits
 */
export function projectSceneTension(scenes, visits) {
  const indexedScenes = indexRecordsById(scenes);
  const normalizedVisits = normalizeVisits(visits);

  return normalizedVisits.map((visit) => {
    const sceneRecord = indexedScenes.get(visit.scene_id)?.firstRecord;
    const rawLevel = sceneRecord?.tension_level;
    const isValidLevel = typeof rawLevel === 'number' &&
      Number.isInteger(rawLevel) &&
      rawLevel >= 1 &&
      rawLevel <= 5;
    const level = isValidLevel ? /** @type {1 | 2 | 3 | 4 | 5} */ (rawLevel) : null;
    const label = level !== null ? TENSION_LEVEL_LABELS[level] : null;
    return {
      visit: visit.visitNumber,
      scene_id: visit.scene_id,
      tension_level: level,
      label,
    };
  });
}

/**
 * @param {unknown} value
 * @returns {string | number | undefined}
 */
function asModelRevision(value) {
  return typeof value === 'string' || typeof value === 'number' ? value : undefined;
}

/**
 * Determine whether an asynchronous media metadata callback still matches the active playback
 * state (never allowing stale callbacks after seek, edit, delivery switch, or revisit to mutate state).
 *
 * @param {{ modelRevision?: string | number, deliveryId?: string, unitId?: string, visit?: number } | undefined} callbackContext
 * @param {{ modelRevision?: string | number, deliveryId?: string, unitId?: string, visit?: number } | undefined} activeContext
 * @returns {boolean}
 */
export function isPlaybackMediaCallbackCurrent(callbackContext, activeContext) {
  if (!isRecord(callbackContext) || !isRecord(activeContext)) {
    return true;
  }
  if (callbackContext.modelRevision !== undefined && activeContext.modelRevision !== undefined &&
      callbackContext.modelRevision !== activeContext.modelRevision) {
    return false;
  }
  if (callbackContext.deliveryId !== undefined && activeContext.deliveryId !== undefined &&
      callbackContext.deliveryId !== activeContext.deliveryId) {
    return false;
  }
  if (callbackContext.unitId !== undefined && activeContext.unitId !== undefined &&
      callbackContext.unitId !== activeContext.unitId) {
    return false;
  }
  if (callbackContext.visit !== undefined && activeContext.visit !== undefined &&
      callbackContext.visit !== activeContext.visit) {
    return false;
  }
  return true;
}

/**
 * Evaluate full-scene and partial-visit playback timing clocks in integer milliseconds, plus
 * optional bound video agreement (`<= 50 ms` tolerance, invalid range, and unverified status).
 *
 * @param {readonly unknown[] | undefined} scenes
 * @param {readonly unknown[] | undefined} screenplayScenes
 * @param {readonly unknown[] | undefined} visits
 * @param {any} [mediaEvidence]
 */
export function evaluatePlaybackTiming(scenes, screenplayScenes, visits, mediaEvidence) {
  const evidenceObject = isRecord(mediaEvidence) ? mediaEvidence : {};
  const scenesFile = asNonEmptyString(evidenceObject.scenesFile) ?? 'orchestration/scenes.yaml';
  const scenesLabel = asNonEmptyString(evidenceObject.scenesPointerLabel) ?? 'orchestration.scenes';
  const screenplayFile = asNonEmptyString(evidenceObject.screenplayFile) ?? 'orchestration/screenplay.yaml';
  const screenplayLabel = asNonEmptyString(evidenceObject.screenplayPointerLabel) ?? 'orchestration.screenplay';
  const activeRevision = asModelRevision(evidenceObject.modelRevision);
  const activeDeliveryId = asNonEmptyString(evidenceObject.deliveryId);
  const rawBindings = Array.isArray(mediaEvidence)
    ? mediaEvidence
    : rows(evidenceObject.bindings);

  const indexedScenes = indexRecordsById(scenes);
  /** @type {Map<string, { sceneIndex: number, segments: Array<{ id: string, index: number, duration_ms: number | null }> }>} */
  const screenplayByScene = new Map();
  rows(screenplayScenes).forEach((rawSpScene, spIndex) => {
    if (!isRecord(rawSpScene)) {
      return;
    }
    const sceneRef = asNonEmptyString(rawSpScene.scene_ref);
    if (!sceneRef || screenplayByScene.has(sceneRef)) {
      return;
    }
    /** @type {Array<{ id: string, index: number, duration_ms: number | null }>} */
    const segments = [];
    rows(rawSpScene.segments).forEach((rawSeg, segIndex) => {
      if (!isRecord(rawSeg)) {
        return;
      }
      const segId = asNonEmptyString(rawSeg.id);
      if (!segId) {
        return;
      }
      segments.push({
        id: segId,
        index: segIndex,
        duration_ms: toMilliseconds(rawSeg.duration_seconds),
      });
    });
    screenplayByScene.set(sceneRef, { sceneIndex: spIndex, segments });
  });

  const normalizedVisits = normalizeVisits(visits);
  /** @type {any[]} */
  const visitTimings = [];
  /** @type {any[]} */
  const findings = [];
  /** @type {Set<string>} */
  const emittedFindingKeys = new Set();

  /**
   * @param {string} key
   * @param {any} finding
   */
  const pushUniqueFinding = (key, finding) => {
    if (emittedFindingKeys.has(key)) {
      return;
    }
    emittedFindingKeys.add(key);
    findings.push(finding);
  };

  /**
   * @param {'scene' | 'segment'} unitKind
   * @param {string} unitId
   * @param {number} authoredMs
   * @param {number} visitNumber
   * @param {{ file: string, path: string, pointerLabel: string }} unitLocation
   * @returns {'verified' | 'unverified' | 'mismatch' | 'invalid_range' | 'not_applicable'}
   */
  const evaluateUnitVideoAgreement = (unitKind, unitId, authoredMs, visitNumber, unitLocation) => {
    const candidates = rawBindings.filter((rawBinding) => {
      if (!isRecord(rawBinding)) {
        return false;
      }
      const bindingRevision = asModelRevision(rawBinding.modelRevision);
      if (!isPlaybackMediaCallbackCurrent(
        {
          modelRevision: bindingRevision,
          deliveryId: asNonEmptyString(rawBinding.deliveryId),
          visit: typeof rawBinding.visit === 'number' ? rawBinding.visit : undefined,
        },
        {
          modelRevision: activeRevision,
          deliveryId: activeDeliveryId,
          visit: visitNumber,
        },
      )) {
        return false;
      }
      const bindingKind = asNonEmptyString(rawBinding.bindingKind);
      if (bindingKind && UNRELATED_MEDIA_KINDS.has(bindingKind)) {
        return false;
      }
      const explicitKind = asNonEmptyString(rawBinding.unitKind);
      const bindingUnitId = asNonEmptyString(rawBinding.unitId)
        ?? (unitKind === 'segment' ? asNonEmptyString(rawBinding.segmentId) : asNonEmptyString(rawBinding.sceneId));
      if (!bindingUnitId || bindingUnitId !== unitId) {
        return false;
      }
      if (explicitKind && explicitKind !== unitKind) {
        return false;
      }
      return true;
    });

    if (candidates.length === 0) {
      return 'not_applicable';
    }

    const dedupePrefix = `${unitLocation.file}:${unitLocation.path}:${visitNumber}`;
    if (candidates.length > 1 || candidates.some((candidate) => isRecord(candidate) && candidate.ambiguous === true)) {
      pushUniqueFinding(`${dedupePrefix}:duration_video_unverified`, {
        layer: 'timing',
        code: 'duration_video_unverified',
        severity: 'warning',
        file: unitLocation.file,
        path: unitLocation.path,
        pointerLabel: unitLocation.pointerLabel,
        section: 'warnings',
        witness_visit: visitNumber,
        message: `${unitLocation.pointerLabel}.${unitLocation.path}: video agreement for ${unitId} could not be verified due to ambiguous time-bearing bindings`,
      });
      return 'unverified';
    }

    const binding = /** @type {Record<string, unknown>} */ (candidates[0]);
    const bindingKind = asNonEmptyString(binding.bindingKind);
    const sourceFile = asNonEmptyString(binding.sourceFile) ?? asNonEmptyString(binding.assetId) ?? 'media';
    const related = [{
      file: sourceFile,
      path: asNonEmptyString(binding.sourcePath) ?? 'media.source',
      ...(asNonEmptyString(binding.assetId) ? { assetId: asNonEmptyString(binding.assetId) } : {}),
    }];

    const hasRange = Object.hasOwn(binding, 'in_ms') || Object.hasOwn(binding, 'out_ms') || bindingKind === 'range';
    if (hasRange) {
      const inMs = binding.in_ms;
      const outMs = binding.out_ms;
      const sourceDurationMs = binding.source_duration_ms;
      const endpointsFinite = typeof inMs === 'number' && Number.isFinite(inMs) &&
        typeof outMs === 'number' && Number.isFinite(outMs);
      const validSpan = endpointsFinite && inMs >= 0 && outMs > inMs;
      const knownSourceDuration = typeof sourceDurationMs === 'number' && Number.isFinite(sourceDurationMs);
      const withinBounds = !knownSourceDuration || (endpointsFinite && outMs <= sourceDurationMs);

      if (!validSpan || !withinBounds) {
        pushUniqueFinding(`${dedupePrefix}:duration_video_range_invalid`, {
          layer: 'timing',
          code: 'duration_video_range_invalid',
          severity: 'error',
          file: unitLocation.file,
          path: unitLocation.path,
          pointerLabel: unitLocation.pointerLabel,
          section: 'cross',
          witness_visit: visitNumber,
          related,
          message: `${unitLocation.pointerLabel}.${unitLocation.path}: bound video range [${String(inMs)}, ${String(outMs)}) for ${unitId} at ${sourceFile} is invalid`,
        });
        return 'invalid_range';
      }

      const rangeDurationMs = /** @type {number} */ (outMs) - /** @type {number} */ (inMs);
      if (Math.abs(authoredMs - rangeDurationMs) > VIDEO_TOLERANCE_MS) {
        pushUniqueFinding(`${dedupePrefix}:duration_video_mismatch`, {
          layer: 'timing',
          code: 'duration_video_mismatch',
          severity: 'error',
          file: unitLocation.file,
          path: unitLocation.path,
          pointerLabel: unitLocation.pointerLabel,
          section: 'cross',
          witness_visit: visitNumber,
          related,
          message: `${unitLocation.pointerLabel}.${unitLocation.path}: authored ${unitId} duration ${authoredMs} ms differs from bound video range ${rangeDurationMs} ms by more than ${VIDEO_TOLERANCE_MS} ms`,
        });
        return 'mismatch';
      }

      if (!knownSourceDuration || binding.unavailable === true || binding.verified === false) {
        pushUniqueFinding(`${dedupePrefix}:duration_video_unverified`, {
          layer: 'timing',
          code: 'duration_video_unverified',
          severity: 'warning',
          file: unitLocation.file,
          path: unitLocation.path,
          pointerLabel: unitLocation.pointerLabel,
          section: 'warnings',
          witness_visit: visitNumber,
          related,
          message: `${unitLocation.pointerLabel}.${unitLocation.path}: range containment for ${unitId} in ${sourceFile} is unverified`,
        });
        return 'unverified';
      }
      return 'verified';
    }

    const isWholeClip = binding.whole_clip === true || bindingKind === 'whole_clip';
    const sourceDurationMs = binding.source_duration_ms;
    if (!isWholeClip || binding.unavailable === true || binding.verified === false ||
        typeof sourceDurationMs !== 'number' || !Number.isFinite(sourceDurationMs)) {
      pushUniqueFinding(`${dedupePrefix}:duration_video_unverified`, {
        layer: 'timing',
        code: 'duration_video_unverified',
        severity: 'warning',
        file: unitLocation.file,
        path: unitLocation.path,
        pointerLabel: unitLocation.pointerLabel,
        section: 'warnings',
        witness_visit: visitNumber,
        related,
        message: `${unitLocation.pointerLabel}.${unitLocation.path}: bound video metadata for ${unitId} (${sourceFile}) is unverified`,
      });
      return 'unverified';
    }

    if (Math.abs(authoredMs - sourceDurationMs) > VIDEO_TOLERANCE_MS) {
      pushUniqueFinding(`${dedupePrefix}:duration_video_mismatch`, {
        layer: 'timing',
        code: 'duration_video_mismatch',
        severity: 'error',
        file: unitLocation.file,
        path: unitLocation.path,
        pointerLabel: unitLocation.pointerLabel,
        section: 'cross',
        witness_visit: visitNumber,
        related,
        message: `${unitLocation.pointerLabel}.${unitLocation.path}: authored ${unitId} duration ${authoredMs} ms differs from whole video ${sourceDurationMs} ms by more than ${VIDEO_TOLERANCE_MS} ms`,
      });
      return 'mismatch';
    }
    return 'verified';
  };

  let knownMsTotal = 0;
  let allVisitsComplete = true;
  let hasAuthoredTiming = false;

  for (const visit of normalizedVisits) {
    const indexedScene = indexedScenes.get(visit.scene_id);
    const sceneRecord = indexedScene?.firstRecord;
    const sceneIndex = indexedScene?.firstIndex ?? 0;
    const authoredSceneMs = toMilliseconds(sceneRecord?.duration_seconds);
    const screenplayScene = screenplayByScene.get(visit.scene_id);
    const declaredSegments = screenplayScene?.segments ?? [];
    const segmentById = new Map(declaredSegments.map((seg) => [seg.id, seg]));

    const hasScreenplaySegments = declaredSegments.length > 0;
    const explicitPlayed = visit.played_segments;
    const isPartialVisit = hasScreenplaySegments && explicitPlayed !== undefined && (
      explicitPlayed.length !== declaredSegments.length ||
      explicitPlayed.some((segId, idx) => segId !== declaredSegments[idx].id)
    );

    const playedSegments = isPartialVisit
      ? (explicitPlayed ?? []).flatMap((segId) => {
          const seg = segmentById.get(segId);
          return seg ? [seg] : [];
        })
      : declaredSegments;

    if (isPartialVisit) {
      let visitKnownMs = 0;
      let visitComplete = playedSegments.length > 0;
      const segmentClocks = playedSegments.map((seg) => {
        if (seg.duration_ms !== null) {
          hasAuthoredTiming = true;
          visitKnownMs += seg.duration_ms;
          const agreement = evaluateUnitVideoAgreement('segment', seg.id, seg.duration_ms, visit.visitNumber, {
            file: screenplayFile,
            path: `scenes[${screenplayScene.sceneIndex}].segments[${seg.index}].duration_seconds`,
            pointerLabel: screenplayLabel,
          });
          return {
            id: seg.id,
            duration_ms: seg.duration_ms,
            manual: false,
            video_agreement: agreement,
          };
        }
        visitComplete = false;
        return {
          id: seg.id,
          duration_ms: null,
          manual: true,
          video_agreement: /** @type {const} */ ('not_applicable'),
        };
      });
      if (!visitComplete) {
        allVisitsComplete = false;
      }
      knownMsTotal += visitKnownMs;
      visitTimings.push({
        visit: visit.visitNumber,
        scene_id: visit.scene_id,
        partial: true,
        mode: visitComplete ? /** @type {const} */ ('segments') : (visitKnownMs > 0 ? /** @type {const} */ ('mixed_segments') : /** @type {const} */ ('manual')),
        known_ms: visitKnownMs,
        complete: visitComplete,
        duration_ms: visitComplete ? visitKnownMs : null,
        derived_boundaries: visitComplete,
        video_agreement: /** @type {const} */ ('not_applicable'),
        segments: segmentClocks,
      });
      continue;
    }

    if (hasScreenplaySegments) {
      const allSegmentsTimed = declaredSegments.every((seg) => seg.duration_ms !== null);
      if (allSegmentsTimed) {
        hasAuthoredTiming = true;
        let segmentSumMs = 0;
        /** @type {Array<{ file: string, path: string, pointerLabel: string }>} */
        const relatedSegments = [];
        for (const seg of declaredSegments) {
          segmentSumMs += /** @type {number} */ (seg.duration_ms);
          relatedSegments.push({
            file: screenplayFile,
            path: `scenes[${screenplayScene.sceneIndex}].segments[${seg.index}].duration_seconds`,
            pointerLabel: screenplayLabel,
          });
        }
        if (authoredSceneMs !== null && segmentSumMs !== authoredSceneMs) {
          pushUniqueFinding(
            `visit:${visit.visitNumber}:scene:${visit.scene_id}:duration_segment_sum_mismatch`,
            buildDurationSegmentSumMismatchFinding({
              sceneId: visit.scene_id,
              sceneIndex,
              sceneMs: authoredSceneMs,
              segmentSumMs,
              scenesFile,
              scenesLabel,
              relatedSegments,
              witnessVisit: visit.visitNumber,
            }),
          );
          allVisitsComplete = false;
          visitTimings.push({
            visit: visit.visitNumber,
            scene_id: visit.scene_id,
            partial: false,
            mode: /** @type {const} */ ('conflict'),
            known_ms: 0,
            complete: false,
            duration_ms: null,
            derived_boundaries: false,
            video_agreement: /** @type {const} */ ('not_applicable'),
            segments: declaredSegments.map((seg) => ({
              id: seg.id,
              duration_ms: null,
              manual: true,
              video_agreement: /** @type {const} */ ('not_applicable'),
            })),
          });
          continue;
        }
        const visitMs = segmentSumMs;
        const segmentClocks = declaredSegments.map((seg) => {
          const segMs = /** @type {number} */ (seg.duration_ms);
          const agreement = evaluateUnitVideoAgreement('segment', seg.id, segMs, visit.visitNumber, {
            file: screenplayFile,
            path: `scenes[${screenplayScene.sceneIndex}].segments[${seg.index}].duration_seconds`,
            pointerLabel: screenplayLabel,
          });
          return {
            id: seg.id,
            duration_ms: segMs,
            manual: false,
            video_agreement: agreement,
          };
        });
        const scenePath = authoredSceneMs !== null ? `scenes[${sceneIndex}].duration_seconds` : `scenes[${sceneIndex}]`;
        const sceneAgreement = evaluateUnitVideoAgreement('scene', visit.scene_id, visitMs, visit.visitNumber, {
          file: scenesFile,
          path: scenePath,
          pointerLabel: scenesLabel,
        });
        knownMsTotal += visitMs;
        visitTimings.push({
          visit: visit.visitNumber,
          scene_id: visit.scene_id,
          partial: false,
          mode: /** @type {const} */ ('segments'),
          known_ms: visitMs,
          complete: true,
          duration_ms: visitMs,
          derived_boundaries: true,
          video_agreement: sceneAgreement,
          segments: segmentClocks,
        });
        continue;
      }

      if (authoredSceneMs !== null) {
        hasAuthoredTiming = true;
        const segmentClocks = declaredSegments.map((seg) => {
          if (seg.duration_ms !== null) {
            const agreement = evaluateUnitVideoAgreement('segment', seg.id, seg.duration_ms, visit.visitNumber, {
              file: screenplayFile,
              path: `scenes[${screenplayScene.sceneIndex}].segments[${seg.index}].duration_seconds`,
              pointerLabel: screenplayLabel,
            });
            return {
              id: seg.id,
              duration_ms: seg.duration_ms,
              manual: false,
              video_agreement: agreement,
            };
          }
          return {
            id: seg.id,
            duration_ms: null,
            manual: true,
            video_agreement: /** @type {const} */ ('not_applicable'),
          };
        });
        const sceneAgreement = evaluateUnitVideoAgreement('scene', visit.scene_id, authoredSceneMs, visit.visitNumber, {
          file: scenesFile,
          path: `scenes[${sceneIndex}].duration_seconds`,
          pointerLabel: scenesLabel,
        });
        knownMsTotal += authoredSceneMs;
        visitTimings.push({
          visit: visit.visitNumber,
          scene_id: visit.scene_id,
          partial: false,
          mode: /** @type {const} */ ('aggregate_scene'),
          known_ms: authoredSceneMs,
          complete: true,
          duration_ms: authoredSceneMs,
          derived_boundaries: false,
          video_agreement: sceneAgreement,
          segments: segmentClocks,
        });
        continue;
      }

      let visitKnownMs = 0;
      const segmentClocks = declaredSegments.map((seg) => {
        if (seg.duration_ms !== null) {
          hasAuthoredTiming = true;
          visitKnownMs += seg.duration_ms;
          const agreement = evaluateUnitVideoAgreement('segment', seg.id, seg.duration_ms, visit.visitNumber, {
            file: screenplayFile,
            path: `scenes[${screenplayScene.sceneIndex}].segments[${seg.index}].duration_seconds`,
            pointerLabel: screenplayLabel,
          });
          return {
            id: seg.id,
            duration_ms: seg.duration_ms,
            manual: false,
            video_agreement: agreement,
          };
        }
        return {
          id: seg.id,
          duration_ms: null,
          manual: true,
          video_agreement: /** @type {const} */ ('not_applicable'),
        };
      });
      allVisitsComplete = false;
      knownMsTotal += visitKnownMs;
      visitTimings.push({
        visit: visit.visitNumber,
        scene_id: visit.scene_id,
        partial: false,
        mode: visitKnownMs > 0 ? /** @type {const} */ ('mixed_segments') : /** @type {const} */ ('manual'),
        known_ms: visitKnownMs,
        complete: false,
        duration_ms: null,
        derived_boundaries: false,
        video_agreement: /** @type {const} */ ('not_applicable'),
        segments: segmentClocks,
      });
      continue;
    }

    if (authoredSceneMs !== null) {
      hasAuthoredTiming = true;
      const sceneAgreement = evaluateUnitVideoAgreement('scene', visit.scene_id, authoredSceneMs, visit.visitNumber, {
        file: scenesFile,
        path: `scenes[${sceneIndex}].duration_seconds`,
        pointerLabel: scenesLabel,
      });
      knownMsTotal += authoredSceneMs;
      visitTimings.push({
        visit: visit.visitNumber,
        scene_id: visit.scene_id,
        partial: false,
        mode: /** @type {const} */ ('scene'),
        known_ms: authoredSceneMs,
        complete: true,
        duration_ms: authoredSceneMs,
        derived_boundaries: true,
        video_agreement: sceneAgreement,
        segments: [],
      });
    } else {
      allVisitsComplete = false;
      visitTimings.push({
        visit: visit.visitNumber,
        scene_id: visit.scene_id,
        partial: false,
        mode: /** @type {const} */ ('manual'),
        known_ms: 0,
        complete: false,
        duration_ms: null,
        derived_boundaries: false,
        video_agreement: /** @type {const} */ ('not_applicable'),
        segments: [],
      });
    }
  }

  const complete = normalizedVisits.length > 0 && hasAuthoredTiming && allVisitsComplete;
  return {
    has_authored_timing: hasAuthoredTiming,
    known_ms: knownMsTotal,
    complete,
    total_ms: complete ? knownMsTotal : null,
    visits: visitTimings,
    findings,
  };
}

/**
 * Resolve one localized scalar text field (`title`, legacy `idea`/`summary`, or any approved
 * record-overlay scalar path including dotted paths such as `arc.start_state` or `media.alt`)
 * independently without modifying canonical or script documents:
 * localized value -> canonical value -> absent.
 *
 * @param {string} targetId
 * @param {string} field
 * @param {unknown} canonicalValue
 * @param {Record<string, unknown> | undefined} scriptDoc
 * @param {{ scriptLanguage?: string, scriptFile?: string, authoringLanguage?: string, canonicalFile?: string, canonicalPath?: string }} [options]
 * @returns {{ value: string | null, source: 'script' | 'canonical' | 'absent', language: string | null, file: string | null, path: string | null }}
 */
export function resolveLocalizedRecordField(targetId, field, canonicalValue, scriptDoc, options = {}) {
  const scriptBody = isRecord(scriptDoc?.script) ? scriptDoc.script : undefined;
  const voice = isRecord(scriptDoc?.voice) ? scriptDoc.voice : undefined;
  const scriptLanguage = asNonEmptyString(voice?.language) ?? asNonEmptyString(options.scriptLanguage) ?? null;
  const scriptFile = asNonEmptyString(options.scriptFile) ?? null;
  const authoringLanguage = asNonEmptyString(options.authoringLanguage) ?? null;
  const canonicalFile = asNonEmptyString(options.canonicalFile) ?? null;
  const canonicalPath = asNonEmptyString(options.canonicalPath) ?? null;

  if (field === 'title') {
    const entries = rows(scriptBody?.record_titles);
    for (let index = 0; index < entries.length; index += 1) {
      const entry = entries[index];
      if (isRecord(entry) && entry.target_ref === targetId && isNonBlank(entry.title)) {
        return {
          value: entry.title,
          source: 'script',
          language: scriptLanguage,
          file: scriptFile,
          path: `script.record_titles[${index}].title`,
        };
      }
    }
  } else {
    const targetKind = recordOverlayKind(targetId);
    const spec = getOverlayFieldSpec(targetKind, field);
    if (spec && spec.branch === 'record_overlays' && spec.shape === 'text') {
      const entries = rows(scriptBody?.record_overlays);
      for (let index = 0; index < entries.length; index += 1) {
        const entry = entries[index];
        if (isRecord(entry) && entry.target_ref === targetId) {
          const localizedValue = readOverlayFieldValue(entry, field);
          if (isNonBlank(localizedValue)) {
            return {
              value: localizedValue,
              source: 'script',
              language: scriptLanguage,
              file: scriptFile,
              path: `script.record_overlays[${index}].${field}`,
            };
          }
        }
      }
    }
  }

  if (isNonBlank(canonicalValue)) {
    return {
      value: canonicalValue,
      source: 'canonical',
      language: authoringLanguage,
      file: canonicalFile,
      path: canonicalPath,
    };
  }

  return {
    value: null,
    source: 'absent',
    language: null,
    file: null,
    path: null,
  };
}

/**
 * Resolve one localized whole-list field (`traits`, `stated_goals`, `hidden_goals`,
 * `counterpoints`, `scope_conditions`, or `misconceptions`). A non-empty translated list replaces
 * the canonical list as one unit and carries one language (including shorter or longer lists).
 *
 * @param {string} targetId
 * @param {string} field
 * @param {unknown} canonicalValue
 * @param {Record<string, unknown> | undefined} scriptDoc
 * @param {{ scriptLanguage?: string, scriptFile?: string, authoringLanguage?: string, canonicalFile?: string, canonicalPath?: string }} [options]
 * @returns {{ value: string[] | null, source: 'script' | 'canonical' | 'absent', language: string | null, file: string | null, path: string | null }}
 */
export function resolveLocalizedRecordList(targetId, field, canonicalValue, scriptDoc, options = {}) {
  const scriptBody = isRecord(scriptDoc?.script) ? scriptDoc.script : undefined;
  const voice = isRecord(scriptDoc?.voice) ? scriptDoc.voice : undefined;
  const scriptLanguage = asNonEmptyString(voice?.language) ?? asNonEmptyString(options.scriptLanguage) ?? null;
  const scriptFile = asNonEmptyString(options.scriptFile) ?? null;
  const authoringLanguage = asNonEmptyString(options.authoringLanguage) ?? null;
  const canonicalFile = asNonEmptyString(options.canonicalFile) ?? null;
  const canonicalPath = asNonEmptyString(options.canonicalPath) ?? null;

  const targetKind = recordOverlayKind(targetId);
  const spec = getOverlayFieldSpec(targetKind, field);
  if (spec && spec.branch === 'record_overlays' && spec.shape === 'list') {
    const entries = rows(scriptBody?.record_overlays);
    for (let index = 0; index < entries.length; index += 1) {
      const entry = entries[index];
      if (!isRecord(entry) || entry.target_ref !== targetId) {
        continue;
      }
      const rawList = entry[field];
      if (Array.isArray(rawList) && rawList.length > 0 && rawList.every((item) => isNonBlank(item))) {
        return {
          value: /** @type {string[]} */ ([...rawList]),
          source: 'script',
          language: scriptLanguage,
          file: scriptFile,
          path: `script.record_overlays[${index}].${field}`,
        };
      }
    }
  }

  if (Array.isArray(canonicalValue)) {
    const canonicalItems = canonicalValue.filter((item) => isNonBlank(item));
    if (canonicalItems.length > 0) {
      return {
        value: /** @type {string[]} */ (canonicalItems),
        source: 'canonical',
        language: authoringLanguage,
        file: canonicalFile,
        path: canonicalPath,
      };
    }
  }

  return {
    value: null,
    source: 'absent',
    language: null,
    file: null,
    path: null,
  };
}

/**
 * Resolve one nested keyed item's note (`appearances[].note` on `CHR###` or
 * `object_effects[].note` on `EVT###`) within the selected record. Requires an unambiguous
 * 1-to-1 selector match; competing overlay items never silently overwrite one another.
 *
 * @param {string} targetId
 * @param {'appearances[].note' | 'object_effects[].note'} field
 * @param {readonly unknown[] | undefined} canonicalItems
 * @param {number} itemIndex
 * @param {Record<string, unknown> | undefined} scriptDoc
 * @param {{ scriptLanguage?: string, scriptFile?: string, authoringLanguage?: string, canonicalFile?: string, canonicalPath?: string, canonicalRecordPath?: string }} [options]
 * @returns {{ value: string | null, source: 'script' | 'canonical' | 'absent', language: string | null, file: string | null, path: string | null }}
 */
export function resolveLocalizedNestedNote(targetId, field, canonicalItems, itemIndex, scriptDoc, options = {}) {
  const scriptBody = isRecord(scriptDoc?.script) ? scriptDoc.script : undefined;
  const voice = isRecord(scriptDoc?.voice) ? scriptDoc.voice : undefined;
  const scriptLanguage = asNonEmptyString(voice?.language) ?? asNonEmptyString(options.scriptLanguage) ?? null;
  const scriptFile = asNonEmptyString(options.scriptFile) ?? null;
  const authoringLanguage = asNonEmptyString(options.authoringLanguage) ?? null;
  const canonicalFile = asNonEmptyString(options.canonicalFile) ?? null;
  const canonicalPath = asNonEmptyString(options.canonicalPath) ?? null;
  const canonicalRecordPath = asNonEmptyString(options.canonicalRecordPath) ?? null;

  const targetKind = recordOverlayKind(targetId);
  const spec = getOverlayFieldSpec(targetKind, field);
  const list = Array.isArray(canonicalItems) ? canonicalItems : [];
  const canonicalItem = isRecord(list[itemIndex]) ? list[itemIndex] : undefined;

  if (
    spec &&
    spec.branch === 'record_overlays' &&
    spec.shape === 'nested' &&
    spec.containerPath &&
    spec.itemField &&
    canonicalItem !== undefined
  ) {
    const entries = rows(scriptBody?.record_overlays);
    /** @type {Array<{ overlayIndex: number, itemIndex: number, note: string }>} */
    const matchedNotes = [];
    for (let overlayIndex = 0; overlayIndex < entries.length; overlayIndex += 1) {
      const entry = entries[overlayIndex];
      if (!isRecord(entry) || entry.target_ref !== targetId) {
        continue;
      }
      const rawOverlayItems = entry[spec.containerPath];
      const overlayItems = Array.isArray(rawOverlayItems) ? rawOverlayItems : [];
      for (let overlayItemIndex = 0; overlayItemIndex < overlayItems.length; overlayItemIndex += 1) {
        const overlayItem = overlayItems[overlayItemIndex];
        if (!isRecord(overlayItem)) {
          continue;
        }
        const matches = matchNestedOverlayItem(spec, list, overlayItem);
        if (matches.length === 1 && matches[0] === itemIndex) {
          const note = overlayItem[spec.itemField];
          if (isNonBlank(note)) {
            matchedNotes.push({ overlayIndex, itemIndex: overlayItemIndex, note });
          }
        }
      }
    }

    if (matchedNotes.length === 1) {
      const winner = matchedNotes[0];
      return {
        value: winner.note,
        source: 'script',
        language: scriptLanguage,
        file: scriptFile,
        path: `script.record_overlays[${winner.overlayIndex}].${spec.containerPath}[${winner.itemIndex}].${spec.itemField}`,
      };
    }
  }

  const resolvedCanonicalPath =
    canonicalPath ??
    (canonicalRecordPath && spec?.containerPath && spec?.itemField
      ? `${canonicalRecordPath}.${spec.containerPath}[${itemIndex}].${spec.itemField}`
      : null);

  if (canonicalItem && spec?.itemField && isNonBlank(canonicalItem[spec.itemField])) {
    return {
      value: /** @type {string} */ (canonicalItem[spec.itemField]),
      source: 'canonical',
      language: authoringLanguage,
      file: canonicalFile,
      path: resolvedCanonicalPath,
    };
  }

  return {
    value: null,
    source: 'absent',
    language: null,
    file: null,
    path: null,
  };
}

/**
 * Resolve localized notes for every canonical item in a nested collection (`appearances[].note`
 * or `object_effects[].note`), preserving unmatched authored siblings and their authoring language.
 *
 * @param {string} targetId
 * @param {'appearances[].note' | 'object_effects[].note'} field
 * @param {readonly unknown[] | undefined} canonicalItems
 * @param {Record<string, unknown> | undefined} scriptDoc
 * @param {{ scriptLanguage?: string, scriptFile?: string, authoringLanguage?: string, canonicalFile?: string, canonicalRecordPath?: string }} [options]
 * @returns {Array<{ value: string | null, source: 'script' | 'canonical' | 'absent', language: string | null, file: string | null, path: string | null }>}
 */
export function resolveLocalizedNestedNotes(targetId, field, canonicalItems, scriptDoc, options = {}) {
  const list = Array.isArray(canonicalItems) ? canonicalItems : [];
  const bulkOptions = {
    ...(options.scriptLanguage !== undefined ? { scriptLanguage: options.scriptLanguage } : {}),
    ...(options.scriptFile !== undefined ? { scriptFile: options.scriptFile } : {}),
    ...(options.authoringLanguage !== undefined ? { authoringLanguage: options.authoringLanguage } : {}),
    ...(options.canonicalFile !== undefined ? { canonicalFile: options.canonicalFile } : {}),
    ...(options.canonicalRecordPath !== undefined ? { canonicalRecordPath: options.canonicalRecordPath } : {}),
  };
  return list.map((_, itemIndex) =>
    resolveLocalizedNestedNote(targetId, field, list, itemIndex, scriptDoc, bulkOptions),
  );
}

/**
 * Resolve one ending's localized label (`label` / `text`) or `outcome_summary` from
 * `script.ending_labels[]` keyed by `ending_code`, with canonical fallback and provenance.
 *
 * @param {string} endingCode
 * @param {'label' | 'text' | 'outcome_summary'} field
 * @param {unknown} canonicalValue
 * @param {Record<string, unknown> | undefined} scriptDoc
 * @param {{ scriptLanguage?: string, scriptFile?: string, authoringLanguage?: string, canonicalFile?: string, canonicalPath?: string }} [options]
 * @returns {{ value: string | null, source: 'script' | 'canonical' | 'absent', language: string | null, file: string | null, path: string | null }}
 */
export function resolveLocalizedEndingField(endingCode, field, canonicalValue, scriptDoc, options = {}) {
  const scriptBody = isRecord(scriptDoc?.script) ? scriptDoc.script : undefined;
  const voice = isRecord(scriptDoc?.voice) ? scriptDoc.voice : undefined;
  const scriptLanguage = asNonEmptyString(voice?.language) ?? asNonEmptyString(options.scriptLanguage) ?? null;
  const scriptFile = asNonEmptyString(options.scriptFile) ?? null;
  const authoringLanguage = asNonEmptyString(options.authoringLanguage) ?? null;
  const canonicalFile = asNonEmptyString(options.canonicalFile) ?? null;
  const canonicalPath = asNonEmptyString(options.canonicalPath) ?? null;

  const scriptProperty = field === 'outcome_summary' ? 'outcome_summary' : 'text';
  const entries = rows(scriptBody?.ending_labels);
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index];
    if (isRecord(entry) && entry.ending_code === endingCode && isNonBlank(entry[scriptProperty])) {
      return {
        value: /** @type {string} */ (entry[scriptProperty]),
        source: 'script',
        language: scriptLanguage,
        file: scriptFile,
        path: `script.ending_labels[${index}].${scriptProperty}`,
      };
    }
  }

  if (isNonBlank(canonicalValue)) {
    return {
      value: canonicalValue,
      source: 'canonical',
      language: authoringLanguage,
      file: canonicalFile,
      path: canonicalPath,
    };
  }

  return {
    value: null,
    source: 'absent',
    language: null,
    file: null,
    path: null,
  };
}

/**
 * @param {string | null} language
 * @returns {string | null}
 */
function primaryLanguageSubtag(language) {
  if (!language) {
    return null;
  }
  const primary = language.split(/[-_]/u)[0]?.trim().toLowerCase() ?? '';
  return primary.length > 0 ? primary : null;
}

/**
 * Translated cuts with the same visit order must play the same block sequence.
 * The visit sequence retains repeats, so two routes through the same set of
 * scenes cannot be mistaken for translations of the same performance.
 * @template {{ sequence_group: string | null, valid_edit_sequence: boolean,
 *   visits: readonly { scene_id: string, blocks: readonly { id: string }[] }[] }} Delivery
 * @param {readonly Delivery[]} deliveries
 */
export function checkEffectiveStageSequences(deliveries) {
  /** @type {Map<string, { delivery: Delivery, order: string }>} */
  const firstByGroup = new Map();
  const mismatches = [];
  for (const delivery of deliveries) {
    if (!delivery.sequence_group) continue;
    if (!delivery.valid_edit_sequence) continue;
    const key = JSON.stringify([delivery.sequence_group, delivery.visits.map(visit => visit.scene_id)]);
    const order = JSON.stringify(delivery.visits.map(visit => visit.blocks.map(block => block.id)));
    const first = firstByGroup.get(key);
    if (!first) {
      firstByGroup.set(key, { delivery, order });
    } else if (first.order !== order) {
      mismatches.push({ delivery, first: first.delivery });
    }
  }
  return mismatches;
}

/**
 * Group delivery variants using isolated namespaces: explicit `sequence_group` variants pair
 * strictly by `sequence_group` with case-insensitive full language tags, while ungrouped variants
 * preserve predecessor `scene_ids`-equality grouping.
 *
 * @param {readonly unknown[] | undefined} variants
 * @param {{ defaultVariantId?: string | null }} [options]
 */
export function groupDeliveryVariants(variants, options = {}) {
  const defaultVariantId = asNonEmptyString(options.defaultVariantId) ?? null;
  /** @type {string[]} */
  const groupOrder = [];
  /** @type {Map<string, { explicit: boolean, sequence_group: string | null, members: any[] }>} */
  const buckets = new Map();

  for (const rawVariant of rows(variants)) {
    if (!isRecord(rawVariant)) {
      continue;
    }
    const id = asNonEmptyString(rawVariant.id);
    if (!id) {
      continue;
    }
    const selection = isRecord(rawVariant.scene_selection) ? rawVariant.scene_selection : undefined;
    const sceneIds = rows(selection?.scene_ids)
      .filter((item) => typeof item === 'string')
      .map((item) => item.trim())
      .filter((item) => item.length > 0);
    const sequenceGroup = asNonEmptyString(rawVariant.sequence_group) ?? null;
    const language = asNonEmptyString(rawVariant.language) ?? null;
    const groupKey = sequenceGroup !== null
      ? `explicit:${sequenceGroup}`
      : (sceneIds.length > 0 ? `sequence:${sceneIds.join(',')}` : `empty:${id}`);

    const member = {
      id,
      name: asNonEmptyString(rawVariant.name) ?? id,
      language,
      language_tag_normalized: language ? language.toLowerCase() : null,
      language_code: primaryLanguageSubtag(language),
      sequence_group: sequenceGroup,
      scene_ids: sceneIds,
      path_ref: asNonEmptyString(rawVariant.path_ref) ?? null,
    };

    const existing = buckets.get(groupKey);
    if (existing) {
      existing.members.push(member);
    } else {
      groupOrder.push(groupKey);
      buckets.set(groupKey, {
        explicit: sequenceGroup !== null,
        sequence_group: sequenceGroup,
        members: [member],
      });
    }
  }

  const unordered = groupOrder.map((groupKey) => {
    const bucket = /** @type {{ explicit: boolean, sequence_group: string | null, members: any[] }} */ (buckets.get(groupKey));
    const defaultMember = defaultVariantId !== null
      ? bucket.members.find((member) => member.id === defaultVariantId)
      : undefined;
    const primary = defaultMember ?? bucket.members[0];
    /** @type {string[]} */
    const languages = [];
    for (const member of bucket.members) {
      if (member.language && !languages.includes(member.language)) {
        languages.push(member.language);
      }
    }
    return {
      group_key: groupKey,
      explicit: bucket.explicit,
      sequence_group: bucket.sequence_group,
      primary_variant_id: primary.id,
      languages,
      variants: bucket.members,
    };
  });

  if (defaultVariantId === null) {
    return unordered;
  }
  const defaultGroup = unordered.find((group) =>
    group.variants.some((member) => member.id === defaultVariantId));
  if (!defaultGroup) {
    return unordered;
  }
  return [defaultGroup, ...unordered.filter((group) => group !== defaultGroup)];
}

/**
 * Select the best matching variant inside one delivery group for a requested language tag:
 * exact case-insensitive full tag first (`en-US` vs `en-GB`), then primary subtag for ungrouped
 * groups, then the group primary variant.
 *
 * @param {{ explicit: boolean, primary_variant_id: string, variants: readonly any[] }} group
 * @param {string | null | undefined} language
 */
export function selectVariantInGroup(group, language) {
  const requested = asNonEmptyString(language);
  if (requested) {
    const lowered = requested.toLowerCase();
    const exactMatch = group.variants.find((member) => member.language_tag_normalized === lowered);
    if (exactMatch) {
      return exactMatch;
    }
    if (!group.explicit) {
      const primaryCode = primaryLanguageSubtag(requested);
      if (primaryCode) {
        const subtagMatch = group.variants.find((member) => member.language_code === primaryCode);
        if (subtagMatch) {
          return subtagMatch;
        }
      }
    }
  }
  return group.variants.find((member) => member.id === group.primary_variant_id) ?? group.variants[0];
}

/**
 * Resolve one scene's ordered display pictures: explicit eligible `cover_asset` first (even when
 * not listed in `used_in_scenes`), followed by eligible `used_in_scenes` pictures in asset order,
 * deduplicated by asset ID.
 *
 * @param {Record<string, unknown> | undefined} scene
 * @param {readonly unknown[] | undefined} assets
 * @param {string | undefined} [language]
 */
export function resolveScenePictures(scene, assets, language) {
  if (!isRecord(scene)) {
    return [];
  }
  const indexedAssets = indexRecordsById(assets);
  /** @type {Array<{ id: string, uri: string, alt: string | undefined, caption: string | undefined, role: 'cover' | 'gallery', cover_asset_explicit: boolean, field_path: string }>} */
  const pictures = [];
  /** @type {Set<string>} */
  const seenAssetIds = new Set();

  const coverAssetId = asNonEmptyString(scene.cover_asset);
  if (coverAssetId) {
    const coverEntry = indexedAssets.get(coverAssetId);
    if (coverEntry && coverEntry.count === 1) {
      const candidate = resolveAssetPictureCandidate(coverEntry.firstRecord, language);
      if (candidate.eligible) {
        seenAssetIds.add(coverAssetId);
        pictures.push({
          id: coverAssetId,
          uri: candidate.uri,
          alt: candidate.alt,
          caption: candidate.caption,
          role: 'cover',
          cover_asset_explicit: true,
          field_path: candidate.fieldPath,
        });
      }
    }
  }

  const sceneId = asNonEmptyString(scene.id);
  if (sceneId) {
    for (const rawAsset of rows(assets)) {
      if (!isRecord(rawAsset)) {
        continue;
      }
      const assetId = asNonEmptyString(rawAsset.id);
      if (!assetId || seenAssetIds.has(assetId)) {
        continue;
      }
      if (indexedAssets.get(assetId)?.count !== 1) {
        continue;
      }
      if (!rows(rawAsset.used_in_scenes).includes(sceneId)) {
        continue;
      }
      const candidate = resolveAssetPictureCandidate(rawAsset, language);
      if (!candidate.eligible) {
        continue;
      }
      seenAssetIds.add(assetId);
      pictures.push({
        id: assetId,
        uri: candidate.uri,
        alt: candidate.alt,
        caption: candidate.caption,
        role: pictures.length === 0 ? 'cover' : 'gallery',
        cover_asset_explicit: false,
        field_path: candidate.fieldPath,
      });
    }
  }

  return pictures;
}
