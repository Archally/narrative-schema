// @ts-check
// Portable authored-graph model builder for Narrative v1 models.
// Reuses the standalone validator's reader and occurrence extractor so validation,
// model building, next-id, and semantic checking share one authored inventory.

import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { compareNarrativeIds } from '../validator/core/id-format.mjs';
import { isLanguageTag, normalizeLanguageTag } from '../validator/core/discovery-190.mjs';
import { createNormalizedSourceView, createOccurrenceRemapper, normalizeSource, references190 } from './source-190.mjs';
import { extractNarrativeOccurrences } from '../validator/core/occurrences.mjs';
import { NarrativeReadError, readNarrativeSource, selectNarrativeRelease } from '../validator/core/reader.mjs';
import { indexLocationGeography } from '../validator/core/route-places.mjs';
import { isUntimed } from '../validator/core/story-time.mjs';

export const NARRATIVE_MODEL_PLANES = Object.freeze([
  'root',
  'intent',
  'knowledge',
  'orchestration',
  'delivery',
  'assurance',
]);

/**
 * @param {{ file: string, path: string }} left
 * @param {{ file: string, path: string }} right
 * @returns {number}
 */
function compareLocations(left, right) {
  return left.file.localeCompare(right.file) || left.path.localeCompare(right.path);
}

/**
 * @template T
 * @param {readonly T[]} items
 * @param {(item: T) => string} keyOf
 * @returns {Record<string, number>}
 */
function countBySorted(items, keyOf) {
  /** @type {Map<string, number>} */
  const counts = new Map();
  for (const item of items) {
    const key = keyOf(item);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  /** @type {Record<string, number>} */
  const sorted = {};
  for (const key of [...counts.keys()].sort((a, b) => a.localeCompare(b))) {
    sorted[key] = counts.get(key) ?? 0;
  }
  return sorted;
}

/**
 * @param {{ location: { file: string, path: string }, targetId: string, relationType: string }} left
 * @param {{ location: { file: string, path: string }, targetId: string, relationType: string }} right
 * @returns {number}
 */
function compareRefs(left, right) {
  return (
    compareLocations(left.location, right.location) ||
    left.targetId.localeCompare(right.targetId) ||
    left.relationType.localeCompare(right.relationType)
  );
}

/**
 * @param {any} ref
 */
function toSerializableReference(ref) {
  return {
    sourceId: ref.sourceId,
    targetId: ref.targetId,
    relationType: ref.relationType,
    field: ref.field,
    plane: ref.plane,
    pointerLabel: ref.pointerLabel,
    ...authoredAddress(ref),
    ...(ref.language !== undefined ? { language: ref.language } : {}),
    location: ref.location,
  };
}

/**
 * @param {any} diagnostic
 */
function toSerializableDiagnostic(diagnostic) {
  return {
    code: diagnostic.code,
    plane: diagnostic.plane,
    role: diagnostic.role,
    ...authoredAddress(diagnostic),
    label: diagnostic.label,
    pointerPath: diagnostic.pointerPath,
    declaredFile: diagnostic.declaredFile,
    required: diagnostic.required,
    message: diagnostic.message,
    location: diagnostic.location,
  };
}

/** @param {any} entry */
function authoredAddress(entry) {
  return entry.slice === undefined ? {} : {
    layer: entry.layer, slice: entry.slice, file_prefix: entry.file_prefix,
  };
}

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * @param {unknown} value
 * @returns {string | undefined}
 */
function asNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

/**
 * Compute deterministic scene ordering from loaded scenes content.
 *
 * @param {Record<string, unknown> | undefined} scenesDoc
 * @returns {{ orderSource: 'sequence' | 'file' | 'graph' | null, sceneOrder: string[] }}
 */
function resolveDefaultSceneOrder(scenesDoc) {
  if (!scenesDoc || !Array.isArray(scenesDoc.scenes)) {
    return { orderSource: null, sceneOrder: [] };
  }
  /** @type {Array<{ id: string, prev?: string, next?: string }>} */
  const parsed = [];
  for (const raw of scenesDoc.scenes) {
    if (!isRecord(raw)) {
      continue;
    }
    const id = asNonEmptyString(raw.id);
    if (!id) {
      continue;
    }
    const sequence = isRecord(raw.sequence) ? raw.sequence : undefined;
    parsed.push({
      id,
      prev: asNonEmptyString(sequence?.prev),
      next: asNonEmptyString(sequence?.next),
    });
  }
  if (parsed.length === 0) {
    return { orderSource: null, sceneOrder: [] };
  }
  if (Object.hasOwn(scenesDoc, 'graph')) {
    return { orderSource: 'graph', sceneOrder: parsed.map((scene) => scene.id) };
  }

  const byId = new Map(parsed.map((scene) => [scene.id, scene]));
  const hasPrev = new Set();
  let hasLink = false;
  for (const scene of parsed) {
    if (scene.prev && byId.has(scene.prev)) {
      hasPrev.add(scene.id);
      hasLink = true;
    }
    if (scene.next && byId.has(scene.next)) {
      hasLink = true;
    }
  }
  if (!hasLink) {
    return { orderSource: 'file', sceneOrder: parsed.map((scene) => scene.id) };
  }

  const head = parsed.find((scene) => !hasPrev.has(scene.id)) ?? parsed[0];
  /** @type {string[]} */
  const ordered = [];
  const visited = new Set();
  let cursor = head;
  while (cursor && !visited.has(cursor.id)) {
    ordered.push(cursor.id);
    visited.add(cursor.id);
    cursor = cursor.next ? byId.get(cursor.next) : undefined;
  }
  for (const scene of parsed) {
    if (!visited.has(scene.id)) {
      ordered.push(scene.id);
      visited.add(scene.id);
    }
  }
  return { orderSource: 'sequence', sceneOrder: ordered };
}

/**
 * Add or merge a deduplicated relation entry into `relationMap`.
 *
 * @param {Map<string, any>} relationMap
 * @param {{
 *   id: string,
 *   source: string,
 *   target: string,
 *   type: string,
 *   predicate: string,
 *   plane: string,
 *   location: { file: string, path: string },
 *   name?: string,
 * }} entry
 */
function upsertRelation(relationMap, entry) {
  const existing = relationMap.get(entry.id);
  if (existing) {
    const alreadyPresent = existing.occurrences.some(
      (loc) => loc.file === entry.location.file && loc.path === entry.location.path,
    );
    if (!alreadyPresent) {
      existing.occurrences.push(entry.location);
      existing.occurrences.sort(compareLocations);
    }
    return;
  }
  relationMap.set(entry.id, {
    id: entry.id,
    source: entry.source,
    target: entry.target,
    type: entry.type,
    predicate: entry.predicate,
    ...(entry.name !== undefined ? { name: entry.name } : {}),
    plane: entry.plane,
    location: entry.location,
    occurrences: [entry.location],
  });
}

/**
 * Project additive `semantic_facts` (version 1) for declared loaded planes, timing availability,
 * default selection metadata, and model-relative source addresses.
 *
 * @param {any} source
 * @param {ReturnType<typeof normalizeSource>} [normalized]
 */
export function buildSemanticFactsFromSource(source, normalized = normalizeSource(source)) {
  return projectSemanticFacts(normalized ? createNormalizedSourceView(source, normalized) : source, normalized);
}

/** @param {any} source @param {ReturnType<typeof normalizeSource>} normalized */
function projectSemanticFacts(source, normalized) {
  const pointers = Array.isArray(source?.pointers) ? source.pointers : [];
  /** @type {Set<string>} */
  const loadedPlaneSet = new Set();
  /** @type {Set<string>} */
  const loadedRoleSet = new Set();
  /** @type {Map<string, any>} */
  const loadedByLabel = new Map();
  /** @type {Array<[string, string]>} */
  const sourceFilePairs = [];
  /** @type {Set<string>} */
  const languages = new Set();
  const canonicalLanguage = (language) => normalized && isLanguageTag(language) ? normalizeLanguageTag(language) : language;

  for (const pointer of pointers) {
    if (pointer?.status !== 'loaded') {
      continue;
    }
    if (typeof pointer.label === 'string' && pointer.label.length > 0) {
      loadedPlaneSet.add(pointer.label);
      loadedByLabel.set(pointer.label, pointer);
      if (typeof pointer.location?.file === 'string' && pointer.location.file.length > 0) {
        sourceFilePairs.push([pointer.label, pointer.location.file]);
      }
    }
    if (typeof pointer.role === 'string' && pointer.role.length > 0) {
      loadedRoleSet.add(pointer.role);
    }
    if (typeof pointer.label === 'string' && pointer.label.startsWith('delivery.scripts.')) {
      const labelLang = asNonEmptyString(pointer.label.slice('delivery.scripts.'.length));
      if (labelLang) {
        languages.add(canonicalLanguage(labelLang));
      }
    }
    if (typeof pointer.language === 'string' && pointer.language.length > 0) {
      languages.add(canonicalLanguage(pointer.language));
    }
    if (isRecord(pointer.content)) {
      const voice = isRecord(pointer.content.voice) ? pointer.content.voice : undefined;
      const voiceLang = asNonEmptyString(voice?.language);
      if (voiceLang) {
        languages.add(canonicalLanguage(voiceLang));
      }
      const contentLang = asNonEmptyString(pointer.content.language);
      if (contentLang) {
        languages.add(canonicalLanguage(contentLang));
      }
    }
  }

  const intentContent = loadedByLabel.get('intent')?.content;
  if (isRecord(intentContent) && isRecord(intentContent.constraints)) {
    const intentLang = asNonEmptyString(intentContent.constraints.language);
    if (intentLang) {
      languages.add(canonicalLanguage(intentLang));
    }
  }

  const scenesContent = loadedByLabel.get('orchestration.scenes')?.content;
  const scenesDoc = isRecord(scenesContent) ? scenesContent : undefined;
  const untimed = scenesDoc !== undefined && isUntimed(scenesDoc);
  const { orderSource, sceneOrder } = normalized
    ? {
      orderSource: normalized.sceneOrder.length === 0
        ? null
        : (scenesDoc !== undefined && Object.hasOwn(scenesDoc, 'graph')
          ? /** @type {const} */ ('graph')
          : /** @type {const} */ ('file')),
      sceneOrder: [...normalized.sceneOrder],
    }
    : resolveDefaultSceneOrder(scenesDoc);
  const validSceneIds = new Set(sceneOrder);

  /** @type {string[]} */
  const availableVariants = [];
  /** @type {Array<[string, { scene_ids: string[] | null, language: string | null }]>} */
  const variantRoutePairs = [];
  const variantsContent = loadedByLabel.get('delivery.variants')?.content;
  if (isRecord(variantsContent) && Array.isArray(variantsContent.variants)) {
    for (const rawVariant of variantsContent.variants) {
      if (!isRecord(rawVariant)) {
        continue;
      }
      const id = asNonEmptyString(rawVariant.id);
      const variantLang = asNonEmptyString(rawVariant.language);
      if (variantLang) {
        languages.add(canonicalLanguage(variantLang));
      }
      if (id) {
        availableVariants.push(id);
        let sceneIds;
        if (normalized && Object.hasOwn(normalized.variants, id)) {
          const normalizedSceneIds = normalized.variants[id]?.sceneIds ?? null;
          sceneIds = normalizedSceneIds && normalizedSceneIds.length > 0
            ? normalizedSceneIds.filter((sceneId) => validSceneIds.has(sceneId))
            : null;
        } else {
          const sceneSelection = isRecord(rawVariant.scene_selection)
            ? rawVariant.scene_selection
            : undefined;
          const rawSceneIds = Array.isArray(sceneSelection?.scene_ids)
            ? sceneSelection.scene_ids
              .map((item) => asNonEmptyString(item))
              .filter((item) => item !== undefined)
            : [];
          sceneIds = rawSceneIds.length > 0
            ? rawSceneIds.filter((sceneId) => validSceneIds.has(sceneId))
            : null;
        }
        variantRoutePairs.push([
          id,
          {
            scene_ids: sceneIds,
            language: canonicalLanguage(variantLang) ?? null,
          },
        ]);
      }
    }
  }

  variantRoutePairs.sort(([left], [right]) => left.localeCompare(right));
  /** @type {Record<string, { scene_ids: string[] | null, language: string | null }>} */
  const variantRoutes = {};
  for (const [id, route] of variantRoutePairs) {
    variantRoutes[id] = route;
  }

  sourceFilePairs.sort(([left], [right]) => left.localeCompare(right));
  /** @type {Record<string, string>} */
  const sourceFiles = {};
  for (const [label, file] of sourceFilePairs) {
    sourceFiles[label] = file;
  }

  return {
    version: /** @type {const} */ (1),
    loaded_planes: [...loadedPlaneSet].sort((a, b) => a.localeCompare(b)),
    loaded_roles: [...loadedRoleSet].sort((a, b) => a.localeCompare(b)),
    timing: untimed
      ? {
        available: false,
        reason: /** @type {const} */ ('untimed'),
        diagnostic: /** @type {const} */ ('timing_unavailable_untimed'),
      }
      : {
        available: true,
        reason: null,
        diagnostic: null,
      },
    selection: {
      variant_id: null,
      delivery_id: null,
      language: null,
      order_source: orderSource,
      scene_order: sceneOrder,
      available_variants: availableVariants,
      available_languages: [...languages].sort((a, b) => a.localeCompare(b)),
      variants: variantRoutes,
    },
    source_files: sourceFiles,
    availability: {
      graph: /** @type {const} */ ('defined'),
      timing: untimed ? /** @type {const} */ ('unavailable') : /** @type {const} */ ('defined'),
      storyworld_continuity: /** @type {const} */ ('unavailable'),
    },
  };
}

/**
 * Assemble a deterministic, path-portable authored Narrative graph JSON object
 * from a pre-loaded NarrativeSource.
 *
 * @param {any} source
 */
export function buildNarrativeModelFromSource(source) {
  const composed = isRecord(source?.composed) ? source.composed : null;
  const provenance = composed && isRecord(source?.provenance)
    ? source.provenance
    : (composed && isRecord(composed.provenance) ? composed.provenance : null);
  const normalized = normalizeSource(source);
  const activeSource = normalized ? createNormalizedSourceView(source, normalized) : source;
  const remapOccurrence = createOccurrenceRemapper(activeSource, provenance);
  const extracted = extractNarrativeOccurrences(activeSource);
  const duplicateIds = new Set(extracted.duplicates.map(({ id }) => id));
  const storyworldPointer = Array.isArray(activeSource?.pointers)
    ? activeSource.pointers.find((pointer) => pointer?.status === 'loaded' && pointer?.role === 'storyworld')
    : undefined;
  const storyworldDoc = isRecord(storyworldPointer?.content) ? storyworldPointer.content : undefined;
  const geography = storyworldDoc
    ? indexLocationGeography(storyworldDoc, { storyworldFile: storyworldPointer?.location?.file })
    : null;

  /** @type {Map<string, any[]>} */
  const occurrencesById = new Map();
  for (const rawOcc of extracted.entityOccurrences) {
    const occ = remapOccurrence(rawOcc);
    const list = occurrencesById.get(occ.id);
    if (list) {
      list.push(occ);
    } else {
      occurrencesById.set(occ.id, [occ]);
    }
  }

  /** @type {Map<string, any[]>} */
  const externalByOwner = new Map();
  for (const rawExt of extracted.externalLinks) {
    const { location } = remapOccurrence(rawExt);
    const ext = provenance ? { ...rawExt, location } : rawExt;
    const list = externalByOwner.get(ext.ownerId);
    if (list) {
      list.push(ext);
    } else {
      externalByOwner.set(ext.ownerId, [ext]);
    }
  }

  /** @type {any[]} */
  const entities = [];
  for (const [id, occs] of occurrencesById.entries()) {
    const primary = occs[0];
    const geoLoc = primary.entityType === 'location' ? geography?.locationsById.get(id) : undefined;
    entities.push({
      id,
      type: primary.entityType,
      ...(provenance ? { file: primary.file } : {}),
      plane: primary.plane,
      ...authoredAddress(primary),
      pointerLabel: primary.pointerLabel,
      name: primary.name,
      ...(primary.parentId !== undefined ? { parentId: primary.parentId } : {}),
      ...(primary.language !== undefined ? { language: primary.language } : {}),
      ...(geoLoc && !geoLoc.ambiguous && geoLoc.scenicElementIds.length > 0
        ? { scenicElementIds: [...geoLoc.scenicElementIds] }
        : {}),
      ...(geoLoc && !geoLoc.ambiguous && geoLoc.parentLocationId !== null
        ? { parentLocationId: geoLoc.parentLocationId }
        : {}),
      ...(geoLoc && !geoLoc.ambiguous && geoLoc.childLocationIds.length > 0
        ? { childLocationIds: [...geoLoc.childLocationIds] }
        : {}),
      ...(geoLoc && !geoLoc.ambiguous && geoLoc.ancestorLocationIds.length > 0
        ? { ancestorLocationIds: [...geoLoc.ancestorLocationIds] }
        : {}),
      location: primary.location,
      occurrences: occs.map((occ) => occ.location),
      ambiguous: normalized ? duplicateIds.has(id) : occs.length > 1,
      externalLinks: externalByOwner.get(id) ?? [],
      data: primary.data,
    });
  }
  entities.sort((a, b) => compareNarrativeIds(a.id, b.id) || compareLocations(a.location, b.location));

  const references = normalized
    ? references190(source, normalized, extracted, occurrencesById, duplicateIds)
    : extracted.references;
  const resolvedReferences = references.map(remapOccurrence);

  /** @type {Map<string, any>} */
  const relationMap = new Map();
  for (const ref of resolvedReferences) {
    if (!ref.sourceId || !ref.resolved) {
      continue;
    }
    const sourceOccs = occurrencesById.get(ref.sourceId);
    if (!sourceOccs || (normalized ? duplicateIds.has(ref.sourceId) : sourceOccs.length !== 1)) {
      continue;
    }
    const targetOccs = occurrencesById.get(ref.targetId);
    if (
      (ref.relationType === 'physical_connection' || ref.relationType === 'location_part_of') &&
      (sourceOccs[0]?.entityType !== 'location' || targetOccs?.[0]?.entityType !== 'location')
    ) {
      continue;
    }

    // The written appearance references its character from the scene. The graph points from character to scene.
    const reverse = normalized && ref.relationType === 'appears_in_scene';
    const relationSource = reverse ? ref.targetId : ref.sourceId;
    const relationTarget = reverse ? ref.sourceId : ref.targetId;
    const relId = ref.connectionName !== undefined
      ? `${relationSource}--${ref.relationType}--${relationTarget}--${ref.connectionName}`
      : `${relationSource}--${ref.relationType}--${relationTarget}`;
    upsertRelation(relationMap, {
      id: relId,
      source: relationSource,
      target: relationTarget,
      type: ref.relationType,
      predicate: ref.field,
      ...(ref.connectionName !== undefined ? { name: ref.connectionName } : {}),
      plane: ref.plane,
      location: ref.location,
    });

    if (ref.relationType === 'location_part_of' && ref.sourceId !== ref.targetId) {
      const inverseRelId = `${ref.targetId}--location_contains--${ref.sourceId}`;
      if (!relationMap.has(inverseRelId)) {
        upsertRelation(relationMap, {
          id: inverseRelId,
          source: ref.targetId,
          target: ref.sourceId,
          type: 'location_contains',
          predicate: 'part_of_location_ref',
          plane: ref.plane,
          location: ref.location,
        });
      }
    }
  }

  if (normalized) {
    for (const [sceneId, normScene] of Object.entries(normalized.scenes)) {
      const sceneOccs = occurrencesById.get(sceneId);
      if (!sceneOccs || sceneOccs.length !== 1) {
        continue;
      }
      const sceneLoc = sceneOccs[0].location;
      if (normScene.prev && occurrencesById.get(normScene.prev)?.length === 1) {
        upsertRelation(relationMap, {
          id: `${sceneId}--follows_scene--${normScene.prev}`,
          source: sceneId,
          target: normScene.prev,
          type: 'follows_scene',
          predicate: 'scene_order',
          plane: 'orchestration',
          location: sceneLoc,
        });
      }
      if (normScene.next && occurrencesById.get(normScene.next)?.length === 1) {
        upsertRelation(relationMap, {
          id: `${sceneId}--precedes_scene--${normScene.next}`,
          source: sceneId,
          target: normScene.next,
          type: 'precedes_scene',
          predicate: 'scene_order',
          plane: 'orchestration',
          location: sceneLoc,
        });
      }
    }
  }

  const relations = [...relationMap.values()].sort((a, b) => a.id.localeCompare(b.id));

  /** @type {Record<string, number>} */
  const byIdCount = {};
  for (const id of [...occurrencesById.keys()].sort((a, b) => a.localeCompare(b))) {
    byIdCount[id] = occurrencesById.get(id)?.length ?? 0;
  }

  const duplicates = extracted.duplicates.map((dup) => ({
    id: dup.id,
    occurrences: dup.occurrences.map(remapOccurrence).map((occ) => ({
      entityType: occ.entityType,
      plane: occ.plane,
      pointerLabel: occ.pointerLabel,
      ...authoredAddress(occ),
      location: occ.location,
    })),
  }));

  const unresolvedReferences = resolvedReferences.filter((ref) => !ref.resolved && !ref.ambiguous)
    .map(toSerializableReference)
    .sort(compareRefs);

  const ambiguousReferences = resolvedReferences.filter((ref) => ref.ambiguous)
    .map(toSerializableReference)
    .sort(compareRefs);

  const resolvedReferencesWithoutSource = resolvedReferences
    .filter((reference) => reference.sourceId === null && reference.resolved)
    .map(toSerializableReference)
    .sort(compareRefs);

  const diagnostics = (source.diagnostics ?? []).map(toSerializableDiagnostic);

  const rootVersion = typeof source.root?.version === 'string' ? source.root.version : null;
  const semanticFacts = projectSemanticFacts(activeSource, normalized);

  return {
    schema: 'narrative',
    schemaVersion: '1.0',
    planes: [...NARRATIVE_MODEL_PLANES],
    entities,
    relations,
    occurrences: {
      byIdCount,
      duplicates,
      unresolvedReferences,
      ambiguousReferences,
      resolvedReferencesWithoutSource,
    },
    diagnostics,
    semantic_facts: semanticFacts,
    ...(normalized ? { normalized } : {}),
    metadata: {
      name: source.name ?? null,
      id: source.id ?? null,
      version: rootVersion,
      schemaVersion: '1.0',
      manifestFile: source.manifestFile,
      totalEntities: entities.length,
      totalRelations: relations.length,
      totalEntityOccurrences: extracted.entityOccurrences.length,
      duplicateIdCount: duplicates.length,
      unresolvedReferenceCount: unresolvedReferences.length,
      ambiguousReferenceCount: ambiguousReferences.length,
      diagnosticCount: diagnostics.length,
      entityTypeCounts: countBySorted(entities, (entity) => entity.type),
      planeCounts: countBySorted(entities, (entity) => entity.plane),
      relationTypeCounts: countBySorted(relations, (relation) => relation.type),
    },
  };
}

/**
 * Load a Narrative model directory or manifest file and build its authored graph JSON object.
 *
 * @param {string} inputPath
 */
export function loadAndBuildNarrativeModel(inputPath) {
  const source = readNarrativeSource(inputPath);
  const releaseSelection = source.releaseSelection ?? selectNarrativeRelease(source.root, source.manifestFile);
  return {
    source,
    model: buildNarrativeModelFromSource(source),
    releaseSelection,
    notices: releaseSelection.notice ? [releaseSelection.notice] : [],
  };
}

/**
 * Return pointer diagnostics that prevent building a complete authored model.
 * Read-only slides must be readable. Their legacy content can be left unparsed.
 *
 * @param {{ diagnostics?: Array<{ role?: string, code?: string, message?: string }> }} model
 */
export function getBlockingPointerDiagnostics(model) {
  const diagnostics = Array.isArray(model.diagnostics) ? model.diagnostics : [];
  return diagnostics.filter((diagnostic) =>
    diagnostic.role !== 'slides' || diagnostic.code !== 'parse_error');
}

/**
 * Return CLI help text.
 *
 * @returns {string}
 */
export function getBuilderHelpText() {
  return [
    'Usage: narrative-model [PATH] [--model PATH] [--output PATH] [--pretty] [--stats [--json]] [--help]',
    '',
    'Builds a deterministic authored-graph model.json from a Narrative directory or manifest.',
    '',
    'Arguments:',
    '  PATH            Path to a directory containing narrative.yaml or a manifest file',
    '',
    'Options:',
    '  --model, -m     Path to a Narrative directory or manifest (default: .narrative/v1)',
    '  --output, -o    Write JSON output to a file instead of stdout',
    '  --pretty, -p    Pretty-print JSON with 2-space indentation',
    '  --stats         Print entity, plane, and relation counts to stderr and exit',
    '  --json          With --stats, print graph metadata as JSON to stdout',
    '  --help, -h      Show this help message',
    '',
    'Exit codes:',
    '  0  Graph, statistics, or help produced',
    '  2  Usage, model load, broken plane pointer, or output file write error',
  ].join('\n');
}

/**
 * Parse model-builder CLI arguments.
 *
 * @param {readonly string[]} argv
 */
export function parseBuilderCliArgs(argv) {
  const args = {
    model: path.resolve('.narrative/v1'),
    output: /** @type {string | null} */ (null),
    pretty: false,
    stats: false,
    json: false,
    help: false,
  };

  let modelSet = false;

  for (let i = 2; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--help' || token === '-h') {
      args.help = true;
      continue;
    }
    if (token === '--pretty' || token === '-p') {
      args.pretty = true;
      continue;
    }
    if (token === '--stats') {
      args.stats = true;
      continue;
    }
    if (token === '--json') {
      args.json = true;
      continue;
    }
    if (token === '--model' || token === '-m') {
      const value = argv[i + 1];
      if (!value || value.startsWith('-')) {
        throw new Error(`Missing value for ${token}`);
      }
      args.model = path.resolve(value);
      modelSet = true;
      i += 1;
      continue;
    }
    if (token === '--output' || token === '-o') {
      const value = argv[i + 1];
      if (!value || value.startsWith('-')) {
        throw new Error(`Missing value for ${token}`);
      }
      args.output = path.resolve(value);
      i += 1;
      continue;
    }
    if (token.startsWith('-')) {
      throw new Error(`Unknown argument: ${token}`);
    }
    if (modelSet) {
      throw new Error(`Unexpected extra positional argument: ${token}`);
    }
    args.model = path.resolve(token);
    modelSet = true;
  }

  return args;
}

/**
 * Format summary statistics for stderr display.
 *
 * @param {any} model
 * @returns {string}
 */
export function formatBuilderStats(model) {
  /** @type {string[]} */
  const lines = [];
  lines.push(`Entities:  ${model.metadata.totalEntities}`);
  lines.push(`Relations: ${model.metadata.totalRelations}`);
  lines.push('');
  lines.push('Entity types:');
  for (const [type, count] of Object.entries(model.metadata.entityTypeCounts)) {
    lines.push(`  ${type}: ${count}`);
  }
  lines.push('');
  lines.push('Planes:');
  for (const [plane, count] of Object.entries(model.metadata.planeCounts)) {
    lines.push(`  ${plane}: ${count}`);
  }
  lines.push('');
  lines.push('Relation types:');
  for (const [type, count] of Object.entries(model.metadata.relationTypeCounts)) {
    lines.push(`  ${type}: ${count}`);
  }
  return lines.join('\n');
}

/**
 * Replace a snapshot only after its complete contents have been written and closed.
 * @param {string} output
 * @param {string} contents
 */
function writeSnapshot(output, contents) {
  const directory = path.dirname(output);
  fs.mkdirSync(directory, { recursive: true });
  const outputEntry = fs.lstatSync(output, { throwIfNoEntry: false });
  const destination = outputEntry?.isSymbolicLink() ? fs.realpathSync(output) : output;
  const previous = destination === output ? outputEntry : fs.statSync(destination);
  if (previous && !previous.isFile()) {
    throw new Error('Output must be a regular file');
  }
  const previousPermissions = previous ? previous.mode & 0o777 : undefined;
  const temporary = path.join(path.dirname(destination), `.narrative-model-${randomUUID()}.tmp`);
  const descriptor = fs.openSync(temporary, 'wx', previousPermissions ?? 0o666);
  try {
    try {
      fs.writeFileSync(descriptor, contents, 'utf8');
      if (previousPermissions !== undefined) {
        fs.fchmodSync(descriptor, previousPermissions);
      }
    } finally {
      fs.closeSync(descriptor);
    }
    fs.renameSync(temporary, destination);
  } catch (error) {
    fs.rmSync(temporary, { force: true });
    throw error;
  }
}

/**
 * Execute the model-builder CLI, returning exit code 0 or 2.
 *
 * @param {readonly string[]} [argv]
 * @param {{ io?: { stdout: (text: string) => void, stderr: (text: string) => void } }} [options]
 * @returns {0 | 2}
 */
export function runBuilderCli(argv = process.argv, options = {}) {
  const io = options.io ?? {
    stdout: (text) => process.stdout.write(text),
    stderr: (text) => console.error(text),
  };

  let args;
  try {
    args = parseBuilderCliArgs(argv);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    io.stderr(`Model builder failed: ${message}`);
    return 2;
  }

  if (args.help) {
    io.stdout(`${getBuilderHelpText()}\n`);
    return 0;
  }

  let built;
  try {
    built = loadAndBuildNarrativeModel(args.model);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    io.stderr(`Model builder failed: ${message}`);
    return 2;
  }

  const blocking = getBlockingPointerDiagnostics(built.model);
  if (blocking.length > 0) {
    io.stderr('Model builder failed with pointer errors:');
    for (const diag of blocking) {
      io.stderr(`  - ${diag.message}`);
    }
    return 2;
  }

  const emitNotices = () => {
    for (const notice of built.notices ?? []) {
      io.stderr(`Notice: ${notice.message}`);
    }
  };

  const indentation = args.pretty ? 2 : undefined;
  if (args.stats && args.json) {
    emitNotices();
    io.stdout(`${JSON.stringify(built.model.metadata, null, indentation)}\n`);
    return 0;
  }
  if (args.stats) {
    emitNotices();
    io.stderr(formatBuilderStats(built.model));
    return 0;
  }

  let json;
  try {
    json = `${JSON.stringify(built.model, null, indentation)}\n`;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    io.stderr(`Model builder failed to serialize graph: ${message}`);
    return 2;
  }
  if (args.output) {
    try {
      writeSnapshot(args.output, json);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      io.stderr(`Model builder failed to write ${args.output}: ${message}`);
      return 2;
    }
    emitNotices();
    io.stderr(`Entities:  ${built.model.metadata.totalEntities}`);
    io.stderr(`Relations: ${built.model.metadata.totalRelations}`);
    io.stderr(`Written:   ${args.output}`);
    return 0;
  }

  emitNotices();
  io.stdout(json);
  return 0;
}

export { NarrativeReadError };
