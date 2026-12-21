// SPDX-License-Identifier: Apache-2.0

import type { StagePerformanceFinding } from './stage-performance.mjs';

export { collectStageLinks } from './stage-links.mjs';

interface StagePolicy {
  stageSupported: boolean;
  minimumRelease: string;
}

export declare function stageAnnotationSchemaErrorKeys(
  policy: Pick<StagePolicy, 'stageSupported'>,
  errors: readonly { instancePath?: string; schemaPath: string; message?: string }[] | null | undefined,
  document: unknown,
): ReadonlySet<string>;

export declare function collectStageAnnotationFindingsForSource(
  release: unknown,
  schemaPointers: readonly { label: string; status: string; content?: unknown; location: { file: string } }[],
  options: StagePolicy & { pointers: readonly { label: string; status: string }[] },
): (StagePerformanceFinding | {
  layer: 'structure';
  code: 'release_feature_unsupported' | 'screenplay_wording_option_repeats_default'
    | 'variant_duplicate_cast_track' | 'variant_duplicate_cast_assignment'
    | 'script_orphan_block_words';
  severity: 'error' | 'warning';
  file: string;
  path: string;
  pointerLabel: string;
  section: 'cross' | 'warnings';
  message: string;
  language?: string;
})[];
