type Document = Record<string, unknown>;

export const presenceOrder: readonly ['on_screen', 'heard', 'in_story_off_stage', 'mentioned'];
export function strongestPresence(
  values: readonly unknown[],
): 'on_screen' | 'heard' | 'in_story_off_stage' | 'mentioned' | null;
export function appearanceTransitions(appearance: unknown): string[] | null;
export function appearanceHolds(
  appearance: unknown,
  arrival: string | null | undefined,
  departure: string | null | undefined,
): boolean;
export function checkAppearanceEntries(
  character: Document,
  characterIndex: number,
  context: {
    hasGraph: boolean;
    transitions: ReadonlyMap<string, Document>;
    checkRef: (target: unknown, kind: string, path: string) => string | null;
    issue: (code: string, path: string, message: string) => void;
  },
): void;
