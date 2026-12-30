// @ts-check
// SPDX-License-Identifier: FSL-1.1-Apache-2.0
import {
  NARRATIVE_CURRENT_SUITE_RELEASE,
  NARRATIVE_DISK_SUITE_RELEASES,
} from '../validator/core/suite-releases.mjs';

/** @param {string} from @param {string} to */
function declarationOnly(from, to) {
  /** @param {string} release */
  return (release) => release === from ? to : release;
}

const [legacy, ...later] = NARRATIVE_DISK_SUITE_RELEASES;
export const legacyRelease = legacy;
export const legacyLine = legacy.split('.').slice(0, 2).join('.');
export const upgradeReleases = [legacyLine, ...later];

// Keys identify the destination of each migration. Product constants define the traversal.
export const releaseLinks = new Map([
  [later[0], declarationOnly(legacyLine, later[0])],
  ['1.8.1', declarationOnly('1.8.0', '1.8.1')],
  ['1.8.2', declarationOnly('1.8.1', '1.8.2')],
  ['1.8.3', declarationOnly('1.8.2', '1.8.3')],
  ['1.8.4', declarationOnly('1.8.3', '1.8.4')],
  ['1.8.5', declarationOnly('1.8.4', '1.8.5')],
  ['1.8.6', declarationOnly('1.8.5', '1.8.6')],
  ['1.8.7', declarationOnly('1.8.6', '1.8.7')],
  ['1.8.8', declarationOnly('1.8.7', '1.8.8')],
  ['1.8.9', declarationOnly('1.8.8', '1.8.9')],
  ['1.8.10', declarationOnly('1.8.9', '1.8.10')],
  ['1.8.11', declarationOnly('1.8.10', '1.8.11')],
  ['1.8.12', declarationOnly('1.8.11', '1.8.12')],
  ['1.8.13', declarationOnly('1.8.12', '1.8.13')],
  ['1.8.14', declarationOnly('1.8.13', '1.8.14')],
  ['1.8.15', declarationOnly('1.8.14', '1.8.15')],
  ['1.9.0', declarationOnly('1.8.15', '1.9.0')],
]);

/** @param {string} release */
export function normalizeUpgradeRelease(release) {
  return release === legacy ? legacyLine : release;
}

export { NARRATIVE_CURRENT_SUITE_RELEASE as currentRelease };
