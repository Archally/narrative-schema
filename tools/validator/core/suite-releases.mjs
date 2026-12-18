// SPDX-License-Identifier: Apache-2.0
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
]);

export const NARRATIVE_BUNDLED_CURRENT_SUITE_RELEASE = '1.8.9';

const bundledComponents = NARRATIVE_BUNDLED_CURRENT_SUITE_RELEASE.split('.').map(BigInt);

/** @param {string} release */
function targetsNewerRelease(release) {
  const components = release.split('.').map(BigInt);
  for (const [index, bundledComponent] of bundledComponents.entries()) {
    if (components[index] !== bundledComponent) {
      return components[index] > bundledComponent;
    }
  }
  return false;
}

/** @param {{schemaVersion?: unknown}} root @param {string} manifestFile */
export function schemaVersionFinding(root, manifestFile) {
  const release = root.schemaVersion;
  if (typeof release !== 'string' || !/^\d+\.\d+\.\d+$/u.test(release)) {
    return undefined;
  }
  if (release === NARRATIVE_BUNDLED_CURRENT_SUITE_RELEASE) {
    return undefined;
  }
  const known = NARRATIVE_SUPPORTED_SUITE_RELEASES.includes(release);
  let message;
  if (known) {
    message = `Narrative schema release ${release} is older than ${NARRATIVE_BUNDLED_CURRENT_SUITE_RELEASE}. Run schema-update to upgrade the model.`;
  } else if (targetsNewerRelease(release)) {
    message = `Narrative model targets ${release}. This validator knows up to ${NARRATIVE_BUNDLED_CURRENT_SUITE_RELEASE}. Update the tools.`;
  } else {
    message = `Unknown Narrative schema release ${release}. Supported releases: ${NARRATIVE_SUPPORTED_SUITE_RELEASES.join(', ')}.`;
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
