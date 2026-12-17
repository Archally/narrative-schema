export declare const CHARACTER_WORDING_FACTS: readonly ['age_text', 'pronouns', 'grammatical_agreement'];
export declare const TRANSLATED_WORDING_FACTS: readonly ['age_text'];

export interface PrimaryHeading {
  place: string | null;
  place_source: 'setting' | 'scene' | null;
  location_ref: string | null;
  time: string | null;
  time_source: 'setting' | 'scene' | null;
}

export declare function resolvePrimaryHeading(setting: unknown, scene: unknown): PrimaryHeading;

export declare function indexSceneRows(scenesDoc: unknown): Map<string, Record<string, unknown>>;

export declare function checkHeadingPlaces(
  screenplayDoc: unknown,
  scenesDoc: unknown,
  issue: (path: string, message: string) => void,
): void;

interface WordingScript {
  label: string;
  file: string;
  language: string | undefined;
  doc: Record<string, unknown>;
}

interface WordingFinding {
  layer: 'duplicate' | 'reference';
  code: string;
  severity: 'error' | 'info';
  file: string;
  path: string;
  pointerLabel: string;
  section: 'cross' | 'info';
  message: string;
}

export declare function checkCharacterWording(scripts: readonly WordingScript[]): WordingFinding[];
