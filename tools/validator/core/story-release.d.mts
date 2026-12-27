// SPDX-License-Identifier: Apache-2.0
type Row = Record<string, unknown>;
type Pointer = { content?: unknown; location: { file: string } };

export function supportsStoryFields(release: unknown): boolean;
export function supportsCertaintyFields(release: unknown): boolean;
export function isStoryKnowledgePointer(label: string | undefined): boolean;
export function storyPointerRequired(label: string, required: boolean, release: unknown): boolean;
export function isStoryShapeSchemaPath(label: string | undefined, path: string): boolean;
export function isCertaintySchemaPath(label: string | undefined, path: string, document?: unknown): boolean;
export function isCertaintySchemaError(
  finding: { pointerLabel?: string; path: string; message: string },
  pointers: ReadonlyMap<string, Pointer>,
): boolean;
export function collectStoryReleaseFindings(release: unknown, pointers: ReadonlyMap<string, Pointer>): Array<{
  code: 'release_feature_unsupported';
  severity: 'error';
  layer: 'structure';
  section: 'cross';
  file: string;
  pointerLabel: string;
  path: string;
  message: string;
}>;
export function checkThemeEventPair(
  pair: Row,
  path: string,
  events: ReadonlyMap<string, Row>,
  issue: (code: string, path: string, message: string) => void,
  withhold?: (id: string) => boolean,
): void;
