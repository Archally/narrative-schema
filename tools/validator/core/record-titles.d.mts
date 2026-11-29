interface RecordTitleEntity {
  id: string;
  entityType: string;
  data: Record<string, unknown>;
}

interface RecordTitleReference {
  relationType: string;
  targetId: string;
  pointerLabel: string;
  location: { file: string; path: string };
}

interface RecordTitleScript {
  label: string;
  language: string | undefined;
  doc: Record<string, unknown>;
}

interface RecordTitleFinding {
  layer: 'reference' | 'duplicate' | 'variant';
  code: string;
  severity: 'error' | 'warning';
  file: string;
  path: string;
  pointerLabel: string;
  section: 'cross' | 'warnings';
  message: string;
}

export function recordTitleKind(id: string): string | undefined;

export function deckPartGoals(
  sceneIds: readonly string[],
  sceneGoals: Readonly<Record<string, readonly string[] | undefined>>,
): string[];

export function checkRecordTitles(
  occurrences: {
    entityOccurrences: readonly RecordTitleEntity[];
    references: readonly RecordTitleReference[];
  },
  scripts: readonly RecordTitleScript[],
  authoringLanguage: unknown,
  variants: unknown,
  variantsFile: string,
): RecordTitleFinding[];
