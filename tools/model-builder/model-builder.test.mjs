// @ts-check
// Portable unit and CLI tests for the Narrative model builder.
// Runs in both the deployed public repository and the monorepo without external fixtures.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import {
  NARRATIVE_MODEL_PLANES,
  getBlockingPointerDiagnostics,
  loadAndBuildNarrativeModel,
  parseBuilderCliArgs,
  runBuilderCli,
} from './index.mjs';

const BUILDER_DIR = path.dirname(fileURLToPath(import.meta.url));
const CLI_PATH = path.join(BUILDER_DIR, 'cli.mjs');
const DEPLOYED_EXAMPLE = path.resolve(BUILDER_DIR, '..', '..', 'examples', 'public-deck');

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
 */
function createSampleModel(context) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'narrative-builder-'));
  context.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  put(dir, 'narrative.yaml', YAML.stringify({
    version: '1.0.0',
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
