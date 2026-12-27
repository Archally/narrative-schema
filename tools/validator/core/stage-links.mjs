// SPDX-License-Identifier: Apache-2.0
// @ts-check

import { buildNarrativePrefixIdPattern } from './id-format.mjs';
import { isRecord, visitScreenplayBlocks } from './screenplay-blocks.mjs';

/** @typedef {Record<string, unknown>} Row */
/** @typedef {{ file: string, path: string }} Location */
/** @typedef {{ id: string, entityType: string, data: Row, parentId?: string, language?: string }} Entity */
/** @typedef {{ role: string, label: string, status: string, content: unknown, location: Location }} Pointer */
/** @typedef {{ scene: string, kind: unknown }} Block */
/** @typedef {{ pointer: Pointer, path: string, language?: string, delivery_id?: string, castTrackId?: string }} Site */
/** @typedef {'character' | 'line' | 'story_event' | 'screenplay_block'} TargetType */
/**
 * @typedef {{
 *   sourceId: string | null, targetId: string, targetEntityType: TargetType,
 *   relationType: string, field: string, plane: 'orchestration' | 'delivery',
 *   pointerLabel: string, location: Location, language?: string, delivery_id?: string,
 *   sourceSceneId?: string, castTrackId?: string, resolved: boolean, ambiguous: boolean
 * }} StageReference
 * @typedef {{
 *   code: string, layer: 'structure' | 'reference', severity: 'error' | 'warning',
 *   section: 'cross' | 'warnings', file: string, path: string, pointerLabel: string,
 *   message: string, language?: string, delivery_id?: string, missingTargetId?: string
 * }} StageLinkFinding
 */

const LOCALIZED_INTERACTION_FIELDS = new Set(['prompt', 'direction', 'expected_answer', 'fallback']);
const STAGE_REFERENCE_TYPES = new Set(['character', 'line', 'story_event']);
const ID_PATTERNS = {
  story_event: /^EVT[0-9]{3}$/u,
  character: /^CHR[0-9]{3}$/u,
  line: /^LN[0-9]{3}$/u,
  screenplay_block: buildNarrativePrefixIdPattern('SB'),
};

/** @param {unknown} value @param {(row: Row, index: number) => void} visit */
function eachRow(value, visit) {
  if (!Array.isArray(value)) {
    return;
  }
  value.forEach((row, index) => {
    if (isRecord(row)) {
      visit(row, index);
    }
  });
}

/** @param {Row} row */
export function instructionSource(row) {
  if (Object.hasOwn(row, 'prompt')) {
    return 'prompt';
  }
  if (Object.hasOwn(row, 'direction')) {
    return 'direction';
  }
  return 'anchor';
}

/** @param {unknown} value @returns {unknown} */
function orderedKeys(value) {
  if (Array.isArray(value)) {
    return value.map(orderedKeys);
  }
  if (isRecord(value)) {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, orderedKeys(value[key])]));
  }
  return value;
}

/** @param {Row} row */
function interactionMetadata(row) {
  return JSON.stringify(orderedKeys(Object.fromEntries(
    Object.entries(row).filter(([field]) => !LOCALIZED_INTERACTION_FIELDS.has(field)),
  )));
}

/** @param {string} language @param {string} spelling */
function foldedName(language, spelling) {
  try {
    return spelling.toLocaleLowerCase(language);
  } catch (error) {
    // The schema carries the authored language as a string, including unrecognized tags.
    if (!(error instanceof RangeError)) {
      throw error;
    }
    return spelling.toLowerCase();
  }
}

/**
 * Read authored B-E edges and check what can be determined from authored records.
 * Per-visit activation, edit ownership, and translation coverage use the effective resolver.
 * @param {{ root: Row, pointers: readonly Pointer[] }} source
 * @param {readonly Entity[]} entities
 * @returns {{ references: StageReference[], findings: StageLinkFinding[] }}
 */
export function collectStageLinks(source, entities) {
  /** @type {StageReference[]} */
  const references = [];
  /** @type {StageLinkFinding[]} */
  const findings = [];
  /** @type {Map<string, Entity[]>} */
  const targets = new Map();
  /** @type {Map<string, Block[]>} */
  const blocks = new Map();
  /** @type {Map<string, { scene: string, row: Row, languages: Set<string>, firstLanguage: string }>} */
  const interactions = new Map();

  for (const entity of entities) {
    if (!STAGE_REFERENCE_TYPES.has(entity.entityType)) {
      continue;
    }
    const key = `${entity.entityType}:${entity.id}`;
    const matches = targets.get(key) ?? [];
    matches.push(entity);
    targets.set(key, matches);
  }

  /** @param {Site} site @param {string} code @param {string} message
   * @param {{ layer?: StageLinkFinding['layer'], severity?: StageLinkFinding['severity'], missingTargetId?: string }} [options]
   */
  function report(site, code, message, { layer = 'structure', severity = 'error', missingTargetId } = {}) {
    const { pointer, path, language, delivery_id } = site;
    findings.push({
      code, layer, severity, section: severity === 'error' ? 'cross' : 'warnings',
      file: pointer.location.file, path, pointerLabel: pointer.label, message,
      ...(language === undefined ? {} : { language }),
      ...(delivery_id === undefined ? {} : { delivery_id }),
      ...(missingTargetId === undefined ? {} : { missingTargetId }),
    });
  }

  /**
   * @param {Site} site @param {string | null} sourceId @param {unknown} targetId
   * @param {TargetType} targetEntityType @param {string} relationType @param {string} field
   * @param {string} [scene] @param {readonly Block[]} [localBlocks]
   */
  function link(site, sourceId, targetId, targetEntityType, relationType, field, scene, localBlocks) {
    if (typeof targetId !== 'string') {
      return undefined;
    }
    if (!ID_PATTERNS[targetEntityType].test(targetId)) {
      return undefined;
    }
    const { pointer, path, language, delivery_id, castTrackId } = site;
    const matches = targets.get(`${targetEntityType}:${targetId}`) ?? [];
    const ambiguous = matches.length > 1;
    const resolved = localBlocks ? localBlocks.length > 0 : matches.length === 1;
    references.push({
      sourceId, targetId, targetEntityType, relationType, field, pointerLabel: pointer.label,
      plane: pointer.role === 'screenplay' ? 'orchestration' : 'delivery',
      location: { file: pointer.location.file, path: path.slice(1).replace(/\/(\d+)/gu, '[$1]').replaceAll('/', '.') },
      ...(language === undefined ? {} : { language }),
      ...(delivery_id === undefined ? {} : { delivery_id }),
      ...(scene === undefined ? {} : { sourceSceneId: scene }),
      ...(castTrackId === undefined ? {} : { castTrackId }),
      resolved, ambiguous,
    });
    if (resolved) {
      return matches[0];
    }
    if (targetEntityType === 'screenplay_block') {
      // The anchor check below distinguishes foreign ownership from missing declarations.
      return undefined;
    }
    report(site, 'stage_reference_unresolved',
      `${field} requires a unique ${targetEntityType.replaceAll('_', ' ')}; '${targetId}' ${ambiguous ? 'is ambiguous' : 'was not found'}`,
      { layer: 'reference', missingTargetId: ambiguous ? undefined : targetId });
    return undefined;
  }

  /** @param {Row} row @param {Site} site @param {string} scene */
  function readBlock(row, site, scene) {
    if (typeof row.id !== 'string') {
      return;
    }
    const declarations = blocks.get(row.id) ?? [];
    declarations.push({ scene, kind: row.kind });
    blocks.set(row.id, declarations);
    const { id } = row;
    if (Array.isArray(row.speaker_refs)) {
      row.speaker_refs.forEach((target, index) => link(
        { ...site, path: `${site.path}/speaker_refs/${index}` },
        id, target, 'character', 'spoken_by_character', 'speaker_refs', scene,
      ));
    }
    if (site.pointer.role === 'variants') {
      link({ ...site, path: `${site.path}/speaker_ref` },
        id, row.speaker_ref, 'character', 'spoken_by_character', 'speaker_ref', scene);
      const lineSite = { ...site, path: `${site.path}/line_ref` };
      const line = link(lineSite, id, row.line_ref, 'line', 'prints_line', 'line_ref', scene);
      const lineScene = line?.data.scene_ref;
      const foreignLine = typeof lineScene === 'string' && lineScene !== scene;
      if (foreignLine) {
        report(lineSite, 'screenplay_line_in_other_scene',
          `Replacement speech ${id} in ${scene} names line ${row.line_ref} in ${lineScene}`, { layer: 'reference' });
      }
    }
    if (isRecord(row.stage_cue)) {
      link({ ...site, path: `${site.path}/stage_cue/started_by_ref` },
        id, row.stage_cue.started_by_ref, 'character', 'stage_cue_started_by', 'stage_cue.started_by_ref', scene);
    }
  }

  /** @param {Row} row @param {Site} site @param {string} scene */
  function checkAnchor(row, site, scene) {
    const blockRef = row.block_ref;
    if (typeof blockRef !== 'string') {
      return;
    }
    if (!ID_PATTERNS.screenplay_block.test(blockRef)) {
      return;
    }
    const declarations = blocks.get(blockRef) ?? [];
    const localBlocks = declarations.filter(block => block.scene === scene);
    const sourceId = typeof row.id === 'string' ? row.id : scene;
    link(site, sourceId, blockRef, 'screenplay_block', 'interaction_anchored_at', 'block_ref', scene, localBlocks);
    if (localBlocks.length === 0) {
      if (declarations.length > 0) {
        report(site, 'interaction_anchor_foreign_scene', `Block ${blockRef} belongs to another scene; expected ${scene}`, { layer: 'reference' });
      } else {
        report(site, 'stage_reference_unresolved', `Block ${blockRef} was not found in scene ${scene}`, { layer: 'reference', missingTargetId: blockRef });
      }
      return;
    }
    const instruction = instructionSource(row);
    if (instruction === 'direction') {
      if (localBlocks.every(block => block.kind !== 'action')) {
        report(site, 'interaction_direction_needs_action', `A direction in ${scene} needs an action anchor; ${blockRef} is not an action`);
      }
      return;
    }
    if (instruction === 'prompt') {
      const hasPositionAnchor = localBlocks.some(block => block.kind === 'action' || block.kind === 'speech');
      if (!hasPositionAnchor) {
        report(site, 'interaction_prompt_needs_action_or_speech',
          `Use an action or speech block to anchor the spoken prompt in ${scene}. The current anchor is ${blockRef}.`);
      }
      return;
    }
    if (instruction === 'anchor') {
      if (localBlocks.every(block => block.kind !== 'speech')) {
        report(site, 'interaction_anchor_needs_speech', `An interaction with only an anchor needs speech words; ${blockRef} is not speech`);
      }
    }
  }

  /** @param {Row} row @param {Site} site @param {string} scene */
  function checkInteraction(row, site, scene) {
    const { id, causes_event_refs: causedEvents } = row;
    const sourceId = typeof id === 'string' && /^INT[0-9]{3}$/u.test(id) ? id : null;
    if (sourceId !== null) {
      const first = interactions.get(sourceId);
      const language = site.language ?? '';
      if (!first) {
        interactions.set(sourceId, { scene, row, languages: new Set([language]), firstLanguage: language });
      } else if (first.languages.has(language)) {
        report({ ...site, path: `${site.path}/id` }, 'interaction_duplicate_id', `Interaction ${sourceId} is already declared in this language`);
      } else if (scene !== first.scene) {
        report({ ...site, path: `${site.path}/id` }, 'interaction_owner_mismatch', `Interaction ${sourceId} belongs to ${first.scene}, not ${scene}`);
      } else if (instructionSource(row) !== instructionSource(first.row)) {
        report(site, 'interaction_locale_source_mismatch', `Interaction ${sourceId} uses a different instruction source across languages`);
      } else if (interactionMetadata(row) !== interactionMetadata(first.row)) {
        report(site, 'interaction_locale_metadata_mismatch', `Interaction ${sourceId} has different non-localized fields across languages`);
      } else if (Object.hasOwn(row, 'expected_answer') !== Object.hasOwn(first.row, 'expected_answer')) {
        const firstLanguage = first.firstLanguage || 'one language';
        const secondLanguage = language || 'another language';
        const hasFirst = Object.hasOwn(first.row, 'expected_answer');
        const withAnswer = hasFirst ? firstLanguage : secondLanguage;
        const withoutAnswer = hasFirst ? secondLanguage : firstLanguage;
        report(
          site,
          'interaction_expected_answer_locale_mismatch',
          `Interaction ${sourceId} expects an answer in ${withAnswer} but not in ${withoutAnswer}`,
        );
      }
      first?.languages.add(language);
    }

    // Retain authored references for diagnostics even when there is no valid source entity.
    if (Array.isArray(causedEvents)) {
      causedEvents.forEach((target, index) => {
        const edgeSite = { ...site, path: `${site.path}/causes_event_refs/${index}` };
        const event = link(edgeSite, sourceId, target, 'story_event', 'interaction_causes_event', 'causes_event_refs', scene);
        if (!event) {
          return;
        }
        if (event.data.occurs_in !== scene) {
          report(edgeSite, 'interaction_event_outside_scene', `Event ${event.id} must be told in the interaction's scene ${scene}`, { layer: 'reference' });
        }
      });
    }

    if (Object.hasOwn(row, 'direction')) {
      if (Object.hasOwn(row, 'prompt')) {
        report(site, 'interaction_source_ambiguous', 'An interaction with a direction cannot also supply a prompt');
        return;
      }
      if (!Object.hasOwn(row, 'block_ref')) {
        report({ ...site, path: `${site.path}/direction` }, 'interaction_direction_unanchored', 'An interaction direction requires a block anchor');
        return;
      }
    }
    checkAnchor(row, { ...site, path: `${site.path}/block_ref` }, scene);
  }

  const loaded = source.pointers.filter(pointer => pointer.status === 'loaded');
  for (const pointer of loaded) {
    if (!isRecord(pointer.content)) {
      continue;
    }
    if (pointer.role === 'screenplay') {
      visitScreenplayBlocks(pointer.content, (block, path, { row: scene }) => {
        if (typeof scene.scene_ref !== 'string') {
          return;
        }
        readBlock(block, { pointer, path }, scene.scene_ref);
      });
    }
    if (pointer.role === 'variants') {
      eachRow(pointer.content.variants, (variant, index) => {
        const path = `/variants/${index}`;
        const delivery_id = typeof variant.id === 'string' ? variant.id : undefined;
        const language = typeof variant.language === 'string' ? variant.language : undefined;
        const site = { pointer, path, delivery_id, language };
        eachRow(variant.cast_tracks, (track, trackIndex) => {
          const castTrackId = typeof track.id === 'string' ? track.id : undefined;
          eachRow(track.assignments, (assignment, assignmentIndex) =>
            link({ ...site, castTrackId, path: `${path}/cast_tracks/${trackIndex}/assignments/${assignmentIndex}/character_ref` },
              delivery_id ?? null, assignment.character_ref, 'character', 'cast_track_assigns_character', 'cast_tracks.assignments.character_ref'));
        });
        if (isRecord(variant.scene_selection)) {
          eachRow(variant.scene_selection.block_edits, (edit, editIndex) => {
            if (typeof edit.scene_ref !== 'string') {
              return;
            }
            const sceneId = edit.scene_ref;
            eachRow(edit.blocks, (block, blockIndex) => readBlock(block,
              { ...site, path: `${path}/scene_selection/block_edits/${editIndex}/blocks/${blockIndex}` },
              sceneId));
          });
        }
      });
    }
  }

  const checkedScripts = new Set();
  for (const pointer of loaded) {
    if (!['script', 'scripts'].includes(pointer.role)) {
      continue;
    }
    if (checkedScripts.has(pointer.location.file)) {
      continue;
    }
    if (!isRecord(pointer.content)) {
      continue;
    }
    if (!isRecord(pointer.content.script)) {
      continue;
    }
    checkedScripts.add(pointer.location.file);
    const voice = pointer.content.voice;
    const language = isRecord(voice) && typeof voice.language === 'string' ? voice.language : undefined;
    eachRow(pointer.content.script.scenes, (scene, sceneIndex) => {
      if (typeof scene.scene_id !== 'string') {
        return;
      }
      const sceneId = scene.scene_id;
      eachRow(scene.interactive, (row, index) => checkInteraction(row,
        { pointer, path: `/script/scenes/${sceneIndex}/interactive/${index}`, language }, sceneId));
    });
    eachRow(pointer.content.script.screenplay, (words, index) => {
      const field = ['cue_as_written', 'cue_attribution'].find(key => Object.hasOwn(words, key));
      if (!field) {
        return;
      }
      const declarations = typeof words.block_ref === 'string' ? blocks.get(words.block_ref) ?? [] : [];
      if (declarations.length === 0) {
        return;
      }
      if (declarations.some(block => block.kind === 'speech')) {
        return;
      }
      report({ pointer, path: `/script/screenplay/${index}/${field}`, language },
        'screenplay_cue_attribution_needs_speech', `Cue attribution can only word a speech block; ${words.block_ref} is not speech`);
    });
  }

  checkCharacterSpellings(loaded, report);
  return { references, findings };
}

/**
 * @param {readonly Pointer[]} pointers
 * @param {(site: Site, code: string, message: string, details: { severity: 'warning' }) => void} report
 */
function checkCharacterSpellings(pointers, report) {
  for (const pointer of pointers) {
    if (pointer.role !== 'storyworld') {
      continue;
    }
    if (!isRecord(pointer.content)) {
      continue;
    }
    /** @type {Map<string, { characters: Map<string, { site: Site, text: string, label: string }>, language: string }>} */
    const spellings = new Map();
    eachRow(pointer.content.characters, (character, index) => {
      if (typeof character.id !== 'string') {
        return;
      }
      const id = character.id;
      const exactForms = new Set();
      eachRow(character.name_forms, (form, formIndex) => {
        if (typeof form.text !== 'string') {
          return;
        }
        if (typeof form.language !== 'string') {
          return;
        }
        const { text, language } = form;
        const site = { pointer, path: `/characters/${index}/name_forms/${formIndex}/text`, language };
        const label = typeof character.name === 'string' ? `${character.name} (${id})` : id;
        if (typeof form.kind === 'string') {
          const exactKey = JSON.stringify([text, language, form.kind]);
          if (exactForms.has(exactKey)) {
            report(site, 'character_name_form_repeated',
              `Character ${id} repeats the name form '${text}' in ${language}`, { severity: 'warning' });
          }
          exactForms.add(exactKey);
        }
        const key = JSON.stringify([language, foldedName(language, text)]);
        const entry = spellings.get(key) ?? { characters: new Map(), language };
        if (!entry.characters.has(id)) {
          entry.characters.set(id, { site, text, label });
        }
        spellings.set(key, entry);
      });
    });
    for (const { characters, language } of spellings.values()) {
      if (characters.size < 2) {
        continue;
      }
      const matches = [...characters.values()];
      report(matches[1].site, 'character_name_form_ambiguous',
        `Name form '${matches[1].text}' in ${language} matches characters ${matches.map(match => match.label).join(', ')}`, { severity: 'warning' });
    }
  }
}
