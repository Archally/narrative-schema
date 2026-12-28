// SPDX-License-Identifier: Apache-2.0
// @ts-check

import { buildNarrativePrefixIdPattern } from './id-format.mjs';
import { forEachRecord, isRecord, visitScreenplayBlocks } from './screenplay-blocks.mjs';
import { resolveEffectiveStageDeliveries } from './stage-performance.mjs';

export { collectStageLinks } from './stage-links.mjs';

const STAGE_INTERACTION_KINDS = new Set(['collective_answer', 'quiz', 'join_in', 'physical_involvement']);
const STAGE_INTERACTION_FIELDS = [
  'expected_answer', 'response_mode', 'participants', 'causes_event_refs', 'block_ref', 'direction', 'improvised',
];
const WORD_FIELDS = ['wording_options', 'production_note', 'cue_as_written', 'cue_attribution'];
const BLOCK_FIELDS = ['stage_cue', 'sung', 'speaker_refs'];
const ANNOTATION_SCHEMA_PATH = /\/(?:properties|dependentSchemas)\/(?:wording_options|production_note|cue_as_written|cue_attribution|stage_cue|sung|name_forms|speaker_refs|cast_tracks)(?:\/|$)/u;
const SPEAKER_REQUIRED_SCHEMA_PATH = '#/$defs/block/allOf/0/then/required';
const BLOCK_SPEAKER_REQUIRED_SCHEMA_PATH = '#/allOf/0/then/required';
const SCREENPLAY_BLOCK_PATH = /^\/scenes\/\d+\/(?:segments\/\d+\/)?blocks\/\d+$/u;
const STAGE_INTERACTION_SCHEMA_PATH = /\/properties\/interactive\/items\/(?:allOf|dependentRequired)(?:\/|$)/u;
const STAGE_INTERACTION_FIELD_PATH = /^\/script\/scenes\/\d+\/interactive\/\d+\/(?:expected_answer|response_mode|participants|causes_event_refs|block_ref|direction|improvised)(?:\/|$)/u;
const STAGE_SOURCE_SCHEMA_PATH = /\/properties\/interactive\/items\/(?:oneOf|(?:properties\/(?:kind|prompt))|required)(?:\/|$)/u;
const INTERACTION_ID_TYPE_SCHEMA_PATH = /\/properties\/interactive\/items\/properties\/id\/type$/u;
const INTERACTION_ID_PATH = /^\/script\/scenes\/\d+\/interactive\/\d+\/id$/u;
const SCRIPT_SCENE_PATH = /^\/script\/scenes\/(\d+)(?:\/interactive\/(\d+))?(?:\/|$)/u;
const ANCHORED_SCENE_SCHEMA_PATH = /\/properties\/scenes\/items\/anyOf\/2(?:\/|$)/u;
const AUDIENCE_AGENT_SCHEMA_PATH = /\/properties\/audience_agent(?:\/|$)/u;
const BLOCK_EDIT_PATH = /^\/variants\/\d+\/scene_selection\/block_edits(?:\/|$)/u;
const CHOICE_ASSESSMENT_PATH = /^\/graph\/transitions\/\d+\/(?:assessment|feedback)(?:\/|$)/u;
const CHOICE_ASSESSMENT_SCHEMA_PATH = /\/graph_transition\/(?:dependentRequired|properties\/(?:assessment|feedback)|then\/properties\/(?:assessment|feedback))(?:\/|$)/u;
const TRANSITION_OVERLAY_SCHEMA_PATH = /\/(?:\$defs\/transition_overlay|properties\/record_overlays\/items\/allOf\/12)(?:\/|$)/u;
const RECORD_OVERLAY_PATH = /^\/script\/record_overlays\/(\d+)(?:\/|$)/u;
const VARIANT_CHOICE_ASSESSMENTS_PATH = /^\/variants\/\d+\/choice_assessments(?:\/|$)/u;
const TRANSITION_ID_PATTERN = /^TR[0-9]{3}$/u;
const CHOICE_ASSESSMENT_FIELDS = ['assessment', 'feedback'];
const SCREENPLAY_BLOCK_ID = buildNarrativePrefixIdPattern('SB');
const BLOCK_DECLARATION_PLANES = ['orchestration.screenplay', 'delivery.variants'];
const UNREADABLE_POINTER_STATUSES = ['missing', 'parse_error', 'unreadable'];
const OFF_STAGE = 'in_story_off_stage';

/** @typedef {Record<string, unknown>} Row */
/** @typedef {{ file: string, doc?: Row }} AuthoredDocument */
/**
 * @typedef {{
 *   layer: 'structure';
 *   code: 'release_feature_unsupported' | 'screenplay_wording_option_repeats_default'
 *     | 'variant_duplicate_cast_track' | 'variant_duplicate_cast_assignment'
 *     | 'script_orphan_block_words';
 *   severity: 'error' | 'warning';
 *   file: string;
 *   path: string;
 *   pointerLabel: string;
 *   section: 'cross' | 'warnings';
 *   message: string;
 *   language?: string;
 * }} StageAnnotationFinding
 */

/**
 * Gate authored B/D syntax even when the loaded schema is newer than the model's declared release.
 * @param {unknown} release
 * @param {readonly { file: string, label: string, doc: Record<string, unknown> }[]} scripts
 * @param {Record<string, unknown> | undefined} storyworld
 * @param {string} storyworldFile
 * @param {{ stageSupported: boolean, minimumRelease: string }} policy
 */
function collectStageInteractionReleaseFindings(release, scripts, storyworld, storyworldFile, policy) {
  if (policy.stageSupported) {
    return [];
  }

  const releaseLabel = typeof release === 'string' ? `declared schemaVersion '${release}'` : 'missing schemaVersion';
  /** @type {StageAnnotationFinding[]} */
  const findings = [];
  /** @param {string} file @param {string} pointerLabel @param {string} path */
  const add = (file, pointerLabel, path) => {
    findings.push({
      layer: /** @type {const} */ ('structure'),
      code: 'release_feature_unsupported',
      severity: /** @type {const} */ ('error'),
      file,
      path,
      pointerLabel,
      section: /** @type {const} */ ('cross'),
      message: `Stage interaction feature at ${path} requires schemaVersion ${policy.minimumRelease} or newer (${releaseLabel})`,
    });
  };

  for (const { doc, file, label } of scripts) {
    const scenes = isRecord(doc.script) ? doc.script.scenes : undefined;
    if (!Array.isArray(scenes)) {
      continue;
    }
    scenes.forEach((scene, sceneIndex) => {
      if (!Array.isArray(scene?.interactive)) {
        return;
      }
      scene.interactive.forEach((/** @type {unknown} */ interaction, /** @type {number} */ interactionIndex) => {
        if (!isRecord(interaction)) {
          return;
        }
        const path = `/script/scenes/${sceneIndex}/interactive/${interactionIndex}`;
        if (typeof interaction.kind === 'string') {
          if (STAGE_INTERACTION_KINDS.has(interaction.kind)) {
            add(file, label, `${path}/kind`);
          }
        }
        for (const field of STAGE_INTERACTION_FIELDS) {
          if (Object.hasOwn(interaction, field)) {
            add(file, label, `${path}/${field}`);
          }
        }
      });
    });
  }

  if (Array.isArray(storyworld?.story_events)) {
    storyworld.story_events.forEach((event, index) => {
      if (isRecord(event)) {
        if (Object.hasOwn(event, 'audience_agent')) {
          add(storyworldFile, 'knowledge.storyworld', `/story_events/${index}/audience_agent`);
        }
      }
    });
  }
  return findings;
}

/** @param {unknown} row */
function usesStageInteraction(row) {
  if (!isRecord(row)) {
    return false;
  }
  if (typeof row.kind === 'string') {
    if (STAGE_INTERACTION_KINDS.has(row.kind)) {
      return true;
    }
  }
  return STAGE_INTERACTION_FIELDS.some(field => Object.hasOwn(row, field));
}

/** @param {unknown} document @param {string} path @returns {unknown[]} */
function authoredInteractionsAt(document, path) {
  const match = SCRIPT_SCENE_PATH.exec(path);
  if (!match) {
    return [];
  }
  if (!isRecord(document)) {
    return [];
  }
  if (!isRecord(document.script)) {
    return [];
  }
  if (!Array.isArray(document.script.scenes)) {
    return [];
  }
  const scene = document.script.scenes[Number(match[1])];
  if (!Array.isArray(scene?.interactive)) {
    return [];
  }
  if (match[2] !== undefined) {
    return [scene.interactive[Number(match[2])]];
  }
  return /** @type {unknown[]} */ (scene.interactive);
}

/** @param {unknown} document @param {string} path @returns {boolean} */
function isTransitionOverlayAt(document, path) {
  const match = RECORD_OVERLAY_PATH.exec(path);
  if (!match) {
    return false;
  }
  if (!isRecord(document)) {
    return false;
  }
  if (!isRecord(document.script)) {
    return false;
  }
  if (!Array.isArray(document.script.record_overlays)) {
    return false;
  }
  const overlay = document.script.record_overlays[Number(match[1])];
  if (!isRecord(overlay)) {
    return false;
  }
  if (typeof overlay.target_ref !== 'string') {
    return false;
  }
  return TRANSITION_ID_PATTERN.test(overlay.target_ref);
}

/**
 * Keep errors from the new constraints fatal in compat mode for 1.8.12 models.
 * The key is the formatted diagnostic used by both Ajv adapters.
 * @param {{ stageSupported: boolean }} policy
 * @param {readonly { instancePath?: string, schemaPath: string, message?: string }[] | null | undefined} errors
 * @param {unknown} document
 */
export function stageAnnotationSchemaErrorKeys(policy, errors, document) {
  const keys = new Set();
  if (!policy.stageSupported) {
    return keys;
  }
  const fatalStagePaths = [
    BLOCK_EDIT_PATH,
    STAGE_INTERACTION_FIELD_PATH,
    CHOICE_ASSESSMENT_PATH,
    VARIANT_CHOICE_ASSESSMENTS_PATH,
  ];
  const fatalStageBranches = [
    ANNOTATION_SCHEMA_PATH,
    STAGE_INTERACTION_SCHEMA_PATH,
    AUDIENCE_AGENT_SCHEMA_PATH,
    CHOICE_ASSESSMENT_SCHEMA_PATH,
    TRANSITION_OVERLAY_SCHEMA_PATH,
  ];
  const sharedBranches = [STAGE_SOURCE_SCHEMA_PATH, ANCHORED_SCENE_SCHEMA_PATH];
  for (const error of errors ?? []) {
    const path = error.instancePath || '/';
    const key = `${path} -> ${error.message ?? 'schema error'}`;
    // Replacement blocks reference a different schema resource. Their instance path still names the edit.
    if (fatalStagePaths.some(pattern => pattern.test(path))) {
      keys.add(key);
      continue;
    }
    if (isTransitionOverlayAt(document, path)) {
      keys.add(key);
      continue;
    }
    if (fatalStageBranches.some(pattern => pattern.test(error.schemaPath))) {
      keys.add(key);
      continue;
    }
    if (error.schemaPath === SPEAKER_REQUIRED_SCHEMA_PATH) {
      keys.add(key);
      continue;
    }
    // The schema path starts at the block when the block definition holds a reference of its own.
    if (error.schemaPath === BLOCK_SPEAKER_REQUIRED_SCHEMA_PATH) {
      if (SCREENPLAY_BLOCK_PATH.test(path)) {
        keys.add(key);
        continue;
      }
    }
    // The causal ID pattern validates strings only. Keep the base type error fatal for these rows.
    if (INTERACTION_ID_TYPE_SCHEMA_PATH.test(error.schemaPath)) {
      if (INTERACTION_ID_PATH.test(path)) {
        const [row] = authoredInteractionsAt(document, path);
        if (isRecord(row)) {
          if (Object.hasOwn(row, 'causes_event_refs')) {
            keys.add(key);
          }
        }
      }
      continue;
    }
    // Shared prompt and scene rules also report errors for legacy rows. Check what the author used.
    if (sharedBranches.some(pattern => pattern.test(error.schemaPath))) {
      if (authoredInteractionsAt(document, path).some(usesStageInteraction)) {
        keys.add(key);
      }
    }
  }
  return keys;
}

/**
 * @param {Row} variant
 * @param {string} path
 * @param {(path: string, code: StageAnnotationFinding['code'], message: string) => void} add
 */
function checkVariantCast(variant, path, add) {
  const trackIds = new Set();
  const assignedCharacters = new Set();
  forEachRecord(variant.cast_tracks, `${path}/cast_tracks`, (track, trackPath) => {
    if (typeof track.id === 'string') {
      if (trackIds.has(track.id)) {
        add(`${trackPath}/id`, 'variant_duplicate_cast_track',
          `Cast track ${track.id} is already declared in this variant`);
      }
      trackIds.add(track.id);
    }
    forEachRecord(track.assignments, `${trackPath}/assignments`, (assignment, assignmentPath) => {
      const character = assignment.character_ref;
      if (typeof character !== 'string') {
        return;
      }
      if (assignedCharacters.has(character)) {
        add(`${assignmentPath}/character_ref`, 'variant_duplicate_cast_assignment',
          `Character ${character} is already assigned in this variant`);
      }
      assignedCharacters.add(character);
    });
  });
}

/**
 * Gate stage annotations by release, check localized words and cast assignments, and distinguish
 * words for a declared passage replacement from words for an undeclared block.
 * @param {unknown} release
 * @param {readonly (AuthoredDocument & { label: string, doc: Row, language?: string })[]} scripts
 * @param {AuthoredDocument} screenplay
 * @param {AuthoredDocument} storyworld
 * @param {AuthoredDocument} variants
 * @param {{ stageSupported: boolean, minimumRelease: string, pointers?: readonly { label: string, status: string }[] }} options
 * @returns {StageAnnotationFinding[]}
 */
function collectStageAnnotationFindings(release, scripts, screenplay, storyworld, variants, options) {
  const supported = options.stageSupported;
  const withholdOrphanWordWarnings = options.pointers?.some(({ label, status }) =>
    BLOCK_DECLARATION_PLANES.includes(label) && UNREADABLE_POINTER_STATUSES.includes(status),
  );
  const releaseLabel = typeof release === 'string' ? `declared schemaVersion '${release}'` : 'missing schemaVersion';
  /** @type {StageAnnotationFinding[]} */
  const findings = [];
  /** @type {Set<string>} */
  const baseBlockIds = new Set();
  /** @type {Map<string, { id: unknown, language: unknown }[]>} */
  const replacementOwners = new Map();
  /** @type {Set<string>} */
  const checkedWordFiles = new Set();

  /** @param {Row} block */
  function rememberBlock(block) {
    if (typeof block.id === 'string') {
      baseBlockIds.add(block.id);
    }
  }

  /** @param {string} file @param {string} label @param {string} path @param {unknown} blockRef
   * @param {string | undefined} language
   */
  function warnIfOrphan(file, label, path, blockRef, language) {
    if (typeof blockRef !== 'string') {
      return;
    }
    if (!SCREENPLAY_BLOCK_ID.test(blockRef)) {
      return;
    }
    if (baseBlockIds.has(blockRef)) {
      return;
    }
    const owners = replacementOwners.get(blockRef);
    if (owners) {
      if (language === undefined) {
        return;
      }
      if (owners.some(owner => typeof owner.language !== 'string' || owner.language === language)) {
        return;
      }
      const variantIds = [...new Set(owners.map(owner => owner.id).filter(id => typeof id === 'string'))];
      if (variantIds.length > 0) {
        findings.push({
          layer: 'structure', code: 'script_orphan_block_words', severity: 'warning',
          file, path: `${path}/block_ref`, pointerLabel: label, section: 'warnings', language,
          message: `Script words for replacement block ${blockRef} in ${language} are unused by its declaring variants: ${variantIds.join(', ')}`,
        });
      }
      return;
    }
    findings.push({
      layer: 'structure', code: 'script_orphan_block_words', severity: 'warning',
      file, path: `${path}/block_ref`, pointerLabel: label, section: 'warnings',
      message: `Script words refer to block ${blockRef}, which has no screenplay or passage replacement declaration`,
    });
  }

  /**
   * @param {string} file
   * @param {string} pointerLabel
   * @param {string} path
   * @param {StageAnnotationFinding['code']} code
   * @param {string} message
   */
  function add(file, pointerLabel, path, code, message) {
    findings.push({ layer: 'structure', code, severity: 'error', file, path, pointerLabel, section: 'cross', message });
  }

  /** @param {string} file @param {string} pointerLabel @param {string} path */
  function gate(file, pointerLabel, path) {
    add(file, pointerLabel, path, 'release_feature_unsupported',
      `Stage annotation at ${path} requires schemaVersion ${options.minimumRelease} or newer (${releaseLabel})`);
  }

  /**
   * @param {string} file
   * @param {string} pointerLabel
   * @param {Row} row
   * @param {string} path
   * @param {readonly string[]} fields
   */
  function gateFields(file, pointerLabel, row, path, fields) {
    for (const field of fields) {
      if (Object.hasOwn(row, field)) {
        gate(file, pointerLabel, `${path}/${field}`);
      }
    }
  }

  const variantLabel = 'delivery.variants';
  forEachRecord(variants.doc?.variants, '/variants', (variant, path) => {
    if (!supported) {
      gateFields(variants.file, variantLabel, variant, path, ['cast_tracks']);
      if (isRecord(variant.scene_selection)) {
        gateFields(variants.file, variantLabel, variant.scene_selection, `${path}/scene_selection`, ['block_edits']);
      }
      return;
    }
    if (isRecord(variant.scene_selection)) {
      forEachRecord(variant.scene_selection.block_edits, `${path}/scene_selection/block_edits`, (edit, editPath) => {
        forEachRecord(edit.blocks, `${editPath}/blocks`, block => {
          if (typeof block.id !== 'string') {
            return;
          }
          const owners = replacementOwners.get(block.id) ?? [];
          owners.push({ id: variant.id, language: variant.language });
          replacementOwners.set(block.id, owners);
        });
      });
    }
    checkVariantCast(variant, path, (findingPath, code, message) => {
      add(variants.file, variantLabel, findingPath, code, message);
    });
  });

  if (supported) {
    visitScreenplayBlocks(screenplay.doc, rememberBlock);
  }

  for (const { doc, file, label, language } of scripts) {
    if (!isRecord(doc.script)) {
      continue;
    }
    const checkOrphanWords = !withholdOrphanWordWarnings && !checkedWordFiles.has(file);
    checkedWordFiles.add(file);
    forEachRecord(doc.script.screenplay, '/script/screenplay', (words, path) => {
      if (!supported) {
        gateFields(file, label, words, path, WORD_FIELDS);
        return;
      }
      if (checkOrphanWords) {
        warnIfOrphan(file, label, path, words.block_ref, language);
      }
      if (!Array.isArray(words.wording_options)) {
        return;
      }
      if (typeof words.text !== 'string') {
        return;
      }
      words.wording_options.forEach((option, index) => {
        if (option === words.text) {
          const optionPath = `${path}/wording_options/${index}`;
          add(file, label, optionPath, 'screenplay_wording_option_repeats_default',
            `Wording option at ${optionPath} repeats the performed text`);
        }
      });
    });
  }

  if (supported) {
    return findings;
  }
  const gateBlock = (/** @type {Row} */ block, /** @type {string} */ path) =>
    gateFields(screenplay.file, 'orchestration.screenplay', block, path, BLOCK_FIELDS);
  visitScreenplayBlocks(screenplay.doc, gateBlock);
  const storyworldLabel = 'knowledge.storyworld';
  forEachRecord(storyworld.doc?.characters, '/characters', (character, path) => {
    gateFields(storyworld.file, storyworldLabel, character, path, ['name_forms']);
    forEachRecord(character.appearances, `${path}/appearances`, (appearance, appearancePath) => {
      if (appearance.presence === OFF_STAGE) {
        gate(storyworld.file, storyworldLabel, `${appearancePath}/presence`);
      }
      if (!Array.isArray(appearance.presence_sequence)) {
        return;
      }
      appearance.presence_sequence.forEach((value, index) => {
        if (value === OFF_STAGE) {
          gate(storyworld.file, storyworldLabel, `${appearancePath}/presence_sequence/${index}`);
        }
      });
    });
  });
  return findings;
}


/**
 * Gate authored choice assessment, feedback, TR### overlay entries, and variant choice_assessments on pre-1.8.12 pins.
 * @param {unknown} release
 * @param {AuthoredDocument} scenes
 * @param {readonly (AuthoredDocument & { label: string, doc: Row })[]} scripts
 * @param {AuthoredDocument} variants
 * @param {{ stageSupported: boolean, minimumRelease: string }} policy
 * @returns {StageAnnotationFinding[]}
 */
function collectChoiceAssessmentReleaseFindings(release, scenes, scripts, variants, policy) {
  if (policy.stageSupported) {
    return [];
  }
  const releaseLabel = typeof release === 'string' ? `declared schemaVersion '${release}'` : 'missing schemaVersion';
  /** @type {StageAnnotationFinding[]} */
  const findings = [];
  /** @param {string} file @param {string} pointerLabel @param {string} path */
  const add = (file, pointerLabel, path) => {
    findings.push({
      layer: 'structure',
      code: 'release_feature_unsupported',
      severity: 'error',
      file,
      path,
      pointerLabel,
      section: 'cross',
      message: `Choice assessment feature at ${path} requires schemaVersion ${policy.minimumRelease} or newer (${releaseLabel})`,
    });
  };
  const graph = isRecord(scenes.doc?.graph) ? scenes.doc.graph : undefined;
  forEachRecord(graph?.transitions, '/graph/transitions', (transition, path) => {
    for (const field of CHOICE_ASSESSMENT_FIELDS) {
      if (Object.hasOwn(transition, field)) {
        add(scenes.file, 'orchestration.scenes', `${path}/${field}`);
      }
    }
  });
  /** @type {Set<string>} */
  const checkedOverlayFiles = new Set();
  for (const { doc, file, label } of scripts) {
    if (checkedOverlayFiles.has(file)) {
      continue;
    }
    checkedOverlayFiles.add(file);
    if (!isRecord(doc.script)) {
      continue;
    }
    forEachRecord(doc.script.record_overlays, '/script/record_overlays', (overlay, path) => {
      if (typeof overlay.target_ref !== 'string') {
        return;
      }
      if (TRANSITION_ID_PATTERN.test(overlay.target_ref)) {
        add(file, label, path);
      }
    });
  }
  forEachRecord(variants.doc?.variants, '/variants', (variant, path) => {
    if (Object.hasOwn(variant, 'choice_assessments')) {
      add(variants.file, 'delivery.variants', `${path}/choice_assessments`);
    }
  });
  return findings;
}

/**
 * @param {unknown} release
 * @param {readonly { label: string, status: string, content?: unknown, location: { file: string } }[]} schemaPointers
 * @param {{ stageSupported: boolean, minimumRelease: string, pointers: readonly { label: string, status: string }[] }} policy
 */
export function collectStageAnnotationFindingsForSource(release, schemaPointers, policy) {
  const loaded = schemaPointers.filter(pointer => pointer.status === 'loaded');
  const scripts = [];
  for (const pointer of loaded) {
    if (pointer.label !== 'delivery.script') {
      if (!pointer.label.startsWith('delivery.scripts[')) {
        continue;
      }
    }
    const { content, label, location } = pointer;
    if (!isRecord(content)) {
      continue;
    }
    const voice = isRecord(content.voice) ? content.voice : undefined;
    scripts.push({
      file: location.file, label, doc: content,
      language: typeof voice?.language === 'string' ? voice.language : undefined,
    });
  }

  /** @param {string} label */
  function authored(label) {
    const pointer = loaded.find(entry => entry.label === label);
    return {
      file: pointer?.location.file ?? label,
      doc: isRecord(pointer?.content) ? pointer.content : undefined,
    };
  }

  const storyworld = authored('knowledge.storyworld');
  const scenes = authored('orchestration.scenes');
  const variants = authored('delivery.variants');
  return [
    ...collectStageInteractionReleaseFindings(release, scripts, storyworld.doc, storyworld.file, policy),
    ...collectChoiceAssessmentReleaseFindings(release, scenes, scripts, variants, policy),
    ...collectStageAnnotationFindings(release, scripts, authored('orchestration.screenplay'),
      storyworld, variants, policy),
    ...resolveEffectiveStageDeliveries(release, schemaPointers, { pointerStatuses: policy.pointers }).findings,
  ];
}
