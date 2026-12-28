// SPDX-License-Identifier: Apache-2.0
// @ts-check

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import { validateNarrative } from './core/baseline.mjs';
import { NARRATIVE_CURRENT_SUITE_RELEASE, schemaVersionFinding } from './core/suite-releases.mjs';
import { resolveDefaultSchemasDir } from './index.mjs';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const SCHEMAS_PATH = resolveDefaultSchemasDir(THIS_DIR);

/**
 * Build a self-contained Narrative story fixture with screenplay, script, and optional variants.
 * @param {string} root
 * @param {{
 *   schemaVersion: string;
 *   blocks: Record<string, unknown>[];
 *   scriptBlocks: Record<string, unknown>[];
 *   interactive?: Record<string, unknown>[];
 *   variants?: Record<string, unknown>[];
 * }} options
 */
function writeScreenplayModel(root, options) {
  /** @param {string} rel @param {unknown} doc */
  const writeYaml = (rel, doc) => {
    const target = path.join(root, rel);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, YAML.stringify(doc), 'utf8');
  };

  writeYaml('narrative.yaml', {
    version: '1.0.0',
    schemaVersion: options.schemaVersion,
    id: 'N001',
    name: 'Midnight Crossing',
    planes: {
      intent: { folder: 'intent', intent: 'intent/intent.yaml' },
      knowledge: { folder: 'knowledge', storyworld: 'knowledge/storyworld.yaml' },
      orchestration: {
        folder: 'orchestration',
        scenes: 'orchestration/scenes.yaml',
        screenplay: 'orchestration/screenplay.yaml',
      },
      delivery: {
        folder: 'delivery',
        script: 'delivery/script.yaml',
        ...(options.variants ? { variants: 'delivery/variants.yaml' } : {}),
      },
      assurance: { folder: 'assurance' },
    },
  });

  writeYaml('intent/intent.yaml', {
    version: '1.0.0',
    topic_statement: 'Nora crosses the station hall before the last train leaves.',
    audience: { level: 'beginner' },
    goals: [],
    constraints: { language: 'en-US', format: 'reading_outline' },
    north_star: { statement: 'The reader follows Nora through the hall.' },
  });

  writeYaml('knowledge/storyworld.yaml', {
    version: '1.0.0',
    locations: [{ id: 'LOC001', name: 'Station Hall' }],
    characters: [
      { id: 'CHR001', name: 'Nora', appearances: [{ scene: 'SC001', presence: 'on_screen' }] },
    ],
    story_events: [
      {
        id: 'EVT001',
        title: 'Nora checks the departure board',
        occurs_in: 'SC001',
        location_ref: 'LOC001',
        required_characters: ['CHR001'],
      },
    ],
  });

  writeYaml('orchestration/scenes.yaml', {
    version: '1.0.0',
    narrative_arc: 'journey',
    timing: 'untimed',
    scenes: [
      { id: 'SC001', title: 'Departure Hall', idea: 'Nora checks the board.', role: 'setup', covers: {} },
    ],
  });

  writeYaml('orchestration/screenplay.yaml', {
    version: '1.0.0',
    scenes: [
      {
        scene_ref: 'SC001',
        setting: { place: 'interior', location_ref: 'LOC001', time: 'night' },
        blocks: options.blocks,
      },
    ],
  });

  writeYaml('delivery/script.yaml', {
    version: '1.0.0',
    narrative_id: 'N001',
    generation: { status: 'draft' },
    voice: { language: 'en-US', tone: 'mixed' },
    script: {
      title: 'Midnight Crossing',
      scenes: [
        {
          scene_id: 'SC001',
          spoken_text: 'Nora enters the station hall.',
          ...(options.interactive ? { interactive: options.interactive } : {}),
        },
      ],
      screenplay: options.scriptBlocks,
    },
  });

  if (options.variants) {
    writeYaml('delivery/variants.yaml', { version: '1.0.0', variants: options.variants });
  }
}

test('accepts 1,300 screenplay blocks from SB001 through SB1300 in Narrative 1.8.14', (context) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nr-sb-1300-'));
  context.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const blocks = Array.from({ length: 1300 }, (_, index) => ({
    id: `SB${String(index + 1).padStart(3, '0')}`,
    kind: 'action',
  }));
  const scriptBlocks = blocks.map((block) => ({ block_ref: block.id, text: `Beat ${block.id}.` }));
  const schemaVersion = '1.8.14';
  writeScreenplayModel(dir, { schemaVersion, blocks, scriptBlocks });

  const report = validateNarrative({ modelPath: dir, schemasPath: SCHEMAS_PATH });
  assert.equal(report.valid, true, JSON.stringify(report.findings.slice(0, 5), null, 2));
  assert.equal(report.summary.errors, 0);
  const releaseFinding = schemaVersionFinding({ schemaVersion }, 'narrative.yaml', NARRATIVE_CURRENT_SUITE_RELEASE);
  assert.deepEqual(report.findings, releaseFinding ? [releaseFinding] : []);
  assert.equal(report.summary.warnings, releaseFinding ? 1 : 0);
});

test('refuses leading-zero four-digit SB ids and non-SB four-digit ids', (context) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nr-sb-leading-zero-'));
  context.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  writeScreenplayModel(dir, {
    schemaVersion: '1.8.14',
    blocks: [
      { id: 'SB0007', kind: 'action' },
      { id: 'SB0999', kind: 'action' },
    ],
    scriptBlocks: [
      { block_ref: 'SB0007', text: 'Leading zero seven.' },
      { block_ref: 'SB0999', text: 'Leading zero nine hundred ninety-nine.' },
    ],
  });

  const report = validateNarrative({ modelPath: dir, schemasPath: SCHEMAS_PATH });
  assert.equal(report.valid, false);
  const paths = report.findings
    .filter((finding) => finding.code === 'schema_violation')
    .map((finding) => `${finding.pointerLabel}:${finding.path}`);
  assert.ok(paths.includes('orchestration.screenplay:/scenes/0/blocks/0/id'));
  assert.ok(paths.includes('orchestration.screenplay:/scenes/0/blocks/1/id'));
  assert.ok(paths.includes('delivery.script:/script/screenplay/0/block_ref'));
  assert.ok(paths.includes('delivery.script:/script/screenplay/1/block_ref'));
});

test('reports missing SB500 and missing SB1400 in script wording and stage anchors instead of passing silently', (context) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nr-sb-missing-'));
  context.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  writeScreenplayModel(dir, {
    schemaVersion: '1.8.14',
    blocks: [{ id: 'SB001', kind: 'action' }],
    scriptBlocks: [
      { block_ref: 'SB001', text: 'Nora enters.' },
      { block_ref: 'SB500', text: 'Ghost three-digit block.' },
      { block_ref: 'SB1400', text: 'Ghost four-digit block.' },
    ],
    interactive: [
      { id: 'INT001', kind: 'collective_answer', prompt: 'Where is the train?', block_ref: 'SB1400' },
    ],
  });

  const report = validateNarrative({ modelPath: dir, schemasPath: SCHEMAS_PATH });
  assert.equal(report.findings.some((finding) => finding.code === 'schema_violation'), false);

  const orphanWarnings = report.findings.filter((finding) => finding.code === 'script_orphan_block_words');
  assert.ok(
    orphanWarnings.some((finding) => finding.message.includes('SB500')),
    `Expected script_orphan_block_words for SB500, got: ${JSON.stringify(report.findings)}`,
  );
  assert.ok(
    orphanWarnings.some((finding) => finding.message.includes('SB1400')),
    `Expected script_orphan_block_words for SB1400, got: ${JSON.stringify(report.findings)}`,
  );

  const missingAnchor = report.findings.filter((finding) => finding.code === 'stage_reference_unresolved');
  assert.ok(
    missingAnchor.some((finding) => finding.message.includes('SB1400')),
    `Expected stage_reference_unresolved for SB1400 interaction anchor, got: ${JSON.stringify(report.findings)}`,
  );
});

test('reports duplicate SB1200 replacement colliding with base block as an error', (context) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nr-sb-dup-'));
  context.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  writeScreenplayModel(dir, {
    schemaVersion: '1.8.14',
    blocks: [
      { id: 'SB1199', kind: 'action' },
      { id: 'SB1200', kind: 'action' },
    ],
    scriptBlocks: [
      { block_ref: 'SB1199', text: 'First beat.' },
      { block_ref: 'SB1200', text: 'Second beat.' },
    ],
    variants: [
      {
        id: 'DLV001',
        name: 'Collision Cut',
        language: 'en-US',
        scene_selection: {
          scene_ids: ['SC001'],
          block_edits: [
            {
              scene_ref: 'SC001',
              target_refs: ['SB1199'],
              operation: 'replace',
              blocks: [{ id: 'SB1200', kind: 'action' }],
            },
          ],
        },
      },
    ],
  });

  const report = validateNarrative({ modelPath: dir, schemasPath: SCHEMAS_PATH });
  assert.equal(report.valid, false);
  assert.equal(report.findings.some((finding) => finding.code === 'schema_violation'), false);
  assert.ok(
    report.findings.some(
      (finding) => finding.severity === 'error' && finding.code === 'block_edit_id_collision' && finding.message.includes('SB1200'),
    ),
    `Expected block_edit_id_collision for SB1200, got: ${JSON.stringify(report.findings)}`,
  );
});

test('refuses SB1000 in a model declaring 1.8.13 as release_feature_unsupported in strict and compat modes', (context) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nr-sb-1813-'));
  context.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  writeScreenplayModel(dir, {
    schemaVersion: '1.8.13',
    blocks: [
      { id: 'SB001', kind: 'action' },
      { id: 'SB1000', kind: 'action' },
    ],
    scriptBlocks: [
      { block_ref: 'SB001', text: 'Nora enters.' },
      { block_ref: 'SB1000', text: 'Nora stops at the gate.' },
    ],
    interactive: [
      { id: 'INT001', kind: 'collective_answer', prompt: 'Should she board?', block_ref: 'SB1000' },
    ],
    variants: [
      {
        id: 'DLV001',
        name: 'Late Cut',
        language: 'en-US',
        scene_selection: {
          scene_ids: ['SC001'],
          block_edits: [
            {
              scene_ref: 'SC001',
              target_refs: ['SB1000'],
              operation: 'replace',
              blocks: [{ id: 'SB1001', kind: 'action' }],
            },
          ],
        },
      },
    ],
  });

  for (const compat of [false, true]) {
    const report = validateNarrative({ modelPath: dir, schemasPath: SCHEMAS_PATH, compat });
    assert.equal(report.valid, false, `Expected 1.8.13 model with SB1000 to fail (compat=${compat})`);
    const releaseErrors = report.findings.filter(
      (finding) => finding.severity === 'error' && finding.code === 'release_feature_unsupported',
    );
    const locations = releaseErrors.map((finding) => `${finding.pointerLabel}:${finding.path}`);
    assert.ok(
      locations.includes('orchestration.screenplay:/scenes/0/blocks/1/id'),
      `Missing screenplay block release error (compat=${compat}): ${JSON.stringify(locations)}`,
    );
    assert.ok(
      locations.includes('delivery.script:/script/screenplay/1/block_ref'),
      `Missing script screenplay release error (compat=${compat}): ${JSON.stringify(locations)}`,
    );
    assert.ok(
      locations.includes('delivery.script:/script/scenes/0/interactive/0/block_ref'),
      `Missing script interactive release error (compat=${compat}): ${JSON.stringify(locations)}`,
    );
    assert.ok(
      locations.includes('delivery.variants:/variants/0/scene_selection/block_edits/0/target_refs/0'),
      `Missing variant target_refs release error (compat=${compat}): ${JSON.stringify(locations)}`,
    );
    assert.ok(
      locations.includes('delivery.variants:/variants/0/scene_selection/block_edits/0/blocks/0/id'),
      `Missing variant replacement block release error (compat=${compat}): ${JSON.stringify(locations)}`,
    );
  }
});

test('accepts SB1000 in variant replacements and stage interaction anchors under 1.8.14', (context) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nr-sb-variant-anchor-'));
  context.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  writeScreenplayModel(dir, {
    schemaVersion: '1.8.14',
    blocks: [
      { id: 'SB999', kind: 'action' },
      { id: 'SB1000', kind: 'action' },
      { id: 'SB1001', kind: 'action' },
    ],
    scriptBlocks: [
      { block_ref: 'SB999', text: 'Nora stops.' },
      { block_ref: 'SB1000', text: 'Nora looks up at the clock.' },
      { block_ref: 'SB1001', text: 'Nora checks her ticket.' },
      { block_ref: 'SB1002', text: 'Nora runs for platform four.' },
    ],
    interactive: [
      { id: 'INT001', kind: 'collective_answer', prompt: 'Which platform?', block_ref: 'SB1000' },
    ],
    variants: [
      {
        id: 'DLV001',
        name: 'Festival Cut',
        language: 'en-US',
        scene_selection: {
          scene_ids: ['SC001'],
          block_edits: [
            {
              scene_ref: 'SC001',
              target_refs: ['SB1001'],
              operation: 'replace',
              blocks: [{ id: 'SB1002', kind: 'action' }],
            },
          ],
        },
      },
    ],
  });

  const report = validateNarrative({ modelPath: dir, schemasPath: SCHEMAS_PATH });
  assert.equal(report.valid, true, JSON.stringify(report.findings, null, 2));
  assert.equal(report.summary.errors, 0);
});
