// @ts-check
// SPDX-License-Identifier: FSL-1.1-Apache-2.0
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import YAML from 'yaml';
import { UpdatePathError } from './files.mjs';
import { expandFlowAroundBlockText, scalarStyles } from './migration-yaml.mjs';
import { KIND_TO_PLANE } from '../validator/core/discovery-190.mjs';
import { compareCodePoint, normalizeRelative } from './migration-values.mjs';

const MANIFEST = 'narrative.yaml';

export function planMigrationFiles({ loadedByRole, analyzedScripts, slidesPointer, allDiskFiles, leaveOutSet, splitPlan, refuse }) {
  /** @type {Map<string, string>} */
  const targetPathByOld = new Map();
  /** @type {Map<string, string[]>} */
  const sourcesByTarget = new Map();
  /** @param {string} oldPath @param {string} newPath */
  const registerMapping = (oldPath, newPath) => {
    targetPathByOld.set(oldPath, newPath);
    const list = sourcesByTarget.get(newPath) ?? [];
    list.push(oldPath);
    sourcesByTarget.set(newPath, list);
  };

  registerMapping(MANIFEST, MANIFEST);
  if (slidesPointer?.relativeFile) {
    const slidesRel = normalizeRelative(slidesPointer.relativeFile);
    registerMapping(slidesRel, slidesRel);
  }

  for (const [role, ptr] of loadedByRole.entries()) {
    const oldRel = normalizeRelative(ptr.relativeFile);
    const dir = path.posix.dirname(oldRel);
    const plane = KIND_TO_PLANE[/** @type {keyof typeof KIND_TO_PLANE} */ (role)];
    const target = dir === '.' ? `${role}.yaml` : `${plane}/${role}.yaml`;
    registerMapping(oldRel, target);
  }

  for (const { file, normLang } of analyzedScripts) {
    if (normLang === null) {
      registerMapping(file, file);
      continue;
    }
    const dir = path.posix.dirname(file);
    const target = dir === '.' ? `${normLang}.script.yaml` : `delivery/${normLang}.script.yaml`;
    registerMapping(file, target);
  }

  // Check collisions among mapped files and with untouched non-model files.
  const untouchedFiles = new Set(
    allDiskFiles.filter((rel) => !targetPathByOld.has(rel) && !leaveOutSet.has(rel)),
  );
  for (const [target, sources] of sourcesByTarget.entries()) {
    if (sources.length > 1) {
      for (let i = 1; i < sources.length; i += 1) {
        refuse(
          'migrate_name_taken',
          sources[i],
          'root',
          `"${sources[0]}" and "${sources[i]}" would both become "${target}". Give one of them another folder first.`,
        );
      }
    } else if (untouchedFiles.has(target)) {
      refuse(
        'migrate_name_taken',
        sources[0],
        'root',
        `"${sources[0]}" and "${target}" would both become "${target}". Give one of them another folder first.`,
      );
    }
  }

  if (splitPlan) {
    for (const entry of splitPlan.entries) {
      const existing = sourcesByTarget.get(entry.target);
      if (existing && existing.length > 0) {
        refuse(
          'migrate_name_taken',
          entry.target,
          'root',
          `"${existing[0]}" and "${entry.target}" would both become "${entry.target}". Give one of them another folder first.`,
        );
      } else if (untouchedFiles.has(entry.target)) {
        refuse(
          'migrate_name_taken',
          entry.target,
          'root',
          `"${entry.target}" and "${entry.target}" would both become "${entry.target}". Give one of them another folder first.`,
        );
      }
    }
  }

  return targetPathByOld;
}

/** @param {string} text @param {string} originalSource */
function matchLineEndings(text, originalSource) {
  const newline = /\r?\n/u.exec(originalSource)?.[0] ?? '\n';
  return newline === '\r\n' ? text.replace(/\r?\n/gu, '\r\n') : text;
}

export function writeMigratedFiles({ root, leftOutApplied, astCache, targetPathByOld, createdShards }) {
  /** @type {string[]} */
  const changedFiles = [];
  /** @type {string[]} */
  const createdFiles = [];

  for (const rel of leftOutApplied) {
    fs.unlinkSync(path.join(root, ...rel.split('/')));
  }

  // Write dirty ASTs to their current path first, then rename moved files atomically.
  for (const [oldRel, entry] of astCache.entries()) {
    if (!entry.dirty) continue;
    const outputText = matchLineEndings(serializeDocument(oldRel, entry.doc), entry.source);
    fs.writeFileSync(path.join(root, ...oldRel.split('/')), outputText, 'utf8');
    changedFiles.push(targetPathByOld.get(oldRel) ?? oldRel);
  }

  // Rename files whose target path changed (preserving exact bytes for untouched files).
  const moves = [...targetPathByOld.entries()]
    .filter(([oldRel, newRel]) => oldRel !== newRel)
    .sort((a, b) => compareCodePoint(a[0], b[0]));

  if (moves.length > 0) {
    // All sources leave the model before any target is installed. Exclusive
    // links also catch aliases on case-insensitive filesystems.
    const holding = fs.mkdtempSync(path.join(path.dirname(root), '.migration-renames-'));
    try {
      moves.forEach(([oldRel], index) => {
        fs.renameSync(path.join(root, oldRel), path.join(holding, String(index)));
      });
      moves.forEach(([, newRel], index) => {
        installFile(root, newRel, (destination) => fs.linkSync(path.join(holding, String(index)), destination));
      });
    } finally {
      fs.rmSync(holding, { recursive: true, force: true });
    }
  }

  // Write newly created split shard files.
  for (const [shardRel, shardDoc] of [...createdShards.entries()].sort((a, b) => compareCodePoint(a[0], b[0]))) {
    const text = serializeDocument(shardRel, shardDoc);
    installFile(root, shardRel, (destination) => fs.writeFileSync(destination, text, { encoding: 'utf8', flag: 'wx' }));
    createdFiles.push(shardRel);
  }

  return { renamed: Object.fromEntries(moves), changedFiles, createdFiles };
}

function installFile(root, relative, writeExclusive) {
  const destination = path.join(root, relative);
  try {
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    writeExclusive(destination);
  } catch (error) {
    if (error?.code === 'EEXIST' || error?.code === 'ENOTDIR') {
      throw new UpdatePathError(relative, 'inventory', 'Choose a distinct filename or move the file or folder occupying this path, then retry.');
    }
    throw error;
  }
}

function serializeDocument(file, document) {
  expandFlowAroundBlockText(document);
  const output = document.toString({ lineWidth: 0 });
  const parsed = YAML.parseDocument(output);
  const writtenStyles = scalarStyles(parsed);
  const lostStyle = [...scalarStyles(document)].some(([style, count]) => (writtenStyles.get(style) ?? 0) < count);
  if (!parsed.errors.length && !lostStyle) {
    try {
      if (isDeepStrictEqual(parsed.toJS(), document.toJS())) return output;
    } catch (error) {
      if (!(error instanceof ReferenceError)) throw error;
      throw new UpdatePathError(file, 'root', 'Expand aliases whose anchors move to another file, then retry.');
    }
  }
  throw new UpdatePathError(file, 'root', 'Use explicit YAML values and scalar styles that survive serialization, then retry.');
}

// Tokenize the text independently of the edit AST, including comments on
// directives and empty comments. A hash inside a scalar is scalar content.
function writtenComments(text) {
  const comments = [];
  function visit(token) {
    if (token === null || typeof token !== 'object') return;
    if (token.type === 'comment') comments.push(token.source.slice(1).trimEnd());
    else for (const child of Object.values(token)) visit(child);
  }
  for (const token of new YAML.Parser().parse(text)) visit(token);
  return comments;
}

const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');

export function snapshotFiles(root) {
  const files = new Map();
  for (const entry of fs.readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (entry.isDirectory()) continue;
    const relative = path.relative(root, path.join(entry.parentPath, entry.name)).split(path.sep).join('/');
    if (!entry.isFile()) throw new UpdatePathError(relative, 'inventory', 'Move links and special files outside the model before copying it.');
    const bytes = fs.readFileSync(path.join(root, relative));
    files.set(relative, {
      hash: digest(bytes),
      comments: /\.ya?ml$/iu.test(relative) ? writtenComments(bytes.toString('utf8')) : [],
    });
  }
  return files;
}

export function verifyFilePreservation(before, root, report) {
  const after = snapshotFiles(root);
  const changed = new Set(report.files.changed);
  const leftOut = new Set(report.left_out);
  const claimed = new Set();
  const priorComments = [];
  const copyComments = [];

  for (const [file, original] of before) {
    if (leftOut.has(file)) continue;
    const target = Object.hasOwn(report.renamed, file) ? report.renamed[file] : file;
    const copy = after.get(target);
    if (!copy || claimed.has(target) || (!changed.has(target) && copy.hash !== original.hash)) {
      throw new UpdatePathError(file, 'inventory', 'Keep an intact source copy. Resolve the file collision or unreported edit, then retry.');
    }
    if (changed.has(target)) {
      priorComments.push(...original.comments.map((text) => ({ file, text })));
      copyComments.push(...copy.comments);
    }
    claimed.add(target);
  }

  for (const file of report.files.created) {
    const copy = after.get(file);
    if (!copy || claimed.has(file)) {
      throw new UpdatePathError(file, 'inventory', 'Choose an unused path for the created file, then retry.');
    }
    copyComments.push(...copy.comments);
    claimed.add(file);
  }
  for (const file of after.keys()) {
    if (!claimed.has(file)) throw new UpdatePathError(file, 'inventory', 'Remove the unreported file from the copy, then retry.');
  }

  const remaining = new Map();
  for (const text of copyComments) remaining.set(text, (remaining.get(text) ?? 0) + 1);
  for (const { file, text } of priorComments) {
    const count = remaining.get(text) ?? 0;
    if (count === 0) {
      throw new UpdatePathError(file, 'comments', `Move the comment "${text.trim()}" to a retained field or record, then retry.`);
    }
    remaining.set(text, count - 1);
  }
}
