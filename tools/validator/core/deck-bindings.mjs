// Source-located bindings shared by the standalone validator and authored graph reader.

export const DECK_REFERENCE_RELATIONS = new Set([
  'orders_deck_slide',
  'traces_deck_slide',
  'shows_deck_picture',
  'cues_deck_slide',
]);

/** @param {unknown} value */
export function deckRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : undefined;
}

/** @param {unknown} value */
export function deckRows(value) {
  return Array.isArray(value) ? value : [];
}

/** @param {any} document */
export function hasDeckProjection(document) {
  return deckRecord(document) !== undefined && Object.hasOwn(document, 'deck_projection');
}

/**
 * @param {any} root
 * @param {'slides' | 'planes.delivery.slides'} [declaration]
 */
export function declaresLegacySlides(root, declaration) {
  const hasRootSlides = deckRecord(root) !== undefined && Object.hasOwn(root, 'slides') && root.slides !== undefined;
  if (declaration === 'slides' || (declaration === undefined && hasRootSlides)) {
    return hasRootSlides;
  }
  const delivery = deckRecord(root?.planes?.delivery);
  return delivery !== undefined && Object.hasOwn(delivery, 'slides');
}

/** @param {any} slide
 *  @param {string} path
 */
export function deckPictureBindings(slide, path) {
  const visual = slide.visual;
  const bindings = [];
  if (typeof visual?.asset_ref === 'string') {
    bindings.push({ assetId: visual.asset_ref, path: `${path}.visual.asset_ref` });
  }
  deckRows(slide.body_blocks).forEach((block, index) => {
    if (block?.type === 'image_ref' && typeof block.asset_ref === 'string') {
      bindings.push({ assetId: block.asset_ref, path: `${path}.body_blocks[${index}].asset_ref` });
    }
  });
  return bindings;
}
