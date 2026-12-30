import { selectedVariantScenes } from './normalize-190.mjs';
import { deckRecord, deckRows, declaresLegacySlides, hasDeckProjection } from './deck-bindings.mjs';
import { inspectSelectedDeckPictures, readDeckPictures } from './deck-pictures.mjs';

const PROJECTION_ONLY_HOOK_FIELDS = new Set(['visual', 'body_blocks']);

function deckIdentifier(value) {
  return typeof value === 'string' && value.length > 0;
}

function readScenes(pointer, optedIn, issue) {
  const scenes = [];
  const file = pointer.location.file;
  deckRows(pointer.content.scenes).forEach((record, index) => {
    if (!deckIdentifier(record?.id)) {
      return;
    }
    const scene = { record, id: record.id, file, path: `scenes[${index}]`, hooks: [] };
    scenes.push(scene);
    deckRows(record.slide_hooks?.suggested_slides).forEach((hook, hookIndex) => {
      if (!deckRecord(hook)) {
        return;
      }
      const path = `${scene.path}.slide_hooks.suggested_slides[${hookIndex}]`;
      if (!optedIn) {
        const projectionFields = Object.keys(hook).filter((field) => PROJECTION_ONLY_HOOK_FIELDS.has(field));
        const required = ['kind', 'title'].filter((field) => !Object.hasOwn(hook, field));
        for (const field of [...projectionFields, ...required]) {
          issue('slide_projection_not_enabled', 'error', file, `${path}.${field}`,
            `Enable deck_projection or use the ordinary hook shape for ${field}.`);
        }
      }
      if (deckIdentifier(hook.id)) {
        scene.hooks.push({ id: hook.id, scene, record: hook, file, path, address: `slide:${hook.id}` });
      }
    });
  });
  return scenes;
}

function orderScenes(scenes) {
  const byId = new Map(scenes.map((scene) => [scene.id, scene]));
  const hasPrevious = (scene) => byId.has(scene.record.sequence?.prev);
  if (!scenes.some((scene) => hasPrevious(scene) || byId.has(scene.record.sequence?.next))) {
    return scenes;
  }

  const ordered = [];
  const visited = new Set();
  let scene = scenes.find((candidate) => !hasPrevious(candidate)) ?? scenes[0];
  while (scene && !visited.has(scene.id)) {
    ordered.push(scene);
    visited.add(scene.id);
    scene = byId.get(scene.record.sequence?.next);
  }
  for (const remaining of scenes) {
    if (!visited.has(remaining.id)) {
      ordered.push(remaining);
      visited.add(remaining.id);
    }
  }
  return ordered;
}

function defaultSlideId(start, occupied) {
  for (let offset = 0; offset < 1000; offset += 1) {
    const candidate = `SL${String((start + offset) % 1000).padStart(3, '0')}`;
    if (!occupied.has(candidate)) {
      return candidate;
    }
  }
  return undefined;
}

function readBaseSlides(pointer, scenes, authoredSlides, issue, locate) {
  const byId = new Map();
  for (const slide of authoredSlides) {
    const previous = byId.get(slide.id);
    if (previous) {
      const first = locate(previous.file, previous.path);
      issue('slide_id_duplicate', 'error', slide.file, `${slide.path}.id`,
        `${slide.id} is already defined at ${first.file}:${first.path}.`);
    } else {
      byId.set(slide.id, slide);
    }
  }

  const references = pointer.content.deck_projection?.slide_refs;
  if (Array.isArray(references)) {
    return references.flatMap((id, index) => {
      if (typeof id !== 'string') {
        return [];
      }
      const slide = byId.get(id);
      if (slide) {
        return [slide];
      }
      issue('slide_order_ref_unknown', 'error', pointer.location.file, `deck_projection.slide_refs[${index}]`,
        `Deck order names ${id}, which is not an explicit slide of the scenes file.`);
      return [];
    });
  }

  const occupied = new Set(byId.keys());
  const slides = [];
  for (const scene of orderScenes(scenes)) {
    if (scene.hooks.length > 0) {
      slides.push(...scene.hooks);
      continue;
    }
    const id = defaultSlideId(slides.length + 1, occupied);
    if (id === undefined) {
      issue('deck_slide_id_exhausted', 'error', scene.file, scene.path,
        `No output slide ID is available for the default slide of ${scene.id}.`);
      continue;
    }
    occupied.add(id);
    slides.push({ id, scene, address: `scene:${scene.id}` });
  }
  return slides;
}

function checkTraces(authoredSlides, baseIds, selectedIds, issue) {
  for (const slide of authoredSlides) {
    const visual = slide.record.visual;
    if (visual?.kind !== 'trace') {
      continue;
    }
    deckRows(visual.trace_refs).forEach((reference, index) => {
      if (typeof reference !== 'string') {
        return;
      }
      const path = `${slide.path}.visual.trace_refs[${index}]`;
      if (reference === slide.id || !baseIds.has(reference)) {
        const message = reference === slide.id
          ? `${slide.id} cannot trace itself.`
          : `${reference} is not an explicit slide in the base deck.`;
        issue('slide_trace_ref_invalid', 'error', slide.file, path, message);
      } else if (selectedIds.has(slide.id) && !selectedIds.has(reference)) {
        issue('slide_trace_ref_excluded', 'warning', slide.file, path,
          `Delivery excludes ${reference}, a trace subject of ${slide.id}.`);
      }
    });
  }
}

function indexSlideWords(scripts) {
  const words = new Map();
  for (const script of scripts) {
    if (!script.language || !deckRecord(script.doc.script) || words.has(script.language)) {
      continue;
    }
    const byAddress = new Map();
    deckRows(script.doc.script.on_slide).forEach((record, index) => {
      const field = deckIdentifier(record?.slide_ref) ? 'slide' : 'scene';
      const target = record?.[`${field}_ref`];
      const address = `${field}:${target}`;
      if (deckIdentifier(target) && !byAddress.has(address)) {
        byAddress.set(address, { record, file: script.file, path: `script.on_slide[${index}]` });
      }
    });
    words.set(script.language, { file: script.file, path: 'script.on_slide', byAddress });
  }
  return words;
}

function checkSlideWords(selected, words, language, authoringLanguage, issue, locate) {
  if (language === authoringLanguage) {
    return;
  }
  const script = words.get(language);
  const authoringScript = words.get(authoringLanguage);
  for (const slide of selected) {
    if (typeof script?.byAddress.get(slide.address)?.record.title === 'string') {
      continue;
    }
    let fallback = slide.scene;
    if (typeof slide.record?.title === 'string' || Array.isArray(slide.record?.bullets)) {
      fallback = slide;
    } else if (slide.record) {
      const authoringWords = authoringScript?.byAddress.get(slide.address);
      if (typeof authoringWords?.record.title === 'string') {
        fallback = authoringWords;
      }
    }
    const location = script ?? fallback;
    const authoredFallback = locate(fallback.file, fallback.path);
    issue('slide_words_missing', 'warning', location.file, location.path,
      `${slide.id} has no complete words in ${language}; using ${authoringLanguage} at ${authoredFallback.file}:${authoredFallback.path}.`);
  }
}

function selectVariantSlides(variant, baseSlides, scenesById, issue, normalizedModel) {
  const selection = selectedVariantScenes(variant.record, normalizedModel);
  const sceneIds = selection.ids;
  if (!sceneIds) {
    return selection.field === 'path_ref' ? [] : baseSlides;
  }
  const slidesByScene = new Map();
  for (const slide of baseSlides) {
    const slides = slidesByScene.get(slide.scene.id) ?? [];
    slides.push(slide);
    slidesByScene.set(slide.scene.id, slides);
  }
  const seen = new Set();
  return sceneIds.flatMap((id, index) => {
    if (!scenesById.has(id)) {
      issue('deck_variant_scene_unknown', 'error', variant.file, `${variant.path}.${selection.field === 'path_ref' ? 'path_ref' : `scene_selection.scene_ids[${index}]`}`,
        `Delivery references unknown scene ${String(id)}.`);
      return [];
    }
    if (seen.has(id)) {
      return [];
    }
    seen.add(id);
    return slidesByScene.get(id) ?? [];
  });
}

function checkCues(scripts, baseSlides, issue, locate) {
  for (const script of scripts) {
    deckRows(script.doc.script?.scenes).forEach((scene, sceneIndex) => {
      if (!deckIdentifier(scene?.scene_id)) {
        return;
      }
      const shown = baseSlides.filter((slide) => slide.record && slide.scene.id === scene.scene_id)
        .map((slide) => slide.id);
      const placed = [];
      deckRows(scene.cues).forEach((cue, index) => {
        if (cue?.kind !== 'slide' || !deckIdentifier(cue.slide_ref) || typeof cue.at !== 'string') {
          return;
        }
        const path = `script.scenes[${sceneIndex}].cues[${index}]`;
        const issueCue = (code, severity, field, message) => {
          const fieldPath = `${path}.${field}`;
          const authored = locate(script.file, fieldPath);
          issue(code, severity, script.file, fieldPath, `${script.label}.${authored.path}: ${message}`, script.label);
        };
        const position = shown.indexOf(cue.slide_ref);
        if (position === -1) {
          const available = shown.length > 0 ? ` (${shown.join(', ')})` : ', which shows none';
          issueCue('script_slide_cue_unknown_slide', 'error', 'slide_ref',
            `${cue.slide_ref} is not a slide of ${scene.scene_id}${available}`);
        }
        const spoken = typeof scene.spoken_text === 'string' ? scene.spoken_text : undefined;
        const count = spoken === undefined || cue.at.length === 0 ? 0 : spoken.split(cue.at).length - 1;
        if (count !== 1) {
          const found = spoken === undefined
            ? `${scene.scene_id} has no spoken text`
            : `the excerpt occurs ${count} times in the spoken text of ${scene.scene_id}`;
          issueCue('script_slide_cue_anchor_unmatched', 'error', 'at',
            `${found}; a slide cue is anchored at an excerpt that occurs exactly once`);
        }
        if (position !== -1 && count === 1) {
          placed.push({ issueCue, id: cue.slide_ref, position, textPosition: spoken.indexOf(cue.at) });
        }
      });

      let latest;
      for (const cue of placed.sort((first, second) => first.textPosition - second.textPosition)) {
        if (latest && cue.position < latest.position) {
          cue.issueCue('script_slide_cue_out_of_order', 'warning', 'at',
            `${cue.id} stands in the text after ${latest.id}, which follows it in the deck of ${scene.scene_id}`);
        } else {
          latest = cue;
        }
      }
    });
  }
}

export function collectDeckSourceFindings(source, scripts, options = {}) {
  const legacySlidesDeprecated = options.legacySlidesDeprecated ?? true;
  const slidesDeclaration = options.slidesDeclaration ?? 'planes.delivery.slides';
  const findings = [];
  const seen = new Set();
  const pointers = new Map(source.pointers.map((pointer) => [pointer.label, pointer]));
  const labelsByFile = new Map(source.pointers.map((pointer) => [pointer.location.file, pointer.label]));
  const locate = (file, path) => options.authoredLocation?.(labelsByFile.get(file), file, path) ?? { file, path };
  const scenesPointer = pointers.get('orchestration.scenes');
  if (!deckRecord(scenesPointer?.content)) {
    return findings;
  }
  const optedIn = hasDeckProjection(scenesPointer.content);
  const issue = (code, severity, file, path, message, label) => {
    const authored = locate(file, path);
    const key = JSON.stringify([code, severity, authored.file, authored.path, message, label]);
    if (seen.has(key)) {
      return;
    }
    seen.add(key);
    findings.push({
      code, severity, ...(label ? { file, path } : authored), message,
      ...(label ? { pointerLabel: label } : {}),
      layer: label ? 'variant' : 'deck', section: severity === 'error' ? 'cross' : 'warnings',
    });
  };

  if (optedIn && declaresLegacySlides(source.root, slidesDeclaration)) {
    const pointerPath = slidesDeclaration;
    if (legacySlidesDeprecated) {
      issue('legacy_slides_deprecated', 'warning', source.manifestFile, pointerPath,
        'The legacy slide pointer is deprecated. Use deck_projection when migrating this model.');
    }
    issue('slide_source_conflict', 'error',
      legacySlidesDeprecated ? scenesPointer.location.file : source.manifestFile,
      legacySlidesDeprecated ? 'deck_projection' : pointerPath,
      `deck_projection competes with ${source.manifestFile}:${pointerPath}.`);
    checkCues(scripts, [], issue, locate);
    return findings;
  }

  const scenes = readScenes(scenesPointer, optedIn, issue);
  if (!optedIn) {
    return findings;
  }

  const authoredSlides = scenes.flatMap((scene) => scene.hooks);
  const baseSlides = readBaseSlides(scenesPointer, scenes, authoredSlides, issue, locate);
  const baseIds = new Set(baseSlides.filter((slide) => slide.record).map((slide) => slide.id));
  const assets = pointers.get('knowledge.assets');
  const variantsPointer = pointers.get('delivery.variants');
  const variants = deckRows(variantsPointer?.content?.variants);
  const scenesById = new Map(scenes.map((scene) => [scene.id, scene]));
  const declaredLanguage = pointers.get('intent')?.content?.constraints?.language;
  const authoringLanguage = typeof declaredLanguage === 'string' ? declaredLanguage : 'en-US';
  const words = indexSlideWords(scripts);
  const picturesByLanguage = new Map();

  const checkSelection = (selected, language) => {
    checkTraces(authoredSlides, baseIds, new Set(selected.map((slide) => slide.id)), issue);
    checkSlideWords(selected, words, language, authoringLanguage, issue, locate);
    if (!picturesByLanguage.has(language)) {
      picturesByLanguage.set(language, readDeckPictures(assets, authoredSlides, language, issue));
    }
    inspectSelectedDeckPictures(source.rootDir, selected, picturesByLanguage.get(language), language, issue);
  };

  checkSelection(baseSlides, authoringLanguage);
  const firstVariantById = new Map();
  variants.forEach((variant, index) => {
    if (typeof variant?.id === 'string' && !firstVariantById.has(variant.id)) {
      firstVariantById.set(variant.id, { record: variant, file: variantsPointer.location.file, path: `variants[${index}]` });
    }
  });
  for (const variant of variants) {
    if (typeof variant?.id === 'string' && !Object.hasOwn(variant, 'film')) {
      const selected = firstVariantById.get(variant.id);
      const language = typeof selected.record.language === 'string' ? selected.record.language : authoringLanguage;
      checkSelection(selectVariantSlides(selected, baseSlides, scenesById, issue, options.normalizedModel), language);
    }
  }
  checkCues(scripts, baseSlides, issue, locate);
  return findings;
}
