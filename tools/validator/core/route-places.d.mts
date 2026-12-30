import type { Wave1Finding } from './wave1-checks.mjs';

export const LOCATION_SEMANTICS_REFERENCE_RELATIONS: ReadonlySet<string>;

export interface IndexedLocation {
  id: string;
  name: string;
  index: number;
  file: string;
  path: string;
  ambiguous: boolean;
  parentLocationId: string | null;
  childLocationIds: string[];
  ancestorLocationIds: string[];
  scenicElementIds: string[];
  record: Record<string, unknown>;
}

export interface IndexedScenicElement {
  id: string;
  name: string;
  summary: string | undefined;
  picture_asset: string | undefined;
  ownerLocationId: string;
  ambiguousOwner: boolean;
  duplicate: boolean;
  locationIndex: number;
  elementIndex: number;
  file: string;
  path: string;
  ownerPath: string;
  record: Record<string, unknown>;
}

export interface IndexedPhysicalConnection {
  index: number;
  name: string;
  trimmedName: string;
  from_location_ref: string | null;
  to_location_ref: string | null;
  file: string;
  path: string;
}

export interface LocationGeographyIndex {
  file: string;
  locationCounts: Map<string, number>;
  locationsById: Map<string, IndexedLocation>;
  parentByLocation: Map<string, string | null>;
  childrenByLocation: Map<string, string[]>;
  ancestorsByLocation: Map<string, string[]>;
  scenicElementCounts: Map<string, number>;
  scenicElementOccurrences: IndexedScenicElement[];
  scenicElementsById: Map<string, IndexedScenicElement>;
  scenicElementsByLocation: Map<string, IndexedScenicElement[]>;
  physicalConnections: IndexedPhysicalConnection[];
  locationContainsOrEquals(ancestorOrSameLocId: string, targetLocId: string): boolean;
}

export interface SceneBasePlacePhase {
  phase: 'base';
  source: 'screenplay_setting' | 'scene_location';
  location_ref: string;
  transition_ref: null;
}

export interface SceneRoutePlacePhase {
  phase: 'route_setting';
  source: 'route_setting';
  location_ref: string;
  transition_ref: string;
}

export type SceneEffectivePlacePhase = SceneBasePlacePhase | SceneRoutePlacePhase;

export interface SceneEffectivePlacePhasesResult {
  base: SceneBasePlacePhase | null;
  routeOverrides: SceneRoutePlacePhase[];
  knownPhases: SceneEffectivePlacePhase[];
  hasUnknownBase: boolean;
}

export interface EventEffectivePlace {
  source: 'event_location' | 'route_setting' | 'screenplay_setting' | 'scene_location';
  location_ref: string;
  transition_ref: string | null;
}

export interface EventEffectivePlacesResult {
  places: EventEffectivePlace[];
  unresolvedTransitions: Array<string | null>;
  hasUnresolvedPlace: boolean;
}

export interface LocationSemanticsContext {
  occurrences?: {
    entityOccurrences?: readonly { id: string; entityType: string }[];
  };
  storyworldDoc?: Record<string, unknown>;
  storyworldFile?: string;
  storyworldPointerLabel?: string;
  scenesDoc?: Record<string, unknown>;
  scenesFile?: string;
  scenesPointerLabel?: string;
  screenplayDoc?: Record<string, unknown>;
  screenplayFile?: string;
  screenplayPointerLabel?: string;
  includeDuplicateLocations?: boolean;
  authoredAddress?: (label: string, file: string, path: string) => string;
  shouldWithholdMissingReference?: (targetId: string) => boolean;
}

export function checkEventLocations(
  events: unknown[],
  screenplay: Record<string, unknown> | undefined,
  transitions: unknown[],
  issue: (code: string, path: string, message: string) => void,
  scenesDoc?: Record<string, unknown>,
  geography?: LocationGeographyIndex,
  variantsDoc?: Record<string, unknown>,
): void;

export function indexLocationGeography(
  storyworldDoc: Record<string, unknown> | undefined,
  options?: { storyworldFile?: string },
): LocationGeographyIndex;

export function resolveSceneEffectivePlacePhases(
  sceneId: string,
  scenesDoc: Record<string, unknown> | undefined,
  screenplayDoc: Record<string, unknown> | undefined,
  transitions?: readonly unknown[],
): SceneEffectivePlacePhasesResult;

export function resolveEventEffectivePlaces(
  event: Record<string, unknown>,
  scenesDoc: Record<string, unknown> | undefined,
  screenplayDoc: Record<string, unknown> | undefined,
  transitions?: readonly unknown[],
): EventEffectivePlacesResult;

export function checkLocationSemantics(context: LocationSemanticsContext): Wave1Finding[];
