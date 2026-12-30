// SPDX-License-Identifier: Apache-2.0
// @ts-check
// Pure, browser-safe discovery and composition for Narrative 1.9.0 models.
// Imports only `yaml` and sibling pure helpers; no Node built-ins or workspace packages.

import YAML from 'yaml';
import { isNarrativeSideDirectory, isNarrativeSideFile } from './unread-files.mjs';

/** @typedef {'intent' | 'concepts' | 'claims' | 'evidence' | 'assets' | 'storyworld' | 'infographics' | 'scenes' | 'film' | 'screenplay' | 'script' | 'variants' | 'qa' | 'rehearsal' | 'views'} NarrativeKind */
/** @typedef {{ layer: string, code: string, severity: 'error' | 'warning', file: string, path: string, message: string, missingKind?: NarrativeKind, missingLanguage?: string, emptySlice?: string }} Finding */
/** @typedef {{ file: string, kind: NarrativeKind, plane: string, slice: string | null, file_prefix: string | null, language: string | null, content: Record<string, unknown> }} DiscoveredFile */

export const NARRATIVE_PLANE_ORDER = Object.freeze([
  'intent', 'knowledge', 'orchestration', 'delivery', 'assurance', 'presentation',
]);

const PLANE_ORDER_INDEX = new Map(NARRATIVE_PLANE_ORDER.map((plane, index) => [plane, index]));

/** @type {Readonly<Record<NarrativeKind, string>>} */
export const KIND_TO_PLANE = Object.freeze({
  intent: 'intent',
  concepts: 'knowledge',
  claims: 'knowledge',
  evidence: 'knowledge',
  assets: 'knowledge',
  storyworld: 'knowledge',
  infographics: 'knowledge',
  scenes: 'orchestration',
  film: 'orchestration',
  screenplay: 'orchestration',
  script: 'delivery',
  variants: 'delivery',
  qa: 'assurance',
  rehearsal: 'assurance',
  views: 'assurance',
});

/** @type {Readonly<Record<string, readonly string[]>>} */
export const DIVISIBLE_LISTS = Object.freeze({
  concepts: ['concepts'],
  claims: ['claims'],
  evidence: ['evidence'],
  infographics: ['infographics'],
  assets: ['assets', 'moodboards'],
  storyworld: [
    'characters', 'character_relations', 'story_events', 'thematic_throughlines',
    'story_facts', 'story_objects', 'locations', 'physical_connections',
  ],
  scenes: ['scenes'],
});

export const SCRIPT_ROW_LISTS = Object.freeze([
  'scenes', 'on_screen', 'on_slide', 'screenplay', 'record_titles', 'record_overlays',
  'character_wording', 'state_labels', 'ending_labels', 'posts', 'infographics',
]);

const SCRIPT_ROW_LIST_SET = new Set(SCRIPT_ROW_LISTS);
const NON_DIVISIBLE_ID_LISTS = Object.freeze({
  intent: ['goals'],
  variants: ['variants'],
  film: ['lines', 'shots'],
});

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

const LANGUAGE_TAG_RE = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8})*$/;
const YAML_ANY_CASE = /\.ya?ml$/i;
const YAML_LOWER = /\.ya?ml$/;
const WINDOWS_DRIVE = /^[A-Za-z]:/;

/** @param {unknown} value @returns {value is Record<string, unknown>} */
function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** @param {unknown} value @returns {string | null} */
function nonEmptyString(value) {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

/** @param {unknown} record @returns {string | null} */
function usableId(record) {
  return isRecord(record) ? nonEmptyString(record.id) : null;
}

/** @param {Record<string, unknown>} target @param {string} key @param {unknown} value */
function setOwn(target, key, value) {
  if (key === '__proto__') {
    Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true });
  } else {
    target[key] = value;
  }
}

/** @template K, V @param {Map<K, V[]>} map @param {K} key @param {V} value */
function pushMap(map, key, value) {
  let list = map.get(key);
  if (!list) {
    list = [];
    map.set(key, list);
  }
  list.push(value);
}

/**
 * Tree-clone any JSON/YAML value so aliased YAML nodes become independent objects.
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

/** @param {string} left @param {string} right */
function compareCodePoint(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

/** @param {string} segment */
function escapePointer(segment) {
  return segment.replace(/~/g, '~0').replace(/\//g, '~1');
}

/**
 * True when rawPath is a safe POSIX relative path strictly inside the model folder.
 * Backslashes are rejected so paths never shadow slash-separated keys.
 * @param {string} rawPath
 */
export function isSafeRelativePath(rawPath) {
  if (typeof rawPath !== 'string' || rawPath.length === 0 || rawPath.includes('\0') || rawPath.includes('\\')) {
    return false;
  }
  if (rawPath.startsWith('/') || WINDOWS_DRIVE.test(rawPath)) return false;
  for (const segment of rawPath.split('/')) {
    if (!segment || segment === '.' || segment === '..') return false;
  }
  return true;
}

/** @param {unknown} tag @returns {tag is string} */
export function isLanguageTag(tag) {
  return typeof tag === 'string' && LANGUAGE_TAG_RE.test(tag);
}

/** @param {string} tag */
export function normalizeLanguageTag(tag) {
  let afterSingleton = false;
  return tag.split('-').map((part, index) => {
    if (index === 0) return part.toLowerCase();
    if (afterSingleton || part.length === 1) {
      afterSingleton = true;
      return part.toLowerCase();
    }
    if (part.length === 4 && /^[A-Za-z]{4}$/.test(part)) return part[0].toUpperCase() + part.slice(1).toLowerCase();
    if (part.length === 2 && /^[A-Za-z]{2}$/.test(part)) return part.toUpperCase();
    return part.toLowerCase();
  }).join('-');
}

/** @param {string} text @returns {string[]} */
function splitNaturalRuns(text) {
  /** @type {string[]} */
  const runs = [];
  const re = /(\d+|[^0-9]+)/g;
  let match;
  while ((match = re.exec(text)) !== null) {
    const part = match[0];
    if (runs.length === 0 && part.charCodeAt(0) >= 48 && part.charCodeAt(0) <= 57) runs.push('');
    runs.push(part);
  }
  return runs;
}

/**
 * Strict total order for identifiers and keys: alternating runs of non-digits
 * (by code point) and digits (by numeric value), breaking ties by code point on the full string.
 * @param {string} left
 * @param {string} right
 */
export function compareIdOrKey(left, right) {
  if (left === right) return 0;
  const runsA = splitNaturalRuns(left);
  const runsB = splitNaturalRuns(right);
  const minLen = Math.min(runsA.length, runsB.length);
  for (let i = 0; i < minLen; i += 1) {
    const a = runsA[i];
    const b = runsB[i];
    if (i % 2 === 1) {
      const na = a.replace(/^0+/, '');
      const nb = b.replace(/^0+/, '');
      if (na.length !== nb.length) return na.length - nb.length;
      const cmp = compareCodePoint(na, nb);
      if (cmp !== 0) return cmp;
    } else {
      const cmp = compareCodePoint(a, b);
      if (cmp !== 0) return cmp;
    }
  }
  return runsA.length !== runsB.length ? runsA.length - runsB.length : compareCodePoint(left, right);
}

/** @param {string} code @param {string} file @param {string} path @param {string} message @returns {Finding} */
function loadError(code, file, path, message) {
  return { layer: 'load', code, severity: 'error', file, path, message };
}

/** @param {string} relPath */
function unreadError(relPath) {
  return loadError(
    'unread_model_file',
    relPath,
    'root',
    `Unread YAML file "${relPath}". Name a model file <kind>.yaml or <subject>.<kind>.yaml, name a slide file under slides in narrative.yaml, or move the file outside the model folder.`,
  );
}

/** @param {string} text */
function parseYamlRecord(text) {
  try {
    const cleaned = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
    const parsed = YAML.parse(cleaned);
    return isRecord(parsed) ? { data: detachClone(parsed) } : {};
  } catch (error) {
    return { error };
  }
}

/** @param {string} file @param {unknown} error */
function yamlParseError(file, error) {
  const reason = error instanceof Error ? ` ${error.message.trimEnd()}` : '';
  return loadError('parse_error', file, 'root', `"${file}" is no valid YAML.${reason}`);
}

/** @param {DiscoveredFile} entry @param {string} docPath @param {unknown} value */
function makeProvenance(entry, docPath, value) {
  return {
    file: entry.file,
    plane: entry.plane,
    layer: entry.kind,
    slice: entry.slice,
    file_prefix: entry.file_prefix,
    language: entry.language,
    path: docPath,
    authoredFields: isRecord(value) ? Object.keys(value) : [],
  };
}

/**
 * Record a model-wide identifier and report cross-file duplicates.
 * @param {unknown} item
 * @param {string} file
 * @param {string} pointer
 * @param {Map<string, string>} firstFileByRecordId
 * @param {Finding[]} findings
 */
function trackRecordId(item, file, pointer, firstFileByRecordId, findings) {
  const id = usableId(item);
  if (id === null) return;
  const seenFile = firstFileByRecordId.get(id);
  if (seenFile !== undefined && seenFile !== file) {
    findings.push(loadError('record_written_twice', file, pointer, `${id} is written in "${seenFile}" and in "${file}". Keep one.`));
  } else if (seenFile === undefined) {
    firstFileByRecordId.set(id, file);
  }
}

/** @param {string} listName @param {unknown} row @returns {{ key: string | null, display: string, sortParts: string[] }} */
function scriptRowKey(listName, row) {
  if (!isRecord(row)) return { key: null, display: '', sortParts: [''] };
  if (listName === 'on_slide') {
    const k = nonEmptyString(row.slide_ref) ?? nonEmptyString(row.scene_ref);
    return { key: k, display: k ?? '', sortParts: [k ?? ''] };
  }
  if (listName === 'state_labels') {
    const variable = nonEmptyString(row.variable);
    const hasVal = Object.hasOwn(row, 'value') && row.value !== undefined && row.value !== null;
    if (!variable || !hasVal) return { key: null, display: '', sortParts: [variable ?? '', ''] };
    const valStr = String(row.value);
    return { key: `${variable}\0${valStr}`, display: `${variable}=${valStr}`, sortParts: [variable, valStr] };
  }
  const field = Object.hasOwn(SCRIPT_SIMPLE_KEYS, listName) ? SCRIPT_SIMPLE_KEYS[listName] : null;
  if (field !== null) {
    const k = nonEmptyString(row[field]);
    return { key: k, display: k ?? '', sortParts: [k ?? ''] };
  }
  return { key: null, display: '', sortParts: [''] };
}

/** @param {unknown} a @param {unknown} b */
function compareDividedRecord(a, b) {
  const idA = usableId(a);
  const idB = usableId(b);
  if (idA !== null && idB !== null) return compareIdOrKey(idA, idB);
  if (idA !== null) return -1;
  if (idB !== null) return 1;
  const recA = isRecord(a) ? a : null;
  const recB = isRecord(b) ? b : null;
  if (recA && !recB) return -1;
  if (!recA && recB) return 1;
  if (!recA || !recB) return 0;
  for (const field of ['name', 'from_location_ref', 'to_location_ref']) {
    const valA = typeof recA[field] === 'string' ? recA[field] : '';
    const valB = typeof recB[field] === 'string' ? recB[field] : '';
    const cmp = field === 'name' ? compareCodePoint(valA, valB) : compareIdOrKey(valA, valB);
    if (cmp !== 0) return cmp;
  }
  return 0;
}

/** @param {DiscoveredFile[]} activeFiles @param {(entry: DiscoveredFile) => unknown} getContainer @param {string} key */
function findMalformedList(activeFiles, getContainer, key) {
  for (const entry of activeFiles) {
    const container = getContainer(entry);
    if (isRecord(container) && Object.hasOwn(container, key) && !Array.isArray(container[key])) {
      return { entry, value: container[key] };
    }
  }
  return null;
}

/** @param {DiscoveredFile} addedFile @param {DiscoveredFile} owner @param {ReadonlySet<string>} allowedKeys @param {Finding[]} findings */
function validateAddedFileKeys(addedFile, owner, allowedKeys, findings) {
  if (Object.hasOwn(addedFile.content, 'version') && addedFile.content.version !== owner.content.version) {
    findings.push(loadError(
      'file_version_differs',
      addedFile.file,
      '/version',
      `"${addedFile.file}" says version ${String(addedFile.content.version)}, and "${owner.file}" says ${String(owner.content.version)}. Remove the version from "${addedFile.file}".`,
    ));
  }
  for (const key of Object.keys(addedFile.content).sort(compareCodePoint)) {
    if (!allowedKeys.has(key)) {
      findings.push(loadError(
        'value_of_whole_document',
        addedFile.file,
        `/${escapePointer(key)}`,
        `"${addedFile.file}" writes ${key}, which belongs to the whole document. Move it to "${owner.file}".`,
      ));
    }
  }
}

/**
 * Discover Narrative 1.9.0 model files from a relativePath -> text map.
 * @param {ReadonlyMap<string, string | null>} files
 */
export function discoverNarrativeFiles(files) {
  /** @type {Finding[]} */
  const findings = [];
  /** @type {Map<string, string | null>} */
  const safeFiles = new Map();

  for (const [rawPath, text] of files) {
    if (!isSafeRelativePath(rawPath)) {
      findings.push(loadError('unsafe_model_path', rawPath, 'root', `"${rawPath}" is no safe path inside the model folder.`));
      continue;
    }
    safeFiles.set(rawPath, text);
  }
  findings.sort((a, b) => compareCodePoint(a.file, b.file));

  const sortedPaths = [...safeFiles.keys()].sort(compareCodePoint);
  const nestedRoots = new Set(
    sortedPaths
      .filter((relPath) => relPath.endsWith('/narrative.yaml'))
      .map((relPath) => relPath.slice(0, -'narrative.yaml'.length)),
  );

  /** @param {string} relPath */
  const inNestedModel = (relPath) => {
    if (nestedRoots.size === 0) return false;
    for (let idx = relPath.indexOf('/'); idx !== -1; idx = relPath.indexOf('/', idx + 1)) {
      if (nestedRoots.has(relPath.slice(0, idx + 1))) return true;
    }
    return false;
  };

  /** @type {Record<string, unknown>} */
  let manifest = {};
  const manifestText = safeFiles.get('narrative.yaml');
  if (manifestText === undefined || manifestText === null) {
    findings.push(loadError('missing_model_file', 'narrative.yaml', 'root', 'The model has no "narrative.yaml". Every narrative needs one.'));
  } else {
    const parsed = parseYamlRecord(manifestText);
    if (!parsed.data) {
      findings.push(yamlParseError('narrative.yaml', parsed.error));
    } else {
      manifest = parsed.data;
    }
  }

  if (Object.hasOwn(manifest, 'planes')) {
    findings.push(loadError(
      'manifest_lists_files',
      'narrative.yaml',
      '/planes',
      'narrative.yaml lists model files under planes, but release 1.9.0 finds files by their names. Remove planes, or run schema-update --from 1.8.15 --to 1.9.0 on the earlier version of the model.',
    ));
  }

  /** @type {string[]} */
  const slices = [];
  /** @type {Array<{ name: string, index: number }>} */
  const declaredSliceEntries = [];
  const rawSlices = Array.isArray(manifest.slices) ? manifest.slices : [];
  rawSlices.forEach((entry, index) => {
    if (typeof entry === 'string' && entry.length > 0) {
      slices.push(entry);
      if (!PLANE_ORDER_INDEX.has(entry) && !isNarrativeSideDirectory(entry) && !entry.includes('/') && !entry.includes('\\')) {
        declaredSliceEntries.push({ name: entry, index });
      }
    }
  });
  const declaredSliceSet = new Set(declaredSliceEntries.map((item) => item.name));
  const sliceOrder = new Map(slices.map((name, index) => [name, index]));
  const slidesRelPath = typeof manifest.slides === 'string' && isSafeRelativePath(manifest.slides) ? manifest.slides : null;

  /** @type {Set<string>} */
  const reportedStrayFolders = new Set();
  let undiscoveredScenes = false;
  /** @type {Map<string, string>} */
  const seenStemToFile = new Map();
  /** @type {Map<string, number>} */
  const sliceModelCounts = new Map();
  /** @type {Array<DiscoveredFile & { scopeGroup: number, scopeOrder: number }>} */
  const discoveredEntries = [];

  /** @param {string} folder @param {string} message */
  const reportStray = (folder, message) => {
    if (!reportedStrayFolders.has(folder)) {
      reportedStrayFolders.add(folder);
      findings.push(loadError('stray_model_folder', folder, 'root', message));
    }
  };

  for (const relPath of sortedPaths) {
    if (relPath === 'narrative.yaml' || inNestedModel(relPath) || relPath === slidesRelPath) continue;

    const parts = relPath.split('/');
    const fileName = parts[parts.length - 1] ?? '';
    if (!YAML_ANY_CASE.test(fileName)) continue;
    if (parts.length > 1 && isNarrativeSideDirectory(parts[0] ?? '')) continue;
    if (isNarrativeSideFile(relPath, { includeSlides: false, presentationPlane: true, caseSensitiveYaml: true })) continue;

    if (parts.length === 2 && parts[0] === 'motion') {
      findings.push(unreadError(relPath));
      continue;
    }

    if (parts.length > 1 && !PLANE_ORDER_INDEX.has(parts[0]) && !declaredSliceSet.has(parts[0])
      && /(?:^|\.)scenes\.ya?ml$/.test(fileName)) undiscoveredScenes = true;

    if (parts.length === 2 && !PLANE_ORDER_INDEX.has(parts[0]) && !declaredSliceSet.has(parts[0])) {
      reportStray(parts[0], `Folder "${parts[0]}" holds YAML files, but it is no plane folder and no slice. Add it to slices in narrative.yaml, or move it outside the model folder.`);
      continue;
    }
    if (parts.length >= 3) {
      const top = parts[0];
      const knownTop = PLANE_ORDER_INDEX.has(top) || declaredSliceSet.has(top);
      const strayFolder = knownTop ? parts.slice(0, -1).join('/') : top;
      reportStray(
        strayFolder,
        knownTop
          ? `Folder "${strayFolder}" holds YAML files, but plane folders and slices have no folders inside. Move the files to "${top}", or outside the model folder.`
          : `Folder "${top}" holds YAML files, but it is no plane folder and no slice. Add it to slices in narrative.yaml, or move it outside the model folder.`,
      );
      continue;
    }

    if (!YAML_LOWER.test(fileName)) {
      findings.push(unreadError(relPath));
      continue;
    }

    const dirPrefix = parts.length === 2 ? `${parts[0]}/` : '';
    const stem = fileName.replace(YAML_LOWER, '');
    const stemKey = `${dirPrefix}${stem}`;
    const existingForStem = seenStemToFile.get(stemKey);
    if (existingForStem !== undefined) {
      findings.push(loadError('duplicate_file_name', relPath, 'root', `"${existingForStem}" and "${relPath}" differ only in the ending. Keep one.`));
      continue;
    }
    seenStemToFile.set(stemKey, relPath);

    const lastDot = stem.lastIndexOf('.');
    const lastPart = lastDot === -1 ? stem : stem.slice(lastDot + 1);
    const beforeLast = lastDot === -1 ? null : stem.slice(0, lastDot);
    const folder = parts.length === 2 ? parts[0] : null;
    const isPlaneFolder = folder !== null && PLANE_ORDER_INDEX.has(folder);
    const slice = folder !== null && declaredSliceSet.has(folder) ? folder : null;

    /** @type {NarrativeKind | null} */
    let kind = null;
    /** @type {string | null} */
    let filePrefix = null;
    /** @type {string | null} */
    let language = null;

    if (lastPart === 'script') {
      const prevDot = beforeLast === null ? -1 : beforeLast.lastIndexOf('.');
      const langCandidate = beforeLast === null ? null : prevDot === -1 ? beforeLast : beforeLast.slice(prevDot + 1);
      const subject = beforeLast === null || prevDot === -1 ? null : beforeLast.slice(0, prevDot);

      if (langCandidate === null || !isLanguageTag(langCandidate)) {
        const rawText = safeFiles.get(relPath);
        let exampleLang = 'en-GB';
        if (typeof rawText === 'string') {
          const parsed = parseYamlRecord(rawText);
          const voiceLang = isRecord(parsed.data?.voice) ? parsed.data.voice.language : null;
          if (isLanguageTag(voiceLang)) exampleLang = normalizeLanguageTag(voiceLang);
        }
        findings.push(loadError(
          'script_file_without_language',
          relPath,
          'root',
          `"${relPath}" names no language. Name a script after its language, such as "${exampleLang}.script.yaml".`,
        ));
        continue;
      }
      if (subject === '') {
        findings.push(unreadError(relPath));
        continue;
      }
      kind = 'script';
      language = normalizeLanguageTag(langCandidate);
      filePrefix = subject;
    } else if (Object.hasOwn(KIND_TO_PLANE, lastPart)) {
      if (beforeLast === '') {
        findings.push(unreadError(relPath));
        continue;
      }
      kind = /** @type {NarrativeKind} */ (lastPart);
      filePrefix = beforeLast;
    } else {
      findings.push(unreadError(relPath));
      continue;
    }

    const expectedPlane = KIND_TO_PLANE[kind];
    if (isPlaneFolder && folder !== expectedPlane) {
      findings.push(loadError(
        'layer_in_wrong_plane_folder',
        relPath,
        'root',
        `"${relPath}" holds ${kind}, which belong to the folder "${expectedPlane}". Move the file there, to the model folder or to a slice.`,
      ));
      continue;
    }

    if (slice !== null) sliceModelCounts.set(slice, (sliceModelCounts.get(slice) ?? 0) + 1);

    if (filePrefix !== null && kind !== 'script' && !Object.hasOwn(DIVISIBLE_LISTS, kind)) {
      findings.push(loadError('layer_not_divisible', relPath, 'root', `"${relPath}": the ${kind} document is one file. Move its content to "${kind}.yaml".`));
      continue;
    }

    const rawText = safeFiles.get(relPath);
    /** @type {Record<string, unknown>} */
    let content = {};
    if (typeof rawText === 'string') {
      const parsed = parseYamlRecord(rawText);
      if (!parsed.data) {
        findings.push(yamlParseError(relPath, parsed.error));
        continue;
      }
      content = parsed.data;
    }

    const scopeGroup = folder === null ? 0 : isPlaneFolder ? 1 : 2;
    const scopeOrder = scopeGroup === 0
      ? 0
      : scopeGroup === 1
        ? (PLANE_ORDER_INDEX.get(folder) ?? Number.MAX_SAFE_INTEGER)
        : (sliceOrder.get(/** @type {string} */ (slice)) ?? Number.MAX_SAFE_INTEGER);

    discoveredEntries.push({ file: relPath, kind, plane: expectedPlane, slice, file_prefix: filePrefix, language, content, scopeGroup, scopeOrder });
  }

  for (const { name, index } of declaredSliceEntries) {
    if ((sliceModelCounts.get(name) ?? 0) === 0) {
      findings.push({ ...loadError(
        'slice_without_files',
        'narrative.yaml',
        `/slices/${index}`,
        `Slice "${name}" is declared, but its folder holds no model file. Add a file there or remove the name from slices.`,
      ), emptySlice: name });
    }
  }

  discoveredEntries.sort(
    (a, b) =>
      a.scopeGroup - b.scopeGroup ||
      a.scopeOrder - b.scopeOrder ||
      (a.file_prefix === null ? 0 : 1) - (b.file_prefix === null ? 0 : 1) ||
      compareCodePoint(a.file, b.file),
  );

  return {
    manifest,
    slices,
    undiscoveredScenes,
    files: discoveredEntries.map(({ file, kind, plane, slice, file_prefix, language, content }) => ({
      file, kind, plane, slice, file_prefix, language, content,
    })),
    findings,
  };
}

/**
 * Compose discovered Narrative 1.9.0 files into one composed model plus authored provenance.
 * @param {ReturnType<typeof discoverNarrativeFiles>} discovered
 */
export function composeNarrative(discovered) {
  const manifest = isRecord(discovered?.manifest) ? detachClone(discovered.manifest) : {};
  const files = Array.isArray(discovered?.files) ? discovered.files : [];
  const findings = Array.isArray(discovered?.findings) ? [...discovered.findings] : [];

  /** @type {Partial<Record<Exclude<NarrativeKind, 'script'>, Record<string, unknown>>>} */
  const documents = {};
  /** @type {Map<string, Record<string, unknown>>} */
  const rawScripts = new Map();
  /** @type {Record<string, ReturnType<typeof makeProvenance>>} */
  const provenance = {};

  /** @type {Map<NarrativeKind, DiscoveredFile[]>} */
  const nonScriptGroups = new Map();
  /** @type {Map<string, DiscoveredFile[]>} */
  const scriptGroups = new Map();

  for (const entry of files) {
    if (entry.kind === 'script') pushMap(scriptGroups, entry.language ?? '', entry);
    else pushMap(nonScriptGroups, entry.kind, entry);
  }

  /** @type {Map<string, string>} */
  const firstFileByRecordId = new Map();
  /** @type {Set<string>} */
  const skippedKinds = new Set();

  for (const [kind, group] of nonScriptGroups) {
    const owners = group.filter((entry) => entry.file_prefix === null);
    const added = group.filter((entry) => entry.file_prefix !== null);
    const divisibleLists = Object.hasOwn(DIVISIBLE_LISTS, kind) ? DIVISIBLE_LISTS[kind] : null;

    if (owners.length === 0) {
      skippedKinds.add(kind);
      if (added[0]) {
        findings.push({ ...loadError(
          'layer_owner_missing',
          added[0].file,
          'root',
          `"${added[0].file}" adds records to the ${kind} document, but no "${kind}.yaml" exists. Create it, or drop the subject from the file name.`,
        ), missingKind: kind });
      }
      continue;
    }

    const owner = owners[0];
    for (const extraOwner of owners.slice(1)) {
      const tail = divisibleLists
        ? `Keep one file without a subject and give the other a subject, such as "repairs.${kind}.yaml".`
        : 'Keep one file without a subject and move the content of the other into it.';
      findings.push(loadError('duplicate_layer_owner', extraOwner.file, 'root', `"${owner.file}" and "${extraOwner.file}" both own the ${kind} document. ${tail}`));
    }

    const allowedAddedKeys = new Set(['version', ...(divisibleLists ?? [])]);
    for (const addedFile of added) validateAddedFileKeys(addedFile, owner, allowedAddedKeys, findings);

    /** @type {Record<string, unknown>} */
    const composedDoc = detachClone(owner.content);
    setOwn(provenance, `${kind}#`, makeProvenance(owner, '', owner.content));

    if (!divisibleLists) {
      const idLists = Object.hasOwn(NON_DIVISIBLE_ID_LISTS, kind)
        ? NON_DIVISIBLE_ID_LISTS[/** @type {keyof typeof NON_DIVISIBLE_ID_LISTS} */ (kind)]
        : [];
      for (const listName of idLists) {
        const items = Array.isArray(owner.content[listName]) ? owner.content[listName] : [];
        items.forEach((item, sourceIndex) => {
          trackRecordId(item, owner.file, `/${escapePointer(listName)}/${sourceIndex}/id`, firstFileByRecordId, findings);
        });
      }
      documents[/** @type {Exclude<NarrativeKind, 'script'>} */ (kind)] = composedDoc;
      continue;
    }

    const activeFiles = [owner, ...added];

    if (kind === 'scenes') {
      if (activeFiles.length === 1 && !discovered.undiscoveredScenes && Object.hasOwn(owner.content, 'linear_scene_order')) {
        findings.push(loadError('linear_scene_order_unneeded', owner.file, '/linear_scene_order', `One scenes file uses the order of its scenes list. Remove linear_scene_order from "${owner.file}".`));
      }

      const malformedScenes = findMalformedList(activeFiles, (entry) => entry.content, 'scenes');
      if (malformedScenes) {
        setOwn(composedDoc, 'scenes', detachClone(malformedScenes.value));
        setOwn(provenance, 'scenes#/scenes', makeProvenance(malformedScenes.entry, '/scenes', malformedScenes.value));
        documents.scenes = composedDoc;
        continue;
      }

      /** @type {Array<{ item: unknown, entry: DiscoveredFile, sourceIndex: number }>} */
      const collected = [];
      for (const entry of activeFiles) {
        const list = Array.isArray(entry.content.scenes) ? entry.content.scenes : [];
        list.forEach((item, sourceIndex) => {
          trackRecordId(item, entry.file, `/scenes/${sourceIndex}/id`, firstFileByRecordId, findings);
          collected.push({ item: detachClone(item), entry, sourceIndex });
        });
      }

      let ordered = collected;
      if (activeFiles.length > 1) {
        const rawOrder = owner.content.linear_scene_order;
        if (!Array.isArray(rawOrder)) {
          const quotedFiles = activeFiles.map((f) => `"${f.file}"`).join(', ');
          findings.push(loadError('linear_scene_order_missing', owner.file, 'root', `Scenes are divided between ${quotedFiles}. List every scene once in linear_scene_order in "${owner.file}".`));
          ordered = [...collected].sort((a, b) => compareDividedRecord(a.item, b.item));
        } else {
          /** @type {Map<string, typeof collected>} */
          const byId = new Map();
          for (const rec of collected) {
            const id = usableId(rec.item);
            if (id !== null) pushMap(byId, id, rec);
          }
          /** @type {Set<string>} */
          const seenInOrder = new Set();
          /** @type {typeof collected} */
          const reordered = [];
          rawOrder.forEach((sceneId, idx) => {
            if (typeof sceneId !== 'string') return;
            const bucket = byId.get(sceneId);
            if (!bucket) {
              findings.push(loadError('linear_scene_order_unknown_scene', owner.file, `/linear_scene_order/${idx}`, `linear_scene_order names ${sceneId}, which no scenes file holds.`));
              return;
            }
            if (!seenInOrder.has(sceneId)) {
              seenInOrder.add(sceneId);
              reordered.push(...bucket);
            }
          });
          const missing = [...byId.keys()].filter((id) => !seenInOrder.has(id)).sort(compareIdOrKey);
          if (missing.length > 0) {
            findings.push(loadError('linear_scene_order_incomplete', owner.file, '/linear_scene_order', `linear_scene_order leaves out ${missing.join(', ')}. List every scene once.`));
            for (const id of missing) reordered.push(...(byId.get(id) ?? []));
          }
          for (const rec of collected) {
            if (usableId(rec.item) === null) reordered.push(rec);
          }
          ordered = reordered;
        }
      }

      if (ordered.length > 0 || Array.isArray(owner.content.scenes)) {
        composedDoc.scenes = ordered.map((rec) => rec.item);
        ordered.forEach((rec, composedIndex) => {
          setOwn(provenance, `scenes#/scenes/${composedIndex}`, makeProvenance(rec.entry, `/scenes/${rec.sourceIndex}`, rec.item));
        });
      }
      documents.scenes = composedDoc;
      continue;
    }

    for (const listName of divisibleLists) {
      const escaped = escapePointer(listName);
      const malformed = findMalformedList(activeFiles, (entry) => entry.content, listName);
      if (malformed) {
        setOwn(composedDoc, listName, detachClone(malformed.value));
        setOwn(provenance, `${kind}#/${escaped}`, makeProvenance(malformed.entry, `/${escaped}`, malformed.value));
        continue;
      }

      /** @type {Array<{ item: unknown, entry: DiscoveredFile, sourceIndex: number }>} */
      const collected = [];
      let filesContributing = 0;
      let anyHasList = false;

      for (const entry of activeFiles) {
        if (Object.hasOwn(entry.content, listName) && Array.isArray(entry.content[listName])) {
          anyHasList = true;
          const items = entry.content[listName];
          if (items.length > 0) filesContributing += 1;
          items.forEach((item, sourceIndex) => {
            trackRecordId(item, entry.file, `/${escaped}/${sourceIndex}/id`, firstFileByRecordId, findings);
            collected.push({ item: detachClone(item), entry, sourceIndex });
          });
        }
      }

      if (!anyHasList) continue;
      const finalItems = filesContributing > 1 ? [...collected].sort((a, b) => compareDividedRecord(a.item, b.item)) : collected;
      setOwn(composedDoc, listName, finalItems.map((rec) => rec.item));
      finalItems.forEach((rec, composedIndex) => {
        setOwn(provenance, `${kind}#/${escaped}/${composedIndex}`, makeProvenance(rec.entry, `/${escaped}/${rec.sourceIndex}`, rec.item));
      });
    }

    documents[/** @type {Exclude<NarrativeKind, 'script'>} */ (kind)] = composedDoc;
  }

  const allowedScriptTopKeys = new Set(['version', 'script']);
  for (const [lang, group] of scriptGroups) {
    const owners = group.filter((entry) => entry.file_prefix === null);
    const added = group.filter((entry) => entry.file_prefix !== null);

    if (owners.length === 0) {
      if (added[0]) {
        findings.push({ ...loadError(
          'layer_owner_missing',
          added[0].file,
          'root',
          `"${added[0].file}" adds rows to the ${lang} script, but no "${lang}.script.yaml" exists. Create it, or drop the subject from the file name.`,
        ), missingKind: 'script', missingLanguage: lang });
      }
      continue;
    }

    const owner = owners[0];
    for (const extraOwner of owners.slice(1)) {
      findings.push(loadError(
        'duplicate_script_owner',
        extraOwner.file,
        'root',
        `"${owner.file}" and "${extraOwner.file}" both own the ${lang} script. Keep one file without a subject and give the other a subject, such as "repairs.${lang}.script.yaml".`,
      ));
    }

    const voiceLang = isRecord(owner.content.voice) ? owner.content.voice.language : undefined;
    if (typeof voiceLang === 'string') {
      const normalizedVoice = isLanguageTag(voiceLang) ? normalizeLanguageTag(voiceLang) : null;
      if (normalizedVoice !== lang) {
        findings.push(loadError('script_language_mismatch', owner.file, '/voice/language', `"${owner.file}" is named for ${lang}, but its voice.language is ${voiceLang}. Change one of them.`));
      }
    }

    for (const addedFile of added) {
      validateAddedFileKeys(addedFile, owner, allowedScriptTopKeys, findings);
      if (isRecord(addedFile.content.script)) {
        for (const subKey of Object.keys(addedFile.content.script).sort(compareCodePoint)) {
          if (!SCRIPT_ROW_LIST_SET.has(subKey)) {
            findings.push(loadError('value_of_whole_document', addedFile.file, `/script/${escapePointer(subKey)}`, `"${addedFile.file}" writes script.${subKey}, which belongs to the whole document. Move it to "${owner.file}".`));
          }
        }
      }
    }

    /** @type {Record<string, unknown>} */
    const composedDoc = detachClone(owner.content);
    setOwn(provenance, `script:${lang}#`, makeProvenance(owner, '', owner.content));

    const activeFiles = [owner, ...added];
    const malformedContainer = activeFiles.find((entry) => Object.hasOwn(entry.content, 'script') && !isRecord(entry.content.script));
    if (malformedContainer) {
      const badValue = malformedContainer.content.script;
      setOwn(composedDoc, 'script', detachClone(badValue));
      setOwn(provenance, `script:${lang}#/script`, makeProvenance(malformedContainer, '/script', badValue));
      rawScripts.set(lang, composedDoc);
      continue;
    }

    /** @type {Record<string, unknown>} */
    const composedScript = isRecord(composedDoc.script) ? composedDoc.script : {};
    if (!isRecord(composedDoc.script) && added.some((f) => isRecord(f.content.script))) {
      composedDoc.script = composedScript;
    }

    for (const listName of SCRIPT_ROW_LISTS) {
      const escaped = escapePointer(listName);
      const malformed = findMalformedList(activeFiles, (entry) => entry.content.script, listName);
      if (malformed) {
        setOwn(composedScript, listName, detachClone(malformed.value));
        setOwn(provenance, `script:${lang}#/script/${escaped}`, makeProvenance(malformed.entry, `/script/${escaped}`, malformed.value));
        continue;
      }

      /** @type {Array<{ item: unknown, entry: DiscoveredFile, sourceIndex: number, key: string | null, sortParts: string[] }>} */
      const collected = [];
      /** @type {Map<string, string>} */
      const firstFileByRowKey = new Map();
      let filesContributing = 0;
      let anyHasList = false;

      for (const entry of activeFiles) {
        const scriptObj = isRecord(entry.content.script) ? entry.content.script : null;
        if (scriptObj && Object.hasOwn(scriptObj, listName) && Array.isArray(scriptObj[listName])) {
          anyHasList = true;
          const rows = scriptObj[listName];
          if (rows.length > 0) filesContributing += 1;
          rows.forEach((row, sourceIndex) => {
            const { key, display, sortParts } = scriptRowKey(listName, row);
            if (key !== null) {
              const seenFile = firstFileByRowKey.get(key);
              if (seenFile !== undefined && seenFile !== entry.file) {
                findings.push(loadError('row_written_twice', entry.file, `/script/${escaped}/${sourceIndex}`, `The row for ${display} in script.${listName} is written in "${seenFile}" and in "${entry.file}". Keep one.`));
              } else if (seenFile === undefined) {
                firstFileByRowKey.set(key, entry.file);
              }
            }
            collected.push({ item: detachClone(row), entry, sourceIndex, key, sortParts });
          });
        }
      }

      if (!anyHasList) continue;
      const finalRows = filesContributing > 1
        ? [...collected].sort((a, b) => {
            const hasKeyCmp = (a.key !== null ? 0 : 1) - (b.key !== null ? 0 : 1);
            if (hasKeyCmp !== 0) return hasKeyCmp;
            const len = Math.max(a.sortParts.length, b.sortParts.length);
            for (let i = 0; i < len; i += 1) {
              const cmp = compareIdOrKey(a.sortParts[i] ?? '', b.sortParts[i] ?? '');
              if (cmp !== 0) return cmp;
            }
            return 0;
          })
        : collected;

      setOwn(composedScript, listName, finalRows.map((rec) => rec.item));
      finalRows.forEach((rec, composedIndex) => {
        setOwn(provenance, `script:${lang}#/script/${escaped}/${composedIndex}`, makeProvenance(rec.entry, `/script/${escaped}/${rec.sourceIndex}`, rec.item));
      });
    }

    rawScripts.set(lang, composedDoc);
  }

  for (const requiredKind of /** @type {const} */ (['intent', 'scenes'])) {
    if (!documents[requiredKind] && !skippedKinds.has(requiredKind)) {
      findings.push({
        ...loadError('missing_model_file', 'narrative.yaml', 'root', `The model has no "${requiredKind}.yaml". Every narrative needs one.`),
        missingKind: requiredKind,
      });
    }
  }

  const scriptLangs = [...rawScripts.keys()].sort(compareCodePoint);
  const scriptLangSet = new Set(scriptLangs);
  /** @type {string | null} */
  let primaryLanguage = null;
  const manifestPrimary = nonEmptyString(manifest.primary_language);

  if (manifestPrimary !== null) {
    const normalizedPrimary = isLanguageTag(manifestPrimary) ? normalizeLanguageTag(manifestPrimary) : manifestPrimary;
    if (scriptLangSet.has(normalizedPrimary)) {
      primaryLanguage = normalizedPrimary;
    } else {
      const foundSuffix = scriptLangs.length > 0 ? ` Languages found: ${scriptLangs.join(', ')}.` : '';
      findings.push({
        ...loadError('primary_language_without_script', 'narrative.yaml', '/primary_language', `primary_language is ${manifestPrimary}, but no script file has that language.${foundSuffix}`),
        missingKind: 'script',
        missingLanguage: normalizedPrimary,
      });
    }
  } else if (scriptLangs.length === 1) {
    primaryLanguage = scriptLangs[0];
  } else if (scriptLangs.length > 1) {
    const intentLang = isRecord(documents.intent?.constraints) ? documents.intent.constraints.language : null;
    const normalizedIntent = isLanguageTag(intentLang) ? normalizeLanguageTag(intentLang) : null;
    if (normalizedIntent !== null && scriptLangSet.has(normalizedIntent)) {
      primaryLanguage = normalizedIntent;
    } else {
      findings.push(loadError('primary_language_missing', 'narrative.yaml', 'root', `The model has scripts in ${scriptLangs.join(', ')}. Name the main one in primary_language.`));
    }
  }

  /** @type {Record<string, Record<string, unknown>>} */
  const scripts = {};
  if (primaryLanguage !== null && rawScripts.has(primaryLanguage)) {
    setOwn(scripts, primaryLanguage, /** @type {Record<string, unknown>} */ (rawScripts.get(primaryLanguage)));
  }
  for (const lang of scriptLangs) {
    if (lang !== primaryLanguage) setOwn(scripts, lang, /** @type {Record<string, unknown>} */ (rawScripts.get(lang)));
  }

  return { manifest, documents, scripts, primaryLanguage, provenance, findings };
}
