export const EVIDENCE_CITATION_INCOMING_RELATIONS: ReadonlySet<string>;
export const EVIDENCE_CITATION_OUTGOING_RELATIONS: ReadonlySet<string>;

export interface EvidenceCitationReferenceLike {
  readonly sourceId?: string | null;
  readonly targetId?: string;
  readonly relationType?: string;
  readonly resolved?: boolean;
  readonly ambiguous?: boolean;
}

export interface EvidenceCitationPointerLike {
  readonly status?: string;
  readonly role?: string;
  readonly content?: unknown;
}

export function collectCitedEvidenceIds(
  occurrences: { readonly references?: readonly EvidenceCitationReferenceLike[] },
  sourcePointers?: readonly EvidenceCitationPointerLike[],
): Set<string>;
