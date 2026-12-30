interface UnreadModelFileFinding {
  readonly layer: 'load';
  readonly code: 'unread_model_file';
  readonly severity: 'warning';
  readonly file: string;
  readonly path: string;
  readonly section: 'warnings';
  readonly message: string;
}
export function collectUnreadModelFiles(
  source: { manifestFile: string; pointers: readonly { relativeFile?: string | null }[] },
  names: Iterable<string>,
): UnreadModelFileFinding[];
export function isNarrativeSideDirectory(name: string): boolean;
export function isNarrativeSideFile(
  relative: string,
  options?: { includeSlides?: boolean; presentationPlane?: boolean; caseSensitiveYaml?: boolean },
): boolean;
