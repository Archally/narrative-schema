// @ts-check
import fs from 'node:fs';
import path from 'node:path';
import { isNarrativeSideDirectory } from './unread-files.mjs';

/**
 * List candidate file names without opening them or following directory symlinks.
 * Inaccessible directories supply no inventory and leave legacy validation intact.
 * @param {string} rootDir
 */
export function listNarrativeFileNames(rootDir) {
  /** @type {string[]} */
  const names = [];

  /** @param {string} relativeDirectory */
  function visit(relativeDirectory) {
    let entries;
    try {
      entries = fs.readdirSync(path.join(rootDir, relativeDirectory), { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const file = relativeDirectory ? `${relativeDirectory}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (relativeDirectory || !isNarrativeSideDirectory(entry.name)) visit(file);
      } else if (entry.isFile() || entry.isSymbolicLink()) {
        if (/\.ya?ml$/i.test(entry.name)) names.push(file);
      }
    }
  }

  visit('');
  return names;
}
