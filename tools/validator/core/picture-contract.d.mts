import type { PictureAvailabilityStatus, Wave1Finding } from './wave1-checks.mjs';
import type { PictureDimensions } from './picture-dimensions.mjs';

export const PICTURE_CONTRACT_REFERENCE_RELATIONS: ReadonlySet<string>;

export const MOODBOARD_PIN_KINDS: Readonly<{
  CHR: 'character';
  OBJ: 'story_object';
  LOC: 'location';
  SC: 'scene';
  EVT: 'story_event';
}>;

export function moodboardPinKind(pin: string): string | undefined;

export interface PictureSourceDescription {
  source_mode: 'file' | 'link' | 'render' | 'deck_picture' | 'none';
  location?: string;
  preview_only: boolean;
  credit?: { author?: string; licence?: string; origin?: string; origin_uri?: string };
}

export function describePictureSource(asset: unknown): PictureSourceDescription;

export type StoryPictureResolution =
  | { status: 'local'; uri: string; fieldPath: string }
  | { status: 'link'; uri: string; fieldPath: string }
  | { status: 'not_picture'; fieldPath: string | null };

export function resolveStoryPicture(
  asset: Record<string, unknown>,
  language: string | undefined,
): StoryPictureResolution;

export type StoryPictureAvailabilityProbe = (
  uri: string,
  context: { assetId: string; language?: string },
) => PictureAvailabilityStatus;

export type StoryPictureDimensionsProbe = (
  uri: string,
  context: { assetId: string; language?: string },
) => PictureDimensions | null | undefined;

export interface PictureContractContext {
  occurrences?: {
    entityOccurrences?: readonly { id: string; entityType: string }[];
  };
  storyworldDoc?: Record<string, unknown>;
  storyworldFile?: string;
  storyworldPointerLabel?: string;
  assetsDoc?: Record<string, unknown>;
  assetsFile?: string;
  assetsPointerLabel?: string;
  variantsDoc?: Record<string, unknown>;
  authoringLanguage?: string;
  pictureAvailabilityProbe?: StoryPictureAvailabilityProbe;
  pictureDimensionsProbe?: StoryPictureDimensionsProbe;
  authoredAddress?: (label: string, file: string, path: string) => string;
  shouldWithholdMissingReference?: (targetId: string) => boolean;
}

export function checkPictureContract(context: PictureContractContext): Wave1Finding[];

export interface SelectedMoodboard {
  id: string;
  index: number;
  board: Record<string, unknown>;
  matched_by: 'default' | 'variant' | 'film_variant' | 'scenes';
  span_starts?: number[];
}

export function selectMoodboards(
  moodboards: unknown,
  telling?: { variantId?: string; filmVariantId?: string; sceneVisits?: readonly string[] },
): SelectedMoodboard[];

export interface MoodboardPinOccurrence {
  board_id: string;
  board_index: number;
  entry_index: number;
  asset_ref: string;
  path: string;
}

export function indexMoodboardPins(moodboards: unknown): Map<string, MoodboardPinOccurrence[]>;

export function collectPinnedPictures(
  boards: ReadonlyArray<{ id: string; board: Record<string, unknown> }>,
): Array<{ asset_ref: string; target: string; board_ids: string[] }>;
