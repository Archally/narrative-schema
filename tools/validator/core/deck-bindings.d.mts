export const DECK_REFERENCE_RELATIONS: ReadonlySet<string>;
export function deckRecord(value: unknown): Record<string, unknown> | undefined;
export function deckRows(value: unknown): unknown[];
export function hasDeckProjection(document: unknown): boolean;
export function declaresLegacySlides(root: Record<string, unknown>, declaration?: 'slides' | 'planes.delivery.slides'): boolean;
export function deckPictureBindings(
  slide: Record<string, unknown>,
  path: string,
): { assetId: string; path: string }[];
