// @ts-check
// Pure, browser-safe evidence citation relation sets and collector shared by the portable
// validator, the semantic checker adapter, and Narrative Core.

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Incoming occurrence relation types where a record cites an evidence record as targetId. */
export const EVIDENCE_CITATION_INCOMING_RELATIONS = new Set([
  'backed_by_evidence',
  'assumption_backed_by_evidence',
  'references_evidence',
  'covers_evidence',
  'tension_backed_by_evidence',
  'scene_intent_backed_by_evidence',
  'scene_account_backed_by_evidence',
  'promise_backed_by_evidence',
  'script_references_evidence',
  'wording_backed_by_evidence',
  'event_backed_by_evidence',
  'fact_backed_by_evidence',
  'theme_backed_by_evidence',
  'relation_backed_by_evidence',
]);

/** Outgoing occurrence relation types where an evidence record cites another record as sourceId. */
export const EVIDENCE_CITATION_OUTGOING_RELATIONS = new Set([
  'backs_claim',
  'supports_concept',
  'used_in_scene',
]);

/**
 * Collect every evidence ID cited by any authored record (including source-less references) or
 * linked from the evidence record itself.
 *
 * @param {{ references?: readonly { sourceId?: string | null, targetId?: string, relationType?: string, resolved?: boolean, ambiguous?: boolean }[] }} occurrences
 * @param {readonly { status?: string, role?: string, content?: unknown }[]} [sourcePointers]
 * @returns {Set<string>}
 */
export function collectCitedEvidenceIds(occurrences, sourcePointers) {
  /** @type {Set<string>} */
  const cited = new Set();
  for (const ref of Array.isArray(occurrences?.references) ? occurrences.references : []) {
    if (typeof ref.relationType !== 'string') {
      continue;
    }
    if (EVIDENCE_CITATION_INCOMING_RELATIONS.has(ref.relationType) && typeof ref.targetId === 'string') {
      cited.add(ref.targetId);
      continue;
    }
    if (
      EVIDENCE_CITATION_OUTGOING_RELATIONS.has(ref.relationType) &&
      typeof ref.sourceId === 'string' &&
      (ref.resolved || ref.ambiguous)
    ) {
      cited.add(ref.sourceId);
    }
  }
  // Authored slides are not schema-backed pointers, so scan loaded slide files directly.
  for (const pointer of Array.isArray(sourcePointers) ? sourcePointers : []) {
    if (pointer.status !== 'loaded' || pointer.role !== 'slides' || !isRecord(pointer.content)) {
      continue;
    }
    for (const slide of Array.isArray(pointer.content.slides) ? pointer.content.slides : []) {
      if (!isRecord(slide)) {
        continue;
      }
      for (const evidenceRef of Array.isArray(slide.evidence_refs) ? slide.evidence_refs : []) {
        if (typeof evidenceRef === 'string') {
          cited.add(evidenceRef);
        }
      }
    }
  }
  return cited;
}
