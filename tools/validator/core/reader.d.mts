// SPDX-License-Identifier: Apache-2.0

import type {
  AuthoredProvenance,
  ComposedNarrative,
  DiscoveredFile,
  Finding,
} from './discovery-190.d.mts';
import type { NarrativeReleaseSelection } from './release-selection.d.mts';

export {
  NARRATIVE_HISTORICAL_MAX_RELEASE,
  NARRATIVE_SCHEMA_VERSION_MISSING_CODE,
  NARRATIVE_UNPINNED_1_9_FINDING_MESSAGE,
  NARRATIVE_UNPINNED_LEGACY_NOTICE_MESSAGE,
  isHistoricalNarrativeRelease,
  manifestHasLegacyPlanes,
  selectNarrativeRelease,
} from './release-selection.d.mts';

export const NARRATIVE_ROOT_SCHEMA_URN: 'urn:narrative:talk:1.0.0';
export const NARRATIVE_SCENES_SCHEMA_URN_V1: 'urn:narrative:scenes:1.0.0';
export const NARRATIVE_SCENES_SCHEMA_URN_V1_1: 'urn:narrative:scenes:1.1.0';
export const NARRATIVE_STORYWORLD_SCHEMA_URN: 'urn:narrative:storyworld:1.0.0';
export const NARRATIVE_PLANES: readonly [
  'intent',
  'knowledge',
  'orchestration',
  'delivery',
  'assurance',
];

export type NarrativeReadErrorCode =
  | 'root_not_found'
  | 'manifest_not_found'
  | 'manifest_read_error'
  | 'manifest_parse_error'
  | 'manifest_invalid';

export class NarrativeReadError extends Error {
  code: NarrativeReadErrorCode;
  path?: string;
  constructor(code: NarrativeReadErrorCode, message: string, targetPath?: string);
}

export interface SourceLocation {
  file: string;
  path: string;
}

export interface NarrativePointerEntry {
  plane: string;
  role: string;
  label: string;
  pointerPath: string;
  schemaUrn: string | null;
  required: boolean;
  readOnly: boolean;
  status: 'omitted' | 'invalid_pointer' | 'missing' | 'unreadable' | 'parse_error' | 'loaded';
  declaredFile: string | null;
  resolvedPath: string | null;
  relativeFile: string | null;
  content: unknown;
  location: SourceLocation;
  declaredAt: SourceLocation;
  index?: number;
  language?: string;
}

export interface NarrativeReaderDiagnostic {
  code: string;
  plane: string;
  role: string;
  label: string;
  pointerPath: string;
  declaredFile: string | null;
  resolvedPath: string | null;
  schemaUrn: string | null;
  required: boolean;
  message: string;
  location: SourceLocation;
  layer?: string;
  slice?: string | null;
  file_prefix?: string | null;
  severity?: 'error' | 'warning';
}

export interface NarrativeSource {
  manifestPath: string;
  rootDir: string;
  manifestFile: string;
  id?: string;
  name?: string;
  version?: string;
  rootSchemaUrn: 'urn:narrative:talk:1.0.0';
  root: Record<string, unknown>;
  location: SourceLocation;
  hasIr: boolean;
  pointers: NarrativePointerEntry[];
  diagnostics: NarrativeReaderDiagnostic[];
  composed?: ComposedNarrative;
  provenance?: AuthoredProvenance;
  discoveredFiles?: DiscoveredFile[];
  discoveryFindings?: Finding[];
  releaseSelection?: NarrativeReleaseSelection;
  slides?: unknown | null;
}

export function resolveScenesSchemaUrn(
  doc: unknown,
): 'urn:narrative:scenes:1.0.0' | 'urn:narrative:scenes:1.1.0';
export function resolveManifestPath(inputPath: string): string;
export function readNarrativeSource(inputPath: string, sourceReleaseWhenUnpinned?: string): NarrativeSource;
