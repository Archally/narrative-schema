// @ts-check
// SPDX-License-Identifier: FSL-1.1-Apache-2.0
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import { resolveDefaultSchemasDir } from '../validator/index.mjs';
import { updateNarrative as update } from './index.mjs';
import { releaseLinks, upgradeReleases } from './release-links.mjs';

const cli = fileURLToPath(new URL('./cli.mjs', import.meta.url));
const validator = fileURLToPath(new URL('../validator/cli.mjs', import.meta.url));
const version = '1.0.0';
const currentRelease = '1.8.15';

function updateNarrative(root, options = {}) {
  return update(root, { to: currentRelease, ...options });
}

function read(root, file) {
  return YAML.parse(fs.readFileSync(path.join(root, file), 'utf8'));
}

function write(root, file, value) {
  fs.writeFileSync(path.join(root, file), YAML.stringify(value));
}

function change(root, file, update) {
  const value = read(root, file);
  update(value);
  write(root, file, value);
}

function hashTree(root) {
  const hash = createHash('sha256');
  for (const file of fs.readdirSync(root, { recursive: true }).map(String).sort()) {
    const target = path.join(root, file);
    if (fs.lstatSync(target).isFile()) {
      hash.update(file).update('\0').update(fs.readFileSync(target)).update('\0');
    }
  }
  return hash.digest('hex');
}

function fixture(context, graph = false) {
  const parent = fs.mkdtempSync(path.join(fs.realpathSync(tmpdir()), 'schema-update-'));
  context.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  const root = path.join(parent, 'source');
  const output = path.join(parent, 'updated');
  fs.mkdirSync(root);
  write(root, 'narrative.yaml', {
    version: '1.7.4', schemaVersion: '1.7.8', id: 'N003', name: 'A lantern', planes: {
      intent: { folder: '.', intent: 'intent.yaml' },
      knowledge: { folder: '.', concepts: 'concepts.yaml', claims: 'claims.yaml', assets: 'catalog.yaml' },
      orchestration: { folder: '.', scenes: 'scenes.yaml' },
      delivery: { folder: '.', slides: 'slides.yaml', script: 'english.yaml', scripts: ['polish.yaml'] },
      assurance: { folder: '.' },
    },
  });
  write(root, 'intent.yaml', {
    version, topic_statement: 'A lantern', audience: { level: 'beginner' },
    goals: [{ id: 'G001', statement: 'See the lantern' }],
    constraints: { language: 'en-US', format: 'lecture', duration_minutes: 4 },
    north_star: { statement: 'See it' },
  });
  write(root, 'concepts.yaml', { version, concepts: [] });
  write(root, 'claims.yaml', { version, claims: [] });
  write(root, 'catalog.yaml', {
    version: '1.0.7', assets: [{ id: 'A001', title: 'Existing lantern', kind: 'example', illustrates: {} }],
  });
  const scene = (id, slide, role) => ({
    id, title: id, role, covers: {}, timebox: { min: 1, target: 2, max: 3 },
    slide_hooks: { suggested_slides: [{ id: slide, kind: 'concept', title: 'Old hook', refs: { assets: ['A001'] } }] },
  });
  write(root, 'scenes.yaml', {
    version: graph ? '1.1.0' : version,
    narrative_arc: 'journey',
    scenes: [scene('SC001', 'SL001', 'hook'), scene('SC002', 'SL002', 'close')],
    ...(graph ? { graph: {
      entry: 'SC001',
      endings: [{ scene_id: 'SC002', code: 'done', label: 'Done' }],
      transitions: [{ id: 'TR001', from: 'SC001', to: 'SC002', kind: 'default', label: 'Continue' }],
    } } : {}),
  });
  const slides = {
    version, slides: [
      { id: 'SL002', scene_id: 'SC002', kind: 'diagram', title: 'Trace', bullets: ['SL001'], visual: { kind: 'trace' } },
      {
        id: 'SL001', scene_id: 'SC001', kind: 'title', title: 'A lantern', bullets: [],
        visual: { kind: 'image', uri: 'lantern.{language}.svg', alt: 'A lantern', description: 'The lantern lit' },
        body_blocks: [{ type: 'image_ref', uri: 'first.svg', caption: 'First' }, { type: 'image_ref', uri: 'second.svg' }],
      },
    ],
  };
  write(root, 'slides.yaml', slides);
  fs.appendFileSync(path.join(root, 'slides.yaml'), '# Keep this snapshot verbatim\n');
  writesScript('english.yaml', 'en-US', [{ slide_ref: 'SL002', title: 'Follow the lantern', bullets: ['Keep this prose'] }]);
  writesScript('polish.yaml', 'pl-PL', [{ slide_ref: 'SL001', title: 'Latarnia' }, { slide_ref: 'SL002', title: 'Ślad', bullets: ['SL001'] }]);
  for (const file of ['lantern.en-US.svg', 'lantern.pl-PL.svg', 'first.svg', 'second.svg']) {
    fs.writeFileSync(path.join(root, file), '<svg xmlns="http://www.w3.org/2000/svg"/>\n');
  }
  fs.writeFileSync(path.join(root, 'lantern.pl-PL.yaml'), 'alt: Polska latarnia\n');
  fs.appendFileSync(path.join(root, 'scenes.yaml'), '# Keep this scene comment\n');
  fs.writeFileSync(path.join(root, 'unrelated.txt'), 'Preserve me\n');
  return { root, output, parent };

  function writesScript(file, language, onSlide) {
    write(root, file, {
      version, generation: { status: 'draft' }, voice: { language },
      script: { scenes: [{ scene_id: 'SC001', spoken_text: 'Keep this note' }], on_slide: onSlide },
    });
  }
}

function run(...args) {
  const target = args.includes('--to') || args.includes('--help') ? [] : ['--to', currentRelease];
  return spawnSync(process.execPath, [cli, ...args, ...target], { encoding: 'utf8' });
}

function report(result, status = 0) {
  assert.equal(result.status, status, result.stdout + result.stderr);
  return JSON.parse(result.stdout);
}

function refusal(root, output, field, status = 1) {
  const digest = hashTree(root);
  const result = report(run(root, '--output', output, '--json'), status);
  assert.ok(result.issues.some((issue) => issue.path.includes(field)), JSON.stringify(result));
  assert.equal(hashTree(root), digest);
  assert.equal(fs.existsSync(output), false);
  assert.deepEqual(fs.readdirSync(path.dirname(output)).filter((file) => file.startsWith('.schema-update-')), []);
}

for (const graph of [false, true]) {
  test(`updates a ${graph ? 'graph' : 'linear'} model and preserves its authored files and deck semantics`, (context) => {
    const { root, output } = fixture(context, graph);
    change(root, 'narrative.yaml', (value) => delete value.schemaVersion);
    const digest = hashTree(root);
    const preview = run(root, '--from', '1.7', '--dry-run', '--json');
    const proposed = report(preview);
    assert.deepEqual(run(root, '--from', '1.7', '--dry-run', '--json').stdout, preview.stdout);
    assert.match(run(root, '--from', '1.7', '--dry-run').stdout, /2 slides/);
    assert.equal(proposed.outcome, 'ready');
    assert.equal(hashTree(root), digest);
    assert.equal(fs.existsSync(output), false);
    const applied = report(run(root, '--from', '1.7', '--output', output, '--json'));
    assert.equal(applied.outcome, 'updated');
    assert.equal(applied.from, upgradeReleases[0]);
    const currentReleases = upgradeReleases.slice(0, upgradeReleases.indexOf(currentRelease) + 1);
    assert.deepEqual(applied.links, proposed.links);
    assert.deepEqual(applied.links.map(({ to }) => to), currentReleases.slice(1));
    assert.deepEqual(applied.links[0].changed, applied.files.changed);
    assert.deepEqual(applied.links[0].created, []);
    assert.deepEqual(applied.links.slice(1).map(({ changed }) => changed), currentReleases.slice(2).map(() => ['narrative.yaml']));
    assert.deepEqual(applied.counts, { slides: 2, assetsAdded: 3, assetsTotal: 4, scriptEntriesAdded: 1 });
    assert.equal(hashTree(root), digest);
    for (const file of ['slides.yaml', 'lantern.pl-PL.yaml', 'unrelated.txt', 'intent.yaml', 'lantern.pl-PL.svg']) {
      assert.deepEqual(fs.readFileSync(path.join(output, file)), fs.readFileSync(path.join(root, file)));
    }
    const manifest = read(output, 'narrative.yaml');
    assert.equal(manifest.planes.delivery.slides, undefined);
    assert.equal(manifest.version, '1.7.4');
    assert.equal(manifest.schemaVersion, currentRelease);
    const scenes = read(output, 'scenes.yaml');
    assert.equal(scenes.version, graph ? '1.1.0' : version);
    assert.deepEqual(scenes.graph, read(root, 'scenes.yaml').graph);
    assert.deepEqual(scenes.deck_projection.slide_refs, ['SL002', 'SL001']);
    const [opening, closing] = scenes.scenes.map((scene) => scene.slide_hooks.suggested_slides[0]);
    assert.deepEqual(opening.refs, { assets: ['A001'] });
    assert.equal(opening.kind, 'title');
    assert.deepEqual(opening.bullets, []);
    assert.deepEqual(opening.body_blocks.map((block) => block.asset_ref), ['A003', 'A004']);
    assert.deepEqual(closing.visual.trace_refs, ['SL001']);
    assert.equal(closing.bullets, undefined);
    assert.match(fs.readFileSync(path.join(output, 'scenes.yaml'), 'utf8'), /# Keep this scene comment/);
    const catalog = read(output, 'catalog.yaml');
    assert.equal(catalog.version, '1.0.7');
    assert.deepEqual(catalog.assets[0], read(root, 'catalog.yaml').assets[0]);
    assert.deepEqual(catalog.assets[1].deck_picture, {
      uri: 'lantern.{language}.svg', alt: 'A lantern', caption: 'The lantern lit',
    });
    assert.deepEqual(catalog.assets[3].deck_picture, { uri: 'second.svg' });
    const english = read(output, 'english.yaml');
    const polish = read(output, 'polish.yaml');
    assert.deepEqual(english.script.scenes, read(root, 'english.yaml').script.scenes);
    assert.deepEqual(english.script.on_slide.map((entry) => entry.bullets), [['Keep this prose'], []]);
    assert.deepEqual(polish.script.on_slide.map((entry) => entry.bullets), [undefined, undefined]);
    assert.equal(polish.script.on_slide[0].title, 'Latarnia');
    const validation = spawnSync(process.execPath, [validator, output, '--json'], { encoding: 'utf8' });
    assert.equal(report(validation).summary.errors, 0);
    const updatedDigest = hashTree(output);
    assert.equal(report(run(output, '--output', path.join(root, 'unused'), '--json')).outcome, 'already-updated');
    assert.equal(hashTree(output), updatedDigest);
    assert.equal(hashTree(root), digest);
  });
}

test('requires a source release for undeclared models and skips a model on the current release', (context) => {
  const { root, output } = fixture(context);
  change(root, 'narrative.yaml', (value) => {
    delete value.planes.delivery.slides;
    delete value.schemaVersion;
  });
  const currentIndex = upgradeReleases.indexOf(currentRelease);
  assert.match(report(run(root, '--dry-run', '--json'), 2).issues[0].message, /--from/);
  assert.equal(report(run(root, '--from', upgradeReleases[currentIndex - 1], '--dry-run', '--json')).links.length, 1);
  change(root, 'narrative.yaml', (value) => { value.schemaVersion = currentRelease; });
  assert.equal(report(run(root, '--output', output, '--json')).outcome, 'already-updated');
  assert.equal(fs.existsSync(output), false);
  assert.equal(report(run(root, '--json')).outcome, 'already-updated');
  assert.equal(run(root, '--dry-run', '--output', output).status, 2);
  assert.match(run('--help').stdout, /--output/);
});

/** @type {[string, string, (value: any) => void, string, number][]} */
const refusals = [
  ['unknown row field', 'slides.yaml', (value) => { value.slides[0].key_message = 'Words'; }, 'key_message', 1],
  ['unknown envelope', 'slides.yaml', (value) => { value.presentation = { subtitle: 'Words' }; }, 'presentation.subtitle', 1],
  ['unsupported block', 'slides.yaml', (value) => { value.slides[1].body_blocks = [{ type: 'code', code: 'x' }]; }, 'body_blocks[0].type', 1],
  ['conflicting sources', 'scenes.yaml', (value) => { value.deck_projection = {}; }, 'deck_projection', 1],
  ['missing hook', 'slides.yaml', (value) => { value.slides[1].id = 'SL003'; }, 'slides[1].id', 1],
  ['duplicate hook', 'scenes.yaml', (value) => { value.scenes[1].slide_hooks.suggested_slides[0].id = 'SL001'; }, 'id', 1],
  ['unknown trace', 'slides.yaml', (value) => { value.slides[0].bullets = ['SL099']; }, 'bullets[0]', 1],
  ['unknown asset', 'slides.yaml', (value) => { value.slides[0].asset_refs = ['A099']; }, 'asset_refs[0]', 1],
  ['unsupported media', 'slides.yaml', (value) => { value.slides[1].visual.uri = 'video.mp4'; }, 'visual.uri', 1],
  ['unsafe pointer', 'narrative.yaml', (value) => { value.planes.delivery.slides = '../slides.yaml'; }, 'planes.delivery.slides', 2],
  ['exhausted IDs', 'catalog.yaml', (value) => { value.assets.push({ ...value.assets[0], id: 'A999' }); }, 'visual.uri', 1],
  ['failed validation', 'claims.yaml', (value) => { value.claims = 'wrong'; }, 'claims', 1],
];
for (const [label, file, mutate, field, status] of refusals) {
  test(`refuses ${label} and leaves both roots intact`, (context) => {
    const { root, output } = fixture(context);
    change(root, file, mutate);
    refusal(root, output, field, status);
  });
}

test('refuses symlinks, overlapping roots, and occupied destinations', (context) => {
  const { root, output } = fixture(context);
  fs.mkdirSync(output);
  fs.writeFileSync(path.join(output, 'keep'), 'occupied');
  const before = hashTree(output);
  assert.match(report(run(root, '--output', output, '--json'), 2).issues[0].message, /does not exist/);
  assert.equal(hashTree(output), before);
  assert.match(report(run(root, '--output', path.join(root, 'nested'), '--json'), 2).issues[0].message, /outside the source tree/);
  const link = path.join(root, 'outside');
  fs.symlinkSync(output, link, 'dir');
  assert.match(report(run(root, '--dry-run', '--json'), 2).issues[0].message, /regular files/);
});

test('publishes exactly one copy when two applies select the same destination', async (context) => {
  const { root, output, parent } = fixture(context);
  const apply = () => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cli, root, '--output', output, '--to', currentRelease], { stdio: 'ignore' });
    child.on('error', reject);
    child.on('exit', resolve);
  });
  assert.deepEqual((await Promise.all([apply(), apply()])).sort(), [0, 2]);
  assert.equal(read(output, 'narrative.yaml').planes.delivery.slides, undefined);
  assert.deepEqual(fs.readdirSync(parent).sort(), ['source', 'updated']);
});

test('plans from the staged copy when a scene is saved just before copying', (context) => {
  const { root, output } = fixture(context);
  const copy = fs.cpSync;
  context.mock.method(fs, 'cpSync', (source, target, options) => {
    if (source === root) {
      change(root, 'scenes.yaml', (value) => { value.scenes[0].title = 'Saved just now'; });
    }
    return copy(source, target, options);
  });
  const result = updateNarrative(root, { output });
  assert.equal(result.report.outcome, 'updated', JSON.stringify(result.report.issues));
  assert.equal(read(output, 'scenes.yaml').scenes[0].title, 'Saved just now');
  assert.equal(read(root, 'scenes.yaml').scenes[0].title, 'Saved just now');
});

test('keeps an empty destination created after staging and after the output check', (context) => {
  const { root, output, parent } = fixture(context);
  const copy = fs.cpSync;
  let staged = false;
  context.mock.method(fs, 'cpSync', (source, target, options) => {
    copy(source, target, options);
    staged ||= source === root;
  });
  const stat = fs.lstatSync;
  /** @type {import('node:fs').Stats | undefined} */
  let identity;
  context.mock.method(fs, 'lstatSync', (target, options) => {
    if (staged && target === output && !identity) {
      fs.mkdirSync(output);
      identity = stat(output);
      throw Object.assign(new Error('Output was absent at the check'), { code: 'ENOENT' });
    }
    return stat(target, options);
  });
  const result = updateNarrative(root, { output });
  assert.equal(result.status, 2);
  assert.equal(result.report.issues[0]?.path, 'output');
  assert.ok(identity);
  assert.equal(fs.lstatSync(output).ino, identity.ino);
  assert.deepEqual(fs.readdirSync(output), []);
  assert.deepEqual(fs.readdirSync(parent).sort(), ['source', 'updated']);
});

test('preserves CRLF and the bytes of untouched YAML lines', (context) => {
  const { root, output } = fixture(context);
  const manifest = path.join(root, 'narrative.yaml');
  const scenes = path.join(root, 'scenes.yaml');
  const script = path.join(root, 'english.yaml');
  const untouchedManifest = "name:   'A lantern'  # keep the spacing";
  const untouchedScenes = [
    "    title:   'SC001'  # keep the spacing",
    '    timebox: {min: 1,  target: 2, max: 3}',
    '    covers: { }  ',
    '# Keep this scene comment',
  ];
  fs.writeFileSync(manifest, fs.readFileSync(manifest, 'utf8')
    .replace('name: A lantern', untouchedManifest)
    .replace(/  delivery:\n[\s\S]+?(?=  assurance:)/u,
      "  delivery: {folder: ., slides: slides.yaml, script:  'english.yaml', scripts: [polish.yaml]}\n")
    .replaceAll('\n', '\r\n'));
  fs.writeFileSync(scenes, fs.readFileSync(scenes, 'utf8')
    .replace('    title: SC001', untouchedScenes[0])
    .replace(/    timebox:\n      min: 1\n      target: 2\n      max: 3/u, untouchedScenes[1])
    .replace('    covers: {}', untouchedScenes[2]).replaceAll('\n', '\r\n'));
  const untouchedScript = "  scenes: [{scene_id: 'SC001', spoken_text:  'Keep this note'}]";
  fs.writeFileSync(script, fs.readFileSync(script, 'utf8')
    .replace(/  scenes:\n    - scene_id: SC001\n      spoken_text: Keep this note/u, untouchedScript)
    .replace(/  on_slide:[\s\S]+$/u, "  on_slide: [{slide_ref: 'SL002', title:  'Follow the lantern', bullets: [Keep this prose]}]\n")
    .replaceAll('\n', '\r\n'));
  const result = updateNarrative(root, { output });
  assert.equal(result.report.outcome, 'updated', JSON.stringify(result.report.issues));
  const unchanged = { 'narrative.yaml': [untouchedManifest], 'scenes.yaml': untouchedScenes, 'english.yaml': [untouchedScript] };
  for (const [file, untouched] of Object.entries(unchanged)) {
    const text = fs.readFileSync(path.join(output, file), 'utf8');
    assert.doesNotMatch(text.replaceAll('\r\n', ''), /[\r\n]/u);
    for (const line of untouched) {
      assert.ok(text.split('\r\n').includes(line), JSON.stringify(line));
    }
  }
  assert.match(fs.readFileSync(path.join(output, 'english.yaml'), 'utf8'),
    /\{slide_ref: 'SL002', title:  'Follow the lantern', bullets: \[Keep this prose\]\}/u);
  assert.match(fs.readFileSync(path.join(output, 'narrative.yaml'), 'utf8'),
    /script:  'english.yaml', scripts: \[polish.yaml\]/u);
});

test('validates a newly planned asset catalog in both preview and apply', (context) => {
  const { root, output } = fixture(context);
  change(root, 'narrative.yaml', (value) => delete value.planes.knowledge.assets);
  change(root, 'scenes.yaml', (value) => {
    for (const scene of value.scenes) {
      delete scene.slide_hooks.suggested_slides[0].refs;
    }
  });
  fs.unlinkSync(path.join(root, 'catalog.yaml'));

  change(root, 'slides.yaml', (value) => { value.slides[1].visual.uri = '../lantern.svg'; });
  const blocked = report(run(root, '--dry-run', '--json'), 1);
  assert.ok(blocked.issues.some((issue) => issue.file === 'slides.yaml' && issue.path.endsWith('visual.uri')));
  assert.deepEqual(report(run(root, '--output', output, '--json'), 1).issues, blocked.issues);
  assert.equal(fs.existsSync(output), false);

  change(root, 'slides.yaml', (value) => { value.slides[1].visual.uri = 'lantern.{language}.svg'; });
  const digest = hashTree(root);
  const preview = report(run(root, '--dry-run', '--json'));
  assert.equal(preview.outcome, 'ready');
  assert.deepEqual(preview.files.created, ['knowledge/assets.yaml']);
  assert.equal(fs.existsSync(path.join(root, 'knowledge')), false);
  const applied = report(run(root, '--output', output, '--json'));
  assert.equal(applied.outcome, 'updated');
  assert.deepEqual(applied.files, preview.files);
  assert.deepEqual(applied.counts, preview.counts);
  assert.equal(read(output, 'narrative.yaml').planes.knowledge.assets, 'knowledge/assets.yaml');
  assert.deepEqual(read(output, 'knowledge/assets.yaml').assets.map((asset) => asset.deck_picture.uri),
    ['lantern.{language}.svg', 'first.svg', 'second.svg']);
  assert.equal(hashTree(root), digest);
});

test('preserves the value of an alias to a changed hook field', (context) => {
  const { root, output } = fixture(context);
  const scenes = path.join(root, 'scenes.yaml');
  const input = fs.readFileSync(scenes, 'utf8');
  fs.writeFileSync(scenes, input.replace('title: Old hook', 'title: &original Old hook').replace('title: SC002', 'title: *original'));
  assert.equal(report(run(root, '--output', output, '--json')).outcome, 'updated');
  assert.equal(read(output, 'scenes.yaml').scenes[1].title, 'Old hook');
});

test('lifts matching selectors in both scripts when the slide has no selectors of its own', (context) => {
  const { root, output } = fixture(context);
  change(root, 'slides.yaml', (value) => delete value.slides[0].bullets);
  change(root, 'english.yaml', (value) => { value.script.on_slide[0].bullets = ['SL001']; });
  assert.equal(report(run(root, '--output', output, '--json')).outcome, 'updated');
  assert.deepEqual(read(output, 'scenes.yaml').scenes[1].slide_hooks.suggested_slides[0].visual.trace_refs, ['SL001']);
  assert.equal(read(output, 'english.yaml').script.on_slide[0].bullets, undefined);
  assert.equal(read(output, 'polish.yaml').script.on_slide[1].bullets, undefined);
});

test('cleans the staging copy and destination after a publication write fails', (context) => {
  const { root, output, parent } = fixture(context);
  const original = hashTree(root);
  const copy = fs.copyFileSync;
  let temporary = '';
  context.mock.method(fs, 'copyFileSync', (source, target, flags) => {
    if (target === path.join(output, 'narrative.yaml')) {
      temporary = path.dirname(path.dirname(String(source)));
      assert.equal(fs.existsSync(path.join(output, 'scenes.yaml')), true);
      throw new Error('Simulated publication write failure');
    }
    return copy(source, target, flags);
  });
  const result = updateNarrative(root, { output });
  assert.equal(result.status, 2);
  assert.equal(result.report.issues.at(-1)?.message, 'Simulated publication write failure');
  assert.ok(temporary);
  assert.equal(fs.existsSync(temporary), false);
  assert.equal(hashTree(root), original);
  assert.deepEqual(fs.readdirSync(parent), ['source']);
});

test('rejects an empty output argument even when preview is also supplied', (context) => {
  const { root } = fixture(context);
  const result = report(run(root, '--dry-run', '--output', '', '--json'), 2);
  assert.equal(result.issues[0].path, 'arguments');
});

test('rejects staged validation errors and removes the failed copy', (context) => {
  const { root, output, parent } = fixture(context);
  const original = hashTree(root);
  const copy = fs.cpSync;
  let temporary = '';
  context.mock.method(fs, 'cpSync', (source, target, options) => {
    copy(source, target, options);
    temporary = path.dirname(String(target));
    change(target, 'claims.yaml', (value) => { value.claims = 'wrong'; });
  });
  const result = updateNarrative(root, { output });
  assert.equal(result.status, 1);
  assert.ok(result.report.issues.some((issue) => issue.file === 'claims.yaml' && issue.path === '/claims'));
  assert.equal(result.report.outcome, 'blocked');
  assert.ok(temporary);
  assert.equal(fs.existsSync(temporary), false);
  assert.equal(hashTree(root), original);
  assert.deepEqual(fs.readdirSync(parent), ['source']);
});

for (const [index, to] of upgradeReleases.slice(1).entries()) {
  const from = upgradeReleases[index];
  test(`advances only the declaration from ${from} to ${to} and leaves ${to} untouched`, () => {
    const link = releaseLinks.get(to);
    assert.ok(link);
    assert.equal(link(from), to);
    assert.equal(link(to), to);
  });
}

test('updates a declared Wave 3 graph fixture through the final additive link', (context) => {
  const { root, output } = fixture(context, true);
  const previous = upgradeReleases[upgradeReleases.indexOf(currentRelease) - 1];
  change(root, 'narrative.yaml', (value) => {
    value.schemaVersion = previous;
    delete value.planes.delivery.slides;
  });
  change(root, 'scenes.yaml', (value) => {
    value.scenes[0].viewpoint = { mode: 'external' };
  });
  const original = hashTree(root);
  const result = updateNarrative(root, { output });
  assert.equal(result.status, 0, JSON.stringify(result.report));
  assert.deepEqual(result.report.links.map(({ from, to, changed }) => ({ from, to, changed })), [
    { from: previous, to: currentRelease, changed: ['narrative.yaml'] },
  ]);
  assert.equal(read(output, 'narrative.yaml').schemaVersion, currentRelease);
  assert.deepEqual(read(output, 'scenes.yaml'), read(root, 'scenes.yaml'));
  assert.equal(hashTree(root), original);
});

test('resumes at each declared release and changes only the root release on additive links', (context) => {
  const { root, parent } = fixture(context);
  change(root, 'narrative.yaml', (value) => delete value.planes.delivery.slides);
  const manifestPath = path.join(root, 'narrative.yaml');
  const authored = fs.readFileSync(manifestPath, 'utf8');
  const scenes = fs.readFileSync(path.join(root, 'scenes.yaml'));
  const currentReleases = upgradeReleases.slice(0, upgradeReleases.indexOf(currentRelease) + 1);
  const releases = ['1.7.8', ...currentReleases.slice(1)];
  for (const [index, release] of releases.entries()) {
    const output = path.join(parent, `from-${release}`);
    const original = authored.replace('schemaVersion: 1.7.8', `schemaVersion: "${release}" # Suite release`)
      .replace('name: A lantern', 'name: "A lantern"  # Keep original spacing')
      .replaceAll('\n', '\r\n');
    fs.writeFileSync(manifestPath, original);
    const before = hashTree(root);
    const preview = updateNarrative(root);
    const applied = updateNarrative(root, { output });
    assert.equal(applied.status, 0, JSON.stringify(applied.report));
    assert.equal(applied.report.from, release);
    assert.equal(applied.report.to, currentRelease);
    assert.deepEqual(applied.report.links, preview.report.links);
    assert.deepEqual(applied.report.links.map(({ to }) => to), releases.slice(index + 1));
    for (const { changed, created } of applied.report.links) {
      assert.deepEqual(changed, ['narrative.yaml']);
      assert.deepEqual(created, []);
    }
    assert.equal(hashTree(root), before);
    if (release === currentRelease) {
      assert.equal(applied.report.outcome, 'already-updated');
      assert.equal(fs.existsSync(output), false);
    } else {
      assert.equal(applied.report.outcome, 'updated');
      assert.deepEqual(fs.readFileSync(path.join(output, 'scenes.yaml')), scenes);
      assert.equal(fs.readFileSync(path.join(output, 'narrative.yaml'), 'utf8'),
        original.replace(`schemaVersion: "${release}"`, `schemaVersion: "${currentRelease}"`));
    }
  }
});

test('refuses malformed, conflicting and unsupported schema declarations without publishing', (context) => {
  const { root, output } = fixture(context);
  assert.match(report(run(root, '--from', '1.8.7', '--output', output, '--json'), 2).issues[0].message, /must match/);
  change(root, 'narrative.yaml', (value) => { value.schemaVersion = null; });
  assert.equal(report(run(root, '--output', output, '--json'), 2).issues[0].path, 'schemaVersion');
  change(root, 'narrative.yaml', (value) => { value.schemaVersion = '9.9.9'; });
  const unsupported = report(run(root, '--output', output, '--json'), 1);
  assert.deepEqual(unsupported.links, []);
  assert.match(unsupported.issues[0].message, /Supported source releases/);
  assert.equal(fs.existsSync(output), false);
});

const previousRelease = upgradeReleases[upgradeReleases.indexOf(currentRelease) - 1];

test(`updates only the declaration from ${previousRelease} to ${currentRelease}`, (context) => {
  const { root, output, parent } = fixture(context);
  change(root, 'narrative.yaml', (value) => {
    delete value.planes.delivery.slides;
    value.schemaVersion = previousRelease;
  });
  const inputDigest = hashTree(root);
  assert.equal(spawnSync(process.execPath, [validator, root], { encoding: 'utf8' }).status, 0);

  const preview = report(run(root, '--from', previousRelease, '--dry-run', '--json'));
  assert.equal(preview.outcome, 'ready');
  assert.deepEqual(preview.links, [
    { from: previousRelease, to: currentRelease, changed: ['narrative.yaml'], created: [] },
  ]);
  assert.equal(hashTree(root), inputDigest);
  assert.equal(fs.existsSync(output), false);

  const applied = report(run(root, '--from', previousRelease, '--output', output, '--json'));
  assert.equal(applied.outcome, 'updated');
  assert.deepEqual(applied.links, preview.links);
  assert.equal(hashTree(root), inputDigest);
  const entries = fs.readdirSync(root).sort();
  assert.deepEqual(fs.readdirSync(output).sort(), entries);
  for (const file of entries) {
    const original = fs.readFileSync(path.join(root, file));
    const expected = file === 'narrative.yaml'
      ? Buffer.from(original.toString('utf8').replace(`schemaVersion: ${previousRelease}\n`, `schemaVersion: ${currentRelease}\n`))
      : original;
    assert.deepEqual(fs.readFileSync(path.join(output, file)), expected, file);
  }

  const outputDigest = hashTree(output);
  const repeatOutput = path.join(parent, 'repeat');
  const repeated = report(run(output, '--output', repeatOutput, '--json'));
  assert.equal(repeated.outcome, 'already-updated');
  assert.deepEqual(repeated.links, []);
  assert.equal(fs.existsSync(repeatOutput), false);
  assert.equal(hashTree(output), outputDigest);
  assert.equal(hashTree(root), inputDigest);
});

test('includes 1.8.13, 1.8.14 and 1.8.15 in order and upgrades from 1.8.14 to 1.8.15', (context) => {
  assert.ok(releaseLinks.has('1.8.14'), 'Missing Narrative schema upgrade from 1.8.13 to 1.8.14');
  assert.ok(releaseLinks.has('1.8.15'), 'Missing Narrative schema upgrade from 1.8.14 to 1.8.15');
  const index1813 = upgradeReleases.indexOf('1.8.13');
  const index1814 = upgradeReleases.indexOf('1.8.14');
  const index1815 = upgradeReleases.indexOf('1.8.15');
  assert.ok(index1813 >= 0, 'Expected 1.8.13 in upgradeReleases');
  assert.equal(index1814, index1813 + 1, 'Expected 1.8.14 immediately after 1.8.13 in upgradeReleases');
  assert.equal(index1815, index1814 + 1, 'Expected 1.8.15 immediately after 1.8.14 in upgradeReleases');

  const { root, output, parent } = fixture(context);
  change(root, 'narrative.yaml', (value) => {
    delete value.planes.delivery.slides;
    value.schemaVersion = '1.8.14';
  });
  const inputDigest = hashTree(root);

  const preview = report(run(root, '--from', '1.8.14', '--dry-run', '--json'));
  assert.equal(preview.outcome, 'ready');
  assert.equal(preview.from, '1.8.14');
  assert.equal(preview.to, '1.8.15');
  assert.deepEqual(preview.links, [
    { from: '1.8.14', to: '1.8.15', changed: ['narrative.yaml'], created: [] },
  ]);
  assert.equal(hashTree(root), inputDigest);
  assert.equal(fs.existsSync(output), false);

  const applied = report(run(root, '--from', '1.8.14', '--output', output, '--json'));
  assert.equal(applied.outcome, 'updated');
  assert.deepEqual(applied.links, preview.links);
  assert.equal(read(output, 'narrative.yaml').schemaVersion, '1.8.15');
  assert.equal(hashTree(root), inputDigest);

  const repeatOutput = path.join(parent, 'repeat-1.8.14-to-1.8.15');
  const repeated = report(run(output, '--from', '1.8.15', '--output', repeatOutput, '--json'));
  assert.equal(repeated.outcome, 'already-updated');
  assert.deepEqual(repeated.links, []);
  assert.equal(fs.existsSync(repeatOutput), false);
});

test('advances synthetic 1.8.10 through 1.8.14 copies via CLI with --from, stays idempotent on repeat, and refuses a 1.8.16 future pin', (context) => {
  const [major, minor, patch] = currentRelease.split('.').map(Number);
  const nextPatch = `${major}.${minor}.${patch + 1}`;
  assert.equal(nextPatch, '1.8.16');
  for (const sourceRelease of ['1.8.10', '1.8.11', '1.8.12', '1.8.13', '1.8.14']) {
    const { root, output, parent } = fixture(context);
    change(root, 'narrative.yaml', (value) => {
      delete value.planes.delivery.slides;
      value.schemaVersion = sourceRelease;
    });
    const before = hashTree(root);

    const preview = report(run(root, '--from', sourceRelease, '--dry-run', '--json'));
    assert.equal(preview.outcome, 'ready');
    assert.equal(preview.from, sourceRelease);
    assert.equal(preview.to, currentRelease);
    assert.equal(hashTree(root), before);
    assert.equal(fs.existsSync(output), false);

    const applied = report(run(root, '--from', sourceRelease, '--output', output, '--json'));
    assert.equal(applied.outcome, 'updated');
    assert.equal(applied.from, sourceRelease);
    assert.equal(applied.to, currentRelease);
    assert.deepEqual(applied.links, preview.links);
    assert.equal(hashTree(root), before);
    assert.equal(read(output, 'narrative.yaml').schemaVersion, currentRelease);
    assert.equal(read(output, 'narrative.yaml').version, '1.7.4');
    assert.deepEqual(fs.readFileSync(path.join(output, 'scenes.yaml')), fs.readFileSync(path.join(root, 'scenes.yaml')));

    const secondOutput = path.join(parent, `repeat-${sourceRelease}`);
    const repeated = report(run(output, '--from', currentRelease, '--output', secondOutput, '--json'));
    assert.equal(repeated.outcome, 'already-updated');
    assert.deepEqual(repeated.links, []);
    assert.equal(fs.existsSync(secondOutput), false);
  }

  const { root, output } = fixture(context);
  change(root, 'narrative.yaml', (value) => {
    delete value.planes.delivery.slides;
    value.schemaVersion = nextPatch;
  });
  const futureDigest = hashTree(root);
  const futurePreview = report(run(root, '--from', nextPatch, '--dry-run', '--json'), 1);
  assert.equal(futurePreview.outcome, 'blocked');
  assert.deepEqual(futurePreview.links, []);
  assert.equal(fs.existsSync(output), false);
  assert.equal(hashTree(root), futureDigest);
  const futureApplied = report(run(root, '--from', nextPatch, '--output', output, '--json'), 1);
  assert.equal(futureApplied.outcome, 'blocked');
  assert.deepEqual(futureApplied.links, []);
  assert.equal(fs.existsSync(output), false);
  assert.equal(hashTree(root), futureDigest);
});

test('rejects an installed metamodel declaring the wrong suite identity or version', (context) => {
  const defaultSchemas = resolveDefaultSchemasDir();
  const cases = [
    { label: 'wrong version', mutate: (doc) => { doc['x-gdsm'].version = '1.8.11'; } },
    { label: 'wrong suite_name', mutate: (doc) => { doc['x-gdsm'].suite_name = 'blueprint'; } },
    { label: 'wrong $id', mutate: (doc) => { doc.$id = 'urn:blueprint:metamodel:1.0.0'; } },
  ];
  for (const { label, mutate } of cases) {
    const { root, output, parent } = fixture(context);
    change(root, 'narrative.yaml', (value) => {
      delete value.planes.delivery.slides;
      value.schemaVersion = '1.8.11';
    });
    const wrongSchemas = path.join(parent, `schemas-${label.replaceAll(' ', '-')}`);
    fs.cpSync(defaultSchemas, wrongSchemas, { recursive: true });
    change(wrongSchemas, 'narrative.metamodel.schema.yaml', mutate);

    const before = hashTree(root);
    const preview = updateNarrative(root, { from: '1.8.11', schemas: wrongSchemas });
    assert.equal(preview.status, 2, label);
    assert.equal(preview.report.outcome, 'error', label);
    assert.match(preview.report.issues[0]?.message ?? '', /installed Narrative schema suite/u, label);

    const applied = updateNarrative(root, { output, from: '1.8.11', schemas: wrongSchemas });
    assert.equal(applied.status, 2, label);
    assert.equal(applied.report.outcome, 'error', label);
    assert.equal(fs.existsSync(output), false, label);
    assert.equal(hashTree(root), before, label);
  }
});

test('guides unpinned legacy manifests toward pinning or --from and refuses unpinned 1.9.0 manifests without planes', (context) => {
  const { root } = fixture(context);
  change(root, 'narrative.yaml', (value) => {
    delete value.schemaVersion;
    delete value.planes.delivery.slides;
  });

  const withoutFrom = report(run(root, '--dry-run', '--json'), 2);
  assert.match(withoutFrom.issues[0]?.message ?? '', /Supply --from/u);
  assert.match(withoutFrom.issues[0]?.message ?? '', /Write schemaVersion: "1\.8\.15"/u);

  const withFrom = run(root, '--from', '1.8.14', '--dry-run', '--json');
  assert.equal(withFrom.status, 0, withFrom.stderr);
  assert.equal(withFrom.stderr, '');

  change(root, 'narrative.yaml', (value) => {
    delete value.planes;
  });
  const unpinned190 = report(run(root, '--from', '1.8.15', '--dry-run', '--json'), 2);
  assert.equal(
    unpinned190.issues[0]?.message,
    'narrative.yaml has no schemaVersion, and its files follow release 1.9.0. Write schemaVersion: "1.9.0".',
  );
});

import './migrate-190.suite.mjs';
