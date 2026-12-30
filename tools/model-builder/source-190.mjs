// @ts-check

import { normalizeNarrativeModel } from '../validator/core/normalize-190.mjs';

/**
 * @param {string} segment
 * @returns {string}
 */
function escapeJsonPointerSegment(segment) {
  return segment.replace(/~/g, '~0').replace(/\//g, '~1');
}

/**
 * @param {string} segment
 * @returns {string}
 */
function unescapeJsonPointerSegment(segment) {
  return segment.replace(/~1/g, '/').replace(/~0/g, '~');
}

/**
 * Parse a dot/bracket YAML path emitted by occurrences extraction into structured tokens.
 *
 * @param {string} yamlPath
 * @returns {Array<{ kind: 'key' | 'index', value: string }>}
 */
function parseYamlPathTokens(yamlPath) {
  if (!yamlPath || yamlPath === 'root') {
    return [];
  }
  /** @type {Array<{ kind: 'key' | 'index', value: string }>} */
  const tokens = [];
  const tokenPattern = /(?:^|\.)([^.[\]]+)|\[(\d+)\]/g;
  let match;
  while ((match = tokenPattern.exec(yamlPath)) !== null) {
    if (match[1] !== undefined) {
      tokens.push({ kind: 'key', value: match[1] });
    } else if (match[2] !== undefined) {
      tokens.push({ kind: 'index', value: match[2] });
    }
  }
  return tokens;
}

/**
 * Convert an RFC 6901 JSON Pointer inside an authored file into YAML path tokens.
 *
 * @param {string} jsonPointer
 * @returns {Array<{ kind: 'key' | 'index', value: string }>}
 */
function jsonPointerToYamlTokens(jsonPointer) {
  if (!jsonPointer) {
    return [];
  }
  const rawSegments = jsonPointer.startsWith('/')
    ? jsonPointer.slice(1).split('/').map(unescapeJsonPointerSegment)
    : [unescapeJsonPointerSegment(jsonPointer)];
  /** @type {Array<{ kind: 'key' | 'index', value: string }>} */
  const tokens = [];
  for (let i = 0; i < rawSegments.length; i += 1) {
    const seg = rawSegments[i];
    const isArrayIndex = i > 0 && /^\d+$/.test(seg);
    tokens.push({ kind: isArrayIndex ? 'index' : 'key', value: seg });
  }
  return tokens;
}

/**
 * Format structured YAML path tokens back into dot/bracket notation.
 *
 * @param {readonly { kind: 'key' | 'index', value: string }[]} tokens
 * @returns {string}
 */
function formatYamlPathTokens(tokens) {
  if (tokens.length === 0) {
    return 'root';
  }
  let output = '';
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (token.kind === 'index') {
      output += `[${token.value}]`;
    } else if (i === 0) {
      output += token.value;
    } else {
      output += `.${token.value}`;
    }
  }
  return output;
}

/**
 * Map pointer labels on a composed source to provenance document keys (`scenes`, `script:en-GB`, etc.).
 *
 * @param {any} source
 * @returns {Map<string, string>}
 */
function buildPointerDocKeyMap(source) {
  /** @type {Map<string, string>} */
  const map = new Map();
  const pointers = Array.isArray(source?.pointers) ? source.pointers : [];
  for (const pointer of pointers) {
    if (pointer?.status !== 'loaded' || typeof pointer.label !== 'string') {
      continue;
    }
    if (pointer.role === 'script' || pointer.role === 'scripts') {
      if (typeof pointer.language === 'string' && pointer.language.length > 0) {
        map.set(pointer.label, `script:${pointer.language}`);
      }
    } else if (pointer.role !== 'slides' && typeof pointer.role === 'string') {
      map.set(pointer.label, pointer.role);
    }
  }
  return map;
}

/**
 * Resolve an authored file location and provenance fields (`file`, `plane`, `layer`, `slice`, `file_prefix`)
 * by longest-prefix lookup in `composed.provenance`.
 *
 * @param {Record<string, any>} provenance
 * @param {ReadonlyMap<string, string>} pointerDocKeyMap
 * @param {string} pointerLabel
 * @param {{ file: string, path: string }} location
 * @param {string} fallbackPlane
 */
function resolveAuthoredLocation(provenance, pointerDocKeyMap, pointerLabel, location, fallbackPlane) {
  if (pointerLabel === 'root') {
    return {
      location,
      file: location.file,
      plane: 'root',
      layer: 'narrative',
      slice: null,
      file_prefix: null,
    };
  }
  if (pointerLabel === 'delivery.slides') {
    return {
      location,
      file: location.file,
      plane: 'delivery',
      layer: 'slides',
      slice: null,
      file_prefix: null,
    };
  }

  const docKey = pointerDocKeyMap.get(pointerLabel);
  if (!docKey) {
    return {
      location,
      file: location.file,
      plane: fallbackPlane,
      layer: pointerLabel,
      slice: null,
      file_prefix: null,
    };
  }

  const tokens = parseYamlPathTokens(location.path);
  for (let len = tokens.length; len >= 0; len -= 1) {
    const pointer = len === 0
      ? ''
      : `/${tokens.slice(0, len).map((token) => escapeJsonPointerSegment(token.value)).join('/')}`;
    const key = `${docKey}#${pointer}`;
    if (Object.hasOwn(provenance, key)) {
      const entry = provenance[key];
      const authoredTokens = [
        ...jsonPointerToYamlTokens(entry.path),
        ...tokens.slice(len),
      ];
      const authoredPath = formatYamlPathTokens(authoredTokens);
      return {
        location: { file: entry.file, path: authoredPath },
        file: entry.file,
        plane: entry.plane,
        layer: entry.layer,
        slice: entry.slice ?? null,
        file_prefix: entry.file_prefix ?? null,
      };
    }
  }

  return {
    location,
    file: location.file,
    plane: fallbackPlane,
    layer: docKey.startsWith('script:') ? 'script' : docKey,
    slice: null,
    file_prefix: null,
  };
}

/**
 * Create a source view whose loaded pointers carry normalized document objects.
 *
 * @param {any} source
 * @param {ReturnType<typeof normalizeNarrativeModel>} normalized
 */
export function createNormalizedSourceView(source, normalized) {
  const pointers = (Array.isArray(source?.pointers) ? source.pointers : []).map((pointer) => {
    if (pointer?.status !== 'loaded') {
      return pointer;
    }
    if (pointer.role === 'script' || pointer.role === 'scripts') {
      const lang = typeof pointer.language === 'string' ? pointer.language : undefined;
      if (lang && Object.hasOwn(normalized.documents.scripts, lang)) {
        return { ...pointer, content: normalized.documents.scripts[lang] };
      }
      return pointer;
    }
    if (pointer.role === 'slides') {
      return { ...pointer, content: normalized.documents.slides };
    }
    if (typeof pointer.role === 'string' && Object.hasOwn(normalized.documents, pointer.role)) {
      const normalizedDoc = normalized.documents[/** @type {keyof typeof normalized.documents} */ (pointer.role)];
      if (normalizedDoc !== null) {
        return { ...pointer, content: normalizedDoc };
      }
    }
    return pointer;
  });
  return { ...source, pointers };
}


/** Resolve occurrences and references through the same authored address lookup. */
export function createOccurrenceRemapper(source, provenance) {
  if (!provenance) return (occurrence) => occurrence;
  const pointerDocKeys = buildPointerDocKeyMap(source);
  return (occurrence) => {
    const { location, ...address } = resolveAuthoredLocation(
      provenance, pointerDocKeys, occurrence.pointerLabel, occurrence.location, occurrence.plane,
    );
    return { ...occurrence, location, ...address };
  };
}

export function normalizeSource(source) {
  const composed = source?.composed;
  return composed && typeof composed === 'object' && !Array.isArray(composed)
    ? normalizeNarrativeModel(composed, source.slides ?? undefined)
    : null;
}

/** Add references from written appearance rows and the effective selection of a path. */
export function references190(source, normalized, extracted, occurrencesById, duplicateIds) {
  const hasUniqueTarget = (id) => occurrencesById.has(id) && !duplicateIds.has(id);
  const references = extracted.references.filter((ref) => {
    if (ref.relationType !== 'selects_scene' || !Object.hasOwn(normalized.variants, ref.sourceId)) return true;
    return !normalized.variants[ref.sourceId].pathId;
  }).map((ref) => {
    if (!ref.resolved && !ref.ambiguous && occurrencesById.get(ref.targetId)?.length > 1 && hasUniqueTarget(ref.targetId)) {
      return { ...ref, resolved: true };
    }
    return ref;
  });

  const add = (pointer, sourceId, targetId, type, field, yamlPath) => {
    if (typeof targetId !== 'string' || targetId.length === 0) return;
    references.push({
      sourceId,
      targetId,
      relationType: type,
      field,
      plane: pointer.plane,
      pointerLabel: pointer.label,
      location: { file: pointer.location.file, path: yamlPath },
      resolved: hasUniqueTarget(targetId),
      ambiguous: duplicateIds.has(targetId),
    });
  };

  const scenes = source.pointers.find(({ role, status }) => role === 'scenes' && status === 'loaded');
  const authoredScenes = source.composed.documents.scenes?.scenes;
  if (scenes && Array.isArray(authoredScenes)) {
    authoredScenes.forEach((scene, sceneIndex) => {
      if (typeof scene?.id !== 'string' || !Array.isArray(scene.appearances)) return;
      scene.appearances.forEach((appearance, index) => {
        if (typeof appearance?.character_ref !== 'string' || !appearance.character_ref) return;
        const character = appearance.character_ref;
        const base = `scenes[${sceneIndex}].appearances[${index}]`;
        add(scenes, scene.id, character, 'appears_in_scene', 'appearances.character_ref', `${base}.character_ref`);
        if (Array.isArray(appearance.on_transitions)) {
          appearance.on_transitions.forEach((target, transitionIndex) => {
            add(scenes, character, target, 'appears_on_transition', 'appearances.on_transitions',
              `${base}.on_transitions[${transitionIndex}]`);
          });
        }
      });
    });
  }

  const variants = source.pointers.find(({ role, status }) => role === 'variants' && status === 'loaded');
  const authoredVariants = source.composed.documents.variants?.variants;
  if (variants && Array.isArray(authoredVariants)) {
    authoredVariants.forEach((variant, index) => {
      if (typeof variant?.id !== 'string' || !Object.hasOwn(normalized.variants, variant.id)) return;
      const selection = normalized.variants[variant.id];
      if (!selection.pathId) return;
      for (const sceneId of selection.sceneIds ?? []) {
        add(variants, variant.id, sceneId, 'selects_scene', 'scene_ids', `variants[${index}].path_ref`);
      }
    });
  }
  return references;
}
