export declare const SYMMETRIC_RELATION_KINDS: ReadonlySet<string>;
export declare const KINSHIP_RELATION_KINDS: ReadonlySet<string>;
export declare const WAVE2_KNOWLEDGE_CODES: ReadonlySet<string>;

export interface Wave2Finding {
  layer: string;
  code: string;
  severity: 'error' | 'warning' | 'info';
  file: string;
  path: string;
  pointerLabel: string;
  section: string;
  message: string;
  reason?: string;
  witness_visit?: number;
  delivery_id?: string;
}

export interface Wave2FileContext {
  file?: string;
  pointerLabel?: string;
}

export declare function checkKinshipRelations(
  relations: readonly unknown[] | undefined,
  context?: Wave2FileContext,
): Wave2Finding[];

export type CharacterChange = 'changes' | 'steadfast' | 'not_recorded';

export interface CharacterChangeRow {
  character_id: string;
  change: CharacterChange;
  state?: string;
}

export declare function classifyCharacterChange(characters: readonly unknown[] | undefined): CharacterChangeRow[];

export declare function checkStoryFactsStatic(
  facts: readonly unknown[] | undefined,
  events: readonly unknown[] | undefined,
  context?: Wave2FileContext,
): Wave2Finding[];

export interface EventOccurrence {
  visitIndex: number;
  visitNumber: number | null;
  sceneId: string | null;
  tellingPosition: number | null;
  placement: 'told' | 'backstory' | 'off_screen';
}

export declare function locateEventOnRoute(
  eventDoc: Record<string, unknown>,
  visits: ReadonlyArray<{ scene_id: string; arrival: string | null; departure: string | null; visitNumber: number }>,
): EventOccurrence[] | null;

export type FactLearning = {
  fact_id: string;
  /** `audience` or a character id. */
  learner: string;
  event_id: string | null;
  visit: number | null;
  how: 'from_start' | 'telling' | 'backstory' | 'off_screen' | 'off_screen_unplaced';
};

export interface FactKnowledgeAtVisit {
  visit: number;
  scene_id: string;
  audience: string[];
  characters: Record<string, string[]>;
}

export interface FactRequirementRow {
  event_id: string;
  fact_id: string;
  learner: string;
  visit: number | null;
  scene_id?: string | null;
  status: 'satisfied' | 'violation' | 'skipped';
  reason?: 'unrevealed_on_route' | 'revealed_later' | 'order_in_scene_unproven' | 'untold_unplaced';
  how?: string;
  witness_visits: number[];
}

export interface StoryKnowledgeEvaluation {
  proven: boolean;
  delivery_id: string | null;
  learnings: FactLearning[];
  by_visit: FactKnowledgeAtVisit[];
  requirements: FactRequirementRow[];
  findings: Wave2Finding[];
}

export declare function evaluateStoryKnowledge(
  facts: readonly unknown[] | undefined,
  events: readonly unknown[] | undefined,
  visits: readonly unknown[] | undefined,
  routeContext?: unknown,
): StoryKnowledgeEvaluation;

export declare function checkSceneAnnotations(
  scene: Record<string, unknown>,
  scenePath: string,
  checkRef: (target: unknown, kind: string, path: string) => void,
  pushError: (code: string, path: string, message: string) => void,
): void;
