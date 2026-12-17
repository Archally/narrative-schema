// @ts-check
// SPDX-License-Identifier: FSL-1.1-Apache-2.0
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

export class UpdatePathError extends Error {
  /**
   * @param {string} file
   * @param {string} field
   * @param {string} message
   */
  constructor(file, field, message) {
    super(message);
    this.issue = { file, path: field, message };
  }
}

/** @param {string} file */
export function entryAt(file) {
  try {
    return fs.lstatSync(file);
  } catch (error) {
    if (error?.code === 'ENOENT') {
      return undefined;
    }
    throw error;
  }
}

/** @param {string} root @param {string} target */
function contains(root, target) {
  const relative = path.relative(root, target);
  return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

/** @param {string} directory @param {string} field */
function checkRoot(directory, field) {
  if (!entryAt(directory)?.isDirectory() || fs.realpathSync(directory) !== directory) {
    throw new UpdatePathError('.', field, 'Use an existing directory reached without symbolic links.');
  }
}

/** @param {string} input */
export function inspectSourceTree(input) {
  const root = path.resolve(input);
  checkRoot(root, 'model-root');
  inspect(root);
  return root;

  /** @param {string} directory */
  function inspect(directory) {
    for (const name of fs.readdirSync(directory).sort()) {
      const file = path.join(directory, name);
      const entry = fs.lstatSync(file);
      if (entry.isDirectory()) {
        inspect(file);
      } else if (!entry.isFile()) {
        throw new UpdatePathError(path.relative(root, file), 'root', 'Only regular files and directories can be copied.');
      }
    }
  }
}

/** @param {any} manifest */
export function inspectPointers(manifest) {
  for (const [plane, fields] of Object.entries(manifest?.planes ?? {})) {
    for (const [field, value] of Object.entries(fields ?? {})) {
      if (field === 'folder') {
        continue;
      }
      const coordinates = `planes.${plane}.${field}`;
      const inspect = (pointer, location) => {
        if (typeof pointer !== 'string') {
          return;
        }
        const relative = pointer.replace(/^\.\//u, '');
        if (/[\\:\p{Cc}]/u.test(relative) || relative.split('/').some((part) => !part || part === '..' || part === '.')) {
          throw new UpdatePathError('narrative.yaml', location, 'Use a safe path relative to the model root.');
        }
      };
      if (Array.isArray(value)) {
        value.forEach((pointer, index) => inspect(pointer, `${coordinates}[${index}]`));
      } else {
        inspect(value, coordinates);
      }
    }
  }
}

/** @param {string} root @param {string} requested */
export function checkDestination(root, requested) {
  const output = path.resolve(requested);
  if (contains(root, output) || contains(output, root)) {
    throw new UpdatePathError('.', 'output', 'Choose an output directory outside the source tree.');
  }
  checkRoot(path.dirname(output), 'output');
  if (entryAt(output)) {
    throw new UpdatePathError('.', 'output', 'Choose an output directory that does not exist.');
  }
  return output;
}

/**
 * @param {string} root
 * @param {string|undefined} output
 * @param {(staging: string) => void} prepare
 */
export function withStagedCopy(root, output, prepare) {
  const scratch = fs.realpathSync(tmpdir());
  let parent = scratch;
  if (contains(root, scratch)) {
    parent = output === undefined ? path.dirname(root) : path.dirname(checkDestination(root, output));
  }
  const temporary = fs.mkdtempSync(path.join(parent, '.schema-update-copy-'));
  try {
    const staging = path.join(temporary, 'model');
    fs.cpSync(root, staging, { recursive: true, errorOnExist: true, force: false });
    prepare(inspectSourceTree(staging));
  } finally {
    fs.rmSync(temporary, { recursive: true, force: true });
  }
}

/**
 * @param {string} staging
 * @param {string} output
 * @param {string} manifest
 */
export function publishCopy(staging, output, manifest) {
  // mkdir claims the exact destination in one operation, including on POSIX.
  try {
    fs.mkdirSync(output);
  } catch (error) {
    if (error?.code === 'EEXIST') {
      throw new UpdatePathError('.', 'output', 'Choose an output directory that does not exist.');
    }
    throw error;
  }

  const entrypoint = path.join(staging, manifest);
  try {
    // Install the model entry point after all its files.
    fs.cpSync(staging, output, {
      recursive: true, errorOnExist: true, force: false, filter: (file) => file !== entrypoint,
    });
    fs.copyFileSync(entrypoint, path.join(output, manifest), fs.constants.COPYFILE_EXCL);
  } catch (error) {
    fs.rmSync(output, { recursive: true, force: true });
    throw error;
  }
}
