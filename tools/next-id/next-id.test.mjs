// @ts-check
// Portable unit and CLI tests for the Narrative next-id tool.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import {
  loadAllowedPrefixes,
  resolveDefaultMetamodelPath,
  suggestNextId,
} from './index.mjs';
import { extractSingleNarrativePrefixFromSchemaPattern } from '../validator/core/id-format.mjs';

const NEXT_ID_DIR = path.dirname(fileURLToPath(import.meta.url));
const CLI_PATH = path.join(NEXT_ID_DIR, 'cli.mjs');
const METAMODEL_PATH = resolveDefaultMetamodelPath(NEXT_ID_DIR);
const SCHEMAS_DIR = path.dirname(METAMODEL_PATH);

const EXPECTED_ACTIVE_PREFIXES = [
  'A',
  'AC',
  'AQ',
  'AW',
  'C',
  'CHK',
  'CHR',
  'CLM',
  'CO',
  'CRL',
  'DLV',
  'E',
  'EVT',
  'FCT',
  'G',
  'IG',
  'INT',
  'LN',
  'LOC',
  'MBD',
  'N',
  'OBJ',
  'OT',
  'PKT',
  'PRM',
  'PTH',
  'SB',
  'SC',
  'SCE',
  'SEG',
  'SH',
  'SL',
  'THD',
  'THM',
  'TR',
  'VW',
];

/**
 * @param {string[]} args
 */
function runCli(args) {
  return spawnSync(process.execPath, [CLI_PATH, ...args], {
    cwd: NEXT_ID_DIR,
    encoding: 'utf8',
  });
}

/**
 * Recursively collect schema files under a directory.
 *
 * @param {string} directory
 * @returns {string[]}
 */
function collectSchemaFiles(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      return collectSchemaFiles(full);
    }
    if (entry.name.endsWith('.schema.yaml')) {
      return [full];
    }
    return [];
  }).sort();
}

/**
 * Collect concrete `^<PREFIX>[0-9]{3}$` entity ID patterns declared on `properties.id` across schemas,
 * following local `#/$defs/` and metamodel `$defs` `$ref` targets.
 *
 * @param {unknown} node
 * @param {string} currentPath
 * @param {Set<string>} prefixes
 * @param {Record<string, unknown> | undefined} localDefs
 * @param {Record<string, unknown> | undefined} metamodelDefs
 */
function collectConcreteIdPrefixes(node, currentPath, prefixes, localDefs, metamodelDefs) {
  if (!node || typeof node !== 'object') {
    return;
  }
  const record = /** @type {Record<string, unknown>} */ (node);
  if (currentPath.endsWith('.id')) {
    let pattern = typeof record.pattern === 'string' ? record.pattern : undefined;
    if (!pattern && typeof record.$ref === 'string') {
      const localMatch = /^#\/\$defs\/([^/]+)$/.exec(record.$ref);
      const metamodelMatch = /^urn:narrative:metamodel:1\.0\.0#\/\$defs\/([^/]+)$/.exec(record.$ref);
      const targetDef = localMatch
        ? localDefs?.[localMatch[1]]
        : (metamodelMatch ? metamodelDefs?.[metamodelMatch[1]] : undefined);
      if (targetDef && typeof targetDef === 'object' && !Array.isArray(targetDef)) {
        const defPattern = /** @type {Record<string, unknown>} */ (targetDef).pattern;
        if (typeof defPattern === 'string') {
          pattern = defPattern;
        }
      }
    }
    if (pattern) {
      const prefix = extractSingleNarrativePrefixFromSchemaPattern(pattern);
      if (prefix) {
        prefixes.add(prefix);
      }
    }
  }
  for (const [key, value] of Object.entries(record)) {
    const nextPath = currentPath ? `${currentPath}.${key}` : key;
    collectConcreteIdPrefixes(value, nextPath, prefixes, localDefs, metamodelDefs);
  }
}

test('next-id source files contain zero workspace or tsx imports', () => {
  for (const name of ['index.mjs', 'cli.mjs']) {
    const text = fs.readFileSync(path.join(NEXT_ID_DIR, name), 'utf8');
    const importLines = text.split('\n').filter((line) => /^\s*import\s/.test(line));
    for (const line of importLines) {
      assert.doesNotMatch(line, /@archally\/|tsx/, `Disallowed import in ${name}: ${line}`);
    }
  }
});

test('allowlist matches model-wide schema-backed prefixes and excludes reserved and variant-local IDs', () => {
  const allowed = loadAllowedPrefixes(METAMODEL_PATH);
  assert.deepEqual([...allowed.keys()], EXPECTED_ACTIVE_PREFIXES);
  assert.equal(allowed.has('MU'), false, 'reserved prefix MU has schema: null and must be excluded');
  assert.equal(allowed.has('TRK'), false, 'variant-local cast tracks are outside model-wide allocation');

  // Every model-wide concrete ID pattern in the shipped schemas must be in the allowlist.
  const metamodelDoc = YAML.parse(fs.readFileSync(METAMODEL_PATH, 'utf8'));
  const metamodelDefs = metamodelDoc?.$defs && typeof metamodelDoc.$defs === 'object' && !Array.isArray(metamodelDoc.$defs)
    ? metamodelDoc.$defs
    : undefined;
  /** @type {Set<string>} */
  const schemaPrefixes = new Set();
  for (const file of collectSchemaFiles(SCHEMAS_DIR)) {
    const doc = YAML.parse(fs.readFileSync(file, 'utf8'));
    const localDefs = doc?.$defs && typeof doc.$defs === 'object' && !Array.isArray(doc.$defs)
      ? doc.$defs
      : undefined;
    const filePrefixes = new Set();
    collectConcreteIdPrefixes(doc, '', filePrefixes, localDefs, metamodelDefs);
    if (path.basename(file) === 'narrative.variants.schema.yaml') {
      assert.equal(doc.properties.variants.items.properties.cast_tracks.items.properties.id.pattern, '^TRK[0-9]{3}$');
      assert.equal(filePrefixes.delete('TRK'), true);
    }
    for (const prefix of filePrefixes) {
      schemaPrefixes.add(prefix);
    }
  }
  for (const prefix of schemaPrefixes) {
    assert.equal(allowed.has(prefix), true, `schema prefix ${prefix} missing from allowlist`);
  }
  // Causal interactions refine the legacy three-letter identifier to INT in the script schema.
  assert.equal(allowed.get('INT')?.schema, 'delivery/narrative.script.schema.yaml');
  assert.deepEqual([...schemaPrefixes].sort(), EXPECTED_ACTIVE_PREFIXES);
});

test('suggests max+1 with gaps, 001 when unused, handles duplicates, ignores reference-only IDs, and reports exhaustion', (context) => {
  const allowed = loadAllowedPrefixes(METAMODEL_PATH);

  const model = {
    entities: [
      { id: 'SC001', type: 'scene' },
      { id: 'SC005', type: 'scene' },
      { id: 'CLM002', type: 'claim' },
      { id: 'CLM002', type: 'claim' },
      { id: 'G001', type: 'goal', data: { note: 'mentions E999 and CLM099' } },
      { id: 'A999', type: 'asset' },
    ],
    relations: [
      { id: 'SC001--covers_claim--CLM050', source: 'SC001', target: 'CLM050', type: 'covers_claim' },
    ],
    occurrences: {
      unresolvedReferences: [
        { sourceId: 'SC001', targetId: 'E888', relationType: 'covers_evidence' },
      ],
    },
  };

  // Gaps: SC001, SC005 -> SC006 (highest authored suffix + 1).
  assert.equal(suggestNextId(model, 'SC', allowed), 'SC006');
  // Duplicates: two CLM002 -> CLM003; reference-only CLM050 and CLM099 ignored.
  assert.equal(suggestNextId(model, 'CLM', allowed), 'CLM003');
  // Unused prefix: E has only reference-only E888/E999 -> E001.
  assert.equal(suggestNextId(model, 'E', allowed), 'E001');
  // Completely unused prefix -> 001.
  assert.equal(suggestNextId(model, 'AQ', allowed), 'AQ001');
  // Exhaustion at 999.
  assert.throws(() => suggestNextId(model, 'A', allowed), /exhausted/i);
  // Unknown / reserved prefixes.
  assert.throws(() => suggestNextId(model, 'MU', allowed), /Unknown Narrative prefix/);
  assert.throws(() => suggestNextId(model, 'ZZZ', allowed), /Unknown Narrative prefix/);
  assert.throws(() => suggestNextId(model, 'sc', allowed), /Unknown Narrative prefix/);

  // Malformed models.
  assert.throws(() => suggestNextId(null, 'SC', allowed), /entities array/);
  assert.throws(() => suggestNextId({}, 'SC', allowed), /entities array/);
  assert.throws(() => suggestNextId({ entities: ['SC001'] }, 'SC', allowed), /must be an object/);
  assert.throws(() => suggestNextId({ entities: [{ type: 'scene' }] }, 'SC', allowed), /string id/);

  // CLI round-trip with temp file.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'narrative-next-id-'));
  context.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const modelPath = path.join(dir, 'model.json');
  fs.writeFileSync(modelPath, JSON.stringify(model), 'utf8');

  const okGap = runCli([modelPath, 'SC']);
  assert.equal(okGap.status, 0, okGap.stderr);
  assert.equal(okGap.stdout, 'SC006\n');
  assert.equal(okGap.stderr, '');

  const okUnused = runCli([modelPath, 'E']);
  assert.equal(okUnused.status, 0, okUnused.stderr);
  assert.equal(okUnused.stdout.trim(), 'E001');

  const exhausted = runCli([modelPath, 'A']);
  assert.equal(exhausted.status, 1);
  assert.equal(exhausted.stdout, '');
  assert.match(exhausted.stderr, /exhausted/i);

  const unknown = runCli([modelPath, 'MU']);
  assert.equal(unknown.status, 2);
  assert.equal(unknown.stdout, '');
  assert.match(unknown.stderr, /Unknown Narrative prefix/);

  const badJsonPath = path.join(dir, 'bad.json');
  fs.writeFileSync(badJsonPath, '{not json', 'utf8');
  const badJson = runCli([badJsonPath, 'SC']);
  assert.equal(badJson.status, 2);
  assert.equal(badJson.stdout, '');
  assert.match(badJson.stderr, /Invalid model JSON/);

  const missingFile = runCli([path.join(dir, 'missing.json'), 'SC']);
  assert.equal(missingFile.status, 2);
  assert.match(missingFile.stderr, /not found/i);

  const listRun = runCli(['--list']);
  assert.equal(listRun.status, 0, listRun.stderr);
  assert.equal(listRun.stdout.trim().split('\n').length, EXPECTED_ACTIVE_PREFIXES.length);

  const helpRun = runCli(['--help']);
  assert.equal(helpRun.status, 0);
  assert.match(helpRun.stdout, /Usage: narrative-next-id/);
});


test('allocates graph IDs from a freshly built Narrative source', (context) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'narrative-next-id-source-'));
  context.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const builder = path.resolve(NEXT_ID_DIR, '../model-builder/cli.mjs');
  const snapshot = path.join(directory, 'model.json');
  const manifestPath = path.join(directory, 'narrative.yaml');
  const manifest = {
    version: '1.0.0',
    name: 'ID allocation fixture',
    planes: {
      intent: { intent: 'intent.yaml' },
      knowledge: { concepts: 'concepts.yaml', claims: 'claims.yaml' },
      orchestration: { scenes: 'scenes.yaml' },
    },
  };
  const writeDocument = (file, document) => {
    fs.writeFileSync(path.join(directory, file), YAML.stringify(document), 'utf8');
  };
  writeDocument('intent.yaml', { version: '1.0.0', goals: [] });
  writeDocument('concepts.yaml', { version: '1.0.0', concepts: [] });
  writeDocument('claims.yaml', { version: '1.0.0', claims: [] });
  writeDocument('scenes.yaml', { version: '1.0.0', scenes: [{ id: 'SC001' }] });
  const build = () => {
    fs.writeFileSync(manifestPath, YAML.stringify(manifest), 'utf8');
    const result = spawnSync(process.execPath, [builder, directory, '--output', snapshot], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
  };
  const assertSuggestions = (number) => {
    for (const prefix of ['IG', 'PKT', 'PRM', 'SB', 'SEG', 'CRL', 'LOC', 'PTH', 'THD', 'SCE']) {
      const result = runCli([snapshot, prefix]);
      assert.equal(result.status, 0, result.stderr);
      assert.equal(result.stdout.trim(), `${prefix}${number}`);
    }
  };

  build();
  assertSuggestions('001');

  Object.assign(manifest.planes.knowledge, { infographics: 'infographics.yaml', storyworld: 'storyworld.yaml' });
  Object.assign(manifest.planes.orchestration, { screenplay: 'screenplay.yaml' });
  writeDocument('infographics.yaml', {
    version: '1.0.0',
    infographics: [{ id: 'IG001', picture_edition: 1, nodes: [{ id: 'first', kind: 'step' }] }],
  });
  writeDocument('screenplay.yaml', {
    version: '1.0.0',
    scenes: [{ scene_ref: 'SC001', segments: [{ id: 'SEG001', blocks: [{ id: 'SB001', kind: 'action' }] }] }],
    packets: [{ id: 'PKT001', name: 'Opening', path_refs: ['PTH001'] }],
  });
  writeDocument('storyworld.yaml', {
    version: '1.0.0',
    locations: [
      {
        id: 'LOC001',
        name: 'Harbour',
        scenic_elements: [{ id: 'SCE001', name: 'Harbour bell' }],
      },
    ],
    character_relations: [{ id: 'CRL001', from_character_ref: 'CHR001', to_character_ref: 'CHR002', kind: 'trusts' }],
  });
  writeDocument('scenes.yaml', {
    version: '1.1.0',
    scenes: [{ id: 'SC001' }],
    dramatic_promises: [{ id: 'PRM001', prompt: 'Open question', opened_in_scene_ref: 'SC001', expectation: 'deliberately_open' }],
    plot_threads: [{ id: 'THD001', label: 'Primary thread', scene_refs: ['SC001'] }],
    graph: { paths: [{ id: 'PTH001' }] },
  });
  build();
  assertSuggestions('002');
});

test('prints a snapshot allocation as JSON', (context) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'narrative-next-id-json-'));
  context.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const snapshot = path.join(directory, 'model.json');
  fs.writeFileSync(snapshot, JSON.stringify({
    entities: [{ id: 'SC001' }, { id: 'SC004' }, { id: 'SC004' }, { id: 'CLM999' }],
    relations: [{ target: 'SC099' }],
  }), 'utf8');

  const result = runCli([snapshot, 'SC', '--json']);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, '');
  assert.deepEqual(JSON.parse(result.stdout), {
    prefix: 'SC',
    id: 'SC005',
    width: 3,
    occupiedCount: 2,
    scope: null,
    entitiesScanned: 4,
  });
});

test('suggests a contiguous batch through 999 in text and JSON', (context) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'narrative-next-id-batch-'));
  context.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const snapshot = path.join(directory, 'model.json');
  fs.writeFileSync(snapshot, JSON.stringify({ entities: [{ id: 'SC997' }] }), 'utf8');

  const text = runCli([snapshot, 'SC', '--count', '2']);
  assert.equal(text.status, 0, text.stderr);
  assert.equal(text.stdout, 'SC998\nSC999\n');
  assert.equal(text.stderr, '');

  const json = runCli([snapshot, 'SC', '--count', '2', '--json']);
  assert.equal(json.status, 0, json.stderr);
  assert.equal(json.stderr, '');
  assert.deepEqual(JSON.parse(json.stdout), {
    prefix: 'SC',
    ids: ['SC998', 'SC999'],
    width: 3,
    occupiedCount: 1,
    scope: null,
    entitiesScanned: 1,
  });

  const exhausted = runCli([snapshot, 'SC', '--count', '3', '--json']);
  assert.equal(exhausted.status, 1);
  assert.equal(exhausted.stdout, '');
  assert.match(exhausted.stderr, /exhausted for SC/);
});

test('suggests the first ID in an empty snapshot with an explicit count of one', (context) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'narrative-next-id-empty-'));
  context.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const snapshot = path.join(directory, 'model.json');
  fs.writeFileSync(snapshot, JSON.stringify({ entities: [] }), 'utf8');

  const result = runCli([snapshot, 'CLM', '--count', '1', '--json']);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), {
    prefix: 'CLM',
    id: 'CLM001',
    width: 3,
    occupiedCount: 0,
    scope: null,
    entitiesScanned: 0,
  });
});

test('reports malformed requests as usage or input errors without allocation output', (context) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'narrative-next-id-bad-input-'));
  context.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const snapshot = path.join(directory, 'model.json');
  fs.writeFileSync(snapshot, JSON.stringify({ entities: [{ id: 'SC999' }, {}] }), 'utf8');

  for (const value of ['0', '-1', '1.5', 'many', '9007199254740992', undefined]) {
    const countArguments = value === undefined ? [] : [value];
    const result = runCli([snapshot, 'SC', '--json', '--count', ...countArguments]);
    assert.equal(result.status, 2);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /--count must be a positive safe integer/);
  }

  const malformed = runCli([snapshot, 'SC', '--json']);
  assert.equal(malformed.status, 2);
  assert.equal(malformed.stdout, '');
  assert.match(malformed.stderr, /every entity must carry a string id/);

  const list = runCli(['--list', '--json']);
  assert.equal(list.status, 2);
  assert.equal(list.stdout, '');
  assert.match(list.stderr, /--list cannot be combined/);
});

test('allocates globally unique SCE IDs across nested locations and isolates SCE from SC', (context) => {
  const allowed = loadAllowedPrefixes(METAMODEL_PATH);
  assert.equal(allowed.has('SCE'), true);

  // Nested-only location data snapshot (even without extracted scenic_element entities).
  const nestedOnlyModel = {
    entities: [
      { id: 'SC010', type: 'scene' },
      {
        id: 'LOC001',
        type: 'location',
        data: {
          id: 'LOC001',
          name: 'Cottage',
          scenic_elements: [{ id: 'SCE001', name: 'Canopy bed' }],
        },
      },
      {
        id: 'LOC002',
        type: 'location',
        data: {
          id: 'LOC002',
          name: 'Lighthouse',
          scenic_elements: [{ id: 'SCE004', name: 'Iron spiral stairs' }],
        },
      },
    ],
    relations: [
      { id: 'SC010--scene_uses_scenic_element--SCE099', source: 'SC010', target: 'SCE099', type: 'scene_uses_scenic_element' },
    ],
  };

  // Global max across LOC001 (SCE001) and LOC002 (SCE004) -> SCE005; reference-only SCE099 ignored.
  assert.equal(suggestNextId(nestedOnlyModel, 'SCE', allowed), 'SCE005');
  // SC prefix must remain completely independent of SCE IDs.
  assert.equal(suggestNextId(nestedOnlyModel, 'SC', allowed), 'SC011');

  // Snapshot with both extracted scenic_element entities and nested location.data.scenic_elements deduplicates occupiedCount.
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'narrative-next-id-sce-'));
  context.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const snapshot = path.join(directory, 'model.json');
  fs.writeFileSync(snapshot, JSON.stringify({
    entities: [
      ...nestedOnlyModel.entities,
      { id: 'SCE001', type: 'scenic_element', parentId: 'LOC001' },
      { id: 'SCE004', type: 'scenic_element', parentId: 'LOC002' },
    ],
  }), 'utf8');

  const jsonRun = runCli([snapshot, 'SCE', '--json']);
  assert.equal(jsonRun.status, 0, jsonRun.stderr);
  assert.deepEqual(JSON.parse(jsonRun.stdout), {
    prefix: 'SCE',
    id: 'SCE005',
    width: 3,
    occupiedCount: 2,
    scope: null,
    entitiesScanned: 5,
  });

  const scRun = runCli([snapshot, 'SC', '--json']);
  assert.equal(scRun.status, 0, scRun.stderr);
  assert.deepEqual(JSON.parse(scRun.stdout), {
    prefix: 'SC',
    id: 'SC011',
    width: 3,
    occupiedCount: 1,
    scope: null,
    entitiesScanned: 5,
  });
});

test('continues SB allocation past SB999 while keeping three-digit exhaustion for other prefixes', (context) => {
  const allowed = loadAllowedPrefixes(METAMODEL_PATH);
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'narrative-next-id-sb-'));
  context.after(() => fs.rmSync(directory, { recursive: true, force: true }));

  const modelAt999 = {
    entities: [
      { id: 'SB001', type: 'screenplay_block' },
      { id: 'SB998', type: 'screenplay_block' },
      { id: 'SB999', type: 'screenplay_block' },
      { id: 'SB0007', type: 'screenplay_block' },
      { id: 'SC999', type: 'scene' },
    ],
  };

  assert.equal(suggestNextId(modelAt999, 'SB', allowed), 'SB1000');
  assert.throws(
    () => suggestNextId(modelAt999, 'SC', allowed),
    /Three-digit prefix range exhausted for SC/,
  );

  const snapshot = path.join(directory, 'model.json');
  fs.writeFileSync(snapshot, JSON.stringify({
    entities: [
      { id: 'SB998', type: 'screenplay_block' },
      { id: 'SB1299', type: 'screenplay_block' },
      { id: 'SB0007', type: 'screenplay_block' },
    ],
  }), 'utf8');

  const single = runCli([snapshot, 'SB', '--json']);
  assert.equal(single.status, 0, single.stderr);
  assert.deepEqual(JSON.parse(single.stdout), {
    prefix: 'SB',
    id: 'SB1300',
    width: 3,
    occupiedCount: 2,
    scope: null,
    entitiesScanned: 3,
  });

  const acrossBoundary = path.join(directory, 'boundary.json');
  fs.writeFileSync(acrossBoundary, JSON.stringify({
    entities: [{ id: 'SB998', type: 'screenplay_block' }],
  }), 'utf8');
  const batch = runCli([acrossBoundary, 'SB', '--count', '3', '--json']);
  assert.equal(batch.status, 0, batch.stderr);
  assert.deepEqual(JSON.parse(batch.stdout), {
    prefix: 'SB',
    ids: ['SB999', 'SB1000', 'SB1001'],
    width: 3,
    occupiedCount: 1,
    scope: null,
    entitiesScanned: 1,
  });
});

test('next-id reads only model.json with no discovery imports, allocates across a divided 1.9.0 story, and does not double-count translated scripts', (context) => {
  for (const name of ['index.mjs', 'cli.mjs']) {
    const text = fs.readFileSync(path.join(NEXT_ID_DIR, name), 'utf8');
    assert.doesNotMatch(text, /discovery-190|normalize-190|reader\.mjs/, `${name} must contain no discovery imports`);
  }

  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'narrative-next-id-190-split-'));
  context.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const write = (relPath, data) => {
    const full = path.join(directory, ...relPath.split('/'));
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, YAML.stringify(data), 'utf8');
  };

  write('narrative.yaml', {
    version: '1.0.0',
    schemaVersion: '1.9.0',
    id: 'N001',
    name: 'Divided Bilingual Story',
    slices: ['workshop', 'festival'],
    primary_language: 'en-GB',
  });
  write('intent.yaml', {
    version: '1.0.0',
    goals: [{ id: 'G001', statement: 'Share one model.', priority: 'must' }],
  });
  write('scenes.yaml', {
    version: '1.0.0',
    linear_scene_order: ['SC001', 'SC003', 'SC002', 'SC004'],
    scenes: [{ id: 'SC001', title: 'Opening', role: 'hook' }],
  });
  write('workshop/search.scenes.yaml', {
    scenes: [{ id: 'SC003', title: 'Search', role: 'turn' }],
  });
  write('festival/parade.scenes.yaml', {
    scenes: [
      { id: 'SC004', title: 'Finale', role: 'close' },
      { id: 'SC002', title: 'Dawn', role: 'proof' },
    ],
  });
  write('knowledge/storyworld.yaml', {
    version: '1.0.0',
    characters: [{ id: 'CHR001', name: 'Ida' }],
  });
  write('workshop/apprentice.storyworld.yaml', {
    characters: [{ id: 'CHR002', name: 'Tobias' }],
  });
  write('festival/visitors.storyworld.yaml', {
    characters: [{ id: 'CHR003', name: 'Mrs Quill' }],
  });
  write('en-GB.script.yaml', {
    version: '1.0.0',
    narrative_id: 'N001',
    voice: { language: 'en-GB' },
    script: {
      scenes: [{ scene_id: 'SC001', interactive: [{ id: 'INT001', prompt: 'Open the case?' }] }],
      appendix: { callouts: [{ id: 'CO001', text: 'Check the gear.' }] },
    },
  });
  write('workshop/search.en-GB.script.yaml', {
    script: {
      scenes: [{ scene_id: 'SC003', interactive: [{ id: 'INT002', prompt: 'Search the bench?' }] }],
    },
  });
  write('pl-PL.script.yaml', {
    version: '1.0.0',
    narrative_id: 'N001',
    voice: { language: 'pl-PL' },
    script: {
      scenes: [{ scene_id: 'SC001', interactive: [{ id: 'INT001', prompt: 'Otworzyć obudowę?' }] }],
      appendix: { callouts: [{ id: 'CO001', text: 'Sprawdź koło zębate.' }] },
    },
  });
  write('workshop/search.pl-PL.script.yaml', {
    script: {
      scenes: [{ scene_id: 'SC003', interactive: [{ id: 'INT002', prompt: 'Przeszukać stół?' }] }],
    },
  });

  const builder = path.resolve(NEXT_ID_DIR, '../model-builder/cli.mjs');
  const snapshot = path.join(directory, 'model.json');
  const buildRun = spawnSync(process.execPath, [builder, directory, '--output', snapshot], { encoding: 'utf8' });
  assert.equal(buildRun.status, 0, buildRun.stderr);

  const graph = JSON.parse(fs.readFileSync(snapshot, 'utf8'));
  const interaction = graph.entities.find((entity) => entity.id === 'INT002');
  assert.equal(interaction.ambiguous, false);
  assert.deepEqual(interaction.occurrences.map(({ file }) => file), [
    'workshop/search.en-GB.script.yaml', 'workshop/search.pl-PL.script.yaml',
  ]);
  assert.equal(graph.occurrences.duplicates.some(({ id }) => id === 'INT002'), false);
  const sceneRelations = graph.relations.filter(({ source, type }) => source === 'INT002' && type === 'in_scene');
  assert.deepEqual(sceneRelations.map(({ target }) => target), ['SC003']);
  assert.deepEqual(sceneRelations[0].occurrences.map(({ file }) => file), interaction.occurrences.map(({ file }) => file));

  for (const [prefix, expectedId, expectedOccupied] of [
    ['SC', 'SC005', 4],
    ['CHR', 'CHR004', 3],
    ['INT', 'INT003', 2],
    ['CO', 'CO002', 1],
  ]) {
    const res = runCli([snapshot, prefix, '--json']);
    assert.equal(res.status, 0, res.stderr);
    const parsed = JSON.parse(res.stdout);
    assert.equal(parsed.id, expectedId, `${prefix} next id`);
    assert.equal(parsed.occupiedCount, expectedOccupied, `${prefix} occupiedCount`);
  }
});
