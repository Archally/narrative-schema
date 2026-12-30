// @ts-check
// SPDX-License-Identifier: FSL-1.1-Apache-2.0
// Conformance and regression suite for Narrative 1.8.x -> 1.9.0 migration.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import { resolveDefaultSchemasDir, validateNarrative } from '../validator/index.mjs';
import { compareNormalizedModels, loadNormalizedModel } from './compare-190.mjs';
import { updateNarrative } from './index.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CLI = fileURLToPath(new URL('./cli.mjs', import.meta.url));
const VALIDATOR_BUNDLE = JSON.parse(
  fs.readFileSync(path.join(HERE, '..', 'validator', 'contract-190.cases.json'), 'utf8'),
);
const MIGRATE_BUNDLE = JSON.parse(
  fs.readFileSync(path.join(HERE, 'migrate-190.cases.json'), 'utf8'),
);

/** @param {string} segment */
function decodePointerSegment(segment) {
  return segment.replace(/~1/g, '/').replace(/~0/g, '~');
}

/**
 * Apply RFC 6902 patch operations to a parsed YAML value.
 * @param {unknown} root
 * @param {Array<{ op: string, path: string, value?: unknown }>} ops
 */
function applyPatch(root, ops) {
  const doc = structuredClone(root);
  for (const op of ops) {
    const segments = op.path.slice(1).split('/').map(decodePointerSegment);
    const leaf = segments.pop();
    if (leaf === undefined) {
      throw new Error(`Unsupported root patch path: ${op.path}`);
    }
    /** @type {any} */
    let parent = doc;
    for (const seg of segments) {
      parent = Array.isArray(parent) ? parent[Number(seg)] : parent[seg];
    }
    if (op.op === 'add') {
      if (Array.isArray(parent)) {
        if (leaf === '-') {
          parent.push(structuredClone(op.value));
        } else {
          parent.splice(Number(leaf), 0, structuredClone(op.value));
        }
      } else {
        parent[leaf] = structuredClone(op.value);
      }
    } else if (op.op === 'replace') {
      if (Array.isArray(parent)) {
        parent[Number(leaf)] = structuredClone(op.value);
      } else {
        parent[leaf] = structuredClone(op.value);
      }
    } else if (op.op === 'remove') {
      if (Array.isArray(parent)) {
        parent.splice(Number(leaf), 1);
      } else {
        delete parent[leaf];
      }
    } else {
      throw new Error(`Unsupported patch op: ${op.op}`);
    }
  }
  return doc;
}

/** @param {string} dir @param {Record<string, string>} files */
function writeStoryFiles(dir, files) {
  fs.mkdirSync(dir, { recursive: true });
  for (const [relPath, text] of Object.entries(files)) {
    const full = path.join(dir, ...relPath.split('/'));
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, text, 'utf8');
  }
}

/** @param {string} root */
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

/** @param {string} root */
function listRelativeFiles(root) {
  /** @type {string[]} */
  const files = [];
  for (const entry of fs.readdirSync(root, { recursive: true }).map(String).sort()) {
    const target = path.join(root, entry);
    if (fs.lstatSync(target).isFile()) {
      files.push(entry.split(path.sep).join('/'));
    }
  }
  return files;
}

/** @param {any} testCase @param {string} dir */
function materializeCaseDir(testCase, dir) {
  const baseFiles = VALIDATOR_BUNDLE.stories[testCase.base];
  assert.ok(baseFiles, `Unknown base story: ${testCase.base}`);
  /** @type {Record<string, string>} */
  const files = { ...baseFiles };

  for (const [relPath, change] of Object.entries(testCase.files ?? {})) {
    if (change.delete) {
      delete files[relPath];
      continue;
    }
    if (change.rename) {
      const existing = files[relPath];
      delete files[relPath];
      files[change.rename] = existing;
      continue;
    }
    let text = files[relPath];
    if (change.copy) {
      text = VALIDATOR_BUNDLE.documents[change.copy];
      assert.ok(text !== undefined, `Unknown document copy: ${change.copy}`);
    }
    if (change.content !== undefined) {
      text = typeof change.content === 'string' ? change.content : YAML.stringify(change.content);
    }
    if (change.patch) {
      const parsed = YAML.parse(text);
      text = YAML.stringify(applyPatch(parsed, change.patch));
    }
    files[relPath] = text;
  }
  writeStoryFiles(dir, files);
}

/** @param {string} dir */
function makeTempParent(context, prefix = 'migrate-190-') {
  const parent = fs.mkdtempSync(path.join(fs.realpathSync(tmpdir()), prefix));
  context.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  return parent;
}

/** @param {string[]} args */
function runCli(...args) {
  return spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8' });
}

test('1.9.0 comparison: proves story-1.8.15 equals story-1.9.0 and detects semantic drift', (context) => {
  const parent = makeTempParent(context, 'compare-190-');
  const dir1815 = path.join(parent, 'story-1.8.15');
  const dir190 = path.join(parent, 'story-1.9.0');
  const dirSplit = path.join(parent, 'story-1.9.0-split');
  writeStoryFiles(dir1815, VALIDATOR_BUNDLE.stories['story-1.8.15']);
  writeStoryFiles(dir190, VALIDATOR_BUNDLE.stories['story-1.9.0']);
  writeStoryFiles(dirSplit, VALIDATOR_BUNDLE.stories['story-1.9.0-split']);

  const before = loadNormalizedModel(dir1815);
  const after = loadNormalizedModel(dir190);
  const afterSplit = loadNormalizedModel(dirSplit);

  assert.deepEqual(compareNormalizedModels(before, after), { equal: true, differences: [] });
  assert.deepEqual(compareNormalizedModels(before, afterSplit), { equal: true, differences: [] });

  // Hostile drift: mutate an appearance presence and verify comparison catches it.
  const drifted = structuredClone(after);
  drifted.scenes.SC001.appearances[0].presence = ['heard'];
  const driftResult = compareNormalizedModels(before, drifted);
  assert.equal(driftResult.equal, false);
  assert.ok(driftResult.differences.some((d) => d.includes('SC001')));

  // Hostile drift: non-empty oneSided after 1.9.0 migration must fail comparison.
  const withOneSided = structuredClone(after);
  withOneSided.links.oneSided.push({
    relation: 'claim_evidence',
    from: 'CLM001',
    to: 'E002',
    heldBy: 'evidence.backs_claims',
  });
  assert.equal(compareNormalizedModels(before, withOneSided).equal, false);

  // Accepted list order change: reversed assets order fails without acceptance, passes with acceptance.
  const reordered = structuredClone(after);
  reordered.documents.assets.assets.reverse();
  assert.equal(compareNormalizedModels(before, reordered).equal, false);
  assert.deepEqual(
    compareNormalizedModels(before, reordered, { orderChanges: [{ list: 'assets.assets' }] }),
    { equal: true, differences: [] },
  );
});

for (const testCase of MIGRATE_BUNDLE.cases) {
  test(`1.9.0 contract case: ${testCase.case}`, (context) => {
    const parent = makeTempParent(context, `case-${testCase.case}-`);
    const sourceDir = path.join(parent, 'source');
    const outputDir = path.join(parent, 'migrated');
    materializeCaseDir(testCase, sourceDir);
    const beforeHash = hashTree(sourceDir);

    const expect = testCase.expect ?? {};
    /** @type {string[]} */
    const extraArgs = [];
    if (expect.split_plan) {
      const planPath = path.join(parent, 'split-plan.yaml');
      fs.writeFileSync(planPath, YAML.stringify(expect.split_plan), 'utf8');
      extraArgs.push('--split-plan', planPath);
    }
    const rawOptions = Array.isArray(expect.options) ? expect.options : [];
    for (let i = 0; i < rawOptions.length; i += 1) {
      const flag = rawOptions[i];
      if (flag === '--split-plan') {
        i += 1;
        continue;
      }
      if (flag === '--accept-order' || flag === '--leave-out') {
        extraArgs.push(flag, rawOptions[i + 1]);
        i += 1;
      }
    }

    if (expect.refused) {
      const previewRes = runCli(sourceDir, '--to', '1.9.0', '--json', ...extraArgs);
      assert.equal(previewRes.status, 1, `${testCase.case} preview: ${previewRes.stdout}\n${previewRes.stderr}`);
      const previewReport = JSON.parse(previewRes.stdout);
      assert.equal(previewReport.outcome, 'blocked');
      const expectedMessage = testCase.case === 'refuse-model-that-does-not-validate'
        ? expect.message.replace('nr validate', 'validate')
        : expect.message;
      assert.deepEqual(previewReport.refusals, [{ ...expect.refused, message: expectedMessage }]);
      const textPreview = runCli(sourceDir, '--to', '1.9.0', ...extraArgs);
      assert.match(textPreview.stdout.split('\n')[0], new RegExp(expect.refused.code));

      // Apply mode must also refuse and leave no output directory.
      const applyRes = runCli(sourceDir, '--to', '1.9.0', '--output', outputDir, '--json', ...extraArgs);
      assert.equal(applyRes.status, 1, `${testCase.case} apply: ${applyRes.stdout}\n${applyRes.stderr}`);
      assert.deepEqual(JSON.parse(applyRes.stdout).refusals, previewReport.refusals);
      assert.equal(fs.existsSync(outputDir), false);
      assert.equal(hashTree(sourceDir), beforeHash);
      return;
    }

    // Positive migration case: preview first, then apply.
    const previewRes = runCli(sourceDir, '--to', '1.9.0', '--json', ...extraArgs);
    assert.equal(previewRes.status, 0, `${testCase.case} preview: ${previewRes.stdout}\n${previewRes.stderr}`);
    const previewReport = JSON.parse(previewRes.stdout);
    assert.equal(previewReport.outcome, 'ready');
    assert.equal(fs.existsSync(outputDir), false);
    assert.equal(hashTree(sourceDir), beforeHash);

    const applyRes = runCli(sourceDir, '--to', '1.9.0', '--output', outputDir, '--json', ...extraArgs);
    assert.equal(applyRes.status, 0, `${testCase.case} apply: ${applyRes.stdout}\n${applyRes.stderr}`);
    const applyReport = JSON.parse(applyRes.stdout);
    assert.equal(applyReport.outcome, 'updated');
    assert.equal(hashTree(sourceDir), beforeHash);

    // Migrated copy must pass 1.9.0 validation with zero errors.
    const validation = validateNarrative({ modelPath: outputDir, schemasPath: resolveDefaultSchemasDir() });
    assert.equal(validation.exit_code, 0, `1.9.0 validation failed: ${JSON.stringify(validation.findings)}`);

    // Semantic comparison before vs after.
    const beforeModel = loadNormalizedModel(sourceDir);
    const afterModel = loadNormalizedModel(outputDir);
    const eq = compareNormalizedModels(beforeModel, afterModel, {
      orderChanges: applyReport.order_changes ?? [],
    });
    assert.deepEqual(eq, { equal: true, differences: [] });

    if (expect.renamed) {
      assert.deepEqual(applyReport.renamed, expect.renamed);
    }
    if (expect.one_sided_links) {
      assert.deepEqual(applyReport.one_sided_links, expect.one_sided_links);
    }
    if (expect.link_order_changes) {
      assert.deepEqual(applyReport.link_order_changes, expect.link_order_changes);
    }
    if (expect.left_out) {
      assert.deepEqual(applyReport.left_out, expect.left_out);
      for (const leftOut of expect.left_out) {
        assert.equal(fs.existsSync(path.join(outputDir, ...leftOut.split('/'))), false);
      }
    }
    if (expect.order_changes) {
      assert.deepEqual(applyReport.order_changes, expect.order_changes);
    }
    if (expect.scripts) {
      assert.deepEqual(Object.keys(afterModel.documents.scripts).sort(), [...expect.scripts].sort());
    }
    if (expect.links) {
      for (const [key, expectedMap] of Object.entries(expect.links)) {
        assert.deepEqual(afterModel.links[key], expectedMap);
      }
    }
    if (expect.order_of) {
      for (const [listName, expectedIds] of Object.entries(expect.order_of)) {
        const [kind, listKey] = listName.split('.');
        const actualIds = (afterModel.documents[kind]?.[listKey] ?? []).map((item) => item.id);
        assert.deepEqual(actualIds, expectedIds);
      }
    }
    if (expect.record_overlays) {
      for (const [lang, expectedOverlays] of Object.entries(expect.record_overlays)) {
        assert.deepEqual(afterModel.documents.scripts[lang]?.script?.record_overlays, expectedOverlays);
      }
    }
    if (expect.result) {
      const expectedDir = path.join(parent, 'expected-result');
      writeStoryFiles(expectedDir, VALIDATOR_BUNDLE.stories[expect.result]);
      assert.deepEqual(listRelativeFiles(outputDir), listRelativeFiles(expectedDir));
      for (const rel of listRelativeFiles(expectedDir)) {
        assert.deepEqual(
          YAML.parse(fs.readFileSync(path.join(outputDir, ...rel.split('/')), 'utf8')),
          YAML.parse(fs.readFileSync(path.join(expectedDir, ...rel.split('/')), 'utf8')),
          `Document mismatch in ${rel}`,
        );
      }
    }
    if (expect.same_story_as) {
      const expectedDir = path.join(parent, 'expected-same');
      writeStoryFiles(expectedDir, VALIDATOR_BUNDLE.stories[expect.same_story_as]);
      const expectedModel = loadNormalizedModel(expectedDir);
      assert.deepEqual(compareNormalizedModels(afterModel, expectedModel), { equal: true, differences: [] });

      // Reversed-filename invariance: rename every added shard file in reverse lexical order and re-verify.
      const reversedDir = path.join(parent, 'reversed-shards');
      fs.cpSync(outputDir, reversedDir, { recursive: true });
      const shardFiles = listRelativeFiles(reversedDir).filter((f) => {
        const base = path.posix.basename(f);
        return (base.split('.').length >= 3 && !base.endsWith('.script.yaml'))
          || (base.endsWith('.script.yaml') && base.split('.').length >= 4);
      });
      assert.ok(shardFiles.length >= 2, 'Expected split copy to have added shard files');
      shardFiles.forEach((rel, idx) => {
        const dirName = path.posix.dirname(rel);
        const base = path.posix.basename(rel);
        const prefix = `z${String(99 - idx).padStart(2, '0')}`;
        const renamed = dirName === '.' ? `${prefix}-${base}` : `${dirName}/${prefix}-${base}`;
        fs.renameSync(path.join(reversedDir, ...rel.split('/')), path.join(reversedDir, ...renamed.split('/')));
      });
      const reversedValidation = validateNarrative({ modelPath: reversedDir, schemasPath: resolveDefaultSchemasDir() });
      assert.equal(reversedValidation.exit_code, 0, JSON.stringify(reversedValidation.findings));
      assert.deepEqual(
        compareNormalizedModels(afterModel, loadNormalizedModel(reversedDir)),
        { equal: true, differences: [] },
      );
    }
  });
}

test('1.9.0 migration preserves unchanged files byte-for-byte and keeps comments beside removed keys and moved appearances', (context) => {
  const parent = makeTempParent(context, 'comments-190-');
  const sourceDir = path.join(parent, 'source');
  const outputDir = path.join(parent, 'migrated');
  writeStoryFiles(sourceDir, VALIDATOR_BUNDLE.stories['story-1.8.15']);

  // Add side files and comments beside removed keys and moved appearances.
  fs.mkdirSync(path.join(sourceDir, '.artifacts'), { recursive: true });
  fs.writeFileSync(path.join(sourceDir, '.artifacts', 'note.txt'), 'binary-like\r\nexact bytes\n');
  fs.writeFileSync(
    path.join(sourceDir, 'orchestration', 'scenes.yaml'),
    fs.readFileSync(path.join(sourceDir, 'orchestration', 'scenes.yaml'), 'utf8')
      .replace('title: The stopped clock', 'title: The stopped clock # keep scene title comment')
      .replace('sequence: { next: SC003 }', 'sequence: { next: SC003 } # removed sequence key')
      .replace('duration_seconds: 20', 'duration_seconds: 20 # removed calculable duration'),
    'utf8',
  );
  fs.writeFileSync(
    path.join(sourceDir, 'knowledge', 'storyworld.yaml'),
    fs.readFileSync(path.join(sourceDir, 'knowledge', 'storyworld.yaml'), 'utf8')
      .replace(
        '      - { scene: SC001, presence: on_screen }',
        '      # Ida enters on screen\n      - { scene: SC001, presence: on_screen } # opening shot comment',
      )
      .replace('name: Ida Marlow', 'name: Ida Marlow # protagonist comment'),
    'utf8',
  );
  fs.writeFileSync(
    path.join(sourceDir, 'knowledge', 'evidence.yaml'),
    fs.readFileSync(path.join(sourceDir, 'knowledge', 'evidence.yaml'), 'utf8')
      .replace('version: "1.0.0"', '# evidence header comment\nversion: "1.0.0"'),
    'utf8',
  );

  const result = updateNarrative(sourceDir, { output: outputDir, to: '1.9.0' });
  assert.equal(result.status, 0, JSON.stringify(result.report));

  // Unchanged files copied byte-for-byte.
  for (const unchanged of [
    'intent/intent.yaml',
    'orchestration/screenplay.yaml',
    'delivery/slides.yaml',
    '.artifacts/note.txt',
  ]) {
    assert.deepEqual(
      fs.readFileSync(path.join(outputDir, ...unchanged.split('/'))),
      fs.readFileSync(path.join(sourceDir, ...unchanged.split('/'))),
      `Expected byte-for-byte copy of ${unchanged}`,
    );
  }
  // Script renamed without content edit is also byte-for-byte identical.
  assert.deepEqual(
    fs.readFileSync(path.join(outputDir, 'delivery', 'en-GB.script.yaml')),
    fs.readFileSync(path.join(sourceDir, 'delivery', 'script.yaml')),
  );

  // Comments preserved in changed files and moved with appearances.
  const migratedScenes = fs.readFileSync(path.join(outputDir, 'orchestration', 'scenes.yaml'), 'utf8');
  assert.match(migratedScenes, /# keep scene title comment/);
  assert.match(migratedScenes, /# removed sequence key/);
  assert.match(migratedScenes, /# removed calculable duration/);
  assert.match(migratedScenes, /# Ida enters on screen/);
  assert.match(migratedScenes, /# opening shot comment/);
  const migratedStoryworld = fs.readFileSync(path.join(outputDir, 'knowledge', 'storyworld.yaml'), 'utf8');
  assert.match(migratedStoryworld, /# protagonist comment/);
  const migratedEvidence = fs.readFileSync(path.join(outputDir, 'knowledge', 'evidence.yaml'), 'utf8');
  assert.match(migratedEvidence, /# evidence header comment/);
});

test('1.9.0 migration reports every refusal in one run and refuses unsafe output paths and symlinks', (context) => {
  const parent = makeTempParent(context, 'multi-refusal-190-');
  const sourceDir = path.join(parent, 'source');
  const outputDir = path.join(parent, 'migrated');
  writeStoryFiles(sourceDir, VALIDATOR_BUNDLE.stories['story-1.8.15']);

  // Combine three independent refusals in one model.
  const scenesPath = path.join(sourceDir, 'orchestration', 'scenes.yaml');
  const scenesDoc = YAML.parse(fs.readFileSync(scenesPath, 'utf8'));
  scenesDoc.scenes[0].duration_seconds = 25;
  scenesDoc.scenes[0].sequence.next = 'SC002';
  fs.writeFileSync(scenesPath, YAML.stringify(scenesDoc), 'utf8');

  const evidencePath = path.join(sourceDir, 'knowledge', 'evidence.yaml');
  const evidenceDoc = YAML.parse(fs.readFileSync(evidencePath, 'utf8'));
  evidenceDoc.evidence[0].accessed_on = 'March 2026';
  fs.writeFileSync(evidencePath, YAML.stringify(evidenceDoc), 'utf8');

  fs.writeFileSync(path.join(sourceDir, 'delivery', 'extra.yaml'), 'notes: stray\n', 'utf8');

  const multi = updateNarrative(sourceDir, { output: outputDir, to: '1.9.0' });
  assert.equal(multi.status, 1);
  const codes = new Set((multi.report.refusals ?? []).map((r) => r.code));
  assert.ok(codes.has('migrate_duration_conflict'), JSON.stringify(multi.report.refusals));
  assert.ok(codes.has('migrate_scene_order_conflict'), JSON.stringify(multi.report.refusals));
  assert.ok(codes.has('migrate_format_invalid'), JSON.stringify(multi.report.refusals));
  assert.ok(codes.has('migrate_unread_file'), JSON.stringify(multi.report.refusals));
  assert.equal(fs.existsSync(outputDir), false);

  // Path safety: occupied output, output inside source, symlinked output parent.
  const cleanSource = path.join(parent, 'clean');
  writeStoryFiles(cleanSource, VALIDATOR_BUNDLE.stories['story-1.8.15']);
  const occupied = path.join(parent, 'occupied');
  fs.mkdirSync(occupied);
  fs.writeFileSync(path.join(occupied, 'keep.txt'), 'keep');
  assert.equal(updateNarrative(cleanSource, { output: occupied, to: '1.9.0' }).status, 2);
  assert.equal(fs.readFileSync(path.join(occupied, 'keep.txt'), 'utf8'), 'keep');

  assert.equal(updateNarrative(cleanSource, { output: path.join(cleanSource, 'sub'), to: '1.9.0' }).status, 2);

  const realParent = path.join(parent, 'real-out-parent');
  fs.mkdirSync(realParent);
  const linkParent = path.join(parent, 'link-out-parent');
  fs.symlinkSync(realParent, linkParent, 'dir');
  assert.equal(updateNarrative(cleanSource, { output: path.join(linkParent, 'copy'), to: '1.9.0' }).status, 2);
  assert.equal(fs.existsSync(path.join(realParent, 'copy')), false);
});

test('1.9.0 migration handles invented bilingual branching story with spanned shots, non-standard folders, stray folders, name collisions, and multi-hop 1.8.14 -> 1.9.0', (context) => {
  const parent = makeTempParent(context, 'invented-ferry-190-');
  const sourceDir = path.join(parent, 'glass-ferry');
  const outputDir = path.join(parent, 'glass-ferry-190');

  writeStoryFiles(sourceDir, {
    'narrative.yaml': YAML.stringify({
      version: '1.0.0',
      schemaVersion: '1.8.14',
      id: 'N099',
      name: 'The Glass Ferry',
      planes: {
        intent: { folder: 'intent', intent: 'intent/intent.yaml' },
        knowledge: {
          folder: 'knowledge',
          concepts: 'legacy-dir/my-concepts.yaml',
          claims: 'knowledge/claims.yaml',
          evidence: 'knowledge/evidence.yaml',
          assets: 'catalog.yaml',
          storyworld: 'knowledge/storyworld.yaml',
        },
        orchestration: {
          folder: 'orchestration',
          scenes: 'orchestration/scenes.yaml',
          screenplay: 'orchestration/screenplay.yaml',
          film: 'orchestration/film.yaml',
        },
        delivery: {
          folder: 'delivery',
          script: 'delivery/english.yaml',
          scripts: ['delivery/polish.yaml'],
          slides: 'delivery/slides.yaml',
          variants: 'delivery/variants.yaml',
        },
        assurance: { folder: 'assurance' },
      },
    }),
    'intent/intent.yaml': YAML.stringify({
      version: '1.0.0',
      topic_statement: 'A night ferry whose lantern reveals who crossed first.',
      audience: { level: 'mixed' },
      goals: [{ id: 'G001', statement: 'Track the lantern across both banks.', priority: 'must' }],
      constraints: { language: 'en-US', format: 'keynote', duration_minutes: 12 },
      north_star: { statement: 'Every crossing leaves a reflection.' },
    }),
    'legacy-dir/my-concepts.yaml': YAML.stringify({
      version: '1.0.0',
      concepts: [
        { id: 'C001', term: 'Lantern wake', definition: 'Light scattered on river water.', illustrated_by_assets: ['A001', 'A002'] },
      ],
    }),
    'knowledge/claims.yaml': YAML.stringify({
      version: '1.0.0',
      claims: [
        { id: 'CLM001', title: 'The ferry crossed twice before midnight.', strength: 'strong', supports_goals: ['G001'], evidence_refs: ['E001'], asset_refs: ['A002'] },
      ],
    }),
    'knowledge/evidence.yaml': YAML.stringify({
      version: '1.0.0',
      evidence: [
        { id: 'E001', title: 'Pier log', kind: 'book', citation: 'Pier log, autumn.', accessed_on: '2026-05-01', backs_claims: ['CLM001'] },
        { id: 'E002', title: 'Bell rope mark', kind: 'book', citation: 'Bell tower notes.', backs_claims: ['CLM001'] },
      ],
    }),
    'catalog.yaml': YAML.stringify({
      version: '1.0.0',
      assets: [
        { id: 'A001', title: 'River lantern photo', kind: 'example', illustrates: { claims: ['CLM001'] } },
        { id: 'A002', title: 'Dock sketch', kind: 'example', illustrates: {} },
      ],
    }),
    'knowledge/storyworld.yaml': YAML.stringify({
      version: '1.0.0',
      characters: [
        {
          id: 'CHR001',
          name: 'Mara',
          appearances: [
            { scene: 'SC001', presence: 'on_screen' },
            { scene: 'SC002', presence: 'on_screen', presence_sequence: ['heard', 'on_screen'], on_transitions: ['TR002', 'TR001'], note: 'Steps onto the pier.' },
          ],
        },
        {
          id: 'CHR002',
          name: 'Bram',
          appearances: [
            { scene: 'SC001', presence: 'heard', on_transitions: ['TR001'] },
            { scene: 'SC003', presence: 'mentioned' },
          ],
        },
      ],
    }),
    'orchestration/scenes.yaml': YAML.stringify({
      version: '1.1.0',
      narrative_arc: 'mystery',
      scenes: [
        { id: 'SC001', title: 'North pier', role: 'hook', timebox: { target: 4 }, covers: { claims: ['CLM001'] }, sequence: { next: 'SC002' }, duration_seconds: 15 },
        { id: 'SC002', title: 'Midstream', role: 'turn', timebox: { target: 4 }, covers: { concepts: ['C001'] }, sequence: { prev: 'SC001', next: 'SC003' }, duration_seconds: 25 },
        { id: 'SC003', title: 'South pier', role: 'close', timebox: { target: 4 }, covers: { goals: ['G001'] }, sequence: { prev: 'SC002' } },
      ],
      graph: {
        entry: 'SC001',
        main_path: 'PTH001',
        transitions: [
          { id: 'TR001', from: 'SC001', to: 'SC002', kind: 'default', label: 'Push off' },
          { id: 'TR002', from: 'SC002', to: 'SC001', kind: 'choice', label: 'Return for rope' },
          { id: 'TR003', from: 'SC002', to: 'SC003', kind: 'default', label: 'Reach south pier' },
        ],
        endings: [{ scene_id: 'SC003', code: 'docked', label: 'Docked' }],
        paths: [{ id: 'PTH001', name: 'Double crossing', transitions: ['TR001', 'TR002', 'TR001', 'TR003'] }],
      },
    }),
    'orchestration/screenplay.yaml': YAML.stringify({
      version: '1.0.0',
      scenes: [
        { scene_ref: 'SC001', segments: [{ id: 'SEG001', duration_seconds: 10, blocks: [{ id: 'SB001', kind: 'action' }] }, { id: 'SEG002', duration_seconds: 5, blocks: [{ id: 'SB002', kind: 'action' }] }] },
        { scene_ref: 'SC002', segments: [{ id: 'SEG003', duration_seconds: 12, blocks: [{ id: 'SB003', kind: 'action' }] }, { id: 'SEG004', blocks: [{ id: 'SB004', kind: 'action' }] }] },
      ],
    }),
    'orchestration/film.yaml': YAML.stringify({
      version: '1.0.0',
      work: { version: 1 },
      lines: [
        { id: 'LN001', scene_ref: 'SC001' },
        { id: 'LN002', scene_ref: 'SC001' },
        { id: 'LN003', scene_ref: 'SC002' },
      ],
      shots: [
        { id: 'SH001', scene_ref: 'SC001', visual: { asset_ref: 'A001' }, spans: { from_line_ref: 'LN001', to_line_ref: 'LN002' } },
        { id: 'SH002', scene_ref: 'SC002', visual: { asset_ref: 'A002' } },
      ],
    }),
    'delivery/english.yaml': YAML.stringify({
      version: '1.0.0',
      narrative_id: 'N099',
      generation: { status: 'draft', created_at: '2026-05-01T10:00:00Z' },
      voice: { language: 'en-US' },
      script: {
        screenplay: [
          { block_ref: 'SB001', text: 'Mara unties the glass ferry.' },
          { block_ref: 'SB002', text: 'The lantern flickers twice.' },
          { block_ref: 'SB003', text: 'Current pulls the bow.' },
          { block_ref: 'SB004', text: 'Fog hides the far bell.' },
        ],
      },
    }),
    'delivery/polish.yaml': YAML.stringify({
      version: '1.0.0',
      narrative_id: 'N099',
      generation: { status: 'draft' },
      voice: { language: 'pl-PL' },
      script: {
        screenplay: [
          { block_ref: 'SB001', text: 'Mara odwiązuje szklany prom.' },
          { block_ref: 'SB002', text: 'Latarnia miga dwa razy.' },
          { block_ref: 'SB003', text: 'Nurt ciągnie dziób.' },
          { block_ref: 'SB004', text: 'Mgła kryje dzwon.' },
        ],
        record_overlays: [
          { target_ref: 'CHR001', appearances: [{ scene: 'SC002', on_transitions: ['TR002', 'TR001'], note: 'Wchodzi na pomost.' }] },
        ],
      },
    }),
    'delivery/slides.yaml': 'slides:\n  - { id: S001, scene_id: SC001, title: North pier }\n',
    'delivery/variants.yaml': YAML.stringify({
      version: '1.0.0',
      variants: [
        { id: 'DLV001', name: 'Main run', language: 'en-US', path_ref: 'PTH001', duration_minutes: 12, scene_selection: { scene_ids: ['SC001', 'SC002', 'SC003'] } },
      ],
    }),
  });
  fs.mkdirSync(path.join(sourceDir, '.artifacts'), { recursive: true });
  fs.writeFileSync(path.join(sourceDir, '.artifacts', 'manifest.bin'), 'exact-sidecar');

  // The default run targets 1.9.0.
  const defaultPreview = updateNarrative(sourceDir);
  assert.equal(defaultPreview.status, 0, JSON.stringify(defaultPreview.report));
  assert.equal(defaultPreview.report.to, '1.9.0');

  // Multi-hop 1.8.14 -> 1.8.15 -> 1.9.0 apply.
  const migrated = updateNarrative(sourceDir, { output: outputDir, to: '1.9.0' });
  assert.equal(migrated.status, 0, JSON.stringify(migrated.report));
  assert.equal(migrated.report.outcome, 'updated');
  assert.deepEqual(migrated.report.links.map((l) => `${l.from}->${l.to}`), ['1.8.14->1.8.15', '1.8.15->1.9.0']);
  assert.deepEqual(migrated.report.renamed, {
    'catalog.yaml': 'assets.yaml',
    'delivery/english.yaml': 'delivery/en-US.script.yaml',
    'delivery/polish.yaml': 'delivery/pl-PL.script.yaml',
    'legacy-dir/my-concepts.yaml': 'knowledge/concepts.yaml',
  });
  assert.deepEqual(migrated.report.one_sided_links, [
    { relation: 'claim_evidence', from: 'CLM001', to: 'E002', held_by: 'evidence.backs_claims' },
    { relation: 'asset_claim', from: 'A001', to: 'CLM001', held_by: 'assets.illustrates.claims' },
    { relation: 'asset_claim', from: 'A002', to: 'CLM001', held_by: 'claims.asset_refs' },
    { relation: 'asset_concept', from: 'A001', to: 'C001', held_by: 'concepts.illustrated_by_assets' },
    { relation: 'asset_concept', from: 'A002', to: 'C001', held_by: 'concepts.illustrated_by_assets' },
  ]);

  // Verify spanned shot dropped scene_ref, silent shot kept scene_ref, slides preserved, .artifacts preserved.
  const migratedFilm = YAML.parse(fs.readFileSync(path.join(outputDir, 'orchestration', 'film.yaml'), 'utf8'));
  assert.equal(migratedFilm.shots[0].scene_ref, undefined);
  assert.equal(migratedFilm.shots[1].scene_ref, 'SC002');
  const migratedManifest = YAML.parse(fs.readFileSync(path.join(outputDir, 'narrative.yaml'), 'utf8'));
  assert.equal(migratedManifest.slides, 'delivery/slides.yaml');
  assert.equal(migratedManifest.primary_language, 'en-US');
  assert.equal(fs.readFileSync(path.join(outputDir, '.artifacts', 'manifest.bin'), 'utf8'), 'exact-sidecar');

  // Repeating --to 1.9.0 on the migrated copy reports already-updated and creates no output.
  const repeatOut = path.join(parent, 'repeat-190');
  const repeat = updateNarrative(outputDir, { output: repeatOut, to: '1.9.0' });
  assert.equal(repeat.status, 0);
  assert.equal(repeat.report.outcome, 'already-updated');
  assert.equal(fs.existsSync(repeatOut), false);

  // Stray folder reports migrate_unread_file for each YAML file inside it.
  const straySource = path.join(parent, 'stray-source');
  fs.cpSync(sourceDir, straySource, { recursive: true });
  fs.mkdirSync(path.join(straySource, 'stray-notes'), { recursive: true });
  fs.writeFileSync(path.join(straySource, 'stray-notes', 'a.yaml'), 'x: 1\n');
  fs.writeFileSync(path.join(straySource, 'stray-notes', 'b.yaml'), 'y: 2\n');
  const strayResult = updateNarrative(straySource, { to: '1.9.0' });
  assert.equal(strayResult.status, 1);
  const unreadFiles = (strayResult.report.refusals ?? [])
    .filter((r) => r.code === 'migrate_unread_file')
    .map((r) => r.file);
  assert.deepEqual(unreadFiles, ['stray-notes/a.yaml', 'stray-notes/b.yaml']);

  // Name collision refusal (`migrate_name_taken`) when a renamed file collides with an existing target.
  const collisionSource = path.join(parent, 'collision-source');
  fs.cpSync(sourceDir, collisionSource, { recursive: true });
  fs.writeFileSync(path.join(collisionSource, 'assets.yaml'), 'version: "1.0.0"\nassets: []\n');
  const collisionResult = updateNarrative(collisionSource, { to: '1.9.0', leaveOut: [] });
  assert.equal(collisionResult.status, 1);
  assert.ok(
    (collisionResult.report.refusals ?? []).some(
      (r) => r.code === 'migrate_name_taken' && r.message.includes('would both become "assets.yaml"'),
    ),
    JSON.stringify(collisionResult.report.refusals),
  );
});


test('preserves a file occupying the old rename-cycle scratch path', (context) => {
  const parent = makeTempParent(context);
  const files = { ...VALIDATOR_BUNDLE.stories['story-1.8.15'] };
  [files['knowledge/claims.yaml'], files['knowledge/evidence.yaml']] =
    [files['knowledge/evidence.yaml'], files['knowledge/claims.yaml']];
  const manifest = YAML.parse(files['narrative.yaml']);
  manifest.planes.knowledge.claims = 'knowledge/evidence.yaml';
  manifest.planes.knowledge.evidence = 'knowledge/claims.yaml';
  files['narrative.yaml'] = YAML.stringify(manifest);
  const sidecar = 'knowledge/.migrate-tmp-evidence.yaml-0';
  files[sidecar] = 'Author notes\r\n';
  const source = path.join(parent, 'source');
  const output = path.join(parent, 'copy');
  writeStoryFiles(source, files);

  const result = updateNarrative(source, { to: '1.9.0', output });

  assert.equal(result.status, 0, JSON.stringify(result.report));
  assert.equal(fs.readFileSync(path.join(output, sidecar), 'utf8'), files[sidecar]);
});

test('compares authored evidence reference order even when evidence record order is accepted', (context) => {
  const parent = makeTempParent(context);
  const source = path.join(parent, 'source');
  const output = path.join(parent, 'copy');
  const files = { ...VALIDATOR_BUNDLE.stories['story-1.8.15'] };
  const evidence = YAML.parse(files['knowledge/evidence.yaml']);
  evidence.evidence.reverse();
  files['knowledge/evidence.yaml'] = YAML.stringify(evidence);
  const claims = YAML.parse(files['knowledge/claims.yaml']);
  claims.claims[0].evidence_refs = ['E001', 'E002'];
  files['knowledge/claims.yaml'] = YAML.stringify(claims);
  writeStoryFiles(source, files);
  const options = { to: '1.9.0', output, acceptOrder: ['evidence.evidence'],
    splitPlan: { files: { 'knowledge/extra.evidence.yaml': ['E002'] } } };
  const result = updateNarrative(source, options);
  assert.equal(result.status, 0, JSON.stringify(result.report));
  assert.equal(result.report.order_changes.length, 1);
  const before = loadNormalizedModel(source);
  const after = loadNormalizedModel(output);
  after.documents.claims.claims[0].evidence_refs.reverse();

  assert.equal(compareNormalizedModels(before, after, { orderChanges: result.report.order_changes }).equal, false);
});

for (const [label, files, record] of [
  ['unknown record', { 'knowledge/x.storyworld.yaml': ['CHR999'] }, 'CHR999'],
  ['duplicate record', { 'knowledge/x.storyworld.yaml': ['CHR001', 'CHR001'] }, 'CHR001'],
  ['record assigned to two shards', { 'knowledge/x.storyworld.yaml': ['CHR001'], 'knowledge/y.storyworld.yaml': ['CHR001'] }, 'CHR001'],
  ['empty plan', {}, 'files'],
  ['scene with no rows in the selected script', { 'delivery/x.pl-PL.script.yaml': ['SC004'] }, 'SC004'],
]) {
  test(`refuses a split plan with ${label}`, (context) => {
    const parent = makeTempParent(context);
    const source = path.join(parent, 'source');
    const output = path.join(parent, 'copy');
    writeStoryFiles(source, VALIDATOR_BUNDLE.stories['story-1.8.15']);

    const result = updateNarrative(source, { to: '1.9.0', output, splitPlan: { files } });

    assert.equal(result.status, 1, JSON.stringify(result.report));
    assert.deepEqual(result.report.refusals.map(({ code }) => code), ['migrate_split_plan_invalid']);
    assert.match(JSON.stringify(result.report.issues), new RegExp(record));
    assert.equal(fs.existsSync(output), false);
  });
}

for (const stage of ['create destination', 'copy body', 'install manifest']) {
  test(`rolls back a real 1.9.0 copy when publication fails at ${stage}`, (context) => {
    const parent = makeTempParent(context);
    const source = path.join(parent, 'source');
    const output = path.join(parent, 'copy');
    writeStoryFiles(source, VALIDATOR_BUNDLE.stories['story-1.8.15']);
    const original = hashTree(source);
    const failure = new Error(`Injected failure at ${stage}`);
    if (stage === 'create destination') {
      const mkdir = fs.mkdirSync;
      context.mock.method(fs, 'mkdirSync', (target, options) => {
        if (target === output) throw failure;
        return mkdir(target, options);
      });
    } else if (stage === 'copy body') {
      const copy = fs.cpSync;
      context.mock.method(fs, 'cpSync', (from, target, options) => {
        if (target === output) {
          fs.writeFileSync(path.join(output, 'partial.txt'), 'interrupted copy');
          throw failure;
        }
        return copy(from, target, options);
      });
    } else {
      const copyFile = fs.copyFileSync;
      context.mock.method(fs, 'copyFileSync', (from, target, flags) => {
        if (target === path.join(output, 'narrative.yaml')) {
          assert.ok(fs.existsSync(path.join(output, 'knowledge')));
          throw failure;
        }
        return copyFile(from, target, flags);
      });
    }

    const result = updateNarrative(source, { to: '1.9.0', output });

    assert.equal(result.status, 2);
    assert.equal(result.report.issues.at(-1)?.message, failure.message);
    assert.equal(hashTree(source), original);
    assert.deepEqual(fs.readdirSync(parent), ['source']);
  });
}

test('keeps a destination created between the final check and publication of a 1.9.0 copy', (context) => {
  const parent = makeTempParent(context);
  const source = path.join(parent, 'source');
  const output = path.join(parent, 'copy');
  writeStoryFiles(source, VALIDATOR_BUNDLE.stories['story-1.8.15']);
  const original = hashTree(source);
  const mkdir = fs.mkdirSync;
  context.mock.method(fs, 'mkdirSync', (target, options) => {
    if (target === output) {
      mkdir(output);
      fs.writeFileSync(path.join(output, 'other-writer.txt'), 'keep my bytes');
    }
    return mkdir(target, options);
  });

  const result = updateNarrative(source, { to: '1.9.0', output });

  assert.equal(result.status, 2);
  assert.equal(result.report.issues.at(-1)?.path, 'output');
  assert.equal(hashTree(source), original);
  assert.deepEqual(fs.readdirSync(output), ['other-writer.txt']);
  assert.equal(fs.readFileSync(path.join(output, 'other-writer.txt'), 'utf8'), 'keep my bytes');
});

test('publishes equal bytes on repeated 1.9.0 runs with the same split plan', (context) => {
  const parent = makeTempParent(context);
  const source = path.join(parent, 'source');
  const first = path.join(parent, 'first');
  const second = path.join(parent, 'second');
  writeStoryFiles(source, VALIDATOR_BUNDLE.stories['story-1.8.15']);
  const splitPlan = { files: { 'knowledge/extra.storyworld.yaml': ['CHR002'] } };

  for (const output of [first, second]) {
    const result = updateNarrative(source, { to: '1.9.0', output, splitPlan });
    assert.equal(result.status, 0, JSON.stringify(result.report));
  }

  assert.equal(hashTree(first), hashTree(second));
});

for (const [label, expectedPath] of [['an untouched sidecar', 'inventory'], ['a moved YAML comment', 'comments']]) {
  test(`refuses to publish if staging loses ${label}`, (context) => {
    const parent = makeTempParent(context);
    const source = path.join(parent, 'source');
    const output = path.join(parent, 'copy');
    const files = { ...VALIDATOR_BUNDLE.stories['story-1.8.15'], 'sidecar.txt': 'original bytes' };
    files['narrative.yaml'] += '# Keep the authorship note\n';
    writeStoryFiles(source, files);
    const original = hashTree(source);
    const write = fs.writeFileSync;
    context.mock.method(fs, 'writeFileSync', (target, bytes, options) => {
      if (String(target).endsWith('/model/narrative.yaml')) {
        if (expectedPath === 'inventory') fs.unlinkSync(path.join(path.dirname(target), 'sidecar.txt'));
        else bytes = String(bytes).replace(/# Keep the authorship note[^\n]*\n/u, '');
      }
      return write(target, bytes, options);
    });

    const result = updateNarrative(source, { to: '1.9.0', output });

    assert.equal(result.status, 2, JSON.stringify(result.report));
    assert.equal(result.report.issues.at(-1)?.path, expectedPath);
    assert.equal(hashTree(source), original);
    assert.deepEqual(fs.readdirSync(parent), ['source']);
  });
}

test('moves reciprocal link comments to the surviving authored link', (context) => {
  const parent = makeTempParent(context);
  const source = path.join(parent, 'source');
  const output = path.join(parent, 'copy');
  const files = { ...VALIDATOR_BUNDLE.stories['story-1.8.15'] };
  const file = 'knowledge/evidence.yaml';
  const keepLink = 'backs_claims: [CLM001] }';
  const offset = files[file].lastIndexOf(keepLink);
  assert.ok(offset >= 0);
  files[file] = files[file].slice(0, offset)
    + 'backs_claims: [CLM001] # Kept with the evidence link\n    }'
    + files[file].slice(offset + keepLink.length);
  writeStoryFiles(source, files);

  const result = updateNarrative(source, { to: '1.9.0', output });

  assert.equal(result.status, 0, JSON.stringify(result.report));
  assert.match(fs.readFileSync(path.join(output, 'knowledge/claims.yaml'), 'utf8'), /# Kept with the evidence link/);
});
