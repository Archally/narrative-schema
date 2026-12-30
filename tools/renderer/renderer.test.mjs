// @ts-check

import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { closeSync, cpSync, existsSync, linkSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import process from 'node:process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parse, stringify } from 'yaml';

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

test('unpinned model with planes prints the notice on stderr with exit 0 and unchanged outline', (context) => {
  const dir = mkdtempSync(join(tmpdir(), 'narrative-renderer-unpinned-'));
  context.after(() => rmSync(dir, { recursive: true, force: true }));
  const model = join(dir, 'model');
  const bundle = JSON.parse(readFileSync(new URL('../validator/contract-190.cases.json', import.meta.url), 'utf8'));
  const files = bundle.stories['story-1.8.15'];
  for (const [file, text] of Object.entries(files)) {
    const destination = join(model, file);
    mkdirSync(dirname(destination), { recursive: true });
    const parsed = parse(String(text));
    if (file === 'knowledge/storyworld.yaml') {
      for (const event of parsed.story_events) delete event.false_beliefs;
      for (const character of parsed.characters) {
        for (const appearance of character.appearances ?? []) {
          if (appearance.presence === 'in_story_off_stage') appearance.presence = 'on_screen';
        }
      }
    }
    if (file === 'orchestration/scenes.yaml') {
      for (const scene of parsed.scenes) {
        for (const intent of scene.scene_intents ?? []) delete intent.obstacle;
      }
    }
    writeFileSync(destination, stringify(parsed));
  }
  const expectedOutline = render(model);
  const manifestPath = join(model, 'narrative.yaml');
  const unpinnedYaml = readFileSync(manifestPath, 'utf8').replace(/^schemaVersion:.*\n/mu, '');
  writeFileSync(manifestPath, unpinnedYaml, 'utf8');

  for (const args of [[model], [model, '--skip-preflight']]) {
    const result = run(...args);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, expectedOutline);
    assert.match(
      result.stderr,
      /Notice: narrative\.yaml has no schemaVersion, and its planes list files as releases up to 1\.8\.15 do\./u,
    );
  }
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

test('1.8.15, 1.9.0 whole, and 1.9.0 split+reversed twins render byte-for-byte identical outlines', (context) => {
  const base = mkdtempSync(join(tmpdir(), 'narrative-renderer-twins-'));
  context.after(() => rmSync(base, { recursive: true, force: true }));
  const write = (root, files) => {
    for (const [rel, body] of Object.entries(files)) {
      const target = join(root, rel);
      const dir = target.slice(0, target.lastIndexOf('/'));
      spawnSync('mkdir', ['-p', dir]);
      writeFileSync(target, body, 'utf8');
    }
  };
  const intent = `version: "1.0.0"\ntopic_statement: Restore the clock before dawn.\nnorth_star:\n  statement: Every listener sees why the key stayed inside.\naudience:\n  level: mixed\n  roles: [reader]\ngoals:\n  - id: G001\n    statement: Wind the clock.\n    priority: must\nconstraints:\n  language: en-US\n  format: keynote\n  duration_minutes: 20\n`;
  const v1815 = join(base, 'v1815');
  const v190 = join(base, 'v190');
  const v190Split = join(base, 'v190-split');

  write(v1815, {
    'narrative.yaml': `version: "1.0.0"\nschemaVersion: "1.8.15"\nid: N001\nname: Clockmaker\nplanes:\n  intent: { folder: intent, intent: intent/intent.yaml }\n  knowledge:\n    folder: knowledge\n    claims: knowledge/claims.yaml\n    evidence: knowledge/evidence.yaml\n    storyworld: knowledge/storyworld.yaml\n  orchestration:\n    folder: orchestration\n    scenes: orchestration/scenes.yaml\n  delivery: { folder: delivery }\n  assurance: { folder: assurance }\n`,
    'intent/intent.yaml': intent,
    'knowledge/claims.yaml': `version: "1.0.0"\nclaims:\n  - id: CLM001\n    title: Key stayed inside\n    strength: strong\n    supports_goals: [G001]\n    evidence_refs: [E002]\n`,
    'knowledge/evidence.yaml': `version: "1.0.0"\nevidence:\n  - id: E001\n    title: Ledger\n    kind: book\n    citation: "I. Marlow, Ledger."\n    backs_claims: [CLM001]\n  - id: E002\n    title: Latch\n    kind: book\n    citation: "Keeper list."\n`,
    'knowledge/storyworld.yaml': `version: "1.0.0"\ncharacters:\n  - id: CHR001\n    name: Ida\n    appearances:\n      - { scene: SC001, presence: on_screen }\n      - { scene: SC002, presence: on_screen, presence_sequence: [heard, on_screen] }\n  - id: CHR002\n    name: Bram\n    appearances:\n      - { scene: SC001, presence: heard, on_transitions: [TR001, TR002] }\nstory_events:\n  - id: EVT001\n    title: Clock stops\n    occurs_in: SC001\n`,
    'orchestration/scenes.yaml': `version: "1.1.0"\nnarrative_arc: mystery\nscenes:\n  - id: SC001\n    title: Stopped clock\n    role: hook\n    timebox: { target: 5 }\n    covers: { claims: [CLM001] }\n    sequence: { next: SC002 }\n  - id: SC002\n    title: Window at dawn\n    role: close\n    timebox: { target: 5 }\n    covers: { goals: [G001] }\n    sequence: { prev: SC001 }\ngraph:\n  entry: SC001\n  transitions:\n    - { id: TR001, from: SC001, to: SC002, kind: choice, label: First door }\n    - { id: TR002, from: SC001, to: SC002, kind: choice, label: Second door }\n  endings:\n    - { scene_id: SC002, code: done, label: Restored }\n`,
  });

  write(v190, {
    'narrative.yaml': `version: "1.0.0"\nschemaVersion: "1.9.0"\nid: N001\nname: Clockmaker\n`,
    'intent/intent.yaml': intent,
    'knowledge/claims.yaml': `version: "1.0.0"\nclaims:\n  - id: CLM001\n    title: Key stayed inside\n    strength: strong\n    supports_goals: [G001]\n    evidence_refs: [E002, E001]\n`,
    'knowledge/evidence.yaml': `version: "1.0.0"\nevidence:\n  - id: E001\n    title: Ledger\n    kind: book\n    citation: "I. Marlow, Ledger."\n  - id: E002\n    title: Latch\n    kind: book\n    citation: "Keeper list."\n`,
    'knowledge/storyworld.yaml': `version: "1.0.0"\ncharacters:\n  - id: CHR001\n    name: Ida\n  - id: CHR002\n    name: Bram\nstory_events:\n  - id: EVT001\n    title: Clock stops\n    occurs_in: SC001\n`,
    'orchestration/scenes.yaml': `version: "1.1.0"\nnarrative_arc: mystery\nscenes:\n  - id: SC001\n    title: Stopped clock\n    role: hook\n    timebox: { target: 5 }\n    covers: { claims: [CLM001] }\n    appearances:\n      - { character_ref: CHR001, presence: [on_screen] }\n      - { character_ref: CHR002, presence: [heard], on_transitions: [TR001, TR002] }\n  - id: SC002\n    title: Window at dawn\n    role: close\n    timebox: { target: 5 }\n    covers: { goals: [G001] }\n    appearances:\n      - { character_ref: CHR001, presence: [heard, on_screen] }\ngraph:\n  entry: SC001\n  transitions:\n    - { id: TR001, from: SC001, to: SC002, kind: choice, label: First door }\n    - { id: TR002, from: SC001, to: SC002, kind: choice, label: Second door }\n  endings:\n    - { scene_id: SC002, code: done, label: Restored }\n`,
  });

  write(v190Split, {
    'narrative.yaml': `version: "1.0.0"\nschemaVersion: "1.9.0"\nid: N001\nname: Clockmaker\nslices: [late, early]\n`,
    'intent.yaml': intent,
    'claims.yaml': `version: "1.0.0"\nclaims:\n  - id: CLM001\n    title: Key stayed inside\n    strength: strong\n    supports_goals: [G001]\n    evidence_refs: [E002, E001]\n`,
    'evidence.yaml': `version: "1.0.0"\nevidence:\n  - id: E002\n    title: Latch\n    kind: book\n    citation: "Keeper list."\n`,
    'late/a-ledger.evidence.yaml': `version: "1.0.0"\nevidence:\n  - id: E001\n    title: Ledger\n    kind: book\n    citation: "I. Marlow, Ledger."\n`,
    'storyworld.yaml': `version: "1.0.0"\ncharacters:\n  - id: CHR001\n    name: Ida\nstory_events:\n  - id: EVT001\n    title: Clock stops\n    occurs_in: SC001\n`,
    'early/z-bram.storyworld.yaml': `version: "1.0.0"\ncharacters:\n  - id: CHR002\n    name: Bram\n`,
    'scenes.yaml': `version: "1.1.0"\nnarrative_arc: mystery\nlinear_scene_order: [SC001, SC002]\nscenes:\n  - id: SC001\n    title: Stopped clock\n    role: hook\n    timebox: { target: 5 }\n    covers: { claims: [CLM001] }\n    appearances:\n      - { character_ref: CHR001, presence: [on_screen] }\n      - { character_ref: CHR002, presence: [heard], on_transitions: [TR001, TR002] }\ngraph:\n  entry: SC001\n  transitions:\n    - { id: TR001, from: SC001, to: SC002, kind: choice, label: First door }\n    - { id: TR002, from: SC001, to: SC002, kind: choice, label: Second door }\n  endings:\n    - { scene_id: SC002, code: done, label: Restored }\n`,
    'late/a-window.scenes.yaml': `version: "1.1.0"\nscenes:\n  - id: SC002\n    title: Window at dawn\n    role: close\n    timebox: { target: 5 }\n    covers: { goals: [G001] }\n    appearances:\n      - { character_ref: CHR001, presence: [heard, on_screen] }\n`,
  });

  const out1815 = render(v1815);
  const out190 = render(v190);
  const out190Split = render(v190Split);
  assert.equal(out190, out1815);
  assert.equal(out190Split, out190);
  assert.match(out190Split, /\*\*Cast\*\*: Ida `CHR001` \(on screen\)/u);
  assert.match(out190Split, /\*\*Cast\*\*: Bram `CHR002` \(heard\) on First door `TR001` or Second door `TR002`/u);
  assert.match(out190Split, /\*\*Supporting evidence\*\*: Ledger `E001`, Latch `E002`/u);
  const sceneFile = join(v1815, 'orchestration/scenes.yaml');
  const doc = readFileSync(sceneFile, 'utf8');
  const reversed = doc.replace(/(scenes:\n)(  - id: SC001[\s\S]*?)(  - id: SC002[\s\S]*?)(graph:)/u, '$1$3$2$4');
  assert.notEqual(reversed, doc);
  writeFileSync(sceneFile, reversed);
  const castFile = join(v1815, 'knowledge/storyworld.yaml');
  const castDoc = readFileSync(castFile, 'utf8').replace('[TR001, TR002]', '[TR002, TR001]');
  writeFileSync(castFile, castDoc.replace(/(characters:\n)(  - id: CHR001[\s\S]*?)(  - id: CHR002[\s\S]*?)(story_events:)/u, '$1$3$2$4'));
  const historical = render(v1815, '--no-graph');
  assert.deepEqual([...historical.matchAll(/^\d+\. .* `(SC\d+)`/gmu)].map((match) => match[1]), ['SC002', 'SC001']);
  assert.match(historical, /Second door `TR002` or First door `TR001`/u);
  // Scenes keep their written order; the cast of a scene stands in the order of the model's entities.
  assert.deepEqual([...historical.matchAll(/\*\*Cast\*\*: .*? `(CHR\d+)`/gu)].map((match) => match[1]), ['CHR001', 'CHR001', 'CHR002']);
});
