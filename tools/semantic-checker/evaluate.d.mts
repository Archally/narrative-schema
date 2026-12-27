import type { RuleDefinition, Severity } from '@archally/semantic-checker';

export const SEMANTIC_FACTS_VERSION: 1;
export const SEMANTIC_PROFILES: readonly ['auto', 'base', 'film'];
export const FILM_TRIGGER_ROLES: readonly ['film', 'storyworld', 'screenplay'];
export const FILM_TRIGGER_PLANES: readonly [
  'orchestration.film',
  'knowledge.storyworld',
  'orchestration.screenplay',
];
export const BASE_DECLARATIVE_RULE_IDS: readonly string[];
export const BASE_CUSTOM_RULE_IDS: readonly string[];
export const FILM_CONTINUITY_RULE_IDS: readonly [
  'character-entrance-after-need',
  'character-absent-from-event',
  'event-before-its-requirement',
  'character_kinship_conflict',
  'event_cause_not_real',
  'scene_bearer_absent',
  'story_fact_unused',
  'fact_revealed_again',
  'account_before_knowledge',
];
export const STRUCTURAL_LENS_RULE_IDS: readonly [
  'claim-without-evidence',
  'payoff-without-earlier-setup',
  'broken-scene-sequence',
  'character-entrance-after-need',
  'character-absent-from-event',
  'event-before-its-requirement',
  'character_kinship_conflict',
  'event_cause_not_real',
  'scene_bearer_absent',
  'story_fact_unused',
  'fact_revealed_again',
  'account_before_knowledge',
  'prerequisite-untaught',
  'story-chronology',
  'object-continuity',
];

export type SemanticProfile = 'auto' | 'base' | 'film';
export type EffectiveSemanticProfile = 'base' | 'film';
export type SemanticProfileSource = 'explicit' | 'config' | 'auto';
export type SemanticFactsAvailabilityStatus = 'defined' | 'empty' | 'unavailable';

export interface SemanticFactsVariantRoute {
  scene_ids: string[] | null;
  language: string | null;
}

export interface SemanticFactsV1 {
  version: 1;
  loaded_planes: string[];
  loaded_roles: string[];
  timing:
    | {
        available: true;
        reason: null;
        diagnostic: null;
      }
    | {
        available: false;
        reason: 'untimed';
        diagnostic: 'timing_unavailable_untimed';
      };
  selection: {
    variant_id: string | null;
    delivery_id: string | null;
    language: string | null;
    order_source: 'variant.scene_ids' | 'sequence' | 'file' | 'graph' | null;
    scene_order: string[];
    available_variants: string[];
    available_languages: string[];
    variants?: Record<string, SemanticFactsVariantRoute>;
  };
  source_files: Record<string, string>;
  availability: {
    graph: 'defined';
    timing: 'defined' | 'unavailable';
    storyworld_continuity: SemanticFactsAvailabilityStatus;
  };
}

export interface SemanticRuleDescriptor {
  id: string;
  severity: Severity;
  description: string;
  kind: 'declarative' | 'custom' | 'programmatic' | 'lens';
  profiles: Array<'base' | 'film'>;
}

export interface SemanticIssueScope {
  variant_id: string | null;
  language: string | null;
  order_source?: 'variant.scene_ids' | 'sequence' | 'file' | 'graph' | null;
  evaluation_mode?: 'linear' | 'graph' | null;
}

export interface SemanticSelectedScope {
  variant_id: string | null;
  language: string | null;
  order_source: 'variant.scene_ids' | 'sequence' | 'file' | 'graph' | null;
  scene_order: string[];
  route_facts_status: 'defined' | 'unavailable';
  route_facts_reason: 'missing_semantic_facts' | 'missing_variant_route_facts' | null;
  available_variants: string[];
  available_languages: string[];
  variant_omission_reason: string | null;
  language_omission_reason: string | null;
}

export type SemanticFindingStatus = 'violation' | 'indeterminate' | 'incomplete' | 'unreachable';
export type SemanticFindingCoverage = 'complete' | 'partial';

export interface SemanticEvaluatedIssue {
  ruleId: string;
  severity: Severity;
  message: string;
  entityId?: string;
  targetId?: string;
  file?: string;
  path?: string;
  code?: string;
  status?: SemanticFindingStatus;
  coverage?: SemanticFindingCoverage;
  scope?: SemanticIssueScope;
  details?: Record<string, unknown>;
}

export interface SemanticSkippedRule {
  id: string;
  reason: 'disabled';
}

export interface SemanticUnavailableRule {
  id: string;
  reason: 'provider_unavailable' | 'missing_semantic_facts' | 'timing_unavailable_untimed';
}

export interface SemanticCoverageSummary {
  film: 'complete' | 'partial' | 'not_applicable' | 'unavailable';
  reason?:
    | 'provider_unavailable'
    | 'missing_semantic_facts'
    | 'timing_unavailable_untimed'
    | 'search_budget_exhausted';
  incomplete_rules?: string[];
}

export interface SemanticProviderContext {
  ruleId: string;
  severity: Severity;
  overrideApplied: boolean;
  semanticFacts: SemanticFactsV1 | null;
  selectedScope: SemanticSelectedScope;
}

export interface SemanticProviderFinding {
  ruleId?: string;
  severity?: Severity;
  message: string;
  entityId?: string;
  targetId?: string;
  file?: string;
  path?: string;
  code?: string;
  status?: SemanticFindingStatus;
  coverage?: SemanticFindingCoverage;
  scope?: SemanticIssueScope;
  details?: Record<string, unknown>;
}

export interface SemanticProviderOutcome {
  findings: SemanticProviderFinding[];
  coverage?: SemanticFindingCoverage;
  status?: 'complete' | 'incomplete';
}

export type SemanticRuleProvider = (
  context: SemanticProviderContext,
) => SemanticProviderFinding[] | SemanticProviderOutcome;

export type NarrativeSemanticInputErrorCode =
  | 'unknown_profile'
  | 'unknown_lens'
  | 'unknown_rule'
  | 'unknown_variant'
  | 'invalid_rule_config'
  | 'invalid_semantic_facts'
  | 'unsupported_semantic_facts_version'
  | 'unavailable_facts'
  | 'unavailable_provider';

export class NarrativeSemanticInputError extends Error {
  readonly code: NarrativeSemanticInputErrorCode;
  readonly details?: Record<string, unknown>;

  constructor(
    code: NarrativeSemanticInputErrorCode,
    message: string,
    details?: Record<string, unknown>,
  );
}

export interface EvaluateNarrativeSemanticsInput {
  model: unknown;
  semanticFacts?: SemanticFactsV1 | null;
  rules: readonly RuleDefinition[];
  extensions?: Map<unknown, unknown>;
  includeBuiltinCustomRules?: boolean;
  config?: Record<string, unknown>;
  configPath?: string | null;
  profile?: SemanticProfile | string;
  lenses?: readonly string[];
  strict?: boolean;
  variantId?: string | null;
  language?: string | null;
  providers?: ReadonlyMap<string, SemanticRuleProvider>;
}

export interface EvaluateNarrativeSemanticsResult {
  status: 'checked';
  profile: SemanticProfile;
  profile_source: SemanticProfileSource;
  effective_profile: EffectiveSemanticProfile;
  selected_scope: SemanticSelectedScope;
  facts_version: 1 | null;
  timing?: {
    available: false;
    reason: 'untimed';
    diagnostic: 'timing_unavailable_untimed';
  };
  rules_loaded: number;
  declarative_rules: number;
  custom_rules: number;
  programmatic_rules: number;
  rules_evaluated: number;
  rules_disabled: number;
  rules_unavailable: number;
  rule_ids: string[];
  active_rules: string[];
  skipped_rules: SemanticSkippedRule[];
  unavailable_rules: SemanticUnavailableRule[];
  coverage: SemanticCoverageSummary;
  entities: number;
  relations: number;
  strict: boolean;
  config_path: string | null;
  counts: {
    error: number;
    warn: number;
    info: number;
  };
  passed: boolean;
  exit_code: 0 | 1;
  issues: SemanticEvaluatedIssue[];
}

export function validateSemanticFacts(rawFacts: unknown): SemanticFactsV1 | null;
export function hasFilmTriggerPlane(semanticFacts: SemanticFactsV1 | null): boolean;
export function resolveSelectedScope(
  semanticFacts: SemanticFactsV1 | null,
  selection: { variantId?: string | null; language?: string | null },
): SemanticSelectedScope;
export function resolveSemanticProfile(params: {
  requestedProfile?: unknown;
  configProfile?: unknown;
  semanticFacts: SemanticFactsV1 | null;
}): {
  profile: SemanticProfile;
  profileSource: SemanticProfileSource;
  effectiveProfile: EffectiveSemanticProfile;
  explicitFilmRequest: boolean;
};
export function listCatalogRules(
  loadedRules: readonly RuleDefinition[],
  options?: {
    includeBuiltinCustomRules?: boolean;
    customKindLabel?: 'custom' | 'programmatic';
    profile?: 'all' | 'base' | 'film';
  },
): SemanticRuleDescriptor[];
export function compareSemanticIssues(a: SemanticEvaluatedIssue, b: SemanticEvaluatedIssue): number;
export function evaluateNarrativeSemantics(
  input: EvaluateNarrativeSemanticsInput,
): EvaluateNarrativeSemanticsResult;
