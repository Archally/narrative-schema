// SPDX-License-Identifier: Apache-2.0
export declare const NARRATIVE_HISTORICAL_MAX_RELEASE: '1.8.15';
export declare const NARRATIVE_SCHEMA_VERSION_MISSING_CODE: 'schema_version_missing';
export declare const NARRATIVE_UNPINNED_LEGACY_NOTICE_MESSAGE: string;
export declare const NARRATIVE_UNPINNED_1_9_FINDING_MESSAGE: string;

export interface NarrativeValidationNotice {
  readonly code: typeof NARRATIVE_SCHEMA_VERSION_MISSING_CODE;
  readonly file: string;
  readonly path: '/schemaVersion';
  readonly message: string;
}

export interface NarrativeMissingReleaseFinding {
  readonly layer: 'load';
  readonly code: typeof NARRATIVE_SCHEMA_VERSION_MISSING_CODE;
  readonly severity: 'error';
  readonly file: string;
  readonly path: '/schemaVersion';
  readonly pointerLabel: 'root';
  readonly section: 'schema';
  readonly message: string;
}

export type NarrativeReleaseSelection =
  | {
      readonly kind: 'pinned_historical';
      readonly release: string;
      readonly schemaTarget: typeof NARRATIVE_HISTORICAL_MAX_RELEASE;
      readonly useHistoricalSchemas: true;
      readonly notice: null;
      readonly missingReleaseFinding: null;
    }
  | {
      readonly kind: 'pinned_1_9';
      readonly release: '1.9.0';
      readonly schemaTarget: '1.9.0';
      readonly useHistoricalSchemas: false;
      readonly notice: null;
      readonly missingReleaseFinding: null;
    }
  | {
      readonly kind: 'pinned_other';
      readonly release: string | null;
      readonly schemaTarget: 'live';
      readonly useHistoricalSchemas: false;
      readonly notice: null;
      readonly missingReleaseFinding: null;
    }
  | {
      readonly kind: 'unpinned_legacy';
      readonly release: null;
      readonly schemaTarget: typeof NARRATIVE_HISTORICAL_MAX_RELEASE;
      readonly useHistoricalSchemas: true;
      readonly notice: NarrativeValidationNotice;
      readonly missingReleaseFinding: null;
    }
  | {
      readonly kind: 'unpinned_1_9';
      readonly release: '1.9.0';
      readonly schemaTarget: '1.9.0';
      readonly useHistoricalSchemas: false;
      readonly notice: null;
      readonly missingReleaseFinding: NarrativeMissingReleaseFinding;
    };

export declare function isHistoricalNarrativeRelease(release: unknown): boolean;
export declare function manifestHasLegacyPlanes(manifest: unknown): boolean;
export declare function selectNarrativeRelease(
  manifest: unknown,
  manifestFile?: string,
): NarrativeReleaseSelection;
