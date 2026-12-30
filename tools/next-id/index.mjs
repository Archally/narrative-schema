// @ts-check
// Read-only next-ID allocator for Narrative models.
// Reads a built model.json snapshot and validates prefixes against the shipped metamodel schema.

import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import {
  NARRATIVE_ID_MIN_WIDTH,
  NARRATIVE_THREE_DIGIT_MAX_SUFFIX,
  buildNarrativePrefixIdPattern,
  formatNarrativeEntityId,
  isOpenEndedNarrativePrefix,
} from '../validator/core/id-format.mjs';

const NEXT_ID_DIR = path.dirname(fileURLToPath(import.meta.url));
const PREFIX_KEY_RE = /^[A-Z]{1,5}$/;
const ID_WIDTH = NARRATIVE_ID_MIN_WIDTH;
const MAX_SUFFIX = NARRATIVE_THREE_DIGIT_MAX_SUFFIX;
const ALLOCATION_USAGE = 'Usage: narrative-next-id <model.json> <PREFIX> [--metamodel PATH] [--count N] [--json]';

class AllocationExhaustedError extends Error {}

/**
 * @param {string} left
 * @param {string} right
 * @returns {number}
 */
function compareVersionLinesDesc(left, right) {
  const leftParts = left.slice(1).split('.').map(Number);
  const rightParts = right.slice(1).split('.').map(Number);
  const majorDiff = (rightParts[0] ?? 0) - (leftParts[0] ?? 0);
  if (majorDiff !== 0) {
    return majorDiff;
  }
  return (rightParts[1] ?? 0) - (leftParts[1] ?? 0);
}

/**
 * Auto-detect the default Narrative metamodel schema path relative to this tool.
 * Checks deployed `../../schema/v1.6/narrative.metamodel.schema.yaml`, then highest
 * `../../schema/v<major>.<minor>`, then the source layout `../../v1/schema`.
 *
 * @param {string} [baseDir]
 * @returns {string}
 */
export function resolveDefaultMetamodelPath(baseDir = NEXT_ID_DIR) {
  const deployedSchemaParent = path.resolve(baseDir, '..', '..', 'schema');
  const pinnedCandidate = path.join(deployedSchemaParent, 'v1.6', 'narrative.metamodel.schema.yaml');
  if (fs.existsSync(pinnedCandidate)) {
    return pinnedCandidate;
  }
  if (fs.existsSync(deployedSchemaParent) && fs.statSync(deployedSchemaParent).isDirectory()) {
    const versionLines = fs.readdirSync(deployedSchemaParent, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && /^v\d+\.\d+$/.test(entry.name))
      .map((entry) => entry.name)
      .sort(compareVersionLinesDesc);
    for (const line of versionLines) {
      const candidate = path.join(deployedSchemaParent, line, 'narrative.metamodel.schema.yaml');
      if (fs.existsSync(candidate)) {
        return candidate;
      }
    }
  }
  const sourceCandidate = path.resolve(baseDir, '..', '..', 'v1', 'schema', 'narrative.metamodel.schema.yaml');
  if (fs.existsSync(sourceCandidate)) {
    return sourceCandidate;
  }
  return path.resolve('schema/v1.6/narrative.metamodel.schema.yaml');
}

/**
 * Load the schema-backed authored ID prefix allowlist from `narrative.metamodel.schema.yaml`.
 * Reads `x-gdsm.schema_graph` and admits only entries backed by a shipped schema file
 * (excluding reserved entries whose `schema` is null).
 *
 * @param {string} [metamodelPath]
 * @returns {Map<string, { prefix: string, schema: string, entity: string, description: string }>}
 */
export function loadAllowedPrefixes(metamodelPath = resolveDefaultMetamodelPath()) {
  const resolved = path.resolve(metamodelPath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`Narrative metamodel schema not found: ${resolved}`);
  }
  const parsed = YAML.parse(fs.readFileSync(resolved, 'utf8'));
  const schemaGraph = parsed?.['x-gdsm']?.schema_graph;
  if (!schemaGraph || typeof schemaGraph !== 'object' || Array.isArray(schemaGraph)) {
    throw new Error(`Missing x-gdsm.schema_graph prefix inventory in ${resolved}`);
  }

  /** @type {Map<string, { prefix: string, schema: string, entity: string, description: string }>} */
  const allowed = new Map();
  for (const key of Object.keys(schemaGraph).sort((a, b) => a.localeCompare(b))) {
    if (!PREFIX_KEY_RE.test(key)) {
      continue;
    }
    const entry = schemaGraph[key];
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      continue;
    }
    if (typeof entry.schema !== 'string' || entry.schema.trim().length === 0) {
      continue;
    }
    allowed.set(key, {
      prefix: key,
      schema: entry.schema,
      entity: typeof entry.entity === 'string' ? entry.entity : key,
      description: typeof entry.description === 'string' ? entry.description : '',
    });
  }

  if (allowed.size === 0) {
    throw new Error(`No schema-backed ID prefixes found in ${resolved}`);
  }
  return allowed;
}

/**
 * Suggest the next unused three-digit authored ID for `prefix` from a built model snapshot.
 * Inspects only authored `model.entities` (ignoring reference-only IDs).
 *
 * @param {unknown} model
 * @param {string} prefix
 * @param {ReadonlyMap<string, unknown>} allowedPrefixes
 * @returns {string}
 */
export function suggestNextId(model, prefix, allowedPrefixes) {
  return suggestIds(model, prefix, allowedPrefixes, 1).ids[0];
}

/**
 * @param {unknown} model
 * @param {string} prefix
 * @param {ReadonlyMap<string, unknown>} allowedPrefixes
 * @param {number} count
 */
function suggestIds(model, prefix, allowedPrefixes, count) {
  if (typeof prefix !== 'string' || !allowedPrefixes.has(prefix)) {
    const known = [...allowedPrefixes.keys()].join(', ');
    throw new Error(`Unknown Narrative prefix: ${String(prefix)}. Known prefixes: ${known}`);
  }
  if (!model || typeof model !== 'object' || Array.isArray(model)) {
    throw new Error('Expected a built model JSON object with an entities array');
  }
  const entities = /** @type {Record<string, unknown>} */ (model).entities;
  if (!Array.isArray(entities)) {
    throw new Error('Expected a built model with an entities array');
  }

  const openEnded = isOpenEndedNarrativePrefix(prefix);
  const pattern = buildNarrativePrefixIdPattern(prefix);
  const occupiedIds = new Set();
  let maximum = 0;

  /** @param {unknown} candidate */
  const recordOccupiedId = (candidate) => {
    if (typeof candidate !== 'string') {
      return;
    }
    const match = pattern.exec(candidate);
    if (match) {
      occupiedIds.add(candidate);
      maximum = Math.max(maximum, Number(match[1]));
    }
  };

  for (const entity of entities) {
    if (!entity || typeof entity !== 'object' || Array.isArray(entity)) {
      throw new Error('Malformed built model: every entry in entities must be an object');
    }
    const entityRecord = /** @type {Record<string, unknown>} */ (entity);
    const id = entityRecord.id;
    if (typeof id !== 'string') {
      throw new Error('Malformed built model: every entity must carry a string id');
    }
    recordOccupiedId(id);
    if (prefix === 'SCE' && entityRecord.type === 'location') {
      const data = entityRecord.data;
      if (data && typeof data === 'object' && !Array.isArray(data)) {
        const scenicElements = /** @type {Record<string, unknown>} */ (data).scenic_elements;
        if (Array.isArray(scenicElements)) {
          for (const rawElement of scenicElements) {
            if (rawElement && typeof rawElement === 'object' && !Array.isArray(rawElement)) {
              recordOccupiedId(/** @type {Record<string, unknown>} */ (rawElement).id);
            }
          }
        }
      }
    }
  }

  if (!openEnded && count > MAX_SUFFIX - maximum) {
    throw new AllocationExhaustedError(`Three-digit prefix range exhausted for ${prefix}`);
  }
  if (openEnded && count > Number.MAX_SAFE_INTEGER - maximum) {
    throw new AllocationExhaustedError(`Prefix range exhausted for ${prefix}`);
  }

  const ids = Array.from({ length: count }, (_, offset) =>
    formatNarrativeEntityId(prefix, maximum + 1 + offset));
  return { ids, occupiedCount: occupiedIds.size, entitiesScanned: entities.length };
}

/**
 * Return CLI help text.
 *
 * @returns {string}
 */
export function getNextIdHelpText() {
  return [
    ALLOCATION_USAGE,
    '       narrative-next-id --list [--metamodel PATH]',
    '       narrative-next-id --help',
    '',
    'Suggests the next available Narrative entity ID from a built model.json snapshot (001-999, or 001 and on for SB).',
    'Each call reads the snapshot only; rebuild model.json before allocating again after concurrent edits.',
    '',
    'Options:',
    '  --metamodel, -s  Path to narrative.metamodel.schema.yaml (auto-detected by default)',
    '  --count N        Suggest N contiguous IDs (default: 1)',
    '  --json           Print the allocation result as JSON',
    '  --list           List all schema-backed Narrative ID prefixes and exit',
    '  --help, -h       Show this help message',
    '',
    'Exit codes:',
    '  0  Suggestions, prefix list, or help printed to stdout',
    '  1  The requested number of IDs does not fit in the remaining range',
    '  2  Usage, prefix, metamodel, or snapshot error',
  ].join('\n');
}

/**
 * Parse next-id CLI arguments.
 *
 * @param {readonly string[]} argv
 * @param {string} [defaultMetamodelPath]
 */
export function parseNextIdCliArgs(argv, defaultMetamodelPath) {
  const args = {
    modelFile: /** @type {string | null} */ (null),
    prefix: /** @type {string | null} */ (null),
    metamodel: defaultMetamodelPath ? path.resolve(defaultMetamodelPath) : resolveDefaultMetamodelPath(),
    count: /** @type {number | null} */ (null),
    json: false,
    list: false,
    help: false,
  };

  /** @type {string[]} */
  const positional = [];

  for (let i = 2; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--help' || token === '-h') {
      args.help = true;
      continue;
    }
    if (token === '--list') {
      args.list = true;
      continue;
    }
    if (token === '--json') {
      args.json = true;
      continue;
    }
    if (token === '--count') {
      const value = argv[i + 1];
      const count = Number(value);
      if (!/^[0-9]+$/.test(value ?? '') || !Number.isSafeInteger(count) || count < 1) {
        throw new Error('--count must be a positive safe integer');
      }
      args.count = count;
      i += 1;
      continue;
    }
    if (token === '--metamodel' || token === '-s') {
      const value = argv[i + 1];
      if (!value || value.startsWith('-')) {
        throw new Error(`Missing value for ${token}`);
      }
      args.metamodel = path.resolve(value);
      i += 1;
      continue;
    }
    if (token.startsWith('-')) {
      throw new Error(`Unknown argument: ${token}`);
    }
    positional.push(token);
  }

  if (args.help || args.list) {
    if (positional.length > 0) {
      throw new Error(`Unexpected positional argument: ${positional[0]}`);
    }
    if (args.list && (args.json || args.count !== null)) {
      throw new Error('--list cannot be combined with --count or --json');
    }
    return args;
  }

  if (positional.length !== 2) {
    throw new Error(ALLOCATION_USAGE);
  }

  args.modelFile = path.resolve(positional[0]);
  args.prefix = positional[1];
  return args;
}

/**
 * Execute the next-id CLI.
 *
 * @param {readonly string[]} [argv]
 * @param {{ defaultMetamodelPath?: string, io?: { stdout: (text: string) => void, stderr: (text: string) => void } }} [options]
 * @returns {0 | 1 | 2}
 */
export function runNextIdCli(argv = process.argv, options = {}) {
  const io = options.io ?? {
    stdout: (text) => console.log(text),
    stderr: (text) => console.error(text),
  };

  let args;
  try {
    args = parseNextIdCliArgs(argv, options.defaultMetamodelPath);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    io.stderr(message);
    return 2;
  }

  if (args.help) {
    io.stdout(getNextIdHelpText());
    return 0;
  }

  let allowedPrefixes;
  try {
    allowedPrefixes = loadAllowedPrefixes(args.metamodel);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    io.stderr(message);
    return 2;
  }

  if (args.list) {
    for (const entry of allowedPrefixes.values()) {
      io.stdout(`${entry.prefix}\t${entry.entity}\t${entry.schema}`);
    }
    return 0;
  }

  if (!args.modelFile || !args.prefix) {
    io.stderr(ALLOCATION_USAGE);
    return 2;
  }

  if (!fs.existsSync(args.modelFile)) {
    io.stderr(`Built model file not found: ${args.modelFile}`);
    return 2;
  }

  let parsedModel;
  try {
    parsedModel = JSON.parse(fs.readFileSync(args.modelFile, 'utf8'));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    io.stderr(`Invalid model JSON (${args.modelFile}): ${message}`);
    return 2;
  }

  try {
    const { ids, occupiedCount, entitiesScanned } = suggestIds(
      parsedModel, args.prefix, allowedPrefixes, args.count ?? 1,
    );
    if (args.json) {
      const suggestion = ids.length === 1 ? { id: ids[0] } : { ids };
      io.stdout(JSON.stringify({
        prefix: args.prefix,
        ...suggestion,
        width: ID_WIDTH,
        occupiedCount,
        scope: null,
        entitiesScanned,
      }));
    } else {
      io.stdout(ids.join('\n'));
    }
    return 0;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    io.stderr(message);
    return error instanceof AllocationExhaustedError ? 1 : 2;
  }
}
