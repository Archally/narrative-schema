// SPDX-License-Identifier: Apache-2.0
export declare const NARRATIVE_CURRENT_SUITE_RELEASE: '1.8.15';
export declare const NARRATIVE_BUNDLED_CURRENT_SUITE_RELEASE: '1.8.15';

export declare const NARRATIVE_SUPPORTED_SUITE_RELEASES: readonly [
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
  typeof NARRATIVE_CURRENT_SUITE_RELEASE,
];

export declare const NARRATIVE_DISK_SUITE_RELEASES: typeof NARRATIVE_SUPPORTED_SUITE_RELEASES;

export declare function releaseAtLeast(release: unknown, minimum: string): boolean;

export function schemaVersionFinding(root: { schemaVersion?: unknown }, manifestFile: string, currentRelease?: string): {
  layer: 'schema';
  code: 'schema_version_outdated' | 'schema_version_unknown';
  severity: 'warning' | 'error';
  file: string;
  path: '/schemaVersion';
  pointerLabel: 'root';
  section: 'warnings' | 'schema';
  message: string;
} | undefined;
