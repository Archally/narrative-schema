#!/usr/bin/env node
// @ts-check
import { randomUUID } from 'node:crypto';
import {
  existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { comparePopulation } from './coverage.mjs';
import { readSuite } from './introspect.mjs';
import { generatedBanner, renderAtlas } from './render.mjs';

const TOOL_DIR = import.meta.dirname;
const usage = 'Usage: node cli.mjs generate | check | coverage <inventory.json> [--schemas <dir>] [--out <dir>]';

function compareVersionLinesDesc(left, right) {
  const leftParts = left.slice(1).split('.').map(Number);
  const rightParts = right.slice(1).split('.').map(Number);
  const majorDiff = (rightParts[0] ?? 0) - (leftParts[0] ?? 0);
  return majorDiff !== 0 ? majorDiff : (rightParts[1] ?? 0) - (leftParts[1] ?? 0);
}

/**
 * Resolve the default Narrative schema directory relative to this tool.
 * Prefers the highest installed `schema/vMAJOR.MINOR` directory when present,
 * otherwise falls back to `v1/schema`.
 *
 * @param {string} [baseDir]
 * @returns {string}
 */
export function resolveDefaultSchemaDir(baseDir = TOOL_DIR) {
  const root = resolve(baseDir, '../..');
  const deployedParent = join(root, 'schema');
  if (existsSync(deployedParent) && statSync(deployedParent).isDirectory()) {
    const versionLines = readdirSync(deployedParent, { withFileTypes: true })
      .filter(entry => entry.isDirectory() && /^v\d+\.\d+$/.test(entry.name))
      .map(entry => entry.name)
      .sort(compareVersionLinesDesc);
    for (const line of versionLines) {
      const candidate = join(deployedParent, line);
      if (existsSync(join(candidate, 'narrative.talk.schema.yaml'))) {
        return candidate;
      }
    }
  }
  return join(root, 'v1', 'schema');
}

function toPosix(filePath) {
  return filePath.split(sep).join('/');
}

function deriveRenderOptions(schemaDir, outputDir) {
  const linkBase = toPosix(relative(outputDir, schemaDir)).replace(/\/+$/, '') || '.';
  const normalizedSchema = toPosix(schemaDir).replace(/\/+$/, '');
  const installedMatch = normalizedSchema.match(/\/(schema\/v\d+\.\d+)$/);
  if (installedMatch) {
    return {
      schemaLinkBase: linkBase,
      schemaLabel: installedMatch[1],
      generateCommand: 'npm run atlas',
      checkCommand: 'npm run atlas:check',
    };
  }
  if (normalizedSchema.endsWith('/v1/schema')) {
    return {
      schemaLinkBase: linkBase,
      schemaLabel: 'v1/schema',
      generateCommand: 'npm run atlas:narrative',
      checkCommand: 'npm run atlas:narrative:check',
    };
  }
  return {
    schemaLinkBase: linkBase,
    schemaLabel: linkBase,
    generateCommand: 'npm run atlas',
    checkCommand: 'npm run atlas:check',
  };
}

function parseCliArgs(argv) {
  const defaultRoot = resolve(TOOL_DIR, '../..');
  const parsed = {
    mode: /** @type {string | undefined} */ (undefined),
    inventoryPath: /** @type {string | undefined} */ (undefined),
    schemaDir: resolveDefaultSchemaDir(TOOL_DIR),
    outputDir: join(defaultRoot, 'docs', 'atlas'),
    help: false,
  };
  const positional = [];
  for (let index = 0; index < argv.length; index++) {
    const token = argv[index];
    if (token === '--help' || token === '-h') {
      parsed.help = true;
      return parsed;
    }
    if (token === '--schemas' || token === '--out') {
      const value = argv[index + 1];
      if (!value || value.startsWith('--')) {
        throw new Error(usage);
      }
      if (token === '--schemas') {
        parsed.schemaDir = resolve(value);
      } else {
        parsed.outputDir = resolve(value);
      }
      index++;
      continue;
    }
    if (token.startsWith('-')) {
      throw new Error(usage);
    }
    positional.push(token);
  }
  parsed.mode = positional[0];
  parsed.inventoryPath = positional[1];
  if (positional.length > 2) {
    throw new Error(usage);
  }
  return parsed;
}

// A renamed page becomes obsolete rather than disappearing on regeneration.
function readOutput(outputDir, name) {
  try {
    return readFileSync(join(outputDir, name), 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') {
      return undefined;
    }
    throw error;
  }
}

function obsoletePages(outputDir, files) {
  let entries;
  try {
    entries = readdirSync(outputDir, { withFileTypes: true });
  } catch (error) {
    if (error.code === 'ENOENT') {
      return [];
    }
    throw error;
  }
  return entries
    .filter(entry => entry.isFile())
    .map(entry => entry.name)
    .filter(name => name.endsWith('.md') && !files.has(name))
    .filter(name => readOutput(outputDir, name)?.startsWith(generatedBanner))
    .sort();
}

function check(outputDir, files, generateCommand, log) {
  const drift = [];
  for (const [name, content] of files) {
    const actual = readOutput(outputDir, name);
    if (actual === content) {
      continue;
    }
    drift.push(`${actual === undefined ? 'missing' : 'stale'}: ${name}`);
  }
  for (const name of obsoletePages(outputDir, files)) {
    drift.push(`obsolete: ${name} (remove this generated page)`);
  }
  if (drift.length) {
    console.error(`Narrative atlas drift (${drift.length} pages)\n${drift.join('\n')}\nRun ${generateCommand}.`);
    return 1;
  }
  log(`Narrative atlas is current (${files.size} pages).`);
  return 0;
}

function generate(outputDir, files, generateCommand, log) {
  mkdirSync(outputDir, { recursive: true });
  let written = 0;
  for (const [name, content] of files) {
    if (readOutput(outputDir, name) === content) {
      continue;
    }
    const temporary = join(outputDir, `.${name}.${randomUUID()}.tmp`);
    try {
      writeFileSync(temporary, content, { encoding: 'utf8', flag: 'wx', flush: true });
      renameSync(temporary, join(outputDir, name));
      written++;
    } finally {
      rmSync(temporary, { force: true });
    }
  }
  log(`Narrative atlas generated (${files.size} pages, ${written} written).`);
  return check(outputDir, files, generateCommand, log);
}

function main(argv) {
  const parsed = parseCliArgs(argv);
  if (parsed.help) {
    console.log(usage);
    return 0;
  }
  if (parsed.mode === 'coverage') {
    if (!parsed.inventoryPath) {
      throw new Error(usage);
    }
    const atlas = readSuite(parsed.schemaDir);
    const inventory = JSON.parse(readFileSync(parsed.inventoryPath, 'utf8'));
    const result = comparePopulation(atlas.rows, inventory.rows);
    console.log(JSON.stringify(result, null, 2));
    return result.omissions.length ? 1 : 0;
  }
  if (!['generate', 'check'].includes(parsed.mode ?? '')) {
    throw new Error(usage);
  }
  if (parsed.inventoryPath !== undefined) {
    throw new Error(usage);
  }
  return writeAtlas(parsed.schemaDir, parsed.outputDir, parsed.mode);
}

export function writeAtlas(schemaDir, outputDir, mode = 'generate', log = console.log) {
  const renderOptions = deriveRenderOptions(schemaDir, outputDir);
  const files = renderAtlas(readSuite(schemaDir), renderOptions);
  return mode === 'generate'
    ? generate(outputDir, files, renderOptions.generateCommand, log)
    : check(outputDir, files, renderOptions.generateCommand, log);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error(`Narrative atlas: ${error.message}`);
    process.exitCode = 2;
  }
}
