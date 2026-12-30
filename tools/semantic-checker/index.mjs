// @ts-check
// Public Narrative semantic checker adapter over @archally/semantic-checker.
// Delegates profile resolution, rule overrides, and finding normalization to ./evaluate.mjs
// while keeping filesystem loading, preflight validation, and CLI I/O in this adapter.

import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import {
  loadExtensions,
  loadRules,
} from '@archally/semantic-checker';
import {
  getBlockingPointerDiagnostics,
  loadAndBuildNarrativeModel,
} from '../model-builder/index.mjs';
import {
  formatValidationReportText,
  resolveDefaultSchemasDir,
  validateNarrative,
} from '../validator/index.mjs';
import { SHARED_STORY_INTEGRITY_RULE_IDS } from './rules/story-integrity.mjs';
import { toNarrativeCheckableModel } from './adapter.mjs';
import {
  NarrativeSemanticInputError,
  SEMANTIC_PROFILES,
  evaluateNarrativeSemantics,
  listCatalogRules,
  resolveSelectedScope,
  validateSemanticFacts,
} from './evaluate.mjs';

export const DEFAULT_NARRATIVE_RULES_DIR = fileURLToPath(
  new URL('./rules', import.meta.url),
);

export const NARRATIVE_LINT_CONFIG_FILES = Object.freeze([
  '.narrative-lint.yaml',
  '.narrative-lint.yml',
]);

// Entity kinds emitted by the portable Narrative v1 occurrence extractor.
const SNAPSHOT_ENTITY_TYPES = new Set([
  'asset', 'audio_cue', 'authored_slide', 'callout', 'character', 'character_relation',
  'claim', 'concept', 'dramatic_promise', 'evidence', 'goal', 'infographic', 'interaction', 'line',
  'location', 'moodboard', 'narrative', 'on_screen_text', 'packet', 'plot_thread', 'question',
  'rehearsal_check', 'scene', 'scene_segment', 'scenic_element', 'screenplay_block', 'shot',
  'silence_window', 'story_event', 'story_fact', 'story_object', 'story_path', 'suggested_slide',
  'thematic_throughline', 'transition', 'variant', 'view',
]);

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Load a rule-pack config override from an explicit file path, or auto-discover
 * `.narrative-lint.yaml` / `.narrative-lint.yml` in `modelRootDir` when omitted.
 *
 * @param {string} modelRootDir
 * @param {string} [explicitConfigPath]
 * @returns {{ config: Record<string, any>, configPath: string | null }}
 */
export function loadNarrativeSemanticConfig(modelRootDir, explicitConfigPath) {
  if (explicitConfigPath !== undefined) {
    const resolved = path.resolve(explicitConfigPath);
    if (!fs.existsSync(resolved)) {
      throw new Error(`Semantic rules config file not found: ${resolved}`);
    }
    const parsed = YAML.parse(fs.readFileSync(resolved, 'utf8'));
    if (parsed !== null && parsed !== undefined && !isRecord(parsed)) {
      throw new Error(`Semantic rules config must be a YAML mapping: ${resolved}`);
    }
    return {
      config: parsed ?? {},
      configPath: resolved,
    };
  }

  for (const fileName of NARRATIVE_LINT_CONFIG_FILES) {
    const candidate = path.join(modelRootDir, fileName);
    if (fs.existsSync(candidate)) {
      const parsed = YAML.parse(fs.readFileSync(candidate, 'utf8'));
      if (parsed !== null && parsed !== undefined && !isRecord(parsed)) {
        throw new Error(`Semantic rules config must be a YAML mapping: ${candidate}`);
      }
      return {
        config: parsed ?? {},
        configPath: candidate,
      };
    }
  }

  return { config: {}, configPath: null };
}

/**
 * List Narrative semantic checker rules (declarative, custom, and continuity/lens descriptors).
 *
 * @param {string} [rulesPath]
 * @param {{ profile?: 'all' | 'base' | 'film' }} [options]
 */
export async function listNarrativeSemanticRules(
  rulesPath = DEFAULT_NARRATIVE_RULES_DIR,
  options = {},
) {
  const rules = await loadRules(rulesPath);
  return listCatalogRules(rules, {
    includeBuiltinCustomRules: false,
    customKindLabel: 'custom',
    profile: options.profile ?? 'all',
  }).map((rule) => ({
    ...rule,
    provider_available: rule.kind !== 'lens' || SHARED_STORY_INTEGRITY_RULE_IDS.includes(rule.id),
  }));
}

/**
 * Run the Narrative semantic checker over a built model object via the shared evaluator.
 *
 * @param {any} builtModel
 * @param {{
 *   rulesPath?: string,
 *   config?: Record<string, any>,
 *   configPath?: string | null,
 *   profile?: 'auto' | 'base' | 'film' | string,
 *   lenses?: readonly string[],
 *   strict?: boolean,
 *   variantId?: string | null,
 *   language?: string | null,
 *   providers?: ReadonlyMap<string, any>,
 * }} [options]
 */
export async function runNarrativeSemanticCheck(builtModel, options = {}) {
  const rulesPath = options.rulesPath ?? DEFAULT_NARRATIVE_RULES_DIR;
  const rules = await loadRules(rulesPath);
  const extensions = await loadExtensions(rules);

  return evaluateNarrativeSemantics({
    model: builtModel,
    semanticFacts: builtModel?.semantic_facts,
    rules,
    extensions,
    includeBuiltinCustomRules: false,
    config: options.config ?? {},
    configPath: options.configPath ?? null,
    profile: options.profile,
    lenses: options.lenses,
    strict: Boolean(options.strict),
    variantId: options.variantId ?? null,
    language: options.language ?? null,
    providers: options.providers,
  });
}

/**
 * @param {unknown} value
 */
function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

/**
 * Validate the graph fields consumed by the checker, their source provenance, and optional semantic_facts.
 *
 * @param {any} model
 * @param {string} filename
 */
function validateBuiltSnapshot(model, filename) {
  /**
   * @param {boolean} condition
   * @param {string} field
   * @param {string} expectation
   */
  function requireField(condition, field, expectation) {
    if (!condition) {
      throw new Error(`Invalid built model JSON (${filename}): ${field} must be ${expectation}`);
    }
  }

  /**
   * @param {any} entry
   * @param {string} field
   * @param {string[]} keys
   */
  function requireStrings(entry, field, keys) {
    requireField(isRecord(entry), field, 'an object');
    for (const key of keys) {
      requireField(isNonEmptyString(entry[key]), `${field}.${key}`, 'a nonempty string');
    }
  }

  /**
   * @param {any} entry
   * @param {string} field
   */
  function requireLocations(entry, field) {
    requireStrings(entry.location, `${field}.location`, ['file', 'path']);
    requireField(Array.isArray(entry.occurrences) && entry.occurrences.length > 0,
      `${field}.occurrences`, 'a nonempty array');
    for (const [index, location] of entry.occurrences.entries()) {
      requireStrings(location, `${field}.occurrences[${index}]`, ['file', 'path']);
    }
  }

  requireField(isRecord(model), 'snapshot', 'an object');
  requireField(model.schema === 'narrative', 'schema', '"narrative"');
  requireField(model.schemaVersion === '1.0', 'schemaVersion', '"1.0"');
  requireStrings(model.metadata, 'metadata', ['manifestFile']);
  requireField(model.metadata.schemaVersion === model.schemaVersion, 'metadata.schemaVersion', 'equal to schemaVersion');
  for (const key of ['id', 'name', 'version']) {
    const value = model.metadata[key];
    requireField(value === null || typeof value === 'string', `metadata.${key}`, 'a string or null');
  }
  for (const key of ['entityTypeCounts', 'planeCounts', 'relationTypeCounts']) {
    const counts = model.metadata[key];
    const validCounts = isRecord(counts) && Object.values(counts).every((count) =>
      typeof count === 'number' && Number.isSafeInteger(count) && count >= 0);
    requireField(validCounts,
      `metadata.${key}`, 'an object with nonnegative integer counts');
  }
  requireField(Array.isArray(model.entities), 'entities', 'an array');
  requireField(Array.isArray(model.relations), 'relations', 'an array');
  requireField(isRecord(model.occurrences?.byIdCount), 'occurrences.byIdCount', 'an object');
  requireField(Array.isArray(model.diagnostics), 'diagnostics', 'an array');

  if (Object.hasOwn(model, 'semantic_facts') && model.semantic_facts !== undefined) {
    validateSemanticFacts(model.semantic_facts);
  }

  const entityIds = new Set();
  for (const [index, entity] of model.entities.entries()) {
    const field = `entities[${index}]`;
    requireStrings(entity, field, ['id', 'type', 'plane', 'name']);
    requireField(SNAPSHOT_ENTITY_TYPES.has(entity.type), `${field}.type`, 'a Narrative v1 entity kind');
    requireField(!entityIds.has(entity.id), `${field}.id`, 'unique among entities');
    entityIds.add(entity.id);
    requireField(isRecord(entity.data), `${field}.data`, 'an object');
    if (entity.type === 'scene' && Object.hasOwn(entity.data, 'timebox')) {
      const timebox = entity.data.timebox;
      const timeboxField = `${field}.data.timebox`;
      requireField(isRecord(timebox), timeboxField, 'an object');
      for (const bound of ['min', 'target', 'max']) {
        if (Object.hasOwn(timebox, bound)) {
          requireField(Number.isFinite(timebox[bound]), `${timeboxField}.${bound}`, 'a finite number');
        }
      }
    }
    requireLocations(entity, field);
    const occurrenceCounts = model.occurrences.byIdCount;
    const validCount = Object.hasOwn(occurrenceCounts, entity.id)
      && occurrenceCounts[entity.id] === entity.occurrences.length;
    requireField(validCount, `occurrences.byIdCount[${entity.id}]`, 'equal to the number of entity occurrences');
  }
  const relationIds = new Set();
  for (const [index, relation] of model.relations.entries()) {
    const field = `relations[${index}]`;
    requireStrings(relation, field, ['id', 'source', 'target', 'type', 'predicate']);
    requireField(!relationIds.has(relation.id), `${field}.id`, 'unique among relations');
    relationIds.add(relation.id);
    requireField(entityIds.has(relation.source), `${field}.source`, 'an entity ID in the snapshot');
    requireField(entityIds.has(relation.target), `${field}.target`, 'an entity ID in the snapshot');
    requireLocations(relation, field);
  }
  for (const [index, diagnostic] of model.diagnostics.entries()) {
    requireStrings(diagnostic, `diagnostics[${index}]`, ['role', 'code', 'message']);
  }
}

/**
 * Load either a built model JSON file or an authored Narrative directory/manifest.
 *
 * @param {string} inputPath
 * @param {'source' | 'snapshot'} inputMode
 */
function loadSemanticInput(inputPath, inputMode) {
  if (inputMode === 'snapshot') {
    let parsed;
    try {
      parsed = JSON.parse(fs.readFileSync(inputPath, 'utf8'));
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new Error(`Cannot read built model JSON (${inputPath}): ${detail}`);
    }
    validateBuiltSnapshot(parsed, inputPath);
    const blocking = getBlockingPointerDiagnostics(parsed);
    if (blocking.length > 0) {
      throw new Error(`Built model has broken plane pointer(s): ${blocking.map((diagnostic) => diagnostic.message).join('; ')}`);
    }
    return {
      model: parsed,
      modelRootDir: path.dirname(inputPath),
      displayTarget: inputPath,
      notices: [],
    };
  }

  const built = loadAndBuildNarrativeModel(inputPath);
  const blocking = getBlockingPointerDiagnostics(built.model);
  if (blocking.length > 0) {
    const details = blocking.map((diag) => diag.message).join('; ');
    throw new Error(`Model has broken plane pointer(s): ${details}`);
  }
  return {
    model: built.model,
    modelRootDir: built.source.rootDir,
    displayTarget: built.source.manifestPath,
    notices: built.notices ?? [],
  };
}

/**
 * Return CLI help text.
 *
 * @returns {string}
 */
export function getSemanticHelpText() {
  return [
    'Usage: narrative-check [PATH] [--model PATH] [--profile auto|base|film] [--lens ID...] [--variant ID] [--language TAG] [--config|--rules-config PATH] [--rules PATH] [--skip-preflight] [--strict] [--json] [--list] [--help]',
    '',
    'Runs Narrative semantic checks via @archally/semantic-checker and the shared profile evaluator.',
    'Validates source directories and manifests before evaluating rules. Built JSON checks cover the supplied graph.',
    '',
    'Arguments:',
    '  PATH                  Narrative directory, narrative.yaml manifest, or built model.json (default: .narrative/v1)',
    '',
    'Options:',
    '  --model, -m           Path to Narrative directory, manifest, or model.json',
    `  --profile             Rule profile (${SEMANTIC_PROFILES.join('|')}; default: auto). Full film requires Archally Pro.`,
    '  --lens                Add a semantic lens to the active profile (repeatable or comma-separated)',
    '  --variant             Select a declared delivery variant ID (DLV###)',
    '  --language            Select a declared delivery language tag',
    '  --config, -c          Override semantic config (replaces model-local .narrative-lint.yaml/.yml)',
    '  --rules-config        Alias for --config',
    '  --rules, -r           Override rule pack file or directory',
    '  --skip-preflight      Skip source conformance validation when you validate separately',
    '  --strict              Treat warnings as failing (exit 1)',
    '  --json                Emit structured JSON output',
    '  --list                List rules, default severities and provider availability in this installation',
    '  --help, -h            Show this help message',
    '',
    'Exit codes:',
    '  0  Passed (warnings/info allowed unless --strict)',
    '  1  Source conformance failed or semantic rules produced failing findings',
    '  2  Usage, config, profile/lens/rule error, unavailable requested provider/facts, input load, snapshot format, or engine error',
  ].join('\n');
}

/**
 * Split a `--lens` token value into trimmed non-empty lens IDs.
 *
 * @param {string} raw
 * @returns {string[]}
 */
function splitLensTokens(raw) {
  return raw
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

/**
 * Parse semantic-checker CLI arguments.
 *
 * @param {readonly string[]} argv
 */
export function parseSemanticCliArgs(argv) {
  const args = {
    model: path.resolve('.narrative/v1'),
    config: /** @type {string | undefined} */ (undefined),
    rules: /** @type {string | undefined} */ (undefined),
    profile: /** @type {string | undefined} */ (undefined),
    lenses: /** @type {string[]} */ ([]),
    variant: /** @type {string | undefined} */ (undefined),
    language: /** @type {string | undefined} */ (undefined),
    strict: false,
    skipPreflight: false,
    json: false,
    list: false,
    help: false,
  };

  let modelSet = false;

  /**
   * @param {string} flag
   * @param {number} index
   * @returns {string}
   */
  const requireNextValue = (flag, index) => {
    const value = argv[index + 1];
    if (!value || value.startsWith('-')) {
      throw new Error(`Missing value for ${flag}`);
    }
    return value;
  };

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
    if (token === '--strict') {
      args.strict = true;
      continue;
    }
    if (token === '--skip-preflight') {
      args.skipPreflight = true;
      continue;
    }
    if (token === '--json') {
      args.json = true;
      continue;
    }
    if (token === '--model' || token === '-m') {
      args.model = path.resolve(requireNextValue(token, i));
      modelSet = true;
      i += 1;
      continue;
    }
    if (token === '--config' || token === '-c' || token === '--rules-config') {
      args.config = path.resolve(requireNextValue(token, i));
      i += 1;
      continue;
    }
    if (token === '--rules' || token === '-r') {
      args.rules = path.resolve(requireNextValue(token, i));
      i += 1;
      continue;
    }
    if (token === '--profile') {
      args.profile = requireNextValue(token, i);
      i += 1;
      continue;
    }
    if (token.startsWith('--profile=')) {
      const value = token.slice('--profile='.length);
      if (!value) {
        throw new Error('Missing value for --profile');
      }
      args.profile = value;
      continue;
    }
    if (token === '--lens') {
      const value = requireNextValue(token, i);
      args.lenses.push(...splitLensTokens(value));
      i += 1;
      continue;
    }
    if (token.startsWith('--lens=')) {
      args.lenses.push(...splitLensTokens(token.slice('--lens='.length)));
      continue;
    }
    if (token === '--variant') {
      args.variant = requireNextValue(token, i);
      i += 1;
      continue;
    }
    if (token.startsWith('--variant=')) {
      const value = token.slice('--variant='.length);
      if (!value) {
        throw new Error('Missing value for --variant');
      }
      args.variant = value;
      continue;
    }
    if (token === '--language') {
      args.language = requireNextValue(token, i);
      i += 1;
      continue;
    }
    if (token.startsWith('--language=')) {
      const value = token.slice('--language='.length);
      if (!value) {
        throw new Error('Missing value for --language');
      }
      args.language = value;
      continue;
    }
    if (token.startsWith('-')) {
      throw new Error(`Unknown argument: ${token}`);
    }
    if (modelSet) {
      throw new Error(`Unexpected extra positional argument: ${token}`);
    }
    args.model = path.resolve(token);
    modelSet = true;
  }

  return args;
}

/**
 * Format a completed semantic check result as human-readable text.
 *
 * @param {any} result
 * @param {string} displayTarget
 * @returns {string}
 */
export function formatSemanticReportText(result, displayTarget) {
  /** @type {string[]} */
  const lines = [];
  lines.push(`Model:     ${displayTarget}`);
  lines.push(`Config:    ${result.config_path ?? '(defaults)'}`);
  lines.push(`Profile:   ${result.effective_profile} (requested: ${result.profile}, source: ${result.profile_source})`);
  lines.push(
    `Rules:     ${result.rules_loaded} (${result.rules_evaluated} evaluated, ${result.rules_disabled} disabled, ${result.rules_unavailable} unavailable)`,
  );
  lines.push(`Entities:  ${result.entities}`);
  lines.push(`Relations: ${result.relations}`);
  if (result.timing) {
    lines.push(`Timing:    unavailable (${result.timing.diagnostic})`);
  }
  if (Array.isArray(result.unavailable_rules) && result.unavailable_rules.length > 0) {
    const names = result.unavailable_rules.map((entry) => `${entry.id} (${entry.reason})`).join(', ');
    lines.push(`Coverage:  unavailable rules: ${names}`);
  }
  if (
    result.coverage?.film === 'partial' &&
    Array.isArray(result.coverage.incomplete_rules) &&
    result.coverage.incomplete_rules.length > 0
  ) {
    lines.push(`Coverage:  partial film continuity (${result.coverage.incomplete_rules.join(', ')})`);
  }
  lines.push('');

  const groups = [
    { label: 'Errors', items: result.issues.filter((issue) => issue.severity === 'error') },
    { label: 'Warnings', items: result.issues.filter((issue) => issue.severity === 'warn') },
    { label: 'Info', items: result.issues.filter((issue) => issue.severity === 'info') },
  ];

  for (const group of groups) {
    if (group.items.length === 0) {
      continue;
    }
    lines.push(`${group.label}:`);
    for (const issue of group.items) {
      const loc = issue.file ? ` (${issue.file}${issue.path ? `#${issue.path}` : ''})` : '';
      lines.push(`  [${issue.ruleId}] ${issue.message}${loc}`);
    }
    lines.push('');
  }

  const summary = `${result.counts.error} error(s), ${result.counts.warn} warning(s), ${result.counts.info} info(s)`;
  if (!result.passed) {
    lines.push(`FAILED: ${summary}${result.strict ? ' (strict)' : ''}.`);
  } else if (result.issues.length > 0) {
    lines.push(`PASSED: ${summary}.`);
  } else {
    lines.push('PASSED: no issues found.');
  }

  return lines.join('\n');
}

/**
 * Format an engine/operational error distinctly from a completed check with findings.
 *
 * @param {unknown} error
 */
function buildEngineErrorReport(error) {
  const err = error instanceof Error ? error : new Error(String(error));
  const code = typeof /** @type {any} */ (err).code === 'string'
    ? /** @type {any} */ (err).code
    : undefined;
  const details = /** @type {any} */ (err).details;
  return {
    status: /** @type {const} */ ('engine_error'),
    passed: false,
    exit_code: /** @type {const} */ (2),
    error: {
      name: err.name || 'Error',
      ...(code ? { code } : {}),
      message: code === 'unavailable_provider'
        ? `${err.message} Omit the unavailable lenses and use --profile auto for supported checks, or --profile base for base checks. Use --list to see which lenses have providers.`
        : err.message,
      ...(details !== undefined ? { details } : {}),
    },
  };
}

/**
 * Execute the Narrative semantic-checker CLI, returning exit code 0, 1, or 2.
 *
 * @param {readonly string[]} [argv]
 * @param {{ io?: { stdout: (text: string) => void, stderr: (text: string) => void } }} [options]
 * @returns {Promise<0 | 1 | 2>}
 */
export async function runSemanticCli(argv = process.argv, options = {}) {
  const io = options.io ?? {
    stdout: (text) => console.log(text),
    stderr: (text) => console.error(text),
  };

  let args;
  try {
    args = parseSemanticCliArgs(argv);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    io.stderr(`Semantic check failed: ${message}`);
    return 2;
  }

  if (args.help) {
    io.stdout(getSemanticHelpText());
    return 0;
  }

  try {
    if (args.list) {
      const rules = await listNarrativeSemanticRules(args.rules ?? DEFAULT_NARRATIVE_RULES_DIR);
      if (args.json) {
        io.stdout(JSON.stringify({ status: 'listed', rules }, null, 2));
        return 0;
      }
      const lines = ['Rule catalog:', ''];
      for (const rule of rules) {
        const profileTag = rule.profiles.length > 0 ? `, profiles: ${rule.profiles.join('/')}` : ', opt-in lens';
        const availability = rule.provider_available ? 'provider available' : 'provider unavailable';
        lines.push(`  ${rule.id} (default: ${rule.severity}, ${rule.kind}${profileTag}; ${availability})`);
        lines.push(`    ${rule.description}`);
        lines.push('');
      }
      io.stdout(lines.join('\n').trimEnd());
      return 0;
    }

    const inputMode = args.model.endsWith('.json') && !fs.statSync(args.model, { throwIfNoEntry: false })?.isDirectory()
      ? 'snapshot'
      : 'source';
    const validation = inputMode === 'source' && !args.skipPreflight
      ? validateNarrative({ modelPath: args.model, schemasPath: resolveDefaultSchemasDir() })
      : null;
    if (validation) {
      if (!args.json) {
        const output = validation.load_status === 'load_error' ? io.stderr : io.stdout;
        const text = formatValidationReportText(validation);
        output(validation.exit_code === 0 ? text : `${text}\nSemantic rules were not evaluated.`);
      }
      if (validation.exit_code !== 0) {
        if (args.json) {
          io.stdout(JSON.stringify({
            status: 'preflight_failed',
            passed: false,
            exit_code: validation.exit_code,
            input_mode: inputMode,
            rules_evaluated: false,
            validation,
          }, null, 2));
        }
        return validation.exit_code;
      }
    }

    const input = loadSemanticInput(args.model, inputMode);
    const builderNotices = inputMode === 'source' && args.skipPreflight ? input.notices : [];
    const loadedConfig = loadNarrativeSemanticConfig(input.modelRootDir, args.config);
    const result = await runNarrativeSemanticCheck(input.model, {
      rulesPath: args.rules ?? DEFAULT_NARRATIVE_RULES_DIR,
      config: loadedConfig.config,
      configPath: loadedConfig.configPath,
      profile: args.profile,
      lenses: args.lenses.length > 0 ? args.lenses : undefined,
      strict: args.strict,
      variantId: args.variant ?? null,
      language: args.language ?? null,
    });

    const reportNotices = validation?.notices ?? builderNotices;
    if (args.json) {
      io.stdout(JSON.stringify({
        ...result,
        input_mode: inputMode,
        ...(reportNotices.length > 0 ? { notices: reportNotices } : {}),
        validation,
      }, null, 2));
      return result.exit_code;
    }

    for (const notice of builderNotices) {
      io.stderr(`Notice: ${notice.message}`);
    }
    io.stdout(formatSemanticReportText(result, input.displayTarget));
    return result.exit_code;
  } catch (error) {
    const report = buildEngineErrorReport(error);
    if (args.json) {
      io.stdout(JSON.stringify(report, null, 2));
      return 2;
    }
    io.stderr(`Semantic check failed (${report.error.name}): ${report.error.message}`);
    return 2;
  }
}

export {
  NarrativeSemanticInputError,
  SEMANTIC_PROFILES,
  evaluateNarrativeSemantics,
  listCatalogRules,
  resolveSelectedScope,
  toNarrativeCheckableModel,
  validateSemanticFacts,
};
