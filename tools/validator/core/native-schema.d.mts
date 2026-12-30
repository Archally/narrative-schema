// SPDX-License-Identifier: Apache-2.0
export declare const REQUIRED_NARRATIVE_SCHEMA_URNS: readonly string[];

export declare class NarrativeSchemaRegistryError extends Error {
  readonly path: string;
  constructor(message: string, targetPath: string);
}

export declare function resolveHistoricalSchemasDir(): string;

export declare function resolveSchemaLocations(
  schemasInputDir: string,
): { suiteDir: string; schemaRoot: string };

export declare function formatAjvErrors(
  errors:
    | readonly {
        instancePath?: string;
        message?: string;
        keyword: string;
        schemaPath: string;
        params: { failingKeyword?: string };
      }[]
    | null
    | undefined,
  resource?: string,
): Array<{ instancePath: string; message: string; formatted: string }>;

export declare function loadNarrativeSchemaRegistry(schemasInputDir: string): {
  suiteDir: string;
  schemaRoot: string;
  releaseVersion: unknown;
  checkFormats: unknown;
  getValidator: (urn: string) => unknown;
  getScenesSchema: (urn?: string | null) => Record<string, unknown>;
};
