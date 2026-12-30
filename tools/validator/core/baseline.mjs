// @ts-check
// Conformance validator for authored Narrative v1 models.
// Runs JSON Schema 2020-12, duplicate-ID, cross-file reference, structure, branching-graph,
// delivery-variant, film, picture, external-link, and gap checks into one structured report.

import { selectedVariantScenes } from './normalize-190.mjs';
import { NARRATIVE_ENTITY_ID_PATTERN } from './id-format.mjs';
import { NARRATIVE_DISK_SUITE_RELEASES, schemaVersionFinding } from './suite-releases.mjs';
import { isHistoricalNarrativeRelease, selectNarrativeRelease } from './release-selection.mjs';
import {
  collectStoryReleaseFindings,
  isCertaintySchemaError,
  isStoryKnowledgePointer,
  isStoryShapeSchemaPath,
  supportsCertaintyFields,
  supportsStoryFields,
} from './story-release.mjs';
import {
  collectFeatureChecks, collectFeatureReleaseFindings, collectPortableHeadingAdjacencyFindings, isFeatureSchemaError,
} from './feature-release.mjs';
import {
  graphPictureFindings,
  GRAPH_PICTURE_RELATION,
  checkPortablePictureDecisions,
  checkGraphChoiceAssessments,
  checkGraphTransitionChoiceAssessment,
  checkVariantChoiceAssessments,
} from './graph-pictures.mjs';
import { checkRecordOverlays, checkRecordTitles } from './record-titles.mjs';
import { checkCharacterWording, checkHeadingPlaces } from './scene-heading.mjs';
import { checkOutlineTiming, checkStoryTime, isUntimed } from './story-time.mjs';
import { checkAppearanceEntries } from './route-scope.mjs';
import {
  checkEventLocations,
  checkLocationSemantics,
  indexLocationGeography,
  LOCATION_SEMANTICS_REFERENCE_RELATIONS,
} from './route-places.mjs';
import { collectCitedEvidenceIds, extractNarrativeOccurrences } from './occurrences.mjs';
import { formatAjvErrors } from './native-schema.mjs';
import { loadValidationInputs } from './source-status.mjs';
import { collectUnreadModelFiles } from './unread-files.mjs';
import { listNarrativeFileNames } from './disk-file-inventory.mjs';
import { DECK_REFERENCE_RELATIONS, hasDeckProjection } from './deck-bindings.mjs';
import { createFilesystemPictureDimensionsProbe, createFilesystemPictureProbe } from './deck-pictures.mjs';
import { checkPictureContract, PICTURE_CONTRACT_REFERENCE_RELATIONS } from './picture-contract.mjs';
import { collectDeckSourceFindings } from './deck-source.mjs';
import { checkKinshipRelations, checkSceneAnnotations, checkStoryFactsStatic, classifyCharacterChange, evaluateStoryKnowledge, locateEventOnRoute } from './wave2-checks.mjs';
import { collectWave4Findings, isWave4SchemaPath } from './wave4-checks.mjs';
import { applyDeliveryEffects, createDeliveryGraph, declaredPathVisits, orderDeliveryScenes } from './delivery-route.mjs';
import { checkWave1Static, WAVE1_REFERENCE_RELATIONS } from './wave1-checks.mjs';
import {
  collectDependencyEndpoints,
  collectTypedEventDependencyReleaseFindings,
  isTypedEventDependencySchemaPath,
  readEventDependencies,
  readValidEventDependencyRefs,
  schemaSupportsTypedEventDependencies,
} from './event-dependencies.mjs';
import {
  collectAudienceAgeRangeFindings,
  resolveEffectiveSceneBudget,
  STAGE_ANNOTATIONS_MIN_RELEASE,
  supportsStageAnnotations,
} from './stage-metadata.mjs';
import { collectStageAnnotationFindingsForSource, stageAnnotationSchemaErrorKeys } from './stage-annotations.mjs';
import {
  buildNormalizedValidationModel,
  checkFilmSpans190,
  checkRecordOverlays190,
  checkSceneAppearances190,
  checkSceneDurations190,
  narrativeReleaseCapabilities,
  provenanceDocKey,
  remapFindingLocation,
  resolveAuthoredLocation,
  rewriteSchemaErrors190,
} from './validation-190.mjs';

const ID_RE = NARRATIVE_ENTITY_ID_PATTERN;

const LEGACY_REF_KEYS = new Set([
  'prerequisites',
  'depends_on_claims',
  'key_terms',
  'evidence_refs',
  'asset_refs',
  'scene_refs',
  'question_refs',
  'backs_claims',
  'supports_concepts',
  'used_in_scenes',
  'supports_goals',
  'relevant_scenes',
  'anticipated_questions',
  'concepts',
  'claims',
  'evidence',
  'assets',
  'scenes',
  'questions',
  'goals',
  'prev',
  'next',
  'scene_ids',
  'claim_ids',
]);

const SCENE_ID_RE = /^SC[0-9]{3}$/;
const TRANSITION_ID_RE = /^TR[0-9]{3}$/;
const GRAPH_CODE_RE = /^[a-z][a-z0-9_]*$/;
const GRAPH_TEXT_RE = /\S/;
const GRAPH_ALLOWED_KEYS = new Set(['entry', 'endings', 'state', 'transitions', 'decisions', 'paths', 'main_path']);
const GRAPH_ENDING_ALLOWED_KEYS = new Set(['scene_id', 'code', 'label', 'outcome_summary']);
const GRAPH_VAR_ALLOWED_KEYS = new Set(['type', 'initial', 'values', 'value_labels']);
const GRAPH_TRANSITION_ALLOWED_KEYS = new Set([
  'id', 'from', 'to', 'kind', 'label', 'when', 'effects', 'from_segment', 'to_segment', 'arrival_picture_ref',
]);
const GRAPH_MAX_STATE_VARS = 16;
const GRAPH_MAX_ENUM_VALUES = 16;

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * @param {Record<string, unknown>} obj
 * @param {string} key
 * @returns {boolean}
 */
function hasOwn(obj, key) {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

/**
 * @param {unknown} value
 * @returns {value is string}
 */
function isGraphText(value) {
  return typeof value === 'string' && value.length > 0 && GRAPH_TEXT_RE.test(value);
}

/**
 * @param {string} field
 * @returns {boolean}
 */
function isCheckedRefField(field) {
  const leaf = field.includes('.') ? field.slice(field.lastIndexOf('.') + 1) : field;
  return leaf.endsWith('_ref') || leaf.endsWith('_refs') || LEGACY_REF_KEYS.has(leaf);
}

/**
 * @param {{ pointerLabel: string, location: { path: string } }} ref
 * @returns {string}
 */
function formatRefLocation(ref) {
  const normalized = ref.location.path.replace(/(\[\d+\])\./g, '.$1.');
  return `${ref.pointerLabel}.${normalized}`;
}

/**
 * @param {{ pointerLabel: string, location: { path: string } }} occurrence
 * @returns {string}
 */
function formatOccurrenceLocation(occurrence) {
  if (occurrence.pointerLabel === 'root' && occurrence.location.path === 'root') {
    return 'root';
  }
  const normalized = occurrence.location.path.replace(/(\[\d+\])/g, '.$1');
  return `${occurrence.pointerLabel}.${normalized}`;
}

/**
 * @param {readonly any[]} pointers
 * @returns {Map<string, any>}
 */
function getPointerMap(pointers) {
  /** @type {Map<string, any>} */
  const map = new Map();
  for (const pointer of pointers) {
    if (pointer.status === 'loaded') {
      map.set(pointer.label, pointer);
    }
  }
  return map;
}

/**
 * @param {ReadonlyMap<string, any>} pointerMap
 * @param {string} label
 * @returns {Record<string, unknown> | undefined}
 */
function getDoc(pointerMap, label) {
  const entry = pointerMap.get(label);
  return entry && isRecord(entry.content) ? entry.content : undefined;
}

/**
 * @param {ReadonlyMap<string, any>} pointerMap
 * @param {string} label
 * @returns {string}
 */
function getFile(pointerMap, label) {
  return pointerMap.get(label)?.location.file ?? label;
}

/**
 * @param {ReadonlyMap<string, any>} pointerMap
 * @param {Record<string, unknown>} scenesSchema
 * @param {any[]} findings
 */
function collectStructureFindings(pointerMap, scenesSchema, findings) {
  const scenesDoc = getDoc(pointerMap, 'orchestration.scenes');
  if (!scenesDoc) {
    return;
  }
  const scenes = scenesDoc.scenes;
  if (!Array.isArray(scenes)) {
    return;
  }

  const file = getFile(pointerMap, 'orchestration.scenes');
  const defs = /** @type {Record<string, { enum?: string[] }>} */ (scenesSchema.$defs ?? {});
  const framework = scenesDoc.structure_framework;
  const frameworks = defs.structure_framework?.enum ?? [];
  const frameworkIsValid = typeof framework === 'string' && frameworks.includes(framework);
  const allowedBeats = frameworkIsValid ? (defs[`beat_${framework}`]?.enum ?? []) : [];
  const declaredBeats = frameworks.flatMap((name) => defs[`beat_${name}`]?.enum ?? []);

  /** @type {Map<string, number>} */
  const sceneIndexes = new Map();
  scenes.forEach((rawScene, index) => {
    if (isRecord(rawScene) && typeof rawScene.id === 'string') {
      sceneIndexes.set(rawScene.id, index);
    }
  });

  scenes.forEach((rawScene, index) => {
    if (!isRecord(rawScene)) {
      return;
    }
    const sceneId = String(rawScene.id ?? '?');
    const beat = rawScene.beat;

    if (typeof beat === 'string' && declaredBeats.includes(beat)) {
      if (framework === undefined) {
        findings.push({
          layer: 'structure',
          code: 'structure_beat_requires_framework',
          severity: 'error',
          file,
          path: `scenes[${index}].beat`,
          pointerLabel: 'orchestration.scenes',
          section: 'cross',
          message:
            `Structure: scene ${sceneId} beat '${beat}' requires root structure_framework ` +
            `(allowed frameworks: ${frameworks.join(', ')})`,
        });
      } else if (frameworkIsValid && !allowedBeats.includes(beat)) {
        findings.push({
          layer: 'structure',
          code: 'structure_beat_not_allowed',
          severity: 'error',
          file,
          path: `scenes[${index}].beat`,
          pointerLabel: 'orchestration.scenes',
          section: 'cross',
          message:
            `Structure: scene ${sceneId} framework '${framework}' beat '${beat}' is not allowed ` +
            `(allowed beats: ${allowedBeats.join(', ')})`,
        });
      }
    }

    const paysOff = rawScene.pays_off;
    if (!Array.isArray(paysOff)) {
      return;
    }

    for (const target of new Set(paysOff)) {
      if (typeof target !== 'string' || !SCENE_ID_RE.test(target)) {
        continue;
      }
      if (!sceneIndexes.has(target)) {
        findings.push({
          layer: 'structure',
          code: 'structure_payoff_missing_scene',
          severity: 'error',
          file,
          path: `scenes[${index}].pays_off`,
          pointerLabel: 'orchestration.scenes',
          section: 'cross',
          message: `Structure: scene ${sceneId} pays_off target '${target}' does not exist in scenes`,
        });
      } else if (target === sceneId) {
        findings.push({
          layer: 'structure',
          code: 'structure_payoff_self',
          severity: 'error',
          file,
          path: `scenes[${index}].pays_off`,
          pointerLabel: 'orchestration.scenes',
          section: 'cross',
          message: `Structure: scene ${sceneId} pays_off target '${target}' must differ from its own id`,
        });
      } else if ((sceneIndexes.get(target) ?? 0) >= index) {
        findings.push({
          layer: 'structure',
          code: 'structure_payoff_not_earlier',
          severity: 'error',
          file,
          path: `scenes[${index}].pays_off`,
          pointerLabel: 'orchestration.scenes',
          section: 'cross',
          message: `Structure: scene ${sceneId} pays_off target '${target}' must come earlier in scenes`,
        });
      }
    }
  });
}

/**
 * @param {string} key
 * @param {boolean} allowChoiceConsequences
 * @param {boolean} allowChoiceAssessments
 * @returns {boolean}
 */
function isAllowedTransitionKey(key, allowChoiceConsequences, allowChoiceAssessments) {
  if (GRAPH_TRANSITION_ALLOWED_KEYS.has(key)) {
    return true;
  }
  if (key === 'consequence_event_refs') {
    return allowChoiceConsequences;
  }
  if (key === 'assessment') {
    return allowChoiceAssessments;
  }
  if (key === 'feedback') {
    return allowChoiceAssessments;
  }
  return false;
}

/**
 * Validate opt-in branching graph invariants whenever `orchestration.scenes` declares `graph`.
 *
 * @param {ReadonlyMap<string, any>} pointerMap
 * @param {any[]} findings
 * @param {boolean} [allowChoiceConsequences]
 * @param {boolean} [allowChoiceAssessments]
 */
export function collectGraphFindings(
  pointerMap,
  findings,
  allowChoiceConsequences = true,
  allowChoiceAssessments = true,
) {
  const scenesDoc = getDoc(pointerMap, 'orchestration.scenes');
  if (!scenesDoc || !hasOwn(scenesDoc, 'graph')) {
    return;
  }

  const file = getFile(pointerMap, 'orchestration.scenes');
  /**
   * @param {string} code
   * @param {string} yamlPath
   * @param {string} message
   */
  const pushGraphError = (code, yamlPath, message) => {
    findings.push({
      layer: 'graph',
      code,
      severity: 'error',
      file,
      path: yamlPath,
      pointerLabel: 'orchestration.scenes',
      section: 'cross',
      message: `Graph: ${message}`,
    });
  };

  if (scenesDoc.version !== '1.1.0') {
    pushGraphError(
      'graph_invalid_version',
      'version',
      `scenes document with graph requires version '1.1.0' (found ${JSON.stringify(scenesDoc.version)})`,
    );
  }

  /** @type {Map<string, number>} */
  const sceneIdCounts = new Map();
  const rawScenes = Array.isArray(scenesDoc.scenes) ? scenesDoc.scenes : [];
  rawScenes.forEach((rawScene, index) => {
    if (!isRecord(rawScene) || typeof rawScene.id !== 'string') {
      return;
    }
    const id = rawScene.id;
    const count = (sceneIdCounts.get(id) ?? 0) + 1;
    sceneIdCounts.set(id, count);
    if (count > 1) {
      pushGraphError(
        'graph_duplicate_scene_id',
        `scenes[${index}].id`,
        `duplicate scene ID '${id}' within orchestration.scenes is not permitted when graph is declared`,
      );
    }
  });

  const rawGraph = scenesDoc.graph;
  if (!isRecord(rawGraph)) {
    pushGraphError(
      'graph_invalid_shape',
      'graph',
      'graph must be a YAML object declaring entry, endings, and transitions',
    );
    return;
  }

  for (const key of Object.keys(rawGraph)) {
    if (!GRAPH_ALLOWED_KEYS.has(key)) {
      pushGraphError('graph_unknown_property', `graph.${key}`, `unknown graph property '${key}'`);
    }
  }

  /**
   * @param {unknown} ref
   * @param {string} yamlPath
   * @param {string} label
   * @returns {string | null}
   */
  const checkSceneRef = (ref, yamlPath, label) => {
    if (typeof ref !== 'string' || !SCENE_ID_RE.test(ref)) {
      pushGraphError(
        'graph_invalid_scene_ref',
        yamlPath,
        `${label} must be a valid scene ID matching ^SC[0-9]{3}$`,
      );
      return null;
    }
    const count = sceneIdCounts.get(ref) ?? 0;
    if (count === 0) {
      pushGraphError('graph_missing_scene_ref', yamlPath, `${label} references missing scene '${ref}'`);
      return null;
    }
    if (count > 1) {
      pushGraphError(
        'graph_ambiguous_scene_ref',
        yamlPath,
        `${label} references ambiguous duplicate scene '${ref}'`,
      );
      return null;
    }
    return ref;
  };

  checkSceneRef(rawGraph.entry, 'graph.entry', 'graph.entry');

  /** @type {Set<string>} */
  const endingSceneIds = new Set();
  /** @type {Set<string>} */
  const endingCodes = new Set();
  const rawEndings = rawGraph.endings;
  if (!Array.isArray(rawEndings) || rawEndings.length === 0) {
    pushGraphError(
      'graph_invalid_endings',
      'graph.endings',
      'graph.endings must be a non-empty array of ending declarations',
    );
  } else {
    rawEndings.forEach((rawEnding, index) => {
      const basePath = `graph.endings[${index}]`;
      if (!isRecord(rawEnding)) {
        pushGraphError('graph_invalid_ending', basePath, 'ending entry must be an object');
        return;
      }
      for (const key of Object.keys(rawEnding)) {
        if (!GRAPH_ENDING_ALLOWED_KEYS.has(key)) {
          pushGraphError(
            'graph_unknown_property',
            `${basePath}.${key}`,
            `unknown ending property '${key}'`,
          );
        }
      }
      const resolvedSceneId = checkSceneRef(
        rawEnding.scene_id,
        `${basePath}.scene_id`,
        `${basePath}.scene_id`,
      );
      if (resolvedSceneId !== null) {
        if (endingSceneIds.has(resolvedSceneId)) {
          pushGraphError(
            'graph_duplicate_ending_scene_id',
            `${basePath}.scene_id`,
            `ending scene '${resolvedSceneId}' is declared more than once`,
          );
        } else {
          endingSceneIds.add(resolvedSceneId);
        }
      }
      const code = rawEnding.code;
      if (typeof code !== 'string' || !GRAPH_CODE_RE.test(code)) {
        pushGraphError(
          'graph_invalid_ending_code',
          `${basePath}.code`,
          'ending code must match ^[a-z][a-z0-9_]*$',
        );
      } else if (endingCodes.has(code)) {
        pushGraphError('graph_duplicate_ending_code', `${basePath}.code`, `duplicate ending code '${code}'`);
      } else {
        endingCodes.add(code);
      }
      if (!isGraphText(rawEnding.label)) {
        pushGraphError(
          'graph_invalid_ending_label',
          `${basePath}.label`,
          'ending label must be a non-empty non-whitespace string',
        );
      }
      if (hasOwn(rawEnding, 'outcome_summary') && !isGraphText(rawEnding.outcome_summary)) {
        pushGraphError(
          'graph_invalid_ending_summary',
          `${basePath}.outcome_summary`,
          'ending outcome_summary must be a non-empty non-whitespace string',
        );
      }
    });
  }

  /** @type {Map<string, { type: 'boolean' } | { type: 'enum', values: Set<string> }>} */
  const stateVars = new Map();
  if (hasOwn(rawGraph, 'state')) {
    const rawState = rawGraph.state;
    if (!isRecord(rawState)) {
      pushGraphError('graph_invalid_state', 'graph.state', 'graph.state must be an object');
    } else {
      const entries = Object.entries(rawState);
      if (entries.length > GRAPH_MAX_STATE_VARS) {
        pushGraphError(
          'graph_state_limit_exceeded',
          'graph.state',
          `graph.state declares ${entries.length} variables (maximum is ${GRAPH_MAX_STATE_VARS})`,
        );
      }
      for (const [varName, rawVar] of entries) {
        const varPath = `graph.state.${varName}`;
        if (!GRAPH_CODE_RE.test(varName)) {
          pushGraphError(
            'graph_invalid_state_key',
            varPath,
            `state variable key '${varName}' must match ^[a-z][a-z0-9_]*$`,
          );
        }
        if (!isRecord(rawVar)) {
          pushGraphError(
            'graph_invalid_state_var',
            varPath,
            `state variable '${varName}' must be an object`,
          );
          continue;
        }
        for (const key of Object.keys(rawVar)) {
          if (!GRAPH_VAR_ALLOWED_KEYS.has(key)) {
            pushGraphError(
              'graph_unknown_property',
              `${varPath}.${key}`,
              `unknown property '${key}' on state variable '${varName}'`,
            );
          }
        }
        const varType = rawVar.type;
        if (varType === 'boolean') {
          if (typeof rawVar.initial !== 'boolean') {
            pushGraphError(
              'graph_invalid_state_initial',
              `${varPath}.initial`,
              `boolean state variable '${varName}' requires a boolean initial value`,
            );
          }
          if (hasOwn(rawVar, 'values')) {
            pushGraphError(
              'graph_boolean_has_values',
              `${varPath}.values`,
              `boolean state variable '${varName}' must not declare values`,
            );
          }
          stateVars.set(varName, { type: 'boolean' });
        } else if (varType === 'enum') {
          const rawValues = rawVar.values;
          /** @type {Set<string>} */
          const valueSet = new Set();
          if (!Array.isArray(rawValues) || rawValues.length === 0 || rawValues.length > GRAPH_MAX_ENUM_VALUES) {
            pushGraphError(
              'graph_invalid_enum_values',
              `${varPath}.values`,
              `enum state variable '${varName}' requires 1..${GRAPH_MAX_ENUM_VALUES} values`,
            );
          } else {
            rawValues.forEach((v, vIdx) => {
              if (!isGraphText(v)) {
                pushGraphError(
                  'graph_invalid_enum_value',
                  `${varPath}.values[${vIdx}]`,
                  `enum value for '${varName}' must be a non-empty non-whitespace string`,
                );
              } else if (valueSet.has(v)) {
                pushGraphError(
                  'graph_duplicate_enum_value',
                  `${varPath}.values[${vIdx}]`,
                  `duplicate enum value '${v}' on state variable '${varName}'`,
                );
              } else {
                valueSet.add(v);
              }
            });
          }
          if (typeof rawVar.initial !== 'string') {
            pushGraphError(
              'graph_invalid_state_initial',
              `${varPath}.initial`,
              `enum state variable '${varName}' requires a string initial value`,
            );
          } else if (valueSet.size > 0 && !valueSet.has(rawVar.initial)) {
            pushGraphError(
              'graph_enum_initial_not_in_values',
              `${varPath}.initial`,
              `enum state variable '${varName}' initial value '${rawVar.initial}' is absent from values`,
            );
          }
          stateVars.set(varName, { type: 'enum', values: valueSet });
        } else {
          pushGraphError(
            'graph_invalid_state_type',
            `${varPath}.type`,
            `state variable '${varName}' type must be 'boolean' or 'enum'`,
          );
        }
      }
    }
  }

  const rawTransitions = rawGraph.transitions;
  if (!Array.isArray(rawTransitions)) {
    pushGraphError(
      'graph_invalid_transitions',
      'graph.transitions',
      'graph.transitions must be an array',
    );
    return;
  }

  /** @type {Set<string>} */
  const seenTransitionIds = new Set();
  /** @type {Map<string, number>} */
  const defaultCountByFrom = new Map();

  /**
   * @param {unknown} rawMap
   * @param {string} yamlPath
   * @param {'when' | 'effects'} kindLabel
   */
  const checkAssignments = (rawMap, yamlPath, kindLabel) => {
    if (!isRecord(rawMap)) {
      pushGraphError(
        kindLabel === 'when' ? 'graph_invalid_guard' : 'graph_invalid_effects',
        yamlPath,
        `transition ${kindLabel} must be an object`,
      );
      return;
    }
    const entries = Object.entries(rawMap);
    if (entries.length > GRAPH_MAX_STATE_VARS) {
      pushGraphError(
        kindLabel === 'when' ? 'graph_invalid_guard' : 'graph_invalid_effects',
        yamlPath,
        `transition ${kindLabel} exceeds maximum of ${GRAPH_MAX_STATE_VARS} entries`,
      );
    }
    for (const [key, val] of entries) {
      const entryPath = `${yamlPath}.${key}`;
      const spec = stateVars.get(key);
      if (!spec) {
        pushGraphError(
          'graph_undeclared_state_var',
          entryPath,
          `transition ${kindLabel} references undeclared state variable '${key}'`,
        );
        continue;
      }
      if (spec.type === 'boolean') {
        if (typeof val !== 'boolean') {
          pushGraphError(
            'graph_out_of_domain_value',
            entryPath,
            `transition ${kindLabel} for boolean variable '${key}' requires a boolean value`,
          );
        }
      } else if (typeof val !== 'string' || !spec.values.has(val)) {
        pushGraphError(
          'graph_out_of_domain_value',
          entryPath,
          `transition ${kindLabel} for enum variable '${key}' uses value ${JSON.stringify(val)} outside declared values`,
        );
      }
    }
  };

  rawTransitions.forEach((rawTr, index) => {
    const basePath = `graph.transitions[${index}]`;
    if (!isRecord(rawTr)) {
      pushGraphError('graph_invalid_transition', basePath, 'transition entry must be an object');
      return;
    }
    for (const key of Object.keys(rawTr)) {
      if (!isAllowedTransitionKey(key, allowChoiceConsequences, allowChoiceAssessments)) {
        pushGraphError(
          'graph_unknown_property',
          `${basePath}.${key}`,
          `unknown transition property '${key}'`,
        );
      }
    }
    const trId = rawTr.id;
    if (typeof trId !== 'string' || !TRANSITION_ID_RE.test(trId)) {
      pushGraphError(
        'graph_invalid_transition_id',
        `${basePath}.id`,
        'transition id must match ^TR[0-9]{3}$',
      );
    } else if (seenTransitionIds.has(trId)) {
      pushGraphError(
        'graph_duplicate_transition_id',
        `${basePath}.id`,
        `duplicate transition ID '${trId}'`,
      );
    } else {
      seenTransitionIds.add(trId);
    }

    const fromScene = checkSceneRef(rawTr.from, `${basePath}.from`, `${basePath}.from`);
    checkSceneRef(rawTr.to, `${basePath}.to`, `${basePath}.to`);

    if (fromScene !== null && endingSceneIds.has(fromScene)) {
      pushGraphError(
        'graph_ending_outgoing_transition',
        `${basePath}.from`,
        `ending scene '${fromScene}' must not have outgoing transition '${String(trId ?? '?')}'`,
      );
    }

    const kind = rawTr.kind;
    if (kind !== 'choice' && kind !== 'default') {
      pushGraphError(
        'graph_invalid_transition_kind',
        `${basePath}.kind`,
        `transition kind must be 'choice' or 'default'`,
      );
    }

    if (!isGraphText(rawTr.label)) {
      pushGraphError(
        'graph_invalid_transition_label',
        `${basePath}.label`,
        'transition label must be a non-empty non-whitespace string',
      );
    }

    if (kind === 'default') {
      if (hasOwn(rawTr, 'when')) {
        pushGraphError(
          'graph_default_with_when',
          `${basePath}.when`,
          `default transition '${String(trId ?? '?')}' must not declare a 'when' guard`,
        );
      }
      if (fromScene !== null) {
        const count = (defaultCountByFrom.get(fromScene) ?? 0) + 1;
        defaultCountByFrom.set(fromScene, count);
        if (count > 1) {
          pushGraphError(
            'graph_multiple_defaults',
            basePath,
            `scene '${fromScene}' declares more than one default transition`,
          );
        }
      }
    } else if (hasOwn(rawTr, 'when')) {
      checkAssignments(rawTr.when, `${basePath}.when`, 'when');
    }

    if (hasOwn(rawTr, 'effects')) {
      checkAssignments(rawTr.effects, `${basePath}.effects`, 'effects');
    }

    if (allowChoiceAssessments) {
      checkGraphTransitionChoiceAssessment(rawTr, index, pushGraphError);
    }
  });
  if (allowChoiceAssessments) {
    checkGraphChoiceAssessments(rawGraph, pushGraphError);
  }
  checkPortablePictureDecisions(rawGraph, getDoc(pointerMap, 'orchestration.screenplay'), pushGraphError);
}

const STORYWORLD_ENTITY_TYPES = new Set(['character', 'story_event', 'thematic_throughline', 'story_object', 'story_fact', 'scenic_element']);
const PLANE_SPECIFIC_DUPLICATE_TYPES = new Set([
  'screenplay_block', 'packet', 'infographic', 'location', 'character_relation', 'story_path',
  'dramatic_promise', 'plot_thread', 'moodboard',
]);

const WAVE2_REFERENCE_KINDS = new Map([
  ['reveals_fact', 'story_fact'],
  ['requires_known_fact', 'story_fact'],
  ['fact_learner_character', 'character'],
  ['fact_known_from_start_by', 'character'],
  ['scene_at_location', 'location'],
  ['tension_backed_by_evidence', 'evidence'],
  ['promise_backed_by_evidence', 'evidence'],
  ['wording_backed_by_evidence', 'evidence'],
  ['event_backed_by_evidence', 'evidence'],
  ['fact_backed_by_evidence', 'evidence'],
  ['theme_backed_by_evidence', 'evidence'],
  ['relation_backed_by_evidence', 'evidence'],
  ['scene_intent_backed_by_evidence', 'evidence'],
  ['scene_account_backed_by_evidence', 'evidence'],
]);

const STORYWORLD_EXPLICIT_REF_RELATIONS = new Set([
  'scene_intent_character',
  'scene_intent_opposed_by',
  'scene_viewpoint_character',
  'scene_account_source',
  'scene_account_fact',
  'appears_in_scene',
  'occurs_in_scene',
  'occurs_on_transition',
  'appears_on_transition',
  'event_at_location',
  'requires_character',
  'requires_event',
  'assumes_concept',
  'assumption_backed_by_evidence',
]);

/**
 * @param {string} pointerLabel
 * @param {string} yamlPath
 * @returns {string}
 */
function formatTypedRefLocation(pointerLabel, yamlPath) {
  const normalized = yamlPath.replace(/(\[\d+\])\./g, '.$1.');
  return `${pointerLabel}.${normalized}`;
}

/**
 * Validate storyworld and audience-assumption cross-record invariants.
 *
 * @param {ReadonlyMap<string, any>} pointerMap
 * @param {readonly any[]} entityOccurrences
 * @param {readonly any[]} references
 * @param {any[]} findings
 * @param {{ sceneOwnedPresence?: boolean, authoredAddress?: (label: string, file: string, path: string) => string }} [options]
 */
function collectStoryworldFindings(pointerMap, entityOccurrences, references, findings, options = {}) {
  /** @type {Map<string, Set<string>>} */
  const kindsById = new Map();
  /** @type {Map<string, number>} */
  const countByKindAndId = new Map();

  for (const occ of entityOccurrences) {
    let kinds = kindsById.get(occ.id);
    if (!kinds) {
      kinds = new Set();
      kindsById.set(occ.id, kinds);
    }
    kinds.add(occ.entityType);
    const key = `${occ.entityType}\u0000${occ.id}`;
    countByKindAndId.set(key, (countByKindAndId.get(key) ?? 0) + 1);
  }

  /**
   * @param {unknown} rawTarget
   * @param {string} expectedKind
   * @param {string} file
   * @param {string} yamlPath
   * @param {string} pointerLabel
   * @returns {string | null}
   */
  const checkTypedRef = (rawTarget, expectedKind, file, yamlPath, pointerLabel) => {
    if (typeof rawTarget !== 'string' || rawTarget.length === 0) {
      return null;
    }
    const count = countByKindAndId.get(`${expectedKind}\u0000${rawTarget}`) ?? 0;
    if (count === 1) {
      return rawTarget;
    }
    const loc = formatTypedRefLocation(pointerLabel, options.authoredAddress?.(pointerLabel, file, yamlPath) ?? yamlPath);
    if (count > 1) {
      findings.push({
        layer: 'reference',
        code: 'ambiguous_reference',
        severity: 'error',
        file,
        path: yamlPath,
        pointerLabel,
        section: 'cross',
        message: `Ambiguous reference '${rawTarget}' (${expectedKind}) at ${loc}`,
      });
      return null;
    }
    const actualKinds = kindsById.get(rawTarget);
    if (actualKinds && actualKinds.size > 0) {
      const found = [...actualKinds].sort((a, b) => a.localeCompare(b)).join(', ');
      findings.push({
        layer: 'reference',
        code: 'invalid_reference_kind',
        severity: 'error',
        file,
        path: yamlPath,
        pointerLabel,
        section: 'cross',
        message: `Invalid reference '${rawTarget}' at ${loc}: expected ${expectedKind}, found ${found}`,
      });
      return null;
    }
    findings.push({
      layer: 'reference',
      code: 'missing_reference',
      severity: 'error',
      file,
      path: yamlPath,
      pointerLabel,
      section: 'cross',
      message: `Missing reference '${rawTarget}' (${expectedKind}) at ${loc}`,
    });
    return null;
  };

  for (const ref of references) {
    const expectedKind = WAVE2_REFERENCE_KINDS.get(ref.relationType);
    if (expectedKind) {
      checkTypedRef(ref.targetId, expectedKind, ref.location.file, ref.location.path, ref.pointerLabel);
    }
  }

  const intentDoc = getDoc(pointerMap, 'intent');
  const audience = isRecord(intentDoc?.audience) ? intentDoc.audience : undefined;
  const assumedConcepts = Array.isArray(audience?.assumed_concepts)
    ? audience.assumed_concepts
    : [];
  if (assumedConcepts.length > 0) {
    const intentFile = getFile(pointerMap, 'intent');
    /** @type {Set<string>} */
    const seenAssumed = new Set();
    assumedConcepts.forEach((rawAssumption, idx) => {
      if (!isRecord(rawAssumption)) {
        return;
      }
      const basePath = `audience.assumed_concepts[${idx}]`;
      const rawConcept = rawAssumption.concept;
      checkTypedRef(rawConcept, 'concept', intentFile, `${basePath}.concept`, 'intent');
      if (typeof rawConcept === 'string' && rawConcept.length > 0) {
        if (seenAssumed.has(rawConcept)) {
          findings.push({
            layer: 'storyworld',
            code: 'intent_duplicate_assumed_concept',
            severity: 'error',
            file: intentFile,
            path: `${basePath}.concept`,
            pointerLabel: 'intent',
            section: 'cross',
            message: `Audience assumed_concepts names concept '${rawConcept}' more than once`,
          });
        } else {
          seenAssumed.add(rawConcept);
        }
      }
      const rawEvidence = Array.isArray(rawAssumption.evidence) ? rawAssumption.evidence : [];
      rawEvidence.forEach((evRef, evIdx) => {
        checkTypedRef(evRef, 'evidence', intentFile, `${basePath}.evidence[${evIdx}]`, 'intent');
      });
    });
  }

  const scenesLabel = 'orchestration.scenes';
  const scenesFile = getFile(pointerMap, scenesLabel);
  const sceneRows = getDoc(pointerMap, scenesLabel)?.scenes;
  if (Array.isArray(sceneRows)) {
    sceneRows.forEach((scene, index) => {
      if (!isRecord(scene)) {
        return;
      }
      checkSceneAnnotations(scene, `scenes[${index}]`,
        (target, kind, yamlPath) => checkTypedRef(target, kind, scenesFile, yamlPath, scenesLabel),
        (code, yamlPath, message) => findings.push({
          layer: 'storyworld', code, severity: 'error', file: scenesFile, path: yamlPath,
          pointerLabel: scenesLabel, section: 'cross', message,
        }));
    });
  }

  const storyworldDoc = getDoc(pointerMap, 'knowledge.storyworld');
  if (!storyworldDoc) {
    return;
  }

  const swFile = getFile(pointerMap, 'knowledge.storyworld');
  /**
   * @param {string} code
   * @param {string} yamlPath
   * @param {string} message
   */
  const pushSwError = (code, yamlPath, message) => {
    findings.push({
      layer: 'storyworld',
      code,
      severity: 'error',
      file: swFile,
      path: yamlPath,
      pointerLabel: 'knowledge.storyworld',
      section: 'cross',
      message: `Storyworld: ${message}`,
    });
  };

  const scenesDoc = getDoc(pointerMap, 'orchestration.scenes');
  const hasGraph = Boolean(scenesDoc && hasOwn(scenesDoc, 'graph'));
  const rawGraph = hasGraph && isRecord(scenesDoc?.graph) ? scenesDoc.graph : null;
  const declaredStateKeys = new Set(
    rawGraph && isRecord(rawGraph.state) ? Object.keys(rawGraph.state) : [],
  );

  /** @type {Map<string, number>} */
  const transitionCounts = new Map();
  /** @type {Map<string, Record<string, unknown>>} */
  const transitionCandidates = new Map();
  const rawTransitions = Array.isArray(rawGraph?.transitions) ? rawGraph.transitions : [];
  for (const rawTr of rawTransitions) {
    if (!isRecord(rawTr) || typeof rawTr.id !== 'string' || rawTr.id.length === 0) {
      continue;
    }
    const trId = rawTr.id;
    transitionCounts.set(trId, (transitionCounts.get(trId) ?? 0) + 1);
    transitionCandidates.set(trId, rawTr);
  }
  /** @type {Map<string, Record<string, unknown>>} */
  const transitionsById = new Map();
  for (const [trId, tr] of transitionCandidates.entries()) {
    if (transitionCounts.get(trId) === 1) {
      transitionsById.set(trId, tr);
    }
  }

  checkStoryTime(storyworldDoc, transitionsById, (target, kind, path) =>
    checkTypedRef(target, kind, swFile, path, 'knowledge.storyworld'), pushSwError);

  /** @type {Set<string>} */
  const seenCharacterIds = new Set();
  const rawCharacters = Array.isArray(storyworldDoc.characters) ? storyworldDoc.characters : [];
  rawCharacters.forEach((rawChar, cIdx) => {
    if (!isRecord(rawChar)) {
      return;
    }
    const charId = rawChar.id;
    if (typeof charId === 'string' && charId.length > 0) {
      if (seenCharacterIds.has(charId)) {
        pushSwError(
          'storyworld_duplicate_character_id',
          `characters[${cIdx}].id`,
          `duplicate character ID '${charId}'`,
        );
      } else {
        seenCharacterIds.add(charId);
      }
    }

    if (!options.sceneOwnedPresence) {
      checkAppearanceEntries(rawChar, cIdx, {
        hasGraph,
        transitions: transitionsById,
        checkRef: (target, kind, path) => checkTypedRef(target, kind, swFile, path, 'knowledge.storyworld'),
        issue: pushSwError,
      });
    }
  });

  /** @type {Set<string>} */
  const seenEventIds = new Set();
  /** @type {Map<string, { reqs: string[], index: number }>} */
  const eventDeps = new Map();
  const rawEvents = Array.isArray(storyworldDoc.story_events) ? storyworldDoc.story_events : [];
  const rawFacts = Array.isArray(storyworldDoc.story_facts) ? storyworldDoc.story_facts : [];
  const rawRelations = Array.isArray(storyworldDoc.character_relations) ? storyworldDoc.character_relations : [];
  const context = { file: swFile, pointerLabel: 'knowledge.storyworld' };
  findings.push(...checkStoryFactsStatic(rawFacts, rawEvents, context));
  findings.push(...checkKinshipRelations(rawRelations, context));
  const geography = indexLocationGeography(storyworldDoc, { storyworldFile: swFile });
  checkEventLocations(
    rawEvents, getDoc(pointerMap, 'orchestration.screenplay'), rawTransitions, pushSwError,
    scenesDoc, geography, getDoc(pointerMap, 'delivery.variants'),
  );
  rawEvents.forEach((rawEvent, eIdx) => {
    if (!isRecord(rawEvent)) {
      return;
    }
    const eventId = rawEvent.id;
    const eventLabel = typeof eventId === 'string' && eventId.length > 0 ? eventId : '?';
    if (typeof eventId === 'string' && eventId.length > 0) {
      if (seenEventIds.has(eventId)) {
        pushSwError(
          'storyworld_duplicate_event_id',
          `story_events[${eIdx}].id`,
          `duplicate story event ID '${eventId}'`,
        );
      } else {
        seenEventIds.add(eventId);
      }
    }

    checkTypedRef(
      rawEvent.occurs_in,
      'scene',
      swFile,
      `story_events[${eIdx}].occurs_in`,
      'knowledge.storyworld',
    );
    checkTypedRef(
      rawEvent.location_ref,
      'location',
      swFile,
      `story_events[${eIdx}].location_ref`,
      'knowledge.storyworld',
    );

    const rawReqChars = Array.isArray(rawEvent.required_characters)
      ? rawEvent.required_characters
      : [];
    rawReqChars.forEach((chrRef, rIdx) => {
      checkTypedRef(
        chrRef,
        'character',
        swFile,
        `story_events[${eIdx}].required_characters[${rIdx}]`,
        'knowledge.storyworld',
      );
    });

    /** @type {string[]} */
    const resolvedReqEvents = collectDependencyEndpoints(
      readEventDependencies(rawEvent.requires_events),
      (dependency) => checkTypedRef(
        dependency.rawEventRef,
        'story_event',
        swFile,
        `story_events[${eIdx}].requires_events[${dependency.index}]${dependency.refPathSuffix}`,
        'knowledge.storyworld',
      ),
      (dependency, resolved) => pushSwError(
        'duplicate_event_dependency',
        `story_events[${eIdx}].requires_events[${dependency.index}]`,
        `event '${eventLabel}' lists dependency '${resolved}' more than once`,
      ),
    );
    if (typeof eventId === 'string' && eventId.length > 0 && !eventDeps.has(eventId)) {
      eventDeps.set(eventId, { reqs: resolvedReqEvents, index: eIdx });
    }

    const hasOnTransitions =
      hasOwn(rawEvent, 'on_transitions') && rawEvent.on_transitions !== undefined;
    const hasRecordedBy = hasOwn(rawEvent, 'recorded_by') && rawEvent.recorded_by !== undefined;

    if (hasOnTransitions && !hasGraph) {
      pushSwError(
        'storyworld_on_transitions_requires_graph',
        `story_events[${eIdx}].on_transitions`,
        `event '${eventLabel}' declares on_transitions without orchestration.scenes.graph`,
      );
    }
    if (hasRecordedBy && !hasGraph) {
      pushSwError(
        'storyworld_recorded_by_requires_graph',
        `story_events[${eIdx}].recorded_by`,
        `event '${eventLabel}' declares recorded_by without orchestration.scenes.graph`,
      );
    }

    if (!hasGraph) {
      return;
    }

    /** @type {Array<{ id: string, tr: Record<string, unknown> }>} */
    const resolvedTransitions = [];
    if (hasOnTransitions) {
      const rawOnTransitions = Array.isArray(rawEvent.on_transitions)
        ? rawEvent.on_transitions
        : [];
      const rawOccursIn =
        typeof rawEvent.occurs_in === 'string' && rawEvent.occurs_in.length > 0
          ? rawEvent.occurs_in
          : null;
      rawOnTransitions.forEach((trRef, tIdx) => {
        const trPath = `story_events[${eIdx}].on_transitions[${tIdx}]`;
        const resolvedTrId = checkTypedRef(trRef, 'transition', swFile, trPath, 'knowledge.storyworld');
        if (resolvedTrId === null) {
          return;
        }
        const tr = transitionsById.get(resolvedTrId);
        if (!tr) {
          return;
        }
        resolvedTransitions.push({ id: resolvedTrId, tr });
        if (rawOccursIn !== null && tr.from !== rawOccursIn && tr.to !== rawOccursIn) {
          pushSwError(
            'storyworld_detached_transition',
            trPath,
            `event '${eventLabel}' (occurs_in '${rawOccursIn}') lists transition '${resolvedTrId}' (${String(tr.from ?? '?')} -> ${String(tr.to ?? '?')}), which neither enters nor leaves '${rawOccursIn}'`,
          );
        }
      });
    }

    if (hasRecordedBy) {
      const rawRecordedBy = Array.isArray(rawEvent.recorded_by) ? rawEvent.recorded_by : [];
      rawRecordedBy.forEach((stateKey, kIdx) => {
        if (typeof stateKey !== 'string' || stateKey.length === 0) {
          return;
        }
        const keyPath = `story_events[${eIdx}].recorded_by[${kIdx}]`;
        if (!declaredStateKeys.has(stateKey)) {
          pushSwError(
            'storyworld_unknown_state_key',
            keyPath,
            `event '${eventLabel}' recorded_by references undeclared graph state key '${stateKey}'`,
          );
          return;
        }
        if (hasOnTransitions && resolvedTransitions.length > 0) {
          for (const { id: trId, tr } of resolvedTransitions) {
            const effects = isRecord(tr.effects) ? tr.effects : null;
            if (!effects || !hasOwn(effects, stateKey)) {
              pushSwError(
                'storyworld_incomplete_effects',
                keyPath,
                `event '${eventLabel}' lists transition '${trId}' whose effects do not assign recorded_by key '${stateKey}'`,
              );
            }
          }
        }
      });
    }
  });

  /** @type {Map<string, 0 | 1 | 2>} */
  const color = new Map();
  /** @type {string[]} */
  const stack = [];
  /** @type {Set<string>} */
  const reportedCycles = new Set();

  /** @param {string} eventId */
  const dfs = (eventId) => {
    color.set(eventId, 1);
    stack.push(eventId);
    const entry = eventDeps.get(eventId);
    const reqs = entry?.reqs ?? [];
    for (const nextId of reqs) {
      const nextColor = color.get(nextId) ?? 0;
      if (nextColor === 1) {
        const cycleStart = stack.indexOf(nextId);
        const cycleNodes = stack.slice(cycleStart);
        let minIdx = 0;
        for (let i = 1; i < cycleNodes.length; i += 1) {
          if (cycleNodes[i].localeCompare(cycleNodes[minIdx]) < 0) {
            minIdx = i;
          }
        }
        const canonical = [...cycleNodes.slice(minIdx), ...cycleNodes.slice(0, minIdx)].join('->');
        if (!reportedCycles.has(canonical)) {
          reportedCycles.add(canonical);
          const cycleDisplay = [...cycleNodes, nextId].join(' -> ');
          const targetIdx = eventDeps.get(nextId)?.index ?? 0;
          pushSwError(
            'storyworld_event_dependency_cycle',
            `story_events[${targetIdx}].requires_events`,
            `cyclic requires_events dependency detected (${cycleDisplay})`,
          );
        }
      } else if (nextColor === 0 && eventDeps.has(nextId)) {
        dfs(nextId);
      }
    }
    stack.pop();
    color.set(eventId, 2);
  };

  for (const eventId of eventDeps.keys()) {
    if ((color.get(eventId) ?? 0) === 0) {
      dfs(eventId);
    }
  }
}

const MAX_CONSEQUENCE_CONFIGURATIONS = 10_000;

/**
 * Prove that a legal route prefix contains both the choice and the event, in either telling order.
 * @param {ReturnType<typeof createDeliveryGraph>} engine
 * @param {string} entry
 * @param {string} choice
 * @param {Record<string, unknown>} event
 */
function proveChoiceConsequence(engine, entry, choice, event) {
  /** @typedef {{scene: string, segment: unknown, arrival: string | null, state: Map<string, unknown>,
   *   choiceSeen: boolean, eventSeen: boolean}} Position */
  /** @type {Position[]} */
  const pending = [];
  const seen = new Set();
  const stateKeys = [...engine.initial.keys()].sort();
  let cutoff = false;
  /** @param {Position} position @param {string | null} departure */
  const occurrences = (position, departure) => locateEventOnRoute(event, [{
    scene_id: position.scene, arrival: position.arrival, departure, visitNumber: 1,
  }]);
  /** @param {Position} position */
  const enqueue = (position) => {
    const key = JSON.stringify([
      position.scene, position.segment, position.arrival, position.choiceSeen, position.eventSeen,
      stateKeys.map((name) => position.state.get(name)),
    ]);
    if (seen.has(key)) return;
    if (seen.size >= MAX_CONSEQUENCE_CONFIGURATIONS) {
      cutoff = true;
      return;
    }
    seen.add(key);
    pending.push(position);
  };
  const initial = {
    scene: entry, segment: null, arrival: null, state: engine.initial, choiceSeen: false, eventSeen: false,
  };
  if (occurrences(initial, null) === null) return 'unplaced_off_screen';
  enqueue(initial);
  for (let cursor = 0; cursor < pending.length; cursor += 1) {
    const position = pending[cursor];
    const eventSeen = position.eventSeen || Boolean(occurrences(position, null)?.length);
    if (position.choiceSeen && eventSeen) return 'witnessed';
    for (const move of engine.moves(position.scene, position.segment, position.state)) {
      if (typeof move.id !== 'string' || typeof move.to !== 'string') continue;
      const choiceSeen = position.choiceSeen || move.id === choice;
      const eventSeenOnDeparture = eventSeen || Boolean(occurrences(position, move.id)?.length);
      const next = {
        scene: move.to, segment: move.to_segment ?? null,
        // A self-loop counts as the departure of the visit it leaves.
        arrival: move.to === position.scene ? null : move.id,
        state: applyDeliveryEffects(position.state, move.effects),
        choiceSeen, eventSeen: eventSeenOnDeparture,
      };
      if (choiceSeen && (eventSeenOnDeparture || occurrences(next, null)?.length)) return 'witnessed';
      enqueue(next);
    }
  }
  return cutoff ? 'configuration_limit' : 'unreachable';
}

/**
 * Check CQ-S6 graph requirements on untold events using the same arrival-group order as Core.
 * A need on arrival occurs before an off-screen requirement in that same arrival group.
 * @param {Record<string, unknown>[]} events
 * @param {Record<string, unknown>} graph
 * @param {Record<string, unknown> | undefined} screenplay
 */
function evaluateUntoldGraphRequirements(events, graph, screenplay) {
  const engine = createDeliveryGraph(graph, screenplay);
  const transitionsById = new Map(engine.transitions.map((move) => [move.id, move]));
  const untoldById = new Map(events.filter((event) => event.untold).map((event) => [event.id, event]));
  return events.flatMap((event) => {
    if (typeof event.occurs_in !== 'string') {
      return [];
    }
    const dependencies = readValidEventDependencyRefs(event.requires_events);
    return dependencies.flatMap(/** @returns {Array<{
      event_id: unknown,
      required_event_id: string,
      status: string,
      reason?: string,
      witness?: { transitionIds: unknown[] },
    }>} */ (id) => {
      const required = untoldById.get(id);
      if (!required) {
        return [];
      }
      const row = { event_id: event.id, required_event_id: id };
      const placements = new Set(Array.isArray(required.on_transitions) ? required.on_transitions : []);
      if (required.untold === 'backstory' || placements.size === 0) {
        return [{ ...row, status: 'satisfied', reason: 'untold' }];
      }
      const targets = new Set([...placements].map((transitionId) => transitionsById.get(transitionId)?.to));
      if (targets.size !== 1 || targets.has(undefined)) {
        return [{ ...row, status: 'skipped' }];
      }
      return [{ ...row, ...searchUntoldRequirement(engine, graph.entry, event, placements) }];
    });
  });
}

/**
 * @param {ReturnType<typeof createDeliveryGraph>} engine
 * @param {unknown} entry
 * @param {Record<string, unknown>} event
 * @param {Set<unknown>} placements
 */
function searchUntoldRequirement(engine, entry, event, placements) {
  const scope = new Set(Array.isArray(event.on_transitions) ? event.on_transitions : []);
  const queue = [{ scene: entry, segment: /** @type {unknown} */ (null), state: engine.initial, known: false, transitions: /** @type {unknown[]} */ ([]) }];
  const visited = new Set();
  const configurationLimit = 10_000;
  let reached = entry === event.occurs_in && scope.size === 0;
  if (reached) {
    return { status: 'violation', witness: { transitionIds: [] } };
  }
  for (let index = 0; index < queue.length; index += 1) {
    const node = queue[index];
    const assignments = [...node.state.entries()].sort(([left], [right]) => left.localeCompare(right));
    const key = JSON.stringify([node.scene, node.segment, assignments, node.known]);
    if (visited.has(key)) {
      continue;
    }
    if (visited.size >= configurationLimit) {
      return { status: 'incomplete' };
    }
    visited.add(key);
    for (const move of engine.moves(node.scene, node.segment, node.state)) {
      const transitions = [...node.transitions, move.id];
      const needOnDeparture = event.occurs_in === move.from && scope.has(move.id);
      const needOnArrival = event.occurs_in === move.to &&
        (scope.size === 0 || (move.to !== move.from && scope.has(move.id)));
      const knownBeforeArrival = node.known || (move.to === move.from && placements.has(move.id));
      if ((needOnDeparture && !node.known) || (needOnArrival && !knownBeforeArrival)) {
        return { status: 'violation', witness: { transitionIds: transitions } };
      }
      reached ||= needOnDeparture || needOnArrival;
      queue.push({
        scene: move.to,
        segment: move.to_segment,
        state: applyDeliveryEffects(node.state, move.effects),
        known: node.known || placements.has(move.id),
        transitions,
      });
    }
  }
  return { status: reached ? 'satisfied' : 'unreachable' };
}

/**
 * Evaluate authored deliveries. The structural report can still validate a model with no selected
 * route, while route verdicts carry the delivery that supplied their telling order.
 * @param {ReadonlyMap<string, any>} pointerMap
 */
function collectWave2DeliveryResults(pointerMap) {
  const storyworld = getDoc(pointerMap, 'knowledge.storyworld');
  const scenesDoc = getDoc(pointerMap, 'orchestration.scenes');
  const events = (Array.isArray(storyworld?.story_events) ? storyworld.story_events : []).filter(isRecord);
  const characters = Array.isArray(storyworld?.characters) ? storyworld.characters : [];
  const facts = Array.isArray(storyworld?.story_facts) ? storyworld.story_facts : [];
  const variantsDoc = getDoc(pointerMap, 'delivery.variants');
  const screenplay = getDoc(pointerMap, 'orchestration.screenplay');
  const graph = isRecord(scenesDoc?.graph) ? scenesDoc.graph : undefined;
  const variants = (Array.isArray(variantsDoc?.variants) ? variantsDoc.variants : []).filter(isRecord);
  const scenes = (Array.isArray(scenesDoc?.scenes) ? scenesDoc.scenes : []).filter(isRecord);
  if (facts.length === 0 &&
    !events.some((event) => event.untold || event.modality) &&
    !characters.some((character) => isRecord(character) && character.steadfast)) {
    return {};
  }

  return {
    character_change: classifyCharacterChange(characters),
    story_graph_event_requirements: graph ? evaluateUntoldGraphRequirements(events, graph, screenplay) : [],
    story_deliveries: (variants.length > 0 ? variants : [{ path_ref: graph?.main_path }]).map((variant) => {
      const deliveryId = typeof variant.id === 'string' ? variant.id : undefined;
      const selection = isRecord(variant.scene_selection) ? variant.scene_selection : undefined;
      const selected = Array.isArray(selection?.scene_ids) ? selection.scene_ids : [];
      const sceneIds = selected.length > 0 ? selected : orderDeliveryScenes(scenes);
      const visits = hasOwn(scenesDoc ?? {}, 'graph')
        ? declaredPathVisits(scenesDoc, variant.path_ref, { screenplay })
        : sceneIds.map((sceneId, index) => ({
            scene_id: sceneId, arrival: null, departure: null, visitNumber: index + 1,
          }));
      return {
        delivery_id: deliveryId ?? null,
        event_requirements: visits ? evaluateDeliveryEventRequirements(events, visits) : [],
        story_knowledge: evaluateStoryKnowledge(facts, events, visits ?? [], {
          deliveryId,
          proven: visits !== null,
          storyworldFile: getFile(pointerMap, 'knowledge.storyworld'),
        }),
      };
    }),
  };
}

/**
 * @param {Record<string, unknown>[]} events
 * @param {Parameters<typeof locateEventOnRoute>[1]} visits
 */
function evaluateDeliveryEventRequirements(events, visits) {
  const eventById = new Map(events.map((event) => [event.id, event]));
  return events.flatMap((event) => {
    if (typeof event.occurs_in !== 'string') {
      return [];
    }
    const dependencies = readValidEventDependencyRefs(event.requires_events);
    const needIndex = visits.findIndex((visit) => visit.scene_id === event.occurs_in);
    return dependencies.flatMap((id) => {
      const required = eventById.get(id);
      if (!required) {
        return [];
      }
      const row = { event_id: event.id, required_event_id: id };
      const placements = required.untold ? locateEventOnRoute(required, visits) : [];
      if (required.untold === 'backstory' || placements === null) {
        return [{ ...row, status: 'satisfied', reason: 'untold' }];
      }
      if (needIndex === -1) {
        return [{ ...row, status: 'skipped' }];
      }
      const requiredIndex = required.untold
        ? (placements[0]?.visitIndex ?? -1)
        : visits.findIndex((visit) => visit.scene_id === required.occurs_in);
      if (requiredIndex >= 0 && requiredIndex < needIndex) {
        return [{ ...row, status: 'satisfied' }];
      }
      const reason = required.untold === 'off_screen' || requiredIndex === -1
        ? 'absent_in_delivery'
        : 'not_earlier';
      return [{ ...row, status: 'violation', reason }];
    });
  });
}

/**
 * The material a film cut holds outside its scenes, in screen order.
 * @param {Record<string, unknown>} variant
 */
function readOutsideScenes(variant) {
  const film = isRecord(variant['film']) ? variant['film'] : undefined;
  const raw = Array.isArray(film?.['outside_scenes']) ? film['outside_scenes'] : [];
  /** @type {Array<{ index: number, afterSceneRef: string | null, seconds: number }>} */
  const result = [];
  raw.forEach((entry, index) => {
    if (!isRecord(entry) || typeof entry['seconds'] !== 'number') {
      return;
    }
    const after = entry['after_scene_ref'];
    result.push({
      index,
      afterSceneRef: typeof after === 'string' && after.length > 0 ? after : null,
      seconds: entry['seconds'],
    });
  });
  return result;
}

/**
 * @param {ReadonlyMap<string, any>} pointerMap
 * @param {any[]} findings
 * @param {boolean} [checkChoiceAssessments]
 * @param {{ readAloneSkipsTimeboxChecks?: boolean, normalizedModel?: any }} [options]
 */
function collectVariantFindings(pointerMap, findings, checkChoiceAssessments = false, options = {}) {
  const readAloneSkipsTimeboxChecks = options.readAloneSkipsTimeboxChecks === true;
  const normalizedModel = options.normalizedModel ?? null;
  const variantsDoc = getDoc(pointerMap, 'delivery.variants');
  if (!variantsDoc) {
    return;
  }

  const file = getFile(pointerMap, 'delivery.variants');
  const scenesDoc = getDoc(pointerMap, 'orchestration.scenes');
  if (checkChoiceAssessments) {
    checkVariantChoiceAssessments(variantsDoc, scenesDoc, (code, fieldPath, message) => {
      findings.push({
        layer: 'variant',
        code,
        severity: 'warning',
        file,
        path: fieldPath,
        pointerLabel: 'delivery.variants',
        section: 'warnings',
        message,
      });
    });
  }
  /** @type {Map<string, Record<string, unknown>>} */
  const scenes = new Map();
  const rawScenes = Array.isArray(scenesDoc?.scenes) ? scenesDoc.scenes : [];
  for (const scene of rawScenes) {
    if (isRecord(scene) && typeof scene.id === 'string') {
      scenes.set(scene.id, scene);
    }
  }

  const variants = Array.isArray(variantsDoc.variants) ? variantsDoc.variants : [];
  variants.forEach((rawVariant, variantIndex) => {
    if (!isRecord(rawVariant)) {
      return;
    }
    const basePath = `variants[${variantIndex}]`;
    const label = `${String(rawVariant.id ?? '?')} (${String(rawVariant.name ?? 'unnamed')})`;
    const selection = isRecord(rawVariant.scene_selection) ? rawVariant.scene_selection : {};
    if (normalizedModel && typeof rawVariant.path_ref === 'string') {
      const pathRef = rawVariant.path_ref;
      const declared = Object.hasOwn(normalizedModel.paths, pathRef);
      if (!declared || normalizedModel.paths[pathRef] === null) {
        const path = `${basePath}.path_ref`;
        const pointerLabel = 'delivery.variants';
        findings.push({
          layer: declared ? 'graph' : 'reference',
          code: declared ? 'graph_path_not_replayable' : 'missing_reference',
          severity: 'error',
          file, path, pointerLabel,
          section: 'cross',
          message: declared
            ? `Variant ${label}: path ${pathRef} cannot be replayed from the story graph entry`
            : `Missing reference '${pathRef}' at ${formatRefLocation({ pointerLabel, location: { path } })}`,
        });
        return;
      }
    }
    const selected = selectedVariantScenes(rawVariant, normalizedModel);

    /** @type {Set<string>} */
    const seen = new Set();
    selected.ids?.forEach((id, selIdx) => {
      if (typeof id !== 'string') {
        return;
      }
      if (selected.field === 'scene_selection.scene_ids' && seen.has(id)) {
        findings.push({
          layer: 'variant',
          code: 'variant_duplicate_scene',
          severity: 'error',
          file,
          path: `${basePath}.scene_selection.scene_ids[${selIdx}]`,
          pointerLabel: 'delivery.variants',
          section: 'cross',
          message: `Variant ${label}: scene ${id} is selected more than once`,
        });
      }
      seen.add(id);
    });

    /** @type {Map<string, Record<string, unknown>>} */
    const overrides = new Map();
    const rawOverrides = Array.isArray(selection.overrides) ? selection.overrides : [];
    rawOverrides.forEach((rawOverride, ovIdx) => {
      if (!isRecord(rawOverride)) {
        return;
      }
      const ref = rawOverride.scene_ref;
      if (typeof ref !== 'string' || !ref) {
        return;
      }
      if (!seen.has(ref)) {
        findings.push({
          layer: 'variant',
          code: 'variant_override_unselected_scene',
          severity: 'error',
          file,
          path: `${basePath}.scene_selection.overrides[${ovIdx}].scene_ref`,
          pointerLabel: 'delivery.variants',
          section: 'cross',
          message:
            `Variant ${label}: override targets scene ${ref}, which this variant does not deliver - ` +
            `it would have no effect`,
        });
        return;
      }
      overrides.set(ref, rawOverride);
    });

    const outsideRows = readOutsideScenes(rawVariant);
    if (outsideRows.length > 0) {
      const visits = normalizedModel && typeof rawVariant.path_ref === 'string'
        ? normalizedModel.paths[rawVariant.path_ref]?.visits.map((visit) => visit.sceneId)
        : declaredPathVisits(scenesDoc, rawVariant.path_ref)?.map((visit) => visit.scene_id);
      const delivered = visits ??
        (seen.size > 0 ? [...seen] : [...scenes.keys()]);
      for (const row of outsideRows) {
        if (row.afterSceneRef === null) {
          continue;
        }
        const visits = delivered.filter((sceneId) => sceneId === row.afterSceneRef).length;
        const rowPath = `${basePath}.film.outside_scenes[${row.index}].after_scene_ref`;
        if (visits === 0) {
          findings.push({
            layer: 'variant',
            code: 'variant_outside_scene_unselected',
            severity: 'error',
            file,
            path: rowPath,
            pointerLabel: 'delivery.variants',
            section: 'cross',
            message: `Variant ${label}: material outside the scenes follows scene ${row.afterSceneRef}, which this variant does not deliver`,
          });
        } else if (visits > 1) {
          findings.push({
            layer: 'variant',
            code: 'variant_outside_scene_revisited',
            severity: 'error',
            file,
            path: rowPath,
            pointerLabel: 'delivery.variants',
            section: 'cross',
            message: `Variant ${label}: material outside the scenes follows scene ${row.afterSceneRef}, which this variant visits ${visits} times, so its place is ambiguous`,
          });
        }
      }
    }

    if (isUntimed(scenesDoc)) return;
    if (readAloneSkipsTimeboxChecks && rawVariant.read_alone === true) return;

    const durationMinutes = rawVariant.duration_minutes;
    if (typeof durationMinutes !== 'number') {
      return;
    }

    let sum = 0;
    /** @type {string[]} */
    const missingTimeboxes = [];
    for (const id of seen) {
      const budget = resolveEffectiveSceneBudget(scenes.get(id), overrides.get(id));
      if (budget.effective.minutes !== null) {
        sum += budget.effective.minutes;
      } else if (typeof normalizedModel?.scenes?.[id]?.durationMs === 'number') {
        sum += normalizedModel.scenes[id].durationMs / 60000;
      } else {
        missingTimeboxes.push(id);
      }
    }
    sum = Math.round(sum * 1000) / 1000;

    const omitted = [...scenes.keys()].filter((id) => !seen.has(id));
    const omittedNote = omitted.length > 0 ? `; omits ${omitted.join(', ')}` : '';

    if (missingTimeboxes.length > 0) {
      findings.push({
        layer: 'variant',
        code: 'variant_missing_timebox',
        severity: 'warning',
        file,
        path: `${basePath}.${selected.field === 'path_ref' ? 'path_ref' : 'scene_selection'}`,
        pointerLabel: 'delivery.variants',
        section: 'warnings',
        message:
          `Variant ${label}: no timebox target or measured length for ${missingTimeboxes.join(', ')}, so the sum below ` +
          `understates the run`,
      });
    }

    if (sum > durationMinutes) {
      findings.push({
        layer: 'variant',
        code: 'variant_over_duration',
        severity: 'error',
        file,
        path: `${basePath}.duration_minutes`,
        pointerLabel: 'delivery.variants',
        section: 'cross',
        message:
          `Variant ${label}: selected scenes sum to ${sum} minutes against a declared ` +
          `${durationMinutes}, over by ${sum - durationMinutes} ` +
          `(${seen.size} scene(s)${omittedNote})`,
      });
    } else if (sum < durationMinutes * 0.8) {
      findings.push({
        layer: 'variant',
        code: 'variant_under_duration',
        severity: 'warning',
        file,
        path: `${basePath}.duration_minutes`,
        pointerLabel: 'delivery.variants',
        section: 'warnings',
        message:
          `Variant ${label}: selected scenes sum to ${sum} minutes against a declared ` +
          `${durationMinutes}, leaving ${durationMinutes - sum} unfilled ` +
          `(${seen.size} scene(s)${omittedNote})`,
      });
    }
  });
}

/**
 * @param {ReadonlyMap<string, any>} pointerMap
 * @param {readonly any[]} schemaBackedPointers
 * @param {ReturnType<typeof extractNarrativeOccurrences>} occurrences
 * @param {any[]} findings
 * @param {import('./normalize-190.mjs').NormalizedNarrativeModel | null} [normalizedModel]
 * @param {(label: string, file: string, path: string) => string} [authoredAddress]
 */
function collectScriptWordFindings(pointerMap, schemaBackedPointers, occurrences, findings, normalizedModel = null, authoredAddress = undefined) {
  const scripts = loadedScripts(schemaBackedPointers);
  const optedIn = hasDeckProjection(getDoc(pointerMap, 'orchestration.scenes'));
  /** @type {Map<string, string>} */
  const scriptLabelsByLanguage = new Map();
  for (const script of scripts) {
    if (script.language && !scriptLabelsByLanguage.has(script.language)) {
      scriptLabelsByLanguage.set(script.language, script.label);
    }
  }

  /** @type {Map<string, Set<string>>} */
  const entityKinds = new Map();
  /** @type {Map<string, Set<string>>} */
  const slidesByScene = new Map();
  for (const entity of occurrences.entityOccurrences) {
    const kinds = entityKinds.get(entity.id) ?? new Set();
    kinds.add(entity.entityType);
    entityKinds.set(entity.id, kinds);
    if (entity.entityType === 'suggested_slide' && entity.parentId) {
      const slides = slidesByScene.get(entity.parentId) ?? new Set();
      slides.add(entity.id);
      slidesByScene.set(entity.parentId, slides);
    }
  }

  /** @type {Map<string, Set<string>>} */
  const targetsByScript = new Map();
  /** @type {Map<string, Set<string>>} */
  const slideWordsByScript = new Map();
  for (const ref of occurrences.references) {
    const isSlideWords = ref.relationType === 'script_words_slide';
    if (!isSlideWords && ref.relationType !== 'script_words_text') continue;

    const { file, path } = ref.location;
    const { field, pointerLabel, targetId } = ref;
    const targets = targetsByScript.get(pointerLabel) ?? new Set();
    const targetKey = `${field}:${targetId}`;
    if (targets.has(targetKey)) {
      findings.push({
        layer: 'duplicate',
        code: isSlideWords ? 'script_duplicate_slide_words' : 'script_duplicate_text_words',
        severity: 'error',
        file, path, pointerLabel, section: 'cross',
        message: `${pointerLabel} (${ref.language ?? 'unknown language'}) words ${targetId} twice in ${isSlideWords ? 'on_slide' : 'on_screen'}`,
      });
    }
    targets.add(targetKey);
    targetsByScript.set(pointerLabel, targets);
    if (!isSlideWords) continue;

    const expectedKind = field === 'scene_ref' ? 'scene' : 'suggested_slide';
    const actualKinds = entityKinds.get(targetId);
    if (!actualKinds?.has(expectedKind)) {
      const location = `${pointerLabel}.${authoredAddress?.(pointerLabel, file, path) ?? path}`;
      findings.push({
        layer: 'reference',
        code: actualKinds ? 'invalid_reference_kind' : 'missing_reference',
        severity: 'error',
        file, path, pointerLabel, section: 'cross',
        message: actualKinds
          ? `Invalid reference '${targetId}' at ${location}: expected ${expectedKind}, found ${[...actualKinds].sort().join(', ')}`
          : `Missing reference '${targetId}' (${expectedKind}) at ${location}`,
      });
      continue;
    }

    if (field === 'scene_ref') {
      const slides = slidesByScene.get(targetId);
      if (slides?.size) {
        findings.push({
          layer: 'variant',
          code: 'script_slide_words_scene_has_slides',
          severity: 'warning',
          file, path, pointerLabel, section: 'warnings',
          message: `${targetId} declares suggested slides ${[...slides].join(', ')}. Move its wording to the corresponding slide_ref entries.`,
        });
      }
      continue;
    }

    const wordedSlides = slideWordsByScript.get(pointerLabel) ?? new Set();
    wordedSlides.add(targetId);
    slideWordsByScript.set(pointerLabel, wordedSlides);
  }

  const constraints = getDoc(pointerMap, 'intent')?.['constraints'];
  const authoringLanguage = isRecord(constraints) ? constraints['language'] : undefined;
  const variants = getDoc(pointerMap, 'delivery.variants')?.['variants'];
  findings.push(...checkRecordTitles(
    occurrences, scripts, authoringLanguage, variants, getFile(pointerMap, 'delivery.variants'), normalizedModel, authoredAddress,
  ));

  if (optedIn) {
    return;
  }

  if (typeof authoringLanguage !== 'string') return;

  if (!Array.isArray(variants)) return;

  variants.forEach((variant, index) => {
    if (!isRecord(variant) || Object.hasOwn(variant, 'film')) return;
    const language = variant['language'];
    if (typeof language !== 'string' || language === authoringLanguage) return;

    const selection = selectedVariantScenes(variant, normalizedModel);
    if (!selection.ids) return;
    const scriptLabel = scriptLabelsByLanguage.get(language);
    const wordedSlides = scriptLabel ? slideWordsByScript.get(scriptLabel) : undefined;
    /** @type {Map<string, string>} */
    const missing = new Map();
    for (const sceneId of selection.ids) {
      for (const slideId of slidesByScene.get(sceneId) ?? []) {
        if (!wordedSlides?.has(slideId)) missing.set(slideId, sceneId);
      }
    }
    if (missing.size === 0) return;

    const unworded = [...missing].map(([slideId, sceneId]) => `${slideId} (${sceneId})`).join(', ');
    const scriptNote = scriptLabel ? '' : ` no script declares ${language}.`;
    findings.push({
      layer: 'variant',
      code: 'deck_slide_missing_words',
      severity: 'warning',
      file: getFile(pointerMap, 'delivery.variants'),
      path: `variants[${index}].${selection.field}`,
      pointerLabel: 'delivery.variants',
      section: 'warnings',
      message: `Deck variant ${String(variant['id'] ?? '?')} has no ${language} wording for ${unworded}.` +
        `${scriptNote} The deck uses scene text in ${authoringLanguage}.`,
    });
  });
}

/** @param {readonly any[]} schemaBackedPointers */
function loadedScripts(schemaBackedPointers) {
  return schemaBackedPointers
    .filter(
      (p) =>
        p.status === 'loaded' &&
        (p.label === 'delivery.script' || p.label.startsWith('delivery.scripts[')) &&
        isRecord(p.content),
    )
    .map((p) => {
      const doc = /** @type {Record<string, unknown>} */ (p.content);
      const voice = isRecord(doc.voice) ? doc.voice : undefined;
      return {
        label: p.label,
        file: p.location.file,
        doc,
        language: typeof p.language === 'string'
          ? p.language
          : (typeof voice?.language === 'string' ? voice.language : undefined),
      };
    });
}

/**
 * @param {ReadonlyMap<string, any>} pointerMap
 * @param {readonly any[]} schemaBackedPointers
 * @param {any[]} findings
 * @param {{ newFilmCrossSceneMessage?: boolean, normalizedModel?: any, provenance?: any }} [options]
 */
function collectFilmFindings(pointerMap, schemaBackedPointers, findings, options = {}) {
  const newFilmCrossSceneMessage = options.newFilmCrossSceneMessage === true;
  const normalizedModel = options.normalizedModel ?? null;
  const film = getDoc(pointerMap, 'orchestration.film');
  if (!film) {
    return;
  }

  const filmFile = getFile(pointerMap, 'orchestration.film');
  const variantsFile = getFile(pointerMap, 'delivery.variants');
  const COMMITTED = new Set(['rehearsed', 'delivered']);
  const SPOKEN = new Set(['recorded', 'synthesized']);

  /**
   * @param {boolean} committed
   * @param {string} code
   * @param {string} file
   * @param {string} yamlPath
   * @param {string} pointerLabel
   * @param {string} message
   */
  const pushGraded = (committed, code, file, yamlPath, pointerLabel, message) => {
    findings.push({
      layer: 'film',
      code,
      severity: committed ? 'error' : 'warning',
      file,
      path: yamlPath,
      pointerLabel,
      section: committed ? 'cross' : 'warnings',
      message,
    });
  };

  const lines = (Array.isArray(film.lines) ? film.lines : []).filter(
    (line) => isRecord(line) && typeof line.id === 'string',
  );
  const texts = (Array.isArray(film.on_screen_texts) ? film.on_screen_texts : []).filter(
    (text) => isRecord(text) && typeof text.id === 'string',
  );
  const shots = (Array.isArray(film.shots) ? film.shots : []).filter(
    (shot) => isRecord(shot) && typeof shot.id === 'string',
  );

  /** @type {Map<string, number>} */
  const lineIndex = new Map(lines.map((line, index) => [String(line.id), index]));
  /** @type {Map<string, Record<string, unknown>>} */
  const textById = new Map(texts.map((text) => [String(text.id), text]));

  /**
   * @param {Record<string, unknown>} shot
   * @returns {string[]}
   */
  const shotTexts = (shot) => {
    const visual = isRecord(shot.visual) ? shot.visual : undefined;
    if (Array.isArray(visual?.text_refs)) {
      return visual.text_refs.filter((v) => typeof v === 'string');
    }
    const card = isRecord(visual?.card) ? visual.card : undefined;
    if (Array.isArray(card?.text_refs)) {
      return card.text_refs.filter((v) => typeof v === 'string');
    }
    return [];
  };

  const scripts = loadedScripts(schemaBackedPointers);

  /** @type {Map<string, (typeof scripts)[number]>} */
  const scriptByLanguage = new Map();
  for (const script of scripts) {
    if (typeof script.language !== 'string') {
      continue;
    }
    if (scriptByLanguage.has(script.language)) {
      const existing = scriptByLanguage.get(script.language);
      findings.push({
        layer: 'film',
        code: 'film_duplicate_script_language',
        severity: 'error',
        file: script.file,
        path: 'voice.language',
        pointerLabel: script.label,
        section: 'cross',
        message:
          `Film check 5: ${script.label} and ${existing?.label ?? ''} both declare ` +
          `voice.language ${script.language}, so a cut in that language has two sets of words`,
      });
      continue;
    }
    scriptByLanguage.set(script.language, script);
  }

  const variantsDoc = getDoc(pointerMap, 'delivery.variants');
  const rawVariants = Array.isArray(variantsDoc?.variants) ? variantsDoc.variants : [];
  const filmVariants = rawVariants
    .map((variant, index) => ({ variant, index }))
    .filter((entry) => isRecord(entry.variant) && isRecord(entry.variant.film))
    .map(({ variant, index }) => {
      const selection = selectedVariantScenes(variant, normalizedModel);
      const selected = new Set((selection.ids ?? []).filter((id) => typeof id === 'string'));
      const filmBlock = /** @type {Record<string, unknown>} */ (variant.film);
      const voice = isRecord(filmBlock.voice) ? filmBlock.voice : undefined;
      return {
        variant,
        index,
        label: `${String(variant.id ?? '?')} (${String(variant.name ?? 'unnamed')})`,
        selected,
        selectionField: selection.field ?? 'scene_selection.scene_ids',
        committed: typeof variant.status === 'string' && COMMITTED.has(variant.status),
        source: typeof voice?.source === 'string' ? voice.source : undefined,
      };
    });

  /** @type {Set<string>} */
  const seenScenes = new Set();
  /** @type {string | null} */
  let previousScene = null;
  lines.forEach((line, idx) => {
    const sceneRef = String(line.scene_ref ?? '');
    if (sceneRef !== previousScene && seenScenes.has(sceneRef)) {
      findings.push({
        layer: 'film',
        code: 'film_non_contiguous_lines',
        severity: 'error',
        file: filmFile,
        path: `lines[${idx}].scene_ref`,
        pointerLabel: 'orchestration.film',
        section: 'cross',
        message:
          `Film check 2: line ${String(line.id)} (scene_ref ${sceneRef}) follows a line of another scene, ` +
          `so the lines of scene ${sceneRef} are not contiguous`,
      });
    }
    seenScenes.add(sceneRef);
    previousScene = sceneRef;
  });

  const effectiveShotScene = (/** @type {Record<string, unknown>} */ shot) => {
    const derived = normalizedModel?.shots?.[String(shot.id)]?.sceneId;
    if (typeof derived === 'string') {
      return derived;
    }
    return String(shot.scene_ref ?? '');
  };
  const scenesWithLines = new Set(lines.map((line) => String(line.scene_ref ?? '')));
  const scenesShowingText = new Set(
    shots.filter((shot) => shotTexts(shot).length > 0).map(effectiveShotScene),
  );
  for (const cut of filmVariants) {
    const silent = [...cut.selected].filter((sceneId) => {
      if (scenesWithLines.has(sceneId)) {
        return false;
      }
      if (cut.source && SPOKEN.has(cut.source)) {
        return true;
      }
      if (cut.source === 'none') {
        return !scenesShowingText.has(sceneId);
      }
      return false;
    });
    if (silent.length > 0) {
      const what = cut.source === 'none'
        ? 'no line and no shot listing a text in visual.text_refs'
        : 'no line';
      findings.push({
        layer: 'film',
        code: 'film_silent_scene',
        severity: 'warning',
        file: variantsFile,
        path: `variants[${cut.index}].${cut.selectionField}`,
        pointerLabel: 'delivery.variants',
        section: 'warnings',
        message:
          `Film check 2: variant ${cut.label}, voice.source ${cut.source}: selected scene(s) ${silent.join(', ')} ` +
          `have ${what}, so the viewer gets nothing to ${cut.source === 'none' ? 'read' : 'hear'} there`,
      });
    }
  }

  /** @type {Map<string, string[]>} */
  const coveredBy = new Map();
  const addLineOwner = (shotId, lineId) => {
    const owners = coveredBy.get(lineId) ?? [];
    owners.push(shotId);
    coveredBy.set(lineId, owners);
  };
  if (newFilmCrossSceneMessage) {
    findings.push(...checkFilmSpans190({
      filmDoc: film,
      filmFile,
      provenance: options.provenance,
      addLineOwner,
    }));
  } else {
    shots.forEach((shot, shotIdx) => {
      const spans = isRecord(shot.spans) ? shot.spans : undefined;
      const from = typeof spans?.from_line_ref === 'string' ? spans.from_line_ref : undefined;
      if (!from) {
        return;
      }
      const to = typeof spans?.to_line_ref === 'string' ? spans.to_line_ref : from;
      if (!lineIndex.has(from) || !lineIndex.has(to)) {
        return;
      }
      const start = lineIndex.get(from) ?? 0;
      const end = lineIndex.get(to) ?? 0;
      const shotId = String(shot.id);
      if (end < start) {
        findings.push({
          layer: 'film',
          code: 'film_span_backwards',
          severity: 'error',
          file: filmFile,
          path: `shots[${shotIdx}].spans`,
          pointerLabel: 'orchestration.film',
          section: 'cross',
          message: `Film check 3: shot ${shotId} spans runs backwards, from_line_ref ${from} to to_line_ref ${to}`,
        });
        return;
      }
      for (let i = start; i <= end; i += 1) {
        const line = lines[i];
        if (!line) {
          continue;
        }
        const lineId = String(line.id);
        if (line.scene_ref !== shot.scene_ref) {
          findings.push({
            layer: 'film',
            code: 'film_span_cross_scene',
            severity: 'error',
            file: filmFile,
            path: `shots[${shotIdx}].spans`,
            pointerLabel: 'orchestration.film',
            section: 'cross',
            message:
              `Film check 3: shot ${shotId} (scene_ref ${String(shot.scene_ref)}) spans line ${lineId} of scene ` +
              `${String(line.scene_ref)}, outside its own scene`,
          });
        }
        addLineOwner(shotId, lineId);
      }
    });
  }
  for (const [lineId, owners] of coveredBy) {
    if (owners.length > 1) {
      findings.push({
        layer: 'film',
        code: 'film_line_multi_shot',
        severity: 'error',
        file: filmFile,
        path: 'shots',
        pointerLabel: 'orchestration.film',
        section: 'cross',
        message: `Film check 3: line ${lineId} is covered by more than one shot (${owners.join(', ')})`,
      });
    }
  }

  /** @type {Map<string, boolean>} */
  const sceneCommitted = new Map();
  if (filmVariants.length === 0) {
    for (const sceneId of scenesWithLines) {
      sceneCommitted.set(sceneId, false);
    }
  } else {
    for (const cut of filmVariants) {
      for (const sceneId of cut.selected) {
        sceneCommitted.set(sceneId, (sceneCommitted.get(sceneId) ?? false) || cut.committed);
      }
    }
  }
  const uncovered = lines.filter(
    (line) => sceneCommitted.has(String(line.scene_ref ?? '')) && !coveredBy.has(String(line.id)),
  );
  if (uncovered.length > 0 && shots.length === 0) {
    const committed = uncovered.some((line) => sceneCommitted.get(String(line.scene_ref ?? '')));
    pushGraded(
      Boolean(committed),
      'film_no_shots',
      filmFile,
      'shots',
      'orchestration.film',
      `Film check 3: the film has no shots yet, so ${uncovered.length} line(s) are covered by no shot` +
        (committed ? ' although a cut selecting them is rehearsed or delivered' : ''),
    );
  } else if (uncovered.length > 0) {
    for (const committed of [true, false]) {
      const group = uncovered.filter(
        (line) => sceneCommitted.get(String(line.scene_ref ?? '')) === committed,
      );
      if (group.length === 0) {
        continue;
      }
      pushGraded(
        committed,
        'film_uncovered_lines',
        filmFile,
        'shots',
        'orchestration.film',
        `Film check 3: line(s) covered by no shot's spans: ${group
          .map((line) => `${String(line.id)} (${String(line.scene_ref)})`)
          .join(', ')}` +
          (committed ? ', selected by a cut that is rehearsed or delivered' : ''),
      );
    }
  }

  shots.forEach((shot, shotIdx) => {
    const shotId = String(shot.id);
    for (const textId of shotTexts(shot)) {
      const anchor = textById.get(textId)?.anchor_line_ref;
      if (typeof anchor !== 'string' || !lineIndex.has(anchor)) {
        continue;
      }
      const spans = isRecord(shot.spans) ? shot.spans : undefined;
      const from = typeof spans?.from_line_ref === 'string' ? spans.from_line_ref : undefined;
      if (!from) {
        findings.push({
          layer: 'film',
          code: 'film_anchor_no_span',
          severity: 'error',
          file: filmFile,
          path: `shots[${shotIdx}].visual`,
          pointerLabel: 'orchestration.film',
          section: 'cross',
          message: `Film check 9: shot ${shotId} shows ${textId}, whose anchor_line_ref is ${anchor}, but the shot spans no line`,
        });
        continue;
      }
      const to = typeof spans?.to_line_ref === 'string' ? spans.to_line_ref : from;
      const anchorIdx = lineIndex.get(anchor) ?? 0;
      if (!lineIndex.has(from) || !lineIndex.has(to)) {
        continue;
      }
      const fromIdx = lineIndex.get(from) ?? 0;
      const toIdx = lineIndex.get(to) ?? 0;
      if (anchorIdx < fromIdx || anchorIdx > toIdx) {
        findings.push({
          layer: 'film',
          code: 'film_anchor_outside_span',
          severity: 'error',
          file: filmFile,
          path: `shots[${shotIdx}].visual`,
          pointerLabel: 'orchestration.film',
          section: 'cross',
          message:
            `Film check 9: shot ${shotId} shows ${textId}, whose anchor_line_ref ${anchor} lies outside the ` +
            `shot's spans (${from}${to !== from ? ` to ${to}` : ''})`,
        });
      }
    }
  });

  const assetsDoc = getDoc(pointerMap, 'knowledge.assets');
  /** @type {Map<string, Record<string, unknown>>} */
  const assets = new Map(
    (Array.isArray(assetsDoc?.assets) ? assetsDoc.assets : [])
      .filter((asset) => isRecord(asset) && typeof asset.id === 'string')
      .map((asset) => [String(asset.id), asset]),
  );
  /** @type {Set<string>} */
  const reportedAnalogies = new Set();
  shots.forEach((shot, shotIdx) => {
    const visual = isRecord(shot.visual) ? shot.visual : undefined;
    const assetRef = typeof visual?.asset_ref === 'string' ? visual.asset_ref : undefined;
    const asset = assetRef ? assets.get(assetRef) : undefined;
    if (!asset || asset.kind !== 'analogy') {
      return;
    }
    const assetId = String(asset.id);
    if (reportedAnalogies.has(assetId)) {
      return;
    }
    const illustrates = isRecord(asset.illustrates) ? asset.illustrates : undefined;
    const claims = illustrates?.claims;
    if (!Array.isArray(claims) || claims.length === 0) {
      reportedAnalogies.add(assetId);
      findings.push({
        layer: 'film',
        code: 'film_analogy_missing_claim',
        severity: 'error',
        file: filmFile,
        path: `shots[${shotIdx}].visual.asset_ref`,
        pointerLabel: 'orchestration.film',
        section: 'cross',
        message: `Film check 9: asset ${assetId} of kind analogy is shown by shot ${String(shot.id)} but names no claim in illustrates.claims`,
      });
    }
  });

  const intentDoc = getDoc(pointerMap, 'intent');
  const intentConstraints = isRecord(intentDoc?.constraints) ? intentDoc.constraints : undefined;
  const timed = !isUntimed(getDoc(pointerMap, 'orchestration.scenes'));
  const intentMinutes = typeof intentConstraints?.duration_minutes === 'number'
    ? intentConstraints.duration_minutes
    : undefined;

  for (const cut of filmVariants) {
    const cutShots = shots.filter((shot) => cut.selected.has(effectiveShotScene(shot)));
    const cutLines = lines.filter((line) => cut.selected.has(String(line.scene_ref ?? '')));
    const shownTexts = [...new Set(cutShots.flatMap((shot) => shotTexts(shot)))];

    const calls = shownTexts.filter((textId) => textById.get(textId)?.role === 'call_to_action');
    if (calls.length > 1) {
      pushGraded(
        cut.committed,
        'film_multiple_cta',
        variantsFile,
        `variants[${cut.index}]`,
        'delivery.variants',
        `Film check 9: variant ${cut.label} shows ${calls.length} on-screen text(s) of role call_to_action ` +
          `in visual.text_refs (${calls.join(', ')}); a cut shows at most one`,
      );
    }

    const language = cut.variant.language;
    const script = typeof language === 'string' ? scriptByLanguage.get(language) : undefined;
    if (!script) {
      pushGraded(
        cut.committed,
        'film_missing_language_script',
        variantsFile,
        `variants[${cut.index}].language`,
        'delivery.variants',
        typeof language === 'string'
          ? `Film check 6: variant ${cut.label} is in language ${language}, and no script declares voice.language ${language}`
          : `Film check 6: variant ${cut.label} declares no language, so no script can word it`,
      );
      if (timed && cut.source && SPOKEN.has(cut.source)) {
        findings.push({
          layer: 'film',
          code: 'film_timing_no_script',
          severity: 'info',
          file: variantsFile,
          path: `variants[${cut.index}]`,
          pointerLabel: 'delivery.variants',
          section: 'info',
          message: `Film check 7: variant ${cut.label}: no running time estimated, because no script words this cut`,
        });
      }
    } else {
      const scriptBody = isRecord(script.doc.script) ? script.doc.script : undefined;
      /** @type {Map<string, string>} */
      const lineWords = new Map();
      for (const rawScene of Array.isArray(scriptBody?.scenes) ? scriptBody.scenes : []) {
        if (!isRecord(rawScene)) {
          continue;
        }
        for (const entry of Array.isArray(rawScene.lines) ? rawScene.lines : []) {
          if (isRecord(entry) && typeof entry.line_ref === 'string' && typeof entry.text === 'string') {
            lineWords.set(entry.line_ref, entry.text);
          }
        }
      }
      const textWords = new Set(
        (Array.isArray(scriptBody?.on_screen) ? scriptBody.on_screen : [])
          .filter((entry) => isRecord(entry) && typeof entry.text === 'string')
          .map((entry) => String(entry.text_ref)),
      );

      const missingLines = cutLines.filter((line) => !lineWords.has(String(line.id)));
      if (missingLines.length > 0) {
        pushGraded(
          cut.committed,
          'film_missing_line_text',
          script.file,
          'script.scenes',
          script.label,
          `Film check 6: variant ${cut.label}: ${script.label} (${String(language)}) has no text in script.scenes[].lines ` +
            `for line(s) ${missingLines
              .map((line) => `${String(line.id)} (${String(line.scene_ref)})`)
              .join(', ')}`,
        );
      }

      const missingTexts = shownTexts.filter((textId) => textById.has(textId) && !textWords.has(textId));
      if (missingTexts.length > 0) {
        pushGraded(
          cut.committed,
          'film_missing_on_screen_text',
          script.file,
          'script.on_screen',
          script.label,
          `Film check 6: variant ${cut.label}: ${script.label} (${String(language)}) has no text in script.on_screen ` +
            `for on-screen text(s) ${missingTexts.join(', ')}`,
        );
      }

      if (timed && cut.source && SPOKEN.has(cut.source)) {
        const voice = isRecord(script.doc.voice) ? script.doc.voice : undefined;
        const pacing = isRecord(voice?.pacing) ? voice.pacing : {};
        const wpm = pacing.words_per_minute_target;
        if (typeof wpm !== 'number' || wpm <= 0) {
          findings.push({
            layer: 'film',
            code: 'film_timing_no_wpm',
            severity: 'info',
            file: script.file,
            path: 'voice.pacing.words_per_minute_target',
            pointerLabel: script.label,
            section: 'info',
            message:
              `Film check 7: variant ${cut.label}: no running time estimated, because ${script.label} has no ` +
              `voice.pacing.words_per_minute_target`,
          });
        } else {
          const counted = cutLines.filter((line) => lineWords.has(String(line.id)));
          const words = counted.reduce(
            (sum, line) => sum + (lineWords.get(String(line.id)) ?? '').split(/\s+/).filter(Boolean).length,
            0,
          );
          const speech = (words / wpm) * 60;
          const pause = typeof pacing.seconds_between_lines === 'number' ? pacing.seconds_between_lines : 0;
          const pauses = Math.max(counted.length - 1, 0);
          const spanless = cutShots.filter((shot) => {
            const spans = isRecord(shot.spans) ? shot.spans : undefined;
            return !spans?.from_line_ref;
          });
          const timed = spanless.filter((shot) => typeof shot.duration_seconds === 'number');
          const timedSeconds = timed.reduce(
            (sum, shot) => sum + Number(shot.duration_seconds),
            0,
          );
          const untimed = spanless.length - timed.length;
          const transitions = cutShots.filter(
            (shot) => Boolean(shot.transition_in) && shot.transition_in !== 'cut',
          ).length;
          const notWorded = cutLines.length - counted.length;
          const outsideRows = readOutsideScenes(cut.variant);
          const outsideSeconds = outsideRows.reduce((sum, row) => sum + row.seconds, 0);
          const total = speech + pauses * pause + timedSeconds + outsideSeconds;
          const lowerBound = untimed > 0 || transitions > 0 || notWorded > 0;
          const leftOut = [
            untimed ? `${untimed} span-less shot(s) without duration_seconds` : null,
            transitions ? `${transitions} transition(s)` : null,
            notWorded ? `${notWorded} line(s) with no text` : null,
          ].filter((item) => item !== null);
          const arithmetic =
            `${words} words / ${wpm} wpm = ${speech.toFixed(1)} s + ${pauses} pause(s) x ${pause} s + ` +
            `${timed.length} span-less shot(s) with duration_seconds = ${timedSeconds} s` +
            (outsideRows.length > 0
              ? ` + ${outsideRows.length} stretch(es) outside the scenes = ${Number(outsideSeconds.toFixed(3))} s`
              : '') +
            `, total ` +
            `${total.toFixed(1)} s; ` +
            (lowerBound
              ? `a lower bound: it leaves out ${leftOut.join(', ')}, and scene holds`
              : 'scene holds are not counted');

          findings.push({
            layer: 'film',
            code: 'film_timing_estimate',
            severity: 'info',
            file: variantsFile,
            path: `variants[${cut.index}].film`,
            pointerLabel: 'delivery.variants',
            section: 'info',
            message: `Film check 7: variant ${cut.label}, voice.source ${cut.source}, spoken estimate: ${arithmetic}`,
          });

          const filmBlock = /** @type {Record<string, unknown>} */ (cut.variant.film);
          const max = filmBlock.max_seconds;
          if (typeof max === 'number' && total > max) {
            findings.push({
              layer: 'film',
              code: 'film_timing_over_max',
              severity: 'error',
              file: variantsFile,
              path: `variants[${cut.index}].film.max_seconds`,
              pointerLabel: 'delivery.variants',
              section: 'cross',
              message:
                `Film check 7: variant ${cut.label} runs at least ${total.toFixed(1)} s against film.max_seconds ` +
                `${max}, over by ${(total - max).toFixed(1)} s (${arithmetic})`,
            });
          }

          const cutMinutes = cut.variant.duration_minutes;
          const budget = typeof cutMinutes === 'number'
            ? { minutes: cutMinutes, field: 'variant duration_minutes' }
            : { minutes: intentMinutes, field: 'intent.constraints.duration_minutes' };

          if (typeof budget.minutes === 'number') {
            const target = budget.minutes * 60;
            if (total > target * 1.2) {
              findings.push({
                layer: 'film',
                code: 'film_timing_over_budget',
                severity: 'warning',
                file: variantsFile,
                path: `variants[${cut.index}].film`,
                pointerLabel: 'delivery.variants',
                section: 'warnings',
                message:
                  `Film check 7: variant ${cut.label} runs at least ${total.toFixed(1)} s, more than 20% above ` +
                  `${budget.field} (${budget.minutes} min = ${target} s)`,
              });
            } else if (total < target * 0.8) {
              const baseMessage =
                `Film check 7: variant ${cut.label} estimates ${total.toFixed(1)} s, more than 20% below ` +
                `${budget.field} (${budget.minutes} min = ${target} s)`;
              if (lowerBound) {
                findings.push({
                  layer: 'film',
                  code: 'film_timing_under_budget_lower_bound',
                  severity: 'info',
                  file: variantsFile,
                  path: `variants[${cut.index}].film`,
                  pointerLabel: 'delivery.variants',
                  section: 'info',
                  message: `${baseMessage}; not a warning, since the estimate leaves out ${leftOut.join(', ')}`,
                });
              } else {
                findings.push({
                  layer: 'film',
                  code: 'film_timing_under_budget',
                  severity: 'warning',
                  file: variantsFile,
                  path: `variants[${cut.index}].film`,
                  pointerLabel: 'delivery.variants',
                  section: 'warnings',
                  message: baseMessage,
                });
              }
            }
          }
        }
      }
    }

    if (timed && cut.source === 'none') {
      findings.push({
        layer: 'film',
        code: 'film_timing_voiceless_info',
        severity: 'info',
        file: variantsFile,
        path: `variants[${cut.index}].film`,
        pointerLabel: 'delivery.variants',
        section: 'info',
        message:
          `Film check 7: variant ${cut.label}: running time of a voiceless cut is computed by generate-film-ir ` +
          `from the film tokens; this validator does not check it`,
      });
    }
  }
}

/**
 * @param {ReadonlyMap<string, any>} pointerMap
 * @param {any[]} findings
 */
function collectPictureFindings(pointerMap, findings) {
  const assetsDoc = getDoc(pointerMap, 'knowledge.assets');
  if (!assetsDoc) {
    return;
  }
  const file = getFile(pointerMap, 'knowledge.assets');
  const assets = Array.isArray(assetsDoc.assets) ? assetsDoc.assets : [];
  assets.forEach((rawAsset, assetIdx) => {
    if (!isRecord(rawAsset)) {
      return;
    }
    const media = isRecord(rawAsset.media) ? rawAsset.media : undefined;
    const shows = isRecord(media?.shows) ? media.shows : undefined;
    const subjects = shows?.subjects;
    if (!Array.isArray(subjects)) {
      return;
    }
    /** @type {Set<string>} */
    const seen = new Set();
    subjects.forEach((rawSubject, subjectIdx) => {
      if (!isRecord(rawSubject) || typeof rawSubject.id !== 'string') {
        return;
      }
      const subjectId = rawSubject.id;
      if (seen.has(subjectId)) {
        findings.push({
          layer: 'picture',
          code: 'picture_duplicate_subject_id',
          severity: 'error',
          file,
          path: `assets[${assetIdx}].media.shows.subjects[${subjectIdx}].id`,
          pointerLabel: 'knowledge.assets',
          section: 'cross',
          message: `Picture check 1: asset ${String(rawAsset.id)} names subject ${subjectId} more than once in media.shows.subjects`,
        });
      }
      seen.add(subjectId);
    });
  });
}

/**
 * @param {ReadonlyMap<string, any>} pointerMap
 * @param {any[]} findings
 */
function collectLinkFindings(pointerMap, findings) {
  /** @type {Array<{ kind: string, entity: Record<string, unknown>, field: string, file: string, pointerLabel: string, basePath: string }>} */
  const owners = [];

  const intentDoc = getDoc(pointerMap, 'intent');
  if (intentDoc && Array.isArray(intentDoc.goals)) {
    const file = getFile(pointerMap, 'intent');
    intentDoc.goals.forEach((goal, index) => {
      if (isRecord(goal)) {
        owners.push({
          kind: 'goal',
          entity: goal,
          field: 'external_goals',
          file,
          pointerLabel: 'intent',
          basePath: `goals[${index}]`,
        });
      }
    });
  }

  const conceptsDoc = getDoc(pointerMap, 'knowledge.concepts');
  if (conceptsDoc && Array.isArray(conceptsDoc.concepts)) {
    const file = getFile(pointerMap, 'knowledge.concepts');
    conceptsDoc.concepts.forEach((concept, index) => {
      if (isRecord(concept)) {
        owners.push({
          kind: 'concept',
          entity: concept,
          field: 'external_concepts',
          file,
          pointerLabel: 'knowledge.concepts',
          basePath: `concepts[${index}]`,
        });
      }
    });
  }

  const storyworldDoc = getDoc(pointerMap, 'knowledge.storyworld');
  if (storyworldDoc && Array.isArray(storyworldDoc.characters)) {
    const file = getFile(pointerMap, 'knowledge.storyworld');
    storyworldDoc.characters.forEach((character, index) => {
      if (isRecord(character)) {
        owners.push({
          kind: 'character',
          entity: character,
          field: 'external_characters',
          file,
          pointerLabel: 'knowledge.storyworld',
          basePath: `characters[${index}]`,
        });
      }
    });
  }

  for (const { kind, entity, field, file, pointerLabel, basePath } of owners) {
    const links = entity[field];
    if (!Array.isArray(links)) {
      continue;
    }
    /** @type {Set<string>} */
    const seen = new Set();
    links.forEach((rawLink, linkIdx) => {
      if (!isRecord(rawLink) || typeof rawLink.entity_id !== 'string') {
        return;
      }
      const key = `${String(rawLink.model)}/${String(rawLink.project)}/${rawLink.entity_id}`;
      if (seen.has(key)) {
        findings.push({
          layer: 'link',
          code: 'link_duplicate_external_entity',
          severity: 'error',
          file,
          path: `${basePath}.${field}[${linkIdx}]`,
          pointerLabel,
          section: 'cross',
          message: `Link check 1: ${kind} ${String(entity.id)} names ${key} more than once in ${field}`,
        });
      }
      seen.add(key);
    });
  }
}

/**
 * @param {any} source
 * @param {ReadonlyMap<string, any>} pointerMap
 * @param {any} occurrences
 * @param {any[]} findings
 */
function collectGapFindings(source, pointerMap, occurrences, findings) {
  const intent = getDoc(pointerMap, 'intent');
  const claims = getDoc(pointerMap, 'knowledge.claims');
  const scenes = getDoc(pointerMap, 'orchestration.scenes');
  const evidence = getDoc(pointerMap, 'knowledge.evidence');

  if (intent && scenes) {
    const intentFile = getFile(pointerMap, 'intent');
    /** @type {Set<string>} */
    const goalIds = new Set();
    /** @type {Map<string, string>} */
    const goalPathById = new Map();
    (Array.isArray(intent.goals) ? intent.goals : []).forEach((g, idx) => {
      if (isRecord(g) && typeof g.id === 'string' && g.id.length > 0) {
        goalIds.add(g.id);
        goalPathById.set(g.id, `goals[${idx}]`);
      }
    });
    /** @type {Set<string>} */
    const covered = new Set();
    for (const sc of Array.isArray(scenes.scenes) ? scenes.scenes : []) {
      if (!isRecord(sc)) {
        continue;
      }
      for (const g of Array.isArray(sc.supports_goals) ? sc.supports_goals : []) {
        if (typeof g === 'string') {
          covered.add(g);
        }
      }
      const covers = isRecord(sc.covers) ? sc.covers : undefined;
      for (const g of Array.isArray(covers?.goals) ? covers.goals : []) {
        if (typeof g === 'string') {
          covered.add(g);
        }
      }
    }
    for (const g of goalIds) {
      if (!covered.has(g)) {
        findings.push({
          layer: 'gap',
          code: 'gap_uncovered_goal',
          severity: 'warning',
          file: intentFile,
          path: goalPathById.get(g) ?? 'goals',
          pointerLabel: 'intent',
          section: 'warnings',
          message: `Gap: goal ${g} is not covered by any scene`,
        });
      }
    }
  }

  if (claims) {
    const claimsFile = getFile(pointerMap, 'knowledge.claims');
    (Array.isArray(claims.claims) ? claims.claims : []).forEach((claim, idx) => {
      if (!isRecord(claim)) {
        return;
      }
      const evidenceRefs = claim.evidence_refs;
      if (claim.strength === 'strong' && (!Array.isArray(evidenceRefs) || evidenceRefs.length === 0)) {
        findings.push({
          layer: 'gap',
          code: 'gap_strong_claim_no_evidence',
          severity: 'warning',
          file: claimsFile,
          path: `claims[${idx}].evidence_refs`,
          pointerLabel: 'knowledge.claims',
          section: 'warnings',
          message: `Gap: strong claim ${String(claim.id)} has no evidence_refs`,
        });
      }
    });
  }

  if (evidence) {
    const evidenceFile = getFile(pointerMap, 'knowledge.evidence');
    const referenced = collectCitedEvidenceIds(occurrences, source?.pointers);
    (Array.isArray(evidence.evidence) ? evidence.evidence : []).forEach((item, idx) => {
      if (!isRecord(item) || typeof item.id !== 'string') {
        return;
      }
      if (!referenced.has(item.id)) {
        findings.push({
          layer: 'gap',
          code: 'gap_unreferenced_evidence',
          severity: 'warning',
          file: evidenceFile,
          path: `evidence[${idx}]`,
          pointerLabel: 'knowledge.evidence',
          section: 'warnings',
          message: `Gap: evidence ${item.id} is not cited by any record`,
        });
      }
    });
  }
}

/**
 * @param {any} source
 * @param {any} registry
 * @param {readonly any[]} schemaBackedPointers
 * @param {'strict' | 'compat'} mode
 * @param {{
 *   pictureProbe?: (uri: string, context?: any) => 'available' | 'missing' | 'unsafe' | 'unknown',
 *   pictureDimensionsProbe?: (uri: string, context?: any) => { width: number, height: number } | null | undefined,
 * }} [options]
 */
function validateLoadedNarrative(source, registry, schemaBackedPointers, mode, options = {}) {
  /** @type {any[]} */
  const schemaFindings = [];
  const fatalStageSchemaFindings = new Set();
  const releaseSelection = selectNarrativeRelease(source.root, source.manifestFile);
  const effectiveRelease = releaseSelection.schemaTarget === '1.9.0' ? '1.9.0' : source.root.schemaVersion;
  const caps = narrativeReleaseCapabilities(effectiveRelease);
  const normalizedModel = caps.is190 ? buildNormalizedValidationModel(source) : null;
  const discoveryFindings = caps.discoveryOwnsLoadChecks && Array.isArray(source.discoveryFindings)
    ? source.discoveryFindings
    : [];
  const hasDiscoveryLoadError = discoveryFindings.some((f) => f.severity === 'error');
  const hasManifestListsFiles = discoveryFindings.some((f) => f.code === 'manifest_lists_files');
  /** @type {WeakSet<object>} */
  const authoredLocationMapped = new WeakSet();
  /** @type {any[]} */
  const otherFindings = caps.discoveryOwnsLoadChecks
    ? discoveryFindings.map((f) => {
        const entry = {
          ...f,
          pointerLabel: f.file === source.manifestFile ? 'root' : 'discovery',
          section: f.severity === 'error' ? 'schema' : 'warnings',
        };
        authoredLocationMapped.add(entry);
        return entry;
      })
    : collectUnreadModelFiles(source, listNarrativeFileNames(source.rootDir));
  let filesChecked = 1;
  const pointerMap = getPointerMap(schemaBackedPointers);
  /** @type {Map<string, string | null>} */
  const docKeyByLabel = new Map();
  if (caps.is190) {
    for (const pointer of schemaBackedPointers) {
      if (pointer.status === 'loaded') {
        docKeyByLabel.set(pointer.label, provenanceDocKey(pointer.label, pointer.language));
      }
    }
  }
  const authoredLocation = (pointerLabel, file, path) => {
    const mapped = remapFindingLocation({ pointerLabel, file, path }, source.provenance, docKeyByLabel);
    return { file: mapped.file, path: mapped.path };
  };
  const authoredAddress = (pointerLabel, file, path) => authoredLocation(pointerLabel, file, path).path;
  const checkFormats = (urn, doc, file, label) => {
    const findings = caps.is190 && source.provenance ? [] : otherFindings;
    registry.checkFormats?.(urn, doc, file, label, findings, authoredLocation);
    if (findings !== otherFindings) {
      for (const finding of findings) {
        authoredLocationMapped.add(finding);
        otherFindings.push(finding);
      }
    }
  };
  const scenesPointer = pointerMap.get('orchestration.scenes');
  const optedIn = hasDeckProjection(scenesPointer?.content);
  const storyFieldsSupported = supportsStoryFields(effectiveRelease);
  const certaintyFieldsSupported = supportsCertaintyFields(effectiveRelease);
  const stageSupported = supportsStageAnnotations(effectiveRelease);
  const stagePolicy = { stageSupported, minimumRelease: STAGE_ANNOTATIONS_MIN_RELEASE };

  const compatibilityRelease = registry.checkFormats && isHistoricalNarrativeRelease(registry.releaseVersion)
    ? registry.releaseVersion
    : undefined;
  const matchingRelease = source.root.schemaVersion === registry.releaseVersion
    && NARRATIVE_DISK_SUITE_RELEASES.includes(registry.releaseVersion);
  const releaseFinding = matchingRelease
    ? undefined
    : schemaVersionFinding(source.root, source.manifestFile, compatibilityRelease);
  if (releaseFinding) {
    (releaseFinding.severity === 'error' ? schemaFindings : otherFindings).push(releaseFinding);
  }

  const validateRoot = registry.getValidator(source.rootSchemaUrn);
  if (validateRoot && !validateRoot(source.root)) {
    let rootRawErrors = validateRoot.errors;
    if (caps.plainRemovedAndCalculableMessages) {
      const rewritten = rewriteSchemaErrors190({
        urn: source.rootSchemaUrn,
        doc: source.root,
        rawErrors: rootRawErrors,
        pointerLabel: 'root',
        file: source.manifestFile,
        docKey: null,
        normalizedModel,
        suppressManifestPlanes: hasManifestListsFiles,
      });
      schemaFindings.push(...rewritten.findings);
      rootRawErrors = rewritten.remainingErrors;
    }
    for (const err of formatAjvErrors(rootRawErrors)) {
      schemaFindings.push({
        layer: 'schema',
        code: 'schema_violation',
        severity: 'error',
        file: source.manifestFile,
        path: err.instancePath,
        pointerLabel: 'root',
        section: 'schema',
        message: `root: ${err.formatted}`,
      });
    }
  }

  checkFormats(source.rootSchemaUrn, source.root, source.manifestFile, 'root');

  if (!caps.discoveryOwnsLoadChecks) {
    for (const pointer of source.pointers) {
      if (pointer.status === 'missing' && !(optedIn && pointer.role === 'slides')) {
        otherFindings.push({
          layer: 'schema',
          code: 'missing_model_file',
          severity: 'error',
          file: source.manifestFile,
          path: pointer.pointerPath,
          pointerLabel: pointer.label,
          section: 'schema',
          message: `Missing model file for ${pointer.label}: ${pointer.declaredFile ?? ''}`,
        });
      }
    }
  }

  for (const pointer of schemaBackedPointers) {
    if (pointer.status === 'omitted') {
      if (pointer.required) {
        schemaFindings.push({
          layer: 'schema',
          code: 'missing_required_pointer',
          severity: 'error',
          file: source.manifestFile,
          path: pointer.pointerPath,
          pointerLabel: pointer.label,
          section: 'schema',
          message: `Missing required file pointer: planes.${pointer.label}`,
        });
      }
      continue;
    }

    if (pointer.status === 'invalid_pointer') {
      const invalidStoryKnowledge = storyFieldsSupported && isStoryKnowledgePointer(pointer.label);
      if (invalidStoryKnowledge) {
        otherFindings.push({
          layer: 'schema',
          code: 'invalid_pointer',
          severity: 'error',
          file: source.manifestFile,
          path: pointer.pointerPath,
          pointerLabel: pointer.label,
          section: 'schema',
          message: `Invalid file pointer at ${pointer.pointerPath}: expected a non-empty relative path string`,
        });
        continue;
      }
      if (pointer.required && pointer.declaredFile === '') {
        schemaFindings.push({
          layer: 'schema',
          code: 'missing_required_pointer',
          severity: 'error',
          file: source.manifestFile,
          path: pointer.pointerPath,
          pointerLabel: pointer.label,
          section: 'schema',
          message: `Missing required file pointer: planes.${pointer.label}`,
        });
      }
      continue;
    }

    if (pointer.status !== 'loaded' || !pointer.schemaUrn) {
      continue;
    }

    filesChecked += 1;
    const pointerDocKey = caps.is190 ? (docKeyByLabel.get(pointer.label) ?? null) : null;
    checkFormats(pointer.schemaUrn, pointer.content, pointer.location.file, pointer.label);
    const validatePlane = registry.getValidator(pointer.schemaUrn);
    if (!validatePlane(pointer.content)) {
      let planeRawErrors = validatePlane.errors;
      if (caps.plainRemovedAndCalculableMessages) {
        const rewritten = rewriteSchemaErrors190({
          urn: pointer.schemaUrn,
          doc: pointer.content,
          rawErrors: planeRawErrors,
          pointerLabel: pointer.label,
          file: pointer.location.file,
          docKey: pointerDocKey,
          provenance: source.provenance,
          normalizedModel,
        });
        schemaFindings.push(...rewritten.findings);
        planeRawErrors = rewritten.remainingErrors;
      }
      const fatalStageKeys = mode === 'compat'
        ? stageAnnotationSchemaErrorKeys(stagePolicy, planeRawErrors, pointer.content)
        : undefined;
      for (const err of formatAjvErrors(planeRawErrors, pointer.schemaUrn)) {
        const loc = caps.is190 && source.provenance && pointerDocKey
          ? resolveAuthoredLocation(source.provenance, pointerDocKey, err.instancePath, pointer.location.file)
          : { file: pointer.location.file, path: err.instancePath };
        const formatted = loc.path === err.instancePath
          ? err.formatted
          : `${loc.path} -> ${err.message}`;
        const finding = {
          layer: 'schema',
          code: 'schema_violation',
          severity: 'error',
          file: loc.file,
          path: loc.path,
          pointerLabel: pointer.label,
          section: 'schema',
          message: `${pointer.label}: ${formatted}`,
        };
        schemaFindings.push(finding);
        if (fatalStageKeys?.has(err.formatted)) {
          fatalStageSchemaFindings.add(finding);
        }
      }
    }
  }

  const storyworldDoc = getDoc(pointerMap, 'knowledge.storyworld');
  const graphTransitionProps = registry.getScenesSchema('urn:narrative:scenes:1.1.0').$defs?.graph_transition?.properties;
  const supportsWave4 = isRecord(graphTransitionProps) && hasOwn(graphTransitionProps, 'consequence_event_refs');
  const supportsChoiceAssessment = isRecord(graphTransitionProps) && hasOwn(graphTransitionProps, 'assessment');
  const storyworldSchema = registry.getValidator('urn:narrative:storyworld:1.0.0')?.schema;
  const supportsTypedEventDependencies = schemaSupportsTypedEventDependencies(storyworldSchema);

  const skipSemanticAfterLoadError = caps.discoveryOwnsLoadChecks && hasDiscoveryLoadError;
  if (!skipSemanticAfterLoadError) {
    const validationSource = {
      ...source,
      pointers: [...schemaBackedPointers],
    };
    const occurrences = extractNarrativeOccurrences(validationSource);

    for (const duplicate of occurrences.duplicates) {
      if (stageSupported) {
        if (/^INT[0-9]{3}$/u.test(duplicate.id)) {
          if (duplicate.occurrences.every((occ) => occ.entityType === 'interaction')) {
            continue;
          }
        }
      }
      if (!ID_RE.test(duplicate.id)) {
        continue;
      }
      if (duplicate.occurrences.every((occ) => STORYWORLD_ENTITY_TYPES.has(occ.entityType))) {
        continue;
      }
      if (duplicate.occurrences.every((occ) => PLANE_SPECIFIC_DUPLICATE_TYPES.has(occ.entityType))) {
        continue;
      }
      if (supportsWave4 && duplicate.occurrences.every((occ) => occ.entityType === 'scene_segment')) {
        continue;
      }
      if (optedIn && duplicate.occurrences.every((occurrence) => occurrence.entityType === 'suggested_slide')) {
        continue;
      }
      const first = duplicate.occurrences[0];
      const locs = duplicate.occurrences.map((entry) => formatOccurrenceLocation({
        ...entry,
        location: authoredLocation(entry.pointerLabel, entry.location.file, entry.location.path),
      }));
      otherFindings.push({
        layer: 'duplicate',
        code: 'duplicate_id',
        severity: 'warning',
        file: first.location.file,
        path: first.location.path,
        pointerLabel: first.pointerLabel,
        section: 'warnings',
        message: `Potential duplicate ID '${duplicate.id}' in: ${locs.join(', ')}`,
      });
    }

    for (const ref of occurrences.unresolvedReferences) {
      if (ref.targetEntityType) {
        continue;
      }
      if (!ID_RE.test(ref.targetId)) {
        continue;
      }
      if (
        caps.newFilmCrossSceneMessage &&
        (ref.relationType === 'spans_from_line' || ref.relationType === 'spans_to_line')
      ) {
        continue;
      }
      if (
        ref.relationType === GRAPH_PICTURE_RELATION ||
        ref.relationType === 'script_words_slide' ||
        ref.relationType === 'script_titles_record' ||
        ref.relationType === 'script_overlays_record' ||
        DECK_REFERENCE_RELATIONS.has(ref.relationType) ||
        STORYWORLD_EXPLICIT_REF_RELATIONS.has(ref.relationType) ||
        WAVE1_REFERENCE_RELATIONS.has(ref.relationType) ||
        WAVE2_REFERENCE_KINDS.has(ref.relationType) ||
        PICTURE_CONTRACT_REFERENCE_RELATIONS.has(ref.relationType) ||
        LOCATION_SEMANTICS_REFERENCE_RELATIONS.has(ref.relationType)
      ) {
        continue;
      }
      if (!isCheckedRefField(ref.field)) {
        continue;
      }
      const formattedLoc = formatRefLocation({
        ...ref,
        location: authoredLocation(ref.pointerLabel, ref.location.file, ref.location.path),
      });
      otherFindings.push({
        layer: 'reference',
        code: 'missing_reference',
        severity: 'error',
        file: ref.location.file,
        path: ref.location.path,
        pointerLabel: ref.pointerLabel,
        section: 'cross',
        message: `Missing reference '${ref.targetId}' at ${formattedLoc}`,
      });
    }

    collectStructureFindings(pointerMap, registry.getScenesSchema(scenesPointer?.schemaUrn), otherFindings);
    collectGraphFindings(pointerMap, otherFindings, supportsWave4, supportsChoiceAssessment);
    for (const finding of graphPictureFindings(occurrences)) {
      otherFindings.push(finding);
    }
    collectStoryworldFindings(pointerMap, occurrences.entityOccurrences, occurrences.references, otherFindings, {
      sceneOwnedPresence: caps.sceneOwnedPresence,
      authoredAddress,
    });
    if (caps.sceneOwnedPresence) {
      for (const finding of checkSceneAppearances190({
        scenesDoc: getDoc(pointerMap, 'orchestration.scenes'),
        scenesFile: getFile(pointerMap, 'orchestration.scenes'),
        storyworldDoc,
        provenance: source.provenance,
      })) {
        authoredLocationMapped.add(finding);
        otherFindings.push(finding);
      }
    }
    if (caps.sceneLengthMissingCheck && normalizedModel) {
      for (const finding of checkSceneDurations190({
        scenesDoc: getDoc(pointerMap, 'orchestration.scenes'),
        scenesFile: getFile(pointerMap, 'orchestration.scenes'),
        normalizedModel,
        provenance: source.provenance,
      })) {
        authoredLocationMapped.add(finding);
        otherFindings.push(finding);
      }
    }
    otherFindings.push(
      ...collectAudienceAgeRangeFindings(
        getDoc(pointerMap, 'intent'),
        getFile(pointerMap, 'intent'),
      ),
    );
    for (const { missingTargetId, ...finding } of occurrences.stageFindings ?? []) {
      otherFindings.push(finding);
    }
    otherFindings.push(...collectStageAnnotationFindingsForSource(
      effectiveRelease, schemaBackedPointers, { ...stagePolicy, pointers: source.pointers },
    ));
    if (storyworldDoc) {
      otherFindings.push(
        ...collectTypedEventDependencyReleaseFindings(
          source.root,
          storyworldDoc,
          getFile(pointerMap, 'knowledge.storyworld'),
        ),
      );
    }
    otherFindings.push(...collectStoryReleaseFindings(effectiveRelease, pointerMap));
    otherFindings.push(...collectFeatureReleaseFindings(effectiveRelease, pointerMap, { mode, stageSupported }));
    otherFindings.push(...collectFeatureChecks(effectiveRelease, pointerMap, occurrences.entityOccurrences));
    otherFindings.push(...collectPortableHeadingAdjacencyFindings(
      effectiveRelease, pointerMap.get('orchestration.screenplay'),
    ));
    if (supportsWave4) {
      const graph = getDoc(pointerMap, 'orchestration.scenes')?.graph;
      const entry = isRecord(graph) && typeof graph.entry === 'string' ? graph.entry : undefined;
      const engine = isRecord(graph) && entry !== undefined
        ? createDeliveryGraph(graph, getDoc(pointerMap, 'orchestration.screenplay'))
        : undefined;
      collectWave4Findings(pointerMap, otherFindings, schemaFindings, storyFieldsSupported,
        engine && entry !== undefined ? (choice, event) => proveChoiceConsequence(engine, entry, choice, event) : undefined);
    }
    otherFindings.push(...checkLocationSemantics({
      occurrences,
      storyworldDoc: getDoc(pointerMap, 'knowledge.storyworld'),
      storyworldFile: getFile(pointerMap, 'knowledge.storyworld'),
      scenesDoc: getDoc(pointerMap, 'orchestration.scenes'),
      scenesFile: getFile(pointerMap, 'orchestration.scenes'),
      screenplayDoc: getDoc(pointerMap, 'orchestration.screenplay'),
      screenplayFile: getFile(pointerMap, 'orchestration.screenplay'),
      authoredAddress,
    }));
    checkOutlineTiming(
      getDoc(pointerMap, 'orchestration.scenes'),
      getDoc(pointerMap, 'intent'),
      getDoc(pointerMap, 'delivery.variants'),
      (code, label, path, message) => otherFindings.push({
        layer: 'timing',
        code,
        severity: 'error',
        file: getFile(pointerMap, label),
        path,
        pointerLabel: label,
        section: 'cross',
        message,
      }),
    );
    collectVariantFindings(pointerMap, otherFindings, stageSupported, {
      readAloneSkipsTimeboxChecks: caps.readAloneSkipsTimeboxChecks,
      normalizedModel,
    });
    const scriptsList = loadedScripts(schemaBackedPointers);
    collectScriptWordFindings(pointerMap, schemaBackedPointers, occurrences, otherFindings, normalizedModel, authoredAddress);
    otherFindings.push(
      ...checkRecordOverlays(
        occurrences,
        scriptsList,
        getDoc(pointerMap, 'orchestration.scenes'),
        { sceneOwnedPresence: caps.sceneOwnedPresence, authoredAddress },
      ),
    );
    if (caps.sceneOwnedPresence) {
      for (const finding of checkRecordOverlays190({
        scenesDoc: getDoc(pointerMap, 'orchestration.scenes'),
        storyworldDoc,
        scripts: scriptsList,
        provenance: source.provenance,
      })) {
        authoredLocationMapped.add(finding);
        otherFindings.push(finding);
      }
    }
    otherFindings.push(...checkCharacterWording(scriptsList, authoredAddress));
    checkHeadingPlaces(
      getDoc(pointerMap, 'orchestration.screenplay'),
      getDoc(pointerMap, 'orchestration.scenes'),
      (path, message) => otherFindings.push({
        layer: 'screenplay',
        code: 'screenplay_heading_without_place',
        severity: 'error',
        file: getFile(pointerMap, 'orchestration.screenplay'),
        path,
        pointerLabel: 'orchestration.screenplay',
        section: 'cross',
        message: `orchestration.screenplay.${path}: ${message}`,
      }),
    );
    const intentDoc = getDoc(pointerMap, 'intent');
    const intentConstraints = isRecord(intentDoc?.constraints) ? intentDoc.constraints : undefined;
    const pictureAvailabilityProbe = typeof options.pictureProbe === 'function'
      ? options.pictureProbe
      : (typeof source.rootDir === 'string' && source.rootDir.length > 0
        ? createFilesystemPictureProbe(source.rootDir)
        : undefined);
    otherFindings.push(...checkWave1Static({
      occurrences,
      scenesDoc: getDoc(pointerMap, 'orchestration.scenes'),
      scenesFile: getFile(pointerMap, 'orchestration.scenes'),
      screenplayDoc: getDoc(pointerMap, 'orchestration.screenplay'),
      screenplayFile: getFile(pointerMap, 'orchestration.screenplay'),
      storyworldDoc: getDoc(pointerMap, 'knowledge.storyworld'),
      storyworldFile: getFile(pointerMap, 'knowledge.storyworld'),
      assetsDoc: getDoc(pointerMap, 'knowledge.assets'),
      assetsFile: getFile(pointerMap, 'knowledge.assets'),
      variantsDoc: getDoc(pointerMap, 'delivery.variants'),
      variantsFile: getFile(pointerMap, 'delivery.variants'),
      authoringLanguage: typeof intentConstraints?.language === 'string' ? intentConstraints.language : undefined,
      pictureAvailabilityProbe,
      skipStaticDurationSumCheck: caps.sceneLengthMissingCheck,
      authoredAddress,
    }));
    const pictureDimensionsProbe = typeof options.pictureDimensionsProbe === 'function'
      ? options.pictureDimensionsProbe
      : (typeof options.pictureProbe !== 'function' && typeof source.rootDir === 'string' && source.rootDir.length > 0
        ? createFilesystemPictureDimensionsProbe(source.rootDir)
        : undefined);
    otherFindings.push(...checkPictureContract({
      occurrences,
      storyworldDoc: getDoc(pointerMap, 'knowledge.storyworld'),
      storyworldFile: getFile(pointerMap, 'knowledge.storyworld'),
      assetsDoc: getDoc(pointerMap, 'knowledge.assets'),
      assetsFile: getFile(pointerMap, 'knowledge.assets'),
      variantsDoc: getDoc(pointerMap, 'delivery.variants'),
      authoringLanguage: typeof intentConstraints?.language === 'string' ? intentConstraints.language : undefined,
      pictureAvailabilityProbe,
      pictureDimensionsProbe,
      authoredAddress,
    }));
    otherFindings.push(...collectDeckSourceFindings(source, scriptsList, {
      legacySlidesDeprecated: caps.legacySlidesDeprecated,
      slidesDeclaration: caps.slidesDeclaration,
      authoredLocation,
      normalizedModel,
    }));
    const filmStart = otherFindings.length;
    collectFilmFindings(pointerMap, schemaBackedPointers, otherFindings, {
      newFilmCrossSceneMessage: caps.newFilmCrossSceneMessage,
      normalizedModel,
      provenance: source.provenance,
    });
    if (caps.newFilmCrossSceneMessage) {
      for (let i = filmStart; i < otherFindings.length; i += 1) {
        if (otherFindings[i]?.pointerLabel === 'orchestration.film' && typeof otherFindings[i]?.path === 'string' && otherFindings[i].path.startsWith('/')) {
          authoredLocationMapped.add(otherFindings[i]);
        }
      }
    }
    collectPictureFindings(pointerMap, otherFindings);
    collectLinkFindings(pointerMap, otherFindings);
    collectGapFindings(source, pointerMap, occurrences, otherFindings);
  }

  if (caps.is190 && source.provenance) {
    for (let i = 0; i < otherFindings.length; i += 1) {
      if (!authoredLocationMapped.has(otherFindings[i])) {
        const finding = remapFindingLocation(otherFindings[i], source.provenance, docKeyByLabel);
        otherFindings[i] = Array.isArray(finding.related)
          ? { ...finding, related: finding.related.map((entry) => remapFindingLocation(entry, source.provenance, docKeyByLabel)) }
          : finding;
      }
    }
  }

  /** @type {any[]} */
  const finalFindings = [];
  if (mode === 'compat' && schemaFindings.length > 0) {
    finalFindings.push(...otherFindings);
    let downgraded = false;
    for (const schemaErr of schemaFindings) {
      if (fatalStageSchemaFindings.has(schemaErr)) {
        finalFindings.push(schemaErr);
        continue;
      }
      const storyFieldSchemaError = isStoryShapeSchemaPath(schemaErr.pointerLabel, schemaErr.path)
        || (schemaErr.pointerLabel === 'root' && /^\/planes\/knowledge\/(?:concepts|claims)$/.test(schemaErr.path));
      const fatalStorySchemaError = storyFieldsSupported && storyFieldSchemaError;
      if (fatalStorySchemaError) {
        finalFindings.push(schemaErr);
        continue;
      }
      if (certaintyFieldsSupported && isCertaintySchemaError(schemaErr, pointerMap)) {
        finalFindings.push(schemaErr);
        continue;
      }
      if (isFeatureSchemaError(effectiveRelease, schemaErr, pointerMap)) {
        finalFindings.push(schemaErr);
        continue;
      }
      if (supportsWave4 && isWave4SchemaPath(schemaErr.pointerLabel, schemaErr.path, storyworldDoc)) {
        finalFindings.push(schemaErr);
        continue;
      }
      if (isTypedEventDependencySchemaPath(
        schemaErr.pointerLabel, schemaErr.path, storyworldDoc, supportsTypedEventDependencies,
      )) {
        finalFindings.push(schemaErr);
        continue;
      }
      downgraded = true;
      finalFindings.push({
        ...schemaErr,
        code: 'compat_schema_warning',
        severity: 'warning',
        section: 'warnings',
        message: `Compat schema warning: ${schemaErr.message}`,
      });
    }
    if (downgraded) {
      finalFindings.push({
        layer: 'schema',
        code: 'compat_mode_active',
        severity: 'warning',
        file: source.manifestFile,
        path: 'root',
        pointerLabel: 'root',
        section: 'warnings',
        message: 'Compat mode active: schema violations are non-fatal.',
      });
    }
  } else {
    finalFindings.push(...schemaFindings, ...otherFindings);
  }

  const sections = {
    schema: finalFindings.filter((f) => f.section === 'schema').map((f) => f.message),
    cross: finalFindings.filter((f) => f.section === 'cross').map((f) => f.message),
    warnings: finalFindings.filter((f) => f.section === 'warnings').map((f) => f.message),
    info: finalFindings.filter((f) => f.section === 'info').map((f) => f.message),
  };

  const schemaErrorsCount = sections.schema.length;
  const crossErrorsCount = sections.cross.length;
  const totalErrors = schemaErrorsCount + crossErrorsCount;
  /** @type {0 | 1} */
  const exitCode = totalErrors > 0 ? 1 : 0;
  const notices = releaseSelection.notice ? [releaseSelection.notice] : [];

  return {
    valid: exitCode === 0,
    exit_code: exitCode,
    mode,
    load_status: /** @type {const} */ ('loaded'),
    load_error: null,
    model_path: source.manifestPath,
    schemas_path: registry.suiteDir,
    notices,
    findings: finalFindings,
    ...collectWave2DeliveryResults(pointerMap),
    lens_findings: [],
    lenses: [],
    sections,
    summary: {
      errors: totalErrors,
      schema_errors: schemaErrorsCount,
      cross_errors: crossErrorsCount,
      warnings: sections.warnings.length,
      infos: sections.info.length,
      lens_findings: 0,
      files_checked: filesChecked,
    },
  };
}

/**
 * Validate an authored Narrative model directory or manifest against the Narrative schema suite.
 *
 * @param {{
 *   modelPath: string,
 *   schemasPath: string,
 *   explicitSchemasDir?: boolean,
 *   sourceReleaseWhenUnpinned?: string,
 *   compat?: boolean,
 *   pictureProbe?: (uri: string, context?: any) => 'available' | 'missing' | 'unsafe' | 'unknown',
 *   pictureDimensionsProbe?: (uri: string, context?: any) => { width: number, height: number } | null | undefined,
 * }} options
 */
export function validateNarrative(options) {
  /** @type {'strict' | 'compat'} */
  const mode = options.compat ? 'compat' : 'strict';
  const loaded = loadValidationInputs(options.modelPath, options.schemasPath, {
    explicitSchemasDir: Boolean(options.explicitSchemasDir),
    sourceReleaseWhenUnpinned: options.sourceReleaseWhenUnpinned,
  });

  if (loaded.status === 'load_error') {
    const loadFinding = {
      layer: 'load',
      code: loaded.loadError.code,
      severity: 'error',
      file: loaded.loadError.path,
      path: 'root',
      section: 'schema',
      message: loaded.loadError.message,
    };
    return {
      valid: false,
      exit_code: /** @type {const} */ (2),
      mode,
      load_status: /** @type {const} */ ('load_error'),
      load_error: loaded.loadError,
      model_path: loaded.attemptedModelPath,
      schemas_path: loaded.attemptedSchemasPath,
      notices: [],
      findings: [loadFinding],
      lens_findings: [],
      lenses: [],
      sections: {
        schema: [],
        cross: [],
        warnings: [],
        info: [],
      },
      summary: {
        errors: 1,
        schema_errors: 0,
        cross_errors: 0,
        warnings: 0,
        infos: 0,
        lens_findings: 0,
        files_checked: 0,
      },
    };
  }

  return validateLoadedNarrative(
    loaded.source,
    loaded.registry,
    loaded.schemaBackedPointers,
    mode,
    { pictureProbe: options.pictureProbe, pictureDimensionsProbe: options.pictureDimensionsProbe },
  );
}
