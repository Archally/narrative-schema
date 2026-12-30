// SPDX-License-Identifier: Apache-2.0
export const NARRATIVE_CURRENT_SUITE_RELEASE = '1.9.0';
export const NARRATIVE_BUNDLED_CURRENT_SUITE_RELEASE = '1.9.0';

export const NARRATIVE_SUPPORTED_SUITE_RELEASES = Object.freeze([
  '1.7.8',
  '1.8.0',
  '1.8.1',
  '1.8.2',
  '1.8.3',
  '1.8.4',
  '1.8.5',
  '1.8.6',
  '1.8.7',
  '1.8.8',
  '1.8.9',
  '1.8.10',
  '1.8.11',
  '1.8.12',
  '1.8.13',
  '1.8.14',
  '1.8.15',
  '1.9.0',
]);

export const NARRATIVE_DISK_SUITE_RELEASES = NARRATIVE_SUPPORTED_SUITE_RELEASES;

/** @param {string} release @param {string} currentRelease */
function targetsNewerRelease(release, currentRelease) {
  const bundledComponents = currentRelease.split('.').map(BigInt);
  const components = release.split('.').map(BigInt);
  for (const [index, bundledComponent] of bundledComponents.entries()) {
    if (components[index] !== bundledComponent) {
      return components[index] > bundledComponent;
    }
  }
  return false;
}

/** @param {unknown} release @param {string} minimum */
export function releaseAtLeast(release, minimum) {
  if (typeof release !== 'string') {
    return false;
  }
  if (!/^\d+\.\d+\.\d+$/u.test(release)) {
    return false;
  }
  return !targetsNewerRelease(minimum, release);
}

/**
 * @param {{schemaVersion?: unknown}} root
 * @param {string} manifestFile
 * @param {string} [currentRelease]
 */
export function schemaVersionFinding(root, manifestFile, currentRelease = NARRATIVE_BUNDLED_CURRENT_SUITE_RELEASE) {
  const supported = NARRATIVE_SUPPORTED_SUITE_RELEASES;
  const release = root.schemaVersion;
  if (typeof release !== 'string' || !/^\d+\.\d+\.\d+$/u.test(release)) {
    return undefined;
  }
  if (release === currentRelease) {
    return undefined;
  }
  const known = supported.includes(release);
  if (known && targetsNewerRelease(release, currentRelease)) {
    return undefined;
  }
  let message;
  if (known) {
    message = `Narrative schema release ${release} is older than ${currentRelease}. Run schema-update to upgrade the model.`;
  } else if (targetsNewerRelease(release, currentRelease)) {
    message = `Narrative model targets ${release}. This validator knows up to ${currentRelease}. Update the tools.`;
  } else {
    message = `Unknown Narrative schema release ${release}. Supported releases: ${supported.join(', ')}.`;
  }
  return {
    layer: 'schema',
    code: known ? 'schema_version_outdated' : 'schema_version_unknown',
    severity: known ? 'warning' : 'error',
    file: manifestFile,
    path: '/schemaVersion',
    pointerLabel: 'root',
    section: known ? 'warnings' : 'schema',
    message,
  };
}
