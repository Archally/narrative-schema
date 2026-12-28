// SPDX-License-Identifier: Apache-2.0
type Pointer = { content?: unknown; location: { file: string } };

export function collectPortableHeadingAdjacencyFindings(
  release: unknown,
  screenplay: Pointer | undefined,
): ReturnType<typeof collectFeatureChecks>;

export function collectFeatureReleaseFindings(
  release: unknown,
  pointers: ReadonlyMap<string, Pointer>,
  policy: { mode: 'strict' | 'compat'; stageSupported: boolean },
): Array<{
  code: 'release_feature_unsupported';
  severity: 'error' | 'warning';
  layer: 'structure';
  section: 'cross' | 'warnings';
  file: string;
  pointerLabel: string;
  path: string;
  message: string;
}>;
export function isFeatureSchemaError(
  release: unknown,
  finding: { pointerLabel?: string; path: string },
  pointers: ReadonlyMap<string, Pointer>,
): boolean;
export function collectFeatureChecks(
  release: unknown,
  pointers: ReadonlyMap<string, Pointer>,
  entityOccurrences: ReadonlyArray<{ id: string; entityType: string }>,
  shouldWithholdMissingReference?: (targetId: string) => boolean,
): Array<{
  layer: 'reference' | 'storyworld' | 'screenplay';
  code: string;
  severity: 'error' | 'warning';
  file: string;
  path: string;
  pointerLabel: string;
  section: 'cross' | 'warnings';
  message: string;
}>;
