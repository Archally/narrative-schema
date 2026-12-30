export const TENSION_LEVEL_LABELS: Readonly<Record<1 | 2 | 3 | 4 | 5, string>>;

export const WAVE1_REFERENCE_RELATIONS: ReadonlySet<string>;

export type Wave1Layer =
  | 'reference'
  | 'duplicate'
  | 'variant'
  | 'storyworld'
  | 'picture'
  | 'timing'
  | 'structure'
  | 'graph';

export interface Wave1RelatedLocation {
  file: string;
  path: string;
  pointerLabel?: string;
  assetId?: string;
}

export interface Wave1Finding {
  layer: Wave1Layer;
  code: string;
  severity: 'error' | 'warning' | 'info';
  file: string;
  path: string;
  pointerLabel: string;
  section: 'cross' | 'warnings' | 'info';
  message: string;
  witness_visit?: number;
  delivery_id?: string;
  reason?: string;
  accepted_prefix_length?: number;
  related?: readonly Wave1RelatedLocation[];
}

export type PictureAvailabilityStatus = 'available' | 'missing' | 'unsafe' | 'unknown';

export type CoverPictureAvailabilityProbe = (
  uri: string,
  context: { assetId: string; sceneId: string; language?: string },
) => PictureAvailabilityStatus;

export interface Wave1StaticContext {
  occurrences?: {
    entityOccurrences?: readonly {
      id: string;
      entityType: string;
      data?: Record<string, unknown>;
    }[];
  };
  scenesDoc?: Record<string, unknown>;
  scenesFile?: string;
  scenesPointerLabel?: string;
  screenplayDoc?: Record<string, unknown>;
  screenplayFile?: string;
  screenplayPointerLabel?: string;
  storyworldDoc?: Record<string, unknown>;
  storyworldFile?: string;
  storyworldPointerLabel?: string;
  assetsDoc?: Record<string, unknown>;
  assetsFile?: string;
  assetsPointerLabel?: string;
  variantsDoc?: Record<string, unknown>;
  variantsFile?: string;
  variantsPointerLabel?: string;
  authoringLanguage?: string;
  pictureAvailabilityProbe?: CoverPictureAvailabilityProbe;
  authoredAddress?: (label: string, file: string, path: string) => string;
  shouldWithholdMissingReference?: (targetId: string) => boolean;
  skipStaticDurationSumCheck?: boolean;
}

export interface Wave1RouteVisitInput {
  scene_id?: string;
  scene_ref?: string;
  arrival?: string | null;
  departure?: string | null;
  entry_segment?: string | null;
  played_segments?: readonly string[];
}

export interface NormalizedWave1RouteVisit {
  scene_id: string;
  arrival: string | null;
  departure: string | null;
  visitNumber: number;
  entry_segment: string | null;
  played_segments: readonly string[] | undefined;
}

export interface Wave1RouteContext {
  coverage?: 'complete' | 'partial' | 'unproven' | 'live_prefix';
  proven?: boolean;
  complete?: boolean;
  deliveryId?: string;
  pathId?: string;
  scenesFile?: string;
  scenesPointerLabel?: string;
  graphPath?: string;
  storyworldFile?: string;
  storyworldPointerLabel?: string;
  reason?: string;
  underlyingErrors?: readonly Wave1Finding[];
  acceptedVisits?: readonly Wave1RouteVisitInput[];
  promisesBasePath?: string;
  scenes?: readonly unknown[];
}

export type DramaticPromiseStatus =
  | 'closed'
  | 'unclosed'
  | 'not_opened'
  | 'deliberately_open'
  | 'pending'
  | 'unproven';

export interface DramaticPromiseEvaluation {
  id: string;
  expectation: string | null;
  opened_in_scene_ref: string | null;
  closed_in_scene_refs: string[];
  status: DramaticPromiseStatus;
  opener_visit: number | null;
  closer_visit: number | null;
  witness_visits: number[];
  path: string;
}

export interface DramaticPromiseEvaluationResult {
  coverage: 'complete' | 'partial';
  proven: boolean;
  reason: string | null;
  delivery_id: string | null;
  accepted_visits: NormalizedWave1RouteVisit[];
  promises: DramaticPromiseEvaluation[];
  findings: Wave1Finding[];
}

export type CharacterArcVisitStatus = 'prepared' | 'unprepared' | 'order_unproven';
export type CharacterArcOverallStatus =
  | CharacterArcVisitStatus
  | 'unavailable'
  | 'pending'
  | 'unproven'
  | 'skipped';

export interface CharacterArcTurnVisit {
  visit: number;
  scene_id: string;
  status: CharacterArcVisitStatus;
  unprepared_buildup_refs: string[];
  order_unproven_buildup_refs: string[];
}

export interface CharacterArcEvaluation {
  character_id: string;
  turn_event_ref: string | null;
  buildup_event_refs: string[];
  status: CharacterArcOverallStatus;
  /** Present when the arc check is skipped: `untold_turn_unplaced` for an off-screen turn with no transitions. */
  reason?: string;
  turn_visits: CharacterArcTurnVisit[];
}

export interface CharacterArcEvaluationResult {
  coverage: 'complete' | 'partial';
  proven: boolean;
  reason: string | null;
  delivery_id: string | null;
  arcs: CharacterArcEvaluation[];
  findings: Wave1Finding[];
}

export interface ProjectedPlotThreadRow {
  id: string;
  label: string;
  scene_refs: string[];
  scene_ids: string[];
  visits: { visit: number; scene_id: string }[];
}

export interface ProjectedSceneTensionPoint {
  visit: number;
  scene_id: string;
  tension_level: 1 | 2 | 3 | 4 | 5 | null;
  label: string | null;
}

export interface MediaVideoBindingEvidence {
  unitKind?: 'scene' | 'segment';
  unitId?: string;
  sceneId?: string;
  segmentId?: string;
  visit?: number;
  bindingKind?: 'video' | 'whole_clip' | 'range' | 'gallery_attachment' | 'audio_cue' | 'shot';
  assetId?: string;
  sourceFile?: string;
  sourcePath?: string;
  in_ms?: number;
  out_ms?: number;
  source_duration_ms?: number | null;
  whole_clip?: boolean;
  verified?: boolean;
  unavailable?: boolean;
  ambiguous?: boolean;
  modelRevision?: string | number;
  deliveryId?: string;
}

export interface PlaybackMediaEvidenceContext {
  scenesFile?: string;
  scenesPointerLabel?: string;
  screenplayFile?: string;
  screenplayPointerLabel?: string;
  modelRevision?: string | number;
  deliveryId?: string;
  bindings?: readonly MediaVideoBindingEvidence[];
}

export type VideoAgreementStatus =
  | 'verified'
  | 'unverified'
  | 'mismatch'
  | 'invalid_range'
  | 'not_applicable';

export interface PlaybackSegmentClock {
  id: string;
  duration_ms: number | null;
  manual: boolean;
  video_agreement: VideoAgreementStatus;
}

export interface PlaybackVisitTiming {
  visit: number;
  scene_id: string;
  partial: boolean;
  mode: 'segments' | 'aggregate_scene' | 'mixed_segments' | 'scene' | 'manual' | 'conflict';
  known_ms: number;
  complete: boolean;
  duration_ms: number | null;
  derived_boundaries: boolean;
  video_agreement: VideoAgreementStatus;
  segments: PlaybackSegmentClock[];
}

export interface PlaybackTimingEvaluationResult {
  has_authored_timing: boolean;
  known_ms: number;
  complete: boolean;
  total_ms: number | null;
  visits: PlaybackVisitTiming[];
  findings: Wave1Finding[];
}

export type NarrativeRecordTextField =
  | 'title'
  | 'idea'
  | 'summary'
  | 'tension_basis'
  | 'character_archetype'
  | 'stakes'
  | 'flaw'
  | 'vulnerability'
  | 'arc.start_state'
  | 'arc.end_state'
  | 'steadfast.state'
  | 'tension'
  | 'basis'
  | 'definition'
  | 'content'
  | 'interaction.prompt'
  | 'media.alt'
  | 'deck_picture.alt'
  | 'deck_picture.caption'
  | 'question'
  | 'short_answer'
  | 'long_answer'
  | 'feedback';

export type NarrativeRecordListField =
  | 'traits'
  | 'stated_goals'
  | 'hidden_goals'
  | 'counterpoints'
  | 'scope_conditions'
  | 'misconceptions';

export type NarrativeRecordNestedField =
  | 'appearances[].note'
  | 'object_effects[].note';

export type NarrativeEndingField = 'label' | 'text' | 'outcome_summary';

export interface LocalizedRecordFieldResult {
  value: string | null;
  source: 'script' | 'canonical' | 'absent';
  language: string | null;
  file: string | null;
  path: string | null;
}

export interface LocalizedRecordListResult {
  value: string[] | null;
  source: 'script' | 'canonical' | 'absent';
  language: string | null;
  file: string | null;
  path: string | null;
}

export interface DeliveryVariantMember {
  id: string;
  name: string;
  language: string | null;
  language_tag_normalized: string | null;
  language_code: string | null;
  sequence_group: string | null;
  scene_ids: string[];
  path_ref: string | null;
}

export interface DeliveryVariantGroup {
  group_key: string;
  explicit: boolean;
  sequence_group: string | null;
  primary_variant_id: string;
  languages: string[];
  variants: DeliveryVariantMember[];
}

export interface ResolvedScenePicture {
  id: string;
  uri: string;
  alt: string | undefined;
  caption: string | undefined;
  role: 'cover' | 'gallery';
  cover_asset_explicit: boolean;
  field_path: string;
}

export function isPicturePath(uri: string): boolean;

export type AssetPictureCandidate =
  | { eligible: true; uri: string; alt: string | undefined; caption: string | undefined; fieldPath: string }
  | { eligible: false; fieldPath: string | null; template: unknown };

export function resolveAssetPictureCandidate(
  asset: Record<string, unknown>,
  language: string | undefined,
): AssetPictureCandidate;

export function isLinkOnlyPicture(asset: Record<string, unknown>): boolean;

export function checkWave1Static(context: Wave1StaticContext): Wave1Finding[];

export function evaluateDramaticPromises(
  promises: readonly unknown[] | undefined,
  visits: readonly Wave1RouteVisitInput[] | undefined,
  routeContext?: Wave1RouteContext,
): DramaticPromiseEvaluationResult;

export function evaluateCharacterArcs(
  characters: readonly unknown[] | undefined,
  events: readonly unknown[] | undefined,
  visits: readonly Wave1RouteVisitInput[] | undefined,
  routeContext?: Wave1RouteContext,
): CharacterArcEvaluationResult;

export function projectPlotThreads(
  plotThreads: readonly unknown[] | undefined,
  visits: readonly Wave1RouteVisitInput[] | undefined,
): ProjectedPlotThreadRow[];

export function projectSceneTension(
  scenes: readonly unknown[] | undefined,
  visits: readonly Wave1RouteVisitInput[] | undefined,
): ProjectedSceneTensionPoint[];

export function isPlaybackMediaCallbackCurrent(
  callbackContext: {
    modelRevision?: string | number;
    deliveryId?: string;
    unitId?: string;
    visit?: number;
  } | undefined,
  activeContext: {
    modelRevision?: string | number;
    deliveryId?: string;
    unitId?: string;
    visit?: number;
  } | undefined,
): boolean;

export function evaluatePlaybackTiming(
  scenes: readonly unknown[] | undefined,
  screenplayScenes: readonly unknown[] | undefined,
  visits: readonly Wave1RouteVisitInput[] | undefined,
  mediaEvidence?: readonly MediaVideoBindingEvidence[] | PlaybackMediaEvidenceContext,
): PlaybackTimingEvaluationResult;

export function resolveLocalizedRecordField(
  targetId: string,
  field: NarrativeRecordTextField,
  canonicalValue: unknown,
  scriptDoc: Record<string, unknown> | undefined,
  options?: {
    scriptLanguage?: string;
    scriptFile?: string;
    authoringLanguage?: string;
    canonicalFile?: string;
    canonicalPath?: string;
  },
): LocalizedRecordFieldResult;

export function resolveLocalizedRecordList(
  targetId: string,
  field: NarrativeRecordListField,
  canonicalValue: unknown,
  scriptDoc: Record<string, unknown> | undefined,
  options?: {
    scriptLanguage?: string;
    scriptFile?: string;
    authoringLanguage?: string;
    canonicalFile?: string;
    canonicalPath?: string;
  },
): LocalizedRecordListResult;

export function resolveLocalizedNestedNote(
  targetId: string,
  field: NarrativeRecordNestedField,
  canonicalItems: readonly unknown[] | undefined,
  itemIndex: number,
  scriptDoc: Record<string, unknown> | undefined,
  options?: {
    scriptLanguage?: string;
    scriptFile?: string;
    authoringLanguage?: string;
    canonicalFile?: string;
    canonicalPath?: string;
    canonicalRecordPath?: string;
  },
): LocalizedRecordFieldResult;

export function resolveLocalizedNestedNotes(
  targetId: string,
  field: NarrativeRecordNestedField,
  canonicalItems: readonly unknown[] | undefined,
  scriptDoc: Record<string, unknown> | undefined,
  options?: {
    scriptLanguage?: string;
    scriptFile?: string;
    authoringLanguage?: string;
    canonicalFile?: string;
    canonicalRecordPath?: string;
  },
): LocalizedRecordFieldResult[];

export function resolveLocalizedEndingField(
  endingCode: string,
  field: NarrativeEndingField,
  canonicalValue: unknown,
  scriptDoc: Record<string, unknown> | undefined,
  options?: {
    scriptLanguage?: string;
    scriptFile?: string;
    authoringLanguage?: string;
    canonicalFile?: string;
    canonicalPath?: string;
  },
): LocalizedRecordFieldResult;

export function groupDeliveryVariants(
  variants: readonly unknown[] | undefined,
  options?: { defaultVariantId?: string | null },
): DeliveryVariantGroup[];

export function selectVariantInGroup(
  group: Pick<DeliveryVariantGroup, 'explicit' | 'primary_variant_id' | 'variants'>,
  language: string | null | undefined,
): DeliveryVariantMember | undefined;

export function resolveScenePictures(
  scene: Record<string, unknown> | undefined,
  assets: readonly unknown[] | undefined,
  language?: string,
): ResolvedScenePicture[];

export function normalizeVisits(visits: readonly unknown[]): {
  scene_id: string;
  arrival: string | null;
  departure: string | null;
  visitNumber: number;
  entry_segment: string | null;
  played_segments: readonly string[] | undefined;
}[];

export function checkEffectiveStageSequences<Delivery extends {
  sequence_group: string | null;
  valid_edit_sequence: boolean;
  visits: readonly { scene_id: string; blocks: readonly { id: string }[] }[];
}>(deliveries: readonly Delivery[]): { delivery: Delivery; first: Delivery }[];
