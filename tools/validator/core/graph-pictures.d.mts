type GraphIssue = (code: string, path: string, message: string) => void;
type SegmentCheck = (segmentId: string | undefined, sceneId: string | undefined, path: string, role: string) => boolean;
type TransitionFacts = {
  from: string | undefined;
  kind: string | undefined;
  fromSegment: string | undefined;
};
type PictureFinding = {
  layer: 'graph' | 'reference';
  code: string;
  severity: 'error';
  file: string;
  path: string;
  pointerLabel: string;
  section: 'cross';
  message: string;
};

export const GRAPH_PICTURE_RELATION: 'shows_graph_picture';
export function graphPictureBindings(graph: Record<string, unknown>): {
  sourceId: string | null;
  target: string;
  field: string;
  path: string;
}[];
export function graphPictureFindings(
  occurrences: {
    references: readonly {
      relationType: string;
      targetId: string;
      location: { file: string; path: string };
      pointerLabel: string;
    }[];
    entityOccurrences: readonly { id: string; entityType: string; data: Record<string, unknown> }[];
  },
): PictureFinding[];
export function graphDecisionAnchorKey(sceneId: string, segmentId: string | undefined): string;
export function checkGraphSegmentAnchor(
  segmentId: string | undefined,
  sceneId: string | undefined,
  path: string,
  role: string,
  sceneOfSegment: ReadonlyMap<string, string>,
  issue: GraphIssue,
): boolean;
export function checkGraphDecisions(
  decisions: unknown,
  transitions: ReadonlyMap<string, TransitionFacts>,
  choiceAnchors: ReadonlySet<string>,
  checkSegmentAnchor: SegmentCheck,
  issue: GraphIssue,
  pictureEntriesOnly?: boolean,
): void;
export function checkPortablePictureDecisions(
  graph: Record<string, unknown>,
  screenplay: unknown,
  issue: GraphIssue,
): void;
export function checkGraphTransitionChoiceAssessment(
  transition: Record<string, unknown>,
  index: number,
  issue: GraphIssue,
): void;
export function checkGraphChoiceAssessments(
  graph: Record<string, unknown>,
  issue: GraphIssue,
): void;
export function checkVariantChoiceAssessments(
  variantsDoc: Record<string, unknown> | undefined,
  scenesDoc: Record<string, unknown> | undefined,
  issue: GraphIssue,
): void;
