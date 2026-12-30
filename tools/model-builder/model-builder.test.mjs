// @ts-check
// Portable unit and CLI tests for the Narrative model builder.
// Runs in both source and installed layouts without external fixtures.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import {
  NARRATIVE_MODEL_PLANES,
  buildNarrativeModelFromSource,
  buildSemanticFactsFromSource,
  getBlockingPointerDiagnostics,
  loadAndBuildNarrativeModel,
  parseBuilderCliArgs,
  runBuilderCli,
} from './index.mjs';

import { readNarrativeSource } from '../validator/core/reader.mjs';

const BUILDER_DIR = path.dirname(fileURLToPath(import.meta.url));
const SHARED_DIR = path.resolve(BUILDER_DIR, '..');
const CLI_PATH = path.join(BUILDER_DIR, 'cli.mjs');
const DEPLOYED_EXAMPLE = path.resolve(BUILDER_DIR, '..', '..', 'examples', 'public-deck');
const CONTRACT_BUNDLE_PATH = path.join(SHARED_DIR, 'validator', 'contract-190.cases.json');
const REQUIRE = createRequire(import.meta.url);

/**
 * @param {string} root
 * @param {string} relPath
 * @param {string} content
 */
function put(root, relPath, content) {
  const full = path.join(root, relPath);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, 'utf8');
}

/**
 * @param {import('node:test').TestContext} context
 * @param {{ schemaVersion?: string | null }} [options]
 */
function createSampleModel(context, options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'narrative-builder-'));
  context.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const schemaVersion = options.schemaVersion === undefined ? '1.8.15' : options.schemaVersion;

  put(dir, 'narrative.yaml', YAML.stringify({
    version: '1.0.0',
    ...(schemaVersion !== null ? { schemaVersion } : {}),
    id: 'N001',
    name: 'Builder Test Model',
    planes: {
      intent: { folder: 'intent', intent: 'intent/intent.yaml' },
      knowledge: {
        folder: 'knowledge',
        concepts: 'knowledge/concepts.yaml',
        claims: 'knowledge/claims.yaml',
        evidence: 'knowledge/evidence.yaml',
        assets: 'knowledge/assets.yaml',
      },
      orchestration: { folder: 'orchestration', scenes: 'orchestration/scenes.yaml' },
      delivery: {
        folder: 'delivery',
        script: 'delivery/script.en-US.yaml',
        variants: 'delivery/variants.yaml',
      },
      assurance: { folder: 'assurance', qa: 'assurance/qa.yaml' },
    },
  }));

  put(dir, 'intent/intent.yaml', YAML.stringify({
    version: '1.0.0',
    goals: [{ id: 'G001', statement: 'Understand deterministic builds', priority: 'must' }],
  }));

  put(dir, 'knowledge/concepts.yaml', YAML.stringify({
    version: '1.0.0',
    concepts: [{ id: 'C001', term: 'Authored Graph', definition: 'Single source graph.' }],
  }));

  put(dir, 'knowledge/claims.yaml', YAML.stringify({
    version: '1.0.0',
    claims: [
      {
        id: 'CLM001',
        title: 'Claim side links scenes',
        strength: 'strong',
        supports_goals: ['G001'],
        key_terms: ['C001'],
        evidence_refs: ['E001'],
        scene_refs: ['SC001'],
      },
    ],
  }));

  put(dir, 'knowledge/evidence.yaml', YAML.stringify({
    version: '1.0.0',
    evidence: [
      {
        id: 'E001',
        title: 'Build log',
        kind: 'benchmark',
        backs_claims: ['CLM001'],
      },
    ],
  }));

  put(dir, 'knowledge/assets.yaml', YAML.stringify({
    version: '1.0.0',
    assets: [
      {
        id: 'A001',
        title: 'Pipeline diagram',
        kind: 'diagram',
        illustrates: { claims: ['CLM001'] },
      },
    ],
  }));

  put(dir, 'orchestration/scenes.yaml', YAML.stringify({
    version: '1.0.0',
    scenes: [
      {
        id: 'SC001',
        title: 'Opening',
        role: 'hook',
        timebox: { target: 3 },
        covers: { concepts: ['C001'], assets: ['A001'] },
        anticipated_questions: ['AQ001'],
      },
    ],
  }));

  put(dir, 'delivery/script.en-US.yaml', YAML.stringify({
    version: '1.0.0',
    narrative_id: 'N001',
    voice: { language: 'en-US' },
    script: {
      scenes: [{ scene_id: 'SC001', spoken_text: 'Opening spoken words.' }],
    },
  }));

  put(dir, 'delivery/variants.yaml', YAML.stringify({
    version: '1.0.0',
    variants: [
      {
        id: 'DLV001',
        name: 'Default cut',
        scene_selection: { scene_ids: ['SC001'] },
      },
    ],
  }));

  put(dir, 'assurance/qa.yaml', YAML.stringify({
    version: '1.0.0',
    qa: [{ id: 'AQ001', question: 'Why build JSON?', short_answer: 'Shared deterministic IR.' }],
  }));

  return dir;
}

/**
 * @param {string[]} args
 */
function runCli(args) {
  return spawnSync(process.execPath, [CLI_PATH, ...args], {
    cwd: BUILDER_DIR,
    encoding: 'utf8',
  });
}

test('model-builder sources contain zero workspace or tsx imports', () => {
  for (const name of ['index.mjs', 'cli.mjs']) {
    const text = fs.readFileSync(path.join(BUILDER_DIR, name), 'utf8');
    const importLines = text.split('\n').filter((line) => /^\s*import\s/.test(line));
    for (const line of importLines) {
      assert.doesNotMatch(line, /@archally\/|tsx/, `Disallowed import in ${name}: ${line}`);
    }
  }
});

test('accepts directory or manifest path and emits deterministic JSON with claim-side coverage', (context) => {
  const dir = createSampleModel(context);
  const manifestPath = path.join(dir, 'narrative.yaml');

  const fromDir = runCli([dir]);
  const fromManifest = runCli(['--model', manifestPath]);
  assert.equal(fromDir.status, 0, fromDir.stderr);
  assert.equal(fromManifest.status, 0, fromManifest.stderr);
  assert.equal(fromDir.stdout, fromManifest.stdout, 'directory and manifest inputs must emit identical bytes');

  const model = JSON.parse(fromDir.stdout);
  assert.deepEqual(Object.keys(model).sort(), [
    'diagnostics', 'entities', 'metadata', 'occurrences', 'planes', 'relations', 'schema', 'schemaVersion', 'semantic_facts',
  ]);
  assert.equal(model.semantic_facts.version, 1);
  assert.equal(model.semantic_facts.timing.available, true);
  assert.deepEqual(model.semantic_facts.selection.available_variants, ['DLV001']);
  assert.deepEqual(model.semantic_facts.selection.available_languages, ['en-US']);
  assert.equal(model.semantic_facts.availability.storyworld_continuity, 'unavailable');
  assert.equal(fromDir.stdout, `${JSON.stringify(model)}\n`);
  assert.equal(fromDir.stderr, '');
  assert.equal(model.schema, 'narrative');
  assert.equal(model.schemaVersion, '1.0');
  assert.deepEqual(model.planes, [...NARRATIVE_MODEL_PLANES]);
  assert.equal(model.metadata.totalEntities, 9);
  assert.equal(model.metadata.manifestFile, 'narrative.yaml');
  assert.equal(model.diagnostics.length, 0);

  // Claim-side scene_refs produces covered_in_scene edge CLM001 -> SC001.
  const claimCoverage = model.relations.find(
    (rel) => rel.source === 'CLM001' && rel.target === 'SC001' && rel.type === 'covered_in_scene',
  );
  const claimLocation = { file: 'knowledge/claims.yaml', path: 'claims[0].scene_refs[0]' };
  assert.deepEqual(claimCoverage, {
    id: 'CLM001--covered_in_scene--SC001',
    source: 'CLM001',
    target: 'SC001',
    type: 'covered_in_scene',
    predicate: 'scene_refs',
    plane: 'knowledge',
    location: claimLocation,
    occurrences: [claimLocation],
  });

  // Script-level null-source references (narrative_id, scene_id) must NOT become graph edges.
  assert.equal(model.relations.some((rel) => rel.type === 'script_words_scene'), false);
  assert.equal(model.relations.some((rel) => rel.type === 'script_for_narrative'), false);

  // Entity provenance and sorted IDs.
  const entityIds = model.entities.map((entity) => entity.id);
  assert.deepEqual(entityIds, [...entityIds].sort((a, b) => a.localeCompare(b)));
  const scene = model.entities.find((entity) => entity.id === 'SC001');
  assert.deepEqual(scene.location, { file: 'orchestration/scenes.yaml', path: 'scenes[0]' });
  assert.equal(model.occurrences.byIdCount.SC001, 1);

  // Output file and --stats modes.
  const outFile = path.join(dir, 'out', 'model.json');
  const writeRun = runCli([dir, '--pretty', '--output', outFile]);
  assert.equal(writeRun.status, 0, writeRun.stderr);
  assert.equal(writeRun.stdout, '');
  assert.equal(fs.readFileSync(outFile, 'utf8'), `${JSON.stringify(model, null, 2)}\n`);
  assert.equal(writeRun.stderr, `Entities:  9\nRelations: ${model.relations.length}\nWritten:   ${outFile}\n`);

  const statsRun = runCli([dir, '--stats']);
  assert.equal(statsRun.status, 0, statsRun.stderr);
  assert.equal(statsRun.stdout, '');
  assert.match(statsRun.stderr, /Entities:\s+9/);
});

test('distinguishes ambiguous and missing references and excludes non-resolved edges from relations', (context) => {
  const dir = createSampleModel(context);
  put(dir, 'knowledge/assets.yaml', YAML.stringify({
    version: '1.0.0',
    assets: [
      { id: 'A001', title: 'First asset', kind: 'diagram' },
      { id: 'A001', title: 'Duplicate asset', kind: 'diagram' },
    ],
  }));
  put(dir, 'knowledge/claims.yaml', YAML.stringify({
    version: '1.0.0',
    claims: [
      {
        id: 'CLM001',
        title: 'Mixed refs',
        strength: 'strong',
        supports_goals: ['G001'],
        evidence_refs: ['E999'],
        asset_refs: ['A001'],
        scene_refs: ['SC001'],
      },
    ],
  }));

  const { model } = loadAndBuildNarrativeModel(dir);
  assert.equal(model.occurrences.byIdCount.A001, 2);
  assert.equal(model.occurrences.byIdCount.E999, undefined);
  assert.equal(model.occurrences.duplicates.length, 1);
  assert.equal(model.occurrences.duplicates[0].id, 'A001');
  assert.equal(model.occurrences.duplicates[0].occurrences.length, 2);

  const assetEntity = model.entities.find((entity) => entity.id === 'A001');
  assert.equal(assetEntity.ambiguous, true);
  assert.equal(assetEntity.occurrences.length, 2);

  assert.ok(model.occurrences.unresolvedReferences.some((ref) => ref.targetId === 'E999'));
  assert.ok(model.occurrences.ambiguousReferences.some((ref) => ref.targetId === 'A001'));

  // Neither missing E999 nor ambiguous A001 may appear as a resolved relation endpoint.
  assert.equal(model.relations.some((rel) => rel.target === 'E999'), false);
  assert.equal(model.relations.some((rel) => rel.target === 'A001' || rel.source === 'A001'), false);
  // Valid CLM001 -> SC001 edge still resolves.
  assert.equal(model.relations.some((rel) => rel.source === 'CLM001' && rel.target === 'SC001'), true);
});

test('covers broken plane pointers and CLI exit 2 error handling', (context) => {
  const dir = createSampleModel(context);
  fs.rmSync(path.join(dir, 'knowledge/evidence.yaml'));

  const { model } = loadAndBuildNarrativeModel(dir);
  const blocking = getBlockingPointerDiagnostics(model);
  assert.equal(blocking.length, 1);
  assert.equal(blocking[0].code, 'missing_file');
  assert.equal(blocking[0].label, 'knowledge.evidence');
  assert.equal(Object.hasOwn(blocking[0], 'resolvedPath'), false, 'portable diagnostics omit absolute resolvedPath');

  const cliBroken = runCli([dir]);
  assert.equal(cliBroken.status, 2);
  assert.match(cliBroken.stderr, /Missing model file for knowledge\.evidence/);

  // Legacy slide content can be left unparsed when the file is readable.
  const slidesDir = createSampleModel(context);
  const manifest = YAML.parse(fs.readFileSync(path.join(slidesDir, 'narrative.yaml'), 'utf8'));
  manifest.planes.delivery.slides = 'delivery/slides.yaml';
  put(slidesDir, 'narrative.yaml', YAML.stringify(manifest));
  const missingSlides = runCli([slidesDir]);
  assert.equal(missingSlides.status, 2);
  assert.match(missingSlides.stderr, /delivery\.slides.*delivery\/slides\.yaml/);

  put(slidesDir, 'delivery/slides.yaml', 'slides: [unclosed');
  const slidesRun = runCli([slidesDir]);
  assert.equal(slidesRun.status, 0, slidesRun.stderr);

  const missingDir = runCli([path.join(os.tmpdir(), 'narrative-builder-missing-987654')]);
  assert.equal(missingDir.status, 2);

  const helpRun = runCli(['--help']);
  assert.equal(helpRun.status, 0);
  assert.match(helpRun.stdout, /Usage: narrative-model/);

  assert.throws(() => parseBuilderCliArgs(['node', 'cli.mjs', '--unknown']), /Unknown argument/);
  assert.throws(() => parseBuilderCliArgs(['node', 'cli.mjs', 'a', 'b']), /Unexpected extra positional argument/);
});

test('builds deployed examples/public-deck cleanly when present in the checkout', () => {
  if (!fs.existsSync(path.join(DEPLOYED_EXAMPLE, 'narrative.yaml'))) {
    return;
  }
  const run = runCli([DEPLOYED_EXAMPLE]);
  assert.equal(run.status, 0, run.stderr);
  const model = JSON.parse(run.stdout);
  assert.equal(model.metadata.diagnosticCount, 0);
  assert.ok(model.metadata.totalEntities > 0);
  assert.ok(model.metadata.totalRelations > 0);
});


test('indexes screenplay and infographic definitions and resolves their graph links', async (context) => {
  const directory = createSampleModel(context);
  const manifestPath = path.join(directory, 'narrative.yaml');
  const manifest = YAML.parse(fs.readFileSync(manifestPath, 'utf8'));
  const baseline = loadAndBuildNarrativeModel(directory).model;
  assert.equal(baseline.occurrences.byIdCount.IG001, undefined);
  assert.equal(baseline.occurrences.byIdCount.PKT001, undefined);

  const infographicFile = 'knowledge/diagram.yaml';
  const screenplayFile = 'orchestration/print.yaml';
  const scenesFile = 'orchestration/scenes.yaml';
  manifest.planes.knowledge.infographics = infographicFile;
  manifest.planes.orchestration.screenplay = screenplayFile;
  put(directory, 'narrative.yaml', YAML.stringify(manifest));
  const scenesDocument = YAML.parse(fs.readFileSync(path.join(directory, scenesFile), 'utf8'));
  scenesDocument.scenes.push({ id: 'SC002', title: 'Ending', role: 'summary' });
  scenesDocument.graph = {
    entry: 'SC001',
    endings: [{ scene_id: 'SC002' }],
    transitions: [{ id: 'TR001', from: 'SC001', to: 'SC002', kind: 'default' }],
    paths: [{ id: 'PTH001', name: 'Opening to ending', transitions: ['TR001'] }],
  };
  put(directory, scenesFile, YAML.stringify(scenesDocument));
  put(directory, infographicFile, YAML.stringify({
    version: '1.0.0',
    infographics: [
      { id: 'IG001', picture_edition: 1, scene_refs: ['SC001'], nodes: [
        { id: 'first', kind: 'step', detail_infographic_ref: 'IG002' },
      ] },
      { id: 'IG002', picture_edition: 1, groups: [{ id: 'detail' }], nodes: [{ id: 'second', kind: 'step' }] },
    ],
  }));
  put(directory, screenplayFile, YAML.stringify({
    version: '1.0.0',
    scenes: [
      { scene_ref: 'SC001', segments: [{ id: 'SEG001', blocks: [{ id: 'SB001', kind: 'action' }] }] },
      { scene_ref: 'SC002', blocks: [{ id: 'SB001', kind: 'action' }] },
    ],
    packets: [{ id: 'PKT001', name: 'Opening', path_refs: ['PTH001'], from_scene: 'SC001' }],
    record_path_refs: ['PTH001'],
    title_pages: [{ variant_refs: ['DLV001'] }],
  }));

  const { model } = loadAndBuildNarrativeModel(directory);
  assert.deepEqual(model.entities.find(({ id }) => id === 'IG001')?.location, {
    file: infographicFile, path: 'infographics[0]',
  });
  assert.deepEqual(model.entities.find(({ id }) => id === 'PKT001')?.location, {
    file: screenplayFile, path: 'packets[0]',
  });
  assert.equal(model.entities.find(({ id }) => id === 'SEG001')?.parentId, 'SC001');
  assert.equal(model.entities.find(({ id }) => id === 'SB001')?.parentId, 'SEG001');
  assert.equal(model.occurrences.byIdCount.SB001, 2);
  assert.deepEqual(model.occurrences.duplicates.find(({ id }) => id === 'SB001')?.occurrences.map(
    ({ location }) => location.path,
  ), ['scenes[0].segments[0].blocks[0]', 'scenes[1].blocks[0]']);
  for (const [source, target, referencePath] of [
    ['IG001', 'SC001', 'infographics[0].scene_refs[0]'],
    ['IG001', 'IG002', 'infographics[0].nodes[0].detail_infographic_ref'],
    ['PKT001', 'SC001', 'packets[0].from_scene'],
  ]) {
    assert.ok(model.relations.some((relation) =>
      relation.source === source && relation.target === target && relation.location.path === referencePath));
  }

  for (const [source, type, target, file, referencePath] of [
    ['PKT001', 'packet_prints_path', 'PTH001', screenplayFile, 'packets[0].path_refs[0]'],
    ['PTH001', 'path_takes_transition', 'TR001', scenesFile, 'graph.paths[0].transitions[0]'],
  ]) {
    const relationId = `${source}--${type}--${target}`;
    assert.deepEqual(model.relations.find(({ id }) => id === relationId)?.occurrences, [{
      file, path: referencePath,
    }], relationId);
  }

  for (const [relationType, targetId, field, referencePath] of [
    ['records_path', 'PTH001', 'record_path_refs', 'record_path_refs[0]'],
    ['screenplay_prints_scene', 'SC001', 'scene_ref', 'scenes[0].scene_ref'],
    ['title_page_for_variant', 'DLV001', 'variant_refs', 'title_pages[0].variant_refs[0]'],
  ]) {
    await context.test(`serializes a resolved ${field} reference with no source entity`, () => {
      const location = { file: screenplayFile, path: referencePath };
      assert.deepEqual(model.occurrences.resolvedReferencesWithoutSource?.find(
        (reference) => reference.location.file === location.file && reference.location.path === location.path,
      ), {
        sourceId: null,
        targetId,
        relationType,
        field,
        plane: 'orchestration',
        pointerLabel: 'orchestration.screenplay',
        location,
      });
    });
  }
});

for (const [plane, role] of [['orchestration', 'screenplay'], ['knowledge', 'infographics']]) {
  test(`builder rejects a missing, unreadable or malformed ${role} file`, (context) => {
    const directory = createSampleModel(context);
    const manifestPath = path.join(directory, 'narrative.yaml');
    const manifest = YAML.parse(fs.readFileSync(manifestPath, 'utf8'));
    const file = `${plane}/declared-${role}.yaml`;
    manifest.planes[plane][role] = file;
    put(directory, 'narrative.yaml', YAML.stringify(manifest));

    for (const prepare of [
      () => {},
      () => fs.mkdirSync(path.join(directory, file)),
      () => {
        fs.rmdirSync(path.join(directory, file));
        put(directory, file, 'version: [unclosed');
      },
    ]) {
      prepare();
      const result = runCli([directory]);
      assert.equal(result.status, 2);
      assert.equal(result.stdout, '');
      assert.ok(result.stderr.includes(`${plane}.${role}`));
      assert.ok(result.stderr.includes(file));
    }
  });
}

test('prints JSON stats on request while keeping graph and text stats output', (context) => {
  const directory = createSampleModel(context);
  const graphRun = runCli([directory]);
  assert.equal(graphRun.status, 0, graphRun.stderr);
  const graph = JSON.parse(graphRun.stdout);

  const statsRun = runCli([directory, '--stats', '--json']);
  assert.equal(statsRun.status, 0, statsRun.stderr);
  assert.equal(statsRun.stderr, '');
  assert.deepEqual(JSON.parse(statsRun.stdout), graph.metadata);
  assert.deepEqual(Object.keys(graph.metadata).sort(), [
    'ambiguousReferenceCount', 'diagnosticCount', 'duplicateIdCount', 'entityTypeCounts', 'id',
    'manifestFile', 'name', 'planeCounts', 'relationTypeCounts', 'schemaVersion', 'totalEntities',
    'totalEntityOccurrences', 'totalRelations', 'unresolvedReferenceCount', 'version',
  ]);
  assert.equal(graph.metadata.totalEntities, graph.entities.length);
  assert.equal(graph.metadata.totalRelations, graph.relations.length);

  const output = path.join(directory, 'stats.json');
  const prettyStats = runCli([directory, '--stats', '--json', '--pretty', '--output', output]);
  assert.equal(prettyStats.status, 0, prettyStats.stderr);
  assert.equal(prettyStats.stdout, `${JSON.stringify(graph.metadata, null, 2)}\n`);
  assert.equal(prettyStats.stderr, '');
  assert.equal(fs.existsSync(output), false);

  const jsonGraph = runCli([directory, '--json']);
  assert.equal(jsonGraph.status, 0, jsonGraph.stderr);
  assert.equal(jsonGraph.stdout, graphRun.stdout);
  assert.equal(jsonGraph.stderr, '');
});

test('reports usage, model load and output file failures on stderr with exit 2', (context) => {
  const directory = createSampleModel(context);
  const brokenManifest = path.join(directory, 'broken.yaml');
  put(directory, 'broken.yaml', 'version: [unclosed');
  const directoryOutput = path.join(directory, 'intent');
  const unreachableOutput = path.join(directory, 'narrative.yaml', 'model.json');
  for (const { arguments: argumentsToRun, diagnostic } of [
    { arguments: ['--output'], diagnostic: 'Missing value for --output' },
    { arguments: [path.join(directory, 'missing')], diagnostic: 'missing' },
    { arguments: [brokenManifest, '--stats', '--json'], diagnostic: 'broken.yaml' },
    { arguments: [directory, '--output', directoryOutput], diagnostic: `failed to write ${directoryOutput}` },
    { arguments: [directory, '--output', unreachableOutput], diagnostic: `failed to write ${unreachableOutput}` },
  ]) {
    const result = runCli(argumentsToRun);
    assert.equal(result.status, 2, result.stderr);
    assert.equal(result.stdout, '');
    assert.ok(result.stderr.includes(diagnostic), result.stderr);
    assert.doesNotMatch(result.stderr, /^\s+at /m);
  }
});

test('reports cyclic entity aliases as graph serialization errors', (context) => {
  const directory = createSampleModel(context);
  put(directory, 'knowledge/concepts.yaml', [
    'version: 1.0.0',
    'concepts:',
    '  - &concept',
    '    id: C001',
    '    term: Cyclic concept',
    '    alias: *concept',
  ].join('\n'));

  const result = runCli([directory]);
  assert.deepEqual({
    status: result.status,
    stdout: result.stdout,
    diagnostic: /^Model builder failed to serialize graph: .*circular/i.test(result.stderr),
    stack: /^\s+at /m.test(result.stderr),
  }, {
    status: 2,
    stdout: '',
    diagnostic: true,
    stack: false,
  });
});

test('preserves the previous snapshot and removes temporary output after a partial write', (context) => {
  const directory = createSampleModel(context);
  const previousSnapshot = '{"snapshot":"previous"}\n';
  const outputDirectory = path.join(directory, 'out');
  const output = path.join(outputDirectory, 'model.json');
  put(directory, 'out/model.json', previousSnapshot);

  const writeFile = fs.writeFileSync;
  const writeFailure = context.mock.method(fs, 'writeFileSync', (destination, data, options) => {
    writeFile(destination, String(data).slice(0, 10), options);
    throw new Error('ENOSPC: simulated partial write');
  });
  const stdout = [];
  const stderr = [];
  const status = runBuilderCli(['node', CLI_PATH, directory, '--output', output], {
    io: {
      stdout: (message) => stdout.push(message),
      stderr: (message) => stderr.push(message),
    },
  });
  writeFailure.mock.restore();

  assert.deepEqual({
    status,
    stdout,
    stderr,
    snapshot: fs.readFileSync(output, 'utf8'),
    outputFiles: fs.readdirSync(outputDirectory),
  }, {
    status: 2,
    stdout: [],
    stderr: [`Model builder failed to write ${output}: ENOSPC: simulated partial write`],
    snapshot: previousSnapshot,
    outputFiles: ['model.json'],
  });
});

test('emits semantic_facts v1 for untimed stories and film/storyworld/screenplay planes', (context) => {
  const dir = createSampleModel(context);
  const manifestPath = path.join(dir, 'narrative.yaml');
  const manifest = YAML.parse(fs.readFileSync(manifestPath, 'utf8'));
  manifest.planes.knowledge.storyworld = 'knowledge/storyworld.yaml';
  manifest.planes.orchestration.screenplay = 'orchestration/screenplay.yaml';
  put(dir, 'narrative.yaml', YAML.stringify(manifest));
  put(dir, 'orchestration/scenes.yaml', YAML.stringify({
    version: '1.0.0',
    timing: 'untimed',
    scenes: [
      { id: 'SC001', title: 'Opening', role: 'hook', sequence: { next: 'SC002' }, covers: { concepts: ['C001'] } },
      { id: 'SC002', title: 'Closing', role: 'close', sequence: { prev: 'SC001' }, covers: { claims: ['CLM001'] } },
    ],
  }));
  put(dir, 'knowledge/storyworld.yaml', YAML.stringify({
    version: '1.0.0',
    characters: [{ id: 'CHR001', name: 'Guide', appearances: [{ scene: 'SC001', presence: 'on_screen' }] }],
    story_events: [],
  }));
  put(dir, 'orchestration/screenplay.yaml', YAML.stringify({
    version: '1.0.0',
    scenes: [{ scene_ref: 'SC001', blocks: [{ id: 'SB001', kind: 'action' }] }],
  }));

  const { model } = loadAndBuildNarrativeModel(dir);
  assert.equal(model.semantic_facts.version, 1);
  assert.ok(model.semantic_facts.loaded_planes.includes('knowledge.storyworld'));
  assert.ok(model.semantic_facts.loaded_planes.includes('orchestration.screenplay'));
  assert.ok(model.semantic_facts.loaded_roles.includes('storyworld'));
  assert.ok(model.semantic_facts.loaded_roles.includes('screenplay'));
  assert.deepEqual(model.semantic_facts.timing, {
    available: false,
    reason: 'untimed',
    diagnostic: 'timing_unavailable_untimed',
  });
  assert.equal(model.semantic_facts.availability.timing, 'unavailable');
  assert.equal(model.semantic_facts.availability.storyworld_continuity, 'unavailable');
  assert.equal(model.semantic_facts.selection.order_source, 'sequence');
  assert.deepEqual(model.semantic_facts.selection.scene_order, ['SC001', 'SC002']);
  assert.deepEqual(model.semantic_facts.selection.variants, {
    DLV001: { scene_ids: ['SC001'], language: null },
  });
  assert.equal(model.semantic_facts.source_files['knowledge.storyworld'], 'knowledge/storyworld.yaml');

  // Verify multiple variants emit per-variant scene_ids (null when implicit) and language.
  put(dir, 'delivery/variants.yaml', YAML.stringify({
    version: '1.0.0',
    variants: [
      { id: 'DLV002', name: 'Reversed PL', language: 'pl-PL', scene_selection: { scene_ids: ['SC002', 'SC001'] } },
      { id: 'DLV001', name: 'Implicit EN', language: 'en-US' },
    ],
  }));
  const { model: multiVariantModel } = loadAndBuildNarrativeModel(dir);
  assert.deepEqual(multiVariantModel.semantic_facts.selection.variants, {
    DLV001: { scene_ids: null, language: 'en-US' },
    DLV002: { scene_ids: ['SC002', 'SC001'], language: 'pl-PL' },
  });
});

test('extracts 1.8.7 scenic elements, inverse ownership, containment, physical connections, and scene/event uses without altering 1.8.6 counts', (context) => {
  const dir = createSampleModel(context);
  const manifestPath = path.join(dir, 'narrative.yaml');
  const manifest = YAML.parse(fs.readFileSync(manifestPath, 'utf8'));
  manifest.planes.knowledge.storyworld = 'knowledge/storyworld.yaml';
  put(dir, 'narrative.yaml', YAML.stringify(manifest));

  // 1.8.6 baseline storyworld (locations without scenic_elements, part_of_location_ref, physical_connections).
  put(dir, 'knowledge/storyworld.yaml', YAML.stringify({
    version: '1.0.0',
    characters: [{ id: 'CHR001', name: 'Red', appearances: [{ scene: 'SC001', presence: 'on_screen' }] }],
    locations: [
      { id: 'LOC001', name: 'Village' },
      { id: 'LOC002', name: 'Forest Path' },
      { id: 'LOC003', name: 'Grandmother House' },
      { id: 'LOC004', name: 'Bedroom' },
    ],
    story_events: [{ id: 'EVT001', title: 'Arrival', occurs_in: 'SC001', location_ref: 'LOC004' }],
  }));

  const baseline186 = loadAndBuildNarrativeModel(dir).model;
  assert.equal(baseline186.metadata.entityTypeCounts.scenic_element, undefined);
  assert.equal(baseline186.metadata.relationTypeCounts.location_part_of, undefined);
  assert.equal(baseline186.metadata.relationTypeCounts.location_contains, undefined);
  assert.equal(baseline186.metadata.relationTypeCounts.physical_connection, undefined);
  const baselineHouse = baseline186.entities.find((e) => e.id === 'LOC003');
  assert.equal(Object.hasOwn(baselineHouse, 'scenicElementIds'), false);
  assert.equal(Object.hasOwn(baselineHouse, 'childLocationIds'), false);
  assert.equal(Object.hasOwn(baselineHouse, 'ancestorLocationIds'), false);
  assert.equal(Object.hasOwn(baselineHouse, 'parentLocationId'), false);

  // Now upgrade the same model with 1.8.7 fields.
  put(dir, 'knowledge/storyworld.yaml', YAML.stringify({
    version: '1.0.0',
    characters: [{ id: 'CHR001', name: 'Red', appearances: [{ scene: 'SC001', presence: 'on_screen' }] }],
    locations: [
      { id: 'LOC001', name: 'Village' },
      { id: 'LOC002', name: 'Forest Path', part_of_location_ref: 'LOC001' },
      {
        id: 'LOC003',
        name: 'Grandmother House',
        part_of_location_ref: 'LOC001',
        scenic_elements: [
          { id: 'SCE001', name: 'Canopy bed', summary: 'Heavy wooden bed.', picture_asset: 'A001' },
          { id: 'SCE002', name: 'Shutters', summary: 'Dark wooden shutters.' },
        ],
      },
      { id: 'LOC004', name: 'Bedroom', part_of_location_ref: 'LOC003' },
    ],
    physical_connections: [
      { name: 'Forest shortcut', from_location_ref: 'LOC002', to_location_ref: 'LOC003' },
      { name: 'Mill road', from_location_ref: 'LOC002', to_location_ref: 'LOC003' },
      { name: 'Forest shortcut', from_location_ref: 'LOC003', to_location_ref: 'LOC002' },
    ],
    story_events: [
      {
        id: 'EVT001',
        title: 'Arrival',
        occurs_in: 'SC001',
        location_ref: 'LOC004',
        scenic_element_refs: ['SCE001'],
      },
    ],
  }));
  put(dir, 'orchestration/scenes.yaml', YAML.stringify({
    version: '1.0.0',
    scenes: [
      {
        id: 'SC001',
        title: 'Opening',
        role: 'hook',
        timebox: { target: 3 },
        location_ref: 'LOC003',
        scenic_element_refs: ['SCE002'],
        covers: { concepts: ['C001'], assets: ['A001'] },
        anticipated_questions: ['AQ001'],
      },
    ],
  }));

  const { model } = loadAndBuildNarrativeModel(dir);
  assert.equal(model.metadata.entityTypeCounts.scenic_element, 2);

  // SCE entities carry parentId and exact nested YAML location paths.
  const sce1 = model.entities.find((e) => e.id === 'SCE001');
  assert.equal(sce1.type, 'scenic_element');
  assert.equal(sce1.parentId, 'LOC003');
  assert.deepEqual(sce1.location, { file: 'knowledge/storyworld.yaml', path: 'locations[2].scenic_elements[0]' });

  // Inverse ownership & containment metadata on location entities.
  const village = model.entities.find((e) => e.id === 'LOC001');
  const house = model.entities.find((e) => e.id === 'LOC003');
  const bedroom = model.entities.find((e) => e.id === 'LOC004');
  assert.deepEqual(village.childLocationIds, ['LOC002', 'LOC003']);
  assert.deepEqual(house.scenicElementIds, ['SCE001', 'SCE002']);
  assert.equal(house.parentLocationId, 'LOC001');
  assert.deepEqual(house.childLocationIds, ['LOC004']);
  assert.deepEqual(house.ancestorLocationIds, ['LOC001']);
  assert.equal(bedroom.parentLocationId, 'LOC003');
  assert.deepEqual(bedroom.ancestorLocationIds, ['LOC003', 'LOC001']);

  // Relations: ownership + inverse ownership + picture + containment + inverse containment + parallel/directed physical ways + scene/event uses.
  assert.ok(model.relations.some((r) => r.id === 'LOC003--location_owns_scenic_element--SCE001'));
  assert.ok(model.relations.some((r) => r.id === 'SCE001--scenic_element_owned_by_location--LOC003'));
  assert.ok(model.relations.some((r) => r.id === 'SCE001--scenic_element_picture_asset--A001'));
  assert.ok(model.relations.some((r) => r.id === 'LOC004--location_part_of--LOC003'));
  assert.ok(model.relations.some((r) => r.id === 'LOC003--location_contains--LOC004'));
  assert.ok(model.relations.some((r) => r.id === 'SC001--scene_uses_scenic_element--SCE002'));
  assert.ok(model.relations.some((r) => r.id === 'EVT001--event_uses_scenic_element--SCE001'));

  const physicalRels = model.relations.filter((r) => r.type === 'physical_connection');
  assert.equal(physicalRels.length, 3);
  assert.deepEqual(
    physicalRels.map((r) => `${r.source}->${r.target}:${r.name}`).sort(),
    [
      'LOC002->LOC003:Forest shortcut',
      'LOC002->LOC003:Mill road',
      'LOC003->LOC002:Forest shortcut',
    ],
  );
});

test('emits the unpinned-model notice on stderr while keeping model.json byte-for-byte identical', (context) => {
  const pinnedDir = createSampleModel(context, { schemaVersion: '1.8.15' });
  const unpinnedDir = createSampleModel(context, { schemaVersion: null });

  const pinnedRun = runCli([pinnedDir]);
  const unpinnedRun = runCli([unpinnedDir]);
  assert.equal(pinnedRun.status, 0, pinnedRun.stderr);
  assert.equal(unpinnedRun.status, 0, unpinnedRun.stderr);
  assert.equal(pinnedRun.stderr, '');
  assert.match(
    unpinnedRun.stderr,
    /Notice: narrative\.yaml has no schemaVersion, and its planes list files as releases up to 1\.8\.15 do\. Write schemaVersion: "1\.8\.15" to keep the model as it is, or run schema-update --from 1\.8\.15 --to 1\.9\.0 to bring it to 1\.9\.0\./u,
  );
  const unpinnedModel = JSON.parse(unpinnedRun.stdout);
  assert.equal(Object.hasOwn(unpinnedModel, 'notices'), false);
  const { model: directModel } = loadAndBuildNarrativeModel(unpinnedDir);
  assert.equal(unpinnedRun.stdout, `${JSON.stringify(directModel)}\n`);
});

/**
 * Create a self-contained divided and sliced 1.9.0 story (or use the bundled split story when present).
 * @param {import('node:test').TestContext} context
 */
function createSplit190Model(context) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'narrative-builder-190-split-'));
  context.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  if (fs.existsSync(CONTRACT_BUNDLE_PATH)) {
    const bundle = JSON.parse(fs.readFileSync(CONTRACT_BUNDLE_PATH, 'utf8'));
    for (const [relPath, content] of Object.entries(bundle.stories['story-1.9.0-split'])) {
      put(dir, relPath, String(content));
    }
    return dir;
  }

  put(dir, 'narrative.yaml', YAML.stringify({
    version: '1.0.0',
    schemaVersion: '1.9.0',
    id: 'N001',
    name: "The Clockmaker's Window",
    slices: ['workshop', 'festival'],
    primary_language: 'en-GB',
    slides: 'delivery/slides.yaml',
  }));
  put(dir, 'intent.yaml', YAML.stringify({
    version: '1.0.0',
    topic_statement: 'A town clock stopped on purpose.',
    audience: { level: 'mixed' },
    goals: [{ id: 'G001', statement: 'See why repairs need a witness.', priority: 'must' }],
    constraints: { language: 'en-GB', format: 'keynote', duration_minutes: 20 },
  }));
  put(dir, 'concepts.yaml', YAML.stringify({
    version: '1.0.0',
    concepts: [{ id: 'C001', term: 'Escapement', definition: 'Moves the wheel one tooth at a time.' }],
  }));
  put(dir, 'claims.yaml', YAML.stringify({
    version: '1.0.0',
    claims: [{ id: 'CLM001', title: 'Stopped by hand.', strength: 'strong', supports_goals: ['G001'], evidence_refs: ['E001', 'E002'] }],
  }));
  put(dir, 'evidence.yaml', YAML.stringify({
    version: '1.0.0',
    evidence: [
      { id: 'E001', title: 'Diary', kind: 'book', citation: 'Workshop diary.', accessed_on: '2026-03-14' },
      { id: 'E002', title: 'List', kind: 'book', citation: 'Tower keeper list.' },
    ],
  }));
  put(dir, 'assets.yaml', YAML.stringify({
    version: '1.0.0',
    assets: [
      { id: 'A001', title: 'Clock face', kind: 'example', illustrates: { claims: ['CLM001'] } },
      { id: 'A002', title: 'Escapement drawing', kind: 'example', illustrates: { concepts: ['C001'] } },
    ],
  }));
  put(dir, 'knowledge/storyworld.yaml', YAML.stringify({
    version: '1.0.0',
    characters: [{ id: 'CHR001', name: 'Ida Marlow' }],
    story_events: [{ id: 'EVT001', title: 'The clock stops', occurs_in: 'SC001' }],
    story_facts: [{ id: 'FCT001', statement: 'Stopped by hand.' }],
  }));
  put(dir, 'workshop/apprentice.storyworld.yaml', YAML.stringify({
    characters: [{ id: 'CHR002', name: 'Tobias Reed' }],
  }));
  put(dir, 'festival/visitors.storyworld.yaml', YAML.stringify({
    characters: [{ id: 'CHR003', name: 'Mrs Quill' }],
  }));
  put(dir, 'scenes.yaml', YAML.stringify({
    version: '1.1.0',
    narrative_arc: 'mystery',
    linear_scene_order: ['SC001', 'SC003', 'SC002', 'SC004'],
    scenes: [
      {
        id: 'SC001',
        title: 'The stopped clock',
        role: 'hook',
        timebox: { target: 5 },
        covers: { claims: ['CLM001'] },
        appearances: [{ character_ref: 'CHR001', presence: ['on_screen'] }],
      },
    ],
    graph: {
      entry: 'SC001',
      main_path: 'PTH001',
      transitions: [
        { id: 'TR001', from: 'SC001', to: 'SC003', kind: 'choice', label: 'Look for key' },
        { id: 'TR002', from: 'SC001', to: 'SC002', kind: 'choice', label: 'Wait' },
        { id: 'TR003', from: 'SC003', to: 'SC001', kind: 'default', label: 'Return' },
        { id: 'TR004', from: 'SC002', to: 'SC004', kind: 'default', label: 'Follow drums' },
      ],
      endings: [{ scene_id: 'SC004', code: 'clock_runs', label: 'The clock runs' }],
      paths: [{ id: 'PTH001', name: 'Down and back', transitions: ['TR001', 'TR003', 'TR002', 'TR004'] }],
    },
  }));
  put(dir, 'workshop/search.scenes.yaml', YAML.stringify({
    scenes: [
      {
        id: 'SC003',
        title: 'The missing key',
        role: 'turn',
        timebox: { target: 5 },
        covers: { concepts: ['C001'], goals: ['G001'] },
        duration_seconds: 30,
        appearances: [{ character_ref: 'CHR001', presence: ['on_screen'] }],
      },
    ],
  }));
  put(dir, 'festival/parade.scenes.yaml', YAML.stringify({
    scenes: [
      {
        id: 'SC004',
        title: 'The square at noon',
        role: 'close',
        timebox: { target: 5 },
        covers: { assets: ['A001'] },
        appearances: [{ character_ref: 'CHR003', presence: ['on_screen'] }],
      },
      {
        id: 'SC002',
        title: 'The window at dawn',
        role: 'proof',
        timebox: { target: 5 },
        covers: { assets: ['A002'] },
        pays_off: ['SC001'],
        appearances: [{ character_ref: 'CHR002', presence: ['on_screen'] }],
      },
    ],
  }));
  put(dir, 'screenplay.yaml', YAML.stringify({
    version: '1.0.0',
    scenes: [
      {
        scene_ref: 'SC001',
        segments: [
          { id: 'SEG001', duration_seconds: 12, blocks: [{ id: 'SB001', kind: 'action' }] },
          { id: 'SEG002', duration_seconds: 18, blocks: [{ id: 'SB002', kind: 'action' }] },
        ],
      },
      { scene_ref: 'SC003', blocks: [{ id: 'SB003', kind: 'action' }, { id: 'SB004', kind: 'action' }] },
      { scene_ref: 'SC002', blocks: [{ id: 'SB005', kind: 'action' }] },
    ],
  }));
  put(dir, 'variants.yaml', YAML.stringify({
    version: '1.0.0',
    variants: [
      { id: 'DLV001', name: 'Main cut', path_ref: 'PTH001' },
      { id: 'DLV002', name: 'Reading deck', read_alone: true, duration_minutes: 10, scene_selection: { scene_ids: ['SC001', 'SC002'] } },
    ],
  }));
  put(dir, 'en-GB.script.yaml', YAML.stringify({
    version: '1.0.0',
    narrative_id: 'N001',
    voice: { language: 'en-GB' },
    script: { screenplay: [{ block_ref: 'SB001', text: 'Ida lifts the cloth.' }] },
  }));
  put(dir, 'workshop/search.en-GB.script.yaml', YAML.stringify({
    script: { screenplay: [{ block_ref: 'SB003', text: 'Tobias searches.' }] },
  }));
  put(dir, 'pl-PL.script.yaml', YAML.stringify({
    version: '1.0.0',
    narrative_id: 'N001',
    voice: { language: 'pl-PL' },
    script: { screenplay: [{ block_ref: 'SB001', text: 'Ida zdejmuje sukno.' }] },
  }));
  put(dir, 'workshop/search.pl-PL.script.yaml', YAML.stringify({
    script: { screenplay: [{ block_ref: 'SB003', text: 'Tobiasz szuka.' }] },
  }));
  put(dir, 'delivery/slides.yaml', YAML.stringify({
    slides: [
      { id: 'S001', scene_id: 'SC001', title: 'The stopped clock' },
      { id: 'S002', scene_id: 'SC002', title: 'The window at dawn' },
    ],
  }));
  return dir;
}

test('builds normalized 1.9.0 model.json with per-entity file, plane, layer, slice and file_prefix provenance', (context) => {
  const dir = createSplit190Model(context);
  const run = runCli([dir]);
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.stderr, '');
  const model = JSON.parse(run.stdout);

  assert.ok(model.normalized, '1.9.0 model.json must include normalized read model');
  assert.equal(model.normalized.shape, 1);
  assert.deepEqual(model.normalized.sceneOrder, ['SC001', 'SC003', 'SC002', 'SC004']);
  assert.deepEqual(model.semantic_facts.selection.scene_order, ['SC001', 'SC003', 'SC002', 'SC004']);
  assert.deepEqual(model.semantic_facts.selection.variants.DLV001.scene_ids, ['SC001', 'SC003', 'SC002', 'SC004']);

  /** @param {string} id */
  const byId = (id) => model.entities.find((entity) => entity.id === id);

  for (const entity of model.entities) {
    assert.equal(typeof entity.file, 'string', `${entity.id}.file`);
    assert.equal(typeof entity.plane, 'string', `${entity.id}.plane`);
    assert.equal(typeof entity.layer, 'string', `${entity.id}.layer`);
    assert.ok(entity.slice === null || typeof entity.slice === 'string', `${entity.id}.slice`);
    assert.ok(entity.file_prefix === null || typeof entity.file_prefix === 'string', `${entity.id}.file_prefix`);
  }

  assert.deepEqual(
    {
      file: byId('SC001').file,
      plane: byId('SC001').plane,
      layer: byId('SC001').layer,
      slice: byId('SC001').slice,
      file_prefix: byId('SC001').file_prefix,
      location: byId('SC001').location,
    },
    {
      file: 'scenes.yaml',
      plane: 'orchestration',
      layer: 'scenes',
      slice: null,
      file_prefix: null,
      location: { file: 'scenes.yaml', path: 'scenes[0]' },
    },
  );
  assert.deepEqual(
    {
      file: byId('SC003').file,
      plane: byId('SC003').plane,
      layer: byId('SC003').layer,
      slice: byId('SC003').slice,
      file_prefix: byId('SC003').file_prefix,
      location: byId('SC003').location,
    },
    {
      file: 'workshop/search.scenes.yaml',
      plane: 'orchestration',
      layer: 'scenes',
      slice: 'workshop',
      file_prefix: 'search',
      location: { file: 'workshop/search.scenes.yaml', path: 'scenes[0]' },
    },
  );
  assert.deepEqual(
    {
      file: byId('SC002').file,
      plane: byId('SC002').plane,
      layer: byId('SC002').layer,
      slice: byId('SC002').slice,
      file_prefix: byId('SC002').file_prefix,
      location: byId('SC002').location,
    },
    {
      file: 'festival/parade.scenes.yaml',
      plane: 'orchestration',
      layer: 'scenes',
      slice: 'festival',
      file_prefix: 'parade',
      location: { file: 'festival/parade.scenes.yaml', path: 'scenes[1]' },
    },
  );
  assert.deepEqual(
    {
      file: byId('SC004').file,
      plane: byId('SC004').plane,
      layer: byId('SC004').layer,
      slice: byId('SC004').slice,
      file_prefix: byId('SC004').file_prefix,
      location: byId('SC004').location,
    },
    {
      file: 'festival/parade.scenes.yaml',
      plane: 'orchestration',
      layer: 'scenes',
      slice: 'festival',
      file_prefix: 'parade',
      location: { file: 'festival/parade.scenes.yaml', path: 'scenes[0]' },
    },
  );
  assert.deepEqual(
    {
      file: byId('CHR002').file,
      plane: byId('CHR002').plane,
      layer: byId('CHR002').layer,
      slice: byId('CHR002').slice,
      file_prefix: byId('CHR002').file_prefix,
      location: byId('CHR002').location,
    },
    {
      file: 'workshop/apprentice.storyworld.yaml',
      plane: 'knowledge',
      layer: 'storyworld',
      slice: 'workshop',
      file_prefix: 'apprentice',
      location: { file: 'workshop/apprentice.storyworld.yaml', path: 'characters[0]' },
    },
  );
  assert.equal(Object.hasOwn(byId('CHR001').data, 'appearances'), false);
  assert.ok(Array.isArray(byId('SC001').data.appearances));
  assert.ok(model.relations.some((r) => r.id === 'SC003--follows_scene--SC001'));
  assert.ok(model.relations.some((r) => r.id === 'SC001--precedes_scene--SC003'));
  assert.ok(model.relations.some((r) => r.id === 'CHR001--appears_in_scene--SC001'));
});

test('stops with exit 2 on an unpinned 1.9.0 model without planes', (context) => {
  const dir = createSplit190Model(context);
  const manifestPath = path.join(dir, 'narrative.yaml');
  const manifest = YAML.parse(fs.readFileSync(manifestPath, 'utf8'));
  delete manifest.schemaVersion;
  put(dir, 'narrative.yaml', YAML.stringify(manifest));

  const run = runCli([dir]);
  assert.equal(run.status, 2);
  assert.equal(run.stdout, '');
  assert.match(run.stderr, /narrative\.yaml has no schemaVersion, and its files follow release 1\.9\.0\. Write schemaVersion: "1\.9\.0"\./);
});

test('runs isolated outside the repository with zero workspace imports on a split 1.9.0 story', (context) => {
  const stageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'narrative-isolated-190-'));
  context.after(() => fs.rmSync(stageDir, { recursive: true, force: true }));

  const toolsDir = path.join(stageDir, 'tools');
  for (const tool of ['validator', 'model-builder', 'next-id']) {
    fs.cpSync(path.join(SHARED_DIR, tool), path.join(toolsDir, tool), {
      recursive: true,
      filter: (src) => !src.endsWith('.test.mjs') && !src.endsWith('contract-190.cases.json'),
    });
  }

  const schemaSourceCandidates = [
    path.resolve(SHARED_DIR, '..', 'v1', 'schema'),
    path.resolve(SHARED_DIR, '..', 'schema', 'v1.9'),
    path.resolve(SHARED_DIR, '..', 'schema', 'v1.6'),
  ];
  const schemaSource = schemaSourceCandidates.find((candidate) =>
    fs.existsSync(path.join(candidate, 'narrative.metamodel.schema.yaml')));
  assert.ok(schemaSource, 'expected schema directory with narrative.metamodel.schema.yaml');
  fs.cpSync(schemaSource, path.join(stageDir, 'schema', 'v1.9'), { recursive: true });

  fs.writeFileSync(
    path.join(stageDir, 'package.json'),
    JSON.stringify({ name: 'narrative-isolated-proof', private: true, type: 'module' }, null, 2),
    'utf8',
  );

  // Copy only the single public runtime package `yaml` (zero workspace packages).
  const yamlPkgDir = path.dirname(REQUIRE.resolve('yaml/package.json'));
  fs.cpSync(yamlPkgDir, path.join(stageDir, 'node_modules', 'yaml'), { recursive: true });

  // Verify zero workspace imports across all copied tool .mjs files.
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.mjs')) {
        const text = fs.readFileSync(full, 'utf8');
        for (const line of text.split('\n').filter((l) => /^\s*import\s/.test(l))) {
          assert.doesNotMatch(line, /@archally\/|tsx/, `Disallowed import in ${full}: ${line}`);
        }
      }
    }
  };
  walk(toolsDir);

  const storyDir = createSplit190Model(context);
  const snapshotPath = path.join(stageDir, 'model.json');
  const buildRun = spawnSync(
    process.execPath,
    [path.join(toolsDir, 'model-builder', 'cli.mjs'), storyDir, '--output', snapshotPath],
    { cwd: stageDir, encoding: 'utf8' },
  );
  assert.equal(buildRun.status, 0, buildRun.stderr);

  const built = JSON.parse(fs.readFileSync(snapshotPath, 'utf8'));
  assert.equal(built.entities.find((e) => e.id === 'SC003')?.slice, 'workshop');
  assert.equal(built.entities.find((e) => e.id === 'SC002')?.file_prefix, 'parade');

  for (const [prefix, expectedId, expectedOccupied] of [
    ['SC', 'SC005', 4],
    ['CHR', 'CHR004', 3],
    ['SB', 'SB006', 5],
  ]) {
    const nextRun = spawnSync(
      process.execPath,
      [path.join(toolsDir, 'next-id', 'cli.mjs'), snapshotPath, prefix, '--json'],
      { cwd: stageDir, encoding: 'utf8' },
    );
    assert.equal(nextRun.status, 0, nextRun.stderr);
    const parsed = JSON.parse(nextRun.stdout);
    assert.equal(parsed.id, expectedId);
    assert.equal(parsed.occupiedCount, expectedOccupied);
  }
});

test('review 5: appearance references retain written indexes and failed resolutions', (context) => {
  const dir = createSplit190Model(context);
  const file = path.join(dir, 'scenes.yaml');
  const scenes = YAML.parse(fs.readFileSync(file, 'utf8'));
  scenes.scenes[0].appearances = [
    { character_ref: 'CHR999', presence: ['on_screen'] },
    { character_ref: 'CHR001', presence: ['on_screen'], on_transitions: ['TR001'] },
    { character_ref: 'CHR002', presence: ['on_screen'], on_transitions: ['TR003', 'TR002', 'TR999'] },
  ];
  fs.writeFileSync(file, YAML.stringify(scenes));
  const graph = buildNarrativeModelFromSource(readNarrativeSource(dir));
  const transitions = graph.relations.filter(({ type, target }) => type === 'appears_on_transition' && ['TR002', 'TR003'].includes(target));
  assert.deepEqual(transitions.map(({ target, location }) => [target, location.path]), [
    ['TR002', 'scenes[0].appearances[2].on_transitions[1]'],
    ['TR003', 'scenes[0].appearances[2].on_transitions[0]'],
  ]);
  const unresolved = graph.occurrences.unresolvedReferences.filter(({ targetId }) => ['CHR999', 'TR999'].includes(targetId));
  assert.deepEqual(unresolved.map(({ targetId, location }) => [targetId, location.path]), [
    ['CHR999', 'scenes[0].appearances[0].character_ref'],
    ['TR999', 'scenes[0].appearances[2].on_transitions[2]'],
  ]);
});

test('review 6: duplicate diagnostics and reference occurrences carry the discovered address', (context) => {
  const dir = createSplit190Model(context);
  const file = path.join(dir, 'workshop/apprentice.storyworld.yaml');
  const storyworld = YAML.parse(fs.readFileSync(file, 'utf8'));
  storyworld.characters[0].id = 'CHR001';
  fs.writeFileSync(file, YAML.stringify(storyworld));
  const scriptFile = path.join(dir, 'workshop/search.en-GB.script.yaml');
  const script = YAML.parse(fs.readFileSync(scriptFile, 'utf8'));
  script.script.record_titles = [{ target_ref: 'CHR998', title: 'Unknown character' }];
  fs.writeFileSync(scriptFile, YAML.stringify(script));
  const graph = buildNarrativeModelFromSource(readNarrativeSource(dir));
  const address = ({ plane, layer, slice, file_prefix }) => ({ plane, layer, slice, file_prefix });
  const expected = { plane: 'knowledge', layer: 'storyworld', slice: 'workshop', file_prefix: 'apprentice' };
  const finding = graph.diagnostics.find(({ code }) => code === 'record_written_twice');
  assert.deepEqual(address(finding), expected);
  const duplicate = graph.occurrences.duplicates.find(({ id }) => id === 'CHR001');
  assert.deepEqual(address(duplicate.occurrences.find(({ location }) => location.file === 'workshop/apprentice.storyworld.yaml')), expected);
  const ref = graph.occurrences.unresolvedReferences.find(({ targetId }) => targetId === 'CHR998');
  assert.ok(ref);
  assert.deepEqual(address(ref), { plane: 'delivery', layer: 'script', slice: 'workshop', file_prefix: 'search' });
});

test('review 7: semantic facts agree with the builder and path-selected relations', (context) => {
  const source = readNarrativeSource(createSplit190Model(context));
  const graph = buildNarrativeModelFromSource(source);
  assert.deepEqual(buildSemanticFactsFromSource(source), graph.semantic_facts);
  assert.deepEqual(
    graph.relations.filter(({ source, type }) => source === 'DLV001' && type === 'selects_scene').map(({ target }) => target),
    [...graph.semantic_facts.selection.variants.DLV001.scene_ids].sort(),
  );
});

test('review 8: equivalent language tags collapse in the 1.9.0 inventory', (context) => {
  const dir = createSplit190Model(context);
  const file = path.join(dir, 'en-GB.script.yaml');
  const script = YAML.parse(fs.readFileSync(file, 'utf8'));
  script.voice.language = 'EN-gb';
  fs.writeFileSync(file, YAML.stringify(script));
  const graph = buildNarrativeModelFromSource(readNarrativeSource(dir));
  assert.deepEqual(graph.semantic_facts.selection.available_languages, ['en-GB', 'pl-PL']);
});
