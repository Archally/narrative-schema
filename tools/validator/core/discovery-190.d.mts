// SPDX-License-Identifier: Apache-2.0

export type NarrativeKind =
  | 'intent'
  | 'concepts'
  | 'claims'
  | 'evidence'
  | 'assets'
  | 'storyworld'
  | 'infographics'
  | 'scenes'
  | 'film'
  | 'screenplay'
  | 'script'
  | 'variants'
  | 'qa'
  | 'rehearsal'
  | 'views';

export interface DiscoveredFile {
  file: string;
  kind: NarrativeKind;
  plane: string;
  slice: string | null;
  file_prefix: string | null;
  language: string | null;
  content: Record<string, unknown>;
}

export interface Finding {
  layer: string;
  code: string;
  severity: 'error' | 'warning';
  file: string;
  path: string;
  message: string;
  missingKind?: NarrativeKind;
  missingLanguage?: string;
  emptySlice?: string;
}

export interface ProvenanceEntry {
  file: string;
  path: string;
  plane: string;
  layer: NarrativeKind;
  slice: string | null;
  file_prefix: string | null;
  language: string | null;
  authoredFields: string[];
}

export type AuthoredProvenance = Record<string, ProvenanceEntry>;

export interface DiscoveredNarrative {
  manifest: Record<string, unknown>;
  slices: string[];
  files: DiscoveredFile[];
  findings: Finding[];
}

export interface ComposedNarrative {
  manifest: Record<string, unknown>;
  documents: Partial<Record<Exclude<NarrativeKind, 'script'>, Record<string, unknown>>>;
  scripts: Record<string, Record<string, unknown>>;
  primaryLanguage: string | null;
  provenance: AuthoredProvenance;
  findings: Finding[];
}

export const NARRATIVE_PLANE_ORDER: readonly [
  'intent',
  'knowledge',
  'orchestration',
  'delivery',
  'assurance',
  'presentation',
];
export const KIND_TO_PLANE: Readonly<Record<NarrativeKind, string>>;
export const DIVISIBLE_LISTS: Readonly<Record<string, readonly string[]>>;
export const SCRIPT_ROW_LISTS: readonly string[];

export function isSafeRelativePath(rawPath: string): boolean;
export function isLanguageTag(tag: unknown): tag is string;
export function normalizeLanguageTag(tag: string): string;
export function compareIdOrKey(left: string, right: string): number;
export function discoverNarrativeFiles(files: ReadonlyMap<string, string | null>): DiscoveredNarrative;
export function composeNarrative(discovered: DiscoveredNarrative): ComposedNarrative;
