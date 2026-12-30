// @ts-check
// Portable unit and CLI tests for the Narrative semantic checker (5 declarative + 3 custom rules).
// Runs in both source and installed layouts without external fixtures.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import { loadAndBuildNarrativeModel } from '../model-builder/index.mjs';
import {
  NarrativeSemanticInputError,
  evaluateNarrativeSemantics,
  listNarrativeSemanticRules,
  loadNarrativeSemanticConfig,
  runNarrativeSemanticCheck,
  validateSemanticFacts,
} from './index.mjs';

const CHECKER_DIR = path.dirname(fileURLToPath(import.meta.url));
const CLI_PATH = path.join(CHECKER_DIR, 'cli.mjs');
const DEPLOYED_EXAMPLE = path.resolve(CHECKER_DIR, '..', '..', 'examples', 'public-deck');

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
 * @returns {Record<string, any>}
 */
function baseCleanFiles() {
  return {
    intent: {
      version: '1.0.0',
      topic_statement: 'How semantic checks work.',
      audience: { level: 'beginner' },
      constraints: { duration_minutes: 2, language: 'en-US', format: 'lecture' },
      north_star: { statement: 'Recognize what a semantic rule checks.' },
      goals: [{ id: 'G001', statement: 'Understand semantic checking', priority: 'must' }],
    },
    concepts: {
      version: '1.0.0',
      concepts: [{ id: 'C001', term: 'Semantic Rule', definition: 'A declarative check.' }],
    },
    claims: {
      version: '1.0.0',
      claims: [
        {
          id: 'CLM001',
          title: 'Declarative rules catch orphans',
          strength: 'strong',
          key_terms: ['C001'],
          supports_goals: ['G001'],
          evidence_refs: ['E001'],
        },
      ],
    },
    evidence: {
      version: '1.0.0',
      evidence: [
        {
          id: 'E001',
          title: 'Parity benchmark',
          kind: 'benchmark',
          citation: 'Synthetic benchmark for this fixture.',
          backs_claims: ['CLM001'],
        },
      ],
    },
    assets: {
      version: '1.0.0',
      assets: [
        {
          id: 'A001',
          title: 'Architecture diagram',
          kind: 'example',
          illustrates: { claims: ['CLM001'] },
        },
        {
          id: 'A002',
          title: 'Compact diagram',
          kind: 'example',
          illustrates: { claims: ['CLM001'] },
        },
      ],
    },
    scenes: {
      version: '1.0.0',
      narrative_arc: 'problem_solution',
      scenes: [
        {
          id: 'SC001',
          title: 'Opening',
          role: 'hook',
          timebox: { min: 0.5, target: 1.5, max: 2 },
          supports_goals: ['G001'],
          covers: { claims: ['CLM001'], concepts: ['C001'], assets: ['A001'] },
          anticipated_questions: ['AQ001'],
        },
      ],
    },
    qa: {
      version: '1.0.0',
      qa: [
        {
          id: 'AQ001',
          question: 'Why declarative rules?',
          category: 'clarification',
          short_answer: 'One shared engine across schemas.',
        },
      ],
    },
  };
}

/**
 * @param {import('node:test').TestContext} context
 * @param {Record<string, any>} files
 * @param {string} [directoryName]
 */
function createFixture(context, files, directoryName) {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'narrative-semantic-'));
  context.after(() => fs.rmSync(temporary, { recursive: true, force: true }));
  const dir = directoryName ? path.join(temporary, directoryName) : temporary;

  /** @type {Record<string, Record<string, string>>} */
  const planes = {
    intent: { folder: 'intent' },
    knowledge: { folder: 'knowledge' },
    orchestration: { folder: 'orchestration' },
    delivery: { folder: 'delivery' },
    assurance: { folder: 'assurance' },
  };
  /**
   * @param {string} plane
   * @param {string} key
   * @param {string} relPath
   * @param {any} doc
   */
  const writePlane = (plane, key, relPath, doc) => {
    if (!doc) {
      return;
    }
    put(dir, relPath, YAML.stringify(doc));
    planes[plane][key] = relPath;
  };

  writePlane('intent', 'intent', 'intent/intent.yaml', files.intent);
  writePlane('knowledge', 'concepts', 'knowledge/concepts.yaml', files.concepts);
  writePlane('knowledge', 'claims', 'knowledge/claims.yaml', files.claims);
  writePlane('knowledge', 'evidence', 'knowledge/evidence.yaml', files.evidence);
  writePlane('knowledge', 'assets', 'knowledge/assets.yaml', files.assets);
  writePlane('orchestration', 'scenes', 'orchestration/scenes.yaml', files.scenes);
  writePlane('delivery', 'variants', 'delivery/variants.yaml', files.variants);
  writePlane('assurance', 'qa', 'assurance/qa.yaml', files.qa);

  put(dir, 'narrative.yaml', YAML.stringify({
    version: '1.0.0',
    id: 'N001',
    name: 'Synthetic Semantic Fixture',
    planes,
    ...(files.manifest ?? {}),
  }));

  return dir;
}

/**
 * @param {string[]} args
 */
function runCli(args) {
  return spawnSync(process.execPath, [CLI_PATH, ...args], {
    cwd: CHECKER_DIR,
    encoding: 'utf8',
  });
}

test('semantic-checker sources contain only allowed public imports', () => {
  const files = [
    path.join(CHECKER_DIR, 'adapter.mjs'),
    path.join(CHECKER_DIR, 'evaluate.mjs'),
    path.join(CHECKER_DIR, 'index.mjs'),
    path.join(CHECKER_DIR, 'cli.mjs'),
    path.join(CHECKER_DIR, 'rules', 'unused-scene-in-variants.mjs'),
    path.join(CHECKER_DIR, 'rules', 'asset-substitution-target-type.mjs'),
    path.join(CHECKER_DIR, 'rules', 'timebox-ordering.mjs'),
    path.join(CHECKER_DIR, 'rules', 'story-integrity.mjs'),
  ];
  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8');
    const importLines = text.split('\n').filter((line) => /^\s*import\s/.test(line));
    for (const line of importLines) {
      assert.doesNotMatch(
        line,
        /@archally\/narrative|@archally\/graph-traversal|tsx|servers\//,
        `Disallowed workspace import in ${path.basename(file)}: ${line}`,
      );
      if (path.basename(file) === 'evaluate.mjs') {
        assert.doesNotMatch(
          line,
          /node:fs|node:path|node:process|node:url/,
          `Pure evaluator evaluate.mjs must not perform filesystem/process imports: ${line}`,
        );
      }
    }
  }
});

test('lists all 23 canonical catalog rules in stable order (5 declarative + 3 custom + 15 lens descriptors)', async () => {
  const rules = await listNarrativeSemanticRules();
  assert.deepEqual(
    rules.map((rule) => rule.id),
    [
      'orphan-concepts',
      'orphan-assets',
      'orphan-evidence',
      'unlinked-qa',
      'scene-without-goal-or-claim',
      'unused-scene-in-variants',
      'asset-substitution-target-type',
      'timebox-ordering',
      'character-entrance-after-need',
      'character-absent-from-event',
      'event-before-its-requirement',
      'character_kinship_conflict',
      'event_cause_not_real',
      'scene_bearer_absent',
      'story_fact_unused',
      'fact_revealed_again',
      'account_before_knowledge',
      'claim-without-evidence',
      'payoff-without-earlier-setup',
      'broken-scene-sequence',
      'prerequisite-untaught',
      'story-chronology',
      'object-continuity',
    ],
  );
  const infoAdviceRules = new Set(['fact_revealed_again', 'account_before_knowledge']);
  for (const rule of rules) {
    assert.equal(rule.severity, infoAdviceRules.has(rule.id) ? 'info' : 'warn', rule.id);
  }
  assert.equal(rules.filter((rule) => rule.kind === 'declarative').length, 5);
  assert.equal(rules.filter((rule) => rule.kind === 'custom').length, 3);
  assert.equal(rules.filter((rule) => rule.kind === 'lens').length, 15);

  const baseRules = await listNarrativeSemanticRules(undefined, { profile: 'base' });
  assert.equal(baseRules.length, 8);
  const filmRules = await listNarrativeSemanticRules(undefined, { profile: 'film' });
  assert.equal(filmRules.length, 17);

  const listCli = runCli(['--list', '--json']);
  assert.equal(listCli.status, 0, listCli.stderr);
  assert.deepEqual(JSON.parse(listCli.stdout).rules, rules);
  const supportedLenses = new Set([
    'character_kinship_conflict', 'event_cause_not_real', 'scene_bearer_absent', 'story_fact_unused',
  ]);
  for (const rule of rules) {
    assert.equal(rule.provider_available, rule.kind !== 'lens' || supportedLenses.has(rule.id), rule.id);
  }
  assert.match(runCli(['--list']).stdout, /fact_revealed_again .*provider unavailable/);
  assert.match(runCli(['--help']).stdout, /provider availability/);
});

test('passes cleanly on connected model and reports authored entity counts (excluding internal subjects)', async (context) => {
  const files = baseCleanFiles();
  files.variants = {
    version: '1.0.0',
    variants: [
      {
        id: 'DLV001',
        name: 'Clean cut',
        scene_selection: { scene_ids: ['SC001'] },
        asset_substitutions: [{ replace_ref: 'A001', with_ref: 'A002' }],
      },
    ],
  };
  const dir = createFixture(context, files);
  const { model } = loadAndBuildNarrativeModel(dir);
  const result = await runNarrativeSemanticCheck(model, { strict: true });

  assert.equal(result.status, 'checked');
  assert.equal(result.passed, true);
  assert.equal(result.rules_loaded, 8);
  assert.equal(result.declarative_rules, 5);
  assert.equal(result.custom_rules, 3);
  assert.equal(result.entities, model.entities.length);
  assert.equal(result.relations, model.relations.length);
  assert.deepEqual(result.counts, { error: 0, warn: 0, info: 0 });
  assert.deepEqual(result.issues, []);
});

test('fires focused failing cases for all 5 declarative rules with exact file and YAML path', async (context) => {
  // 1. orphan-concepts
  const orphanConcept = baseCleanFiles();
  orphanConcept.concepts.concepts.push({ id: 'C002', term: 'Isolated Concept', definition: 'Unused.' });
  const resC = await runNarrativeSemanticCheck(loadAndBuildNarrativeModel(createFixture(context, orphanConcept)).model);
  const hitC = resC.issues.find((issue) => issue.ruleId === 'orphan-concepts' && issue.entityId === 'C002');
  assert.ok(hitC);
  assert.equal(hitC.file, 'knowledge/concepts.yaml');
  assert.equal(hitC.path, 'concepts[1]');

  // 2. orphan-assets
  const orphanAsset = baseCleanFiles();
  orphanAsset.assets.assets.push({ id: 'A003', title: 'Unused Diagram', kind: 'diagram' });
  const resA = await runNarrativeSemanticCheck(loadAndBuildNarrativeModel(createFixture(context, orphanAsset)).model);
  const hitA = resA.issues.find((issue) => issue.ruleId === 'orphan-assets' && issue.entityId === 'A003');
  assert.ok(hitA);
  assert.equal(hitA.file, 'knowledge/assets.yaml');
  assert.equal(hitA.path, 'assets[2]');

  // 3. orphan-evidence
  const orphanEv = baseCleanFiles();
  orphanEv.evidence.evidence.push({ id: 'E002', title: 'Unlinked Study', kind: 'paper' });
  const resE = await runNarrativeSemanticCheck(loadAndBuildNarrativeModel(createFixture(context, orphanEv)).model);
  const hitE = resE.issues.find((issue) => issue.ruleId === 'orphan-evidence' && issue.entityId === 'E002');
  assert.ok(hitE);
  assert.equal(hitE.file, 'knowledge/evidence.yaml');
  assert.equal(hitE.path, 'evidence[1]');

  // 4. unlinked-qa
  const unlinkedQa = baseCleanFiles();
  delete unlinkedQa.scenes.scenes[0].anticipated_questions;
  const resQa = await runNarrativeSemanticCheck(loadAndBuildNarrativeModel(createFixture(context, unlinkedQa)).model);
  const hitQa = resQa.issues.find((issue) => issue.ruleId === 'unlinked-qa' && issue.entityId === 'AQ001');
  assert.ok(hitQa);
  assert.equal(hitQa.file, 'assurance/qa.yaml');
  assert.equal(hitQa.path, 'qa[0]');

  // 5. scene-without-goal-or-claim (and clears via claim-side scene_refs)
  const unlinkedScene = baseCleanFiles();
  unlinkedScene.scenes.scenes.push({
    id: 'SC002',
    title: 'Filler Scene',
    role: 'transition',
    timebox: { target: 1 },
    covers: {},
  });
  const resSc = await runNarrativeSemanticCheck(loadAndBuildNarrativeModel(createFixture(context, unlinkedScene)).model);
  const hitSc = resSc.issues.find(
    (issue) => issue.ruleId === 'scene-without-goal-or-claim' && issue.entityId === 'SC002',
  );
  assert.ok(hitSc);
  assert.equal(hitSc.file, 'orchestration/scenes.yaml');
  assert.equal(hitSc.path, 'scenes[1]');

  unlinkedScene.claims.claims[0].scene_refs = ['SC002'];
  const resScCleared = await runNarrativeSemanticCheck(
    loadAndBuildNarrativeModel(createFixture(context, unlinkedScene)).model,
  );
  assert.deepEqual(
    resScCleared.issues.filter((issue) => issue.ruleId === 'scene-without-goal-or-claim'),
    [],
  );
});

test('unused-scene-in-variants: silent without explicit scene_ids, flags unselected scenes when present', async (context) => {
  const base = baseCleanFiles();
  base.scenes.scenes.push({
    id: 'SC002',
    title: 'Bonus Scene',
    role: 'payoff',
    timebox: { target: 2 },
    supports_goals: ['G001'],
    covers: {},
  });

  // Zero variants -> clean.
  const noVariants = await runNarrativeSemanticCheck(loadAndBuildNarrativeModel(createFixture(context, base)).model);
  assert.deepEqual(noVariants.issues.filter((i) => i.ruleId === 'unused-scene-in-variants'), []);

  // Variant without explicit scene_ids -> clean.
  const implicit = {
    ...base,
    variants: { version: '1.0.0', variants: [{ id: 'DLV001', name: 'Full Talk' }] },
  };
  const resImplicit = await runNarrativeSemanticCheck(loadAndBuildNarrativeModel(createFixture(context, implicit)).model);
  assert.deepEqual(resImplicit.issues.filter((i) => i.ruleId === 'unused-scene-in-variants'), []);

  // Explicit selection picking SC001 only -> flags SC002.
  const partial = {
    ...base,
    variants: {
      version: '1.0.0',
      variants: [{ id: 'DLV001', name: 'Short Cut', scene_selection: { scene_ids: ['SC001'] } }],
    },
  };
  const resPartial = await runNarrativeSemanticCheck(loadAndBuildNarrativeModel(createFixture(context, partial)).model);
  const hit = resPartial.issues.find((i) => i.ruleId === 'unused-scene-in-variants' && i.entityId === 'SC002');
  assert.ok(hit);
  assert.equal(hit.file, 'orchestration/scenes.yaml');
  assert.equal(hit.path, 'scenes[1]');
});

test('asset-substitution-target-type: flags multiple bad fields per variant and suppresses missing or ambiguous targets', async (context) => {
  // Multiple bad substitution fields on one variant (replace_ref -> G001, with_ref -> SC001, plus second entry replace_ref -> C001).
  const multiBad = {
    ...baseCleanFiles(),
    variants: {
      version: '1.0.0',
      variants: [
        {
          id: 'DLV001',
          name: 'Broken Cut',
          asset_substitutions: [
            { replace_ref: 'G001', with_ref: 'SC001' },
            { replace_ref: 'C001', with_ref: 'A002' },
          ],
        },
      ],
    },
  };
  const resMulti = await runNarrativeSemanticCheck(loadAndBuildNarrativeModel(createFixture(context, multiBad)).model);
  const subHits = resMulti.issues.filter((i) => i.ruleId === 'asset-substitution-target-type');
  assert.equal(subHits.length, 3);
  assert.deepEqual(
    subHits.map((i) => ({ entityId: i.entityId, targetId: i.targetId, file: i.file, path: i.path })),
    [
      { entityId: 'DLV001', targetId: 'G001', file: 'delivery/variants.yaml', path: 'variants[0].asset_substitutions[0].replace_ref' },
      { entityId: 'DLV001', targetId: 'SC001', file: 'delivery/variants.yaml', path: 'variants[0].asset_substitutions[0].with_ref' },
      { entityId: 'DLV001', targetId: 'C001', file: 'delivery/variants.yaml', path: 'variants[0].asset_substitutions[1].replace_ref' },
    ],
  );

  // Missing target A999 and ambiguous duplicated target SC001 must both be suppressed.
  const missingAndAmbiguous = baseCleanFiles();
  missingAndAmbiguous.scenes.scenes.push({
    id: 'SC001',
    title: 'Duplicate Scene ID',
    role: 'teach',
    timebox: { target: 1 },
    supports_goals: ['G001'],
    covers: {},
  });
  missingAndAmbiguous.variants = {
    version: '1.0.0',
    variants: [
      {
        id: 'DLV001',
        name: 'Suppressed Cut',
        asset_substitutions: [
          { replace_ref: 'A999', with_ref: 'SC001' },
        ],
      },
    ],
  };
  const resSuppressed = await runNarrativeSemanticCheck(
    loadAndBuildNarrativeModel(createFixture(context, missingAndAmbiguous)).model,
  );
  assert.deepEqual(
    resSuppressed.issues.filter((i) => i.ruleId === 'asset-substitution-target-type'),
    [],
  );
});

test('timebox-ordering: handles zero, fractional, two findings on one scene, and min/max fallback', async (context) => {
  // Clean edge cases: zero target and fractional bounds.
  const clean = baseCleanFiles();
  clean.scenes.scenes.push({
    id: 'SC002',
    title: 'Zero Pause',
    role: 'transition',
    timebox: { min: 0, target: 0, max: 0 },
    supports_goals: ['G001'],
    covers: {},
  });
  const resClean = await runNarrativeSemanticCheck(loadAndBuildNarrativeModel(createFixture(context, clean)).model);
  assert.deepEqual(resClean.issues.filter((i) => i.ruleId === 'timebox-ordering'), []);

  // Two findings on one scene (min > target AND target > max), with min-max fallback suppressed.
  const bothPairs = baseCleanFiles();
  bothPairs.scenes.scenes[0].timebox = { min: 5, target: 3, max: 1 };
  const resBoth = await runNarrativeSemanticCheck(loadAndBuildNarrativeModel(createFixture(context, bothPairs)).model);
  const bothHits = resBoth.issues.filter((i) => i.ruleId === 'timebox-ordering');
  assert.equal(bothHits.length, 2);
  assert.deepEqual(
    bothHits.map((i) => i.path),
    ['scenes[0].timebox.max', 'scenes[0].timebox.min'],
  );

  // Fallback min > max when target is absent.
  const fallback = baseCleanFiles();
  fallback.scenes.scenes[0].timebox = { min: 4.5, max: 1.5 };
  const resFallback = await runNarrativeSemanticCheck(loadAndBuildNarrativeModel(createFixture(context, fallback)).model);
  const fallbackHits = resFallback.issues.filter((i) => i.ruleId === 'timebox-ordering');
  assert.equal(fallbackHits.length, 1);
  assert.equal(fallbackHits[0].path, 'scenes[0].timebox');
  assert.match(fallbackHits[0].message, /timebox\.min \(4\.5\) exceeds timebox\.max \(1\.5\)/);
});

test('honors .narrative-lint.yaml/.yml auto-discovery, explicit --config, strict mode, pre-built JSON, and exit 2 engine errors', (context) => {
  const faulty = baseCleanFiles();
  faulty.concepts.concepts.push({ id: 'C002', term: 'Orphan', definition: 'Unlinked.' });
  faulty.scenes.scenes[0].timebox = { min: 5, target: 1.5, max: 2 };
  const dir = createFixture(context, faulty);

  // Default non-strict -> exit 0 with 2 warnings.
  const nonStrict = runCli([dir, '--json']);
  assert.equal(nonStrict.status, 0, nonStrict.stdout + nonStrict.stderr);
  const nonStrictReport = JSON.parse(nonStrict.stdout);
  assert.equal(nonStrictReport.status, 'checked');
  assert.equal(nonStrictReport.passed, true);
  assert.equal(nonStrictReport.counts.warn, 2);
  assert.equal(nonStrictReport.input_mode, 'source');
  assert.equal(nonStrictReport.validation.exit_code, 0);

  // Strict -> exit 1.
  const strict = runCli([dir, '--strict', '--json']);
  assert.equal(strict.status, 1);
  assert.equal(JSON.parse(strict.stdout).passed, false);

  // Auto-discovered .narrative-lint.yml disables both rules -> exit 0 in strict mode.
  put(dir, '.narrative-lint.yml', YAML.stringify({
    rules: {
      'orphan-concepts': 'off',
      'timebox-ordering': 'off',
    },
  }));
  const discovered = loadNarrativeSemanticConfig(dir);
  assert.equal(path.basename(discovered.configPath ?? ''), '.narrative-lint.yml');
  const autoRun = runCli([dir, '--strict', '--json']);
  assert.equal(autoRun.status, 0, autoRun.stdout + autoRun.stderr);
  assert.equal(JSON.parse(autoRun.stdout).issues.length, 0);

  // Explicit --config promotes timebox-ordering to error -> exit 1 even without --strict.
  const explicitCfg = path.join(dir, 'custom.yaml');
  put(dir, 'custom.yaml', YAML.stringify({
    rules: {
      'orphan-concepts': 'off',
      'timebox-ordering': { severity: 'error' },
    },
  }));
  const explicitRun = runCli([dir, '--config', explicitCfg, '--json']);
  assert.equal(explicitRun.status, 1);
  const explicitReport = JSON.parse(explicitRun.stdout);
  assert.equal(explicitReport.counts.error, 1);
  assert.equal(explicitReport.passed, false);

  // Pre-built model.json works as direct input too.
  const { model } = loadAndBuildNarrativeModel(dir);
  const builtPath = path.join(dir, 'model.json');
  fs.writeFileSync(builtPath, JSON.stringify(model), 'utf8');
  const fromJson = runCli([builtPath, '--config', explicitCfg, '--json']);
  assert.equal(fromJson.status, 1);
  const snapshotReport = JSON.parse(fromJson.stdout);
  assert.equal(snapshotReport.input_mode, 'snapshot');
  assert.equal(snapshotReport.validation, null);
  assert.deepEqual(snapshotReport.issues, explicitReport.issues);

  // Engine / operational errors return exit 2 and status: 'engine_error' (distinct from findings).
  const badRulesPath = path.join(dir, 'bad-rules.yaml');
  put(dir, 'bad-rules.yaml', 'engineVersion: "9.9"\nrules: []\n');
  const engineErr = runCli([dir, '--rules', badRulesPath, '--json']);
  assert.equal(engineErr.status, 2);
  const engineReport = JSON.parse(engineErr.stdout);
  assert.equal(engineReport.status, 'engine_error');
  assert.equal(engineReport.exit_code, 2);
  assert.equal(engineReport.passed, false);
  assert.ok(engineReport.error.message.length > 0);

  const missingCfg = runCli([dir, '--config', path.join(dir, 'nope.yaml'), '--json']);
  assert.equal(missingCfg.status, 2);
  assert.equal(JSON.parse(missingCfg.stdout).status, 'engine_error');
});

test('checks deployed examples/public-deck cleanly in strict mode when present', () => {
  if (!fs.existsSync(path.join(DEPLOYED_EXAMPLE, 'narrative.yaml'))) {
    return;
  }
  const run = runCli([DEPLOYED_EXAMPLE, '--strict', '--json']);
  assert.equal(run.status, 0, run.stdout + run.stderr);
  const report = JSON.parse(run.stdout);
  assert.equal(report.status, 'checked');
  assert.equal(report.passed, true);
  assert.equal(report.rules_loaded, 8);
  assert.deepEqual(report.counts, { error: 0, warn: 0, info: 0 });
});


for (const [plane, role, document] of [
  ['orchestration', 'screenplay', {
    version: '1.0.0',
    scenes: [{ scene_ref: 'SC001', blocks: [{ id: 'SB001', kind: 'action' }] }],
  }],
  ['knowledge', 'infographics', {
    version: '1.0.0',
    infographics: [{ id: 'IG001', picture_edition: 1, nodes: [{ id: 'first', kind: 'step' }] }],
  }],
]) {
  test(`strict source checks read the declared ${role} file`, (context) => {
    const directory = createFixture(context, baseCleanFiles());
    const args = [directory, '--strict', '--json'];
    const baseline = runCli(args);
    assert.equal(baseline.status, 0, baseline.stdout + baseline.stderr);
    const baselineCount = JSON.parse(baseline.stdout).entities;

    const manifestPath = path.join(directory, 'narrative.yaml');
    const manifest = YAML.parse(fs.readFileSync(manifestPath, 'utf8'));
    const file = `${plane}/declared-${role}.yaml`;
    manifest.planes[plane][role] = file;
    put(directory, 'narrative.yaml', YAML.stringify(manifest));

    put(directory, file, YAML.stringify(document));
    const valid = runCli(args);
    assert.equal(valid.status, 0, valid.stdout + valid.stderr);
    assert.equal(JSON.parse(valid.stdout).entities, baselineCount + 1);

    /** @type {Array<[number, string, () => void]>} */
    const brokenFiles = [
      [1, 'missing_model_file', () => fs.unlinkSync(path.join(directory, file))],
      [2, 'plane_read_error', () => fs.mkdirSync(path.join(directory, file))],
      [2, 'plane_parse_error', () => {
        fs.rmdirSync(path.join(directory, file));
        put(directory, file, 'version: [unclosed');
      }],
    ];
    for (const [exitCode, findingCode, prepare] of brokenFiles) {
      prepare();
      const result = runCli(args);
      assert.equal(result.status, exitCode, result.stdout + result.stderr);
      const report = JSON.parse(result.stdout);
      assert.equal(report.status, 'preflight_failed');
      assert.equal(report.rules_evaluated, false);
      const finding = report.validation.findings.find((entry) => entry.code === findingCode);
      assert.ok(finding, result.stdout);
      assert.ok(finding.message.includes(`${plane}.${role}`));
      assert.ok(finding.message.includes(file));
    }
  });
}


test('strict checking rejects a missing read-only slides file', (context) => {
  const directory = createFixture(context, baseCleanFiles());
  const manifestPath = path.join(directory, 'narrative.yaml');
  const manifest = YAML.parse(fs.readFileSync(manifestPath, 'utf8'));
  manifest.planes.delivery ??= {};
  manifest.planes.delivery.slides = 'delivery/slides.yaml';
  put(directory, 'narrative.yaml', YAML.stringify(manifest));
  const result = runCli([directory, '--strict', '--json']);
  assert.equal(result.status, 1);
  const report = JSON.parse(result.stdout);
  assert.equal(report.rules_evaluated, false);
  assert.ok(report.validation.findings.some((finding) =>
    finding.code === 'missing_model_file' && /delivery\.slides.*delivery\/slides\.yaml/.test(finding.message)));
});

test('rejects an unexpected manifest property before evaluating semantic rules', (context) => {
  const files = baseCleanFiles();
  files.manifest = { unexpected: true };
  const directory = createFixture(context, files, 'story.json');
  const manifestPath = path.join(directory, 'narrative.yaml');

  const result = runCli([manifestPath, '--strict', '--json']);
  assert.equal(result.status, 1, result.stdout + result.stderr);
  const report = JSON.parse(result.stdout);
  assert.equal(report.status, 'preflight_failed');
  assert.equal(report.passed, false);
  assert.equal(report.exit_code, 1);
  assert.equal(report.input_mode, 'source');
  assert.equal(report.rules_evaluated, false);
  assert.equal(report.validation.findings[0].code, 'schema_violation');
  assert.match(report.validation.findings[0].message, /must NOT have additional properties/);
  assert.equal(report.issues, undefined);

  const text = runCli([directory, '--rules', path.join(directory, 'missing-pack')]);
  assert.equal(text.status, 1, text.stdout + text.stderr);
  assert.match(text.stdout, /Schema Errors:[\s\S]*must NOT have additional properties[\s\S]*Semantic rules were not evaluated\./);

  const skipped = runCli([directory, '--skip-preflight', '--strict', '--json']);
  assert.equal(skipped.status, 0, skipped.stdout + skipped.stderr);
  const skippedReport = JSON.parse(skipped.stdout);
  assert.equal(skippedReport.status, 'checked');
  assert.equal(skippedReport.input_mode, 'source');
  assert.equal(skippedReport.validation, null);
  assert.equal(skippedReport.strict, true);

  put(directory, 'narrative.yaml', fs.readFileSync(manifestPath, 'utf8').replace('unexpected: true\n', ''));
  const valid = runCli([manifestPath, '--strict']);
  assert.equal(valid.status, 0, valid.stdout + valid.stderr);
  assert.match(valid.stdout, /Schema Errors: none[\s\S]*PASSED with[\s\S]*Rules:\s+8[\s\S]*PASSED: no issues found/);
});

test('reports a source load failure before rule evaluation', (context) => {
  const directory = createFixture(context, baseCleanFiles());
  put(directory, 'narrative.yaml', 'version: [unclosed');

  const result = runCli([directory, '--json']);
  assert.equal(result.status, 2, result.stdout + result.stderr);
  const report = JSON.parse(result.stdout);
  assert.equal(report.status, 'preflight_failed');
  assert.equal(report.passed, false);
  assert.equal(report.exit_code, 2);
  assert.equal(report.input_mode, 'source');
  assert.equal(report.rules_evaluated, false);
  assert.equal(report.validation.load_status, 'load_error');
  assert.equal(report.validation.findings[0].layer, 'load');

  const text = runCli([directory]);
  assert.equal(text.status, 2);
  assert.equal(text.stdout, '');
  assert.match(text.stderr, /Validation runner failed:[\s\S]*narrative\.yaml[\s\S]*Semantic rules were not evaluated\./);

  const skipped = runCli([directory, '--skip-preflight', '--json']);
  assert.equal(skipped.status, 2);
  assert.equal(JSON.parse(skipped.stdout).status, 'engine_error');
});

test('rejects a mistyped entity kind before strict rules can skip an isolated concept', (context) => {
  const files = baseCleanFiles();
  files.concepts.concepts.push({ id: 'C002', term: 'Isolated', definition: 'A disconnected concept.' });
  const directory = createFixture(context, files);
  const { model } = loadAndBuildNarrativeModel(directory);
  const entityIndex = model.entities.findIndex((entity) => entity.id === 'C002');
  model.entities[entityIndex].type = 'conecpt';
  put(directory, 'model.json', JSON.stringify(model));
  const result = runCli([path.join(directory, 'model.json'), '--strict', '--json']);
  const report = JSON.parse(result.stdout);
  assert.deepEqual([result.status, report.status, report.error?.message?.includes(`entities[${entityIndex}].type`)],
    [2, 'engine_error', true]);
});

for (const [timebox, suffix] of [
  [{ min: '5', target: '3', max: '1' }, '.min'],
  [null, ''],
  [{ max: Infinity }, '.max'],
]) {
  test(`rejects a malformed scene timebox (${suffix || 'container'}) before strict rule evaluation`, (context) => {
    const directory = createFixture(context, baseCleanFiles());
    const { model } = loadAndBuildNarrativeModel(directory);
    const entityIndex = model.entities.findIndex((entity) => entity.id === 'SC001');
    model.entities[entityIndex].data.timebox = timebox;
    const json = JSON.stringify(model, (_key, value) => value === Infinity ? 'nonfinite-test-number' : value);
    put(directory, 'model.json', json.replace('"nonfinite-test-number"', '1e999'));
    const result = runCli([path.join(directory, 'model.json'), '--strict', '--json']);
    const report = JSON.parse(result.stdout);
    assert.deepEqual([result.status, report.status,
      report.error?.message?.includes(`entities[${entityIndex}].data.timebox${suffix}`)], [2, 'engine_error', true]);
  });
}

test('checks a standalone snapshot and rejects malformed graph data and provenance', (context) => {
  const directory = createFixture(context, baseCleanFiles());
  const { model } = loadAndBuildNarrativeModel(directory);
  const snapshotPath = path.join(directory, 'model.json');
  put(directory, 'model.json', JSON.stringify(model));
  fs.unlinkSync(path.join(directory, 'narrative.yaml'));

  const valid = runCli([snapshotPath, '--strict', '--json']);
  assert.equal(valid.status, 0, valid.stdout + valid.stderr);
  const report = JSON.parse(valid.stdout);
  assert.equal(report.status, 'checked');
  assert.equal(report.input_mode, 'snapshot');
  assert.equal(report.validation, null);
  assert.equal(report.entities, model.entities.length);

  const invalidCases = [
    { change: (snapshot) => { delete snapshot.metadata.manifestFile; }, field: 'metadata.manifestFile' },
    { change: (snapshot) => { snapshot.metadata.schemaVersion = '9.0'; }, field: 'metadata.schemaVersion' },
    { change: (snapshot) => { snapshot.entities[0].location = null; }, field: 'entities[0].location' },
    { change: (snapshot) => { snapshot.entities[0].data = []; }, field: 'entities[0].data' },
    { change: (snapshot) => { snapshot.relations[0].source = 'absent'; }, field: 'relations[0].source' },
  ];
  for (const { change, field } of invalidCases) {
    const snapshot = structuredClone(model);
    change(snapshot);
    put(directory, 'model.json', JSON.stringify(snapshot));
    const result = runCli([snapshotPath, '--skip-preflight', '--rules', 'missing-pack', '--json']);
    assert.equal(result.status, 2, result.stdout + result.stderr);
    const failure = JSON.parse(result.stdout);
    assert.equal(failure.status, 'engine_error');
    assert.equal(failure.exit_code, 2);
    assert.ok(failure.error.message.includes(field), failure.error.message);
  }

  model.diagnostics.push({ code: 'missing_file', role: 'qa', message: 'Missing assurance/qa.yaml' });
  put(directory, 'model.json', JSON.stringify(model));
  const incomplete = runCli([snapshotPath, '--json']);
  assert.equal(incomplete.status, 2);
  assert.match(JSON.parse(incomplete.stdout).error.message, /broken plane pointer.*assurance\/qa\.yaml/);

  put(directory, 'model.json', '{');
  const malformed = runCli([snapshotPath, '--json']);
  assert.equal(malformed.status, 2);
  assert.match(JSON.parse(malformed.stdout).error.message, /Cannot read built model JSON/);
});

test('handles profiles, --rules-config alias, unavailable continuity coverage, legacy snapshots, and version boundary', (context) => {
  const dir = createFixture(context, baseCleanFiles());
  const manifestPath = path.join(dir, 'narrative.yaml');
  const manifest = YAML.parse(fs.readFileSync(manifestPath, 'utf8'));
  manifest.planes.knowledge.storyworld = 'knowledge/storyworld.yaml';
  put(dir, 'narrative.yaml', YAML.stringify(manifest));
  put(dir, 'knowledge/storyworld.yaml', YAML.stringify({
    version: '1.0.0',
    characters: [{ id: 'CHR001', name: 'Guide', appearances: [{ scene: 'SC001', presence: 'on_screen' }] }],
    story_events: [],
  }));

  // Auto mode detects storyworld -> resolves film profile, evaluates 8 base + 4 shared rules (12),
  // and reports the 5 Core-only continuity/telling-order providers explicitly as unavailable without failing.
  const autoRun = runCli([dir, '--strict', '--json']);
  assert.equal(autoRun.status, 0, autoRun.stdout + autoRun.stderr);
  const autoReport = JSON.parse(autoRun.stdout);
  assert.equal(autoReport.profile, 'auto');
  assert.equal(autoReport.effective_profile, 'film');
  assert.equal(autoReport.rules_loaded, 17);
  assert.equal(autoReport.rules_evaluated, 12);
  assert.equal(autoReport.rules_unavailable, 5);
  assert.deepEqual(
    autoReport.unavailable_rules.map((entry) => entry.id),
    [
      'character-entrance-after-need',
      'character-absent-from-event',
      'event-before-its-requirement',
      'fact_revealed_again',
      'account_before_knowledge',
    ],
  );
  assert.equal(autoReport.coverage.film, 'unavailable');
  assert.equal(autoReport.coverage.reason, 'provider_unavailable');

  // Explicit --lens for one of the four shared story-integrity checks succeeds in portable CLI.
  const sharedLensRun = runCli([dir, '--profile', 'base', '--lens', 'character_kinship_conflict', '--json']);
  assert.equal(sharedLensRun.status, 0, sharedLensRun.stdout + sharedLensRun.stderr);
  const sharedLensReport = JSON.parse(sharedLensRun.stdout);
  assert.equal(sharedLensReport.rules_loaded, 9);
  assert.equal(sharedLensReport.rules_evaluated, 9);
  assert.equal(sharedLensReport.rules_unavailable, 0);
  assert.ok(sharedLensReport.active_rules.includes('character_kinship_conflict'));

  // Explicit --lens for Core-only telling-order checks exits 2 with unavailable_provider.
  for (const coreOnlyLens of ['fact_revealed_again', 'account_before_knowledge']) {
    const coreOnlyRun = runCli([dir, '--lens', coreOnlyLens, '--json']);
    assert.equal(coreOnlyRun.status, 2, coreOnlyLens);
    assert.equal(JSON.parse(coreOnlyRun.stdout).error.code, 'unavailable_provider', coreOnlyLens);
  }

  // Explicit --profile base opts out of film rules completely.
  const baseRun = runCli([dir, '--profile', 'base', '--strict', '--json']);
  assert.equal(baseRun.status, 0, baseRun.stdout + baseRun.stderr);
  const baseReport = JSON.parse(baseRun.stdout);
  assert.equal(baseReport.effective_profile, 'base');
  assert.equal(baseReport.rules_loaded, 8);
  assert.equal(baseReport.rules_evaluated, 8);
  assert.equal(baseReport.rules_unavailable, 0);
  assert.equal(baseReport.coverage.film, 'not_applicable');

  // Explicit --profile film or explicit continuity --lens fails with exit 2 when providers are unavailable.
  const explicitFilm = runCli([dir, '--profile', 'film', '--json']);
  assert.equal(explicitFilm.status, 2);
  const explicitFilmReport = JSON.parse(explicitFilm.stdout);
  assert.equal(explicitFilmReport.status, 'engine_error');
  assert.equal(explicitFilmReport.error.code, 'unavailable_provider');
  assert.match(explicitFilmReport.error.message, /--profile auto.*--profile base.*--list/);

  const explicitLens = runCli([dir, '--lens', 'character-entrance-after-need', '--json']);
  assert.equal(explicitLens.status, 2);
  assert.equal(JSON.parse(explicitLens.stdout).error.code, 'unavailable_provider');

  // --rules-config works as an alias for --config and replaces model-local .narrative-lint.yaml.
  put(dir, '.narrative-lint.yaml', YAML.stringify({ profile: 'film' }));
  const overrideCfg = path.join(dir, 'override.yaml');
  put(dir, 'override.yaml', YAML.stringify({ profile: 'base' }));
  const aliasRun = runCli([dir, '--rules-config', overrideCfg, '--json']);
  assert.equal(aliasRun.status, 0, aliasRun.stdout + aliasRun.stderr);
  const aliasReport = JSON.parse(aliasRun.stdout);
  assert.equal(aliasReport.profile, 'base');
  assert.equal(aliasReport.profile_source, 'config');
  assert.equal(aliasReport.config_path, overrideCfg);

  // Explicit --profile overrides config.profile (precedence: explicit > config > auto).
  const precedenceRun = runCli([dir, '--profile', 'base', '--json']);
  assert.equal(precedenceRun.status, 0, precedenceRun.stdout + precedenceRun.stderr);
  assert.equal(JSON.parse(precedenceRun.stdout).profile_source, 'explicit');

  // Legacy snapshot (without semantic_facts): auto evaluates 8 base rules and reports unavailable film coverage;
  // explicit --profile film exits 2 with unavailable_facts.
  const { model } = loadAndBuildNarrativeModel(dir);
  const legacyModel = structuredClone(model);
  delete legacyModel.semantic_facts;
  const legacyPath = path.join(dir, 'legacy-model.json');
  put(dir, 'legacy-model.json', JSON.stringify(legacyModel));

  const legacyAuto = runCli([legacyPath, '--config', overrideCfg, '--profile', 'auto', '--json']);
  assert.equal(legacyAuto.status, 0, legacyAuto.stdout + legacyAuto.stderr);
  const legacyAutoReport = JSON.parse(legacyAuto.stdout);
  assert.equal(legacyAutoReport.facts_version, null);
  assert.equal(legacyAutoReport.rules_loaded, 8);
  assert.equal(legacyAutoReport.rules_evaluated, 8);
  assert.equal(legacyAutoReport.coverage.film, 'unavailable');
  assert.equal(legacyAutoReport.coverage.reason, 'missing_semantic_facts');

  const legacyFilm = runCli([legacyPath, '--profile', 'film', '--json']);
  assert.equal(legacyFilm.status, 2);
  assert.equal(JSON.parse(legacyFilm.stdout).error.code, 'unavailable_facts');

  // Unknown semantic_facts.version -> clear exit 2 diagnostic.
  const futureModel = JSON.parse(JSON.stringify(model));
  futureModel.semantic_facts.version = 2;
  const futurePath = path.join(dir, 'future-model.json');
  put(dir, 'future-model.json', JSON.stringify(futureModel));
  const futureRun = runCli([futurePath, '--json']);
  assert.equal(futureRun.status, 2);
  assert.match(JSON.parse(futureRun.stdout).error.message, /semantic_facts\.version/);

  // Unknown profile, lens, or rule ID in config -> exit 2.
  assert.equal(runCli([dir, '--profile', 'bogus', '--json']).status, 2);
  assert.equal(runCli([dir, '--lens', 'bogus-lens', '--json']).status, 2);
  const badRuleCfg = path.join(dir, 'bad-rule.yaml');
  put(dir, 'bad-rule.yaml', YAML.stringify({ rules: { 'unknown-rule-id': 'error' } }));
  const badRuleRun = runCli([dir, '--config', badRuleCfg, '--json']);
  assert.equal(badRuleRun.status, 2);
  assert.equal(JSON.parse(badRuleRun.stdout).error.code, 'unknown_rule');
});

test('validates the full semantic_facts v1 shape and rejects malformed v1 facts with exit 2', (context) => {
  const dir = createFixture(context, baseCleanFiles());
  const { model } = loadAndBuildNarrativeModel(dir);
  const snapshotPath = path.join(dir, 'malformed-facts.json');

  /** @type {Array<{ label: string, mutate: (facts: Record<string, any>) => void, expectedField: string }>} */
  const malformedCases = [
    {
      label: 'invalid timing.reason when untimed',
      mutate: (facts) => {
        facts.timing = { available: false, reason: 'broken', diagnostic: 'timing_unavailable_untimed' };
        facts.availability.timing = 'unavailable';
      },
      expectedField: 'timing.reason',
    },
    {
      label: 'non-null timing.reason when timed',
      mutate: (facts) => {
        facts.timing = { available: true, reason: 'untimed', diagnostic: null };
      },
      expectedField: 'timing.reason',
    },
    {
      label: 'timing availability mismatch',
      mutate: (facts) => {
        facts.timing = { available: false, reason: 'untimed', diagnostic: 'timing_unavailable_untimed' };
        facts.availability.timing = 'defined';
      },
      expectedField: 'availability.timing',
    },
    {
      label: 'invalid selection.order_source',
      mutate: (facts) => {
        facts.selection.order_source = 'arbitrary';
      },
      expectedField: 'selection.order_source',
    },
    {
      label: 'non-array selection.scene_order',
      mutate: (facts) => {
        facts.selection.scene_order = 'SC001';
      },
      expectedField: 'selection.scene_order',
    },
    {
      label: 'malformed selection.variants entry',
      mutate: (facts) => {
        facts.selection.variants = { DLV001: { scene_ids: [42], language: null } };
      },
      expectedField: 'selection.variants.DLV001.scene_ids',
    },
    {
      label: 'invalid availability.graph',
      mutate: (facts) => {
        facts.availability.graph = 'unavailable';
      },
      expectedField: 'availability.graph',
    },
    {
      label: 'invalid availability.storyworld_continuity',
      mutate: (facts) => {
        facts.availability.storyworld_continuity = 'partial';
      },
      expectedField: 'availability.storyworld_continuity',
    },
    {
      label: 'non-object source_files',
      mutate: (facts) => {
        facts.source_files = null;
      },
      expectedField: 'source_files',
    },
  ];

  for (const testCase of malformedCases) {
    const mutated = JSON.parse(JSON.stringify(model));
    testCase.mutate(mutated.semantic_facts);

    assert.throws(
      () => validateSemanticFacts(mutated.semantic_facts),
      (error) =>
        error instanceof NarrativeSemanticInputError &&
        error.code === 'invalid_semantic_facts' &&
        error.message.includes(testCase.expectedField),
      `validateSemanticFacts should reject ${testCase.label}`,
    );

    put(dir, 'malformed-facts.json', JSON.stringify(mutated));
    const cliRun = runCli([snapshotPath, '--json']);
    assert.equal(cliRun.status, 2, `CLI should exit 2 for ${testCase.label}: ${cliRun.stdout}${cliRun.stderr}`);
    const report = JSON.parse(cliRun.stdout);
    assert.equal(report.status, 'engine_error');
    assert.equal(report.error.code, 'invalid_semantic_facts');
    assert.ok(report.error.message.includes(testCase.expectedField), report.error.message);
  }
});

test('resolves variant scene_order and language from semantic_facts and reports missing variant route facts explicitly', (context) => {
  const files = baseCleanFiles();
  files.scenes.scenes.push({
    id: 'SC002',
    title: 'Second Scene',
    role: 'payoff',
    timebox: { min: 0.5, target: 1, max: 2 },
    supports_goals: ['G001'],
    covers: { claims: ['CLM001'] },
  });
  files.variants = {
    version: '1.0.0',
    variants: [
      {
        id: 'DLV001',
        name: 'Default EN',
        language: 'en-US',
        scene_selection: { scene_ids: ['SC001', 'SC002'] },
      },
      {
        id: 'DLV002',
        name: 'Reversed PL',
        language: 'pl-PL',
        scene_selection: { scene_ids: ['SC002', 'SC001'] },
      },
    ],
  };

  const dir = createFixture(context, files);
  const customVariantRun = runCli([dir, '--profile', 'base', '--variant', 'DLV002', '--json']);
  assert.equal(customVariantRun.status, 0, customVariantRun.stdout + customVariantRun.stderr);
  const customReport = JSON.parse(customVariantRun.stdout);
  assert.deepEqual(customReport.selected_scope, {
    variant_id: 'DLV002',
    language: 'pl-PL',
    order_source: 'variant.scene_ids',
    scene_order: ['SC002', 'SC001'],
    route_facts_status: 'defined',
    route_facts_reason: null,
    available_variants: ['DLV001', 'DLV002'],
    available_languages: ['en-US', 'pl-PL'],
    variant_omission_reason: null,
    language_omission_reason: null,
  });

  // Snapshot lacking per-variant route facts reports unavailable route facts instead of falling back.
  const { model } = loadAndBuildNarrativeModel(dir);
  const stripped = JSON.parse(JSON.stringify(model));
  delete stripped.semantic_facts.selection.variants;
  const strippedPath = path.join(dir, 'stripped-variants.json');
  put(dir, 'stripped-variants.json', JSON.stringify(stripped));

  const missingRoutesRun = runCli([strippedPath, '--profile', 'base', '--variant', 'DLV002', '--json']);
  assert.equal(missingRoutesRun.status, 0, missingRoutesRun.stdout + missingRoutesRun.stderr);
  const missingRoutesReport = JSON.parse(missingRoutesRun.stdout);
  assert.deepEqual(missingRoutesReport.selected_scope, {
    variant_id: 'DLV002',
    language: null,
    order_source: null,
    scene_order: [],
    route_facts_status: 'unavailable',
    route_facts_reason: 'missing_variant_route_facts',
    available_variants: ['DLV001', 'DLV002'],
    available_languages: ['en-US', 'pl-PL'],
    variant_omission_reason: null,
    language_omission_reason: 'missing_variant_route_facts',
  });
});

test('reports partial film coverage when a continuity provider returns incomplete/partial results while keeping strict semantics', (context) => {
  const dir = createFixture(context, baseCleanFiles());
  const manifestPath = path.join(dir, 'narrative.yaml');
  const manifest = YAML.parse(fs.readFileSync(manifestPath, 'utf8'));
  manifest.planes.knowledge.storyworld = 'knowledge/storyworld.yaml';
  put(dir, 'narrative.yaml', YAML.stringify(manifest));
  put(dir, 'knowledge/storyworld.yaml', YAML.stringify({
    version: '1.0.0',
    characters: [{ id: 'CHR001', name: 'Guide', appearances: [{ scene: 'SC001', presence: 'on_screen' }] }],
    story_events: [],
  }));

  const { model } = loadAndBuildNarrativeModel(dir);
  const facts = JSON.parse(JSON.stringify(model.semantic_facts));
  facts.availability.storyworld_continuity = 'defined';

  const providers = new Map([
    [
      'character-entrance-after-need',
      () => [
        {
          ruleId: 'character-entrance-after-need',
          severity: /** @type {'warn'} */ ('warn'),
          code: 'lens_character_entrance_incomplete',
          status: /** @type {'incomplete'} */ ('incomplete'),
          coverage: /** @type {'partial'} */ ('partial'),
          message: 'Graph search exhausted configuration budget (1/1).',
          entityId: 'EVT001',
          targetId: 'CHR001',
          file: 'knowledge/storyworld.yaml',
          path: 'story_events[0].required_characters',
        },
      ],
    ],
    ['character-absent-from-event', () => []],
    ['event-before-its-requirement', () => []],
    ['fact_revealed_again', () => []],
    ['account_before_knowledge', () => []],
  ]);

  const nonStrict = evaluateNarrativeSemantics({
    model,
    semanticFacts: facts,
    rules: [],
    includeBuiltinCustomRules: true,
    profile: 'film',
    strict: false,
    providers,
  });
  assert.deepEqual(nonStrict.coverage, {
    film: 'partial',
    reason: 'search_budget_exhausted',
    incomplete_rules: ['character-entrance-after-need'],
  });
  assert.equal(nonStrict.passed, true);
  assert.equal(nonStrict.exit_code, 0);
  assert.equal(nonStrict.counts.warn, 1);
  assert.equal(nonStrict.issues[0].status, 'incomplete');
  assert.equal(nonStrict.issues[0].coverage, 'partial');

  const strict = evaluateNarrativeSemantics({
    model,
    semanticFacts: facts,
    rules: [],
    includeBuiltinCustomRules: true,
    profile: 'film',
    strict: true,
    providers,
  });
  assert.deepEqual(strict.coverage, nonStrict.coverage);
  assert.equal(strict.passed, false);
  assert.equal(strict.exit_code, 1);
});

test('readable baseline-invalid source supports --skip-preflight for clean and failing semantics, and compares legacy vs current snapshots', (context) => {
  const cleanInvalid = baseCleanFiles();
  cleanInvalid.manifest = { unexpected: true };
  const cleanDir = createFixture(context, cleanInvalid);

  // Default preflight fails baseline and skips semantic rule evaluation (exit 1).
  const defaultPreflight = runCli([cleanDir, '--json']);
  assert.equal(defaultPreflight.status, 1, defaultPreflight.stdout + defaultPreflight.stderr);
  const preflightReport = JSON.parse(defaultPreflight.stdout);
  assert.equal(preflightReport.status, 'preflight_failed');
  assert.equal(preflightReport.rules_evaluated, false);
  assert.equal(preflightReport.passed, false);
  assert.equal(preflightReport.issues, undefined);

  // With --skip-preflight on the same readable baseline-invalid source: clean semantics exit 0.
  const skippedClean = runCli([cleanDir, '--skip-preflight', '--strict', '--json']);
  assert.equal(skippedClean.status, 0, skippedClean.stdout + skippedClean.stderr);
  const skippedCleanReport = JSON.parse(skippedClean.stdout);
  assert.equal(skippedCleanReport.status, 'checked');
  assert.equal(skippedCleanReport.validation, null);
  assert.equal(skippedCleanReport.passed, true);
  assert.deepEqual(skippedCleanReport.counts, { error: 0, warn: 0, info: 0 });

  // Add a semantic warning to the readable baseline-invalid source:
  // default preflight still skips (exit 1), while --skip-preflight --strict fails semantics (exit 1).
  const failingInvalid = baseCleanFiles();
  failingInvalid.manifest = { unexpected: true };
  failingInvalid.concepts.concepts.push({ id: 'C002', term: 'Isolated Concept', definition: 'Unlinked.' });
  const failingDir = createFixture(context, failingInvalid);

  const defaultPreflightFailing = runCli([failingDir, '--strict', '--json']);
  assert.equal(defaultPreflightFailing.status, 1);
  assert.equal(JSON.parse(defaultPreflightFailing.stdout).rules_evaluated, false);

  const skippedFailingNonStrict = runCli([failingDir, '--skip-preflight', '--json']);
  assert.equal(skippedFailingNonStrict.status, 0, skippedFailingNonStrict.stdout + skippedFailingNonStrict.stderr);
  const skippedFailingNonStrictReport = JSON.parse(skippedFailingNonStrict.stdout);
  assert.equal(skippedFailingNonStrictReport.validation, null);
  assert.equal(skippedFailingNonStrictReport.counts.warn, 1);
  assert.equal(skippedFailingNonStrictReport.passed, true);

  const skippedFailingStrict = runCli([failingDir, '--skip-preflight', '--strict', '--json']);
  assert.equal(skippedFailingStrict.status, 1, skippedFailingStrict.stdout + skippedFailingStrict.stderr);
  const skippedFailingStrictReport = JSON.parse(skippedFailingStrict.stdout);
  assert.equal(skippedFailingStrictReport.status, 'checked');
  assert.equal(skippedFailingStrictReport.validation, null);
  assert.equal(skippedFailingStrictReport.passed, false);
  assert.equal(skippedFailingStrictReport.counts.warn, 1);

  // Unreadable malformed YAML still fails to load with exit 2 even under --skip-preflight.
  put(failingDir, 'knowledge/concepts.yaml', 'concepts:\n  - [unclosed\n');
  const unreadableSkipped = runCli([failingDir, '--skip-preflight', '--json']);
  assert.equal(unreadableSkipped.status, 2);
  assert.equal(JSON.parse(unreadableSkipped.stdout).status, 'engine_error');

  // Compare a legacy JSON snapshot (without semantic_facts) against a current v1 snapshot.
  const storyDir = createFixture(context, baseCleanFiles());
  const manifestPath = path.join(storyDir, 'narrative.yaml');
  const manifest = YAML.parse(fs.readFileSync(manifestPath, 'utf8'));
  manifest.planes.knowledge.storyworld = 'knowledge/storyworld.yaml';
  put(storyDir, 'narrative.yaml', YAML.stringify(manifest));
  put(storyDir, 'knowledge/storyworld.yaml', YAML.stringify({
    version: '1.0.0',
    characters: [{ id: 'CHR001', name: 'Guide', appearances: [{ scene: 'SC001', presence: 'on_screen' }] }],
    story_events: [],
  }));

  const { model: currentModel } = loadAndBuildNarrativeModel(storyDir);
  const currentPath = path.join(storyDir, 'current-snapshot.json');
  put(storyDir, 'current-snapshot.json', JSON.stringify(currentModel));

  const legacyModel = JSON.parse(JSON.stringify(currentModel));
  delete legacyModel.semantic_facts;
  const legacyPath = path.join(storyDir, 'legacy-snapshot.json');
  put(storyDir, 'legacy-snapshot.json', JSON.stringify(legacyModel));

  const currentAuto = runCli([currentPath, '--json']);
  const legacyAuto = runCli([legacyPath, '--json']);
  assert.equal(currentAuto.status, 0, currentAuto.stdout + currentAuto.stderr);
  assert.equal(legacyAuto.status, 0, legacyAuto.stdout + legacyAuto.stderr);
  const currentReport = JSON.parse(currentAuto.stdout);
  const legacyReport = JSON.parse(legacyAuto.stdout);

  assert.equal(currentReport.validation, null);
  assert.equal(legacyReport.validation, null);
  assert.equal(currentReport.facts_version, 1);
  assert.equal(legacyReport.facts_version, null);
  assert.equal(currentReport.effective_profile, 'film');
  assert.equal(currentReport.coverage.film, 'unavailable');
  assert.equal(currentReport.coverage.reason, 'provider_unavailable');
  assert.equal(legacyReport.effective_profile, 'base');
  assert.equal(legacyReport.coverage.film, 'unavailable');
  assert.equal(legacyReport.coverage.reason, 'missing_semantic_facts');
  assert.deepEqual(currentReport.counts, legacyReport.counts);
  assert.deepEqual(currentReport.issues, legacyReport.issues);

  const legacyBase = runCli([legacyPath, '--profile', 'base', '--json']);
  assert.equal(legacyBase.status, 0, legacyBase.stdout + legacyBase.stderr);
  assert.equal(JSON.parse(legacyBase.stdout).passed, true);

  const legacyFilm = runCli([legacyPath, '--profile', 'film', '--json']);
  assert.equal(legacyFilm.status, 2);
  const legacyFilmReport = JSON.parse(legacyFilm.stdout);
  assert.equal(legacyFilmReport.status, 'engine_error');
  assert.equal(legacyFilmReport.passed, false);
  assert.equal(legacyFilmReport.error.code, 'unavailable_facts');
});

test('computes timing-aware and override-aware counts on untimed film models and runs shared checks on snapshots', async (context) => {
  const dir = createFixture(context, {
    manifest: { schemaVersion: '1.8.14' },
    intent: {
      version: '1.0.0',
      topic_statement: 'Untimed story fixture for rule counts.',
      audience: { level: 'beginner' },
      constraints: { language: 'en-US', format: 'reading_outline' },
      north_star: { statement: 'Track every story fact and relation.' },
      goals: [{ id: 'G001', statement: 'Follow the tale', priority: 'must' }],
    },
    scenes: {
      version: '1.0.0',
      narrative_arc: 'journey',
      timing: 'untimed',
      scenes: [
        { id: 'SC001', title: 'Opening', role: 'setup', supports_goals: ['G001'], covers: {} },
      ],
    },
  });
  const manifestPath = path.join(dir, 'narrative.yaml');
  const manifest = YAML.parse(fs.readFileSync(manifestPath, 'utf8'));
  manifest.planes.knowledge.storyworld = 'knowledge/storyworld.yaml';
  put(dir, 'narrative.yaml', YAML.stringify(manifest));
  put(dir, 'knowledge/storyworld.yaml', YAML.stringify({
    version: '1.0.0',
    characters: [
      { id: 'CHR001', name: 'Mara', appearances: [{ scene: 'SC001', presence: 'on_screen' }] },
      { id: 'CHR002', name: 'Tomas', appearances: [{ scene: 'SC001', presence: 'on_screen' }] },
    ],
    character_relations: [
      { id: 'CRL001', from_character_ref: 'CHR001', to_character_ref: 'CHR002', kind: 'parent_of' },
      { id: 'CRL002', from_character_ref: 'CHR001', to_character_ref: 'CHR002', kind: 'sibling_of' },
    ],
    story_facts: [
      { id: 'FCT001', statement: 'The key is brass.' },
    ],
    story_events: [],
  }));

  // Build snapshot (contains story_fact entities) and run portable CLI in auto mode.
  const { model } = loadAndBuildNarrativeModel(dir);
  const snapshotPath = path.join(dir, 'untimed-story.json');
  put(dir, 'untimed-story.json', JSON.stringify(model));

  const autoRun = runCli([snapshotPath, '--json']);
  assert.equal(autoRun.status, 0, autoRun.stdout + autoRun.stderr);
  const autoReport = JSON.parse(autoRun.stdout);
  assert.equal(autoReport.effective_profile, 'film');
  assert.deepEqual(autoReport.timing, {
    available: false,
    reason: 'untimed',
    diagnostic: 'timing_unavailable_untimed',
  });
  assert.equal(autoReport.rules_loaded, 17);
  assert.equal(autoReport.rules_disabled, 0);
  assert.equal(autoReport.rules_unavailable, 6);
  assert.equal(autoReport.rules_evaluated, 11);
  assert.deepEqual(
    autoReport.unavailable_rules.map((entry) => entry.id),
    [
      'timebox-ordering',
      'character-entrance-after-need',
      'character-absent-from-event',
      'event-before-its-requirement',
      'fact_revealed_again',
      'account_before_knowledge',
    ],
  );
  assert.deepEqual(
    autoReport.issues.map((issue) => issue.ruleId).sort(),
    ['character_kinship_conflict', 'story_fact_unused'],
  );

  // Disabling one shared rule and one Core-only rule updates skipped_rules, unavailable_rules, and rules_evaluated.
  const cfgPath = path.join(dir, 'disable-rules.yaml');
  put(dir, 'disable-rules.yaml', YAML.stringify({
    rules: {
      character_kinship_conflict: 'off',
      fact_revealed_again: 'off',
    },
  }));
  const disabledRun = runCli([snapshotPath, '--config', cfgPath, '--json']);
  assert.equal(disabledRun.status, 0, disabledRun.stdout + disabledRun.stderr);
  const disabledReport = JSON.parse(disabledRun.stdout);
  assert.equal(disabledReport.rules_loaded, 17);
  assert.equal(disabledReport.rules_disabled, 2);
  assert.equal(disabledReport.rules_unavailable, 5);
  assert.equal(disabledReport.rules_evaluated, 10);
  assert.deepEqual(
    disabledReport.skipped_rules,
    [
      { id: 'character_kinship_conflict', reason: 'disabled' },
      { id: 'fact_revealed_again', reason: 'disabled' },
    ],
  );
  assert.deepEqual(
    disabledReport.issues.map((issue) => issue.ruleId),
    ['story_fact_unused'],
  );

  // Explicit --profile film with all 5 Core-only providers supplied evaluates all 16 available rules on untimed film.
  const modelWithContinuityFacts = structuredClone(model);
  modelWithContinuityFacts.semantic_facts.availability.storyworld_continuity = 'defined';
  const stubProviders = new Map([
    ['character-entrance-after-need', () => []],
    ['character-absent-from-event', () => []],
    ['event-before-its-requirement', () => []],
    ['fact_revealed_again', () => []],
    ['account_before_knowledge', () => []],
  ]);
  const withProviders = await runNarrativeSemanticCheck(modelWithContinuityFacts, {
    profile: 'film',
    providers: stubProviders,
  });
  assert.equal(withProviders.rules_loaded, 17);
  assert.equal(withProviders.rules_unavailable, 1);
  assert.equal(withProviders.rules_evaluated, 16);
  assert.deepEqual(withProviders.unavailable_rules, [
    { id: 'timebox-ordering', reason: 'timing_unavailable_untimed' },
  ]);
  assert.deepEqual(withProviders.coverage, { film: 'complete' });
  assert.deepEqual(
    withProviders.issues.map((issue) => issue.ruleId).sort(),
    ['character_kinship_conflict', 'story_fact_unused'],
  );
});

test('story_fact_unused counts false_beliefs and dramatic_promises answer_fact_ref, and event_cause_not_real flags alleged causes', async (context) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'narrative-semantic-'));
  context.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  put(dir, 'narrative.yaml', YAML.stringify({
    version: '1.0.0',
    schemaVersion: '1.8.15',
    id: 'NAR001',
    name: 'Ferry integrity',
    planes: {
      intent: 'intent/intent.yaml',
      knowledge: {
        concepts: 'knowledge/concepts.yaml',
        claims: 'knowledge/claims.yaml',
        storyworld: 'knowledge/storyworld.yaml',
      },
      orchestration: { scenes: 'orchestration/scenes.yaml' },
    },
  }));
  put(dir, 'intent/intent.yaml', YAML.stringify({
    version: '1.0.0',
    format: 'film',
    goals: [{ id: 'G001', description: 'Tell the ferry story.' }],
    audience: { primary: 'Readers', assumed_knowledge: [] },
    constraints: { language: 'en-US' },
  }));
  put(dir, 'knowledge/concepts.yaml', YAML.stringify({
    version: '1.0.0',
    concepts: [{ id: 'C001', term: 'Ferry', definition: 'A river crossing boat.' }],
  }));
  put(dir, 'knowledge/claims.yaml', YAML.stringify({
    version: '1.0.0',
    claims: [{ id: 'CLM001', statement: 'The ferry is hidden.', type: 'core', concepts: ['C001'] }],
  }));
  put(dir, 'orchestration/scenes.yaml', YAML.stringify({
    version: '1.0.0',
    narrative_arc: 'journey',
    dramatic_promises: [
      {
        id: 'PRM001',
        prompt: 'Who forged the permits?',
        opened_in_scene_ref: 'SC001',
        expectation: 'answer',
        closed_in_scene_refs: ['SC001'],
        answer_fact_ref: 'FCT002',
      },
    ],
    scenes: [
      {
        id: 'SC001',
        title: 'Quay',
        role: 'hook',
        supports_goals: ['G001'],
        covers: { claims: ['CLM001'], concepts: ['C001'] },
      },
    ],
  }));
  put(dir, 'knowledge/storyworld.yaml', YAML.stringify({
    version: '1.0.0',
    characters: [
      { id: 'CHR001', name: 'Mira', appearances: [{ scene: 'SC001', presence: 'on_screen' }] },
    ],
    story_facts: [
      { id: 'FCT001', statement: 'The ferry is hidden in the reeds.' },
      { id: 'FCT002', statement: 'The Patrol forged the permits.' },
      { id: 'FCT003', statement: 'An unused rumour nobody mentions.' },
    ],
    story_events: [
      {
        id: 'EVT001',
        title: 'Wreckage reaches the quay',
        occurs_in: 'SC001',
        false_beliefs: [
          { fact_ref: 'FCT001', belief: 'The ferry sank.', audience: true, character_refs: ['CHR001'] },
        ],
      },
      {
        id: 'EVT002',
        title: 'Someone cut the mooring cable',
        untold: 'off_screen',
        modality: 'alleged',
      },
      {
        id: 'EVT003',
        title: 'The ferry drifts away',
        occurs_in: 'SC001',
        requires_events: [{ event_ref: 'EVT002', kind: 'cause' }],
      },
      {
        id: 'EVT004',
        title: 'Mira searches the bank',
        occurs_in: 'SC001',
        requires_events: [{ event_ref: 'EVT002', kind: 'motivation' }],
      },
    ],
  }));

  const { model } = loadAndBuildNarrativeModel(dir);
  const report = await runNarrativeSemanticCheck(model);

  const unusedIssues = report.issues.filter((issue) => issue.ruleId === 'story_fact_unused');
  assert.deepEqual(
    unusedIssues.map((issue) => ({ entityId: issue.entityId, severity: issue.severity, path: issue.path })),
    [{ entityId: 'FCT003', severity: 'warn', path: 'story_facts[2]' }],
  );

  const causeIssues = report.issues.filter((issue) => issue.ruleId === 'event_cause_not_real');
  assert.deepEqual(
    causeIssues.map((issue) => ({ entityId: issue.entityId, targetId: issue.targetId, severity: issue.severity, path: issue.path })),
    [{ entityId: 'EVT003', targetId: 'EVT002', severity: 'warn', path: 'story_events[2].requires_events[0]' }],
  );
});

test('emits unpinned notice on source checks with and without --skip-preflight, unaffected by --strict, and stays silent on model.json', (context) => {
  const dir = createFixture(context, {
    intent: {
      version: '1.0.0',
      topic_statement: 'Check unpinned semantic notices cleanly.',
      audience: { level: 'intermediate', roles: ['developer'] },
      goals: [{ id: 'G001', statement: 'Verify notices.', priority: 'must' }],
      constraints: { format: 'lecture', language: 'en-US', duration_minutes: 10 },
      north_star: { statement: 'One validated model.' },
    },
    concepts: {
      version: '1.0.0',
      concepts: [{ id: 'C001', term: 'Notice', definition: 'Separate from verdict.' }],
    },
    claims: {
      version: '1.0.0',
      claims: [{
        id: 'CLM001',
        title: 'Notices do not fail strict mode',
        strength: 'strong',
        supports_goals: ['G001'],
        key_terms: ['C001'],
        evidence_refs: ['E001'],
      }],
    },
    evidence: {
      version: '1.0.0',
      evidence: [{
        id: 'E001',
        title: 'Proof',
        kind: 'benchmark',
        citation: 'Verified run.',
        backs_claims: ['CLM001'],
      }],
    },
    scenes: {
      version: '1.0.0',
      narrative_arc: 'problem_solution',
      scenes: [{
        id: 'SC001',
        title: 'Opening',
        role: 'hook',
        timebox: { target: 10 },
        supports_goals: ['G001'],
        covers: { concepts: ['C001'], claims: ['CLM001'], evidence: ['E001'] },
      }],
    },
    variants: {
      version: '1.0.0',
      variants: [{
        id: 'DLV001',
        name: 'Default',
        language: 'en-US',
        confidentiality: 'public',
        duration_minutes: 10,
        scene_selection: { scene_ids: ['SC001'] },
      }],
    },
  });
  const manifestPath = path.join(dir, 'narrative.yaml');
  const manifest = YAML.parse(fs.readFileSync(manifestPath, 'utf8'));
  delete manifest.schemaVersion;
  fs.writeFileSync(manifestPath, YAML.stringify(manifest), 'utf8');

  const preflightStrict = runCli([dir, '--strict']);
  assert.equal(preflightStrict.status, 0, preflightStrict.stdout + preflightStrict.stderr);
  assert.match(preflightStrict.stdout, /^Notice: narrative\.yaml has no schemaVersion, and its planes list files as releases up to 1\.8\.15 do\./u);

  const skipPreflightStrict = runCli([dir, '--skip-preflight', '--strict']);
  assert.equal(skipPreflightStrict.status, 0, skipPreflightStrict.stdout + skipPreflightStrict.stderr);
  assert.match(skipPreflightStrict.stderr, /Notice: narrative\.yaml has no schemaVersion, and its planes list files as releases up to 1\.8\.15 do\./u);

  const skipPreflightJson = runCli([dir, '--skip-preflight', '--strict', '--json']);
  assert.equal(skipPreflightJson.status, 0, skipPreflightJson.stderr);
  const parsed = JSON.parse(skipPreflightJson.stdout);
  assert.equal(parsed.passed, true);
  assert.equal(parsed.notices?.length, 1);
  assert.equal(parsed.notices[0].code, 'schema_version_missing');

  const snapshotPath = path.join(dir, 'model.json');
  const { model } = loadAndBuildNarrativeModel(dir);
  fs.writeFileSync(snapshotPath, `${JSON.stringify(model)}\n`, 'utf8');
  const snapshotRun = runCli([snapshotPath, '--strict']);
  assert.equal(snapshotRun.status, 0, snapshotRun.stdout + snapshotRun.stderr);
  assert.equal(snapshotRun.stderr, '');
  assert.doesNotMatch(snapshotRun.stdout, /schemaVersion/u);
});

test('1.9.0 split model exposes structure.slices, scene-owned presence in scene_bearer_absent, and path-derived variant scenes in unused-scene-in-variants', async (t) => {
  const bundlePath = path.resolve(CHECKER_DIR, '..', 'validator', 'contract-190.cases.json');
  const bundle = JSON.parse(fs.readFileSync(bundlePath, 'utf8'));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'narrative-semantic-190-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [relPath, text] of Object.entries(bundle.stories['story-1.9.0-split'])) {
    put(dir, relPath, text);
  }

  const built = loadAndBuildNarrativeModel(dir);
  const { toNarrativeCheckableModel } = await import('./adapter.mjs');
  const adapted = toNarrativeCheckableModel(built.model);
  assert.deepEqual(
    adapted.checkableModel.structure.slices.map((s) => s.id),
    ['festival', 'workshop'],
  );
  const sc003 = adapted.checkableModel.entities.find((e) => e.id === 'SC003');
  assert.deepEqual(sc003?.slices, ['workshop']);

  const clean = await runNarrativeSemanticCheck(built.model, { profile: 'auto' });
  assert.equal(
    clean.issues.some((i) => i.ruleId === 'scene_bearer_absent'),
    false,
    'scene-owned appearances satisfy scene_bearer_absent on clean 1.9.0 split story',
  );
  assert.equal(
    clean.issues.some((i) => i.ruleId === 'unused-scene-in-variants'),
    false,
    'path-derived variant scenes satisfy unused-scene-in-variants',
  );

  // Drop CHR001 appearance from SC001 -> scene_bearer_absent fires for SC001 intent
  const scenesPath = path.join(dir, 'scenes.yaml');
  const scenesDoc = YAML.parse(fs.readFileSync(scenesPath, 'utf8'));
  scenesDoc.scenes[0].appearances = scenesDoc.scenes[0].appearances.filter((a) => a.character_ref !== 'CHR001');
  fs.writeFileSync(scenesPath, YAML.stringify(scenesDoc), 'utf8');
  const absentResult = await runNarrativeSemanticCheck(loadAndBuildNarrativeModel(dir).model, { profile: 'auto' });
  assert.equal(
    absentResult.issues.some((i) => i.ruleId === 'scene_bearer_absent' && i.entityId === 'SC001' && i.targetId === 'CHR001'),
    true,
    'removing scene-owned appearance triggers scene_bearer_absent',
  );
});
