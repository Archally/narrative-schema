// @ts-check
// Portable conformance tests for the standalone Narrative v1 validator.
// Runs in both the deployed public repository and the source tree without external fixtures.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import {
  collectGraphFindings,
  formatValidationReportText,
  parseStandaloneCliArgs,
  resolveDefaultSchemasDir,
  resolveScenesSchemaUrn,
  validateNarrative,
} from './index.mjs';
import { deckPartGoals } from './core/record-titles.mjs';

const VALIDATOR_DIR = path.dirname(fileURLToPath(import.meta.url));
const CLI_PATH = path.join(VALIDATOR_DIR, 'cli.mjs');
const SCHEMAS_DIR = resolveDefaultSchemasDir(VALIDATOR_DIR);
const DEPLOYED_EXAMPLE = path.resolve(VALIDATOR_DIR, '..', '..', 'examples', 'public-deck');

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
 * Create a minimal valid synthetic Narrative v1 model inside a temporary directory.
 *
 * @param {import('node:test').TestContext} context
 * @param {{ withGraph?: boolean }} [options]
 */
function createMinimalModel(context, options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'narrative-validator-'));
  context.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  put(dir, 'narrative.yaml', YAML.stringify({
    version: '1.0.0',
    id: 'N001',
    name: 'Synthetic Conformance Model',
    planes: {
      intent: { folder: 'intent', intent: 'intent/intent.yaml' },
      knowledge: {
        folder: 'knowledge',
        concepts: 'knowledge/concepts.yaml',
        claims: 'knowledge/claims.yaml',
        evidence: 'knowledge/evidence.yaml',
      },
      orchestration: { folder: 'orchestration', scenes: 'orchestration/scenes.yaml' },
      delivery: { folder: 'delivery', variants: 'delivery/variants.yaml' },
      assurance: { folder: 'assurance' },
    },
  }));

  put(dir, 'intent/intent.yaml', YAML.stringify({
    version: '1.0.0',
    topic_statement: 'Validate a synthetic Narrative model cleanly.',
    audience: {
      level: 'intermediate',
      roles: ['developer'],
    },
    goals: [
      { id: 'G001', statement: 'Understand the model structure', priority: 'must' },
    ],
    constraints: {
      format: 'lecture',
      language: 'en-US',
      duration_minutes: 10,
    },
    north_star: {
      statement: 'One validated Narrative source.',
    },
  }));

  put(dir, 'knowledge/concepts.yaml', YAML.stringify({
    version: '1.0.0',
    concepts: [
      { id: 'C001', term: 'Narrative Model', definition: 'A structured YAML model of an argument.' },
    ],
  }));

  put(dir, 'knowledge/claims.yaml', YAML.stringify({
    version: '1.0.0',
    claims: [
      {
        id: 'CLM001',
        title: 'Structured models validate deterministically',
        strength: 'strong',
        supports_goals: ['G001'],
        key_terms: ['C001'],
        evidence_refs: ['E001'],
      },
    ],
  }));

  put(dir, 'knowledge/evidence.yaml', YAML.stringify({
    version: '1.0.0',
    evidence: [
      {
        id: 'E001',
        title: 'Synthetic benchmark',
        kind: 'benchmark',
        citation: 'Controlled conformance run with zero warnings.',
        backs_claims: ['CLM001'],
      },
    ],
  }));

  /** @type {Record<string, unknown>} */
  const scenesDoc = {
    version: options.withGraph ? '1.1.0' : '1.0.0',
    narrative_arc: 'problem_solution',
    scenes: [
      {
        id: 'SC001',
        title: 'Opening',
        role: 'hook',
        timebox: { target: 5 },
        supports_goals: ['G001'],
        covers: { concepts: ['C001'], claims: ['CLM001'] },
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
  };

  if (options.withGraph) {
    scenesDoc.graph = {
      entry: 'SC001',
      endings: [
        {
          scene_id: 'SC002',
          code: 'complete',
          label: 'Complete',
          outcome_summary: 'Reader finishes the walkthrough.',
        },
      ],
      state: {
        verified: { type: 'boolean', initial: false },
        depth: { type: 'enum', initial: 'brief', values: ['brief', 'deep'] },
      },
      transitions: [
        {
          id: 'TR001',
          from: 'SC001',
          to: 'SC002',
          kind: 'choice',
          label: 'Review proof',
          when: { verified: false },
          effects: { verified: true, depth: 'deep' },
        },
      ],
    };
  }

  put(dir, 'orchestration/scenes.yaml', YAML.stringify(scenesDoc));

  put(dir, 'delivery/variants.yaml', YAML.stringify({
    version: '1.0.0',
    variants: [
      {
        id: 'DLV001',
        name: 'Default cut',
        language: 'en-US',
        confidentiality: 'public',
        duration_minutes: 10,
        scene_selection: {
          scene_ids: ['SC001', 'SC002'],
        },
      },
    ],
  }));

  return dir;
}

/**
 * @param {string} dir
 * @param {string} relPath
 * @param {(doc: Record<string, unknown>) => void} mutate
 */
function editYaml(dir, relPath, mutate) {
  const filePath = path.join(dir, relPath);
  const doc = /** @type {Record<string, unknown>} */ (YAML.parse(fs.readFileSync(filePath, 'utf8')));
  mutate(doc);
  fs.writeFileSync(filePath, YAML.stringify(doc), 'utf8');
}

/**
 * @param {string[]} args
 * @param {string} [cwd]
 */
function runCli(args, cwd = VALIDATOR_DIR) {
  return spawnSync(process.execPath, [CLI_PATH, ...args], {
    cwd,
    encoding: 'utf8',
  });
}

test('validator source files contain zero workspace or tsx imports', () => {
  /** @type {string[]} */
  const files = [];
  const stack = [VALIDATOR_DIR];
  while (stack.length > 0) {
    const current = stack.pop();
    if (!current) {
      continue;
    }
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
      } else if (entry.name.endsWith('.mjs')) {
        files.push(full);
      }
    }
  }
  assert.ok(files.length >= 7);
  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8');
    const importLines = text.split('\n').filter((line) => /^\s*import\s/.test(line));
    for (const line of importLines) {
      assert.doesNotMatch(line, /@archally\/|tsx/, `Disallowed import in ${path.basename(file)}: ${line}`);
    }
  }
});

test('resolveScenesSchemaUrn dispatches strictly by own-property presence of graph', () => {
  assert.equal(resolveScenesSchemaUrn({ version: '1.0.0', scenes: [] }), 'urn:narrative:scenes:1.0.0');
  assert.equal(resolveScenesSchemaUrn({ version: '1.1.0', scenes: [] }), 'urn:narrative:scenes:1.0.0');
  assert.equal(resolveScenesSchemaUrn({ version: '1.0.0', scenes: [], graph: null }), 'urn:narrative:scenes:1.1.0');
  assert.equal(resolveScenesSchemaUrn({ version: '1.0.0', scenes: [], graph: {} }), 'urn:narrative:scenes:1.1.0');
  assert.equal(resolveScenesSchemaUrn(null), 'urn:narrative:scenes:1.0.0');
});

test('passes valid linear and branching 1.1.0 models via CLI positional path, --model, and --json', (context) => {
  const linearDir = createMinimalModel(context, { withGraph: false });
  const linearPositional = runCli([linearDir, '--schemas', SCHEMAS_DIR]);
  assert.equal(linearPositional.status, 0, linearPositional.stdout + linearPositional.stderr);
  assert.match(linearPositional.stdout, /PASSED with 0 warning\(s\)\./);
  assert.match(linearPositional.stderr, /unknown format "uri" ignored/);
  assert.match(linearPositional.stderr, /unknown format "date-time" ignored/);
  assert.match(linearPositional.stderr, /unknown format "date" ignored/);

  const linearJson = runCli(['--model', linearDir, '--schemas', SCHEMAS_DIR, '--json']);
  assert.equal(linearJson.status, 0, linearJson.stderr);
  const report = JSON.parse(linearJson.stdout);
  assert.equal(report.valid, true);
  assert.equal(report.exit_code, 0);
  assert.equal(report.mode, 'strict');
  assert.equal(report.summary.errors, 0);
  assert.equal(report.summary.warnings, 0);
  assert.equal(report.summary.files_checked, 7);

  // Graph-absent scenes declaring version 1.1.0 still dispatch to scenes 1.0.0 and pass.
  editYaml(linearDir, 'orchestration/scenes.yaml', (doc) => {
    doc.version = '1.1.0';
  });
  const v11NoGraph = validateNarrative({ modelPath: linearDir, schemasPath: SCHEMAS_DIR });
  assert.equal(v11NoGraph.exit_code, 0);
  assert.deepEqual(v11NoGraph.findings, []);

  // Valid graph-bearing 1.1.0 model passes in both strict and compat.
  const branchingDir = createMinimalModel(context, { withGraph: true });
  const branchStrict = runCli(['--model', branchingDir, '--schemas', SCHEMAS_DIR, '--json']);
  assert.equal(branchStrict.status, 0, branchStrict.stdout + branchStrict.stderr);
  assert.equal(JSON.parse(branchStrict.stdout).valid, true);

  const branchCompat = runCli(['--model', branchingDir, '--schemas', SCHEMAS_DIR, '--compat', '--json']);
  assert.equal(branchCompat.status, 0, branchCompat.stdout + branchCompat.stderr);
  assert.equal(JSON.parse(branchCompat.stdout).valid, true);
});

test('accepts graph decisions, named paths, state labels and segment anchors', () => {
  const graph = {
    entry: 'SC001',
    endings: [{ scene_id: 'SC002', code: 'complete', label: 'Complete' }],
    state: {
      verified: {
        type: 'boolean',
        initial: false,
        value_labels: [{ value: true, label: 'Proof reviewed' }],
      },
    },
    transitions: [{
      id: 'TR001',
      from: 'SC001',
      to: 'SC002',
      kind: 'choice',
      label: 'Review proof',
      from_segment: 'SEG001',
      to_segment: 'SEG002',
      effects: { verified: true },
    }],
    decisions: [{ scene_id: 'SC001', after_segment: 'SEG001', no_input_choice: 'TR001' }],
    paths: [{ id: 'PTH001', name: 'Proof reviewed', transitions: ['TR001'] }],
    main_path: 'PTH001',
  };
  const pointerMap = new Map([
    ['orchestration.scenes', {
      content: { version: '1.1.0', scenes: [{ id: 'SC001' }, { id: 'SC002' }], graph },
      location: { file: 'orchestration/scenes.yaml' },
    }],
  ]);
  /** @type {Array<{ code: string, path: string }>} */
  const findings = [];
  collectGraphFindings(pointerMap, findings);
  assert.deepEqual(findings, []);

  Object.assign(graph, { mainPath: 'PTH001' });
  Object.assign(graph.state.verified, { valueLabels: [] });
  Object.assign(graph.transitions[0], { fromSegment: 'SEG001' });
  collectGraphFindings(pointerMap, findings);
  assert.deepEqual(findings.map(({ code, path }) => [code, path]), [
    ['graph_unknown_property', 'graph.mainPath'],
    ['graph_unknown_property', 'graph.state.verified.valueLabels'],
    ['graph_unknown_property', 'graph.transitions[0].fromSegment'],
  ]);
});

test('schema violation exits 1 in strict mode and downgrades to exit 0 warning in compat mode', (context) => {
  const dir = createMinimalModel(context);
  editYaml(dir, 'intent/intent.yaml', (doc) => {
    const constraints = /** @type {Record<string, unknown>} */ (doc.constraints);
    constraints.format = 'invalid_medium';
  });

  const strict = runCli(['--model', dir, '--schemas', SCHEMAS_DIR, '--json']);
  assert.equal(strict.status, 1);
  const strictReport = JSON.parse(strict.stdout);
  assert.equal(strictReport.summary.schema_errors, 1);
  assert.equal(strictReport.findings[0].code, 'schema_violation');

  const compat = runCli(['--model', dir, '--schemas', SCHEMAS_DIR, '--compat', '--json']);
  assert.equal(compat.status, 0);
  const compatReport = JSON.parse(compat.stdout);
  assert.equal(compatReport.summary.errors, 0);
  assert.equal(compatReport.summary.warnings, 2);
  assert.ok(compatReport.findings.some((f) => f.code === 'compat_schema_warning'));
  assert.ok(compatReport.findings.some((f) => f.code === 'compat_mode_active'));
});

test('broken cross-file reference exits 1 in both strict and compat modes', (context) => {
  const dir = createMinimalModel(context);
  editYaml(dir, 'knowledge/claims.yaml', (doc) => {
    const claims = /** @type {Array<Record<string, unknown>>} */ (doc.claims);
    claims[0].evidence_refs = ['E999'];
  });

  const strict = validateNarrative({ modelPath: dir, schemasPath: SCHEMAS_DIR });
  const compat = validateNarrative({ modelPath: dir, schemasPath: SCHEMAS_DIR, compat: true });
  assert.equal(strict.exit_code, 1);
  assert.equal(compat.exit_code, 1);
  assert.ok(strict.findings.some((f) => f.code === 'missing_reference' && f.message.includes('E999')));
  assert.ok(compat.findings.some((f) => f.code === 'missing_reference' && f.message.includes('E999')));
});

test('malformed branching graph exits 1 in both strict and compat modes', (context) => {
  const cases = [
    {
      name: 'wrong version 1.0.0 with graph',
      mutate: (doc) => {
        doc.version = '1.0.0';
      },
      code: 'graph_invalid_version',
    },
    {
      name: 'graph is null',
      mutate: (doc) => {
        doc.graph = null;
      },
      code: 'graph_invalid_shape',
    },
    {
      name: 'missing entry scene',
      mutate: (doc) => {
        doc.graph.entry = 'SC999';
      },
      code: 'graph_missing_scene_ref',
    },
    {
      name: 'outgoing transition from ending',
      mutate: (doc) => {
        doc.graph.transitions.push({
          id: 'TR002',
          from: 'SC002',
          to: 'SC001',
          kind: 'default',
          label: 'Illegal loop from ending',
        });
      },
      code: 'graph_ending_outgoing_transition',
    },
    {
      name: 'default transition with when guard',
      mutate: (doc) => {
        doc.graph.transitions[0].kind = 'default';
      },
      code: 'graph_default_with_when',
    },
    {
      name: 'undeclared state var in when',
      mutate: (doc) => {
        doc.graph.transitions[0].when = { unknown_flag: true };
      },
      code: 'graph_undeclared_state_var',
    },
    {
      name: 'out-of-domain enum value in effects',
      mutate: (doc) => {
        doc.graph.transitions[0].effects = { depth: 'invalid_depth' };
      },
      code: 'graph_out_of_domain_value',
    },
  ];

  for (const testCase of cases) {
    const dir = createMinimalModel(context, { withGraph: true });
    editYaml(dir, 'orchestration/scenes.yaml', testCase.mutate);
    const strict = validateNarrative({ modelPath: dir, schemasPath: SCHEMAS_DIR });
    const compat = validateNarrative({ modelPath: dir, schemasPath: SCHEMAS_DIR, compat: true });
    assert.equal(strict.exit_code, 1, `${testCase.name} strict`);
    assert.equal(compat.exit_code, 1, `${testCase.name} compat`);
    assert.ok(
      compat.findings.some((f) => f.layer === 'graph' && f.code === testCase.code && f.severity === 'error'),
      `${testCase.name} expected ${testCase.code}`,
    );
  }
});

test('structure pays_off and beat errors, gap warnings, and ignored read-only slides', (context) => {
  const dir = createMinimalModel(context);
  editYaml(dir, 'orchestration/scenes.yaml', (doc) => {
    const scenes = /** @type {Array<Record<string, unknown>>} */ (doc.scenes);
    scenes[0].pays_off = ['SC002'];
    scenes[0].beat = 'setup';
  });
  const structRes = validateNarrative({ modelPath: dir, schemasPath: SCHEMAS_DIR });
  assert.equal(structRes.exit_code, 1);
  assert.ok(structRes.findings.some((f) => f.code === 'structure_payoff_not_earlier'));
  assert.ok(structRes.findings.some((f) => f.code === 'structure_beat_requires_framework'));

  // Malformed read-only delivery.slides does not trigger load_error or baseline errors.
  const slidesDir = createMinimalModel(context);
  editYaml(slidesDir, 'narrative.yaml', (doc) => {
    const planes = /** @type {Record<string, Record<string, unknown>>} */ (doc.planes);
    planes.delivery.slides = 'delivery/slides.yaml';
  });
  put(slidesDir, 'delivery/slides.yaml', 'slides: [unclosed');
  const slidesRes = validateNarrative({ modelPath: slidesDir, schemasPath: SCHEMAS_DIR });
  assert.equal(slidesRes.exit_code, 0);
  assert.equal(slidesRes.load_status, 'loaded');
  assert.deepEqual(slidesRes.findings, []);
});

test('returns exit 2 for load failures and invalid CLI usage', (context) => {
  const missingRoot = runCli(['--model', path.join(os.tmpdir(), 'nr-does-not-exist-987654'), '--schemas', SCHEMAS_DIR]);
  assert.equal(missingRoot.status, 2);
  assert.match(missingRoot.stderr, /Validation runner failed:/);

  const badRootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nr-bad-root-'));
  context.after(() => fs.rmSync(badRootDir, { recursive: true, force: true }));
  put(badRootDir, 'narrative.yaml', 'version: [unclosed');
  const badRoot = runCli(['--model', badRootDir, '--schemas', SCHEMAS_DIR, '--json']);
  assert.equal(badRoot.status, 2);
  assert.equal(JSON.parse(badRoot.stdout).load_error.code, 'manifest_parse_error');

  const badPlaneDir = createMinimalModel(context);
  put(badPlaneDir, 'knowledge/claims.yaml', 'claims: [unclosed');
  const badPlane = runCli(['--model', badPlaneDir, '--schemas', SCHEMAS_DIR, '--json']);
  assert.equal(badPlane.status, 2);
  assert.equal(JSON.parse(badPlane.stdout).load_error.code, 'plane_parse_error');

  const badSchemas = runCli(['--model', createMinimalModel(context), '--schemas', path.join(os.tmpdir(), 'nr-missing-schemas-987654')]);
  assert.equal(badSchemas.status, 2);
  assert.match(badSchemas.stderr, /Validation runner failed:/);

  const helpRes = runCli(['--help']);
  assert.equal(helpRes.status, 0);
  assert.match(helpRes.stdout, /Usage: narrative-validate/);

  const unknownFlag = runCli(['--unknown-flag']);
  assert.equal(unknownFlag.status, 2);
  assert.match(unknownFlag.stderr, /Unknown argument: --unknown-flag/);

  const missingModelVal = runCli(['--model']);
  assert.equal(missingModelVal.status, 2);
  assert.match(missingModelVal.stderr, /Missing value for --model/);

  assert.throws(() => parseStandaloneCliArgs(['node', 'cli.mjs', 'a', 'b']), /Unexpected extra positional argument/);
  assert.match(formatValidationReportText({ load_status: 'load_error', load_error: { message: 'boom' } }), /Validation runner failed: boom/);
});

test('validates deployed examples/public-deck when present in the checkout', () => {
  if (!fs.existsSync(path.join(DEPLOYED_EXAMPLE, 'narrative.yaml'))) {
    return;
  }
  const run = runCli(['--model', DEPLOYED_EXAMPLE, '--json']);
  assert.equal(run.status, 0, run.stdout + run.stderr);
  const report = JSON.parse(run.stdout);
  assert.equal(report.valid, true);
  assert.equal(report.summary.errors, 0);
  assert.equal(report.summary.warnings, 0);
});

test('validates storyworld and audience assumptions in strict and compat modes', (context) => {
  const linearDir = createMinimalModel(context, { withGraph: false });
  editYaml(linearDir, 'narrative.yaml', (doc) => {
    const planes = /** @type {Record<string, Record<string, unknown>>} */ (doc.planes);
    planes.knowledge.storyworld = 'knowledge/storyworld.yaml';
  });
  editYaml(linearDir, 'intent/intent.yaml', (doc) => {
    const audience = /** @type {Record<string, unknown>} */ (doc.audience);
    audience.assumed_concepts = [
      { concept: 'C001', basis: 'Covered in onboarding workshop.', evidence: ['E001'] },
    ];
  });
  put(linearDir, 'knowledge/storyworld.yaml', YAML.stringify({
    version: '1.0.0',
    characters: [
      {
        id: 'CHR001',
        name: 'Mara',
        appearances: [
          { scene: 'SC001', presence: 'on_screen' },
          { scene: 'SC002', presence: 'on_screen' },
        ],
        external_characters: [{ model: 'hero', project: 'sample', entity_id: 'PER001' }],
      },
    ],
    story_events: [
      { id: 'EVT001', title: 'Lamp cracks', occurs_in: 'SC001', required_characters: ['CHR001'] },
      { id: 'EVT002', title: 'Lamp relit', occurs_in: 'SC002', required_characters: ['CHR001'], requires_events: ['EVT001'] },
    ],
  }));

  const validStrict = validateNarrative({ modelPath: linearDir, schemasPath: SCHEMAS_DIR });
  assert.equal(validStrict.exit_code, 0, JSON.stringify(validStrict.findings));
  assert.deepEqual(validStrict.findings, []);

  // Advisory-only mutation (entrance not before need) retains passing baseline verdict.
  const advisoryDir = createMinimalModel(context, { withGraph: false });
  editYaml(advisoryDir, 'narrative.yaml', (doc) => {
    const planes = /** @type {Record<string, Record<string, unknown>>} */ (doc.planes);
    planes.knowledge.storyworld = 'knowledge/storyworld.yaml';
  });
  put(advisoryDir, 'knowledge/storyworld.yaml', YAML.stringify({
    version: '1.0.0',
    characters: [{ id: 'CHR001', name: 'Mara', appearances: [{ scene: 'SC002', presence: 'on_screen' }] }],
    story_events: [{ id: 'EVT001', title: 'Early need', occurs_in: 'SC001', required_characters: ['CHR001'] }],
  }));
  assert.equal(validateNarrative({ modelPath: advisoryDir, schemasPath: SCHEMAS_DIR }).exit_code, 0);

  // Branching storyworld with on_transitions and recorded_by passes when aligned and fails on detached/incomplete/unknown.
  const branchDir = createMinimalModel(context, { withGraph: true });
  editYaml(branchDir, 'narrative.yaml', (doc) => {
    const planes = /** @type {Record<string, Record<string, unknown>>} */ (doc.planes);
    planes.knowledge.storyworld = 'knowledge/storyworld.yaml';
  });
  put(branchDir, 'knowledge/storyworld.yaml', YAML.stringify({
    version: '1.0.0',
    characters: [{ id: 'CHR001', name: 'Mara', appearances: [{ scene: 'SC001', presence: 'on_screen' }] }],
    story_events: [
      {
        id: 'EVT001',
        title: 'Proof accepted',
        occurs_in: 'SC002',
        on_transitions: ['TR001'],
        recorded_by: ['verified'],
      },
    ],
  }));
  const branchValid = validateNarrative({ modelPath: branchDir, schemasPath: SCHEMAS_DIR });
  assert.equal(branchValid.exit_code, 0, JSON.stringify(branchValid.findings));

  // Cross-record error mutations remain fatal in both strict and compat modes.
  const mutations = [
    {
      name: 'duplicate appearance scene with different presence',
      base: linearDir,
      file: 'knowledge/storyworld.yaml',
      mutate: (doc) => {
        doc.characters[0].appearances = [
          { scene: 'SC001', presence: 'mentioned' },
          { scene: 'SC001', presence: 'on_screen' },
        ];
      },
      code: 'storyworld_duplicate_appearance_scene',
    },
    {
      name: 'duplicate character id',
      base: linearDir,
      file: 'knowledge/storyworld.yaml',
      mutate: (doc) => {
        doc.characters.push({ id: 'CHR001', name: 'Duplicate Mara' });
      },
      code: 'storyworld_duplicate_character_id',
    },
    {
      name: 'duplicate event id',
      base: linearDir,
      file: 'knowledge/storyworld.yaml',
      mutate: (doc) => {
        doc.story_events.push({ id: 'EVT001', title: 'Dup', occurs_in: 'SC001' });
      },
      code: 'storyworld_duplicate_event_id',
    },
    {
      name: 'duplicate external_characters tuple',
      base: linearDir,
      file: 'knowledge/storyworld.yaml',
      mutate: (doc) => {
        doc.characters[0].external_characters.push({ model: 'hero', project: 'sample', entity_id: 'PER001', note: 'repeat' });
      },
      code: 'link_duplicate_external_entity',
    },
    {
      name: 'duplicate assumed concept with different basis',
      base: linearDir,
      file: 'intent/intent.yaml',
      mutate: (doc) => {
        doc.audience.assumed_concepts.push({ concept: 'C001', basis: 'Second basis.' });
      },
      code: 'intent_duplicate_assumed_concept',
    },
    {
      name: 'wrong-kind assumption evidence ref',
      base: linearDir,
      file: 'intent/intent.yaml',
      mutate: (doc) => {
        doc.audience.assumed_concepts[0].evidence = ['C001'];
      },
      code: 'invalid_reference_kind',
    },
    {
      name: 'cyclic event dependencies',
      base: linearDir,
      file: 'knowledge/storyworld.yaml',
      mutate: (doc) => {
        doc.story_events[0].requires_events = ['EVT002'];
      },
      code: 'storyworld_event_dependency_cycle',
    },
    {
      name: 'on_transitions without graph',
      base: linearDir,
      file: 'knowledge/storyworld.yaml',
      mutate: (doc) => {
        doc.story_events[0].on_transitions = ['TR001'];
      },
      code: 'storyworld_on_transitions_requires_graph',
    },
    {
      name: 'recorded_by unknown state key',
      base: branchDir,
      file: 'knowledge/storyworld.yaml',
      mutate: (doc) => {
        doc.story_events[0].recorded_by = ['missing_key'];
      },
      code: 'storyworld_unknown_state_key',
    },
    {
      name: 'incomplete effects for recorded_by',
      base: branchDir,
      file: 'orchestration/scenes.yaml',
      mutate: (doc) => {
        doc.graph.transitions[0].effects = { depth: 'deep' };
      },
      code: 'storyworld_incomplete_effects',
    },
  ];

  for (const m of mutations) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nr-sw-mut-'));
    context.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    fs.cpSync(m.base, dir, { recursive: true });
    editYaml(dir, m.file, m.mutate);
    const strict = validateNarrative({ modelPath: dir, schemasPath: SCHEMAS_DIR });
    const compat = validateNarrative({ modelPath: dir, schemasPath: SCHEMAS_DIR, compat: true });
    assert.equal(strict.exit_code, 1, `${m.name} strict`);
    assert.equal(compat.exit_code, 1, `${m.name} compat`);
    assert.ok(compat.findings.some((f) => f.code === m.code && f.severity === 'error'), `${m.name} expected ${m.code}`);
  }
});

/** @param {import('node:test').TestContext} context
 * @param {Record<string, unknown>[]} onSlide
 * @param {{ language?: string, film?: boolean }} [options]
 */
function validateSlideWords(context, onSlide, options = {}) {
  const dir = createMinimalModel(context);
  editYaml(dir, 'narrative.yaml', (doc) => {
    const planes = /** @type {any} */ (doc.planes);
    planes.delivery.scripts = ['delivery/script.pl-PL.yaml'];
  });
  editYaml(dir, 'orchestration/scenes.yaml', (doc) => {
    const scenes = /** @type {any[]} */ (doc.scenes);
    scenes[0].slide_hooks = { suggested_slides: [
      { id: 'SL001', kind: 'concept', title: 'One' },
      { id: 'SL002', kind: 'concept', title: 'Two' },
    ] };
  });
  editYaml(dir, 'delivery/variants.yaml', (doc) => {
    const [variant] = /** @type {any[]} */ (doc.variants);
    variant.language = options.language ?? 'pl-PL';
    if (options.film) variant.film = { voice: { source: 'none' } };
  });
  put(dir, 'delivery/script.pl-PL.yaml', YAML.stringify({
    version: '1.0.0', generation: { status: 'draft' }, voice: { language: 'pl-PL' },
    script: { scenes: [], title: 'Tytuł', on_slide: onSlide },
  }));
  return validateNarrative({ modelPath: dir, schemasPath: SCHEMAS_DIR }).findings;
}

test('slide words report missing and wrong-kind references for both target fields', (context) => {
  const findings = validateSlideWords(context, [
    { slide_ref: 'SL999', title: 'Missing slide' },
    { slide_ref: 'SC001', title: 'Wrong slide kind' },
    { scene_ref: 'SC999', title: 'Missing scene' },
    { scene_ref: 'SL001', title: 'Wrong scene kind' },
  ]);
  assert.deepEqual(
    findings.filter((finding) => finding.layer === 'reference').map(({ code, path }) => [code, path]),
    [
      ['missing_reference', 'script.on_slide[0].slide_ref'],
      ['invalid_reference_kind', 'script.on_slide[1].slide_ref'],
      ['missing_reference', 'script.on_slide[2].scene_ref'],
      ['invalid_reference_kind', 'script.on_slide[3].scene_ref'],
    ],
  );
});

test('a script can word a slide or a default scene slide once per target', (context) => {
  const slide = { slide_ref: 'SL001', title: 'Jeden' };
  const scene = { scene_ref: 'SC002', title: 'Wniosek' };
  const findings = validateSlideWords(context, [slide, scene, slide, scene]);
  assert.deepEqual(findings.filter((finding) => finding.code === 'script_duplicate_slide_words')
    .map(({ path, severity }) => [path, severity]), [
    ['script.on_slide[2].slide_ref', 'error'], ['script.on_slide[3].scene_ref', 'error'],
  ]);
});

test('coverage lists only unworded suggested slides once per foreign-language deck variant', (context) => {
  const words = [{ slide_ref: 'SL001', title: 'Jeden' }, { scene_ref: 'SC002', title: 'Wniosek' }];
  const coverage = (/** @type {{ code: string }} */ finding) => finding.code === 'deck_slide_missing_words';
  const findings = validateSlideWords(context, words);
  assert.equal(findings.filter(({ layer }) => layer === 'schema').length, 0);
  const missing = findings.filter(coverage);
  assert.equal(missing.length, 1);
  assert.equal(missing[0].severity, 'warning');
  assert.deepEqual(missing[0].message.match(/\bSL\d{3}\b/g), ['SL002']);
  assert.match(missing[0].message, /SL002 \(SC001\).*en-US/);
  const noScript = validateSlideWords(context, words, { language: 'fr-FR' }).filter(coverage);
  assert.equal(noScript.length, 1);
  assert.deepEqual(noScript[0].message.match(/\bSL\d{3}\b/g), ['SL001', 'SL002']);
  assert.match(noScript[0].message, /no script/);
  assert.equal(validateSlideWords(context, words, { film: true }).filter(coverage).length, 0);
  assert.equal(validateSlideWords(context, words, { language: 'en-US' }).filter(coverage).length, 0);
});

test('scene wording warns with all suggested slide ids when the scene declares slides', (context) => {
  const findings = validateSlideWords(context, [{ scene_ref: 'SC001', title: 'Moved wording' }]);
  const warning = findings.filter(({ code }) => code === 'script_slide_words_scene_has_slides');
  assert.equal(warning.length, 1);
  assert.equal(warning[0].severity, 'warning');
  assert.deepEqual(warning[0].message.match(/\bSL\d{3}\b/g), ['SL001', 'SL002']);
});

test('slide wording requires a title and exactly one target', (context) => {
  for (const entry of [{ title: 'No target' }, { slide_ref: 'SL001', scene_ref: 'SC002', title: 'Two targets' },
    { slide_ref: 'SL001', bullets: ['Missing title'] }]) {
    const findings = validateSlideWords(context, [entry]);
    assert.ok(findings.some(({ code, path }) => code === 'schema_violation' && path === '/script/on_slide/0'));
  }
});

/**
 * @param {import('node:test').TestContext} context
 * @param {Record<string, unknown>[]} recordTitles
 * @param {{ language?: string, film?: boolean, trace?: boolean, wrongKind?: boolean, authoringScript?: boolean, parts?: boolean }} [options]
 */
function validateRecordTitles(context, recordTitles, options = {}) {
  const dir = createMinimalModel(context);
  if (options.parts) {
    editYaml(dir, 'intent/intent.yaml', (doc) => {
      const goals = /** @type {any[]} */ (doc.goals);
      goals.push({ id: 'G002', statement: 'Check the claims', priority: 'should' });
    });
    editYaml(dir, 'orchestration/scenes.yaml', (doc) => {
      const [, second] = /** @type {any[]} */ (doc.scenes);
      second.supports_goals = ['G002'];
    });
  }
  editYaml(dir, 'narrative.yaml', (doc) => {
    const planes = /** @type {any} */ (doc.planes);
    planes.delivery.scripts = ['delivery/script.pl-PL.yaml'];
    if (options.authoringScript) planes.delivery.script = 'delivery/script.en-US.yaml';
  });
  editYaml(dir, 'orchestration/scenes.yaml', (doc) => {
    const [subject, trace] = /** @type {any[]} */ (doc.scenes);
    subject.slide_hooks = { suggested_slides: [{ id: 'SL001', kind: 'concept', title: 'Subject' }] };
    trace.slide_hooks = { suggested_slides: [{ id: 'SL002', kind: options.trace === false ? 'concept' : 'diagram', title: 'Trace of SL001' }] };
  });
  editYaml(dir, 'delivery/variants.yaml', (doc) => {
    const [variant] = /** @type {any[]} */ (doc.variants);
    variant.language = options.language ?? 'pl-PL';
    if (options.film) variant.film = { voice: { source: 'none' } };
  });
  if (options.wrongKind) {
    editYaml(dir, 'knowledge/concepts.yaml', (doc) => {
      const concepts = /** @type {any[]} */ (doc.concepts);
      concepts.push({ ...concepts[0], id: 'E009' });
    });
  }
  for (const language of options.authoringScript ? ['pl-PL', 'en-US'] : ['pl-PL']) {
    put(dir, `delivery/script.${language}.yaml`, YAML.stringify({
      version: '1.0.0', generation: { status: 'draft' }, voice: { language },
      script: { scenes: [], record_titles: recordTitles },
    }));
  }
  return validateNarrative({ modelPath: dir, schemasPath: SCHEMAS_DIR }).findings;
}

test('record titles resolve by prefix and duplicate errors name both locations', (context) => {
  const findings = validateRecordTitles(context, [
    { target_ref: 'CLM999', title: 'Missing' },
    { target_ref: 'E009', title: 'Wrong kind' },
    { target_ref: 'SC001', title: 'Pierwszy' },
    { target_ref: 'SC001', title: 'Drugi' },
  ], { wrongKind: true });
  assert.deepEqual(findings.filter(({ path }) => path?.startsWith('script.record_titles'))
    .map(({ code, path, severity }) => [code, path, severity]).sort(), [
    ['invalid_reference_kind', 'script.record_titles[1].target_ref', 'error'],
    ['missing_reference', 'script.record_titles[0].target_ref', 'error'],
    ['script_duplicate_record_title', 'script.record_titles[3].target_ref', 'error'],
  ]);
  const duplicate = findings.find(({ code }) => code === 'script_duplicate_record_title');
  assert.match(duplicate?.message ?? '', /record_titles\[2\]\.target_ref.*record_titles\[3\]\.target_ref/);
});

test('record title coverage follows the diagram subject and skips other provenance', (context) => {
  const title = { target_ref: 'SC001', title: ' Otwarcie ' };
  const warnings = (/** @type {ReturnType<typeof validateRecordTitles>} */ findings) =>
    findings.filter(({ code }) => code === 'deck_trace_missing_title');
  const findings = validateRecordTitles(context, [title], { authoringScript: true });
  assert.equal(findings.filter(({ layer }) => layer === 'schema').length, 0);
  assert.equal(findings.filter(({ code }) => code === 'script_duplicate_record_title').length, 0);
  const missing = warnings(findings);
  assert.equal(missing.length, 1);
  assert.equal(missing[0].severity, 'warning');
  assert.match(missing[0].message, /pl-PL.*CLM001.*en-US/);
  assert.doesNotMatch(missing[0].message, /SC002|E001/);
  const noScript = warnings(validateRecordTitles(context, [title], { language: 'fr-FR' }));
  assert.equal(noScript.length, 1);
  assert.match(noScript[0].message, /fr-FR.*CLM001.*SC001.*no script/i);
  assert.equal(warnings(validateRecordTitles(context, [title], { film: true })).length, 0);
  assert.equal(warnings(validateRecordTitles(context, [title], { language: 'en-US', authoringScript: true })).length, 0);
  assert.equal(warnings(validateRecordTitles(context, [title], { trace: false })).length, 0);
  assert.equal(warnings(validateRecordTitles(context, [title, { target_ref: 'CLM001', title: 'Teza' }])).length, 0);
});

test('record titles require a supported target and a nonblank title', (context) => {
  for (const [entry, field] of [
    [{ target_ref: 'C001', title: 'Unsupported target' }, 'target_ref'],
    [{ target_ref: 'GX01', title: 'Malformed goal' }, 'target_ref'],
    [{ target_ref: 'P001', title: 'Unsupported prefix' }, 'target_ref'],
    [{ target_ref: 'SC001', title: ' \t ' }, 'title'],
  ]) {
    const findings = validateRecordTitles(context, [/** @type {Record<string, unknown>} */ (entry)]);
    assert.ok(findings.some(({ code, path }) =>
      code === 'schema_violation' && path === `/script/record_titles/0/${field}`));
    assert.ok(findings.every(({ path }) => !path?.startsWith('script.record_titles')));
  }
});

test('goal titles resolve as goals and repeat or dangle as errors', (context) => {
  const findings = validateRecordTitles(context, [
    { target_ref: 'G999', title: 'Brak' },
    { target_ref: 'G002', title: 'Pierwszy' },
    { target_ref: 'G002', title: 'Drugi' },
  ], { parts: true });
  assert.equal(findings.filter(({ layer }) => layer === 'schema').length, 0);
  assert.deepEqual(findings.filter(({ path }) => path?.startsWith('script.record_titles'))
    .map(({ code, path }) => [code, path]).sort(), [
    ['missing_reference', 'script.record_titles[0].target_ref'],
    ['script_duplicate_record_title', 'script.record_titles[2].target_ref'],
  ]);
  assert.match(findings.find(({ code }) => code === 'missing_reference')?.message ?? '', /G999.*goal/);
});

test('a goal that heads a part needs a title in every deck variant language', (context) => {
  const partWarnings = (/** @type {ReturnType<typeof validateRecordTitles>} */ findings) =>
    findings.filter(({ code }) => code === 'deck_part_missing_title');
  const both = [{ target_ref: 'G001', title: 'Model' }, { target_ref: 'G002', title: 'Sprawdzenie' }];

  const missing = partWarnings(validateRecordTitles(context, [both[0]], { parts: true }));
  assert.deepEqual(missing.map(({ severity, path }) => [severity, path]),
    [['warning', 'variants[0].scene_selection.scene_ids']]);
  assert.match(missing[0].message, /pl-PL.*G002/);
  assert.doesNotMatch(missing[0].message, /G001/);

  assert.equal(partWarnings(validateRecordTitles(context, both, { parts: true })).length, 0);
  assert.equal(partWarnings(validateRecordTitles(context, [both[0]], { parts: true, film: true })).length, 0);
  assert.equal(partWarnings(validateRecordTitles(context, [both[0]])).length, 0, 'one part has no divider');
  const noScript = partWarnings(validateRecordTitles(context, both, { parts: true, language: 'fr-FR' }));
  assert.equal(noScript.length, 2);
  assert.match(noScript[0].message, /fr-FR.*no script/i);
  const authoring = partWarnings(validateRecordTitles(context, [{ target_ref: 'SC001', title: 'Opening' }], { parts: true, language: 'en-US' }));
  assert.equal(authoring.length, 2, 'a goal has no model title, so the authoring language is checked too');
});

test('deck part goals follow the shared part cases', () => {
  const { cases } = JSON.parse(fs.readFileSync(path.join(VALIDATOR_DIR, 'deck-parts.cases.json'), 'utf8'));
  for (const { name, scenes, goals, parts } of cases) {
    assert.deepEqual(deckPartGoals(scenes, goals), parts, name);
  }
});
