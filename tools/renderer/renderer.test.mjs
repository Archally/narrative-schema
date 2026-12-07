// @ts-check

import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { closeSync, cpSync, existsSync, linkSync, mkdtempSync, openSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('./index.mjs', import.meta.url));
const canonicalExamples = fileURLToPath(new URL('../../v1/examples/', import.meta.url));
const deployedExamples = fileURLToPath(new URL('../../examples/', import.meta.url));
const examples = existsSync(canonicalExamples) ? canonicalExamples : deployedExamples;
const linear = join(examples, 'storyworld-linear');
const branching = join(examples, 'storyworld-branching');

/** @param {...string} args */
function run(...args) {
  const result = spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });
  assert.ifError(result.error);
  return result;
}

/** @param {...string} args */
function render(...args) {
  const result = run(...args);
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}

for (const fixture of ['storyworld-linear', 'storyworld-branching']) {
  test(`matches the reviewed ${fixture} outline`, () => {
    const expected = readFileSync(new URL(`./2026-12-07-${fixture}.expected.md`, import.meta.url), 'utf8');
    assert.equal(render(join(examples, fixture)), expected);
  });
}

test('a normal render of Lighthouse Fork leaves stderr empty', () => {
  const result = run(branching);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /^# Lighthouse Fork/u);
  assert.equal(result.stderr, '');
});

test('the flowchart declares five nodes and six labeled edges with declared endpoints', () => {
  const outline = render(branching);
  const block = outline.match(/^```mermaid\n([\s\S]*?)^```$/mu);
  assert.ok(block, 'Expected one fenced Mermaid block');
  const [header, ...lines] = block[1].trimEnd().split('\n');
  assert.equal(header, 'flowchart TD');
  const nodes = new Set();
  const edges = [];
  for (const line of lines) {
    const node = line.match(/^  (scene\d+)\["([^"|]+)"\]$/u);
    if (node) {
      assert.ok(!nodes.has(node[1]), `Duplicate node ${node[1]}`);
      nodes.add(node[1]);
      continue;
    }
    const edge = line.match(/^  (scene\d+) -->\|"([^"|]+)"\| (scene\d+)$/u);
    assert.ok(edge, `Invalid flowchart statement ${line}`);
    edges.push({ source: edge[1], target: edge[3] });
  }
  assert.equal(nodes.size, 5);
  assert.equal(edges.length, 6);
  for (const { source, target } of edges) {
    assert.ok(nodes.has(source), `Missing source ${source}`);
    assert.ok(nodes.has(target), `Missing target ${target}`);
  }
});

test('two invocations produce equal bytes and a manifest can write the same output to a file', (context) => {
  const temporary = mkdtempSync(join(tmpdir(), 'narrative-renderer-'));
  context.after(() => rmSync(temporary, { recursive: true, force: true }));
  const output = join(temporary, 'reports', 'outline.md');
  const first = render(branching);
  assert.equal(render(branching), first);
  assert.equal(render(join(branching, 'narrative.yaml'), '--output', output), '');
  assert.deepEqual(readFileSync(output), Buffer.from(first, 'utf8'));
});

for (const target of ['manifest', 'pointer', 'symlink', 'hard link']) {
  test(`file output protects the source through a ${target} destination`, (context) => {
    const temporary = mkdtempSync(join(tmpdir(), 'narrative-renderer-'));
    context.after(() => rmSync(temporary, { recursive: true, force: true }));
    cpSync(linear, temporary, { recursive: true });
    const manifest = join(temporary, 'narrative.yaml');
    const sourceFile = target === 'manifest' ? manifest : join(temporary, 'orchestration', 'scenes.yaml');
    const aliasesSource = target === 'symlink' || target === 'hard link';
    const output = aliasesSource ? join(temporary, 'outline.md') : sourceFile;
    if (target === 'symlink') {
      symlinkSync(sourceFile, output);
    }
    if (target === 'hard link') {
      linkSync(sourceFile, output);
    }
    const original = readFileSync(sourceFile);
    const result = run(manifest, '--output', output);
    assert.deepEqual({
      status: result.status,
      diagnostic: /would overwrite a Narrative source file/u.test(result.stderr),
      sourcePreserved: readFileSync(sourceFile).equals(original),
    }, { status: 2, diagnostic: true, sourcePreserved: true });
  });
}

for (const [topic, escaped] of [
  ['# Storm warning', '\\# Storm warning'],
  ['- Storm warning', '\\- Storm warning'],
  ['+ Storm warning', '\\+ Storm warning'],
  ['1. Storm warning', '1\\. Storm warning'],
  ['12) Storm warning', '12\\) Storm warning'],
  ['---', '\\---'],
]) {
  test(`a topic beginning with "${topic}" renders as prose`, (context) => {
    const temporary = mkdtempSync(join(tmpdir(), 'narrative-renderer-'));
    context.after(() => rmSync(temporary, { recursive: true, force: true }));
    cpSync(branching, temporary, { recursive: true });
    const intent = join(temporary, 'intent', 'intent.yaml');
    const authored = readFileSync(intent, 'utf8');
    writeFileSync(intent, authored.replace(/^topic_statement: .+$/mu, `topic_statement: ${JSON.stringify(topic)}`));
    assert.equal(render(temporary).split('\n')[2], escaped);
  });
}

test('a closed stdout pipe exits quietly', async () => {
  const child = spawn(process.execPath, [cli, branching], { stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.destroy();
  child.stderr.setEncoding('utf8');
  let diagnostics = '';
  child.stderr.on('data', (chunk) => {
    diagnostics += chunk;
  });
  const [status, signal] = await once(child, 'close');
  assert.deepEqual({ status, signal, diagnostics }, { status: 0, signal: null, diagnostics: '' });
});

test('a non-pipe stdout failure exits with a renderer diagnostic', (context) => {
  const temporary = mkdtempSync(join(tmpdir(), 'narrative-renderer-'));
  context.after(() => rmSync(temporary, { recursive: true, force: true }));
  const destination = join(temporary, 'read-only');
  writeFileSync(destination, '');
  const descriptor = openSync(destination, 'r');
  try {
    const result = spawnSync(process.execPath, [cli, branching], {
      encoding: 'utf8',
      stdio: ['ignore', descriptor, 'pipe'],
    });
    assert.ifError(result.error);
    assert.deepEqual([result.status, /^Narrative renderer failed:.*EBADF/u.test(result.stderr)], [2, true]);
  } finally {
    closeSync(descriptor);
  }
});

test('Mermaid encodes label punctuation without changing the edge endpoints', (context) => {
  const temporary = mkdtempSync(join(tmpdir(), 'narrative-renderer-'));
  context.after(() => rmSync(temporary, { recursive: true, force: true }));
  cpSync(branching, temporary, { recursive: true });
  const scenes = join(temporary, 'orchestration', 'scenes.yaml');
  const authored = readFileSync(scenes, 'utf8');
  const label = 'Meet "Tomas" | take the `lens`';
  writeFileSync(scenes, authored.replace('label: Meet Tomas on the cliff', `label: ${JSON.stringify(label)}`));
  assert.match(render(temporary), /^  scene2 -->\|"Meet #34;Tomas#34; #124; take the #96;lens#96; \(choice\)"\| scene3$/mu);
});

test('a schema violation prevents output unless preflight is skipped', (context) => {
  const temporary = mkdtempSync(join(tmpdir(), 'narrative-renderer-'));
  context.after(() => rmSync(temporary, { recursive: true, force: true }));
  cpSync(linear, temporary, { recursive: true });
  const sceneFile = join(temporary, 'orchestration', 'scenes.yaml');
  const original = readFileSync(sceneFile, 'utf8');
  const invalid = original.replace('role: hook', 'role: invalid_role');
  assert.notEqual(invalid, original, 'The fixture needs an authored hook to change');
  writeFileSync(sceneFile, invalid);
  const output = join(temporary, 'outline.md');
  const refused = run(temporary, '--output', output);
  assert.equal(refused.status, 2);
  assert.equal(refused.stdout, '');
  assert.match(refused.stderr, /Conformance preflight failed/u);
  assert.match(refused.stderr, /role/u);
  assert.equal(existsSync(output), false);
  assert.match(render(temporary, '--skip-preflight'), /invalid\\_role/u);
  rmSync(sceneFile);
  const brokenPointer = run(temporary, '--skip-preflight');
  assert.equal(brokenPointer.status, 2);
  assert.equal(brokenPointer.stdout, '');
});

test('Polish delivery titles reach the narrative, scene and transition labels', () => {
  const outline = render(branching, '--language', 'pl-PL');
  assert.match(outline, /^# Rozdroże przy latarni `N001`$/mu);
  assert.match(outline, /^### Port o świcie `SC001`$/mu);
  assert.match(outline, /scene1\["Port o świcie"\]/u);
  assert.match(outline, /-->\|"Idź prosto pomostem \(choice\)"/u);
  assert.match(outline, /Spotkaj się z Tomaszem na klifie `TR003`/u);
  assert.match(outline, /Entry workshop syllabus `E001`/u);
});

test('--no-graph prints numbered scenes and preserves the named endings', () => {
  const outline = render(branching, '--no-graph');
  assert.doesNotMatch(outline, /^```mermaid$/mu);
  assert.match(outline, /^1\. Harbour at dawn `SC001`/mu);
  assert.match(outline, /^5\. Dark harbour fallback `SC005`/mu);
  assert.match(outline, /\*\*Ending\*\*: Beam restored `relit` at The lamp is relit `SC004`/u);
  assert.match(outline, /\| transition \| 6 \| 5 \|/u);
});

test('help succeeds and invalid arguments leave stdout empty', () => {
  assert.match(render('--help'), /--skip-preflight/u);
  for (const args of [[], [linear, '--invalid'], [linear, '--language'], [linear, branching]]) {
    const result = run(...args);
    assert.equal(result.status, 2);
    assert.equal(result.stdout, '');
  }
});
