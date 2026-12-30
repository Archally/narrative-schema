// SPDX-License-Identifier: Apache-2.0

import type { ComposedNarrative, NarrativeKind } from './discovery-190.d.mts';

export type Presence = 'on_screen' | 'heard' | 'in_story_off_stage' | 'mentioned';

export interface NormalizedAppearance {
  index: number;
  characterId: string;
  presence: Presence[];
  strongest: Presence | null;
  onTransitions: string[] | null;
  note: string | null;
}

export interface NormalizedScene {
  id: string;
  position: number;
  prev: string | null;
  next: string | null;
  durationMs: number | null;
  durationSource: 'segments' | 'written' | null;
  segments: { id: string; durationMs: number | null }[];
  appearances: NormalizedAppearance[];
}

export interface Visit {
  visit: number;
  sceneId: string;
  arrival: string | null;
  departure: string | null;
}

export interface PlayedVisit extends Visit {
  entrySegment: string | null;
  playedSegments: string[];
}

export interface OneSidedLink {
  relation: 'claim_evidence' | 'asset_claim' | 'asset_concept';
  from: string;
  to: string;
  heldBy: string;
}

export interface NormalizedVariant {
  id: string;
  pathId: string | null;
  sceneIds: string[] | null;
  sceneSource: 'path' | 'written';
  readAlone: boolean;
  speakerIndependent: boolean;
}

export interface NormalizedShot {
  id: string;
  sceneId: string | null;
  sceneSource: 'written' | 'spans';
  lineIds: string[];
}

export interface NormalizedNarrativeModel {
  shape: 1;
  sourceRelease: string | null;
  manifest: {
    id: string | null;
    name: string;
    version: string;
    primaryLanguage: string | null;
    slides: string | null;
  };
  documents: { [K in Exclude<NarrativeKind, 'script'>]: Record<string, unknown> | null } & {
    scripts: Record<string, Record<string, unknown>>;
    slides: unknown | null;
  };
  sceneOrder: string[];
  scenes: Record<string, NormalizedScene>;
  characters: Record<string, { id: string; appearances: { sceneId: string; index: number }[] }>;
  links: {
    claimsByEvidence: Record<string, string[]>;
    assetsByClaim: Record<string, string[]>;
    assetsByConcept: Record<string, string[]>;
    oneSided: OneSidedLink[];
  };
  paths: Record<string, { visits: Visit[]; firstVisits: string[] } | null>;
  variants: Record<string, NormalizedVariant>;
  shots: Record<string, NormalizedShot>;
}

export interface RouteAppearance {
  visit: number | null;
  sceneId: string;
  index: number;
  presence: Presence[];
  strongest: Presence | null;
  takenTransition: string | null;
}

export interface FirstEntrance {
  sceneId: string;
  visit: number | null;
  takenTransition: string | null;
}

export interface PresenceCounts {
  distinctSceneCount: number;
  totalAppearances: number;
  onScreenCount: number;
  heardCount: number;
  inStoryOffStageCount: number;
  mentionedCount: number;
}

export function authoredSceneAppearanceDetails(
  scene: unknown,
): { presence: string | null; onTransitions: string[] | null }[];
export function legacyAppearancePresence(appearance: Record<string, unknown>): string[];
export function normalizedAppearanceTransitions(appearance: Record<string, unknown>): string[] | null;
export function secondsToMilliseconds(seconds: unknown): number | null;
export function sumTimedSegments(segments: { durationMs: number | null }[]): number | null;
export function createAppearanceOverlayMatcher(
  readAppearances: (sceneId: string) => ReadonlyArray<{ characterId: string; onTransitions: string[] | null; index: number }>,
): (sceneId: string, characterId: string, transitions: string[] | null) => number[];

export function normalizeNarrativeModel(
  composed: Pick<ComposedNarrative, 'manifest' | 'documents' | 'scripts'> & {
    primaryLanguage?: string | null;
  },
  slides?: unknown,
): NormalizedNarrativeModel;
export function linearVisits(model: NormalizedNarrativeModel): Visit[];
export function playedVisits(model: NormalizedNarrativeModel, pathId: string): PlayedVisit[] | null;
export function appearancesOnRoute(
  model: NormalizedNarrativeModel,
  characterId: string,
  visits: Visit[] | null,
): RouteAppearance[];
export function firstEntrance(
  model: NormalizedNarrativeModel,
  characterId: string,
  visits: Visit[] | null,
): FirstEntrance | null;
export function presenceCounts(
  model: NormalizedNarrativeModel,
  characterId: string,
  visits: Visit[] | null,
): PresenceCounts;
export function visitDuration(
  model: NormalizedNarrativeModel,
  sceneId: string,
  playedSegments: string[] | null,
): { durationMs: number | null; partial: boolean };
export function isSpeakerIndependentDelivery(variant: Record<string, unknown>): boolean;

export function createShotSpanInspector(lines: unknown): (spans: Record<string, unknown> | null) =>
  | { status: 'none' }
  | { status: 'missing_line'; lineId: string }
  | { status: 'backwards'; from: string; to: string }
  | { status: 'ok'; scenes: string[]; singleScene: boolean; lineIds: string[] };

export function selectedVariantScenes(
  variant: Record<string, unknown>,
  model?: NormalizedNarrativeModel | null,
): { ids: unknown[] | null; field: 'path_ref' | 'scene_selection.scene_ids' | null };
