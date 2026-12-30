// SPDX-License-Identifier: Apache-2.0

export interface DeliveryVisit {
  scene_id: string;
  arrival: string | null;
  departure: string | null;
  visitNumber: number;
  entry_segment?: unknown;
  played_segments?: unknown[];
}

export interface ConnectedVisit {
  visit: number;
  sceneId: string;
  arrival: string | null;
  departure: string | null;
}

export function createDeliveryGraph(
  graph: Record<string, unknown>,
  screenplay?: Record<string, unknown>,
): {
  transitions: Record<string, unknown>[];
  initial: Map<string, unknown>;
  playedSegments(scene: unknown, entrySegment: unknown, departureSegment: unknown): unknown[];
  moves(scene: unknown, entrySegment: unknown, state: Map<string, unknown>): Record<string, unknown>[];
};

export function applyDeliveryEffects(
  state: Map<string, unknown>,
  effects: unknown,
): Map<string, unknown>;

export function declaredPathVisits(
  scenesDoc: Record<string, unknown> | undefined,
  pathId: unknown,
  replay?: { screenplay?: Record<string, unknown>; includeSegments?: boolean },
): DeliveryVisit[] | null;

export function indexConnectedTransitions(
  scenesDoc: Record<string, unknown> | undefined,
): { entry: string; transitionsById: Map<string, Record<string, unknown>> } | null;

export function walkConnectedPath(
  entry: string,
  path: unknown,
  transitionsById: ReadonlyMap<string, Record<string, unknown>>,
): ConnectedVisit[] | null;

export function connectedPathVisits(
  scenesDoc: Record<string, unknown> | undefined,
  pathId: unknown,
): ConnectedVisit[] | null;

export function orderDeliveryScenes(scenes: Record<string, unknown>[]): string[];
