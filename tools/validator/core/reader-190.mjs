// SPDX-License-Identifier: Apache-2.0
// @ts-check

import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import {
  KIND_TO_PLANE,
  NARRATIVE_PLANE_ORDER,
  composeNarrative,
  discoverNarrativeFiles,
  isLanguageTag,
  isSafeRelativePath,
  normalizeLanguageTag,
} from './discovery-190.mjs';
import { isNarrativeSideDirectory, isNarrativeSideFile } from './unread-files.mjs';
import { storyPointerRequired } from './story-release.mjs';

/** @type {ReadonlySet<string>} */
const PLANE_FOLDER_SET = new Set(NARRATIVE_PLANE_ORDER);
const YAML_ANY_CASE = /\.ya?ml$/i;
const YAML_LOWER = /\.ya?ml$/;

/**
 * @param {string} left
 * @param {string} right
 * @returns {number}
 */
function compareCodePoint(left, right) {
  if (left < right) {
    return -1;
  }
  if (left > right) {
    return 1;
  }
  return 0;
}

/**
 * @param {string} targetReal
 * @param {string} rootReal
 * @returns {boolean}
 */
function isInsideRoot(targetReal, rootReal) {
  return targetReal === rootReal || targetReal.startsWith(`${rootReal}${path.sep}`);
}

/**
 * @param {string} code
 * @param {string} file
 * @param {string} message
 * @param {string} [findingPath]
 */
function makeLoadFinding(code, file, message, findingPath = 'root') {
  return {
    layer: 'load',
    code,
    severity: /** @type {const} */ ('error'),
    file,
    path: findingPath,
    message,
  };
}

function isSliceFolder(name) {
  return name.length > 0 && !PLANE_FOLDER_SET.has(name) && !isNarrativeSideDirectory(name)
    && !name.includes('/') && !name.includes('\\');
}

/**
 * List folders and read candidate YAML files from disk for a 1.9.0 model without following symlinks
 * or escaping the model root directory.
 *
 * @param {string} rootDir
 * @param {string} rootRealPath
 * @param {string} manifestFile
 * @param {string} rawManifest
 * @param {Record<string, unknown>} root
 */
function collectDiskFiles190(rootDir, rootRealPath, manifestFile, rawManifest, root) {
  /** @type {Map<string, string | null>} */
  const filesMap = new Map([['narrative.yaml', rawManifest]]);
  /** @type {Array<{ layer: string, code: string, severity: 'error' | 'warning', file: string, path: string, message: string }>} */
  const diskFindings = [];
  const unavailableFiles = new Set();
  const unavailableFolders = new Set();

  /** @type {Set<string>} */
  const declaredSliceSet = new Set();
  if (Array.isArray(root.slices)) {
    for (const entry of root.slices) {
      if (typeof entry === 'string' && isSliceFolder(entry)) {
        declaredSliceSet.add(entry);
      }
    }
  }
  const slidesRelPath =
    typeof root.slides === 'string' && isSafeRelativePath(root.slides) ? root.slides : null;

  /** @param {string} relativeDir */
  function visit(relativeDir) {
    const currentDir = relativeDir ? path.join(rootDir, ...relativeDir.split('/')) : rootDir;
    let entries;
    try {
      entries = fs.readdirSync(currentDir, { withFileTypes: true });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      const target = relativeDir || '.';
      diskFindings.push(makeLoadFinding('read_error', target, `Cannot read folder "${target}": ${reason}`));
      unavailableFolders.add(target);
      return;
    }

    entries.sort((left, right) => compareCodePoint(left.name, right.name));

    if (
      relativeDir !== '' &&
      entries.some((entry) => entry.name === 'narrative.yaml' && !entry.isSymbolicLink() && entry.isFile())
    ) {
      filesMap.set(`${relativeDir}/narrative.yaml`, null);
      return;
    }

    for (const entry of entries) {
      if (!relativeDir && (entry.name === manifestFile || entry.name === 'narrative.yaml')) {
        continue;
      }
      if (!relativeDir && isNarrativeSideDirectory(entry.name)) {
        continue;
      }
      const relPath = relativeDir ? `${relativeDir}/${entry.name}` : entry.name;
      if (!isSafeRelativePath(relPath)) {
        filesMap.set(relPath, null);
        continue;
      }
      if (relPath === slidesRelPath) {
        filesMap.set(relPath, null);
        continue;
      }

      const fullPath = path.join(rootDir, ...relPath.split('/'));
      if (entry.isSymbolicLink()) {
        const isModelSlot = !relativeDir && (PLANE_FOLDER_SET.has(entry.name) || declaredSliceSet.has(entry.name));
        if (isModelSlot || YAML_ANY_CASE.test(entry.name)) {
          diskFindings.push(linkFinding(relPath));
          (isModelSlot ? unavailableFolders : unavailableFiles).add(relPath);
        }
        continue;
      }

      if (entry.isDirectory()) {
        let dirReal;
        try {
          dirReal = fs.realpathSync(fullPath);
        } catch (error) {
          const reason = error instanceof Error ? error.message : String(error);
          diskFindings.push(makeLoadFinding('read_error', relPath, `Cannot read folder "${relPath}": ${reason}`));
          unavailableFolders.add(relPath);
          continue;
        }
        if (!isInsideRoot(dirReal, rootRealPath)) {
          diskFindings.push(makeLoadFinding('unsafe_model_path', relPath, `"${relPath}" escapes the model folder.`));
          unavailableFolders.add(relPath);
          continue;
        }
        visit(relPath);
        continue;
      }

      if (!YAML_ANY_CASE.test(entry.name)) {
        continue;
      }

      const parts = relPath.split('/');
      const skipTextRead =
        !YAML_LOWER.test(entry.name) ||
        parts.length >= 3 ||
        (parts.length === 2 && !PLANE_FOLDER_SET.has(parts[0]) && !declaredSliceSet.has(parts[0])) ||
        isNarrativeSideFile(relPath, {
          includeSlides: false,
          presentationPlane: true,
          caseSensitiveYaml: true,
        });
      if (skipTextRead) {
        filesMap.set(relPath, null);
        continue;
      }

      if (!entry.isFile()) {
        diskFindings.push(makeLoadFinding('read_error', relPath, `Cannot read "${relPath}": not a regular file.`));
        unavailableFiles.add(relPath);
        continue;
      }

      let fileReal;
      try {
        fileReal = fs.realpathSync(fullPath);
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        diskFindings.push(makeLoadFinding('read_error', relPath, `Cannot read "${relPath}": ${reason}`));
        unavailableFiles.add(relPath);
        continue;
      }
      if (!isInsideRoot(fileReal, rootRealPath)) {
        diskFindings.push(makeLoadFinding('unsafe_model_path', relPath, `"${relPath}" escapes the model folder.`));
        unavailableFiles.add(relPath);
        continue;
      }

      try {
        const text = fs.readFileSync(fullPath, 'utf8');
        filesMap.set(relPath, text);
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        diskFindings.push(makeLoadFinding('read_error', relPath, `Cannot read "${relPath}": ${reason}`));
        unavailableFiles.add(relPath);
      }
    }
  }

  visit('');
  return { filesMap, diskFindings, unavailableFiles, unavailableFolders };
}

export function linkFinding(file) {
  return makeLoadFinding('unsafe_model_path', file, `"${file}" is a symbolic link and cannot be read inside the model folder.`);
}

export function manifestFindingForFile(finding, manifestFile) {
  return {
    ...finding,
    file: finding.file === 'narrative.yaml' ? manifestFile : finding.file,
    message: finding.message.replace(/(?<![\w./-])narrative\.yaml(?![\w./-])/g, () => manifestFile),
  };
}

function pointerRecord(rootDir, spec, declaredAt, file = null, content = undefined, extra = {}) {
  const resolvedPath = file === null ? null : path.join(rootDir, ...file.split('/'));
  return {
    plane: spec.plane,
    role: spec.role,
    label: spec.label,
    pointerPath: spec.pointerPath ?? spec.label,
    schemaUrn: spec.schemaUrn,
    required: file !== null && storyPointerRequired(spec.label, spec.required, '1.9.0'),
    readOnly: spec.readOnly,
    status: file === null ? 'omitted' : 'loaded',
    declaredFile: file,
    resolvedPath,
    relativeFile: file,
    content,
    location: file === null ? declaredAt : { file, path: 'root' },
    declaredAt,
    ...extra,
  };
}

function readSlides190(rootDir, rootRealPath, manifestFile, rawSlides, spec) {
  const declaredAt = { file: manifestFile, path: 'slides' };
  const slideSpec = { ...spec, pointerPath: 'slides' };
  const declaredFile = typeof rawSlides === 'string' ? rawSlides : null;
  const safe = declaredFile !== null && declaredFile.trim() !== '' && isSafeRelativePath(declaredFile);
  const target = safe ? pointerRecord(rootDir, slideSpec, declaredAt, declaredFile) : null;
  const omitted = pointerRecord(rootDir, slideSpec, declaredAt);

  const failure = (status, finding, locateAtTarget = false) => {
    const pointer = { ...(target ?? omitted), status, declaredFile };
    return {
      pointer,
      finding,
      diagnostic: {
        code: finding.code,
        plane: pointer.plane,
        role: pointer.role,
        label: pointer.label,
        pointerPath: pointer.pointerPath,
        declaredFile,
        resolvedPath: pointer.resolvedPath,
        schemaUrn: pointer.schemaUrn,
        required: pointer.required,
        message: finding.message,
        location: locateAtTarget ? { file: finding.file, path: finding.path } : declaredAt,
        layer: finding.layer,
        severity: finding.severity,
      },
    };
  };

  if (rawSlides === undefined || rawSlides === null) {
    return { pointer: omitted, finding: null, diagnostic: null };
  }
  if (declaredFile === null || declaredFile.trim() === '') {
    return failure('invalid_pointer', makeLoadFinding('invalid_pointer', manifestFile,
      'Invalid file pointer at slides: expected a non-empty relative path string', '/slides'));
  }
  if (!target) {
    return failure('invalid_pointer', makeLoadFinding('unsafe_model_path', declaredFile,
      `"${declaredFile}" is no safe path inside the model folder.`), true);
  }

  const unreadable = (reason) => failure('unreadable', makeLoadFinding('read_error', declaredFile,
    `Cannot read model file for delivery.slides (${declaredFile}): ${reason}`));
  let currentPath = rootDir;
  let finalStat;
  try {
    for (const segment of declaredFile.split('/')) {
      currentPath = path.join(currentPath, segment);
      finalStat = fs.lstatSync(currentPath);
      if (finalStat.isSymbolicLink()) return failure('unreadable', linkFinding(declaredFile), true);
    }
  } catch (error) {
    if (error?.code === 'ENOENT') {
      return failure('missing', makeLoadFinding('missing_file', manifestFile,
        `Missing model file for delivery.slides: ${declaredFile}`, '/slides'));
    }
    return unreadable(error instanceof Error ? error.message : String(error));
  }

  if (!finalStat?.isFile()) return unreadable('not a regular file.');
  let rawText;
  try {
    if (!isInsideRoot(fs.realpathSync(target.resolvedPath), rootRealPath)) {
      return failure('unreadable', makeLoadFinding('unsafe_model_path', declaredFile,
        `"${declaredFile}" escapes the model folder.`), true);
    }
    rawText = fs.readFileSync(target.resolvedPath, 'utf8');
  } catch (error) {
    return unreadable(error instanceof Error ? error.message : String(error));
  }

  try {
    const content = YAML.parse(rawText);
    if (content === null) throw new Error('Expected an authored slides document, found empty YAML or null');
    return { pointer: { ...target, content }, finding: null, diagnostic: null };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return failure('parse_error', makeLoadFinding('parse_error', declaredFile,
      `YAML parse error in delivery.slides (${declaredFile}): ${reason}`), true);
  }
}

function toReaderDiagnostic(finding, manifestFile, file) {
  const isRoot = finding.file === manifestFile;
  const topFolder = finding.file.split('/')[0];
  const role = isRoot ? 'root' : 'discovery';
  return {
    code: finding.code,
    plane: file?.plane ?? (!isRoot && PLANE_FOLDER_SET.has(topFolder) ? topFolder : 'root'),
    role,
    label: role,
    pointerPath: finding.path,
    declaredFile: isRoot ? null : finding.file,
    resolvedPath: null,
    schemaUrn: null,
    required: false,
    message: finding.message,
    location: { file: finding.file, path: finding.path },
    layer: file?.kind ?? finding.layer,
    ...(file ? { slice: file.slice, file_prefix: file.file_prefix } : {}),
    severity: finding.severity,
  };
}

function buildPointers190(rootDir, manifestFile, composed, slidesPointer, specs) {
  const declaredAt = { file: manifestFile, path: 'root' };
  const { singleSpecs, postScriptsSpecs, resolveScenesSchemaUrn } = specs;
  const documentPointer = (spec) => {
    const doc = composed.documents[spec.role];
    const file = doc ? composed.provenance[`${spec.role}#`]?.file ?? `${spec.role}.yaml` : null;
    const schemaUrn = doc && spec.role === 'scenes' ? resolveScenesSchemaUrn(doc) : spec.schemaUrn;
    return pointerRecord(rootDir, { ...spec, schemaUrn, pointerPath: spec.label }, declaredAt, file, doc);
  };
  const scriptPointer = (spec, language, extra = {}) => {
    const doc = language === null ? undefined : composed.scripts[language];
    const file = doc ? composed.provenance[`script:${language}#`]?.file ?? `${language}.script.yaml` : null;
    return pointerRecord(rootDir, { ...spec, pointerPath: spec.label }, declaredAt, file, doc,
      doc ? { language, ...extra } : {});
  };
  const scriptSpec = singleSpecs.find(({ role }) => role === 'script');
  return [
    ...singleSpecs.map((spec) => spec.role === 'script'
      ? scriptPointer(spec, composed.primaryLanguage)
      : documentPointer(spec)),
    ...Object.keys(composed.scripts).filter((lang) => lang !== composed.primaryLanguage)
      .map((lang, index) => scriptPointer({ ...scriptSpec, role: 'scripts', label: `delivery.scripts[${index}]` }, lang, { index })),
    ...postScriptsSpecs.map((spec) => spec.role === 'slides' ? slidesPointer : documentPointer(spec)),
  ];
}

function ownerUnavailable(kind, language, slices, unavailableFiles, unavailableFolders) {
  const plane = KIND_TO_PLANE[kind];
  const folders = new Set([plane, ...slices]);
  if (unavailableFolders.has('.') || [...folders].some((folder) => unavailableFolders.has(folder))) return true;
  return [...unavailableFiles].some((file) => {
    const parts = file.split('/');
    if (parts.length > 2 || (parts.length === 2 && !folders.has(parts[0]))) return false;
    const name = parts.at(-1);
    if (!YAML_LOWER.test(name)) return false;
    const stem = name.replace(YAML_LOWER, '');
    if (kind !== 'script') return stem === kind;
    if (!stem.endsWith('.script')) return false;
    const tag = stem.slice(0, -'.script'.length);
    return isLanguageTag(tag) && normalizeLanguageTag(tag) === language;
  });
}

function isDiskCascade(finding, slices, unavailableFiles, unavailableFolders) {
  if (finding.missingKind) {
    return ownerUnavailable(finding.missingKind, finding.missingLanguage, slices, unavailableFiles, unavailableFolders);
  }
  if (!finding.emptySlice) return false;
  const folder = finding.emptySlice;
  return unavailableFolders.has('.') || unavailableFolders.has(folder) || [...unavailableFiles].some((file) => {
    const parts = file.split('/');
    if (parts.length !== 2 || parts[0] !== folder || !YAML_LOWER.test(parts[1])) return false;
    const segments = parts[1].replace(YAML_LOWER, '').split('.');
    const kind = segments.pop();
    return segments[0] !== '' && Object.hasOwn(KIND_TO_PLANE, kind)
      && (kind !== 'script' || isLanguageTag(segments.at(-1)));
  });
}

export function readNarrativeSource190({
  manifestPath, rootDir, manifestFile, rawManifest, root, releaseSelection, refusal,
  rootSchemaUrn, singleSpecs, postScriptsSpecs, resolveScenesSchemaUrn,
}) {
  if (!refusal && manifestFile !== 'narrative.yaml'
    && fs.lstatSync(path.join(rootDir, 'narrative.yaml'), { throwIfNoEntry: false })) {
    refusal = makeLoadFinding('duplicate_manifest', manifestFile,
      `"${manifestFile}" cannot be opened beside "narrative.yaml". Keep one manifest in the model folder.`);
  }

  const slideSpec = postScriptsSpecs.find(({ role }) => role === 'slides');
  let discoveredFiles = [];
  let discoveryFindings = [];
  let composed;
  let slidesResult;
  if (refusal) {
    discoveryFindings = [refusal];
    composed = { manifest: root, documents: {}, scripts: {}, primaryLanguage: null, provenance: {}, findings: discoveryFindings };
    slidesResult = readSlides190(rootDir, rootDir, manifestFile, undefined, slideSpec);
  } else {
    const rootRealPath = fs.realpathSync(rootDir);
    const { filesMap, diskFindings, unavailableFiles, unavailableFolders } = collectDiskFiles190(
      rootDir, rootRealPath, manifestFile, rawManifest, root,
    );
    const discovered = discoverNarrativeFiles(filesMap);
    discoveredFiles = discovered.files;
    composed = composeNarrative(discovered);
    const slices = discovered.slices.filter(isSliceFolder);
    composed.findings = composed.findings
      .filter((finding) => !isDiskCascade(finding, slices, unavailableFiles, unavailableFolders))
      .map((finding) => manifestFile === 'narrative.yaml' ? finding : manifestFindingForFile(finding, manifestFile));
    const { missingReleaseFinding } = releaseSelection;
    if (missingReleaseFinding) {
      const { layer, code, severity, file, path, message } = missingReleaseFinding;
      discoveryFindings.push({ layer, code, severity, file, path, message });
    }
    discoveryFindings.push(...diskFindings, ...composed.findings);
    slidesResult = readSlides190(rootDir, rootRealPath, manifestFile, root.slides, slideSpec);
  }

  const byFile = new Map(discoveredFiles.map((file) => [file.file, file]));
  const diagnostics = discoveryFindings.map((finding) => toReaderDiagnostic(finding, manifestFile, byFile.get(finding.file)));
  if (slidesResult.finding) discoveryFindings.push(slidesResult.finding);
  if (slidesResult.diagnostic) diagnostics.push(slidesResult.diagnostic);

  return {
    manifestPath,
    rootDir,
    manifestFile,
    ...(typeof root.id === 'string' ? { id: root.id } : {}),
    ...(typeof root.name === 'string' ? { name: root.name } : {}),
    ...(typeof root.version === 'string' ? { version: root.version } : {}),
    rootSchemaUrn,
    root,
    location: { file: manifestFile, path: 'root' },
    hasIr: !refusal && fs.existsSync(path.join(rootDir, 'build', 'presentation.yaml')),
    pointers: buildPointers190(rootDir, manifestFile, composed, slidesResult.pointer, {
      singleSpecs, postScriptsSpecs, resolveScenesSchemaUrn,
    }),
    diagnostics,
    composed,
    provenance: composed.provenance,
    discoveredFiles,
    discoveryFindings,
    releaseSelection,
    slides: slidesResult.pointer.status === 'loaded' ? slidesResult.pointer.content : null,
  };
}
