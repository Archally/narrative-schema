// @ts-check
// SPDX-License-Identifier: FSL-1.1-Apache-2.0
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { deckRecord, deckRows } from '../validator/core/deck-bindings.mjs';

/** @typedef {{file: string, path: string, message: string}} Issue */
/** @typedef {(file: string, field: string, message: string) => void} ReportIssue */

const SLIDE_ID = /^SL[0-9]{3}$/u;
const ASSET_ID = /^A([0-9]{3})$/u;
const KINDS = ['title', 'concept', 'diagram', 'code', 'demo', 'quote', 'recap', 'appendix'];
const REFERENCES = { claim_refs: 'claims', concept_refs: 'concepts', evidence_refs: 'evidence', asset_refs: 'assets' };
const ROW_FIELDS = ['id', 'scene_id', 'kind', 'role', 'title', 'bullets', 'visual', 'body_blocks', ...Object.keys(REFERENCES)];

/** @param {unknown} value */
function isWords(value) {
  return typeof value === 'string';
}

/** @param {any} value */
function selectors(value) {
  const bullets = /** @type {any[]} */ (deckRows(value));
  return bullets.length && bullets.every((bullet) => typeof bullet === 'string' && SLIDE_ID.test(bullet)) ? bullets : [];
}

/**
 * @param {any} value
 * @param {string[]} allowed
 * @param {string} location
 * @param {(field: string, message: string) => void} issue
 */
function checkFields(value, allowed, location, issue) {
  for (const [key, fieldValue] of Object.entries(value)) {
    if (!allowed.includes(key)) {
      const field = location ? `${location}.${key}` : key;
      issue(field, 'This field has no supported conversion.');
      if (deckRecord(fieldValue)) {
        for (const child of Object.keys(fieldValue)) {
          issue(`${field}.${child}`, 'This field has no supported conversion.');
        }
      }
    }
  }
}

/** @param {any} scenes @param {string[]} slideIds */
export function needsExplicitOrder(scenes, slideIds) {
  const records = /** @type {any[]} */ (deckRows(scenes.scenes));
  if (records.some((scene) => !deckRows(scene.slide_hooks?.suggested_slides).length)) {
    return true;
  }
  const byId = new Map(records.map((scene) => [scene.id, scene]));
  const first = records.find((scene) => !byId.has(scene.sequence?.prev)) ?? records[0];
  const ordered = new Set();
  for (let scene = first; scene && !ordered.has(scene); scene = byId.get(scene.sequence?.next)) {
    ordered.add(scene);
  }
  for (const scene of records) {
    ordered.add(scene);
  }
  return !isDeepStrictEqual([...ordered].flatMap((scene) => scene.slide_hooks.suggested_slides.map((slide) => slide.id)), slideIds);
}

/** @param {any} scenes @param {string} file @param {ReportIssue} issue */
export function indexHooks(scenes, file, issue) {
  const hooks = new Map();
  const sceneIds = new Set();
  /** @type {any[]} */ (deckRows(scenes.scenes)).forEach((scene, sceneIndex) => {
    if (!deckRecord(scene)) {
      return;
    }
    if (sceneIds.has(scene.id)) {
      issue(file, `scenes[${sceneIndex}].id`, 'The scene ID is ambiguous.');
    }
    sceneIds.add(scene.id);
    /** @type {any[]} */ (deckRows(scene.slide_hooks?.suggested_slides)).forEach((hook, hookIndex) => {
      const location = `scenes[${sceneIndex}].slide_hooks.suggested_slides[${hookIndex}]`;
      if (!SLIDE_ID.test(hook?.id ?? '') || hooks.has(hook.id)) {
        issue(file, `${location}.id`, 'A slide hook needs a unique slide ID.');
        return;
      }
      checkFields(hook, ['id', 'kind', 'title', 'bullets', 'refs'], location, (field, message) => issue(file, field, message));
      hooks.set(hook.id, { hook, scene, location: ['scenes', sceneIndex, 'slide_hooks', 'suggested_slides', hookIndex] });
    });
  });
  return hooks;
}

/** @param {any} legacy @param {string} file @param {ReportIssue} issue */
export function readLegacyRows(legacy, file, issue) {
  if (!deckRecord(legacy)) {
    issue(file, 'root', 'Expected a legacy slide document.');
    return [];
  }
  const recordIssue = (field, message) => issue(file, field, message);
  checkFields(legacy, ['version', 'slides'], '', recordIssue);
  if (typeof legacy.version !== 'string' || !/^\d+\.\d+\.\d+$/u.test(legacy.version)) {
    issue(file, 'version', 'Expected a document version.');
  }
  if (!Array.isArray(legacy.slides) || !legacy.slides.length) {
    issue(file, 'slides', 'Expected a non-empty slide list.');
  }
  return /** @type {any[]} */ (deckRows(legacy.slides));
}

/**
 * @param {any[]} catalog
 * @param {string} file
 * @param {ReportIssue} issue
 */
export function allocatePictures(catalog, file, issue) {
  const ids = new Set();
  let next = 1;
  catalog.forEach((asset, index) => {
    const number = ASSET_ID.exec(asset?.id ?? '');
    if (!number || ids.has(asset.id)) {
      issue(file, `assets[${index}].id`, 'An asset needs a unique asset ID.');
      return;
    }
    ids.add(asset.id);
    next = Math.max(next, Number(number[1]) + 1);
  });
  const added = [];
  const origins = new Map();
  return { added, ids, origins, allocate };

  /**
   * @param {any} picture
   * @param {string} location
   * @param {(field: string, message: string) => void} rowIssue
   */
  function allocate(picture, location, rowIssue) {
    if (typeof picture.uri !== 'string' || !picture.uri) {
      rowIssue(`${location}.uri`, 'A picture needs a URI.');
      return undefined;
    }
    const matches = [...catalog, ...added].filter((asset) => {
      const existing = asset?.deck_picture;
      if (isDeepStrictEqual(existing, picture)) {
        return true;
      }
      const mediaFile = asset?.media?.source?.file;
      return !existing?.uri && typeof mediaFile === 'string' && !picture.uri.includes('{language}')
        && isDeepStrictEqual({ ...existing, uri: mediaFile }, picture);
    });
    if (matches.length > 1) {
      rowIssue(`${location}.uri`, 'More than one asset matches this picture and its wording.');
      return undefined;
    }
    if (matches.length === 1) {
      const position = catalog.indexOf(matches[0]);
      if (position !== -1 && !origins.has(position)) {
        origins.set(position, location);
      }
      return matches[0].id;
    }
    if (next > 999) {
      rowIssue(`${location}.uri`, 'The asset ID range is exhausted.');
      return undefined;
    }
    const id = `A${String(next).padStart(3, '0')}`;
    next += 1;
    origins.set(catalog.length + added.length, location);
    added.push({ id, title: path.posix.basename(picture.uri), kind: 'example', illustrates: {}, deck_picture: picture });
    return id;
  }
}

/**
 * @param {any} row
 * @param {number} index
 * @param {Map<string, any>} hooks
 * @param {Set<string>} seen
 * @param {Set<string>} selected
 * @param {ReturnType<typeof allocatePictures>} pictures
 * @param {string} file
 * @param {ReportIssue} issue
 */
export function convertSlide(row, index, hooks, seen, selected, pictures, file, issue) {
  const location = `slides[${index}]`;
  const report = (field, message) => issue(file, field, message);
  if (!deckRecord(row)) {
    report(location, 'Expected a slide record.');
    return undefined;
  }
  checkFields(row, ROW_FIELDS, location, report);
  const entry = hooks.get(row.id);
  if (!entry || seen.has(row.id)) {
    report(`${location}.id`, 'The slide ID must match one unique scene hook and one legacy row.');
    return undefined;
  }
  seen.add(row.id);
  if (entry.scene.id !== row.scene_id) {
    report(`${location}.scene_id`, 'The scene does not own the matching slide hook.');
  }
  const kind = row.kind ?? row.role;
  if (!KINDS.includes(kind) || (Object.hasOwn(row, 'kind') && Object.hasOwn(row, 'role') && row.role !== row.kind)) {
    report(`${location}.kind`, 'The slide needs one supported kind.');
  }
  if (!isWords(row.title)) {
    report(`${location}.title`, 'Expected a slide title.');
  }
  if (Object.hasOwn(row, 'bullets') && (!Array.isArray(row.bullets) || !row.bullets.every(isWords))) {
    report(`${location}.bullets`, 'Expected a list of text bullets.');
  }
  const references = { ...entry.hook.refs };
  for (const [legacy, category] of Object.entries(REFERENCES)) {
    if (!Object.hasOwn(row, legacy)) {
      continue;
    }
    const values = row[legacy];
    if (!Array.isArray(values) || !values.every(isWords)) {
      report(`${location}.${legacy}`, 'Expected a list of reference IDs.');
      continue;
    }
    if (category === 'assets') {
      values.forEach((asset, assetIndex) => {
        if (!pictures.ids.has(asset)) {
          report(`${location}.${legacy}[${assetIndex}]`, `No unique authored asset resolves ${asset}.`);
        }
      });
    }
    references[category] = [...new Set([...deckRows(references[category]), ...values])];
  }

  const visual = convertVisual(row.visual, location, pictures, report);
  const trace = visual?.kind === 'trace' ? selectors(row.bullets) : [];
  if (trace.length) {
    validateTrace(trace, row.id, selected, `${location}.bullets`, report);
    visual.trace_refs = trace;
  }

  const blocks = convertBlocks(row.body_blocks, location, pictures, report);
  return {
    entry, location, trace,
    slide: {
      id: row.id, kind, title: row.title,
      ...(row.bullets !== undefined && !trace.length ? { bullets: row.bullets } : {}),
      ...(entry.hook.refs !== undefined || Object.keys(references).length ? { refs: references } : {}),
      ...(visual ? { visual } : {}),
      ...(blocks?.length ? { body_blocks: blocks } : {}),
    },
  };
}

/**
 * @param {string[]} trace @param {string} id @param {Set<string>} selected @param {string} field
 * @param {(field: string, message: string) => void} issue
 */
function validateTrace(trace, id, selected, field, issue) {
  if (trace.length > 3 || new Set(trace).size !== trace.length) {
    issue(field, 'A trace needs up to three distinct subjects.');
  }
  trace.forEach((subject, index) => {
    if (subject === id || !selected.has(subject)) {
      issue(`${field}[${index}]`, `${subject} must name another slide selected in the deck.`);
    }
  });
}

/** @param {any} visual @param {string} row @param {ReturnType<typeof allocatePictures>} pictures
 * @param {(field: string, message: string) => void} issue
 */
function convertVisual(visual, row, pictures, issue) {
  if (visual === undefined) {
    return undefined;
  }
  const location = `${row}.visual`;
  if (!deckRecord(visual)) {
    issue(location, 'Expected a visual record.');
    return undefined;
  }
  checkFields(visual, ['kind', 'uri', 'alt', 'description'], location, issue);
  if (typeof visual.kind !== 'string' || !visual.kind) {
    issue(`${location}.kind`, 'Expected a visual kind.');
  }
  const result = { kind: visual.kind };
  if (visual.kind === 'image') {
    result.asset_ref = pictures.allocate(pictureWords(visual, 'description', location, issue), location, issue);
  } else {
    for (const field of ['uri', 'alt']) {
      if (Object.hasOwn(visual, field)) {
        issue(`${location}.${field}`, 'Only an image visual can carry these picture values.');
      }
    }
    if (Object.hasOwn(visual, 'description') && !isWords(visual.description)) {
      issue(`${location}.description`, 'Expected a visual description.');
    } else if (visual.description !== undefined) {
      result.description = visual.description;
    }
  }
  return result;
}

/** @param {any} blocks @param {string} row @param {ReturnType<typeof allocatePictures>} pictures
 * @param {(field: string, message: string) => void} issue
 */
function convertBlocks(blocks, row, pictures, issue) {
  if (blocks === undefined) {
    return undefined;
  }
  const location = `${row}.body_blocks`;
  if (!Array.isArray(blocks)) {
    issue(location, 'Expected a list of picture blocks.');
    return undefined;
  }
  return blocks.flatMap((block, index) => {
    const field = `${location}[${index}]`;
    if (block?.type !== 'image_ref') {
      issue(`${field}.type`, 'Only image_ref blocks can be converted.');
      return [];
    }
    checkFields(block, ['type', 'uri', 'alt', 'caption'], field, issue);
    const asset = pictures.allocate(pictureWords(block, 'caption', field, issue), field, issue);
    return [{ type: 'image_ref', asset_ref: asset }];
  });
}

/** @param {any} source @param {string} caption @param {string} field
 * @param {(field: string, message: string) => void} issue
 */
function pictureWords(source, caption, field, issue) {
  for (const key of ['alt', caption]) {
    if (Object.hasOwn(source, key) && !isWords(source[key])) {
      issue(`${field}.${key}`, 'Expected authoring-language text.');
    }
  }
  return {
    uri: source.uri,
    ...(source.alt !== undefined ? { alt: source.alt } : {}),
    ...(source[caption] !== undefined ? { caption: source[caption] } : {}),
  };
}

/**
 * @param {any[]} pointers @param {ReportIssue} issue
 */
export function indexScripts(pointers, issue) {
  const scripts = new Map();
  for (const pointer of pointers) {
    const doc = pointer.content;
    const language = doc?.voice?.language;
    if (typeof language !== 'string' || !deckRecord(doc?.script)) {
      continue;
    }
    if (scripts.has(language)) {
      issue(pointer.location.file, 'voice.language', `More than one script declares ${language}.`);
      continue;
    }
    const entries = /** @type {any[]} */ (deckRows(doc.script.on_slide));
    const bySlide = new Map();
    entries.forEach((entry, index) => {
      if (typeof entry?.slide_ref !== 'string') {
        return;
      }
      if (bySlide.has(entry.slide_ref)) {
        issue(pointer.location.file, `script.on_slide[${index}].slide_ref`, 'More than one script entry addresses this slide.');
        return;
      }
      bySlide.set(entry.slide_ref, { entry, index });
    });
    scripts.set(language, { pointer, doc, file: pointer.location.file, label: pointer.label, language, entries, bySlide, additions: [] });
  }
  return scripts;
}

/**
 * @param {NonNullable<ReturnType<typeof convertSlide>>} converted
 * @param {Map<string, any>} scripts @param {string} authoringLanguage
 * @param {Set<string>} languages @param {Set<string>} selected
 * @param {ReportIssue} issue
 * @param {(file: string, keys: (string|number)[], value: any) => void} edit
 */
export function migrateWords(converted, scripts, authoringLanguage, languages, selected, issue, edit) {
  const { slide } = converted;
  let trace = converted.trace;
  if (slide.visual?.kind === 'trace' && !trace.length) {
    const traces = [...languages].map((language) => selectors(scripts.get(language)?.bySlide.get(slide.id)?.entry.bullets));
    if (traces[0]?.length && traces.every((subjects) => isDeepStrictEqual(subjects, traces[0]))) {
      trace = traces[0];
      slide.visual.trace_refs = trace;
    }
  }
  for (const script of scripts.values()) {
    const match = script.bySlide.get(slide.id);
    if (!match || slide.visual?.kind !== 'trace') {
      continue;
    }
    const scriptTrace = selectors(match.entry.bullets);
    if (!scriptTrace.length) {
      continue;
    }
    const field = `script.on_slide[${match.index}].bullets`;
    validateTrace(scriptTrace, slide.id, selected, field, (location, message) => issue(script.file, location, message));
    if (!isDeepStrictEqual(scriptTrace, trace)) {
      issue(script.file, field, 'The deliveries do not agree on one set of trace selectors.');
    } else {
      edit(script.file, ['script', 'on_slide', match.index, 'bullets'], undefined);
    }
  }
  const authoring = scripts.get(authoringLanguage);
  if (authoring && !authoring.bySlide.has(slide.id)) {
    authoring.additions.push({
      slide_ref: slide.id, title: slide.title,
      ...(slide.bullets !== undefined ? { bullets: slide.bullets } : {}),
    });
  }
}
