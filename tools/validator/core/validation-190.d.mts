// SPDX-License-Identifier: Apache-2.0
import type { AuthoredProvenance } from './discovery-190.mjs';
import type { NormalizedNarrativeModel } from './normalize-190.mjs';

export interface NarrativeReleaseCapabilities {
  readonly is190: boolean;
  readonly legacySlidesDeprecated: boolean;
  readonly slidesDeclaration: 'slides' | 'planes.delivery.slides';
  readonly sceneOwnedPresence: boolean;
  readonly plainRemovedAndCalculableMessages: boolean;
  readonly sceneLengthMissingCheck: boolean;
  readonly newFilmCrossSceneMessage: boolean;
  readonly readAloneSkipsTimeboxChecks: boolean;
  readonly discoveryOwnsLoadChecks: boolean;
}

export function narrativeReleaseCapabilities(release: unknown): NarrativeReleaseCapabilities;

export function provenanceDocKey(
  pointerLabel: string,
  language?: string | null,
): string | null;

export function resolveAuthoredLocation(
  provenance: AuthoredProvenance | undefined,
  docKey: string | null,
  composedPointer: string,
  fallbackFile: string,
): { file: string; path: string };

export function remapFindingLocation<T>(
  finding: T,
  provenance: AuthoredProvenance | undefined,
  docKeyByLabel: ReadonlyMap<string, string | null>,
): T;

export function rewriteSchemaErrors190(params: {
  urn: string;
  doc: Record<string, unknown>;
  rawErrors: readonly unknown[] | null | undefined;
  pointerLabel: string;
  file: string;
  docKey: string | null;
  provenance?: AuthoredProvenance;
  normalizedModel?: NormalizedNarrativeModel | null;
  suppressManifestPlanes?: boolean;
}): { findings: unknown[]; remainingErrors: unknown[] };

export function checkSceneAppearances190(params: {
  scenesDoc: Record<string, unknown> | undefined;
  scenesFile: string;
  storyworldDoc: Record<string, unknown> | undefined;
  provenance?: AuthoredProvenance;
}): unknown[];

export function checkSceneDurations190(params: {
  scenesDoc: Record<string, unknown> | undefined;
  scenesFile: string;
  normalizedModel: NormalizedNarrativeModel;
  provenance?: AuthoredProvenance;
}): unknown[];

export function checkFilmSpans190(params: {
  filmDoc: Record<string, unknown> | undefined;
  filmFile: string;
  addLineOwner?: (shotId: string, lineId: string) => void;
  provenance?: AuthoredProvenance;
}): unknown[];

export function checkRecordOverlays190(params: {
  scenesDoc: Record<string, unknown> | undefined;
  storyworldDoc: Record<string, unknown> | undefined;
  scripts: readonly {
    label: string;
    file: string;
    language?: string;
    doc: Record<string, unknown>;
  }[];
  provenance?: AuthoredProvenance;
}): unknown[];

export function buildNormalizedValidationModel(
  source: unknown,
): NormalizedNarrativeModel | null;
