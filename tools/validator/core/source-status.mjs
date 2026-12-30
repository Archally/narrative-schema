// @ts-check
// Source-loading and schema-availability classification for Narrative validation.
// Separates hard load failures (exit 2) from loaded-source validation findings (exit 1).
// Declared slides are checked for read and parse errors. They have no schema binding.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import { NarrativeReadError, readNarrativeSource, selectNarrativeRelease } from './reader.mjs';
import {
  NarrativeSchemaRegistryError,
  loadNarrativeSchemaRegistry,
  resolveHistoricalSchemasDir,
  resolveSchemaLocations,
} from './native-schema.mjs';
import { releaseAtLeast } from './suite-releases.mjs';

const CORE_DIR = path.dirname(fileURLToPath(import.meta.url));
const VALIDATOR_DIR = path.resolve(CORE_DIR, '..');

/** @type {Map<string, ReturnType<typeof loadNarrativeSchemaRegistry>>} */
const SEALED_HISTORICAL_REGISTRY_CACHE = new Map();

/**
 * Load and cache the immutable sealed historical 1.8.15 schema registry.
 *
 * @param {string} historicalSchemasDir
 */
function loadSealedHistoricalRegistry(historicalSchemasDir) {
  const cached = SEALED_HISTORICAL_REGISTRY_CACHE.get(historicalSchemasDir);
  if (cached && fs.existsSync(historicalSchemasDir)) {
    return cached;
  }
  const compiled = loadNarrativeSchemaRegistry(historicalSchemasDir);
  SEALED_HISTORICAL_REGISTRY_CACHE.set(historicalSchemasDir, compiled);
  return compiled;
}

/**
 * Read only the metamodel `x-gdsm.version` string when available without compiling Ajv.
 *
 * @param {string} schemaRoot
 * @returns {string | null}
 */
function peekMetamodelVersion(schemaRoot) {
  const metamodelPath = path.join(schemaRoot, 'narrative.metamodel.schema.yaml');
  if (!fs.existsSync(metamodelPath)) {
    return null;
  }
  try {
    const parsed = YAML.parse(fs.readFileSync(metamodelPath, 'utf8'));
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const xGdsm = /** @type {Record<string, unknown>} */ (parsed)['x-gdsm'];
      if (xGdsm && typeof xGdsm === 'object' && !Array.isArray(xGdsm)) {
        const version = /** @type {Record<string, unknown>} */ (xGdsm).version;
        if (typeof version === 'string') {
          return version;
        }
      }
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Return true when `attemptedSchemasPath` points at the default installed live schema folder
 * (either deployed `schema/v<M>.<m>` or source `v1[/schema]`).
 *
 * @param {string} attemptedSchemasPath
 * @returns {boolean}
 */
function isDefaultLiveSchemasPath(attemptedSchemasPath) {
  const sourceSuite = path.resolve(VALIDATOR_DIR, '..', '..', 'v1');
  if (
    attemptedSchemasPath === sourceSuite ||
    attemptedSchemasPath === path.join(sourceSuite, 'schema')
  ) {
    return true;
  }
  const deployedParent = path.resolve(VALIDATOR_DIR, '..', '..', 'schema');
  if (fs.existsSync(deployedParent) && fs.statSync(deployedParent).isDirectory()) {
    const parentPrefix = `${deployedParent}${path.sep}`;
    if (attemptedSchemasPath.startsWith(parentPrefix)) {
      const relative = path.relative(deployedParent, attemptedSchemasPath);
      if (/^v\d+\.\d+$/.test(relative)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Load schemas and authored Narrative source for validation, returning a structured
 * load-error result instead of throwing for expected operational failures.
 *
 * @param {string} modelInputPath
 * @param {string} schemasInputDir
 * @param {{ explicitSchemasDir?: boolean, sourceReleaseWhenUnpinned?: string }} [options]
 */
export function loadValidationInputs(modelInputPath, schemasInputDir, options = {}) {
  const attemptedModelPath = path.resolve(modelInputPath);
  const attemptedSchemasPath = path.resolve(schemasInputDir);

  let schemaRoot;
  try {
    ({ schemaRoot } = resolveSchemaLocations(attemptedSchemasPath));
  } catch (error) {
    if (error instanceof NarrativeSchemaRegistryError) {
      return {
        status: /** @type {const} */ ('load_error'),
        source: null,
        registry: null,
        schemaBackedPointers: [],
        loadError: {
          code: 'schemas_unavailable',
          path: error.path,
          message: error.message,
        },
        attemptedModelPath,
        attemptedSchemasPath,
      };
    }
    const message = error instanceof Error ? error.message : String(error);
    return {
      status: /** @type {const} */ ('load_error'),
      source: null,
      registry: null,
      schemaBackedPointers: [],
      loadError: {
        code: 'schemas_unavailable',
        path: attemptedSchemasPath,
        message,
      },
      attemptedModelPath,
      attemptedSchemasPath,
    };
  }

  const metamodelVersion = peekMetamodelVersion(schemaRoot);
  const liveIs190OrLater = releaseAtLeast(metamodelVersion, '1.9.0');
  const allowHistoricalDispatch =
    liveIs190OrLater || (!options.explicitSchemasDir && isDefaultLiveSchemasPath(attemptedSchemasPath));

  let registry = null;
  if (!allowHistoricalDispatch) {
    try {
      registry = loadNarrativeSchemaRegistry(attemptedSchemasPath);
    } catch (error) {
      if (error instanceof NarrativeSchemaRegistryError) {
        return {
          status: /** @type {const} */ ('load_error'),
          source: null,
          registry: null,
          schemaBackedPointers: [],
          loadError: {
            code: 'schemas_unavailable',
            path: error.path,
            message: error.message,
          },
          attemptedModelPath,
          attemptedSchemasPath,
        };
      }
      const message = error instanceof Error ? error.message : String(error);
      return {
        status: /** @type {const} */ ('load_error'),
        source: null,
        registry: null,
        schemaBackedPointers: [],
        loadError: {
          code: 'schemas_unavailable',
          path: attemptedSchemasPath,
          message,
        },
        attemptedModelPath,
        attemptedSchemasPath,
      };
    }
  }

  let source;
  try {
    source = readNarrativeSource(attemptedModelPath, options.sourceReleaseWhenUnpinned);
  } catch (error) {
    if (error instanceof NarrativeReadError) {
      return {
        status: /** @type {const} */ ('load_error'),
        source: null,
        registry,
        schemaBackedPointers: [],
        loadError: {
          code: error.code,
          path: error.path ?? attemptedModelPath,
          message: error.message,
        },
        attemptedModelPath: error.path ?? attemptedModelPath,
        attemptedSchemasPath,
      };
    }
    const message = error instanceof Error ? error.message : String(error);
    return {
      status: /** @type {const} */ ('load_error'),
      source: null,
      registry,
      schemaBackedPointers: [],
      loadError: {
        code: 'manifest_read_error',
        path: attemptedModelPath,
        message,
      },
      attemptedModelPath,
      attemptedSchemasPath,
    };
  }

  if (registry === null) {
    const releaseSelection = selectNarrativeRelease(source.root, source.manifestFile);
    const targetSchemasDir = releaseSelection.useHistoricalSchemas
      ? resolveHistoricalSchemasDir()
      : attemptedSchemasPath;
    try {
      const loadedRegistry = releaseSelection.useHistoricalSchemas
        ? loadSealedHistoricalRegistry(targetSchemasDir)
        : loadNarrativeSchemaRegistry(targetSchemasDir);
      registry = releaseSelection.useHistoricalSchemas
        ? { ...loadedRegistry, suiteDir: attemptedSchemasPath }
        : loadedRegistry;
    } catch (error) {
      if (error instanceof NarrativeSchemaRegistryError) {
        return {
          status: /** @type {const} */ ('load_error'),
          source,
          registry: null,
          schemaBackedPointers: [],
          loadError: {
            code: 'schemas_unavailable',
            path: error.path,
            message: error.message,
          },
          attemptedModelPath: source.manifestPath,
          attemptedSchemasPath: targetSchemasDir,
        };
      }
      const message = error instanceof Error ? error.message : String(error);
      return {
        status: /** @type {const} */ ('load_error'),
        source,
        registry: null,
        schemaBackedPointers: [],
        loadError: {
          code: 'schemas_unavailable',
          path: targetSchemasDir,
          message,
        },
        attemptedModelPath: source.manifestPath,
        attemptedSchemasPath: targetSchemasDir,
      };
    }
  }

  const schemaBackedPointers = source.pointers.filter(
    (pointer) => !pointer.readOnly && pointer.schemaUrn !== null,
  );

  for (const pointer of source.pointers) {
    if (pointer.status === 'unreadable' || pointer.status === 'parse_error') {
      const diag = source.diagnostics.find(
        (d) =>
          d.label === pointer.label &&
          (d.code === 'read_error' || d.code === 'parse_error'),
      );
      const code = pointer.status === 'parse_error' ? 'plane_parse_error' : 'plane_read_error';
      return {
        status: /** @type {const} */ ('load_error'),
        source,
        registry,
        schemaBackedPointers,
        loadError: {
          code,
          path: pointer.resolvedPath ?? source.manifestPath,
          message:
            diag?.message ??
            `Failed to load ${pointer.label} (${pointer.declaredFile ?? 'unknown file'})`,
        },
        attemptedModelPath: source.manifestPath,
        attemptedSchemasPath,
      };
    }
    if (pointer.status === 'loaded' && pointer.schemaUrn && !registry.getValidator(pointer.schemaUrn)) {
      return {
        status: /** @type {const} */ ('load_error'),
        source,
        registry,
        schemaBackedPointers,
        loadError: {
          code: 'schemas_unavailable',
          path: registry.schemaRoot,
          message: `Missing schema in registry for ${pointer.label}: ${pointer.schemaUrn}`,
        },
        attemptedModelPath: source.manifestPath,
        attemptedSchemasPath,
      };
    }
  }

  return {
    status: /** @type {const} */ ('loaded'),
    source,
    registry,
    schemaBackedPointers,
    loadError: null,
  };
}
