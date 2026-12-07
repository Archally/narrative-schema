// @ts-check

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
  assert.match(outline, /\| transition \| 6 \| 6 \|/u);
});

test('help succeeds and invalid arguments leave stdout empty', () => {
  assert.match(render('--help'), /--skip-preflight/u);
  for (const args of [[], [linear, '--invalid'], [linear, '--language'], [linear, branching]]) {
    const result = run(...args);
    assert.equal(result.status, 2);
    assert.equal(result.stdout, '');
  }
});
