// SPDX-License-Identifier: Apache-2.0
export type TimeboxBasis = 'estimate' | 'measured' | 'booked';

export declare const TIMEBOX_BASIS_VALUES: readonly TimeboxBasis[];

export interface AudienceAgeRangeFinding {
  layer: 'structure';
  code: 'intent_age_range_inverted';
  severity: 'error';
  file: string;
  path: '/audience/age_range';
  pointerLabel: 'intent';
  section: 'cross';
  message: string;
}

export interface AuthoredSceneBudget {
  min: number | null;
  target: number | null;
  max: number | null;
  basis: TimeboxBasis | null;
  basis_note: string | null;
}

export interface EffectiveSceneBudget {
  minutes: number | null;
  source: 'override' | 'timebox' | 'measured' | null;
  overridden: boolean;
  basis: TimeboxBasis | null;
  basis_note: string | null;
}

export interface ResolvedSceneBudget {
  authored: AuthoredSceneBudget;
  effective: EffectiveSceneBudget;
}

export interface VariantSceneBudgetEntry {
  scene_ref: string;
  authored: AuthoredSceneBudget;
  effective: EffectiveSceneBudget;
}

export declare function isTimeboxBasis(value: unknown): value is TimeboxBasis;

export declare function collectAudienceAgeRangeFindings(
  intentDoc: Record<string, unknown> | undefined,
  intentFile: string,
): AudienceAgeRangeFinding[];

export declare function resolveEffectiveSceneBudget(
  scene: Record<string, unknown> | undefined,
  override: Record<string, unknown> | undefined,
): ResolvedSceneBudget;

export declare function resolveVariantSceneBudgets(
  scenesDoc: Record<string, unknown> | undefined,
  variantDoc: Record<string, unknown> | undefined,
): VariantSceneBudgetEntry[];
