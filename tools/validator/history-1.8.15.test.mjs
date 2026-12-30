// @ts-check
// SPDX-License-Identifier: Apache-2.0
// Conformance and integrity seal tests for the frozen Narrative 1.8.15 schema set.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import {
  loadNarrativeSchemaRegistry,
  resolveDefaultSchemasDir,
  validateNarrative,
} from './index.mjs';

const VALIDATOR_DIR = path.dirname(fileURLToPath(import.meta.url));
const HISTORY_1_8_15_DIR = path.join(VALIDATOR_DIR, 'history', '1.8.15');

const STRIPPED_X_GDSM_KEYS = Object.freeze([
  'modeling_guidance',
  'fitness',
  'competency_questions',
  'tasks',
  'designed_for',
]);

const EXPECTED_HISTORY_1_8_15_MANIFEST_DIGEST =
  'sha256:5fa392f3854d1725b4a3a82ef593f3094c8fd80565714204646f4e11753941b9';

const EXPECTED_HISTORY_1_8_15_DIGESTS = Object.freeze({
  'assurance/narrative.qa.schema.yaml': 'ee489df24f94705515eeef2e75b12272a3a7f827193d0802ba51574262b90f64',
  'assurance/narrative.rehearsal.schema.yaml': '5ecc8930c7cd802481a87e81bae32035f5f12afea5bd00cc78e021294536250b',
  'assurance/narrative.views.schema.yaml': '0efd190e60da6cf01b4d9c6489afa747fcf34124cc4c2a859fa3a7e881484f71',
  'delivery/narrative.script.schema.yaml': 'cc86b01e03937d2e865a0538b6a898d754436e5628b2ed43d67811ed651c1ec4',
  'delivery/narrative.variants.schema.yaml': '972144bff11de6f686dda73e555c40d5de2a4fe990d5524d843ffa62361efae0',
  'intent/narrative.intent.schema.yaml': '10284496029fa5382c25c58611a257358c1e6b610ef120f480c0774805612d25',
  'knowledge/narrative.assets.schema.yaml': 'b975e5df6ca77f277aad9d554270c707f82711da50b2012324a0dddb6cefcd8e',
  'knowledge/narrative.claims.schema.yaml': '063ad0e5c8d06a6736186db8f57d6f898f9c98f0884550a63b32e147b3cf0b43',
  'knowledge/narrative.concepts.schema.yaml': '08b1c3c08f05d7271838eb2720817b70233f86a3d53a3f9193281f07b7768c62',
  'knowledge/narrative.evidence.schema.yaml': 'c6d83fac5fdf4ce63778156d680d008cea38f0ce9f9dc05f297d821eca98d0ed',
  'knowledge/narrative.infographics.schema.yaml': 'cc7175dcb2305026fbdfa1fbdf3f574bc87e8e0c31e23d0542281819bae3cd21',
  'knowledge/narrative.storyworld.schema.yaml': '08c23bf79f53eda7fe24963e55440067ea85bc967c06abf073bd4a43d7ab3e20',
  'narrative.metamodel.schema.yaml': '1a908aacc4a8639420ffb5dfee404b0111960fcaee95948cf50f5010de4f219b',
  'narrative.talk.schema.yaml': '2ba3295798fca250118458114f048154f61d8335cb5f7ab78bc26187e2410850',
  'orchestration/narrative.film.schema.yaml': 'f4fef90664f4ab35ba4061ae6afd7386a6d466e0f1816c1d45fef126bda4c0cb',
  'orchestration/narrative.scenes.schema.yaml': '769a55f3c9958c79f66f70483b3e9c4599891a37720bb4b067c2ebfb1014e50d',
  'orchestration/narrative.scenes.v1.1.schema.yaml': '311c0c456cb1ddd8d8aa18a5b8fd6d133a835ce9e1ee288b9d0dbb6f2b59e3ee',
  'orchestration/narrative.screenplay.schema.yaml': '96921f6dedc90f6f6bf32430087beb7c6f148b0ee6511cf03ff959ad57cf27aa',
  'presentation/narrative.film-ir.schema.yaml': '789e58480682dddf4d90f7d240cf2a8b73912dc23e4cc1bb5e0bc2f2da7c492a',
  'presentation/narrative.presentation.schema.yaml': '43903c907ab17e7c1825370dbaced6c2c004b1ff20e5cc4a9f6a01f6212b5647',
  'presentation/narrative.visual-config.schema.yaml': 'aa266750197ff1755413577abede80a913af5df0654071e7e334cdb6685d4431',
});

/**
 * @param {string} directory
 * @param {string} [root]
 * @returns {string[]}
 */
function listRelativeFiles(directory, root = directory) {
  /** @type {string[]} */
  const files = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...listRelativeFiles(fullPath, root));
    } else if (entry.isFile()) {
      files.push(path.relative(root, fullPath).split(path.sep).join('/'));
    }
  }
  return files.sort();
}

/**
 * @param {string} root
 * @param {string} relPath
 * @param {string} content
 */
function writeFile(root, relPath, content) {
  const fullPath = path.join(root, relPath);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, content, 'utf8');
}

/**
 * @param {import('node:test').TestContext} context
 * @param {{ invalidScene?: boolean }} [options]
 */
function createFixtureModel(context, options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'narrative-history-1815-'));
  context.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  writeFile(dir, 'narrative.yaml', YAML.stringify({
    version: '1.0.0',
    id: 'N001',
    name: 'Frozen 1.8.15 Parity Fixture',
    schemaVersion: '1.8.15',
    planes: {
      intent: { folder: 'intent', intent: 'intent/intent.yaml' },
      knowledge: {
        folder: 'knowledge',
        concepts: 'knowledge/concepts.yaml',
        claims: 'knowledge/claims.yaml',
        evidence: 'knowledge/evidence.yaml',
        storyworld: 'knowledge/storyworld.yaml',
      },
      orchestration: { folder: 'orchestration', scenes: 'orchestration/scenes.yaml' },
      delivery: { folder: 'delivery', variants: 'delivery/variants.yaml' },
      assurance: { folder: 'assurance' },
    },
  }));
  writeFile(dir, 'intent/intent.yaml', YAML.stringify({
    version: '1.0.0',
    topic_statement: 'Verify identical validation verdicts across sealed and active schemas.',
    audience: { level: 'intermediate', roles: ['developer'] },
    goals: [{ id: 'G001', statement: 'Confirm parity.', priority: 'must' }],
    constraints: { format: 'lecture', language: 'en-US', duration_minutes: 10 },
    north_star: { statement: 'One validated Narrative source.' },
  }));
  writeFile(dir, 'knowledge/concepts.yaml', YAML.stringify({
    version: '1.0.0',
    concepts: [{ id: 'C001', term: 'Parity', definition: 'Identical verdicts.' }],
  }));
  writeFile(dir, 'knowledge/claims.yaml', YAML.stringify({
    version: '1.0.0',
    claims: [{
      id: 'CLM001',
      title: 'Sealed schemas match',
      strength: 'strong',
      supports_goals: ['G001'],
      key_terms: ['C001'],
      evidence_refs: ['E001'],
    }],
  }));
  writeFile(dir, 'knowledge/evidence.yaml', YAML.stringify({
    version: '1.0.0',
    evidence: [{
      id: 'E001',
      title: 'Digest match',
      kind: 'benchmark',
      citation: 'Controlled conformance run with zero warnings.',
      backs_claims: ['CLM001'],
    }],
  }));
  writeFile(dir, 'knowledge/storyworld.yaml', YAML.stringify({
    version: '1.0.0',
    characters: [{
      id: 'CHR001',
      name: 'Alice',
      story_role: 'protagonist',
      appearances: [{ scene: 'SC001', presence: 'on_screen' }],
    }],
  }));
  writeFile(dir, 'orchestration/scenes.yaml', YAML.stringify({
    version: '1.0.0',
    narrative_arc: 'problem_solution',
    scenes: [
      {
        id: 'SC001',
        title: 'Opening',
        role: 'hook',
        timebox: { target: 5 },
        supports_goals: ['G001'],
        covers: { concepts: ['C001'], claims: ['CLM001'] },
        ...(options.invalidScene ? { unknown_field: true } : {}),
      },
      {
        id: 'SC002',
        title: 'Resolution',
        role: 'payoff',
        timebox: { target: 5 },
        pays_off: ['SC001'],
        covers: { evidence: ['E001'] },
      },
    ],
  }));
  writeFile(dir, 'delivery/variants.yaml', YAML.stringify({
    version: '1.0.0',
    variants: [{
      id: 'DLV001',
      name: 'Default cut',
      language: 'en-US',
      confidentiality: 'public',
      duration_minutes: 10,
      scene_selection: { scene_ids: ['SC001', 'SC002'] },
    }],
  }));

  return dir;
}

test('seals all 21 frozen 1.8.15 schemas with exact per-file and manifest SHA-256 digests', () => {
  const actualFiles = listRelativeFiles(HISTORY_1_8_15_DIR);
  const expectedFiles = Object.keys(EXPECTED_HISTORY_1_8_15_DIGESTS).sort();
  assert.deepEqual(actualFiles, expectedFiles);
  assert.equal(actualFiles.length, 21);

  /** @type {string[]} */
  const manifestLines = [];
  for (const relPath of actualFiles) {
    const bytes = fs.readFileSync(path.join(HISTORY_1_8_15_DIR, relPath));
    const digest = crypto.createHash('sha256').update(bytes).digest('hex');
    assert.equal(digest, EXPECTED_HISTORY_1_8_15_DIGESTS[relPath], `digest mismatch for ${relPath}`);
    manifestLines.push(`${digest}  ${relPath}`);
  }
  const manifestDigest = `sha256:${crypto.createHash('sha256').update(`${manifestLines.join('\n')}\n`).digest('hex')}`;
  assert.equal(manifestDigest, EXPECTED_HISTORY_1_8_15_MANIFEST_DIGEST);
});

test('frozen 1.8.15 schemas contain none of the five stripped x-gdsm metadata keys', () => {
  for (const relPath of listRelativeFiles(HISTORY_1_8_15_DIR)) {
    const source = fs.readFileSync(path.join(HISTORY_1_8_15_DIR, relPath), 'utf8');
    const parsed = YAML.parse(source);
    assert.ok(parsed && typeof parsed === 'object' && !Array.isArray(parsed), relPath);
    const xGdsm = parsed['x-gdsm'];
    if (xGdsm && typeof xGdsm === 'object' && !Array.isArray(xGdsm)) {
      for (const strippedKey of STRIPPED_X_GDSM_KEYS) {
        assert.equal(
          Object.hasOwn(xGdsm, strippedKey),
          false,
          `${relPath} must not contain stripped x-gdsm key "${strippedKey}"`,
        );
      }
    }
  }
});

test('frozen 1.8.15 schemas compile cleanly and match 1.8.15 verdicts identically', (context) => {
  const historyRegistry = loadNarrativeSchemaRegistry(HISTORY_1_8_15_DIR);
  assert.equal(historyRegistry.releaseVersion, '1.8.15');

  const validModel = createFixtureModel(context);
  const invalidModel = createFixtureModel(context, { invalidScene: true });

  const historyValid = validateNarrative({ modelPath: validModel, schemasPath: HISTORY_1_8_15_DIR });
  const historyInvalid = validateNarrative({ modelPath: invalidModel, schemasPath: HISTORY_1_8_15_DIR });
  assert.equal(historyValid.valid, true);
  assert.equal(historyValid.exit_code, 0);
  assert.equal(historyInvalid.valid, false);
  assert.equal(historyInvalid.exit_code, 1);
  assert.ok(historyInvalid.findings.some((finding) => finding.code === 'schema_violation'));

  const defaultSchemasDir = resolveDefaultSchemasDir(VALIDATOR_DIR);
  const defaultRegistry = loadNarrativeSchemaRegistry(defaultSchemasDir);
  if (defaultRegistry.releaseVersion === '1.8.15') {
    const normalize = (report) => ({
      valid: report.valid,
      exit_code: report.exit_code,
      findings: report.findings.map(({ layer, code, severity, file, path: pointer, message }) => ({
        layer, code, severity, file, path: pointer, message,
      })),
    });
    assert.deepEqual(
      normalize(historyValid),
      normalize(validateNarrative({ modelPath: validModel, schemasPath: defaultSchemasDir })),
    );
    assert.deepEqual(
      normalize(historyInvalid),
      normalize(validateNarrative({ modelPath: invalidModel, schemasPath: defaultSchemasDir })),
    );
  }
});

test('standalone copy outside the workspace with a stub 1.9.0 schema folder dispatches 1.8.12, 1.8.15, and unpinned 1.8-shaped models to sealed history', (context) => {
  const outer = fs.mkdtempSync(path.join(os.tmpdir(), 'narrative-public-pkg-alone-'));
  context.after(() => fs.rmSync(outer, { recursive: true, force: true }));

  const validatorCopy = path.join(outer, 'tools', 'validator');
  fs.cpSync(VALIDATOR_DIR, validatorCopy, {
    recursive: true,
    filter: (source) => !source.endsWith('.test.mjs'),
  });

  // Copy a stub 1.9.0 schema folder without `planes` into schema/v1.9.
  const stub190Dir = path.join(outer, 'schema', 'v1.9');
  fs.cpSync(HISTORY_1_8_15_DIR, stub190Dir, { recursive: true });
  const metamodelPath = path.join(stub190Dir, 'narrative.metamodel.schema.yaml');
  const metamodel = YAML.parse(fs.readFileSync(metamodelPath, 'utf8'));
  metamodel['x-gdsm'].version = '1.9.0';
  fs.writeFileSync(metamodelPath, YAML.stringify(metamodel), 'utf8');
  const talkPath = path.join(stub190Dir, 'narrative.talk.schema.yaml');
  const talk = YAML.parse(fs.readFileSync(talkPath, 'utf8'));
  delete talk.properties.planes;
  talk.required = ['version', 'name'];
  fs.writeFileSync(talkPath, YAML.stringify(talk), 'utf8');

  // Provide only runtime npm dependencies (ajv, yaml) to simulate an installed standalone package.
  let nodeModulesDir = path.resolve(VALIDATOR_DIR);
  while (!fs.existsSync(path.join(nodeModulesDir, 'node_modules', 'ajv'))) {
    const parent = path.dirname(nodeModulesDir);
    if (parent === nodeModulesDir) {
      throw new Error('Could not locate node_modules for standalone package test');
    }
    nodeModulesDir = parent;
  }
  fs.symlinkSync(path.join(nodeModulesDir, 'node_modules'), path.join(outer, 'node_modules'), 'dir');

  const cliPath = path.join(validatorCopy, 'cli.mjs');
  const runStandalone = (args) => spawnSync(process.execPath, [cliPath, ...args], {
    cwd: outer,
    encoding: 'utf8',
  });

  const model1815 = createFixtureModel(context);
  const res1815 = runStandalone([model1815, '--json']);
  assert.equal(res1815.status, 0, res1815.stdout + res1815.stderr);
  const report1815 = JSON.parse(res1815.stdout);
  assert.equal(report1815.valid, true);
  assert.deepEqual(report1815.findings, []);
  assert.deepEqual(report1815.notices, []);

  const model1812 = createFixtureModel(context);
  const manifest1812 = YAML.parse(fs.readFileSync(path.join(model1812, 'narrative.yaml'), 'utf8'));
  manifest1812.schemaVersion = '1.8.12';
  fs.writeFileSync(path.join(model1812, 'narrative.yaml'), YAML.stringify(manifest1812), 'utf8');
  const res1812 = runStandalone([model1812, '--json']);
  assert.equal(res1812.status, 0, res1812.stdout + res1812.stderr);
  const report1812 = JSON.parse(res1812.stdout);
  assert.equal(report1812.valid, true);
  assert.deepEqual(report1812.findings.map((finding) => finding.code), ['schema_version_outdated']);
  assert.deepEqual(report1812.notices, []);

  const unpinnedModel = createFixtureModel(context);
  const unpinnedManifest = YAML.parse(fs.readFileSync(path.join(unpinnedModel, 'narrative.yaml'), 'utf8'));
  delete unpinnedManifest.schemaVersion;
  fs.writeFileSync(path.join(unpinnedModel, 'narrative.yaml'), YAML.stringify(unpinnedManifest), 'utf8');

  const resUnpinnedJson = runStandalone([unpinnedModel, '--json']);
  assert.equal(resUnpinnedJson.status, 0, resUnpinnedJson.stdout + resUnpinnedJson.stderr);
  const reportUnpinned = JSON.parse(resUnpinnedJson.stdout);
  assert.equal(reportUnpinned.valid, true);
  assert.equal(reportUnpinned.summary.errors, 0);
  assert.equal(reportUnpinned.summary.warnings, 0);
  assert.equal(reportUnpinned.notices.length, 1);
  assert.equal(reportUnpinned.notices[0].code, 'schema_version_missing');

  const resUnpinnedText = runStandalone([unpinnedModel]);
  assert.equal(resUnpinnedText.status, 0, resUnpinnedText.stdout + resUnpinnedText.stderr);
  assert.match(resUnpinnedText.stdout, /^Notice: narrative\.yaml has no schemaVersion, and its planes list files as releases up to 1\.8\.15 do\.\s+Write schemaVersion: "1\.8\.15"/u);
  assert.ok(resUnpinnedText.stdout.indexOf('Notice:') < resUnpinnedText.stdout.indexOf('Model:'));

  const resUnpinnedCompat = runStandalone([unpinnedModel, '--compat', '--json']);
  assert.equal(resUnpinnedCompat.status, 0, resUnpinnedCompat.stdout + resUnpinnedCompat.stderr);
  assert.deepEqual(JSON.parse(resUnpinnedCompat.stdout).notices, reportUnpinned.notices);
});
