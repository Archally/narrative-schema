// Type declarations for the portable Narrative model builder.

import type { NormalizedNarrativeModel } from '../validator/core/normalize-190.d.mts';
import type {
  NarrativeReadError,
  NarrativeSource,
  SourceLocation,
} from '../validator/core/reader.d.mts';
import type {
  NarrativeReleaseNotice,
  NarrativeReleaseSelection,
} from '../validator/core/release-selection.d.mts';

export { NarrativeReadError };

export const NARRATIVE_MODEL_PLANES: readonly [
  'root',
  'intent',
  'knowledge',
  'orchestration',
  'delivery',
  'assurance',
];

export interface BuiltNarrativeEntity {
  id: string;
  type: string;
  file?: string;
  plane: string;
  layer?: string;
  slice?: string | null;
  file_prefix?: string | null;
  pointerLabel: string;
  name: string;
  parentId?: string;
  language?: string;
  scenicElementIds?: string[];
  parentLocationId?: string;
  childLocationIds?: string[];
  ancestorLocationIds?: string[];
  location: SourceLocation;
  occurrences: SourceLocation[];
  ambiguous: boolean;
  externalLinks: Record<string, unknown>[];
  data: Record<string, unknown>;
}

export interface BuiltNarrativeRelation {
  id: string;
  source: string;
  target: string;
  type: string;
  predicate: string;
  name?: string;
  plane: string;
  location: SourceLocation;
  occurrences: SourceLocation[];
}

export interface BuiltNarrativeReference {
  sourceId: string | null;
  targetId: string;
  relationType: string;
  field: string;
  plane: string;
  layer?: string;
  slice?: string | null;
  file_prefix?: string | null;
  pointerLabel: string;
  language?: string;
  location: SourceLocation;
}

export interface BuiltNarrativeDiagnostic {
  code: string;
  plane: string;
  layer?: string;
  slice?: string | null;
  file_prefix?: string | null;
  role: string;
  label: string;
  pointerPath: string;
  declaredFile: string | null;
  required: boolean;
  message: string;
  location: SourceLocation;
}

export interface BuiltNarrativeSemanticFacts {
  version: 1;
  loaded_planes: string[];
  loaded_roles: string[];
  timing:
    | { available: false; reason: 'untimed'; diagnostic: 'timing_unavailable_untimed' }
    | { available: true; reason: null; diagnostic: null };
  selection: {
    variant_id: null;
    delivery_id: null;
    language: null;
    order_source: 'sequence' | 'file' | 'graph' | null;
    scene_order: string[];
    available_variants: string[];
    available_languages: string[];
    variants: Record<string, { scene_ids: string[] | null; language: string | null }>;
  };
  source_files: Record<string, string>;
  availability: {
    graph: 'defined';
    timing: 'defined' | 'unavailable';
    storyworld_continuity: 'unavailable';
  };
}

export interface BuiltNarrativeMetadata {
  name: string | null;
  id: string | null;
  version: string | null;
  schemaVersion: '1.0';
  manifestFile: string;
  totalEntities: number;
  totalRelations: number;
  totalEntityOccurrences: number;
  duplicateIdCount: number;
  unresolvedReferenceCount: number;
  ambiguousReferenceCount: number;
  diagnosticCount: number;
  entityTypeCounts: Record<string, number>;
  planeCounts: Record<string, number>;
  relationTypeCounts: Record<string, number>;
}

export interface BuiltNarrativeModel {
  schema: 'narrative';
  schemaVersion: '1.0';
  planes: string[];
  entities: BuiltNarrativeEntity[];
  relations: BuiltNarrativeRelation[];
  occurrences: {
    byIdCount: Record<string, number>;
    duplicates: {
      id: string;
      occurrences: {
        entityType: string;
        plane: string;
        layer?: string;
        slice?: string | null;
        file_prefix?: string | null;
        pointerLabel: string;
        location: SourceLocation;
      }[];
    }[];
    unresolvedReferences: BuiltNarrativeReference[];
    ambiguousReferences: BuiltNarrativeReference[];
    resolvedReferencesWithoutSource: BuiltNarrativeReference[];
  };
  diagnostics: BuiltNarrativeDiagnostic[];
  semantic_facts: BuiltNarrativeSemanticFacts;
  normalized?: NormalizedNarrativeModel;
  metadata: BuiltNarrativeMetadata;
}

export interface BuilderCliArgs {
  model: string;
  output: string | null;
  pretty: boolean;
  stats: boolean;
  json: boolean;
  help: boolean;
}

export function buildSemanticFactsFromSource(
  source: NarrativeSource,
  normalized?: NormalizedNarrativeModel | null,
): BuiltNarrativeSemanticFacts;
export function buildNarrativeModelFromSource(source: NarrativeSource): BuiltNarrativeModel;
export function loadAndBuildNarrativeModel(inputPath: string): {
  source: NarrativeSource;
  model: BuiltNarrativeModel;
  releaseSelection: NarrativeReleaseSelection;
  notices: NarrativeReleaseNotice[];
};
export function getBlockingPointerDiagnostics(model: {
  diagnostics?: Array<{ role?: string; code?: string; message?: string }>;
}): Array<{ role?: string; code?: string; message?: string }>;
export function getBuilderHelpText(): string;
export function parseBuilderCliArgs(argv: readonly string[]): BuilderCliArgs;
export function formatBuilderStats(model: BuiltNarrativeModel): string;
export function runBuilderCli(
  argv?: readonly string[],
  options?: { io?: { stdout: (text: string) => void; stderr: (text: string) => void } },
): 0 | 2;
