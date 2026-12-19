// @ts-check
// Conformance tests for the picture contract: primary pictures, moodboards with scopes and pins,
// visual reference sources and credit, displayed picture dimensions, and the cover local-copy
// preflight.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import YAML from 'yaml';
import { schemaVersionFinding } from './core/suite-releases.mjs';
import { loadNarrativeSchemaRegistry, resolveDefaultSchemasDir, validateNarrative } from './index.mjs';
import { extractNarrativeOccurrences } from './core/occurrences.mjs';
import { readNarrativeSource } from './core/reader.mjs';
import {
  collectPinnedPictures,
  describePictureSource,
  indexMoodboardPins,
  moodboardPinKind,
  selectMoodboards,
} from './core/picture-contract.mjs';
import { readPictureDimensions } from './core/picture-dimensions.mjs';

const VALIDATOR_DIR = path.dirname(fileURLToPath(import.meta.url));
const SCHEMAS_DIR = resolveDefaultSchemasDir(VALIDATOR_DIR);
const EXAMPLES_DIR = path.resolve(
  SCHEMAS_DIR,
  path.basename(SCHEMAS_DIR) === 'schema' ? '../examples' : '../../examples',
);

/**
 * @param {Buffer} buffer
 * @returns {number}
 */
function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    let value = (crc ^ byte) & 0xff;
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    crc = (crc >>> 8) ^ value;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * @param {string} type
 * @param {Buffer} data
 */
function pngChunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

/**
 * @param {number} width
 * @param {number} height
 */
function png(width, height) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  const raw = Buffer.alloc((width * 3 + 1) * height, 0x80);
  for (let row = 0; row < height; row += 1) {
    raw[row * (width * 3 + 1)] = 0;
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', header),
    pngChunk('IDAT', zlib.deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

/**
 * A baseline JPEG header with an Exif orientation and a start-of-frame segment.
 *
 * @param {number} width
 * @param {number} height
 * @param {number} orientation
 */
function jpeg(width, height, orientation) {
  const tiff = Buffer.from([
    0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08,
    0x00, 0x01,
    0x01, 0x12, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01, 0x00, orientation, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00,
  ]);
  const exifPayload = Buffer.concat([Buffer.from('Exif\0\0', 'binary'), tiff]);
  const app1Length = Buffer.alloc(2);
  app1Length.writeUInt16BE(exifPayload.length + 2);
  const sof = Buffer.from([0xff, 0xc0, 0x00, 0x11, 0x08, height >> 8, height & 0xff, width >> 8, width & 0xff, 0x03,
    0x01, 0x11, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01]);
  return Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe1]), app1Length, exifPayload, sof, Buffer.from([0xff, 0xd9])]);
}

/**
 * @param {string} root
 * @param {string} relPath
 * @param {string | Buffer} content
 */
function put(root, relPath, content) {
  const full = path.join(root, relPath);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content);
}

/**
 * Build the positive picture-contract model in a temporary directory.
 *
 * @param {import('node:test').TestContext} context
 */
function createPictureFixture(context) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'narrative-pictures-'));
  context.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  put(dir, 'narrative.yaml', YAML.stringify({
    version: '1.0.0',
    id: 'N001',
    name: 'Picture Contract Fixture',
    planes: {
      intent: { folder: 'intent', intent: 'intent/intent.yaml' },
      knowledge: {
        folder: 'knowledge',
        concepts: 'knowledge/concepts.yaml',
        claims: 'knowledge/claims.yaml',
        evidence: 'knowledge/evidence.yaml',
        assets: 'knowledge/assets.yaml',
        storyworld: 'knowledge/storyworld.yaml',
      },
      orchestration: { folder: 'orchestration', scenes: 'orchestration/scenes.yaml' },
      delivery: { folder: 'delivery', variants: 'delivery/variants.yaml', script: 'delivery/script.en-US.yaml' },
      assurance: { folder: 'assurance', qa: 'assurance/qa.yaml' },
    },
  }));
  put(dir, 'intent/intent.yaml', YAML.stringify({
    version: '1.0.0',
    topic_statement: 'A keeper and a lens at the harbour.',
    audience: { level: 'intermediate' },
    constraints: { format: 'lecture', duration_minutes: 5, language: 'en-US' },
    north_star: { statement: 'Pictures set the look of the telling.' },
    goals: [{ id: 'G001', statement: 'Recognise the keeper and the places of the story.', priority: 'must' }],
  }));
  put(dir, 'knowledge/concepts.yaml', YAML.stringify({
    version: '1.0.0',
    concepts: [{ id: 'C001', term: 'Lens', definition: 'The lighthouse lens the keeper protects.' }],
  }));
  put(dir, 'knowledge/claims.yaml', YAML.stringify({
    version: '1.0.0',
    claims: [{ id: 'CLM001', title: 'The lens keeps ships off the cliff.', strength: 'moderate', supports_goals: ['G001'], key_terms: ['C001'], evidence_refs: ['E001'] }],
  }));
  put(dir, 'knowledge/evidence.yaml', YAML.stringify({
    version: '1.0.0',
    evidence: [{ id: 'E001', title: 'Harbour log', kind: 'benchmark', citation: 'Synthetic harbour log', backs_claims: ['CLM001'] }],
  }));
  put(dir, 'knowledge/assets.yaml', YAML.stringify({
    version: '1.0.0',
    assets: [
      { id: 'A001', title: 'Harbour at dusk', kind: 'example', illustrates: { concepts: ['C001'] }, media: { source: { file: 'media/harbour.png' }, alt: 'The harbour at dusk' } },
      { id: 'A002', title: 'Keeper notes', kind: 'example', illustrates: {}, media: { source: { file: 'media/notes.txt' }, alt: 'Notes' } },
      { id: 'A011', title: 'Mira study', kind: 'visual_reference', illustrates: {}, media: { source: { file: 'media/mira.png' }, alt: 'Mira in profile', credit: { author: 'A. Example', licence: 'CC BY 4.0', origin: 'external', origin_uri: 'https://example.org/pictures/mira.png' } } },
      { id: 'A012', title: 'Lens study', kind: 'visual_reference', illustrates: {}, media: { source: { file: 'media/lens.png' }, alt: 'The brass lens', credit: { author: 'Fixture author', licence: 'CC0 1.0', origin: 'original' } } },
      { id: 'A013', title: 'Cliff reference', kind: 'visual_reference', illustrates: {}, media: { source: { uri: 'https://example.org/pictures/cliff.jpg' }, alt: 'A cliff above a grey sea', credit: { author: 'unknown', licence: 'unknown', origin: 'external' } } },
      { id: 'A014', title: 'Harbour swatch', kind: 'visual_reference', illustrates: {}, media: { source: { file: 'media/harbour.png' }, alt: 'Muted harbour colours', credit: { author: 'Fixture author', licence: 'CC0 1.0', origin: 'original' } } },
    ],
    moodboards: [
      { id: 'MBD001', name: 'Harbour palette', entries: [{ asset_ref: 'A011', pin_to: ['CHR001', 'EVT001'] }, { asset_ref: 'A014', pin_to: ['LOC001'] }] },
      { id: 'MBD002', name: 'Cliff sequence', scope: { scene_refs: ['SC002', 'SC003'] }, entries: [{ asset_ref: 'A013', pin_to: ['LOC002', 'SC003'] }] },
      { id: 'MBD003', name: 'English talk', scope: { variant_ref: 'DLV001' }, entries: [{ asset_ref: 'A012', pin_to: ['OBJ001'] }] },
      { id: 'MBD004', name: 'Silent film', scope: { film_variant_ref: 'DLV002' }, entries: [{ asset_ref: 'A011' }] },
    ],
  }));
  put(dir, 'knowledge/storyworld.yaml', YAML.stringify({
    version: '1.0.0',
    characters: [{ id: 'CHR001', name: 'Mira', summary: 'The lighthouse keeper.', portrait_asset: 'A011', appearances: [{ scene: 'SC001', presence: 'on_screen' }, { scene: 'SC003', presence: 'on_screen' }] }],
    story_objects: [{ id: 'OBJ001', name: 'Lens', summary: 'The lighthouse lens.', picture_asset: 'A012', initial_holder: 'CHR001' }],
    locations: [{ id: 'LOC001', name: 'Harbour', picture_asset: 'A014' }, { id: 'LOC002', name: 'Cliff', picture_asset: 'A013' }],
    story_events: [{ id: 'EVT001', title: 'Mira lights the lamp', summary: 'Mira lights the lamp at dusk.', occurs_in: 'SC001', location_ref: 'LOC001' }],
  }));
  put(dir, 'orchestration/scenes.yaml', YAML.stringify({
    version: '1.0.0',
    narrative_arc: 'problem_solution',
    scenes: [
      { id: 'SC001', title: 'Dusk at the harbour', role: 'hook', timebox: { target: 1 }, supports_goals: ['G001'], covers: { concepts: ['C001'], claims: ['CLM001'] }, cover_asset: 'A001' },
      { id: 'SC002', title: 'The storm', role: 'setup', timebox: { target: 1 }, covers: {} },
      { id: 'SC003', title: 'The cliff', role: 'close', timebox: { target: 1 }, covers: {} },
    ],
  }));
  put(dir, 'delivery/variants.yaml', YAML.stringify({
    version: '1.0.0',
    variants: [
      { id: 'DLV001', name: 'English talk', language: 'en-US', scene_selection: { scene_ids: ['SC001', 'SC002', 'SC003'] } },
      { id: 'DLV002', name: 'Silent film', language: 'en-US', scene_selection: { scene_ids: ['SC001', 'SC002', 'SC003'] }, film: { voice: { source: 'none' } } },
    ],
  }));
  put(dir, 'delivery/script.en-US.yaml', YAML.stringify({ version: '1.0.0', generation: { status: 'draft' }, voice: { language: 'en-US' }, script: { scenes: [] } }));
  put(dir, 'assurance/qa.yaml', YAML.stringify({
    version: '1.0.0',
    qa: [{ id: 'AQ001', question: 'Who keeps the lens?', category: 'clarification', relevant_scenes: ['SC001'], short_answer: 'Mira.' }],
  }));
  put(dir, 'media/mira.png', png(2, 3));
  put(dir, 'media/lens.png', png(3, 3));
  put(dir, 'media/harbour.png', png(4, 3));
  put(dir, 'media/landscape.png', png(3, 2));
  put(dir, 'media/notes.txt', 'Keeper notes\n');
  return dir;
}

/**
 * @param {string} dir
 * @param {string} relPath
 * @param {(doc: any) => void} mutator
 */
function editYaml(dir, relPath, mutator) {
  const full = path.join(dir, relPath);
  const doc = YAML.parse(fs.readFileSync(full, 'utf8'));
  mutator(doc);
  fs.writeFileSync(full, YAML.stringify(doc), 'utf8');
}

/**
 * @param {string} dir
 * @returns {string[]}
 */
function verdict(dir) {
  const report = validateNarrative({ modelPath: dir, schemasPath: SCHEMAS_DIR });
  return report.findings.map((/** @type {any} */ f) => `${f.severity}:${f.code}@${f.file}#${f.path}`).sort();
}

const ASSETS = 'knowledge/assets.yaml';
const WORLD = 'knowledge/storyworld.yaml';
const SCENES = 'orchestration/scenes.yaml';

test('the picture fixture and selected examples validate without picture findings', (context) => {
  const dir = createPictureFixture(context);
  assert.deepEqual(verdict(dir), []);
  const { releaseVersion } = loadNarrativeSchemaRegistry(SCHEMAS_DIR);
  assert.ok(typeof releaseVersion === 'string', 'Loaded schema release');
  for (const example of ['poland-talk', 'little-red-riding-hood', 'lighthouse-fork-talk']) {
    const report = validateNarrative({ modelPath: path.join(EXAMPLES_DIR, example), schemasPath: SCHEMAS_DIR });
    assert.equal(report.valid, true, example);
    const manifest = YAML.parse(fs.readFileSync(path.join(EXAMPLES_DIR, example, 'narrative.yaml'), 'utf8'));
    const releaseFinding = schemaVersionFinding(manifest, 'narrative.yaml', releaseVersion);
    assert.deepEqual(report.findings, releaseFinding ? [releaseFinding] : []);
  }
});

test('primary picture bindings report missing refs, non-pictures, landscape portraits and unavailable bytes by field path', (context) => {
  const cases = /** @type {const} */ ([
    [WORLD, (/** @type {any} */ d) => { d.story_objects[0].picture_asset = 'A099'; }, ['error:missing_reference@knowledge/storyworld.yaml#story_objects[0].picture_asset']],
    [WORLD, (/** @type {any} */ d) => { d.locations[0].picture_asset = 'A002'; }, ['error:story_picture_asset_not_picture@knowledge/storyworld.yaml#locations[0].picture_asset']],
    [WORLD, (/** @type {any} */ d) => { d.characters[0].portrait_asset = 'A001'; }, ['error:portrait_picture_not_vertical@knowledge/storyworld.yaml#characters[0].portrait_asset']],
    [ASSETS, (/** @type {any} */ d) => { d.assets[2].media.source.file = 'media/landscape.png'; }, [
      'error:portrait_picture_not_vertical@knowledge/storyworld.yaml#characters[0].portrait_asset',
    ]],
    [ASSETS, (/** @type {any} */ d) => { d.assets[3].media.source.file = 'media/gone.png'; }, [
      'warning:story_picture_unavailable@knowledge/assets.yaml#moodboards[2].entries[0].asset_ref',
      'warning:story_picture_unavailable@knowledge/storyworld.yaml#story_objects[0].picture_asset',
    ]],
  ]);
  for (const [file, mutate, expected] of cases) {
    const dir = createPictureFixture(context);
    editYaml(dir, file, mutate);
    assert.deepEqual(verdict(dir), [...expected].sort());
  }
});

test('a preview link is legal at rest, its portrait size stays unverified, and selecting it as a cover needs a local copy', (context) => {
  const dir = createPictureFixture(context);
  editYaml(dir, WORLD, (d) => { d.characters[0].portrait_asset = 'A013'; });
  assert.deepEqual(verdict(dir), []);
  editYaml(dir, SCENES, (d) => { d.scenes[0].cover_asset = 'A013'; });
  assert.deepEqual(verdict(dir), ['error:picture_requires_local_copy@orchestration/scenes.yaml#scenes[0].cover_asset']);
  editYaml(dir, SCENES, (d) => { d.scenes[0].cover_asset = 'A002'; });
  assert.deepEqual(verdict(dir), ['error:cover_asset_not_picture@orchestration/scenes.yaml#scenes[0].cover_asset']);
});

test('moodboards reject two defaults, duplicate IDs, undeclared or malformed pins, a non-film film scope and a two-key scope', (context) => {
  const cases = /** @type {const} */ ([
    [(/** @type {any} */ d) => { delete d.moodboards[1].scope; }, ['error:schema_violation@knowledge/assets.yaml#/moodboards']],
    [(/** @type {any} */ d) => { d.moodboards[2].id = 'MBD001'; }, ['error:duplicate_id@knowledge/assets.yaml#moodboards[2].id']],
    [(/** @type {any} */ d) => { d.moodboards[0].entries[0].pin_to = ['CHR001', 'EVT099']; }, ['error:missing_reference@knowledge/assets.yaml#moodboards[0].entries[0].pin_to[1]']],
    [(/** @type {any} */ d) => { d.moodboards[0].entries[0].pin_to = ['XYZ001']; }, ['error:schema_violation@knowledge/assets.yaml#/moodboards/0/entries/0/pin_to/0']],
    [(/** @type {any} */ d) => { d.moodboards[3].scope.film_variant_ref = 'DLV001'; }, ['error:moodboard_scope_not_film@knowledge/assets.yaml#moodboards[3].scope.film_variant_ref']],
    [(/** @type {any} */ d) => { d.moodboards[1].scope.variant_ref = 'DLV001'; }, ['error:schema_violation@knowledge/assets.yaml#/moodboards/1/scope']],
    [(/** @type {any} */ d) => { d.moodboards[1].scope.scene_refs = ['SC009']; }, ['error:missing_reference@knowledge/assets.yaml#moodboards[1].scope.scene_refs[0]']],
    [(/** @type {any} */ d) => { d.moodboards[0].entries[1].asset_ref = 'A002'; }, ['error:story_picture_asset_not_picture@knowledge/assets.yaml#moodboards[0].entries[1].asset_ref']],
  ]);
  for (const [mutate, expected] of cases) {
    const dir = createPictureFixture(context);
    editYaml(dir, ASSETS, mutate);
    assert.deepEqual(verdict(dir), expected);
  }
});

test('visual reference sources and credit are structural: one source, HTTPS without credentials, origin address only for a local external copy', (context) => {
  /** @type {Array<(d: any) => void>} */
  const rejected = [
    (d) => { d.assets[4].media.source.file = 'media/cliff.png'; },
    (d) => { d.assets[4].media.source.uri = 'https://user:secret@example.org/cliff.jpg'; },
    (d) => { d.assets[4].media.source.uri = 'http://example.org/cliff.jpg'; },
    (d) => { delete d.assets[2].media.credit.origin_uri; },
    (d) => { d.assets[4].media.credit.origin_uri = 'https://example.org/cliff.jpg'; },
    (d) => { delete d.assets[2].media.credit; },
    (d) => { d.assets[2].media.alt = '   '; },
    (d) => { d.assets[2].media.source = { render: { project: 'p', target: 't', view: 'v', format: 'svg' } }; },
    (d) => { d.assets[0].media.source = { uri: 'https://example.org/harbour.png' }; },
  ];
  assert.deepEqual(verdict(createPictureFixture(context)), []);
  for (const mutate of rejected) {
    const dir = createPictureFixture(context);
    editYaml(dir, ASSETS, mutate);
    assert.ok(verdict(dir).some((line) => line.startsWith('error:schema_violation@knowledge/assets.yaml#/assets/')));
  }
});

test('a script titles concepts, assets, moodboards and story objects, and a dangling or repeated title is an error', (context) => {
  const dir = createPictureFixture(context);
  editYaml(dir, 'narrative.yaml', (doc) => { doc.planes.delivery.scripts = ['delivery/script.pl-PL.yaml']; });
  const titles = [
    { target_ref: 'C001', title: 'Soczewka' },
    { target_ref: 'A011', title: 'Studium Miry' },
    { target_ref: 'MBD001', title: 'Paleta portu' },
    { target_ref: 'OBJ001', title: 'Soczewka latarni' },
    { target_ref: 'MBD009', title: 'Brak' },
    { target_ref: 'OBJ001', title: 'Druga' },
  ];
  put(dir, 'delivery/script.pl-PL.yaml', YAML.stringify({
    version: '1.0.0', generation: { status: 'draft' }, voice: { language: 'pl-PL' }, script: { record_titles: titles },
  }));
  assert.deepEqual(verdict(dir), [
    'error:missing_reference@delivery/script.pl-PL.yaml#script.record_titles[4].target_ref',
    'error:script_duplicate_record_title@delivery/script.pl-PL.yaml#script.record_titles[5].target_ref',
  ]);
  const refs = extractNarrativeOccurrences(readNarrativeSource(dir)).references
    .filter((ref) => ref.relationType === 'script_titles_record').map((ref) => ref.targetId);
  assert.deepEqual(refs, ['C001', 'A011', 'MBD001', 'OBJ001', 'MBD009', 'OBJ001']);
});

test('occurrences index boards, entries, pins, scopes and primary pictures with field paths', (context) => {
  const dir = createPictureFixture(context);
  const source = readNarrativeSource(dir);
  const occurrences = extractNarrativeOccurrences(source);
  const boards = occurrences.entityOccurrences.filter((/** @type {any} */ o) => o.entityType === 'moodboard').map((/** @type {any} */ o) => o.id);
  assert.deepEqual(boards, ['MBD001', 'MBD002', 'MBD003', 'MBD004']);
  const refs = occurrences.references
    .filter((/** @type {any} */ r) => /moodboard|portrait|picture_asset/u.test(r.relationType))
    .map((/** @type {any} */ r) => `${r.sourceId}-${r.relationType}->${r.targetId}@${r.location.path}`);
  assert.ok(refs.includes('CHR001-character_portrait_asset->A011@characters[0].portrait_asset'));
  assert.ok(refs.includes('OBJ001-story_object_picture_asset->A012@story_objects[0].picture_asset'));
  assert.ok(refs.includes('LOC002-location_picture_asset->A013@locations[1].picture_asset'));
  assert.ok(refs.includes('MBD001-moodboard_entry_asset->A011@moodboards[0].entries[0].asset_ref'));
  assert.ok(refs.includes('MBD001-moodboard_pin->EVT001@moodboards[0].entries[0].pin_to[1]'));
  assert.ok(refs.includes('MBD002-moodboard_scope_scene->SC003@moodboards[1].scope.scene_refs[1]'));
  assert.ok(refs.includes('MBD003-moodboard_scope_variant->DLV001@moodboards[2].scope.variant_ref'));
  assert.ok(refs.includes('MBD004-moodboard_scope_film_variant->DLV002@moodboards[3].scope.film_variant_ref'));
  assert.ok(occurrences.references.filter((/** @type {any} */ r) => /moodboard|portrait|picture_asset/u.test(r.relationType)).every((/** @type {any} */ r) => r.resolved));
});

test('board selection puts the default first, keeps source order, and matches ordered scene runs across repeated visits', () => {
  const boards = [
    { id: 'MBD001', name: 'Default', entries: [{ asset_ref: 'A011', pin_to: ['CHR001'] }] },
    { id: 'MBD002', name: 'Cliff', scope: { scene_refs: ['SC002', 'SC003'] }, entries: [{ asset_ref: 'A013', pin_to: ['LOC002', 'CHR001'] }] },
    { id: 'MBD003', name: 'Talk', scope: { variant_ref: 'DLV001' }, entries: [{ asset_ref: 'A011', pin_to: ['CHR001'] }] },
    { id: 'MBD004', name: 'Film', scope: { film_variant_ref: 'DLV002' }, entries: [{ asset_ref: 'A012' }] },
  ];
  const visits = ['SC001', 'SC002', 'SC003', 'SC002', 'SC003'];
  const talk = selectMoodboards(boards, { variantId: 'DLV001', sceneVisits: visits });
  assert.deepEqual(talk.map((b) => `${b.id}:${b.matched_by}`), ['MBD001:default', 'MBD002:scenes', 'MBD003:variant']);
  assert.deepEqual(talk[1].span_starts, [1, 3]);
  const reversed = selectMoodboards(boards, { filmVariantId: 'DLV002', sceneVisits: ['SC003', 'SC002'] });
  assert.deepEqual(reversed.map((b) => b.id), ['MBD001', 'MBD004']);
  const pinned = collectPinnedPictures(talk);
  assert.deepEqual(pinned.find((p) => p.asset_ref === 'A011' && p.target === 'CHR001')?.board_ids, ['MBD001', 'MBD003']);
  assert.equal(pinned.filter((p) => p.asset_ref === 'A011' && p.target === 'CHR001').length, 1);
  const byTarget = indexMoodboardPins(boards);
  assert.deepEqual(byTarget.get('CHR001')?.map((p) => p.board_id), ['MBD001', 'MBD002', 'MBD003']);
  assert.equal(moodboardPinKind('EVT003'), 'story_event');
  assert.equal(moodboardPinKind('DLV001'), undefined);
});

test('source mode and credit are read without fetching', () => {
  assert.deepEqual(describePictureSource({ media: { source: { uri: 'https://example.org/a.jpg' }, credit: { author: 'unknown', licence: 'unknown', origin: 'external' } } }), {
    source_mode: 'link',
    location: 'https://example.org/a.jpg',
    preview_only: true,
    credit: { author: 'unknown', licence: 'unknown', origin: 'external' },
  });
  assert.equal(describePictureSource({ media: { source: { file: 'media/a.png' } } }).source_mode, 'file');
  assert.equal(describePictureSource({ media: { source: { render: { project: 'p' } } } }).source_mode, 'render');
  assert.equal(describePictureSource({}).source_mode, 'none');
});

test('displayed dimensions come from PNG, JPEG with Exif orientation, GIF, WebP and SVG bytes', () => {
  assert.deepEqual(readPictureDimensions(new Uint8Array(png(2, 3))), { width: 2, height: 3 });
  assert.deepEqual(readPictureDimensions(new Uint8Array(jpeg(40, 30, 1))), { width: 40, height: 30 });
  assert.deepEqual(readPictureDimensions(new Uint8Array(jpeg(40, 30, 6))), { width: 30, height: 40 });
  const gif = Buffer.from('GIF89a\x05\x00\x09\x00', 'binary');
  assert.deepEqual(readPictureDimensions(new Uint8Array(gif)), { width: 5, height: 9 });
  const webp = Buffer.alloc(30);
  webp.write('RIFF', 0, 'ascii');
  webp.write('WEBP', 8, 'ascii');
  webp.write('VP8X', 12, 'ascii');
  webp.writeUIntLE(99, 24, 3);
  webp.writeUIntLE(199, 27, 3);
  assert.deepEqual(readPictureDimensions(new Uint8Array(webp)), { width: 100, height: 200 });
  const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 30 60"></svg>');
  assert.deepEqual(readPictureDimensions(svg), { width: 30, height: 60 });
  assert.equal(readPictureDimensions(new TextEncoder().encode('not a picture')), null);
});

test('the shared picture modules stay browser-safe', () => {
  for (const name of ['picture-contract.mjs', 'picture-dimensions.mjs']) {
    const text = fs.readFileSync(path.join(VALIDATOR_DIR, 'core', name), 'utf8');
    assert.doesNotMatch(text, /from ['"](?:node:|@archally\/|tsx)/u, name);
    assert.doesNotMatch(text, /—/u, name);
  }
});
