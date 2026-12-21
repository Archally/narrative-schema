// SPDX-License-Identifier: Apache-2.0

interface StageEntity {
  id: string;
  entityType: string;
  parentId?: string;
  language?: string;
  data: Record<string, unknown>;
}

interface StagePointer {
  role: string;
  label: string;
  status: string;
  content?: unknown;
  location: { file: string; path: string };
}

export interface StageReference {
  sourceId: string | null;
  targetId: string;
  targetEntityType: 'character' | 'line' | 'story_event' | 'screenplay_block';
  relationType: string;
  field: string;
  plane: 'orchestration' | 'delivery';
  pointerLabel: string;
  location: { file: string; path: string };
  language?: string;
  delivery_id?: string;
  sourceSceneId?: string;
  castTrackId?: string;
  resolved: boolean;
  ambiguous: boolean;
}

export interface StageLinkFinding {
  code: string;
  layer: 'structure' | 'reference';
  severity: 'error' | 'warning';
  section: 'cross' | 'warnings';
  file: string;
  path: string;
  pointerLabel: string;
  message: string;
  missingTargetId?: string;
  language?: string;
  delivery_id?: string;
}

export declare function collectStageLinks(
  source: { root: Record<string, unknown>; pointers: readonly StagePointer[] },
  entities: readonly StageEntity[],
): { references: StageReference[]; findings: StageLinkFinding[] };

export type StageLinkCollector = typeof collectStageLinks;

export declare function instructionSource(row: Record<string, unknown>): 'prompt' | 'direction' | 'anchor';
