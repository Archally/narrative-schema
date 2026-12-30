// SPDX-License-Identifier: Apache-2.0
// @ts-check

import {
  applyStageEdits, at, indexReplacementOwners, indexStageBlocks,
  indexedRows, list, object, readStageEdits, text,
} from './stage-block-edits.mjs';
import { declaredPathVisits, orderDeliveryScenes } from './delivery-route.mjs';
import { appearanceHolds } from './route-scope.mjs';
import { resolveEffectiveSceneBudget, supportsStageAnnotations } from './stage-metadata.mjs';
import { instructionSource } from './stage-links.mjs';
import { checkEffectiveStageSequences, normalizeVisits } from './wave1-checks.mjs';

/** @typedef {import('./stage-block-edits.mjs').Row} Row */
/** @typedef {import('./stage-block-edits.mjs').Site} Site */
/** @typedef {import('./stage-block-edits.mjs').Block} Block */
/** @typedef {import('./stage-block-edits.mjs').Report} Report */
/** @typedef {ReturnType<typeof normalizeVisits>[number]} Visit */
/** @typedef {{label: string, status: string, content?: unknown, location: {file: string}}} Pointer */
/** @typedef {Pick<Pointer, 'label' | 'status'>} PointerStatus */
/** @typedef {{ row: Row | undefined, source: Site }} Document */
/** @typedef {{ row: Row, source: Site }} ScriptInteraction */
/** @typedef {Block & { words: { text: string, source: Site } | null }} EffectiveBlock */
/** @typedef {{ delivery_id?: string | null, language?: string | null, visits: readonly unknown[] }} Selection */
/** @typedef {Site & { code: string, severity: 'error' | 'warning', section: 'cross' | 'warnings',
 *   layer: 'structure' | 'reference', message: string, delivery_id?: string, language?: string,
 *   witness_visit?: number, related?: Site[] }} Finding
 */

/** @param {Pointer | undefined} pointer @param {string} label */
function authored(pointer, label) {
  return {
    row: pointer?.status === 'loaded' ? object(pointer.content) : undefined,
    source: { file: pointer?.location.file ?? label, pointerLabel: label, path: '' },
  };
}

/** @param {string} label */
function isScriptLabel(label) {
  return label === 'delivery.script' || label.startsWith('delivery.scripts[');
}

/** @param {PointerStatus} pointer */
function isUnavailable(pointer) {
  return ['missing', 'unreadable', 'parse_error'].includes(pointer.status);
}

/** @param {Document | undefined} document */
function indexScript(document) {
  const script = object(document?.row?.script);
  /** @type {Map<string, { text: string, source: Site }>} */
  const words = new Map();
  /** @type {Map<string, { text: string, source: Site }>} */
  const lines = new Map();
  /** @type {Map<string, ScriptInteraction[]>} */
  const interactions = new Map();
  if (!document) return { words, lines, interactions };
  for (const { row, index } of indexedRows(script?.screenplay)) {
    const id = text(row.block_ref);
    const value = text(row.text);
    if (!id) continue;
    if (!value) continue;
    if (words.has(id)) continue;
    words.set(id, { text: value, source: at(document.source, `/script/screenplay/${index}/text`) });
  }
  for (const { row, index } of indexedRows(script?.scenes)) {
    const scene = text(row.scene_id);
    if (!scene) continue;
    const site = at(document.source, `/script/scenes/${index}`);
    const entries = interactions.get(scene) ?? [];
    for (const { row: interaction, index: interactionIndex } of indexedRows(row.interactive)) {
      entries.push({ row: interaction, source: at(site, `/interactive/${interactionIndex}`) });
    }
    interactions.set(scene, entries);
    for (const { row: line, index: lineIndex } of indexedRows(row.lines)) {
      const id = text(line.line_ref);
      const value = text(line.text);
      if (!id) continue;
      if (!value) continue;
      if (lines.has(id)) continue;
      lines.set(id, { text: value, source: at(site, `/lines/${lineIndex}/text`) });
    }
  }
  return { words, lines, interactions };
}

/** @param {Block} block @param {Visit} visit */
function playsOn(block, visit) {
  const outsideSegments = block.segment_ref !== null && visit.played_segments?.includes(block.segment_ref) === false;
  if (outsideSegments) return false;
  const transitions = list(block.row.story_transition_refs);
  return transitions.length === 0 || transitions.includes(visit.departure);
}

/** @param {Row} block */
function speakersOf(block) {
  if (block.kind !== 'speech') return [];
  const speaker = text(block.speaker_ref);
  return speaker ? [speaker] : list(block.speaker_refs).filter(/** @returns {value is string} */ value => typeof value === 'string');
}

/** @param {Row | undefined} storyworld @param {Row | undefined} scenes */
function indexDuties(storyworld, scenes) {
  /** @type {Map<unknown, { character: string, appearance: Row }[]>} */
  const duties = new Map();
  for (const { row: character } of indexedRows(storyworld?.characters)) {
    const id = text(character.id);
    if (!id) continue;
    for (const { row: appearance } of indexedRows(character.appearances)) {
      const visibleOrHeard = [appearance.presence, ...list(appearance.presence_sequence)]
        .some(value => value === 'on_screen' || value === 'heard');
      if (!visibleOrHeard) continue;
      const entries = duties.get(appearance.scene) ?? [];
      entries.push({ character: id, appearance });
      duties.set(appearance.scene, entries);
    }
  }
  for (const { row: scene } of indexedRows(scenes?.scenes)) {
    const sceneId = text(scene.id);
    if (!sceneId) continue;
    for (const { row: appearance } of indexedRows(scene.appearances)) {
      const charId = text(appearance.character_ref);
      if (!charId) continue;
      const values = Array.isArray(appearance.presence) ? appearance.presence : [appearance.presence];
      if (!values.some(value => value === 'on_screen' || value === 'heard')) continue;
      const entries = duties.get(sceneId) ?? [];
      entries.push({ character: charId, appearance });
      duties.set(sceneId, entries);
    }
  }
  return duties;
}

/** @param {Row | undefined} variant @param {Site} source @param {Set<string>} active @param {Visit} visit @param {Report} issue */
function checkCastTracks(variant, source, active, visit, issue) {
  for (const { row: track, index } of indexedRows(variant?.cast_tracks)) {
    const assigned = [...new Set(indexedRows(track.assignments).flatMap(({ row }) => {
      const id = text(row.character_ref);
      return id && active.has(id) ? [id] : [];
    }))];
    for (const [position, character] of assigned.entries()) {
      for (const other of assigned.slice(position + 1)) {
        issue('cast_track_duties_may_overlap', at(source, `/cast_tracks/${index}`),
          `Cast track ${track.id}: duties for ${character} and ${other} may overlap on visit ${visit.visitNumber} (${visit.scene_id})`,
          { severity: 'warning', visit: visit.visitNumber });
      }
    }
  }
}

/**
 * Use the same signed release gate for validation and downstream projections. The optional
 * selections supply visits from another reader, including repeated or partially played visits.
 * An omitted delivery id in an explicit selection denotes an unedited base reading.
 * An explicit language selects the script independently of the delivery's default language.
 * Partial validation supplies full read statuses alongside filtered schema-backed content.
 * @param {unknown} release
 * @param {readonly Pointer[]} pointers
 * @param {{ selections?: readonly Selection[], pointerStatuses?: readonly PointerStatus[] }} [options]
 */
export function resolveEffectiveStageDeliveries(release, pointers, options = {}) {
  /** @type {Finding[]} */
  const findings = [];
  const unavailable = { findings, deliveries: [], replacementOwners: new Map() };
  if (!supportsStageAnnotations(release)) return unavailable;
  const unavailableLabels = new Set((options.pointerStatuses ?? pointers)
    .filter(isUnavailable).map(pointer => pointer.label));
  if (unavailableLabels.has('orchestration.screenplay')) return unavailable;
  const choosingDeliveries = options.selections === undefined;
  if (choosingDeliveries) {
    if (unavailableLabels.has('delivery.variants')) return unavailable;
  }

  const document = (/** @type {string} */ label) => authored(pointers.find(pointer => pointer.label === label), label);
  const screenplay = document('orchestration.screenplay');
  const scenes = document('orchestration.scenes');
  const variants = document('delivery.variants');
  const storyworld = document('knowledge.storyworld');
  const base = indexStageBlocks(screenplay.row, screenplay.source);
  const sceneRows = new Map(indexedRows(scenes.row?.scenes).map(({ row }) => [row.id, row]));
  const events = new Map(indexedRows(storyworld.row?.story_events).map(({ row }) => [row.id, row]));
  const duties = indexDuties(storyworld.row, scenes.row);
  const scriptPointers = pointers.filter(pointer => isScriptLabel(pointer.label));
  const hasUnavailableScript = [...unavailableLabels].some(isScriptLabel);
  /** @type {Map<string | null, Document>} */
  const scripts = new Map();
  for (const pointer of scriptPointers) {
    const doc = authored(pointer, pointer.label);
    const language = text(object(doc.row?.voice)?.language);
    if (!language) continue;
    if (scripts.has(language)) continue;
    scripts.set(language, doc);
  }

  const variantRows = indexedRows(variants.row?.variants).map(({ row, index }) => {
    const source = at(variants.source, `/variants/${index}`);
    return { row, source, edits: readStageEdits(row, source) };
  });
  const forDelivery = (/** @type {string | null} */ id, /** @type {string | null} */ language) =>
    /** @type {Report} */ ((code, site, message, details = {}) => {
      const severity = details.severity ?? 'error';
      findings.push({
        ...site, layer: details.layer ?? 'structure', code, severity, message,
        section: severity === 'warning' ? 'warnings' : 'cross',
        ...(id ? { delivery_id: id } : {}),
        ...(language ? { language } : {}),
        ...(details.visit === undefined ? {} : { witness_visit: details.visit }),
        ...(details.related?.length ? { related: details.related } : {}),
      });
    });
  const replacements = indexReplacementOwners(base, variantRows, row => forDelivery(text(row.id), text(row.language)));
  const linearVisits = (/** @type {readonly unknown[]} */ ids) => ids.map(scene_id => ({ scene_id }));
  const sceneOrder = orderDeliveryScenes([...sceneRows.values()]);
  const mainPath = text(object(scenes.row?.graph)?.main_path);
  const baseVisits = (mainPath ? declaredPathVisits(scenes.row, mainPath, { screenplay: screenplay.row, includeSegments: true }) : null)
    ?? linearVisits(sceneOrder.length ? sceneOrder : [...base.scenes.keys()]);
  const selections = options.selections ?? (variantRows.length > 0
    ? variantRows.flatMap(({ row }) => {
      const path = text(row.path_ref);
      const visits = path ? declaredPathVisits(scenes.row, path, { screenplay: screenplay.row, includeSegments: true })
        : linearVisits(list(object(row.scene_selection)?.scene_ids));
      return visits ? [{ delivery_id: text(row.id), language: text(row.language), visits }] : [];
    })
    : (scripts.size > 0 ? [...scripts.keys()] : [null]).map(language => ({ delivery_id: null, language, visits: baseVisits })));

  const deliveries = selections.map(selection => {
    const variant = variantRows.find(({ row }) => row.id === selection.delivery_id);
    const id = text(variant?.row.id);
    const language = selection.language === undefined ? text(variant?.row.language) : selection.language;
    const issue = forDelivery(id, language);
    const visits = normalizeVisits(selection.visits);
    const selectedScenes = new Set(visits.map(visit => visit.scene_id));
    const script = indexScript(scripts.get(language));
    const scriptUnavailable = hasUnavailableScript && !scripts.has(language);
    /** @type {Map<string, import('./stage-block-edits.mjs').Edit[]>} */
    const editsByScene = new Map();
    for (const edit of variant?.edits ?? []) {
      const scene = text(edit.row.scene_ref);
      if (!scene) continue;
      const bypassed = variant?.row.path_ref && sceneRows.has(scene);
      const foreign = !selectedScenes.has(scene) && !bypassed;
      if (foreign) {
        issue('block_edit_foreign_target', at(edit.source, '/scene_ref'), `The cut does not select scene ${scene}`,
          { layer: 'reference' });
        continue;
      }
      const edits = editsByScene.get(scene) ?? [];
      edits.push(edit);
      editsByScene.set(scene, edits);
    }
    const edited = new Map([...editsByScene].map(([scene, edits]) => {
      const count = findings.length;
      const result = applyStageEdits(base.scenes.get(scene) ?? [], edits, base, replacements, issue);
      const bypassedEdit = !selectedScenes.has(scene) && findings.length === count;
      if (bypassedEdit) {
        for (const edit of new Set(result.removed.values())) {
          issue('block_edit_unvisited', edit.source, `Path ${variant?.row.path_ref} does not visit edited scene ${scene}`, { severity: 'warning' });
        }
      }
      return [scene, result];
    }));
    const overrides = new Map(indexedRows(object(variant?.row.scene_selection)?.overrides).map(({ row }) => [row.scene_ref, row]));
    const effectiveVisits = visits.map(visit => {
      const original = base.scenes.get(visit.scene_id) ?? [];
      const resolved = edited.get(visit.scene_id);
      const blocks = (resolved?.blocks ?? original)
        .filter(block => playsOn(block, visit))
        .map(block => ({
          ...block,
          speakers: speakersOf(block.row),
          words: (block.row.kind === 'speech' && text(block.row.line_ref)
            ? script.lines.get(String(block.row.line_ref)) : script.words.get(block.id)) ?? null,
        }));
      checkEffectiveWords(blocks, script, language, visit.visitNumber, scriptUnavailable, issue);
      const active = new Set(blocks.flatMap(block => block.speakers));
      for (const { character, appearance } of duties.get(visit.scene_id) ?? []) {
        if (appearanceHolds(appearance, visit.arrival, visit.departure)) active.add(character);
      }
      if (variant) checkCastTracks(variant.row, variant.source, active, visit, issue);

      return {
        ...visit, blocks,
        ...resolveVisitInteractions(script.interactions.get(visit.scene_id) ?? [], {
          blocks, original, removed: resolved?.removed, replacementOwners: replacements.owners,
          variant: variant?.row, language, visit, events, issue,
        }),
        budget: resolveEffectiveSceneBudget(sceneRows.get(visit.scene_id), overrides.get(visit.scene_id)),
      };
    });

    const validateVisitCues = variant !== undefined || options.selections !== undefined;
    if (validateVisitCues) {
      checkCueNumbers(effectiveVisits, issue);
    }
    const invalidEdit = variant?.edits.some(edit => replacements.invalidEdits.has(edit));
    return {
      delivery_id: id, language, source: variant?.source ?? null,
      sequence_group: text(variant?.row.sequence_group), visits: effectiveVisits,
      valid_edit_sequence: !invalidEdit && !findings.some(finding => finding.delivery_id === id && finding.code.startsWith('block_edit_') && finding.severity === 'error'),
    };
  });

  const validateAuthoredCues = variantRows.length === 0 && choosingDeliveries;
  if (validateAuthoredCues) {
    checkCueNumbers([{ blocks: [...base.blocks.values()] }], forDelivery(null, null));
  }
  if (choosingDeliveries) {
    for (const { delivery, first } of checkEffectiveStageSequences(deliveries)) {
      if (!delivery.source) continue;
      const issue = forDelivery(delivery.delivery_id, delivery.language);
      issue('variant_effective_sequence_mismatch', at(delivery.source, '/sequence_group'),
        `Variants ${first.delivery_id} and ${delivery.delivery_id} in sequence group ${delivery.sequence_group} play different blocks`,
        { related: first.source ? [at(first.source, '/sequence_group')] : [] });
    }
  }
  const replacementOwners = new Map([...replacements.owners].map(([id, owners]) => [id, owners.map(({ variant, scene, block }) => ({
    delivery_id: text(variant.id), language: text(variant.language), scene_id: scene, block,
  }))]));
  return { findings, deliveries, replacementOwners };
}

/**
 * Resolve the interaction order and wording from the same blocks the visit plays.
 * @param {readonly ScriptInteraction[]} interactionRows
 * @param {{ blocks: readonly EffectiveBlock[], original: readonly Block[], visit: Visit,
 *   removed?: ReturnType<typeof applyStageEdits>['removed'],
 *   replacementOwners: ReturnType<typeof indexReplacementOwners>['owners'],
 *   variant?: Row, language: string | null, events: ReadonlyMap<unknown, Row>, issue: Report }} context
 */
function resolveVisitInteractions(interactionRows, context) {
  const { blocks, original, removed, replacementOwners, variant, language, visit, events, issue } = context;
  const positions = new Map(blocks.map((block, index) => [block.id, index]));
  const interactions = interactionRows.flatMap(({ row, source }) => {
    const anchor = text(row.block_ref);
    const kind = instructionSource(row);
    const position = anchor ? positions.get(anchor) : undefined;
    const unavailableAnchor = position === undefined ? anchor : null;
    if (unavailableAnchor) {
      const prior = original.find(block => block.id === unavailableAnchor);
      const edit = removed?.get(unavailableAnchor);
      const dropped = prior && edit && playsOn(prior, visit) ? { prior, edit } : null;
      if (dropped) {
        issue('interaction_anchor_dropped', at(source, '/block_ref'),
          `Interaction ${row.id ?? ''} anchors at ${anchor}, removed by this cut`,
          { layer: 'reference', visit: visit.visitNumber, related: [dropped.edit.source, dropped.prior.source] });
      }
      if (!prior) {
        const owners = replacementOwners.get(unavailableAnchor)?.filter(owner => owner.scene === visit.scene_id);
        const first = owners?.[0];
        const foreignOwner = owners?.some(owner => owner.variant === variant) ? undefined : first;
        if (foreignOwner) {
          issue('interaction_anchor_unavailable', at(source, '/block_ref'),
            `Interaction ${row.id ?? ''} anchors at replacement ${anchor}, which this cut does not own`,
            { layer: 'reference', visit: visit.visitNumber, related: [foreignOwner.block.source] });
        }
      }
      return [];
    }
    const anchorBlock = position === undefined ? undefined : blocks[position];
    const speechAnchor = kind === 'anchor' && anchorBlock?.row.kind === 'speech' ? anchorBlock : undefined;
    const speechWords = speechAnchor?.words;
    const unwordedSpeech = speechWords ? undefined : speechAnchor;
    if (unwordedSpeech) {
      issue('interaction_anchor_words_missing', source,
        `Interaction ${row.id ?? ''} needs ${language ?? 'selected-language'} speech words for ${anchor}`,
        { visit: visit.visitNumber, related: [unwordedSpeech.source] });
    }
    const causes_event_refs = list(row.causes_event_refs).filter(/** @returns {ref is string} */ ref => {
      if (typeof ref !== 'string') return false;
      const event = events.get(ref);
      if (!event) return false;
      if (event.occurs_in !== visit.scene_id) return false;
      const transitions = list(event.on_transitions);
      return transitions.length === 0 || transitions.includes(visit.arrival) || transitions.includes(visit.departure);
    });
    return [{
      row, source, position, instruction_kind: kind,
      prompt: kind === 'prompt' ? text(row.prompt) : kind === 'anchor' ? speechWords?.text ?? null : null,
      direction: kind === 'direction' ? text(row.direction) : null,
      words_source: kind === 'anchor' ? speechWords?.source ?? null : null,
      causes_event_refs,
    }];
  });
  return {
    scene_interactions: interactions.filter(interaction => interaction.position === undefined),
    anchored_interactions: interactions.filter(interaction => interaction.position !== undefined)
      .sort((left, right) => (left.position ?? 0) - (right.position ?? 0)),
  };
}

/**
 * Apply the standard screenplay line and wording rules to replacement blocks
 * in the selected script. The untouched base keeps its existing validator.
 * @param {readonly EffectiveBlock[]} blocks
 * @param {ReturnType<typeof indexScript>} script
 * @param {string | null} language
 * @param {number} visit
 * @param {boolean} scriptUnavailable
 * @param {Report} issue
 */
function checkEffectiveWords(blocks, script, language, visit, scriptUnavailable, issue) {
  /** @type {Map<string, Block>} */
  const lines = new Map();
  for (const block of blocks) {
    const line = block.row.kind === 'speech' ? text(block.row.line_ref) : null;
    if (line) {
      const first = lines.get(line);
      const competing = block.edit || first?.edit ? first : undefined;
      if (competing) {
        issue('screenplay_line_named_twice', at(block.source, '/line_ref'),
          `Line ${line} is already printed by ${competing.id} in this visit`,
          { visit, related: [at(competing.source, '/line_ref')] });
      }
      if (!first) lines.set(line, block);
    }
    if (!block.edit) continue;
    if (scriptUnavailable) continue;
    const competingWords = line ? script.words.get(block.id) : undefined;
    if (competingWords) {
      issue('screenplay_block_two_word_sources', competingWords.source,
        `Replacement block ${block.id} prints line ${line}; word the line and remove this entry`,
        { visit, related: [at(block.source, '/line_ref')] });
    }
    // A heading takes its words from its setting.
    if (!block.words && block.row.kind !== 'heading') {
      issue('screenplay_block_without_words', block.source,
        `Replacement block ${block.id} has no words in ${language ?? 'the selected language'}`,
        { visit, related: [block.edit] });
    }
  }
}

/** @param {readonly { blocks: readonly Block[], visitNumber?: number }[]} visits @param {Report} issue */
function checkCueNumbers(visits, issue) {
  /** @type {Map<string, Block>} */
  const numbers = new Map();
  const identities = new Set();
  for (const visit of visits) {
    for (const block of visit.blocks) {
      const number = text(object(block.row.stage_cue)?.number);
      if (block.row.kind !== 'action') continue;
      if (!number) continue;
      if (identities.has(block.id)) continue;
      identities.add(block.id);
      const first = numbers.get(number);
      const site = at(block.source, '/stage_cue/number');
      if (first) {
        issue('stage_cue_number_duplicate', site,
          `Cue number ${number} on ${block.id} is already used by ${first.id}`,
          { visit: visit.visitNumber, related: [at(first.source, '/stage_cue/number')] });
      } else {
        numbers.set(number, block);
      }
    }
  }
}
