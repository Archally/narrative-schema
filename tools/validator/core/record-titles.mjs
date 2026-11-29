// @ts-check

const TARGET_KINDS = new Map([
  ['SC', 'scene'],
  ['CLM', 'claim'],
  ['E', 'evidence'],
]);

/** @param {string} id */
export function recordTitleKind(id) {
  return TARGET_KINDS.get(/^(SC|CLM|E)[0-9]{3}$/.exec(id)?.[1] ?? '');
}

/** @param {unknown} value */
function asRecord(value) {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? /** @type {Record<string, unknown>} */ (value)
    : undefined;
}

/** @param {unknown} value */
function records(value) {
  if (!Array.isArray(value)) return [];
  return value.map(asRecord).filter((entry) => entry !== undefined);
}

/** @param {unknown} value */
function strings(value) {
  if (!Array.isArray(value)) return [];
  return value.filter((entry) => typeof entry === 'string');
}

/** @param {unknown} value */
function nonblank(value) {
  return typeof value === 'string' && /\S/.test(value);
}

/**
 * Select the record IDs displayed by default traces in the variant's projected slides.
 * The named variant projects from scenes. Trace diagrams use the first other slide mentioned
 * in their projected title or bullets, and fall back to their own provenance.
 * @param {Map<string, Record<string, unknown>>} scenes
 * @param {string[]} selection
 * @param {Record<string, unknown>[]} wording
 */
function displayedTitles(scenes, selection, wording) {
  const selectedScenes = selection.map((id) => scenes.get(id)).filter((scene) => scene !== undefined);
  const suggestions = selectedScenes.map((scene) => records(asRecord(scene.slide_hooks)?.suggested_slides));
  const reservedIds = new Set(suggestions.flat().map((slide) => slide.id));
  const slides = selectedScenes.flatMap((scene, index) =>
    (suggestions[index].length ? suggestions[index] : [undefined]).map((slide) => ({ scene, slide })),
  );
  const usedIds = new Set(reservedIds);
  const projected = slides.map(({ scene, slide }, index) => {
    let id = slide?.id;
    if (typeof id !== 'string') {
      let next = index + 1;
      do {
        id = `SL${String(next++).padStart(3, '0')}`;
      } while (usedIds.has(id));
      usedIds.add(id);
    }
    const words = wording.find((entry) => slide ? entry.slide_ref === slide.id : entry.scene_ref === scene.id);
    const sceneRefs = asRecord(scene.covers);
    const slideRefs = asRecord(slide?.refs);
    return {
      id,
      diagram: slide?.kind === 'diagram',
      title: words?.title ?? slide?.title ?? scene.title,
      bullets: words ? words.bullets : slide?.bullets,
      records: [
        scene.id,
        ...strings(sceneRefs?.claims), ...strings(slideRefs?.claims),
        ...strings(sceneRefs?.evidence), ...strings(slideRefs?.evidence),
      ],
    };
  });
  const byId = new Map(projected.map((slide) => [slide.id, slide]));
  const shown = new Set();
  for (const slide of projected) {
    if (!slide.diagram) continue;
    const lines = [slide.title, ...strings(slide.bullets)];
    const subjectId = lines.flatMap((line) =>
      typeof line === 'string' ? [...line.matchAll(/\bSL[0-9]{3}\b/g)].map(([id]) => id) : [],
    ).find((id) => id !== slide.id && byId.has(id));
    const subject = subjectId === undefined ? slide : byId.get(subjectId) ?? slide;
    for (const id of subject.records) {
      if (typeof id === 'string' && recordTitleKind(id)) shown.add(id);
    }
  }
  return [...shown].sort();
}

/**
 * @typedef {{ id: string, entityType: string, data: Record<string, unknown> }} Entity
 * @typedef {{ label: string, language: string | undefined, doc: Record<string, unknown> }} Script
 * @typedef {{ relationType: string, targetId: string, pointerLabel: string, location: { file: string, path: string } }} Reference
 * @typedef {{ entityOccurrences: readonly Entity[], references: readonly Reference[] }} Occurrences
 * @typedef {{ layer: 'reference' | 'duplicate' | 'variant', code: string, severity: 'error' | 'warning',
 *   file: string, path: string, pointerLabel: string, section: 'cross' | 'warnings', message: string }} Finding
 */

/**
 * @param {Occurrences} occurrences
 * @param {readonly Script[]} scripts
 * @param {unknown} authoringLanguage
 * @param {unknown} variants
 * @param {string} variantsFile
 * @returns {Finding[]}
 */
export function checkRecordTitles(occurrences, scripts, authoringLanguage, variants, variantsFile) {
  /** @type {Finding[]} */
  const findings = [];
  /** @type {Map<string, Map<string, Record<string, unknown>>>} */
  const entities = new Map();
  /** @type {Map<string, Record<string, unknown>>} */
  const scenes = new Map();
  for (const entity of occurrences.entityOccurrences) {
    const definitions = entities.get(entity.id) ?? new Map();
    definitions.set(entity.entityType, entity.data);
    entities.set(entity.id, definitions);
    if (entity.entityType === 'scene') scenes.set(entity.id, entity.data);
  }

  /** @type {Map<string, Map<string, string>>} */
  const seenByScript = new Map();
  for (const ref of occurrences.references) {
    if (ref.relationType !== 'script_titles_record') continue;

    const { targetId, pointerLabel, location } = ref;
    const { file, path } = location;
    const seen = seenByScript.get(pointerLabel) ?? new Map();
    const first = seen.get(targetId);
    if (first) {
      findings.push({
        layer: 'duplicate', code: 'script_duplicate_record_title', severity: 'error',
        file, path, pointerLabel, section: 'cross',
        message: `${pointerLabel} titles ${targetId} twice at ${first} and ${path}.`,
      });
    } else {
      seen.set(targetId, path);
      seenByScript.set(pointerLabel, seen);
    }

    const expectedKind = recordTitleKind(targetId);
    const actualKinds = entities.get(targetId);
    if (!expectedKind || actualKinds?.has(expectedKind)) continue;

    findings.push({
      layer: 'reference', code: actualKinds ? 'invalid_reference_kind' : 'missing_reference',
      severity: 'error', file, path, pointerLabel, section: 'cross',
      message: actualKinds
        ? `Invalid reference '${targetId}' at ${pointerLabel}.${path}: expected ${expectedKind}, found ${[...actualKinds.keys()].sort().join(', ')}`
        : `Missing reference '${targetId}' (${expectedKind}) at ${pointerLabel}.${path}`,
    });
  }

  if (typeof authoringLanguage !== 'string' || !Array.isArray(variants)) return findings;

  variants.forEach((rawVariant, index) => {
    const variant = asRecord(rawVariant);
    if (!variant || Object.hasOwn(variant, 'film')) return;

    const language = variant.language;
    if (typeof language !== 'string' || language === authoringLanguage) return;

    const matchingScript = scripts.find((script) => script.language === language);
    const body = asRecord(matchingScript?.doc.script);
    const localized = new Set(records(body?.record_titles)
      .filter((entry) => nonblank(entry.title))
      .map((entry) => entry.target_ref));
    const selection = strings(asRecord(variant.scene_selection)?.scene_ids);
    const shown = displayedTitles(scenes, selection, records(body?.on_slide));
    const missing = shown.filter((id) => !localized.has(id));
    if (missing.length === 0) return;

    const fallbacks = missing.map((id) => {
      const model = entities.get(id)?.get(recordTitleKind(id) ?? '');
      const languageOrId = nonblank(model?.title) || nonblank(model?.name) ? authoringLanguage : 'ID only';
      return `${id} (${languageOrId})`;
    });
    const scriptNote = matchingScript ? '' : ` No script declares ${language}.`;
    findings.push({
      layer: 'variant', code: 'deck_trace_missing_title', severity: 'warning',
      file: variantsFile, path: `variants[${index}].scene_selection.scene_ids`,
      pointerLabel: 'delivery.variants', section: 'warnings',
      message: `Deck variant ${String(variant.id ?? '?')} has no ${language} trace titles for ${fallbacks.join(', ')}.${scriptNote}`,
    });
  });

  return findings;
}
