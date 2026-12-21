// @ts-check

export const GRAPH_PICTURE_RELATION = 'shows_graph_picture';
const RASTER_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp']);
const CHOICE_ASSESSMENTS = new Set(['expected', 'acceptable', 'wrong']);

/**
 * Extract the POSIX file extension matching Node's `path.posix.extname`.
 * @param {string} filePath
 * @returns {string}
 */
export function posixExtname(filePath) {
  let end = filePath.length;
  while (end > 0 && filePath.charCodeAt(end - 1) === 47) {
    end -= 1;
  }
  const slashIndex = filePath.lastIndexOf('/', end - 1);
  const basename = filePath.slice(slashIndex + 1, end);
  if (basename === '' || basename === '.' || basename === '..') {
    return '';
  }
  const dotIndex = basename.lastIndexOf('.');
  return dotIndex <= 0 ? '' : basename.slice(dotIndex);
}

/**
 * @typedef {Record<string, unknown>} Row
 * @typedef {{ from: string | undefined, kind: string | undefined, fromSegment: string | undefined }} TransitionFacts
 * @typedef {(code: string, path: string, message: string) => void} GraphIssue
 * @typedef {(segmentId: string | undefined, sceneId: string | undefined, path: string, role: string) => boolean} SegmentCheck
 * @typedef {{ sourceId: string | null, target: string, field: string, path: string }} PictureBinding
 * @typedef {{ targetId: string, relationType: string, location: { file: string, path: string }, pointerLabel: string }} PictureReference
 * @typedef {{ id: string, entityType: string, data: Row }} Entity
 * @typedef {{ layer: 'graph' | 'reference', code: string, severity: 'error', file: string, path: string, pointerLabel: string, section: 'cross', message: string }} PictureFinding
 */

/** @param {unknown} value @returns {Row | undefined} */
function record(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? /** @type {Row} */ (value) : undefined;
}

/** @param {unknown} value @returns {unknown[]} */
function rows(value) {
  return Array.isArray(value) ? value : [];
}

/** @param {unknown} value */
function text(value) {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

/** @param {Row} graph */
export function graphPictureBindings(graph) {
  /** @type {PictureBinding[]} */
  const bindings = [];
  for (const [collection, field, ownerField] of [
    ['transitions', 'arrival_picture_ref', 'id'],
    ['decisions', 'picture_ref', 'scene_id'],
  ]) {
    rows(graph[collection]).forEach((value, index) => {
      const row = record(value);
      const target = text(row?.[field]);
      if (row && target) {
        bindings.push({
          sourceId: text(row[ownerField]) ?? null,
          target,
          field: `graph.${collection}.${field}`,
          path: `graph.${collection}[${index}].${field}`,
        });
      }
    });
  }
  return bindings;
}

/** @param {{ references: readonly PictureReference[], entityOccurrences: readonly Entity[] }} occurrences */
export function graphPictureFindings(occurrences) {
  /** @type {PictureFinding[]} */
  const findings = [];
  const references = occurrences.references.filter((reference) =>
    reference.relationType === GRAPH_PICTURE_RELATION && /^A[0-9]{3}$/.test(reference.targetId));
  if (references.length === 0) {
    return findings;
  }
  /** @type {Map<string, Entity[]>} */
  const targets = new Map(references.map((reference) => [reference.targetId, []]));
  for (const entity of occurrences.entityOccurrences) {
    targets.get(entity.id)?.push(entity);
  }
  for (const reference of references) {
    const { targetId, location, pointerLabel } = reference;
    const matches = targets.get(targetId) ?? [];
    const assets = matches.filter((entity) => entity.entityType === 'asset');
    /** @param {'graph' | 'reference'} layer @param {string} code @param {string} message */
    const report = (layer, code, message) => findings.push({
      layer,
      code,
      severity: 'error',
      file: location.file,
      path: location.path,
      pointerLabel,
      section: 'cross',
      message,
    });
    const field = `${pointerLabel}.${location.path}`;
    if (matches.length === 0) {
      report('reference', 'missing_reference', `Missing reference '${targetId}' at ${field}`);
    } else if (assets.length === 0) {
      const kinds = [...new Set(matches.map((entity) => entity.entityType))].sort().join(', ');
      report('reference', 'invalid_reference_kind', `Invalid reference '${targetId}' at ${field}: expected asset, found ${kinds}`);
    } else if (assets.length > 1) {
      report('reference', 'ambiguous_reference', `Ambiguous reference '${targetId}' (asset) at ${field}`);
    } else {
      const file = record(record(assets[0].data.media)?.source)?.file;
      if (typeof file !== 'string' || !RASTER_EXTENSIONS.has(posixExtname(file).toLowerCase())) {
        report('graph', 'graph_picture_asset_requires_local_raster', `Graph: picture asset '${targetId}' at ${field} requires a local PNG, JPEG, or WebP file`);
      }
    }
  }
  return findings;
}

/** @param {string} sceneId @param {string | undefined} segmentId */
export function graphDecisionAnchorKey(sceneId, segmentId) {
  return `${sceneId}\u0000${segmentId ?? ''}`;
}

/**
 * @param {string | undefined} segmentId
 * @param {string | undefined} sceneId
 * @param {string} path
 * @param {string} role
 * @param {ReadonlyMap<string, string>} sceneOfSegment
 * @param {GraphIssue} issue
 */
export function checkGraphSegmentAnchor(segmentId, sceneId, path, role, sceneOfSegment, issue) {
  if (segmentId === undefined) {
    return true;
  }
  const owner = sceneOfSegment.get(segmentId);
  if (owner === undefined) {
    issue('graph_segment_not_in_scene', path, `${role} names segment '${segmentId}', which no screenplay scene declares`);
    return false;
  }
  if (sceneId !== undefined && owner !== sceneId) {
    issue('graph_segment_not_in_scene', path, `${role} names segment '${segmentId}' of ${owner}; it must be a segment of ${sceneId}`);
    return false;
  }
  return true;
}

/**
 * @param {unknown} decisions
 * @param {ReadonlyMap<string, TransitionFacts>} transitions
 * @param {ReadonlySet<string>} choiceAnchors
 * @param {SegmentCheck} checkSegmentAnchor
 * @param {GraphIssue} issue
 */
export function checkGraphDecisions(decisions, transitions, choiceAnchors, checkSegmentAnchor, issue, pictureEntriesOnly = false) {
  /** @type {Map<string, { path: string, hasPicture: boolean }>} */
  const seenDecisions = new Map();
  rows(decisions).forEach((value, index) => {
    const decision = record(value);
    const sceneId = text(decision?.scene_id);
    if (!decision || !sceneId) {
      return;
    }
    const basePath = `graph.decisions[${index}]`;
    const afterSegment = text(decision.after_segment);
    const hasPicture = Object.hasOwn(decision, 'picture_ref');
    const checkEntry = !pictureEntriesOnly || hasPicture;
    if (checkEntry && !checkSegmentAnchor(afterSegment, sceneId, `${basePath}.after_segment`, `the decision of ${sceneId}`)) {
      return;
    }
    const key = graphDecisionAnchorKey(sceneId, afterSegment);
    const place = afterSegment ? `${sceneId} after ${afterSegment}` : `the end of ${sceneId}`;
    const first = seenDecisions.get(key);
    if (first) {
      if (checkEntry || first.hasPicture) {
        issue('graph_duplicate_decision', basePath, `a second decision entry for ${place}; ${first.path} already describes it`);
      }
      return;
    }
    seenDecisions.set(key, { path: basePath, hasPicture });
    if (!checkEntry) {
      return;
    }
    if (!choiceAnchors.has(key)) {
      issue('graph_decision_without_choice', basePath, `no choice is offered at ${place}, so there is no decision to describe`);
      return;
    }
    const noInputChoice = text(decision.no_input_choice);
    if (noInputChoice === undefined) {
      return;
    }
    const chosen = transitions.get(noInputChoice);
    const choicePath = `${basePath}.no_input_choice`;
    if (!chosen) {
      issue('graph_no_input_choice_not_offered', choicePath, `'${noInputChoice}' is not a transition of the graph`);
    } else if (chosen.from !== sceneId) {
      issue('graph_no_input_choice_not_offered', choicePath, `${noInputChoice} leaves ${chosen.from ?? 'another scene'}; a no-input choice must be one of the choices offered at ${place}`);
    } else if (chosen.kind !== 'choice') {
      issue('graph_no_input_choice_not_offered', choicePath, `${noInputChoice} is the eligibility fallback of ${sceneId}; a no-input choice must be one of the scene's choices`);
    } else if ((chosen.fromSegment ?? '') !== (afterSegment ?? '')) {
      const offered = chosen.fromSegment ? `after ${chosen.fromSegment}` : 'at the end of the scene';
      issue('graph_no_input_choice_not_offered', choicePath, `${noInputChoice} is offered ${offered}; a no-input choice must be one of the choices offered at ${place}`);
    }
  });
}

/**
 * @param {Row} graph
 * @param {unknown} screenplay
 * @param {GraphIssue} issue
 */
export function checkPortablePictureDecisions(graph, screenplay, issue) {
  if (!rows(graph.decisions).some((value) => {
    const decision = record(value);
    return decision && Object.hasOwn(decision, 'picture_ref');
  })) {
    return;
  }

  /** @type {Map<string, string>} */
  const sceneOfSegment = new Map();
  const repeatedSegments = new Set();
  for (const value of rows(record(screenplay)?.scenes)) {
    const scene = record(value);
    const sceneId = text(scene?.scene_ref);
    if (!scene || !sceneId) {
      continue;
    }
    for (const segment of rows(scene.segments)) {
      const segmentId = text(record(segment)?.id);
      if (!segmentId) {
        continue;
      }
      if (sceneOfSegment.has(segmentId)) {
        repeatedSegments.add(segmentId);
        continue;
      }
      sceneOfSegment.set(segmentId, sceneId);
    }
  }

  /** @type {Map<string, TransitionFacts>} */
  const transitions = new Map();
  /** @type {Set<string>} */
  const choiceAnchors = new Set();
  for (const value of rows(graph.transitions)) {
    const transition = record(value);
    const id = text(transition?.id);
    const from = text(transition?.from);
    const kind = text(transition?.kind);
    const fromSegment = text(transition?.from_segment);
    if (id && !transitions.has(id)) {
      transitions.set(id, { from, kind, fromSegment });
    }
    if (from && kind === 'choice' && (fromSegment === undefined ||
      (!repeatedSegments.has(fromSegment) && sceneOfSegment.get(fromSegment) === from))) {
      choiceAnchors.add(graphDecisionAnchorKey(from, fromSegment));
    }
  }

  /** @type {SegmentCheck} */
  const checkSegment = (segmentId, sceneId, path, role) => {
    if (segmentId !== undefined && repeatedSegments.has(segmentId)) {
      issue('graph_ambiguous_segment', path, `${role} names segment '${segmentId}', which is declared more than once in the screenplay`);
      return false;
    }
    return checkGraphSegmentAnchor(segmentId, sceneId, path, role, sceneOfSegment, issue);
  };
  checkGraphDecisions(graph.decisions, transitions, choiceAnchors, checkSegment, issue, true);
}

/** @param {unknown} value */
function isChoiceAssessment(value) {
  if (typeof value !== 'string') {
    return false;
  }
  return CHOICE_ASSESSMENTS.has(value);
}

/** @param {unknown} value */
function isNonBlankText(value) {
  if (typeof value !== 'string') {
    return false;
  }
  return /\S/u.test(value);
}

/**
 * Shared per-transition validation for choice assessment and feedback, used by both Portable and Core.
 *
 * @param {Row} transition
 * @param {number} index
 * @param {GraphIssue} issue
 */
export function checkGraphTransitionChoiceAssessment(transition, index, issue) {
  const basePath = `graph.transitions[${index}]`;
  const transitionId = String(transition.id ?? '?');
  const hasAssessment = Object.hasOwn(transition, 'assessment');
  const hasFeedback = Object.hasOwn(transition, 'feedback');
  if (transition.kind === 'default') {
    if (hasAssessment) {
      issue(
        'graph_default_with_assessment',
        `${basePath}.assessment`,
        `default transition '${transitionId}' must not carry an assessment or feedback; it is not a viewer choice`,
      );
      return;
    }
    if (hasFeedback) {
      issue(
        'graph_default_with_assessment',
        `${basePath}.feedback`,
        `default transition '${transitionId}' must not carry an assessment or feedback; it is not a viewer choice`,
      );
    }
    return;
  }
  if (hasAssessment) {
    if (!isChoiceAssessment(transition.assessment)) {
      issue(
        'graph_invalid_assessment',
        `${basePath}.assessment`,
        `transition assessment must be 'expected', 'acceptable' or 'wrong'`,
      );
    }
  }
  if (hasFeedback) {
    if (!isNonBlankText(transition.feedback)) {
      issue(
        'graph_invalid_feedback',
        `${basePath}.feedback`,
        'transition feedback must be a non-empty non-whitespace string',
      );
    }
    if (!hasAssessment) {
      issue(
        'graph_feedback_without_assessment',
        `${basePath}.feedback`,
        `transition '${transitionId}' gives feedback without an assessment; feedback explains an assessment`,
      );
    }
  }
}

/**
 * Check decision-level choice assessment completeness and expected-choice presence:
 * once any choice at a decision carries an assessment, every choice offered at that same
 * decision anchor must carry an assessment and at least one must be `expected`.
 *
 * @param {Row} graph
 * @param {GraphIssue} issue
 */
export function checkGraphChoiceAssessments(graph, issue) {
  /** @type {Map<string, { sceneId: string, afterSegment: string | undefined, choices: Array<{ index: number, id: string, hasAssessment: boolean, assessment: string | undefined }> }>} */
  const groups = new Map();
  rows(graph.transitions).forEach((value, index) => {
    const transition = record(value);
    if (!transition) {
      return;
    }
    if (transition.kind !== 'choice') {
      return;
    }
    const sceneId = text(transition.from);
    if (sceneId === undefined) {
      return;
    }
    const afterSegment = text(transition.from_segment);
    const key = graphDecisionAnchorKey(sceneId, afterSegment);
    let group = groups.get(key);
    if (!group) {
      group = { sceneId, afterSegment, choices: [] };
      groups.set(key, group);
    }
    group.choices.push({
      index,
      id: text(transition.id) ?? `graph.transitions[${index}]`,
      hasAssessment: Object.hasOwn(transition, 'assessment'),
      assessment: text(transition.assessment),
    });
  });

  for (const { sceneId, afterSegment, choices } of groups.values()) {
    const assessed = choices.filter((choice) => choice.hasAssessment);
    if (assessed.length === 0) {
      continue;
    }
    const place = afterSegment ? `${sceneId} after ${afterSegment}` : `the end of ${sceneId}`;
    const unassessed = choices.filter((choice) => !choice.hasAssessment);
    const assessedIds = assessed.map((choice) => choice.id).join(', ');
    const noun = assessed.length === 1 ? 'assessed choice' : 'assessed choices';
    for (const choice of unassessed) {
      issue(
        'graph_assessment_incomplete',
        `graph.transitions[${choice.index}]`,
        `${choice.id} is offered at ${place} beside ${noun} ${assessedIds}; give it an assessment`,
      );
    }
    const allValid = assessed.every((choice) => {
      if (choice.assessment === undefined) {
        return false;
      }
      return CHOICE_ASSESSMENTS.has(choice.assessment);
    });
    if (!allValid) {
      continue;
    }
    const hasExpected = assessed.some((choice) => choice.assessment === 'expected');
    if (!hasExpected) {
      issue(
        'graph_assessment_without_expected',
        `graph.transitions[${assessed[0].index}].assessment`,
        `the choices offered at ${place} are assessed but none is expected`,
      );
    }
  }
}

/**
 * Warn when a delivery variant sets `choice_assessments: hidden` while the variant is a posts
 * delivery, the model has no story graph, or no choice in its story graph is assessed.
 *
 * @param {Row | undefined} variantsDoc
 * @param {Row | undefined} scenesDoc
 * @param {GraphIssue} issue
 */
export function checkVariantChoiceAssessments(variantsDoc, scenesDoc, issue) {
  if (!variantsDoc) {
    return;
  }
  if (!scenesDoc) {
    return;
  }
  const hasGraph = Object.hasOwn(scenesDoc, 'graph');
  const graph = hasGraph ? record(scenesDoc.graph) : undefined;
  const hasAssessedChoice = graph !== undefined && rows(graph.transitions).some((value) => {
    const transition = record(value);
    if (!transition) {
      return false;
    }
    if (transition.kind !== 'choice') {
      return false;
    }
    return Object.hasOwn(transition, 'assessment');
  });

  rows(variantsDoc.variants).forEach((value, index) => {
    const variant = record(value);
    if (!variant) {
      return;
    }
    if (variant.choice_assessments !== 'hidden') {
      return;
    }
    const variantId = text(variant.id) ?? '?';
    const fieldPath = `variants[${index}].choice_assessments`;
    if (record(variant.posts) !== undefined) {
      issue(
        'variant_choice_assessments_without_effect',
        fieldPath,
        `${variantId} hides choice assessments, but a posts delivery presents no choices`,
      );
      return;
    }
    if (!hasGraph) {
      issue(
        'variant_choice_assessments_without_effect',
        fieldPath,
        `${variantId} hides choice assessments, but the scenes file declares no story graph`,
      );
      return;
    }
    if (!hasAssessedChoice) {
      issue(
        'variant_choice_assessments_without_effect',
        fieldPath,
        `${variantId} hides choice assessments, but no choice in the story graph is assessed`,
      );
    }
  });
}
