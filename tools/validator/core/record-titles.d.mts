import type {
  NarrativeRecordListField,
  NarrativeRecordNestedField,
  NarrativeRecordTextField,
} from './wave1-checks.mjs';

interface RecordTitleEntity {
  id: string;
  entityType: string;
  data: Record<string, unknown>;
}

interface RecordTitleReference {
  relationType: string;
  targetId: string;
  pointerLabel: string;
  location: { file: string; path: string };
}

interface RecordTitleScript {
  label: string;
  file?: string;
  language: string | undefined;
  doc: Record<string, unknown>;
}

interface RecordTitleFinding {
  layer: 'reference' | 'duplicate' | 'variant';
  code: string;
  severity: 'error' | 'warning';
  file: string;
  path: string;
  pointerLabel: string;
  section: 'cross' | 'warnings';
  message: string;
}

export type OverlayFieldShape = 'text' | 'list' | 'nested';
export type OverlayBranch = 'record_overlays' | 'ending_labels';

interface OverlayFieldSpecBase {
  readonly prefix: string;
  readonly kind: string;
  readonly keySelectors: readonly string[];
  readonly requiredKeySelectors: readonly string[];
  readonly optionalKeySelectors: readonly string[];
  readonly legacy?: boolean;
}

export interface RecordTextOverlayFieldSpec extends OverlayFieldSpecBase {
  readonly branch: 'record_overlays';
  readonly shape: 'text';
  readonly path: NarrativeRecordTextField;
  readonly containerPath?: undefined;
  readonly itemField?: undefined;
}

export interface EndingTextOverlayFieldSpec extends OverlayFieldSpecBase {
  readonly branch: 'ending_labels';
  readonly shape: 'text';
  readonly path: 'outcome_summary';
  readonly containerPath?: undefined;
  readonly itemField?: undefined;
}

export interface RecordListOverlayFieldSpec extends OverlayFieldSpecBase {
  readonly branch: 'record_overlays';
  readonly shape: 'list';
  readonly path: NarrativeRecordListField;
  readonly containerPath?: undefined;
  readonly itemField?: undefined;
}

export interface RecordNestedOverlayFieldSpec extends OverlayFieldSpecBase {
  readonly branch: 'record_overlays';
  readonly shape: 'nested';
  readonly path: NarrativeRecordNestedField;
  readonly containerPath: 'appearances' | 'object_effects';
  readonly itemField: 'note';
}

export type OverlayFieldSpec =
  | RecordTextOverlayFieldSpec
  | EndingTextOverlayFieldSpec
  | RecordListOverlayFieldSpec
  | RecordNestedOverlayFieldSpec;

export const OVERLAY_KINDS: ReadonlyMap<string, string>;
export const LEGACY_OVERLAY_FIELDS: readonly OverlayFieldSpec[];
export const OVERLAY_FIELDS: readonly OverlayFieldSpec[];
export const ALL_OVERLAY_FIELDS: readonly OverlayFieldSpec[];

export function recordTitleKind(id: string): string | undefined;

export function recordOverlayKind(id: string): string | undefined;

export function getOverlayFieldSpec(
  kind: string | undefined,
  fieldPath: string,
): OverlayFieldSpec | undefined;

export function readOverlayFieldValue(record: unknown, dotPath: string): unknown;

export function matchAppearanceOverlayItem(
  canonicalAppearances: readonly unknown[] | undefined,
  selector: unknown,
): number[];

export function matchObjectEffectOverlayItem(
  canonicalEffects: readonly unknown[] | undefined,
  selector: unknown,
): number[];

export function matchNestedOverlayItem(
  spec: OverlayFieldSpec,
  canonicalItems: readonly unknown[] | undefined,
  selector: unknown,
): number[];

export function deckPartGoals(
  sceneIds: readonly string[],
  sceneGoals: Readonly<Record<string, readonly string[] | undefined>>,
): string[];

export function checkRecordTitles(
  occurrences: {
    entityOccurrences: readonly RecordTitleEntity[];
    references: readonly RecordTitleReference[];
  },
  scripts: readonly RecordTitleScript[],
  authoringLanguage: unknown,
  variants: unknown,
  variantsFile: string,
  normalizedModel?: import('./normalize-190.mjs').NormalizedNarrativeModel | null,
  authoredAddress?: (label: string, file: string, path: string) => string,
): RecordTitleFinding[];

export function checkRecordOverlays(
  occurrences: {
    entityOccurrences: readonly RecordTitleEntity[];
    references: readonly RecordTitleReference[];
  },
  scripts?: readonly RecordTitleScript[],
  scenesDoc?: Record<string, unknown>,
  options?: { sceneOwnedPresence?: boolean; authoredAddress?: (label: string, file: string, path: string) => string },
): RecordTitleFinding[];
