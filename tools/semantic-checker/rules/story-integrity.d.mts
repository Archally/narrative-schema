export const SHARED_STORY_INTEGRITY_RULE_IDS: readonly [
  'character_kinship_conflict',
  'event_cause_not_real',
  'scene_bearer_absent',
  'story_fact_unused',
];

export type SharedStoryIntegrityRuleId = (typeof SHARED_STORY_INTEGRITY_RULE_IDS)[number];

export interface SharedStoryIntegrityFinding {
  ruleId: SharedStoryIntegrityRuleId;
  code: SharedStoryIntegrityRuleId;
  severity: 'warn';
  file: string;
  path: string;
  entityId: string;
  targetId?: string;
  message: string;
  details: Record<string, unknown>;
}

export interface NormalizedAppearance {
  scene: string;
  presence: string;
  onTransitions: string[] | null;
}

export interface NormalizedCharacter {
  id: string;
  name: string;
  appearances: NormalizedAppearance[];
}

export interface NormalizedRelation {
  id: string;
  from: string;
  to: string;
  kind: string;
  file: string;
  path: string;
}

export interface NormalizedFactReveal {
  index: number;
  factRef: string;
  audience: boolean;
  characterRefs: string[];
}

export interface NormalizedStoryEvent {
  id: string;
  title: string;
  index: number;
  occursIn: string | null;
  untold: 'backstory' | 'off_screen' | null;
  modality: string | null;
  onTransitions: string[] | null;
  tellingPosition: number | null;
  requiresEvents: unknown;
  revealsFacts: NormalizedFactReveal[];
  requiresKnownFacts: Array<{ index: number; factRef: string }>;
  falseBeliefs: Array<{ index: number; factRef: string }>;
  file: string;
  path: string;
}

export interface NormalizedStoryFact {
  id: string;
  statement: string;
  file: string;
  path: string;
}

export interface NormalizedScene {
  id: string;
  title: string;
  sceneIntents: Array<{ index: number; characterRef: string }>;
  internalViewpointCharacterRef: string | null;
  accounts: Array<{ index: number; sourceCharacterRef: string; factRef: string }>;
  file: string;
  path: string;
}

export interface NormalizedTransition {
  id: string;
  from: string | null;
  to: string | null;
  kind: string | null;
  when: Record<string, unknown> | null;
  effects: Record<string, unknown> | null;
  fromSegment: string | null;
  toSegment: string | null;
}

export interface NormalizedStoryPath {
  id: string;
  transitions: string[];
}

export interface NormalizedVariant {
  id: string;
  pathRef: string | null;
  sceneIds: string[] | null;
}

export interface StoryIntegrityVisit {
  sceneId: string;
  arrival: string | null;
  departure: string | null;
}

export interface SharedStoryIntegrityOptions {
  deliveryVisits?: readonly StoryIntegrityVisit[] | null;
  selectedSceneIds?: ReadonlySet<string> | readonly string[] | null;
}

export interface StoryIntegrityData {
  characters: NormalizedCharacter[];
  relations: NormalizedRelation[];
  events: NormalizedStoryEvent[];
  facts: NormalizedStoryFact[];
  scenes: NormalizedScene[];
  promiseAnswerFactRefs: string[];
  transitions: NormalizedTransition[];
  paths: NormalizedStoryPath[];
  variants: NormalizedVariant[];
  entrySceneId: string | null;
  endingSceneIds: Set<string>;
}

export function normalizeStoryEvent(
  rawEvent: Record<string, unknown>,
  id: string,
  index: number,
  file: string,
  path: string,
): NormalizedStoryEvent;

export function transitionsHoldOnVisit(
  onTransitions: readonly string[] | null,
  arrival: string | null,
  departure: string | null,
): boolean;

export function toldEventOccursOnVisit(
  event: Pick<NormalizedStoryEvent, 'untold' | 'occursIn' | 'onTransitions'>,
  sceneId: string,
  arrival: string | null,
  departure: string | null,
): boolean;

export function extractStoryIntegrityDataFromBuiltModel(builtModel: unknown): StoryIntegrityData;
export function extractStoryIntegrityDataFromDocs(input: {
  storyworldDoc?: Record<string, unknown>;
  storyworldFile?: string;
  scenesDoc?: Record<string, unknown>;
  scenesFile?: string;
  variantsDoc?: Record<string, unknown>;
}): StoryIntegrityData;
export function resolveDeliveryScopeOptions(
  data: StoryIntegrityData,
  variantId: string | null | undefined,
): SharedStoryIntegrityOptions;
export function evaluateCharacterKinshipConflict(data: StoryIntegrityData): SharedStoryIntegrityFinding[];
export function evaluateEventCauseNotReal(data: StoryIntegrityData): SharedStoryIntegrityFinding[];
export function evaluateSceneBearerAbsent(
  data: StoryIntegrityData,
  options?: SharedStoryIntegrityOptions,
): SharedStoryIntegrityFinding[];
export function evaluateStoryFactUnused(data: StoryIntegrityData): SharedStoryIntegrityFinding[];
export function evaluateSharedStoryIntegrityRule(
  ruleId: string,
  data: StoryIntegrityData,
  options?: SharedStoryIntegrityOptions,
): SharedStoryIntegrityFinding[];
