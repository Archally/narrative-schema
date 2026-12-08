// @ts-check

const TARGET_KINDS = new Map([
  ['SC', 'scene'],
  ['CLM', 'claim'],
  ['E', 'evidence'],
  ['G', 'goal'],
]);

/** @param {string} id */
export function recordTitleKind(id) {
  return TARGET_KINDS.get(/^(SC|CLM|E|G)[0-9]{3}$/.exec(id)?.[1] ?? '');
}

/**
 * The goals that head the parts of a deck, in order, or an empty list when the deck has no parts.
 * A part is a run of consecutive delivered scenes that each support the same single goal. A deck
 * has parts when it has two or more runs, every scene supports exactly one goal and no goal
 * returns after another part. The deck generator derives its parts by the same rule.
 * @param {readonly string[]} sceneIds delivered scenes in delivery order
 * @param {Readonly<Record<string, readonly string[] | undefined>>} sceneGoals goals each scene supports
 * @returns {string[]}
 */
export function deckPartGoals(sceneIds, sceneGoals) {
  /** @type {string[]} */
  const goals = [];
  for (const sceneId of sceneIds) {
    const supported = sceneGoals[sceneId];
    if (!supported || supported.length !== 1) return [];
    const goal = supported[0];
    if (goals.at(-1) === goal) continue;
    goals.push(goal);
  }
  if (goals.length < 2) return [];
  if (new Set(goals).size !== goals.length) return [];
  return goals;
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
 * Explicit trace references take priority over slide wording, up to three delivered subjects.
 * The fallback uses the first other slide named in the wording, or the trace slide itself.
 * @param {Map<string, Record<string, unknown>>} scenes
 * @param {string[]} selection
 * @param {Record<string, unknown>[]} wording
 * @param {ReadonlySet<string>} includedSlideIds
 */
function displayedTitles(scenes, selection, wording, includedSlideIds) {
  const selectedScenes = selection.map((id) => scenes.get(id)).filter((scene) => scene !== undefined);
  const suggestions = selectedScenes.map((scene) => records(asRecord(scene.slide_hooks)?.suggested_slides));
  const reservedIds = new Set(suggestions.flat().map((slide) => slide.id));
  const slides = selectedScenes.flatMap((scene, index) =>
    (suggestions[index].length ? suggestions[index] : [undefined]).map((slide) => ({ scene, slide })),
  );
  const usedIds = new Set(reservedIds);
  const projected = slides.map(({ scene, slide }, index) => {
    const authoredId = typeof slide?.id === 'string' ? slide.id : undefined;
    let id = authoredId;
    if (id === undefined) {
      let next = index + 1;
      do {
        id = `SL${String(next++).padStart(3, '0')}`;
      } while (usedIds.has(id));
      usedIds.add(id);
    }
    const words = wording.find((entry) => slide ? entry.slide_ref === slide.id : entry.scene_ref === scene.id);
    const sceneRefs = asRecord(scene.covers);
    const slideRefs = asRecord(slide?.refs);
    const visual = asRecord(slide?.visual);
    return {
      id,
      authored: authoredId !== undefined,
      diagram: slide?.kind === 'diagram' || visual?.kind === 'trace',
      traceRefs: visual?.kind === 'trace' ? strings(visual.trace_refs) : [],
      title: words?.title ?? slide?.title ?? scene.title,
      bullets: strings(words ? words.bullets : slide?.bullets),
      records: [
        scene.id,
        ...strings(sceneRefs?.claims), ...strings(slideRefs?.claims),
        ...strings(sceneRefs?.evidence), ...strings(slideRefs?.evidence),
      ],
    };
  }).filter((slide) => includedSlideIds.size === 0 || (slide.authored && includedSlideIds.has(slide.id)));
  const byId = new Map(projected.map((slide) => [slide.id, slide]));
  const shown = new Set();
  for (const slide of projected) {
    if (!slide.diagram) continue;
    const subjects = [...new Set(slide.traceRefs)].flatMap((id) => {
      const subject = byId.get(id);
      return subject?.authored && id !== slide.id ? [subject] : [];
    }).slice(0, 3);
    if (subjects.length === 0) {
      // When all explicit subjects are excluded, derived projection discards ID-only bullets.
      const bullets = slide.traceRefs.length && slide.bullets.every((line) => /^SL[0-9]{3}$/.test(line))
        ? [] : slide.bullets;
      const subjectId = [slide.title, ...bullets].flatMap((line) =>
        typeof line === 'string' ? [...line.matchAll(/\bSL[0-9]{3}\b/g)].map(([id]) => id) : [],
      ).find((id) => id !== slide.id && byId.has(id));
      subjects.push(subjectId === undefined ? slide : byId.get(subjectId) ?? slide);
    }
    for (const id of subjects.flatMap((subject) => subject.records)) {
      const kind = typeof id === 'string' ? recordTitleKind(id) : undefined;
      if (kind && kind !== 'goal') shown.add(id);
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

  findings.push(...checkPartTitles(scenes, scripts, authoringLanguage, variants, variantsFile));

  const includedSlideIds = new Set(occurrences.references
    .filter((ref) => ref.relationType === 'orders_deck_slide').map((ref) => ref.targetId));
  const hasExplicitTraces = occurrences.references.some((ref) => ref.relationType === 'traces_deck_slide');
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
    const selectedIds = asRecord(variant.scene_selection)?.scene_ids;
    const selection = !Array.isArray(selectedIds) && (includedSlideIds.size > 0 || hasExplicitTraces)
      ? [...scenes.keys()] : strings(selectedIds);
    const shown = displayedTitles(scenes, selection, records(body?.on_slide), includedSlideIds);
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

/**
 * Warn once per deck variant and goal when a goal that heads a part of the deck has no title in
 * the variant's language. A goal has no model title, so the authoring language is checked too.
 * @param {Map<string, Record<string, unknown>>} scenes
 * @param {readonly Script[]} scripts
 * @param {string} authoringLanguage
 * @param {unknown[]} variants
 * @param {string} variantsFile
 * @returns {Finding[]}
 */
function checkPartTitles(scenes, scripts, authoringLanguage, variants, variantsFile) {
  /** @type {Record<string, string[]>} */
  const sceneGoals = {};
  for (const [id, scene] of scenes) {
    sceneGoals[id] = strings(scene.supports_goals);
  }
  /** @type {Finding[]} */
  const findings = [];
  variants.forEach((rawVariant, index) => {
    const variant = asRecord(rawVariant);
    if (!variant || Object.hasOwn(variant, 'film')) return;

    const language = typeof variant.language === 'string' ? variant.language : authoringLanguage;
    const selection = asRecord(variant.scene_selection);
    const selected = Array.isArray(selection?.scene_ids);
    const sceneIds = selected ? strings(selection?.scene_ids) : [...scenes.keys()];
    const goals = deckPartGoals(sceneIds, sceneGoals);
    if (goals.length === 0) return;

    const matchingScript = scripts.find((script) => script.language === language);
    const body = asRecord(matchingScript?.doc.script);
    const titled = new Set(records(body?.record_titles)
      .filter((entry) => nonblank(entry.title))
      .map((entry) => entry.target_ref));
    const scriptNote = matchingScript ? '' : ` No script declares ${language}.`;
    for (const goal of goals) {
      if (titled.has(goal)) continue;
      findings.push({
        layer: 'variant', code: 'deck_part_missing_title', severity: 'warning',
        file: variantsFile, path: selected ? `variants[${index}].scene_selection.scene_ids` : `variants[${index}]`,
        pointerLabel: 'delivery.variants', section: 'warnings',
        message: `Deck variant ${String(variant.id ?? '?')} has no ${language} title for ${goal}, which heads a part; the part shows no title.${scriptNote}`,
      });
    }
  });
  return findings;
}
