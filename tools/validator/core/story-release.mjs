// SPDX-License-Identifier: Apache-2.0
// @ts-check

import { readValidEventDependencyRefs } from './event-dependencies.mjs';
import {
  NARRATIVE_OPEN_ENDED_ID_MIN_RELEASE,
  isOpenEndedNarrativeIdBeyondThreeDigits,
  supportsOpenEndedNarrativeIds,
} from './id-format.mjs';
import { forEachRecord, visitScreenplayBlocks } from './screenplay-blocks.mjs';
import { releaseAtLeast } from './suite-releases.mjs';

const STORY_FIELDS_MIN_RELEASE = '1.8.13';
const CERTAINTY_FIELDS_MIN_RELEASE = '1.8.14';
const KNOWLEDGE_LABELS = new Set(['knowledge.concepts', 'knowledge.claims']);
const EVENT_ID = /^EVT[0-9]{3}$/u;
const GRADED_CERTAINTY_VALUES = new Set(['inferred', 'assumed']);
const STORYWORLD_CERTAINTY_FIELDS = /** @type {const} */ (['certainty', 'basis', 'evidence']);
const RELATION_CERTAINTY_FIELDS = /** @type {const} */ (['certainty', 'evidence']);

/** @param {unknown} value @returns {value is Row} */
function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** @param {unknown} value */
function isGradedCertainty(value) {
  return typeof value === 'string' && GRADED_CERTAINTY_VALUES.has(value);
}

/** @param {string | undefined} label */
function isScriptLabel(label) {
  if (label === 'delivery.script') {
    return true;
  }
  return typeof label === 'string' && label.startsWith('delivery.scripts[');
}

/** @param {unknown} release */
export function supportsStoryFields(release) {
  return releaseAtLeast(release, STORY_FIELDS_MIN_RELEASE);
}

/** @param {unknown} release */
export function supportsCertaintyFields(release) {
  return releaseAtLeast(release, CERTAINTY_FIELDS_MIN_RELEASE);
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

/**
 * @param {string | undefined} label
 * @param {string} path
 * @param {unknown} [document]
 */
export function isCertaintySchemaPath(label, path, document) {
  if (label === 'knowledge.storyworld') {
    if (/^\/(?:story_events|story_facts|thematic_throughlines)\/\d+\/(?:certainty|basis|evidence)(?:\/|$)/u.test(path)) {
      return true;
    }
    if (/^\/character_relations\/\d+\/(?:certainty|evidence)(?:\/|$)/u.test(path)) {
      return true;
    }
    const relationBasis = /^\/character_relations\/(\d+)\/basis(?:\/|$)/u.exec(path);
    if (relationBasis && isRecord(document)) {
      const relations = document.character_relations;
      if (Array.isArray(relations)) {
        const relation = relations[Number(relationBasis[1])];
        return isRecord(relation) && isGradedCertainty(relation.certainty);
      }
    }
    return false;
  }
  if (label === 'orchestration.scenes') {
    if (/^\/story_shape_basis(?:\/|$)/u.test(path)) {
      return true;
    }
    return /^\/scenes\/\d+\/(?:scene_intents|accounts)\/\d+\/(?:certainty|basis|evidence)(?:\/|$)/u.test(path);
  }
  if (label === 'delivery.variants') {
    return /^\/variants\/\d+\/story_shape_basis(?:\/|$)/u.test(path);
  }
  if (isScriptLabel(label)) {
    const overlayBasis = /^\/script\/record_overlays\/(\d+)\/basis(?:\/|$)/u.exec(path);
    if (overlayBasis && isRecord(document) && isRecord(document.script)) {
      const overlays = document.script.record_overlays;
      if (Array.isArray(overlays)) {
        const overlay = overlays[Number(overlayBasis[1])];
        return isRecord(overlay) && typeof overlay.target_ref === 'string' && EVENT_ID.test(overlay.target_ref);
      }
    }
    return false;
  }
  return false;
}

/**
 * @param {string | undefined} label
 * @param {string} path
 * @param {unknown} document
 * @returns {Row | undefined}
 */
function readCertaintyRecordAt(label, path, document) {
  if (!isRecord(document)) {
    return undefined;
  }
  if (label === 'knowledge.storyworld') {
    const match = /^\/(story_events|story_facts|thematic_throughlines|character_relations)\/(\d+)$/u.exec(path);
    if (!match) {
      return undefined;
    }
    const rows = document[match[1]];
    if (!Array.isArray(rows)) {
      return undefined;
    }
    const row = rows[Number(match[2])];
    return isRecord(row) ? row : undefined;
  }
  if (label === 'orchestration.scenes') {
    const match = /^\/scenes\/(\d+)\/(scene_intents|accounts)\/(\d+)$/u.exec(path);
    if (!match) {
      return undefined;
    }
    const scenes = document.scenes;
    if (!Array.isArray(scenes)) {
      return undefined;
    }
    const scene = scenes[Number(match[1])];
    if (!isRecord(scene)) {
      return undefined;
    }
    const nested = scene[match[2]];
    if (!Array.isArray(nested)) {
      return undefined;
    }
    const row = nested[Number(match[3])];
    return isRecord(row) ? row : undefined;
  }
  return undefined;
}

/**
 * Classify 1.8.14 certainty field and conditional schema errors so `compat` mode keeps them fatal.
 * @param {{ pointerLabel?: string; path: string; message: string }} finding
 * @param {ReadonlyMap<string, Pointer>} pointers
 */
export function isCertaintySchemaError(finding, pointers) {
  const label = finding.pointerLabel;
  const path = finding.path;
  const message = finding.message;
  const document = label !== undefined ? pointers.get(label)?.content : undefined;
  if (isCertaintySchemaPath(label, path, document)) {
    return true;
  }
  if (label === 'orchestration.scenes' && path === '/' && message.includes('story_shape_basis')) {
    return true;
  }
  if (label === 'delivery.variants' && /^\/variants\/\d+$/u.test(path) && message.includes('story_shape_basis')) {
    return true;
  }
  const record = readCertaintyRecordAt(label, path, document);
  if (record && isGradedCertainty(record.certainty)) {
    if (message.includes("must have required property 'basis'")) {
      return true;
    }
    if (message.includes('must match "then" schema')) {
      const basis = record.basis;
      if (typeof basis !== 'string' || !/\S/u.test(basis)) {
        return true;
      }
    }
  }
  return false;
}

/** @typedef {Record<string, unknown>} Row */
/** @typedef {{ content?: Row; location: { file: string } }} Pointer */
/**
 * @param {unknown} release
 * @param {ReadonlyMap<string, Pointer>} pointers
 */
export function collectStoryReleaseFindings(release, pointers) {
  const hasStoryFields = supportsStoryFields(release);
  const hasCertaintyFields = supportsCertaintyFields(release);
  const hasOpenEndedIds = supportsOpenEndedNarrativeIds(release);
  if (hasStoryFields && hasCertaintyFields && hasOpenEndedIds) {
    return [];
  }
  const findings = [];
  const pin = typeof release === 'string' ? `declared schemaVersion '${release}'` : 'missing schemaVersion';
  /** @param {string} minRelease @param {string} label @param {Row} row @param {string} parent @param {string} field */
  const check = (minRelease, label, row, parent, field) => {
    if (!Object.hasOwn(row, field)) {
      return;
    }
    const path = `${parent}/${field}`;
    findings.push({
      code: 'release_feature_unsupported',
      severity: /** @type {const} */ ('error'),
      layer: /** @type {const} */ ('structure'),
      section: /** @type {const} */ ('cross'),
      file: pointers.get(label)?.location.file ?? '',
      pointerLabel: label,
      path,
      message: `${field} requires schemaVersion ${minRelease} or newer (${pin}).`,
    });
  };
  /** @param {string} label @param {unknown} value @param {string} path */
  const checkOpenEndedId = (label, value, path) => {
    if (!isOpenEndedNarrativeIdBeyondThreeDigits(value)) {
      return;
    }
    findings.push({
      code: 'release_feature_unsupported',
      severity: /** @type {const} */ ('error'),
      layer: /** @type {const} */ ('structure'),
      section: /** @type {const} */ ('cross'),
      file: pointers.get(label)?.location.file ?? '',
      pointerLabel: label,
      path,
      message: `Screenplay block id '${String(value)}' beyond SB999 requires schemaVersion ${NARRATIVE_OPEN_ENDED_ID_MIN_RELEASE} or newer (${pin}).`,
    });
  };

  const storyLabel = 'knowledge.storyworld';
  const story = pointers.get(storyLabel)?.content;
  const sceneLabel = 'orchestration.scenes';
  const scenes = pointers.get(sceneLabel)?.content;
  const variantLabel = 'delivery.variants';
  const variantsDoc = pointers.get(variantLabel)?.content;

  if (!hasStoryFields) {
    forEachRecord(story?.thematic_throughlines, '/thematic_throughlines', (theme, path) => {
      forEachRecord(theme.realizations, `${path}/realizations`, (pair, pairPath) => {
        check(STORY_FIELDS_MIN_RELEASE, storyLabel, pair, pairPath, 'cause_event_ref');
      });
    });
    if (scenes) {
      check(STORY_FIELDS_MIN_RELEASE, sceneLabel, scenes, '', 'story_shape');
    }
    forEachRecord(variantsDoc?.variants, '/variants', (variant, path) => {
      check(STORY_FIELDS_MIN_RELEASE, variantLabel, variant, path, 'story_shape');
    });
  }

  if (!hasCertaintyFields) {
    forEachRecord(story?.story_events, '/story_events', (event, path) => {
      for (const field of STORYWORLD_CERTAINTY_FIELDS) {
        check(CERTAINTY_FIELDS_MIN_RELEASE, storyLabel, event, path, field);
      }
    });
    forEachRecord(story?.story_facts, '/story_facts', (fact, path) => {
      for (const field of STORYWORLD_CERTAINTY_FIELDS) {
        check(CERTAINTY_FIELDS_MIN_RELEASE, storyLabel, fact, path, field);
      }
    });
    forEachRecord(story?.thematic_throughlines, '/thematic_throughlines', (theme, path) => {
      for (const field of STORYWORLD_CERTAINTY_FIELDS) {
        check(CERTAINTY_FIELDS_MIN_RELEASE, storyLabel, theme, path, field);
      }
    });
    forEachRecord(story?.character_relations, '/character_relations', (relation, path) => {
      for (const field of RELATION_CERTAINTY_FIELDS) {
        check(CERTAINTY_FIELDS_MIN_RELEASE, storyLabel, relation, path, field);
      }
    });
    if (scenes) {
      check(CERTAINTY_FIELDS_MIN_RELEASE, sceneLabel, scenes, '', 'story_shape_basis');
      forEachRecord(scenes.scenes, '/scenes', (scene, scenePath) => {
        forEachRecord(scene.scene_intents, `${scenePath}/scene_intents`, (intent, intentPath) => {
          for (const field of STORYWORLD_CERTAINTY_FIELDS) {
            check(CERTAINTY_FIELDS_MIN_RELEASE, sceneLabel, intent, intentPath, field);
          }
        });
        forEachRecord(scene.accounts, `${scenePath}/accounts`, (account, accountPath) => {
          for (const field of STORYWORLD_CERTAINTY_FIELDS) {
            check(CERTAINTY_FIELDS_MIN_RELEASE, sceneLabel, account, accountPath, field);
          }
        });
      });
    }
    forEachRecord(variantsDoc?.variants, '/variants', (variant, path) => {
      check(CERTAINTY_FIELDS_MIN_RELEASE, variantLabel, variant, path, 'story_shape_basis');
    });
    for (const [label, pointer] of pointers.entries()) {
      if (!isScriptLabel(label)) {
        continue;
      }
      const scriptBody = isRecord(pointer.content) ? pointer.content.script : undefined;
      if (!isRecord(scriptBody)) {
        continue;
      }
      forEachRecord(scriptBody.record_overlays, '/script/record_overlays', (overlay, overlayPath) => {
        if (typeof overlay.target_ref === 'string' && EVENT_ID.test(overlay.target_ref)) {
          check(CERTAINTY_FIELDS_MIN_RELEASE, label, overlay, overlayPath, 'basis');
        }
      });
    }
  }

  if (!hasOpenEndedIds) {
    const screenplayLabel = 'orchestration.screenplay';
    const screenplay = pointers.get(screenplayLabel)?.content;
    if (isRecord(screenplay)) {
      visitScreenplayBlocks(screenplay, (block, blockPath) => {
        checkOpenEndedId(screenplayLabel, block.id, `${blockPath}/id`);
      });
    }
    forEachRecord(variantsDoc?.variants, '/variants', (variant, variantPath) => {
      if (!isRecord(variant.scene_selection)) {
        return;
      }
      forEachRecord(variant.scene_selection.block_edits, `${variantPath}/scene_selection/block_edits`, (edit, editPath) => {
        if (Array.isArray(edit.target_refs)) {
          edit.target_refs.forEach((targetRef, index) => {
            checkOpenEndedId(variantLabel, targetRef, `${editPath}/target_refs/${index}`);
          });
        }
        forEachRecord(edit.blocks, `${editPath}/blocks`, (block, blockPath) => {
          checkOpenEndedId(variantLabel, block.id, `${blockPath}/id`);
        });
      });
    });
    for (const [label, pointer] of pointers.entries()) {
      if (!isScriptLabel(label)) {
        continue;
      }
      const scriptBody = isRecord(pointer.content) ? pointer.content.script : undefined;
      if (!isRecord(scriptBody)) {
        continue;
      }
      forEachRecord(scriptBody.screenplay, '/script/screenplay', (entry, entryPath) => {
        checkOpenEndedId(label, entry.block_ref, `${entryPath}/block_ref`);
      });
      forEachRecord(scriptBody.scenes, '/script/scenes', (scene, scenePath) => {
        forEachRecord(scene.interactive, `${scenePath}/interactive`, (interaction, interactionPath) => {
          checkOpenEndedId(label, interaction.block_ref, `${interactionPath}/block_ref`);
        });
      });
    }
  }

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
