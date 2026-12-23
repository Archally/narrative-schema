// SPDX-License-Identifier: Apache-2.0
// @ts-check

import { checkGraphSegmentAnchor } from './graph-pictures.mjs';
import { checkThemeEventPair } from './story-release.mjs';

/**
 * @typedef {Record<string, unknown>} Row
 * @typedef {{code: string, severity: string, layer: string, path: string, file: string,
 *   pointerLabel?: string, section: string, message: string, reason?: string}} Finding
 * @typedef {(code: string, path: string, message: string, reason?: string) => void} Issue
 */

/** @param {unknown} value @returns {Row | undefined} */
function asRow(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? /** @type {Row} */ (value) : undefined;
}

/** @param {unknown} value */
function indexedRows(value) {
  return (Array.isArray(value) ? value : []).flatMap((entry, index) => {
    const row = asRow(entry);
    return row ? [{ row, index }] : [];
  });
}

const EVENT_ID = /^EVT[0-9]{3}$/;
const TRANSITION_ID = /^TR[0-9]{3}$/;
const THEME_ID = /^THM[0-9]{3}$/;
const STORY_LABEL = 'knowledge.storyworld';
const SCENES_LABEL = 'orchestration.scenes';
const SCREENPLAY_LABEL = 'orchestration.screenplay';

/**
 * Keep opted-in shapes fatal in compatibility mode.
 * @param {string | undefined} label
 * @param {string} path
 * @param {Row} [story]
 */
export function isWave4SchemaPath(label, path, story) {
  switch (label) {
    case STORY_LABEL: {
      const prerequisites = /^\/story_events\/(\d+)\/requires_events(?:\/|$)/.exec(path);
      const events = story?.['story_events'];
      if (prerequisites && Array.isArray(events)) {
        return asRow(events[Number(prerequisites[1])])?.['causal_expectation'] === 'prerequisite_expected';
      }
      return /^\/(?:thematic_throughlines|character_relations\/\d+\/on_transitions|story_events\/\d+\/causal_expectation)(?:\/|$)/.test(path);
    }
    case SCENES_LABEL:
      return /^\/(?:graph\/transitions\/\d+\/consequence_event_refs|(?:scenes|plot_threads)\/\d+\/theme_refs)(?:\/|$)/.test(path);
    case 'knowledge.claims':
      return /^\/claims\/\d+\/theme_refs(?:\/|$)/.test(path);
    default:
      return false;
  }
}

/** @param {unknown} value */
function uniqueRowsById(value) {
  const unique = new Map();
  const seen = new Set();
  for (const { row } of indexedRows(value)) {
    const id = row['id'];
    if (typeof id !== 'string') continue;
    if (seen.has(id)) {
      unique.delete(id);
    } else {
      unique.set(id, row);
    }
    seen.add(id);
  }
  return unique;
}

/**
 * @param {Row} row @param {string} path @param {Row | undefined} graph
 * @param {ReadonlyMap<string, Row>} transitions @param {Issue} issue
 */
function checkRelationScope(row, path, graph, transitions, issue) {
  const refs = row['on_transitions'];
  if (!Array.isArray(refs)) return;
  const anchor = row['shifts_in_scene_ref'];
  if (typeof anchor !== 'string') {
    issue('relation_shift_requires_scene', path, 'A scoped relationship shift requires shifts_in_scene_ref.');
  }
  if (!graph) {
    issue('relation_shift_requires_graph', path, 'A scoped relationship shift requires a branching graph.');
    return;
  }
  refs.forEach((ref, index) => {
    if (typeof ref !== 'string' || !TRANSITION_ID.test(ref)) return;
    const edge = transitions.get(ref);
    const item = `${path}[${index}]`;
    if (!edge) {
      issue('relation_shift_transition_unresolved', item, `Relationship shift transition '${ref}' must resolve uniquely.`);
    } else if (typeof anchor === 'string' && edge['from'] !== anchor && edge['to'] !== anchor) {
      issue('relation_shift_transition_not_incident', item, `Transition '${ref}' neither enters nor leaves '${anchor}'.`);
    }
  });
}

/**
 * @param {Row} row @param {string} path
 * @param {ReadonlyMap<string, Row>} transitions @param {ReadonlyMap<string, Row>} events @param {Issue} issue
 */
function checkThemeEvidence(row, path, transitions, events, issue) {
  for (const { row: pair, index } of indexedRows(row['realizations'])) {
    const base = `${path}.realizations[${index}]`;
    const choice = pair['choice_transition_ref'];
    const consequence = pair['consequence_event_ref'];
    if (typeof choice !== 'string' || !TRANSITION_ID.test(choice)) continue;
    if (typeof consequence !== 'string' || !EVENT_ID.test(consequence)) continue;
    const transition = transitions.get(choice);
    const event = events.get(consequence);
    if (!transition) {
      issue('theme_realization_choice_unresolved', `${base}.choice_transition_ref`, `Theme choice '${choice}' must resolve uniquely.`);
    }
    if (!event) {
      issue('theme_realization_event_unresolved', `${base}.consequence_event_ref`, `Theme event '${consequence}' must resolve uniquely.`);
    }
    if (!transition || !event) continue;
    if (transition['kind'] !== 'choice') {
      issue('theme_realization_requires_choice', `${base}.choice_transition_ref`, `Theme transition '${choice}' must be a choice.`);
      continue;
    }
    const refs = transition['consequence_event_refs'];
    if (!Array.isArray(refs) || !refs.includes(consequence)) {
      issue('theme_realization_not_attributed', `${base}.consequence_event_ref`, `Choice '${choice}' does not attribute event '${consequence}'.`);
    }
  }
}

/** @param {Finding} finding */
function proofContextFailure(finding) {
  const { severity, pointerLabel, layer, path, code } = finding;
  if (severity !== 'error') return false;
  if (pointerLabel === SCENES_LABEL && layer === 'graph' && code !== 'graph_unknown_property') {
    return code === 'graph_duplicate_scene_id'
      || /^graph(?:$|\.(?:entry$|state(?:\.|$)))/.test(path)
      || /^graph\.endings(?:$|\[\d+\](?:$|\.scene_id$))/.test(path)
      || /^graph\.transitions(?:$|\[\d+\](?:$|\.(?:id|from|to|kind|from_segment|to_segment|when|effects)(?:[.\[]|$)))/.test(path);
  }
  if (pointerLabel === SCENES_LABEL && layer === 'schema') {
    // The graph checks cover structural inputs, while AJV checks the segment anchor types.
    return /^\/graph\/transitions\/\d+\/(?:from_segment|to_segment)$/.test(path);
  }
  if (pointerLabel !== SCREENPLAY_LABEL) return false;
  if (layer === 'schema') {
    return code === 'missing_model_file'
      || /^\/scenes\/\d+\/(?:scene_ref|segments\/\d+\/id)$/.test(path);
  }
  return code === 'screenplay_duplicate_scene_entry' || code === 'screenplay_duplicate_segment_id'
    || (layer === 'reference' && /^scenes\[\d+\]\.scene_ref$/.test(path));
}

/**
 * Check transition segment anchors, including when there are no attributed outcomes.
 * @param {readonly { row: Row, index: number }[]} transitions
 * @param {unknown} screenplay
 * @param {Issue} issue
 */
function checkTransitionSegments(transitions, screenplay, issue) {
  const sceneOfSegment = new Map();
  for (const { row: scene } of indexedRows(asRow(screenplay)?.scenes)) {
    if (typeof scene.scene_ref !== 'string' || scene.scene_ref === '') continue;
    for (const { row: segment } of indexedRows(scene.segments)) {
      if (typeof segment.id === 'string' && segment.id !== '' && !sceneOfSegment.has(segment.id)) {
        sceneOfSegment.set(segment.id, scene.scene_ref);
      }
    }
  }
  for (const { row, index } of transitions) {
    for (const endpoint of ['from', 'to']) {
      const field = `${endpoint}_segment`;
      const segment = row[field];
      if (typeof segment !== 'string' || segment === '') continue;
      const path = `graph.transitions[${index}].${field}`;
      const scene = typeof row[endpoint] === 'string' ? row[endpoint] : undefined;
      const id = typeof row.id === 'string' ? row.id : '?';
      if (endpoint === 'from' && row.kind !== 'choice') {
        issue('graph_fallback_from_segment', path,
          `Transition '${id}' is the fallback of ${scene ?? 'its scene'} and cannot leave from a segment.`);
      }
      checkGraphSegmentAnchor(segment, scene, path, `transition '${id}'`, sceneOfSegment, issue);
    }
  }
}

/**
 * Collect duplicate errors and determine whether the screenplay can support route proof.
 * @param {unknown} content @param {readonly { row: Row }[]} sceneRows @param {Issue} issue
 */
function checkScreenplaySegments(content, sceneRows, issue) {
  const scenes = asRow(content)?.scenes;
  if (!Array.isArray(scenes)) return false;
  const sceneCounts = new Map();
  for (const { row } of sceneRows) {
    sceneCounts.set(row.id, (sceneCounts.get(row.id) ?? 0) + 1);
  }
  const seenScenes = new Set();
  const seenSegments = new Map();
  let valid = true;
  for (const [sceneIndex, entry] of scenes.entries()) {
    const scene = asRow(entry);
    if (!scene) {
      valid = false;
      continue;
    }
    const entryPath = `scenes[${sceneIndex}]`;
    const sceneId = scene.scene_ref;
    if (typeof sceneId !== 'string' || sceneId === '') {
      valid = false;
    } else {
      if (sceneCounts.get(sceneId) !== 1) valid = false;
      if (seenScenes.has(sceneId)) {
        issue('screenplay_duplicate_scene_entry', `${entryPath}.scene_ref`, `scene ${sceneId} has a second screenplay entry`);
      }
      seenScenes.add(sceneId);
    }
    if (scene.segments === undefined) continue;
    if (!Array.isArray(scene.segments)) {
      valid = false;
      continue;
    }
    for (const [segmentIndex, segment] of scene.segments.entries()) {
      const id = asRow(segment)?.id;
      if (typeof id !== 'string') {
        valid = false;
        continue;
      }
      const segmentPath = `${entryPath}.segments[${segmentIndex}]`;
      const firstSite = seenSegments.get(id);
      if (firstSite === undefined) {
        seenSegments.set(id, segmentPath);
      } else if (id === '') {
        valid = false;
      } else {
        issue('screenplay_duplicate_segment_id', `${segmentPath}.id`,
          `duplicate segment ID '${id}'; it is already declared at ${firstSite}`);
      }
    }
  }
  return valid;
}

/** @param {Row | undefined} story @param {readonly Finding[]} findings */
function eventsWithInvalidPlacement(story, findings) {
  const invalid = new Set();
  const events = story?.['story_events'];
  if (!Array.isArray(events)) return invalid;
  for (const { severity, pointerLabel, path } of findings) {
    if (severity !== 'error' || pointerLabel !== STORY_LABEL) continue;
    const placement = /^\/story_events\/(\d+)\/(?:occurs_in|untold|on_transitions)(?:\/|$)/.exec(path)
      ?? /^story_events\[(\d+)\]\.(?:occurs_in|on_transitions)(?:\[|$)/.exec(path);
    if (!placement) continue;
    const event = asRow(events[Number(placement[1])]);
    if (event) invalid.add(event);
  }
  return invalid;
}

/**
 * @param {readonly { row: Row, index: number }[]} transitionRows
 * @param {ReadonlyMap<string, Row>} events
 * @param {((choice: string, event: Row) => string) | undefined} prove
 * @param {ReadonlySet<Row>} invalidPlacement
 * @param {Issue} issue
 */
function checkChoiceConsequences(transitionRows, events, prove, invalidPlacement, issue) {
  for (const { row, index } of transitionRows) {
    const choice = row['id'];
    const refs = row['consequence_event_refs'];
    if (row['kind'] !== 'choice' || typeof choice !== 'string' || !Array.isArray(refs)) continue;
    refs.forEach((ref, refIndex) => {
      if (typeof ref !== 'string' || !EVENT_ID.test(ref)) return;
      const path = `graph.transitions[${index}].consequence_event_refs[${refIndex}]`;
      const event = events.get(ref);
      if (!event) {
        issue('choice_consequence_event_unresolved', path, `Choice '${choice}' event '${ref}' must resolve uniquely.`);
        return;
      }
      if (event['untold'] === 'backstory') {
        issue('choice_consequence_backstory', path, `Choice '${choice}' cannot attribute backstory event '${ref}'.`);
        return;
      }
      const hasPlacement = event['occurs_in'] !== undefined || event['untold'] === 'off_screen';
      const result = prove && hasPlacement && !invalidPlacement.has(event)
        ? prove(choice, event)
        : 'unsupported_delivery_context';
      if (result === 'unreachable') {
        issue('choice_consequence_unreachable', path, `No legal route contains both choice '${choice}' and event '${ref}'.`);
      } else if (result !== 'witnessed') {
        issue('choice_consequence_reachability_unproven', path,
          `Could not prove that a legal route contains both choice '${choice}' and event '${ref}' (${result}).`, result);
      }
    });
  }
}

/**
 * Mirrors the Core Wave 4 conformance checks using the portable delivery evaluator.
 * @param {ReadonlyMap<string, { content: unknown, location: { file: string } }>} pointers
 * @param {Finding[]} findings
 * @param {readonly Finding[]} schemaFindings
 * @param {boolean} storyFieldsSupported
 * @param {((choice: string, event: Row) => string) | undefined} prove
 */
export function collectWave4Findings(pointers, findings, schemaFindings, storyFieldsSupported, prove) {
  /** @param {string} label */
  const document = (label) => asRow(pointers.get(label)?.content);
  /** @param {string} label @param {'graph' | 'screenplay' | 'storyworld'} [layer] @returns {Issue} */
  const issueAt = (label, layer = 'storyworld') => (code, path, message, reason) => {
    const severity = reason === undefined ? 'error' : 'warning';
    findings.push({
      code, path, severity, layer,
      message: layer === 'screenplay' ? `${label}.${path}: ${message}` : message,
      file: pointers.get(label)?.location.file ?? '',
      pointerLabel: label,
      section: severity === 'error' ? 'cross' : 'warnings',
      ...(reason === undefined ? {} : { reason }),
    });
  };
  const story = document(STORY_LABEL);
  const scenes = document(SCENES_LABEL);
  const graph = asRow(scenes?.['graph']);
  const transitionRows = indexedRows(graph?.['transitions']);
  const eventRows = indexedRows(story?.['story_events']);
  const themes = indexedRows(story?.['thematic_throughlines']);
  const storyIssue = issueAt(STORY_LABEL);
  const scenesIssue = issueAt(SCENES_LABEL);
  const transitions = uniqueRowsById(graph?.['transitions']);
  const events = uniqueRowsById(story?.['story_events']);

  for (const { row, index } of indexedRows(story?.['character_relations'])) {
    checkRelationScope(row, `character_relations[${index}].on_transitions`, graph, transitions, storyIssue);
  }
  for (const { row, index } of eventRows) {
    if (row['causal_expectation'] !== 'prerequisite_expected') continue;
    const requires = row['requires_events'];
    if (!Array.isArray(requires) || requires.length === 0) {
      storyIssue('event_prerequisite_expected', `story_events[${index}].requires_events`,
        `Event '${String(row['id'])}' is marked as needing an authored prerequisite.`);
    }
  }

  const screenplay = pointers.get(SCREENPLAY_LABEL);
  const decisions = graph?.['decisions'];
  checkTransitionSegments(transitionRows, screenplay?.content, issueAt(SCENES_LABEL, 'graph'));
  const screenplayValid = screenplay === undefined
    || checkScreenplaySegments(screenplay.content, indexedRows(scenes?.['scenes']), issueAt(SCREENPLAY_LABEL, 'screenplay'));
  const priorFindings = [...schemaFindings, ...findings];
  const invalidDelivery = !screenplayValid
    || priorFindings.some(proofContextFailure)
    || (decisions !== undefined && (!Array.isArray(decisions) || !decisions.every(asRow)));
  checkChoiceConsequences(transitionRows, events, invalidDelivery ? undefined : prove,
    eventsWithInvalidPlacement(story, priorFindings), scenesIssue);

  if (!graph) {
    const requiresGraph = storyFieldsSupported
      ? themes.some(({ row }) => indexedRows(row['realizations']).some(({ row: pair }) =>
          Object.hasOwn(pair, 'choice_transition_ref')))
      : themes.length > 0;
    if (requiresGraph) {
      const message = storyFieldsSupported
        ? 'A choice realization requires a branching graph.'
        : 'Thematic throughlines require a branching graph.';
      storyIssue('theme_realization_requires_graph', 'thematic_throughlines', message);
    }
  }
  const themesById = uniqueRowsById(story?.['thematic_throughlines']);
  for (const { row, index } of themes) {
    const path = `thematic_throughlines[${index}]`;
    if (typeof row['id'] === 'string' && !themesById.has(row['id'])) {
      storyIssue('theme_duplicate_id', `${path}.id`, `Theme identifier '${row['id']}' must be unique.`);
    }
    if (graph) {
      checkThemeEvidence(row, path, transitions, events, storyIssue);
    }
    if (storyFieldsSupported) {
      for (const { row: pair, index: pairIndex } of indexedRows(row['realizations'])) {
        checkThemeEventPair(pair, `${path}.realizations[${pairIndex}]`, events, storyIssue);
      }
    }
  }
  for (const [label, collection] of [
    [SCENES_LABEL, 'scenes'], [SCENES_LABEL, 'plot_threads'], ['knowledge.claims', 'claims'],
  ]) {
    const issue = issueAt(label);
    for (const { row, index } of indexedRows(document(label)?.[collection])) {
      const refs = row['theme_refs'];
      if (!Array.isArray(refs)) continue;
      refs.forEach((ref, refIndex) => {
        if (typeof ref === 'string' && THEME_ID.test(ref) && !themesById.has(ref)) {
          issue('theme_ref_unresolved', `${collection}[${index}].theme_refs[${refIndex}]`, `Theme '${ref}' must resolve uniquely.`);
        }
      });
    }
  }
}
