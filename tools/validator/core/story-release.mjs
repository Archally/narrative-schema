// SPDX-License-Identifier: Apache-2.0
// @ts-check

import { readValidEventDependencyRefs } from './event-dependencies.mjs';
import { forEachRecord } from './screenplay-blocks.mjs';
import { releaseAtLeast } from './suite-releases.mjs';

const STORY_FIELDS_MIN_RELEASE = '1.8.13';
const KNOWLEDGE_LABELS = new Set(['knowledge.concepts', 'knowledge.claims']);
const EVENT_ID = /^EVT[0-9]{3}$/u;

/** @param {unknown} release */
export function supportsStoryFields(release) {
  return releaseAtLeast(release, STORY_FIELDS_MIN_RELEASE);
}

/** @param {string | undefined} label */
export function isStoryKnowledgePointer(label) {
  return label !== undefined && KNOWLEDGE_LABELS.has(label);
}

/** @param {string} label @param {boolean} required @param {unknown} release */
export function storyPointerRequired(label, required, release) {
  if (isStoryKnowledgePointer(label)) {
    return !supportsStoryFields(release);
  }
  return required;
}

/** @param {string | undefined} label @param {string} path */
export function isStoryShapeSchemaPath(label, path) {
  switch (label) {
    case 'orchestration.scenes':
      return path === '/story_shape';
    case 'delivery.variants':
      return /^\/variants\/\d+\/story_shape$/u.test(path);
    default:
      return false;
  }
}

/** @typedef {Record<string, unknown>} Row */
/** @typedef {{ content?: Row; location: { file: string } }} Pointer */
/**
 * @param {unknown} release
 * @param {ReadonlyMap<string, Pointer>} pointers
 */
export function collectStoryReleaseFindings(release, pointers) {
  if (supportsStoryFields(release)) {
    return [];
  }
  const findings = [];
  /** @param {string} label @param {Row} row @param {string} parent @param {string} field */
  const check = (label, row, parent, field) => {
    if (!Object.hasOwn(row, field)) {
      return;
    }
    const path = `${parent}/${field}`;
    const pin = typeof release === 'string' ? `declared schemaVersion '${release}'` : 'missing schemaVersion';
    findings.push({
      code: 'release_feature_unsupported',
      severity: /** @type {const} */ ('error'),
      layer: /** @type {const} */ ('structure'),
      section: /** @type {const} */ ('cross'),
      file: pointers.get(label)?.location.file ?? '',
      pointerLabel: label,
      path,
      message: `${field} requires schemaVersion ${STORY_FIELDS_MIN_RELEASE} or newer (${pin}).`,
    });
  };
  const story = pointers.get('knowledge.storyworld')?.content;
  forEachRecord(story?.thematic_throughlines, '/thematic_throughlines', (theme, path) => {
    forEachRecord(theme.realizations, `${path}/realizations`, (pair, pairPath) => {
      check('knowledge.storyworld', pair, pairPath, 'cause_event_ref');
    });
  });
  const sceneLabel = 'orchestration.scenes';
  const scenes = pointers.get(sceneLabel)?.content;
  if (scenes) {
    check(sceneLabel, scenes, '', 'story_shape');
  }
  const variantLabel = 'delivery.variants';
  forEachRecord(pointers.get(variantLabel)?.content?.variants, '/variants', (variant, path) => {
    check(variantLabel, variant, path, 'story_shape');
  });
  return findings;
}

/**
 * Start at the consequence so only authored dependencies in the required direction count.
 * Ambiguous or missing events cannot bridge the path.
 * @param {ReadonlyMap<string, Row>} events @param {string} consequence @param {string} cause
 */
function dependsOn(events, consequence, cause) {
  if (cause === consequence) {
    return false;
  }
  const pending = [consequence];
  const visited = new Set();
  while (pending.length > 0) {
    const next = pending.pop();
    if (next === undefined) {
      break;
    }
    if (visited.has(next)) {
      continue;
    }
    if (next === cause) {
      return true;
    }
    visited.add(next);
    const event = events.get(next);
    pending.push(...readValidEventDependencyRefs(event?.requires_events));
  }
  return false;
}

/**
 * Validate well-formed event pairs. The schema checks exclusivity and reference syntax.
 * @param {Row} pair @param {string} path @param {ReadonlyMap<string, Row>} events
 * @param {(code: string, path: string, message: string) => void} issue
 * @param {(id: string) => boolean} [withhold]
 */
export function checkThemeEventPair(pair, path, events, issue, withhold = () => false) {
  if (Object.hasOwn(pair, 'choice_transition_ref')) {
    return;
  }
  const cause = pair.cause_event_ref;
  const consequence = pair.consequence_event_ref;
  if (typeof cause !== 'string') {
    return;
  }
  if (!EVENT_ID.test(cause)) {
    return;
  }
  if (typeof consequence !== 'string') {
    return;
  }
  if (!EVENT_ID.test(consequence)) {
    return;
  }
  const causeExists = events.has(cause);
  const consequenceExists = events.has(consequence);
  if (!causeExists) {
    if (!withhold(cause)) {
      issue('theme_realization_cause_unresolved', `${path}.cause_event_ref`, `Theme cause '${cause}' must resolve uniquely.`);
    }
  }
  if (!consequenceExists) {
    if (!withhold(consequence)) {
      issue('theme_realization_event_unresolved', `${path}.consequence_event_ref`, `Theme event '${consequence}' must resolve uniquely.`);
    }
  }
  if (!causeExists) {
    return;
  }
  if (!consequenceExists) {
    return;
  }
  if (!dependsOn(events, consequence, cause)) {
    issue('theme_realization_not_caused', `${path}.consequence_event_ref`,
      `Event '${consequence}' does not depend on '${cause}' through requires_events.`);
  }
}
