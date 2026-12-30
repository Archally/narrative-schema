// @ts-check
// SPDX-License-Identifier: FSL-1.1-Apache-2.0
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import YAML from 'yaml';
import {
  loadNarrativeSchemaRegistry, readNarrativeSource, resolveDefaultSchemasDir, selectNarrativeRelease, validateNarrative,
} from '../validator/index.mjs';
import { declaresLegacySlides, deckRecord, deckRows, hasDeckProjection } from '../validator/core/deck-bindings.mjs';
import { collectDeckSourceFindings } from '../validator/core/deck-source.mjs';
import {
  allocatePictures, convertSlide, indexHooks, indexScripts, migrateWords, needsExplicitOrder, readLegacyRows,
} from './conversion.mjs';
import { checkDestination, entryAt, inspectPointers, inspectSourceTree, publishCopy, UpdatePathError, withStagedCopy } from './files.mjs';
import { migrateCopyTo190 } from './migrate-190.mjs';
import { currentRelease, legacyLine, legacyRelease, normalizeUpgradeRelease, releaseLinks, upgradeReleases } from './release-links.mjs';
import { snapshotFiles, verifyFilePreservation } from './migration-publication-190.mjs';
import { formatOutputs } from './output-comparison.mjs';

export { countOutputs, formatOutputs, verdictOnOutputs } from './output-comparison.mjs';

const MANIFEST = 'narrative.yaml';
const MIGRATION = 'Narrative schema update';
const SUMMARY = {
  ready: 'Ready to update the model.',
  updated: 'Updated and validated the model copy.',
  'already-updated': 'The model uses the current schema release.',
  blocked: 'The model could not be updated.',
  error: 'The update could not run.',
};

/** @param {'preview'|'apply'} mode @param {string} [targetRelease] */
export function createReport(mode, targetRelease = currentRelease) {
  return {
    migration: MIGRATION, mode, outcome: 'ready',
    from: /** @type {string|null} */ (null), to: targetRelease,
    links: /** @type {{from: string, to: string, changed: string[], created: string[]}[]} */ ([]),
    files: { changed: /** @type {string[]} */ ([]), created: /** @type {string[]} */ ([]), snapshot: /** @type {string|null} */ (null) },
    counts: { slides: 0, assetsAdded: 0, assetsTotal: 0, scriptEntriesAdded: 0 },
    issues: /** @type {Array<{file: string, path: string, message: string, code?: string}>} */ ([]),
    ...(targetRelease === '1.9.0' ? {
      renamed: /** @type {Record<string, string>} */ ({}),
      one_sided_links: /** @type {import('./migrate-190.mjs').OneSidedLinkReport[]} */ ([]),
      link_order_changes: /** @type {import('./migrate-190.mjs').LinkOrderChange[]} */ ([]),
      left_out: /** @type {string[]} */ ([]),
      order_changes: /** @type {import('./migrate-190.mjs').ListOrderChange[]} */ ([]),
      refusals: /** @type {import('./migrate-190.mjs').Refusal[]} */ ([]),
    } : {}),
  };
}

/** @param {ReturnType<typeof createReport>} report */
export function formatReport(report) {
  const { counts, files } = report;
  const summary = `${report.migration}. ${SUMMARY[report.outcome]}`;
  const refusals = (report.refusals ?? []).map(
    ({ code, file, path: field, message }) => `[${code}] ${file}:${field} ${message}`,
  );
  const details = refusals.length > 0 ? refusals
    : report.issues.map(({ file, path: field, message }) => `${file}:${field} ${message}`);
  const leadWithDetails = report.to === '1.9.0' && details.length > 0;
  const lines = leadWithDetails ? [...details, summary] : [summary];
  if (report.to !== '1.9.0') {
    lines.push(
      `${counts.slides} slides, ${counts.assetsAdded} new assets, ${counts.assetsTotal} asset records, ${counts.scriptEntriesAdded} new script entries.`,
    );
  }
  for (const link of report.links) {
    lines.push(`Release ${link.from} -> ${link.to}`);
    for (const file of link.changed) lines.push(`  Update ${file}`);
    for (const file of link.created) lines.push(`  Create ${file}`);
  }
  if (report.renamed && Object.keys(report.renamed).length > 0) {
    for (const [oldPath, newPath] of Object.entries(report.renamed)) {
      lines.push(`Rename ${oldPath} -> ${newPath}`);
    }
  }
  for (const file of files.changed) lines.push(`Update ${file}`);
  for (const file of files.created) lines.push(`Create ${file}`);
  if (files.snapshot) lines.push(`Keep ${files.snapshot} as the legacy snapshot.`);
  if (report.left_out && report.left_out.length > 0) {
    for (const file of report.left_out) lines.push(`Leave out ${file}`);
  }
  if (report.one_sided_links && report.one_sided_links.length > 0) {
    lines.push(`One-sided links (${report.one_sided_links.length}):`);
    for (const link of report.one_sided_links) {
      lines.push(`  ${link.relation}: ${link.from} -> ${link.to} (held by ${link.held_by})`);
    }
  }
  if (report.link_order_changes && report.link_order_changes.length > 0) {
    lines.push(`Link order changes (${report.link_order_changes.length}):`);
    for (const change of report.link_order_changes) {
      lines.push(`  ${change.field} (${change.id}): ${change.written.join(', ')} -> ${change.now.join(', ')}`);
    }
  }
  if (report.order_changes && report.order_changes.length > 0) {
    lines.push(`Order changes (${report.order_changes.length}):`);
    for (const change of report.order_changes) {
      lines.push(`  ${change.list}: ${change.before.join(', ')} -> ${change.after.join(', ')}`);
    }
  }
  if (report.outputs) lines.push(...formatOutputs(report.outputs));
  if (!leadWithDetails) lines.push(...details);
  return lines.join('\n');
}

/** @param {string} root @param {string} file @returns {YAML.Document} */
function readDocument(root, file, source = fs.readFileSync(path.join(root, file), 'utf8')) {
  const document = YAML.parseDocument(source, { keepSourceTokens: true });
  if (document.errors.length) {
    throw new UpdatePathError(file, 'root', 'The file could not be parsed as YAML.');
  }
  return document;
}

/**
 * Splice authored YAML using parser offsets. Only replacements and added entries
 * go through the serializer.
 * @param {string} source
 * @param {ReturnType<typeof readDocument>} original
 * @param {ReturnType<typeof readDocument>} edited
 */
function spliceYaml(source, original, edited) {
  const newline = /\r?\n/u.exec(source)?.[0] ?? '\n';
  /** @type {{start: number, end: number, text: string}[]} */
  const patches = [];
  visit(original.contents, edited.contents);
  // When containers end at the same offset, insert outer entries after inner ones.
  return patches.reverse().sort((left, right) => right.start - left.start || right.end - left.end)
    .reduce((text, patch) => text.slice(0, patch.start) + patch.text + text.slice(patch.end), source);

  /** @param {number} offset */
  function lineStart(offset) {
    return source.lastIndexOf('\n', offset - 1) + 1;
  }

  /** @param {number} offset */
  function afterLine(offset) {
    if (offset > 0 && source[offset - 1] === '\n') {
      return offset;
    }
    const end = source.indexOf('\n', offset);
    return end < 0 ? source.length : end + 1;
  }

  /** @param {number} start @param {number} end @param {string} [text] */
  function patch(start, end, text = '') {
    patches.push({ start, end, text: text.replace(/\r?\n/gu, newline) });
  }

  /**
   * @param {YAML.Node | null} before
   * @param {YAML.Node | null} after
   * @param {YAML.CST.SourceToken[]} [prefix]
   */
  function visit(before, after, prefix = []) {
    if (isDeepStrictEqual(before, after)) {
      return;
    }
    if (!before?.range || !after) {
      throw new Error('Cannot locate the authored YAML value.');
    }
    const token = before.srcToken;
    if (YAML.CST.isCollection(token) && YAML.isCollection(after)
      && after.range?.[0] === before.range[0] && after.items.length) {
      if (YAML.isMap(before) && YAML.isMap(after) && token.type !== 'block-seq') {
        editMap(
          /** @type {YAML.YAMLMap<YAML.Scalar, YAML.Node | null>} */ (before),
          /** @type {YAML.YAMLMap<unknown, YAML.Node | null>} */ (after),
          token,
        );
        return;
      }
      if (YAML.isSeq(before) && YAML.isSeq(after)) {
        const existing = /** @type {(YAML.Node | null)[]} */ (before.items);
        const updated = /** @type {(YAML.Node | null)[]} */ (after.items);
        existing.forEach((value, index) => visit(value, updated[index], token.items[index].start));
        append(token, before.range[1], existing.at(-1)?.range?.[1], updated.slice(existing.length));
        return;
      }
    }

    const value = /** @type {YAML.Node} */ (after.clone());
    delete value.comment;
    delete value.commentBefore;
    for (const property of prefix) {
      if (property.type === 'anchor' && YAML.isNode(before) && 'anchor' in before && 'anchor' in value
        && before.anchor === value.anchor) {
        delete value.anchor;
      } else if (property.type === 'tag' && before.tag === value.tag) {
        delete value.tag;
      } else if (property.type === 'anchor' || property.type === 'tag') {
        patch(property.offset, property.offset + property.source.length);
      }
    }
    const [start, end] = before.range;
    const suffix = end > start && source[end - 1] === '\n' ? '\n' : '';
    const spacing = start === end && source[start - 1] === ':' ? ' ' : '';
    patch(start, end, spacing + fragment(value, 'flow') + suffix);
  }

  /**
   * @param {YAML.YAMLMap<YAML.Scalar, YAML.Node | null>} before
   * @param {YAML.YAMLMap<unknown, YAML.Node | null>} after
   * @param {YAML.CST.BlockMap | YAML.CST.FlowCollection} token
   */
  function editMap(before, after, token) {
    const remaining = new Map(after.items.map((pair) => [
      YAML.isScalar(pair.key) ? pair.key.value : pair.key, pair,
    ]));
    let lastKept;
    for (const pair of before.items) {
      const current = remaining.get(pair.key.value);
      const start = pair.key.range[0];
      const end = pair.value?.range?.[1] ?? pair.key.range[1];
      const comma = pair.srcToken?.start.find((part) => part.type === 'comma');
      if (current) {
        if (comma && lastKept === undefined) {
          patch(comma.offset, comma.offset + 1);
        }
        visit(pair.value, current.value, pair.srcToken?.sep);
        remaining.delete(pair.key.value);
        lastKept = end;
      } else if (token.type === 'flow-collection') {
        if (comma) {
          patch(comma.offset, comma.offset + 1);
        }
        patch(start, end);
      } else {
        const line = lineStart(start);
        const compact = source.slice(line, start).trim() !== '';
        const finish = afterLine(end);
        patch(compact ? start : line, finish, compact && finish > start ? '\n' : '');
      }
    }
    append(token, before.range[1], lastKept, [...remaining.values()]);
  }

  /**
   * @param {YAML.CST.BlockMap | YAML.CST.BlockSequence | YAML.CST.FlowCollection} token
   * @param {number} end
   * @param {number | undefined} lastKept
   * @param {(YAML.Pair | YAML.Node | null)[]} additions
   */
  function append(token, end, lastKept, additions) {
    if (additions.length === 0) {
      return;
    }
    const collection = YAML.isPair(additions[0]) ? new YAML.YAMLMap() : new YAML.YAMLSeq();
    collection.items = additions;
    if (token.type === 'flow-collection') {
      const members = fragment(collection, 'flow').slice(1, -1).trim();
      const offset = lastKept ?? token.start.offset + 1;
      patch(offset, offset, (lastKept === undefined ? '' : ', ') + members);
    } else {
      const offset = afterLine(end);
      const indentation = ' '.repeat(token.indent);
      const members = fragment(collection, 'block').split('\n').map((line) => indentation + line).join('\n');
      const separator = source[offset - 1] === '\n' ? '' : '\n';
      patch(offset, offset, separator + members + '\n');
    }
  }

  /** @param {YAML.Node} value @param {'flow' | 'block'} style */
  function fragment(value, style) {
    return YAML.stringify(value, {
      schema: original.schema, collectionStyle: style, blockQuote: false, lineWidth: 0,
    }).trimEnd();
  }
}

/**
 * @param {string} root
 * @param {ReturnType<typeof readNarrativeSource>} source
 * @param {import('./conversion.mjs').ReportIssue} issue
 */
function editsFor(root, source, issue) {
  /** @type {Map<string, {document: ReturnType<typeof readDocument>, original?: ReturnType<typeof readDocument>, source?: string}>} */
  const documents = new Map();
  return { documents, edit, create };

  /** @param {string} file @param {(string|number)[]} keys @param {any} value */
  function edit(file, keys, value) {
    if (!documents.has(file)) {
      if (source.pointers.filter((pointer) => pointer.relativeFile === file).length > 1
        || (file === MANIFEST && source.pointers.some((pointer) => pointer.relativeFile === MANIFEST))) {
        issue(file, 'root', 'More than one model role uses this file.');
        return;
      }
      const text = fs.readFileSync(path.join(root, file), 'utf8');
      const original = readDocument(root, file, text);
      documents.set(file, { document: original.clone(), original, source: text });
    }
    const { document } = documents.get(file);
    preserveAliases(document, keys);
    if (value === undefined) {
      document.deleteIn(keys);
    } else {
      document.setIn(keys, value);
    }
  }

  /** @param {string} file @param {any} value */
  function create(file, value) {
    documents.set(file, { document: new YAML.Document(value) });
  }
}

/**
 * Materialize an alias when an edit would change or remove its original value.
 * @param {YAML.Document} document
 * @param {(string|number)[]} keys
 */
function preserveAliases(document, keys) {
  const anchors = new Set();
  for (let length = 1; length <= keys.length; length += 1) {
    const prefix = keys.slice(0, length);
    const node = document.getIn(prefix, true);
    if (length < keys.length && YAML.isAlias(node)) {
      document.setIn(prefix, document.createNode(node.toJS(document)));
    }
    if (YAML.isNode(node) && 'anchor' in node && node.anchor) {
      anchors.add(node.anchor);
    }
    if (length === keys.length && YAML.isNode(node)) {
      YAML.visit(node, {
        Value(_key, child) {
          if (child.anchor) {
            anchors.add(child.anchor);
          }
        },
      });
    }
  }
  if (anchors.size) {
    YAML.visit(document, {
      Alias(_key, node) {
        if (anchors.has(node.source)) {
          return document.createNode(node.toJS(document));
        }
      },
    });
  }
}

/** @param {string} root @param {import('./conversion.mjs').ReportIssue} issue */
function chooseCatalogPath(root, issue) {
  for (const candidate of ['knowledge/assets.yaml', 'knowledge/deck-assets.yaml']) {
    const target = path.join(root, candidate);
    const parent = entryAt(path.dirname(target));
    if ((!parent || parent.isDirectory()) && !entryAt(target)) {
      return candidate;
    }
  }
  issue(MANIFEST, 'planes.knowledge.assets', 'Declare a catalog or make room for a new catalog under knowledge/.');
  return undefined;
}

/** @param {any} report @param {string} root @param {string} schemas */
function validateCopy(report, root, schemas) {
  const validation = validateNarrative({ modelPath: root, schemasPath: schemas, compat: false });
  for (const finding of validation.findings) {
    if (finding.severity === 'error') {
      const file = path.isAbsolute(finding.file) ? path.relative(root, finding.file) : finding.file;
      report.issues.push({ file, path: finding.path, message: finding.message });
    }
  }
  return validation.exit_code;
}

/**
 * @param {string} root
 * @param {ReturnType<typeof createReport>} report
 * @param {string} schemas
 * @param {string} [validatedRelease] Release confirmed by the original-source validation.
 */
function planLegacyDeck(root, report, schemas, validatedRelease) {
  const manifest = readDocument(root, MANIFEST).toJS();
  inspectPointers(manifest);
  const source = readNarrativeSource(root, validatedRelease);
  const pointers = new Map(source.pointers.map((pointer) => [pointer.label, pointer]));
  const scenesPointer = pointers.get('orchestration.scenes');
  const legacyPointer = pointers.get('delivery.slides');
  const scenes = scenesPointer?.content;
  const legacyFile = legacyPointer?.location.file ?? MANIFEST;
  const issue = (file, field, message) => report.issues.push({ file, path: field, message });

  if (hasDeckProjection(scenes) && declaresLegacySlides(source.root)) {
    issue(scenesPointer.location.file, 'deck_projection', 'The model also declares planes.delivery.slides. Choose one deck source.');
    return 1;
  }
  if (!declaresLegacySlides(source.root)) {
    return new Map();
  }

  if (legacyPointer?.status !== 'loaded' || !deckRecord(scenes)) {
    for (const diagnostic of source.diagnostics) {
      issue(diagnostic.location.file, diagnostic.location.path, diagnostic.message);
    }
    if (!report.issues.length) {
      issue(MANIFEST, 'planes.delivery.slides', 'Expected a readable legacy slide file and scenes file.');
    }
    return source.diagnostics.some((diagnostic) => ['read_error', 'missing_file', 'parse_error'].includes(diagnostic.code)) ? 2 : 1;
  }

  const rows = readLegacyRows(legacyPointer.content, legacyFile, issue);
  const hooks = indexHooks(scenes, scenesPointer.location.file, issue);
  const slideIds = rows.map((row) => row?.id);
  const selected = new Set(slideIds);
  const catalogPointer = pointers.get('knowledge.assets');
  const existingCatalog = deckRows(catalogPointer?.content?.assets);
  const pictures = allocatePictures(existingCatalog, catalogPointer?.location.file ?? MANIFEST, issue);
  const seen = new Set();
  const converted = rows.map((row, index) => convertSlide(row, index, hooks, seen, selected, pictures, legacyFile, issue));

  const scripts = indexScripts(source.pointers.filter((pointer) => pointer.role === 'script' || pointer.role === 'scripts'), issue);
  const authoringLanguage = pointers.get('intent')?.content?.constraints?.language;
  const variants = /** @type {any[]} */ (deckRows(pointers.get('delivery.variants')?.content?.variants));
  const languages = new Set([authoringLanguage, ...scripts.keys(), ...variants
    .filter((variant) => deckRecord(variant) && !Object.hasOwn(variant, 'film'))
    .map((variant) => variant.language)
    .filter((language) => typeof language === 'string')]);
  if (typeof authoringLanguage !== 'string' || !authoringLanguage.trim()) {
    issue(pointers.get('intent')?.location.file ?? MANIFEST, 'constraints.language', 'Declare the language of the legacy wording.');
  }
  if (report.issues.length) {
    return 1;
  }

  const baseline = validatedRelease === undefined ? validateCopy(report, root, schemas) : 0;
  if (baseline) {
    return baseline;
  }

  const { documents, edit, create } = editsFor(root, source, issue);
  const scenesFile = scenesPointer.location.file;
  for (const result of converted) {
    if (!result) {
      continue;
    }
    const { entry, slide } = result;
    migrateWords(result, scripts, authoringLanguage, languages, selected, issue, edit);
    for (const field of ['kind', 'title', 'bullets', 'refs', 'visual', 'body_blocks']) {
      if (!isDeepStrictEqual(entry.hook[field], slide[field])) {
        edit(scenesFile, [...entry.location, field], slide[field]);
      }
    }
  }
  for (const script of scripts.values()) {
    if (script.additions.length && !Array.isArray(script.doc.script.on_slide)) {
      edit(script.file, ['script', 'on_slide'], script.additions);
    } else {
      script.additions.forEach((entry, index) => edit(script.file, ['script', 'on_slide', script.entries.length + index], entry));
    }
  }
  const projection = needsExplicitOrder(scenes, slideIds) ? { slide_refs: slideIds } : {};
  edit(scenesFile, ['deck_projection'], projection);
  edit(MANIFEST, ['planes', 'delivery', 'slides'], undefined);

  let catalogFile = catalogPointer?.relativeFile ?? undefined;
  if (pictures.added.length) {
    if (catalogFile) {
      pictures.added.forEach((value, index) => edit(catalogFile, ['assets', existingCatalog.length + index], value));
    } else {
      catalogFile = chooseCatalogPath(root, issue);
      if (catalogFile) {
        create(catalogFile, { version: '1.0.0', assets: pictures.added });
        edit(MANIFEST, ['planes', 'knowledge', 'assets'], catalogFile);
      }
    }
  }
  if (report.issues.length) {
    return 1;
  }

  const projectedRoot = documents.get(MANIFEST).document.toJS();
  const projectedPointers = source.pointers.filter((pointer) => pointer !== legacyPointer).map((pointer) => {
    if (pointer === catalogPointer && catalogFile && pointer.status === 'omitted') {
      return {
        ...pointer, status: 'loaded', declaredFile: catalogFile, relativeFile: catalogFile,
        resolvedPath: path.join(root, catalogFile), location: { file: catalogFile, path: 'root' },
        content: documents.get(catalogFile).document.toJS(),
      };
    }
    const updated = documents.get(pointer.relativeFile);
    return updated ? { ...pointer, content: updated.document.toJS() } : pointer;
  });
  const projectedScripts = [...scripts.values()].map((script) => ({
    ...script, doc: documents.get(script.file)?.document.toJS() ?? script.doc,
  }));
  const registry = loadNarrativeSchemaRegistry(schemas);
  checkSchema(registry, source.rootSchemaUrn, MANIFEST, projectedRoot, issue);
  for (const pointer of projectedPointers) {
    if (pointer.content !== undefined && documents.has(pointer.location.file)) {
      checkSchema(registry, pointer.schemaUrn, pointer.location.file, pointer.content, issue);
    }
  }
  for (const finding of collectDeckSourceFindings({ ...source, root: projectedRoot, pointers: projectedPointers }, projectedScripts)) {
    if (finding.severity !== 'error') {
      continue;
    }
    const assetIndex = /^assets\[(\d+)\]/u.exec(finding.path);
    const origin = finding.file === catalogFile && assetIndex && pictures.origins.get(Number(assetIndex[1]));
    if (origin && finding.code === 'slide_picture_path_invalid') {
      issue(legacyFile, `${origin}.uri`, finding.message);
    } else {
      issue(finding.file, finding.path, finding.message);
    }
  }
  if (report.issues.length) {
    return 1;
  }
  report.files = {
    changed: [...documents.keys()].filter((file) => entryAt(path.join(root, file))).sort(),
    created: [...documents.keys()].filter((file) => !entryAt(path.join(root, file))).sort(),
    snapshot: legacyFile,
  };
  report.counts = {
    slides: rows.length, assetsAdded: pictures.added.length, assetsTotal: existingCatalog.length + pictures.added.length,
    scriptEntriesAdded: [...scripts.values()].reduce((count, script) => count + script.additions.length, 0),
  };
  const writes = new Map();
  for (const [file, { document, original, source: text }] of documents) {
    const updated = original ? spliceYaml(text, original, document) : document.toString({ lineWidth: 0 });
    const parsed = readDocument(root, file, updated);
    if (!isDeepStrictEqual(parsed.toJS(), document.toJS())) {
      throw new UpdatePathError(file, 'root', 'The YAML edits did not preserve the intended content.');
    }
    writes.set(file, updated);
  }
  return writes;
}

/**
 * @param {ReturnType<typeof loadNarrativeSchemaRegistry>} registry
 * @param {string} urn @param {string} file @param {any} data
 * @param {import('./conversion.mjs').ReportIssue} issue
 */
function checkSchema(registry, urn, file, data, issue) {
  const validate = registry.getValidator(urn);
  if (!validate) {
    throw new Error('The installed Narrative schemas cannot validate the updated files.');
  }
  if (!validate(data)) {
    for (const error of validate.errors ?? []) {
      const child = error.params.additionalProperty ?? error.params.missingProperty;
      const location = error.instancePath || '';
      issue(file, child ? `${location}/${child}` : location || 'root', error.message ?? 'Schema error.');
    }
  }
}

/** @param {string} root @param {string} release */
function writeSchemaVersion(root, release) {
  const file = path.join(root, MANIFEST);
  const text = fs.readFileSync(file, 'utf8');
  const original = readDocument(root, MANIFEST, text);
  const document = original.clone();
  preserveAliases(document, ['schemaVersion']);
  document.setIn(['schemaVersion'], release);
  const updated = spliceYaml(text, original, document);
  if (!isDeepStrictEqual(readDocument(root, MANIFEST, updated).toJS(), document.toJS())) {
    throw new UpdatePathError(MANIFEST, 'schemaVersion', 'The YAML edit did not preserve the intended content.');
  }
  fs.writeFileSync(file, updated);
}

/**
 * @param {string} root
 * @param {ReturnType<typeof createReport>} report
 * @param {string} schemas
 * @param {string} targetRelease
 * @param {{
 *   from?: string,
 *   splitPlan?: string | Record<string, unknown>,
 *   acceptOrder?: readonly string[],
 *   leaveOut?: readonly string[],
 *   validateCommand?: string,
 * }} options
 */
function upgradeCopy(root, report, schemas, targetRelease, options) {
  const { from: requestedFrom, splitPlan, acceptOrder, leaveOut, validateCommand } = options;
  const manifest = readDocument(root, MANIFEST).toJS();
  const releaseSelection = selectNarrativeRelease(manifest, MANIFEST);
  if (releaseSelection.kind === 'unpinned_1_9') {
    throw new UpdatePathError(MANIFEST, 'schemaVersion', releaseSelection.missingReleaseFinding.message);
  }
  inspectPointers(manifest);
  const declared = manifest?.schemaVersion;
  if (declared !== undefined && (typeof declared !== 'string' || !/^\d+\.\d+\.\d+$/u.test(declared))) {
    throw new UpdatePathError(MANIFEST, 'schemaVersion', 'Declare a Narrative schema release as a major.minor.patch string.');
  }
  if (declared === undefined && requestedFrom === undefined) {
    throw new UpdatePathError(
      MANIFEST,
      'schemaVersion',
      `Supply --from for a model without schemaVersion. ${releaseSelection.notice?.message ?? ''}`.trim(),
    );
  }
  report.from = declared ?? requestedFrom;
  const from = normalizeUpgradeRelease(report.from);
  if (requestedFrom !== undefined && normalizeUpgradeRelease(requestedFrom) !== from) {
    throw new UpdatePathError(MANIFEST, 'schemaVersion', '--from must match the declared schemaVersion.');
  }
  const end = upgradeReleases.indexOf(targetRelease);
  if (end < 0) {
    report.issues.push({ file: MANIFEST, path: 'to', message: `Supported target releases: ${upgradeReleases.slice(1).join(', ')}.` });
    return 1;
  }
  const start = upgradeReleases.indexOf(from);
  if (start < 0 || start > end) {
    const supportedSources = upgradeReleases.slice(0, end + 1);
    report.issues.push({ file: MANIFEST, path: 'schemaVersion', message: `Supported source releases: ${supportedSources.join(', ')}.` });
    return 1;
  }
  const metamodel = readDocument(schemas, 'narrative.metamodel.schema.yaml').toJS();
  if (metamodel?.$id !== 'urn:narrative:metamodel:1.0.0') {
    throw new Error(`The installed Narrative schema suite must be ${targetRelease}.`);
  }
  if (metamodel?.['x-gdsm']?.suite_name !== 'narrative') {
    throw new Error(`The installed Narrative schema suite must be ${targetRelease}.`);
  }
  if (metamodel?.['x-gdsm']?.version !== targetRelease) {
    throw new Error(`The installed Narrative schema suite must be ${targetRelease}.`);
  }
  if (start === end) {
    report.outcome = 'already-updated';
    return validateCopy(report, root, schemas);
  }

  const pre190Schemas = targetRelease === '1.9.0' ? resolveTargetSchemas('1.8.15') : schemas;
  const sourceRelease = requestedFrom === legacyLine ? legacyRelease : report.from;
  const baselineValidation = targetRelease === '1.9.0' ? validateNarrative({
    modelPath: root,
    schemasPath: pre190Schemas,
    compat: false,
    sourceReleaseWhenUnpinned: sourceRelease,
  }) : undefined;
  const sourceAccepted = (baselineValidation?.exit_code ?? 0) === 0;
  const writes = sourceAccepted && from === legacyLine && declaresLegacySlides(manifest)
    ? planLegacyDeck(root, report, pre190Schemas, baselineValidation ? sourceRelease : undefined)
    : new Map();
  if (typeof writes === 'number') {
    return writes;
  }
  for (const [file, text] of writes) {
    const target = path.join(root, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, text, { flag: report.files.created.includes(file) ? 'wx' : 'w' });
  }

  let release = from;
  const pre190Targets = sourceAccepted
    ? upgradeReleases.slice(start + 1, end + 1).filter((r) => r !== '1.9.0')
    : [];
  if (pre190Targets.length > 0) {
    report.files.changed = [...new Set([...report.files.changed, MANIFEST])].sort();
  }
  for (const to of pre190Targets) {
    const next = releaseLinks.get(to)?.(release);
    if (next !== to) {
      throw new Error(`Missing Narrative schema upgrade from ${release} to ${to}.`);
    }
    writeSchemaVersion(root, next);
    const first = report.links.length === 0;
    report.links.push({
      from: first ? report.from : release,
      to,
      changed: first ? [...report.files.changed] : [MANIFEST],
      created: first ? [...report.files.created] : [],
    });
    release = next;
  }

  if (targetRelease === '1.9.0') {
    const next = releaseLinks.get('1.9.0')?.(release);
    if (next !== '1.9.0' && sourceAccepted) {
      throw new Error(`Missing Narrative schema upgrade from ${release} to 1.9.0.`);
    }
    const result190 = migrateCopyTo190({
      root,
      sourceRelease,
      schemas190: schemas,
      baselineValidation,
      splitPlan,
      acceptOrder,
      leaveOut,
      validateCommand,
    });
    report.renamed = result190.renamed;
    report.one_sided_links = result190.one_sided_links;
    report.link_order_changes = result190.link_order_changes;
    report.left_out = result190.left_out;
    if (report.files.snapshot && report.left_out.includes(report.files.snapshot)) report.files.snapshot = null;
    report.order_changes = result190.order_changes;
    report.refusals = result190.refusals;
    for (const refusal of result190.refusals) {
      report.issues.push({
        file: refusal.file,
        path: refusal.path,
        code: refusal.code,
        message: refusal.message,
      });
    }
    if (!result190.ok) {
      return 1;
    }
    const finalPath = (file) => Object.hasOwn(result190.renamed, file) ? result190.renamed[file] : file;
    const created = new Set([...report.files.created.map(finalPath), ...result190.created]);
    report.files.changed = [...new Set([...report.files.changed.map(finalPath), ...result190.changed])]
      .filter((file) => !created.has(file)).sort();
    report.files.created = [...created].sort();
    report.links.push({
      from: report.links.length === 0 ? report.from : release,
      to: '1.9.0',
      changed: [...result190.changed],
      created: [...result190.created],
    });
    return 0;
  }

  return validateCopy(report, root, schemas);
}

/**
 * The schemas that judge a model of the target release: the sealed set of that release when there is one,
 * otherwise the installed schemas. The caller still checks that the set declares the target release.
 *
 * @param {string} release
 */
export function resolveTargetSchemas(release) {
  const sealed = fileURLToPath(new URL(`../validator/history/${release}/`, import.meta.url));
  return fs.existsSync(sealed) ? sealed : resolveDefaultSchemasDir();
}

/** @param {unknown} error */
function issueOf(error) {
  return error instanceof UpdatePathError
    ? error.issue
    : { file: '.', path: 'root', message: error instanceof Error ? error.message : String(error) };
}

/**
 * Publish a copy that `updateNarrative` made and the caller checked, exactly as it was checked.
 *
 * @param {string} input
 * @param {string} prepared
 * @param {string} output
 * @param {import('./index.mjs').SchemaUpdateReport} report
 */
export function publishPreparedCopy(input, prepared, output, report) {
  try {
    const destination = checkDestination(inspectSourceTree(input), output);
    publishCopy(inspectSourceTree(prepared), destination, MANIFEST);
    return { status: 0, report: { ...report, outcome: 'updated' } };
  } catch (error) {
    return { status: 2, report: { ...report, outcome: 'error', issues: [issueOf(error)] } };
  }
}

/**
 * @param {string} input
 * @param {{
 *   output?: string,
 *   from?: string,
 *   to?: string,
 *   schemas?: string,
 *   splitPlan?: string | Record<string, unknown>,
 *   acceptOrder?: readonly string[],
 *   leaveOut?: readonly string[],
 *   validateCommand?: string,
 * }} [options]
 */
export function updateNarrative(
  input,
  { output, from, to, schemas: schemasOverride, splitPlan, acceptOrder, leaveOut, validateCommand } = {},
) {
  const targetRelease = to ?? currentRelease;
  const report = createReport(output === undefined ? 'preview' : 'apply', targetRelease);
  let status = 0;
  try {
    const schemas = schemasOverride ?? resolveTargetSchemas(targetRelease);
    const root = inspectSourceTree(input);
    withStagedCopy(root, output, (staging) => {
      const inventory = targetRelease === '1.9.0' ? snapshotFiles(staging) : null;
      status = upgradeCopy(staging, report, schemas, targetRelease, {
        from,
        splitPlan,
        acceptOrder,
        leaveOut,
        validateCommand,
      });
      if (inventory && status === 0 && report.links.length) verifyFilePreservation(inventory, staging, report);
      if (output !== undefined && status === 0 && report.links.length) {
        const destination = checkDestination(root, output);
        publishCopy(staging, destination, MANIFEST);
        report.outcome = 'updated';
      }
    });
  } catch (error) {
    status = 2;
    report.issues.push(issueOf(error));
  }
  if (status) {
    report.outcome = status === 1 ? 'blocked' : 'error';
  }
  return { status, report };
}
