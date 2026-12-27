// SPDX-License-Identifier: Apache-2.0
export declare const NARRATIVE_ID_MIN_WIDTH: 3;
export declare const NARRATIVE_THREE_DIGIT_MAX_SUFFIX: 999;
export declare const NARRATIVE_OPEN_ENDED_ID_MIN_RELEASE: '1.8.14';
export declare const NARRATIVE_OPEN_ENDED_ID_PREFIXES: readonly ['SB'];
export declare const NARRATIVE_ENTITY_ID_PATTERN: RegExp;

export interface ParsedNarrativeEntityId {
  readonly prefix: string;
  readonly suffix: number;
  readonly digits: string;
}

export declare function isOpenEndedNarrativePrefix(prefix: unknown): boolean;
export declare function supportsOpenEndedNarrativeIds(release: unknown): boolean;
export declare function buildNarrativePrefixIdPatternSource(prefix: string): string;
export declare function buildNarrativePrefixIdPattern(prefix: string): RegExp;
export declare function buildNarrativeMultiPrefixIdPattern(prefixes: readonly string[]): RegExp;
export declare function parseNarrativeEntityId(value: unknown): ParsedNarrativeEntityId | null;
export declare function isNarrativeEntityId(value: unknown): boolean;
export declare function isOpenEndedNarrativeIdBeyondThreeDigits(value: unknown): boolean;
export declare function formatNarrativeEntityId(prefix: string, suffix: number): string;
export declare function extractSingleNarrativePrefixFromSchemaPattern(pattern: unknown): string | null;
export declare function compareNarrativeIds(left: string, right: string): number;
