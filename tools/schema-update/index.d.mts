// SPDX-License-Identifier: FSL-1.1-Apache-2.0

export interface SchemaUpdateIssue {
  file: string;
  path: string;
  message: string;
  code?: string;
}

export interface MigrationRefusal {
  code: string;
  file: string;
  path: string;
  message: string;
}

export interface OneSidedLinkReport {
  relation: 'claim_evidence' | 'asset_claim' | 'asset_concept';
  from: string;
  to: string;
  held_by: string;
}

export interface LinkOrderChangeReport {
  field: string;
  id: string;
  written: string[];
  now: string[];
}

export interface ListOrderChangeReport {
  list: string;
  before: string[];
  after: string[];
}

/** One output, such as a screenplay or a deck, drawn from the source and from the copy and compared. */
export interface OutputComparison {
  output: string;
  telling: string;
  language: string | null;
  /** `not_compared`: both sides failed in the same way, and no named reason says that the story has no such output. */
  result: 'equal' | 'not_applicable' | 'not_compared' | 'different';
  reason_code?: string;
  reason?: string;
  difference_count?: number;
  differences?: ReadonlyArray<{ place: string; source: string; copy: string }>;
}

export interface SchemaUpdateReport {
  migration: string;
  mode: 'preview' | 'apply';
  outcome: 'ready' | 'updated' | 'already-updated' | 'blocked' | 'error';
  from: string | null;
  to: string;
  links: Array<{ from: string; to: string; changed: string[]; created: string[] }>;
  files: { changed: string[]; created: string[]; snapshot: string | null };
  counts: { slides: number; assetsAdded: number; assetsTotal: number; scriptEntriesAdded: number };
  issues: SchemaUpdateIssue[];
  renamed?: Record<string, string>;
  one_sided_links?: OneSidedLinkReport[];
  link_order_changes?: LinkOrderChangeReport[];
  left_out?: string[];
  order_changes?: ListOrderChangeReport[];
  refusals?: MigrationRefusal[];
  /** Present when the calling program compared the outputs of the source and the copy. */
  outputs?: readonly OutputComparison[];
  /** What the comparison proves. `incomplete`: nothing differs, but an output could be made from neither model. */
  verification?: 'equal' | 'incomplete' | 'different';
}

export interface UpdateNarrativeOptions {
  output?: string;
  from?: string;
  to?: string;
  schemas?: string;
  splitPlan?: string | Record<string, unknown>;
  acceptOrder?: readonly string[];
  leaveOut?: readonly string[];
  validateCommand?: string;
}

export function createReport(mode: 'preview' | 'apply', targetRelease?: string): SchemaUpdateReport;
export function formatReport(report: SchemaUpdateReport): string;
export function countOutputs(outputs: readonly OutputComparison[]): Record<OutputComparison['result'], number>;
export function verdictOnOutputs(outputs: readonly OutputComparison[]): 'equal' | 'incomplete' | 'different';
export function formatOutputs(outputs: readonly OutputComparison[]): string[];
export function resolveTargetSchemas(release: string): string;
export function updateNarrative(
  input: string,
  options?: UpdateNarrativeOptions,
): { status: number; report: SchemaUpdateReport };
/** Publish a copy that `updateNarrative` made and the caller checked, exactly as it was checked. */
export function publishPreparedCopy(
  input: string,
  prepared: string,
  output: string,
  report: SchemaUpdateReport,
): { status: number; report: SchemaUpdateReport };
