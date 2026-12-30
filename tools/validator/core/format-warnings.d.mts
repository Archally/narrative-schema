// SPDX-License-Identifier: Apache-2.0
export const NARRATIVE_FORMAT_ANNOTATIONS: Readonly<Record<string, true>>;

export interface NarrativeFormatWarning {
  layer: 'schema';
  code: 'schema_format_warning' | 'schema_format_invalid';
  severity: 'warning' | 'error';
  file: string;
  path: string;
  pointerLabel: string;
  section: 'warnings' | 'schema';
  message: string;
}

export type NarrativeFormatChecks = (
  urn: string,
  document: unknown,
  file: string,
  pointerLabel: string,
  findings: {
    push(finding: NarrativeFormatWarning): unknown;
    some(predicate: (finding: { code: string; file: string; path: string }) => boolean): boolean;
  },
  locate?: (label: string, file: string, path: string) => { file: string; path: string },
) => void;

export function createNarrativeFormatChecks(
  release: unknown,
  schemas: Iterable<Record<string, unknown>>,
): NarrativeFormatChecks | undefined;
