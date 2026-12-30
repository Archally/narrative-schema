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
  readNarrativeSource,
  validateNarrative,
} from './index.mjs';
import { deckPartGoals } from './core/record-titles.mjs';
import { presenceOrder, strongestPresence } from './core/route-scope.mjs';
import {
  NARRATIVE_CURRENT_SUITE_RELEASE,
  NARRATIVE_DISK_SUITE_RELEASES,
  NARRATIVE_SUPPORTED_SUITE_RELEASES,
} from './core/suite-releases.mjs';

const VALIDATOR_DIR = path.dirname(fileURLToPath(import.meta.url));
const CLI_PATH = path.join(VALIDATOR_DIR, 'cli.mjs');
const SCHEMAS_DIR = resolveDefaultSchemasDir(VALIDATOR_DIR);
const LEGACY_RELEASE = '1.8.15';
const SEALED_SCHEMAS_DIR = path.join(VALIDATOR_DIR, 'history', LEGACY_RELEASE);
/** The schemas of the current release; the schema folder may already hold a newer one. */
const CURRENT_SCHEMAS_DIR = fs.existsSync(SEALED_SCHEMAS_DIR) ? SEALED_SCHEMAS_DIR : SCHEMAS_DIR;
const DEPLOYED_EXAMPLE = path.resolve(VALIDATOR_DIR, '..', '..', 'examples', 'public-deck');
const CORE_SHIM = path.resolve(VALIDATOR_DIR, '../../v1/validation/validate-narrative.mjs');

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

test('declares supported suite releases in ascending order from 1.7.8 through 1.8.15 and 1.9.0', () => {
  assert.equal(NARRATIVE_CURRENT_SUITE_RELEASE, '1.9.0');
  assert.deepEqual(NARRATIVE_SUPPORTED_SUITE_RELEASES, [
    '1.7.8',
    '1.8.0',
    '1.8.1',
    '1.8.2',
    '1.8.3',
    '1.8.4',
    '1.8.5',
    '1.8.6',
    '1.8.7',
    '1.8.8',
    '1.8.9',
    '1.8.10',
    '1.8.11',
    '1.8.12',
    '1.8.13',
    '1.8.14',
    '1.8.15',
    '1.9.0',
  ]);
});

test('distinguishes the declared suite release from the document version', (context) => {
  const modelPath = createMinimalModel(context);
  const manifest = fs.readFileSync(path.join(modelPath, 'narrative.yaml'), 'utf8');
  const current = NARRATIVE_CURRENT_SUITE_RELEASE;
  const supported = NARRATIVE_DISK_SUITE_RELEASES;
  const currentIndex = supported.indexOf(current);
  const older = supported[currentIndex - 1];
  const candidate = supported.slice(currentIndex + 1);
  const [major, minor, patch] = current.split('.').map(Number);
  const newer = [`${major}.${minor}.${patch + 1}`, `${major}.${minor}.${patch + 2}`, `${major}.${minor + 2}.0`];
  const unknownOld = '1.6.0';
  const cases = /** @type {const} */ ([
    [undefined, 0, []],
    [current, 1, []],
    // A newer release is known, but its schemas refuse a manifest written for the current one.
    ...candidate.map((release) => /** @type {const} */ ([release, 1, []])),
    [older, 0, []],
    [unknownOld, 1, [['schema_version_unknown', 'error',
      `Unknown Narrative schema release ${unknownOld}. Supported releases: ${supported.join(', ')}.`]]],
  ]);
  const newerCases = newer.map((release) => /** @type {const} */ ([
    release, 1, [['schema_version_unknown', 'error',
      `Narrative model targets ${release}. This validator knows up to ${current}. Update the tools.`]],
  ]));
  for (const [release, exit, expected] of [...cases, ...newerCases]) {
    put(modelPath, 'narrative.yaml', release === undefined ? manifest : `${manifest}schemaVersion: ${release}\n`);
    const report = validateNarrative({ modelPath, schemasPath: SCHEMAS_DIR });
    const findings = report.findings.filter(({ path }) => path === '/schemaVersion');
    assert.equal(report.exit_code, exit);
    assert.deepEqual(findings.map(({ code, severity, message }) => [code, severity, message]), expected);
  }
});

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
 * @param {unknown} value
 * @returns {Record<string | number, unknown>}
 */
function fixtureRecord(value) {
  assert.ok(value !== null
    && typeof value === 'object');
  return /** @type {Record<string | number, unknown>} */ (value);
}

/**
 * @param {Record<string, unknown>} doc
 * @param {readonly [...(string | number)[], string | number]} segments
 * @param {string} value
 */
function setFixtureValue(doc, segments, value) {
  let parent = fixtureRecord(doc);
  for (const [index, segment] of segments.slice(0, -1).entries()) {
    parent[segment] ??= typeof segments[index + 1] === 'number' ? [] : {};
    parent = fixtureRecord(parent[segment]);
  }
  parent[segments[segments.length - 1]] = value;
}

/** @typedef {ReturnType<typeof validateNarrative>} ValidationReport */
/** @typedef {[file: string, segments: readonly [...(string | number)[], string | number], valid: string, malformed: string]} FormatField */

test('checks eight declared format sites in strict and compat with advisory findings', (context) => {
  const modelPath = createMinimalModel(context);
  /** @type {FormatField[]} */
  const fields = [
    ['knowledge/evidence.yaml', ['evidence', 0, 'accessed_on'], '2024-02-29', '2026-02-29'],
    ['delivery/variants.yaml', ['variants', 0, 'date'], '2024-02-29', '2026'],
    ['delivery/script.yaml', ['generation', 'created_at'], '2026-12-18T09:30:00Z', '2026-12-18T09:30:00'],
    ['delivery/script.yaml', ['generation', 'updated_at'], '2026-12-18T04:30:00-05:00', '2026-12-18 09:30:00Z'],
    ['delivery/script.yaml', ['script', 'posts', 0, 'call_to_action', 'url'], 'https://example.org/pilot/', 'urn:isbn:9780132350884'],
    ['knowledge/claims.yaml', ['claims', 0, 'x-sources', 0], 'urn:isbn:9780132350884', 'Workshop notes'],
    ['knowledge/assets.yaml', ['assets', 0, 'x-sources', 0], 'https://example.org/report.pdf', '../sources/report.pdf'],
    ['knowledge/concepts.yaml', ['concepts', 0, 'x-sources', 0], 'https://xn--bcher-kva.example/report', 'https://bücher.example/report'],
  ];
  editYaml(modelPath, 'narrative.yaml', (doc) => {
    doc.schemaVersion = LEGACY_RELEASE;
    const planes = fixtureRecord(doc.planes);
    fixtureRecord(planes.knowledge).assets = 'knowledge/assets.yaml';
    fixtureRecord(planes.delivery).script = 'delivery/script.yaml';
  });
  put(modelPath, 'knowledge/assets.yaml', YAML.stringify({
    version: '1.0.0',
    assets: [{ id: 'A001', title: 'Source', kind: 'example', illustrates: { concepts: ['C001'] } }],
  }));
  put(modelPath, 'delivery/script.yaml', YAML.stringify({
    version: '1.0.0',
    generation: { status: 'draft' },
    voice: { language: 'en-US' },
    script: { posts: [{ scene_ref: 'SC001', body: 'Try the example.' }] },
  }));

  /** @param {boolean} compat */
  const results = (compat) => validateNarrative({ modelPath, schemasPath: SCHEMAS_DIR, compat });
  /** @param {ValidationReport} report */
  const warnings = (report) => report.findings.filter(({ code }) => code === 'schema_format_warning');
  /** @param {ValidationReport} report */
  const verdict = (report) => [
    report.exit_code, report.valid, report.findings.filter(({ code }) => code !== 'schema_format_warning'),
  ];
  const omitted = [false, true].map(results);
  for (const report of omitted) {
    assert.equal(warnings(report).length, 0);
    assert.equal(report.exit_code, 0);
  }

  for (const malformed of [false, true]) {
    for (const [file, segments, valid, invalid] of fields) {
      editYaml(modelPath, file, (doc) => setFixtureValue(doc, segments, malformed ? invalid : valid));
    }
    for (const [index, compat] of [false, true].entries()) {
      const report = results(compat);
      assert.deepEqual(verdict(report), verdict(omitted[index]));
      const actual = warnings(report).map(({ file, path, severity }) => [file, path, severity]).sort();
      const expected = malformed ? fields.map(([file, segments]) => [
        file, `/${segments.join('/')}`, 'warning',
      ]).sort() : [];
      assert.deepEqual(actual, expected);
    }
  }

  editYaml(modelPath, 'knowledge/claims.yaml', (doc) => {
    const claims = fixtureRecord(doc.claims);
    fixtureRecord(claims[0])['x-sources'] = [false, '../relative'];
  });
  editYaml(modelPath, 'delivery/script.yaml', (doc) => {
    fixtureRecord(doc.generation).status = 'other';
    setFixtureValue(doc, ['script', 'posts', 0, 'call_to_action', 'url'], 'https:///pilot/');
  });
  const strict = results(false);
  const compat = results(true);
  assert.equal(strict.exit_code, 1);
  assert.equal(compat.exit_code, 0);
  /** @type {[ValidationReport, string][]} */
  const reportCases = [[strict, 'schema_violation'], [compat, 'compat_schema_warning']];
  for (const [report, code] of reportCases) {
    assert.ok(report.findings.some((finding) => finding.path === '/generation/status'
      && finding.code === code));
    assert.ok(report.findings.some((finding) => finding.path === '/claims/0/x-sources/0'
      && finding.code === code));
    assert.ok(warnings(report).some((finding) => finding.path === '/claims/0/x-sources/1'));
    assert.equal(warnings(report).length, 8);
  }
});

for (const compat of [false, true]) {
  test(`warns on out-of-range authored clock values with compat=${compat}`, (context) => {
    const modelPath = createMinimalModel(context);
    editYaml(modelPath, 'narrative.yaml', (doc) => {
      doc.schemaVersion = LEGACY_RELEASE;
      fixtureRecord(fixtureRecord(doc.planes).delivery).script = 'delivery/script.yaml';
    });
    const script = {
      version: '1.0.0',
      generation: {
        status: 'draft',
        created_at: '2026-12-18T23:59:60Z',
        updated_at: '2026-12-19T00:59:60+01:00',
      },
      voice: { language: 'en-US' },
      script: { posts: [{ scene_ref: 'SC001', body: 'Try the example.' }] },
    };
    put(modelPath, 'delivery/script.yaml', YAML.stringify(script));
    const options = { modelPath, schemasPath: SCHEMAS_DIR, compat };
    const valid = validateNarrative(options);
    assert.equal(valid.exit_code, 0);

    script.generation.created_at = '2026-12-18T24:59:00+01:00';
    script.generation.updated_at = '2026-12-18T23:60:00+00:01';
    put(modelPath, 'delivery/script.yaml', YAML.stringify(script));
    const malformed = validateNarrative(options);
    const warnings = malformed.findings.filter(({ code }) => code === 'schema_format_warning');
    assert.deepEqual(warnings.map(({ file, path, severity }) => [file, path, severity]).sort(), [
      ['delivery/script.yaml', '/generation/created_at', 'warning'],
      ['delivery/script.yaml', '/generation/updated_at', 'warning'],
    ]);
    assert.deepEqual({
      valid: malformed.valid,
      exit: malformed.exit_code,
      findings: malformed.findings.filter(({ code }) => code !== 'schema_format_warning'),
    }, { valid: valid.valid, exit: valid.exit_code, findings: valid.findings });
  });
}

const currentRelease = LEGACY_RELEASE;
/** @type {[label: string, selected: string, authored: string, warns: boolean, strictVersion: string[], compatVersion: string[], strictExit: number, compatExit: number][]} */
const dispatchCases = [
  ['explicit 1.8.8', '1.8.8', '1.8.8', false, [], [], 0, 0],
  ['explicit 1.8.9', '1.8.9', '1.8.9', false, [], [], 0, 0],
  ['explicit 1.8.10', '1.8.10', '1.8.10', true, [], [], 0, 0],
  ['explicit 1.8.11', '1.8.11', '1.8.11', true, [], [], 0, 0],
  ['current and matching', currentRelease, currentRelease, true, [], [], 0, 0],
  ['current with older manifest', currentRelease, '1.8.8', true,
    ['schema_version_outdated', 'warning'], ['schema_version_outdated', 'warning'], 0, 0],
  ['current with future manifest', currentRelease, '9.0.0', true,
    ['schema_version_unknown', 'error'], ['compat_schema_warning', 'warning'], 1, 0],
  ['unavailable explicit selection', 'unavailable', '1.8.9', false, [], [], 2, 2],
];

for (const [label, selected, authored, warns, strictVersion, compatVersion, strictExit, compatExit] of dispatchCases) {
  for (const compat of [false, true]) {
    test(`dispatches malformed formats for ${label} with compat=${compat}`, (context) => {
      const modelPath = createMinimalModel(context);
      editYaml(modelPath, 'narrative.yaml', (doc) => { doc.schemaVersion = authored; });
      editYaml(modelPath, 'knowledge/evidence.yaml', (doc) => {
        setFixtureValue(doc, ['evidence', 0, 'accessed_on'], '2026-02-29');
      });

      let schemasPath = CURRENT_SCHEMAS_DIR;
      if (selected !== currentRelease) {
        schemasPath = path.join(modelPath, `schema-${selected}`);
        if (selected !== 'unavailable') {
          // Keep the format declaration fixed so the selected release alone determines policy.
          fs.cpSync(CURRENT_SCHEMAS_DIR, schemasPath, { recursive: true });
          editYaml(schemasPath, 'narrative.metamodel.schema.yaml', (doc) => {
            fixtureRecord(doc['x-gdsm']).version = selected;
          });
        }
      }

      const report = validateNarrative({ modelPath, schemasPath, compat });
      const formatWarnings = report.findings.filter(({ code }) => code === 'schema_format_warning');
      const versionFindings = report.findings.filter(({ path }) => path === '/schemaVersion');
      const version = compat ? compatVersion : strictVersion;
      const exit = compat ? compatExit : strictExit;
      assert.deepEqual(formatWarnings.map(({ file, path, severity }) => [file, path, severity]),
        warns ? [['knowledge/evidence.yaml', '/evidence/0/accessed_on', 'warning']] : []);
      assert.deepEqual(versionFindings.map(({ code, severity }) => [code, severity]), version.length ? [version] : []);
      assert.equal(report.load_status, exit === 2 ? 'load_error' : 'loaded');
      assert.equal(report.valid, exit === 0);
      assert.equal(report.exit_code, exit);
    });
  }
}

test('surfaces an unrecognized format declaration in the current suite', (context) => {
  const modelPath = createMinimalModel(context);
  const localSchemas = fs.mkdtempSync(path.join(os.tmpdir(), 'narrative-unknown-format-'));
  context.after(() => fs.rmSync(localSchemas, { recursive: true, force: true }));
  fs.cpSync(CURRENT_SCHEMAS_DIR, localSchemas, { recursive: true });
  const evidenceSchema = 'knowledge/narrative.evidence.schema.yaml';
  editYaml(localSchemas, evidenceSchema, (doc) => {
    setFixtureValue(doc, ['properties', 'evidence', 'items', 'properties', 'accessed_on', 'format'],
      'unregistered-format');
  });
  const result = runCli(['--model', modelPath, '--schemas', localSchemas, '--json']);
  assert.equal(result.status, 0);
  assert.match(result.stderr, /unknown format "unregistered-format" ignored/);
  assert.doesNotMatch(result.stderr, /unknown format "(?:date|date-time|uri)" ignored/);
});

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

/**
 * @param {string} directory
 * @param {{ code: string, path: string }} expected
 * @param {{ code: string, path: string }} [coreExpected]
 */
function assertRejectedByValidators(directory, expected, coreExpected = expected) {
  const args = [directory, '--schemas', SCHEMAS_DIR, '--json'];
  /**
   * @param {ReturnType<typeof runCli>} result
   * @param {{ code: string, path: string }} finding
   */
  const assertVerdict = (result, finding) => {
    const report = /** @type {{ findings: { code: string, path: string, severity: string }[] }} */
      (JSON.parse(result.stdout));
    const errors = report.findings.filter(({ severity }) => severity === 'error');
    assert.deepEqual({
      status: result.status,
      findings: errors.filter(({ code }) => code === finding.code).map(({ code, path }) => ({ code, path })),
    }, { status: 1, findings: [finding] }, result.stdout);
  };

  if (fs.existsSync(CORE_SHIM)) {
    const core = spawnSync(process.execPath, [CORE_SHIM, '--model', directory, '--json'], { encoding: 'utf8' });
    assertVerdict(core, coreExpected);
  }
  assertVerdict(runCli(args), expected);
}

/**
 * @param {string} directory
 * @param {{ location: string, transition?: string }} event
 */
function putStoryworldLocationFixture(directory, { location, transition }) {
  editYaml(directory, 'narrative.yaml', (document) => {
    const planes = /** @type {{ knowledge: Record<string, unknown> }} */ (document.planes);
    planes.knowledge.storyworld = 'knowledge/storyworld.yaml';
  });
  put(directory, 'knowledge/storyworld.yaml', YAML.stringify({
    version: '1.0.0',
    locations: [{ id: 'LOC001', name: 'Harbour' }, { id: 'LOC003', name: 'Cliff' }],
    story_events: [{
      id: 'EVT001',
      title: 'Lamp cracks',
      occurs_in: 'SC001',
      location_ref: location,
      ...(transition ? { on_transitions: [transition] } : {}),
    }],
  }));
}

/**
 * @param {string} directory
 * @param {Record<string, unknown>[]} scenes
 */
function putScreenplayFixture(directory, scenes) {
  editYaml(directory, 'narrative.yaml', (document) => {
    const planes = /** @type {{ orchestration: Record<string, unknown> }} */ (document.planes);
    planes.orchestration.screenplay = 'orchestration/screenplay.yaml';
  });
  put(directory, 'orchestration/screenplay.yaml', YAML.stringify({ version: '1.0.0', scenes }));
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

const schemaPointerCases = [
  {
    plane: 'orchestration',
    role: 'screenplay',
    document: {
      version: '1.0.0',
      scenes: [{
        scene_ref: 'SC001',
        blocks: [{ id: 'SB001', kind: 'action' }],
      }],
    },
    breakDocument(document) {
      document.unknown = true;
      document.scenes[0].number = false;
      document.scenes[0].blocks[0].kind = 'transition';
    },
    paths: ['/', '/scenes/0/blocks/0', '/scenes/0/number'],
  },
  {
    plane: 'knowledge',
    role: 'infographics',
    document: {
      version: '1.0.0',
      infographics: [{ id: 'IG001', picture_edition: 1, nodes: [{ id: 'first', kind: 'step' }] }],
    },
    breakDocument(document) {
      document.unknown = true;
      document.version = false;
    },
    paths: ['/', '/version'],
  },
];

for (const { plane, role, document, breakDocument, paths } of schemaPointerCases) {
  test(`schema-checks a declared ${role} file`, (context) => {
    const modelPath = createMinimalModel(context);
    const options = { modelPath, schemasPath: SCHEMAS_DIR };
    const file = `${plane}/custom-${role}.yaml`;
    editYaml(modelPath, 'narrative.yaml', (manifest) => {
      manifest.planes[plane][role] = file;
    });
    put(modelPath, file, YAML.stringify(document));
    const valid = validateNarrative(options);
    assert.equal(valid.exit_code, 0, JSON.stringify(valid.findings));

    editYaml(modelPath, file, breakDocument);
    const broken = validateNarrative(options);
    assert.equal(broken.exit_code, 1, `Malformed ${role} must fail strict validation`);
    assert.equal(broken.summary.files_checked, valid.summary.files_checked);
    assert.equal(valid.summary.files_checked, 8);
    assert.deepEqual(broken.findings.map(({ code, severity, pointerLabel, file: findingFile, path: pointer }) => ({
      code, severity, pointerLabel, file: findingFile, path: pointer,
    })).sort((first, second) => first.path.localeCompare(second.path)), paths.map((pointer) => ({
      code: 'schema_violation',
      severity: 'error',
      pointerLabel: `${plane}.${role}`,
      file,
      path: pointer,
    })));

    const compat = validateNarrative({ ...options, compat: true });
    assert.equal(compat.exit_code, 0);
    assert.equal(compat.findings.filter(({ code }) => code === 'compat_schema_warning').length, paths.length);
  });
}

test('requires the new schemas only when their plane files are loaded', (context) => {
  const modelPath = createMinimalModel(context);
  const schemasPath = path.join(modelPath, 'schemas');
  fs.cpSync(CURRENT_SCHEMAS_DIR, schemasPath, {
    recursive: true,
    filter: (source) => !['narrative.screenplay.schema.yaml', 'narrative.infographics.schema.yaml']
      .includes(path.basename(source)),
  });
  const options = { modelPath, schemasPath };
  const withoutEither = validateNarrative(options);
  assert.equal(withoutEither.exit_code, 0);
  assert.equal(withoutEither.summary.files_checked, 7);
  assert.deepEqual(withoutEither.findings, []);

  const file = 'knowledge/infographics.yaml';
  editYaml(modelPath, 'narrative.yaml', (manifest) => {
    manifest.planes.knowledge.infographics = file;
  });
  put(modelPath, file, YAML.stringify(schemaPointerCases[1].document));
  const declaredWithoutSchema = validateNarrative(options);
  assert.equal(declaredWithoutSchema.exit_code, 2);
  assert.equal(declaredWithoutSchema.findings[0].code, 'schemas_unavailable');
  assert.match(declaredWithoutSchema.findings[0].message, /knowledge\.infographics/);
});

test('discovers the latest schema line in a public installation', (context) => {
  const modelPath = createMinimalModel(context);
  const validatorPath = path.join(modelPath, 'tools', 'validator');
  put(modelPath, 'schema/v1.6/narrative.talk.schema.yaml', '{}');
  put(modelPath, 'schema/v1.7/narrative.talk.schema.yaml', '{}');
  assert.equal(resolveDefaultSchemasDir(validatorPath), path.join(modelPath, 'schema', 'v1.7'));
});

test('passes valid linear and branching 1.1.0 models via CLI positional path, --model, and --json', (context) => {
  const linearDir = createMinimalModel(context, { withGraph: false });
  const linearPositional = runCli([linearDir, '--schemas', SCHEMAS_DIR]);
  assert.equal(linearPositional.status, 0, linearPositional.stdout + linearPositional.stderr);
  assert.match(linearPositional.stdout, /PASSED with 0 warning\(s\)\./);
  assert.doesNotMatch(linearPositional.stderr, /unknown format .* ignored/);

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
  assert.ok(strict.findings.some((f) => f.code === 'missing_reference'
    && f.message.includes('E999')));
  assert.ok(compat.findings.some((f) => f.code === 'missing_reference'
    && f.message.includes('E999')));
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
      compat.findings.some((f) => f.layer === 'graph'
        && f.code === testCase.code
        && f.severity === 'error'),
      `${testCase.name} expected ${testCase.code}`,
    );
  }
});

for (const { format, timed, code } of [
  { format: 'post_series', timed: false, code: undefined },
  { format: 'reading_outline', timed: false, code: undefined },
  { format: 'lecture', timed: false, code: 'timing_untimed_requires_reading_outline' },
  { format: 'post_series', timed: true, code: 'post_series_requires_untimed' },
]) {
  test(`${code ? 'refuses' : 'accepts'} a ${format} with ${timed ? 'timed' : 'untimed'} scenes`, (context) => {
    const modelPath = createMinimalModel(context);
    fs.rmSync(path.join(modelPath, 'delivery'), { recursive: true });
    editYaml(modelPath, 'narrative.yaml', (manifest) => {
      delete manifest.planes.delivery.variants;
    });
    editYaml(modelPath, 'intent/intent.yaml', (intent) => {
      intent.constraints.format = format;
      if (!timed && format !== 'lecture') {
        delete intent.constraints.duration_minutes;
      }
    });
    if (!timed) {
      editYaml(modelPath, 'orchestration/scenes.yaml', (document) => {
        document.timing = 'untimed';
        for (const scene of /** @type {Record<string, unknown>[]} */ (document.scenes)) {
          delete scene.timebox;
        }
      });
    }

    const { findings } = validateNarrative({ modelPath, schemasPath: SCHEMAS_DIR });
    assert.deepEqual(findings
      .filter(({ severity, path: place }) => severity === 'error' && (code === undefined || place === 'timing'))
      .map(({ code: found, file }) => ({ found, file })), code
      ? [{ found: code, file: 'orchestration/scenes.yaml' }]
      : []);
  });
}

test('structure pays_off and beat errors, gap warnings, and malformed authored slides', (context) => {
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

  const slidesDir = createMinimalModel(context);
  editYaml(slidesDir, 'narrative.yaml', (doc) => {
    const planes = /** @type {Record<string, Record<string, unknown>>} */ (doc.planes);
    planes.delivery.slides = 'delivery/slides.yaml';
  });
  put(slidesDir, 'delivery/slides.yaml', 'slides: [unclosed');
  const slidesRes = validateNarrative({ modelPath: slidesDir, schemasPath: SCHEMAS_DIR });
  assert.equal(slidesRes.exit_code, 2);
  assert.equal(slidesRes.load_status, 'load_error');
  assert.equal(slidesRes.load_error?.code, 'plane_parse_error');
  assert.equal(slidesRes.load_error?.path, path.join(slidesDir, 'delivery/slides.yaml'));
  assert.match(slidesRes.load_error?.message ?? '', /at line 1,/u);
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
    assert.ok(compat.findings.some((f) => f.code === m.code
      && f.severity === 'error'), `${m.name} expected ${m.code}`);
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
    if (options.film) {
      variant.film = { voice: { source: 'none' } };
    }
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
    assert.ok(findings.some(({ code, path }) => code === 'schema_violation'
      && path === '/script/on_slide/0'));
  }
});

/**
 * @param {import('node:test').TestContext} context
 * @param {Record<string, unknown>[]} recordTitles
 * @param {{ language?: string, film?: boolean, trace?: boolean, wrongKind?: boolean, authoringScript?: boolean,
 *   parts?: boolean, derivedOrder?: string[], threads?: boolean }} [options]
 */
function validateRecordTitles(context, recordTitles, options = {}) {
  const dir = createMinimalModel(context);
  if (options.threads) {
    editYaml(dir, 'orchestration/scenes.yaml', (doc) => {
      const [first, second] = /** @type {any[]} */ (doc.scenes);
      doc.plot_threads = [{ id: 'THD001', label: 'The proof', scene_refs: [first.id, second.id] }];
      doc.dramatic_promises = [{
        id: 'PRM001', prompt: 'Will the proof hold?', opened_in_scene_ref: first.id,
        expectation: 'answer', closed_in_scene_refs: [second.id],
      }];
    });
  }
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
    if (options.authoringScript) {
      planes.delivery.script = 'delivery/script.en-US.yaml';
    }
  });
  editYaml(dir, 'orchestration/scenes.yaml', (doc) => {
    const [subject, trace] = /** @type {any[]} */ (doc.scenes);
    subject.slide_hooks = { suggested_slides: [{ id: 'SL001', kind: 'concept', title: 'Subject' }] };
    trace.slide_hooks = { suggested_slides: [{ id: 'SL002', kind: options.trace === false ? 'concept' : 'diagram', title: 'Trace of SL001' }] };
    if (options.derivedOrder) {
      subject.slide_hooks.suggested_slides.push({
        id: 'SL003', kind: 'concept', title: 'Supporting evidence', refs: { evidence: ['E001'] },
      });
      trace.slide_hooks.suggested_slides[0] = {
        id: 'SL002', kind: 'diagram', title: 'Two paths', bullets: ['SL001'],
        visual: { kind: 'trace', trace_refs: ['SL001', 'SL003'] },
      };
      doc.deck_projection = { slide_refs: options.derivedOrder };
    }
  });
  editYaml(dir, 'delivery/variants.yaml', (doc) => {
    const [variant] = /** @type {any[]} */ (doc.variants);
    variant.language = options.language ?? 'pl-PL';
    if (options.film) {
      variant.film = { voice: { source: 'none' } };
    }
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
      script: { scenes: [], ...(recordTitles.length > 0 ? { record_titles: recordTitles } : {}) },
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

test('derived trace title coverage follows the explicit subjects in the projected deck', (context) => {
  const titles = [
    { target_ref: 'SC001', title: 'Otwarcie' },
    { target_ref: 'CLM001', title: 'Teza' },
    { target_ref: 'E001', title: 'Dowód' },
  ];
  const warnings = (/** @type {typeof titles} */ localized, /** @type {string[]} */ derivedOrder) => {
    const findings = validateRecordTitles(context, localized, { derivedOrder });
    assert.deepEqual(findings.filter(({ severity }) => severity === 'error'), []);
    return findings.filter(({ code }) => code === 'deck_trace_missing_title').map(({ message }) => message);
  };
  const order = ['SL002', 'SL003', 'SL001'];
  assert.deepEqual(warnings(titles, order), []);
  assert.deepEqual(warnings([], order), [
    'Deck variant DLV001 has no pl-PL trace titles for CLM001 (en-US), E001 (en-US), SC001 (en-US).',
  ]);
  assert.deepEqual(warnings([], ['SL003', 'SL001']), []);
});

test('record titles require a supported target and a nonblank title', (context) => {
  for (const [entry, field] of [
    [{ target_ref: 'IG001', title: 'Unsupported target' }, 'target_ref'],
    [{ target_ref: 'GX01', title: 'Malformed goal' }, 'target_ref'],
    [{ target_ref: 'P001', title: 'Unsupported prefix' }, 'target_ref'],
    [{ target_ref: 'SC001', title: ' \t ' }, 'title'],
  ]) {
    const findings = validateRecordTitles(context, [/** @type {Record<string, unknown>} */ (entry)]);
    assert.ok(findings.some(({ code, path }) =>
      code === 'schema_violation'
        && path === `/script/record_titles/0/${field}`));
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

test('thread and promise titles resolve by prefix and repeat or dangle as errors', (context) => {
  const findings = validateRecordTitles(context, [
    { target_ref: 'THD001', title: 'Dowód' },
    { target_ref: 'PRM001', title: 'Czy dowód się utrzyma?' },
    { target_ref: 'THD999', title: 'Brak' },
    { target_ref: 'PRM001', title: 'Drugi' },
  ], { threads: true });
  assert.equal(findings.filter(({ layer }) => layer === 'schema').length, 0);
  assert.deepEqual(findings.filter(({ path }) => path?.startsWith('script.record_titles'))
    .map(({ code, path, severity }) => [code, path, severity]).sort(), [
    ['missing_reference', 'script.record_titles[2].target_ref', 'error'],
    ['script_duplicate_record_title', 'script.record_titles[3].target_ref', 'error'],
  ]);
  assert.match(findings.find(({ code }) => code === 'missing_reference')?.message ?? '', /THD999.*plot_thread/);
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

function createPictureModel(context, withGraph = true) {
  const dir = createMinimalModel(context, { withGraph });
  editYaml(dir, 'narrative.yaml', (doc) => {
    doc.planes.knowledge.assets = 'knowledge/assets.yaml';
  });
  put(dir, 'knowledge/assets.yaml', YAML.stringify({
    version: '1.0.0',
    assets: [
      { id: 'A001', title: 'Vector diagram', kind: 'example', illustrates: {},
        media: { source: { file: 'media/example.svg' }, alt: 'A diagram.' } },
      { id: 'A002', title: 'Photograph', kind: 'example', illustrates: {},
        media: { source: { file: 'media/example.WeBP' }, alt: 'A photograph.' } },
      { id: 'A003', title: 'Asset without media', kind: 'example', illustrates: {} },
    ],
  }));
  return dir;
}

test('graph pictures require a local raster asset', (context) => {
  const dir = createPictureModel(context);
  editYaml(dir, 'orchestration/scenes.yaml', (doc) => {
    doc.graph.transitions[0].arrival_picture_ref = 'A001';
    doc.graph.decisions = [{ scene_id: 'SC001', picture_ref: 'A003' }];
  });
  const validate = () => validateNarrative({ modelPath: dir, schemasPath: SCHEMAS_DIR });
  const report = validate();
  assert.equal(report.exit_code, 1);
  assert.deepEqual(report.findings.map(({ code, path, severity }) => [code, path, severity]), [
    ['graph_picture_asset_requires_local_raster', 'graph.transitions[0].arrival_picture_ref', 'error'],
    ['graph_picture_asset_requires_local_raster', 'graph.decisions[0].picture_ref', 'error'],
  ]);

  editYaml(dir, 'orchestration/scenes.yaml', (doc) => {
    doc.graph.transitions[0].arrival_picture_ref = 'A002';
    doc.graph.decisions[0].picture_ref = 'A002';
  });
  assert.deepEqual(validate().findings, []);
});

test('graph picture references resolve to a single asset', (context) => {
  const dir = createPictureModel(context);
  editYaml(dir, 'knowledge/concepts.yaml', (doc) => {
    doc.concepts.push({ id: 'A098', term: 'Other kind', definition: 'A concept, even with an asset-shaped ID.' });
  });
  editYaml(dir, 'orchestration/scenes.yaml', (doc) => {
    doc.graph.transitions[0].arrival_picture_ref = 'A099';
    doc.graph.decisions = [{ scene_id: 'SC001', picture_ref: 'A098' }];
  });
  const validate = () => validateNarrative({ modelPath: dir, schemasPath: SCHEMAS_DIR }).findings;
  const references = () => validate()
    .filter(({ layer }) => layer === 'reference')
    .map(({ code, path }) => [code, path]);
  assert.deepEqual(references(), [
    ['missing_reference', 'graph.transitions[0].arrival_picture_ref'],
    ['invalid_reference_kind', 'graph.decisions[0].picture_ref'],
  ]);

  editYaml(dir, 'knowledge/assets.yaml', (doc) => {
    doc.assets.push({ ...doc.assets[1] });
  });
  editYaml(dir, 'orchestration/scenes.yaml', (doc) => {
    doc.graph.transitions[0].arrival_picture_ref = 'A002';
    doc.graph.decisions[0].picture_ref = 'A002';
  });
  assert.deepEqual(references(), [
    ['ambiguous_reference', 'graph.transitions[0].arrival_picture_ref'],
    ['ambiguous_reference', 'graph.decisions[0].picture_ref'],
  ]);
});

test('a picture decision requires the exact choice anchor and cannot repeat it', (context) => {
  const dir = createPictureModel(context);
  editYaml(dir, 'narrative.yaml', (doc) => {
    doc.planes.orchestration.screenplay = 'orchestration/screenplay.yaml';
  });
  put(dir, 'orchestration/screenplay.yaml', YAML.stringify({
    version: '1.0.0',
    scenes: [
      { scene_ref: 'SC001', segments: [{ id: 'SEG001' }, { id: 'SEG002' }] },
      { scene_ref: 'SC002', segments: [{ id: 'SEG003' }] },
    ],
  }));
  const file = 'orchestration/scenes.yaml';
  editYaml(dir, file, (doc) => {
    doc.graph.transitions[0].from_segment = 'SEG001';
    doc.graph.decisions = [{ scene_id: 'SC001', after_segment: 'SEG001', picture_ref: 'A002' }];
  });

  const validate = () => validateNarrative({ modelPath: dir, schemasPath: SCHEMAS_DIR }).findings;
  const graphFindings = () => validate()
    .filter(({ layer }) => layer === 'graph')
    .map(({ code, path }) => [code, path]);
  assert.deepEqual(validate(), []);

  editYaml(dir, file, (doc) => {
    doc.graph.decisions.push(
      { scene_id: 'SC001', after_segment: 'SEG001', time_limit_seconds: 8 },
      { scene_id: 'SC001', after_segment: 'SEG002', picture_ref: 'A002' },
      { scene_id: 'SC001', after_segment: 'SEG003', picture_ref: 'A002' },
      { scene_id: 'SC001', picture_ref: 'A002' },
    );
  });
  assert.deepEqual(graphFindings(), [
    ['graph_duplicate_decision', 'graph.decisions[1]'],
    ['graph_decision_without_choice', 'graph.decisions[2]'],
    ['graph_segment_not_in_scene', 'graph.decisions[3].after_segment'],
    ['graph_decision_without_choice', 'graph.decisions[4]'],
  ]);

  editYaml(dir, file, (doc) => {
    doc.graph.decisions = [
      { scene_id: 'SC001', after_segment: 'SEG001', picture_ref: 'A002', no_input_choice: 'TR099' },
    ];
    doc.graph.transitions.push({ ...doc.graph.transitions[0] });
  });
  assert.deepEqual(graphFindings(), [
    ['graph_duplicate_transition_id', 'graph.transitions[1].id'],
    ['graph_no_input_choice_not_offered', 'graph.decisions[0].no_input_choice'],
  ]);
});

test('rejects an undeclared event location without a screenplay', (context) => {
  const directory = createMinimalModel(context);
  putStoryworldLocationFixture(directory, { location: 'LOC009' });

  assertRejectedByValidators(directory, {
    code: 'missing_reference',
    path: 'story_events[0].location_ref',
  });
});

test('rejects an event location that disagrees with its outgoing route setting', (context) => {
  const directory = createMinimalModel(context, { withGraph: true });
  putStoryworldLocationFixture(directory, { location: 'LOC003', transition: 'TR001' });
  putScreenplayFixture(directory, [{
    scene_ref: 'SC001',
    setting: { place: 'exterior', location_ref: 'LOC003' },
    route_settings: [{
      story_transition_refs: ['TR001'],
      setting: { place: 'exterior', location_ref: 'LOC001' },
    }],
    blocks: [{ id: 'SB001', kind: 'action', story_transition_refs: ['TR001'] }],
  }]);

  assertRejectedByValidators(directory, {
    code: 'storyworld_event_location_mismatch',
    path: 'story_events[0].location_ref',
  });
});

for (const firstScene of ['SC001', 'SC002']) {
  test(`rejects a pictured decision on a duplicate segment with ${firstScene} declared first`, (context) => {
    const directory = createPictureModel(context);
    const secondScene = firstScene === 'SC001' ? 'SC002' : 'SC001';
    putScreenplayFixture(directory, [firstScene, secondScene].map((scene) => ({
      scene_ref: scene,
      segments: [{ id: 'SEG001' }],
    })));
    editYaml(directory, 'orchestration/scenes.yaml', (document) => {
      const graph = /** @type {{ transitions: Record<string, unknown>[], decisions?: unknown[] }} */
        (document.graph);
      graph.transitions[0].from_segment = 'SEG001';
      graph.decisions = [{ scene_id: 'SC001', after_segment: 'SEG001', picture_ref: 'A002' }];
    });

    assertRejectedByValidators(directory, {
      code: 'graph_ambiguous_segment',
      path: 'graph.decisions[0].after_segment',
    }, {
      code: 'screenplay_duplicate_segment_id',
      path: 'scenes[1].segments[0].id',
    });
  });
}

for (const { description, referencePath, infographic, screenplayScene } of [
  {
    description: 'infographic drill-down',
    referencePath: 'infographics[0].nodes[0].detail_infographic_ref',
    infographic: { nodes: [{ id: 'first', kind: 'step', detail_infographic_ref: 'IG999' }] },
  },
  {
    description: 'infographic scene',
    referencePath: 'infographics[0].scene_refs[0]',
    infographic: { nodes: [{ id: 'first', kind: 'step' }], scene_refs: ['SC999'] },
  },
  {
    description: 'screenplay action transition',
    referencePath: 'scenes[0].blocks[0].story_transition_refs[0]',
    screenplayScene: { blocks: [{ id: 'SB001', kind: 'action', story_transition_refs: ['TR999'] }] },
  },
  {
    description: 'screenplay route-setting transition',
    referencePath: 'scenes[0].route_settings[0].story_transition_refs[0]',
    screenplayScene: { route_settings: [{
      story_transition_refs: ['TR999'],
      setting: { place: 'exterior', location_ref: 'LOC001' },
    }] },
  },
]) {
  test(`rejects a missing ${description} reference at its YAML location`, (context) => {
    const modelPath = createMinimalModel(context, { withGraph: true });
    const file = infographic ? 'knowledge/infographics.yaml' : 'orchestration/screenplay.yaml';
    if (infographic) {
      editYaml(modelPath, 'narrative.yaml', (manifest) => {
        manifest.planes.knowledge.infographics = file;
      });
      put(modelPath, file, YAML.stringify({
        version: '1.0.0',
        infographics: [{ id: 'IG001', picture_edition: 1, ...infographic }],
      }));
    } else {
      if (screenplayScene?.route_settings) {
        putStoryworldLocationFixture(modelPath, { location: 'LOC001' });
      }
      putScreenplayFixture(modelPath, [{ scene_ref: 'SC001', ...screenplayScene }]);
    }

    const report = validateNarrative({ modelPath, schemasPath: SCHEMAS_DIR });
    assert.deepEqual({
      exitCode: report.exit_code,
      findings: report.findings.map(({ code, severity, file, path }) => ({ code, severity, file, path })),
    }, {
      exitCode: 1,
      findings: [{ code: 'missing_reference', severity: 'error', file, path: referencePath }],
    });
  });
}

test('rejects duplicate screenplay segment IDs even without a branching graph', (context) => {
  const modelPath = createMinimalModel(context);
  putScreenplayFixture(modelPath, ['SC001', 'SC002'].map((scene) => ({
    scene_ref: scene,
    segments: [{ id: 'SEG001' }],
  })));

  const report = validateNarrative({ modelPath, schemasPath: SCHEMAS_DIR });
  assert.equal(report.exit_code, 1);
  assert.deepEqual(report.findings.map(({ code, severity, file, path, message }) => ({
    code, severity, file, path, message,
  })), [{
    code: 'screenplay_duplicate_segment_id',
    severity: 'error',
    file: 'orchestration/screenplay.yaml',
    path: 'scenes[1].segments[0].id',
    message: "orchestration.screenplay.scenes[1].segments[0].id: duplicate segment ID 'SEG001'; it is already declared at scenes[0].segments[0]",
  }]);
});

test('graphless scenes cannot name a graph picture', (context) => {
  const dir = createPictureModel(context, false);
  editYaml(dir, 'orchestration/scenes.yaml', (doc) => {
    doc.scenes[0].arrival_picture_ref = 'A002';
  });
  const { findings } = validateNarrative({ modelPath: dir, schemasPath: SCHEMAS_DIR });
  assert.ok(findings.some(({ code, path }) => code === 'schema_violation'
    && path === '/scenes/0'));
});


for (const [plane, role] of [
  ['orchestration', 'screenplay'],
  ['knowledge', 'infographics'],
  ['delivery', 'slides'],
]) {
  test(`rejects missing and unreadable ${plane}.${role} files`, (context) => {
    const modelPath = createMinimalModel(context);
    const file = `${plane}/declared-${role}.yaml`;
    const label = `${plane}.${role}`;
    editYaml(modelPath, 'narrative.yaml', (manifest) => {
      manifest.planes[plane][role] = file;
    });

    const options = { modelPath, schemasPath: SCHEMAS_DIR };
    const missing = validateNarrative(options);
    assert.equal(missing.exit_code, 1);
    const finding = missing.findings.find(({ code }) => code === 'missing_model_file');
    assert.equal(finding?.pointerLabel, label);
    assert.equal(finding?.path, `planes.${label}`);
    assert.ok(finding?.message.includes(file));
    assert.equal(validateNarrative({ ...options, compat: true }).exit_code, 1);

    fs.mkdirSync(path.join(modelPath, file), { recursive: true });
    const unreadable = validateNarrative(options);
    assert.equal(unreadable.exit_code, 2);
    assert.equal(unreadable.load_error?.code, 'plane_read_error');
    assert.ok(unreadable.load_error?.message.includes(label));
    assert.ok(unreadable.load_error?.message.includes(file));

    if (role !== 'slides') {
      fs.rmdirSync(path.join(modelPath, file));
      put(modelPath, file, 'version: [unclosed');
      const malformed = validateNarrative(options);
      assert.equal(malformed.exit_code, 2);
      assert.equal(malformed.load_error?.code, 'plane_parse_error');
      assert.ok(malformed.load_error?.message.includes(label));
      assert.ok(malformed.load_error?.message.includes(file));
    }
  });
}


test('dispatches every pointer declared in the root schema of the current release', (context) => {
  const modelPath = createMinimalModel(context);
  const schema = YAML.parse(fs.readFileSync(path.join(CURRENT_SCHEMAS_DIR, 'narrative.talk.schema.yaml'), 'utf8'));
  const roles = Object.entries(schema.properties.planes.properties).flatMap(([plane, section]) =>
    Object.keys(section.properties).filter((role) => role !== 'folder').map((role) => [plane, role]));

  editYaml(modelPath, 'narrative.yaml', (manifest) => {
    for (const [plane, role] of roles) {
      const file = `${plane}/pointer-${role}.yaml`;
      manifest.planes[plane][role] = role === 'scripts' ? [file] : file;
      put(modelPath, file, '{}');
    }
  });

  const source = readNarrativeSource(modelPath);
  assert.deepEqual(source.diagnostics, []);
  const pointers = source.pointers.map(({ plane, role, status, schemaUrn }) => {
    assert.equal(status, 'loaded');
    if (role === 'slides') {
      assert.equal(schemaUrn, null);
    } else {
      const schemaRole = role === 'scripts' ? 'script' : role;
      assert.equal(schemaUrn, `urn:narrative:${schemaRole}:1.0.0`);
    }
    return `${plane}.${role}`;
  });
  assert.deepEqual(pointers.sort(), roles.map(([plane, role]) => `${plane}.${role}`).sort());
});

function createDerivedDeckModel(context, withGraph = false) {
  const directory = createPictureModel(context, withGraph);
  editYaml(directory, 'narrative.yaml', (document) => {
    const planes = /** @type {{ delivery: Record<string, string> }} */ (document.planes);
    planes.delivery.script = 'delivery/script.yaml';
  });
  editYaml(directory, 'orchestration/scenes.yaml', (document) => {
    document.deck_projection = {};
    document.scenes[0].slide_hooks = { suggested_slides: [
      { id: 'SL001', visual: { kind: 'trace', trace_refs: ['SL002'] } },
    ] };
    document.scenes[1].slide_hooks = { suggested_slides: [
      { id: 'SL002', visual: { kind: 'image', asset_ref: 'A001' } },
    ] };
    const scenes = /** @type {Record<string, unknown>[]} */ (document.scenes);
    scenes.push({ id: 'SC003', title: 'Afterword', role: 'close', timebox: { target: 0 }, covers: {} });
  });
  editYaml(directory, 'knowledge/assets.yaml', (document) => {
    document.assets[0].deck_picture = { uri: 'media/example.{language}.svg', alt: 'A diagram.' };
  });
  editYaml(directory, 'delivery/variants.yaml', (document) => {
    const variants = /** @type {Record<string, unknown>[]} */ (document.variants);
    variants.push({
      ...variants[0], id: 'DLV002', language: 'pl-PL', duration_minutes: 5,
      scene_selection: { scene_ids: ['SC001', 'SC003'] },
    });
  });
  put(directory, 'delivery/script.yaml', YAML.stringify({
    version: '1.0.0', generation: { status: 'draft' }, voice: { language: 'pl-PL' },
    script: { title: 'Próba', scenes: [], on_slide: [
      { slide_ref: 'SL001', title: 'Wstęp' }, { scene_ref: 'SC003', title: 'Posłowie' },
    ] },
  }));
  return directory;
}

const deckCodes = /^(slide_|deck_slide_id_exhausted$|legacy_slides_deprecated$)/u;

function deckLocations(findings) {
  return findings.filter(({ code }) => deckCodes.test(code)).map(({ code, severity, file, path }) =>
    [code, severity, file, path]).sort();
}

function assertCoreDeckCorrespondence(directory, report, compat = false) {
  if (!fs.existsSync(CORE_SHIM)) {
    return;
  }
  const args = [CORE_SHIM, '--model', directory, '--json'];
  if (compat) {
    args.push('--compat');
  }
  const core = spawnSync(process.execPath, args, { encoding: 'utf8' });
  assert.equal(core.status, report.exit_code, core.stdout + core.stderr);
  const normalize = (findings) => findings
    .filter(({ code, path }) => deckCodes.test(code)
      || code === 'deck_variant_scene_unknown'
      || code.startsWith('script_slide_cue')
      || path.startsWith('script.on_slide'))
    .map(({ code, severity, file, path, message }) => [code, severity, file, path, message])
    .sort();
  assert.deepEqual(normalize(report.findings), normalize(JSON.parse(core.stdout).findings));
}

for (const withGraph of [false, true]) {
  const resource = withGraph ? 'branching' : 'linear';
  test(`derived ${resource} sources report selected trace exclusions and missing picture files`, (context) => {
    const directory = createDerivedDeckModel(context, withGraph);
    const options = { modelPath: directory, schemasPath: SCHEMAS_DIR };
    const report = validateNarrative(options);
    assert.deepEqual(deckLocations(report.findings), [
      ['slide_picture_file_missing', 'warning', 'knowledge/assets.yaml', 'assets[0].deck_picture.uri'],
      ['slide_trace_ref_excluded', 'warning', 'orchestration/scenes.yaml', 'scenes[0].slide_hooks.suggested_slides[0].visual.trace_refs[0]'],
    ]);
    assert.deepEqual(report.sections.schema, []);
    assert.ok(!report.findings.some(({ code }) => code === 'deck_slide_missing_words'));
    assertCoreDeckCorrespondence(directory, report);
  });
}

test('invalid opted-in deck sources retain authored locations and fail in compat mode', (context) => {
  const directory = createDerivedDeckModel(context);
  editYaml(directory, 'orchestration/scenes.yaml', (document) => {
    document.deck_projection = { slide_refs: ['SL001', 'SL002', 'SL099'] };
    document.scenes[0].slide_hooks.suggested_slides[0].visual.trace_refs = ['SL001', 'SL098'];
    document.scenes[1].slide_hooks.suggested_slides[0].body_blocks = [{ type: 'image_ref', asset_ref: 'A099' }];
    document.scenes[1].slide_hooks.suggested_slides.push({ id: 'SL001' });
  });
  editYaml(directory, 'knowledge/assets.yaml', (document) => {
    document.assets[0].deck_picture.uri = '../outside.svg';
  });
  const report = validateNarrative({ modelPath: directory, schemasPath: SCHEMAS_DIR, compat: true });
  assert.equal(report.exit_code, 1);
  assert.deepEqual(deckLocations(report.findings), [
    ['slide_id_duplicate', 'error', 'orchestration/scenes.yaml', 'scenes[1].slide_hooks.suggested_slides[1].id'],
    ['slide_order_ref_unknown', 'error', 'orchestration/scenes.yaml', 'deck_projection.slide_refs[2]'],
    ['slide_picture_path_invalid', 'error', 'knowledge/assets.yaml', 'assets[0].deck_picture.uri'],
    ['slide_picture_path_invalid', 'error', 'knowledge/assets.yaml', 'assets[0].deck_picture.uri'],
    ['slide_picture_ref_invalid', 'error', 'orchestration/scenes.yaml', 'scenes[1].slide_hooks.suggested_slides[0].body_blocks[0].asset_ref'],
    ['slide_trace_ref_invalid', 'error', 'orchestration/scenes.yaml', 'scenes[0].slide_hooks.suggested_slides[0].visual.trace_refs[0]'],
    ['slide_trace_ref_invalid', 'error', 'orchestration/scenes.yaml', 'scenes[0].slide_hooks.suggested_slides[0].visual.trace_refs[1]'],
  ]);
  assertCoreDeckCorrespondence(directory, report, true);
});

test('a malformed declared slide file takes precedence over a derived deck source conflict', (context) => {
  const directory = createDerivedDeckModel(context);
  editYaml(directory, 'narrative.yaml', (document) => {
    const planes = /** @type {{ delivery: Record<string, string> }} */ (document.planes);
    planes.delivery.slides = 'delivery/slides.yaml';
  });
  put(directory, 'delivery/slides.yaml', 'version: [unclosed');
  const report = validateNarrative({ modelPath: directory, schemasPath: SCHEMAS_DIR });
  assert.equal(report.exit_code, 2);
  assert.equal(report.load_error?.code, 'plane_parse_error');
  assert.equal(report.load_error?.path, path.join(directory, 'delivery/slides.yaml'));
});

test('opted-in conflict reports the declaration when the legacy file is missing', (context) => {
  const directory = createDerivedDeckModel(context);
  editYaml(directory, 'narrative.yaml', (document) => {
    const planes = /** @type {{ delivery: Record<string, string> }} */ (document.planes);
    planes.delivery.slides = 'delivery/slides.yaml';
  });
  const report = validateNarrative({ modelPath: directory, schemasPath: SCHEMAS_DIR });
  assert.equal(report.load_status, 'loaded');
  assert.equal(report.exit_code, 1);
  assert.ok(report.findings.some(({ code, path }) => code === 'slide_source_conflict'
    && path === 'deck_projection'));
  assert.ok(!report.findings.some(({ code }) => code === 'missing_model_file'));
  assertCoreDeckCorrespondence(directory, report);
});

test('an unreadable declared slide file takes precedence over a derived deck source conflict', (context) => {
  const directory = createDerivedDeckModel(context);
  editYaml(directory, 'narrative.yaml', (document) => {
    const planes = /** @type {{ delivery: Record<string, string> }} */ (document.planes);
    planes.delivery.slides = 'delivery/slides.yaml';
  });
  fs.mkdirSync(path.join(directory, 'delivery/slides.yaml'));
  const report = validateNarrative({ modelPath: directory, schemasPath: SCHEMAS_DIR });
  assert.equal(report.exit_code, 2);
  assert.equal(report.load_error?.code, 'plane_read_error');
  assert.equal(report.load_error?.path, path.join(directory, 'delivery/slides.yaml'));
});

test('derived deck picture paths reject unsupported files and symlinks outside the model', (context) => {
  const directory = createDerivedDeckModel(context);
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'narrative-picture-'));
  context.after(() => fs.rmSync(outside, { recursive: true, force: true }));
  fs.symlinkSync(outside, path.join(directory, 'media'), 'dir');
  editYaml(directory, 'knowledge/assets.yaml', (document) => {
    document.assets[1].deck_picture = { uri: 'media/example.pdf' };
  });
  editYaml(directory, 'orchestration/scenes.yaml', (document) => {
    document.scenes[1].slide_hooks.suggested_slides[0].body_blocks = [{ type: 'image_ref', asset_ref: 'A002' }];
  });
  const report = validateNarrative({ modelPath: directory, schemasPath: SCHEMAS_DIR });
  const picturePaths = report.findings.filter(({ code }) => code === 'slide_picture_path_invalid')
    .map(({ path, severity }) => [path, severity]);
  assert.ok(picturePaths.some(([path, severity]) => path === 'assets[0].deck_picture.uri'
    && severity === 'error'));
  assert.ok(picturePaths.some(([path, severity]) => path === 'assets[1].deck_picture.uri'
    && severity === 'error'));
  assert.ok(!report.findings.some(({ code }) => code === 'slide_picture_file_missing'));
  assertCoreDeckCorrespondence(directory, report);
});

test('extended scene hooks require opt-in in both scenes resources', (context) => {
  for (const withGraph of [false, true]) {
    const directory = createDerivedDeckModel(context, withGraph);
    editYaml(directory, 'orchestration/scenes.yaml', (document) => {
      delete document.deck_projection;
    });
    const options = { modelPath: directory, schemasPath: SCHEMAS_DIR };
    const strict = validateNarrative(options);
    assert.ok(strict.findings.some(({ code, path }) => code === 'schema_violation'
      && path.includes('suggested_slides')));
    assert.ok(!strict.findings.some(({ code, path, message }) =>
      code === 'schema_violation'
        && path === '/'
        && message.includes('must match "else" schema')));
    const compat = validateNarrative({ ...options, compat: true });
    assert.equal(compat.exit_code, 1);
    assert.ok(compat.findings.some(({ code, path }) =>
      code === 'slide_projection_not_enabled'
        && path === 'scenes[0].slide_hooks.suggested_slides[0].visual'));
  }
});

test('ordinary hook typos remain schema warnings in compat mode', (context) => {
  const directory = createMinimalModel(context);
  editYaml(directory, 'orchestration/scenes.yaml', (document) => {
    const [scene] = /** @type {Record<string, unknown>[]} */ (document.scenes);
    scene.slide_hooks = { suggested_slides: [{ id: 'SL001', kind: 'concept', title: 'Title', bullet: ['Typo'] }] };
  });

  const report = validateNarrative({ modelPath: directory, schemasPath: SCHEMAS_DIR, compat: true });

  assert.equal(report.exit_code, 0);
  assert.ok(report.findings.some(({ code, severity, file, path, message }) =>
    code === 'compat_schema_warning'
      && severity === 'warning'
      && file === 'orchestration/scenes.yaml'
      && path === '/scenes/0/slide_hooks/suggested_slides/0'
      && message.includes('must NOT have additional properties')));
  assert.deepEqual(deckLocations(report.findings), []);
  assertCoreDeckCorrespondence(directory, report, true);
});

test('derived deck fallback points to the selected script and cue checks use explicit order', (context) => {
  const directory = createDerivedDeckModel(context);
  editYaml(directory, 'orchestration/scenes.yaml', (document) => {
    document.deck_projection = { slide_refs: ['SL002', 'SL001'] };
    document.scenes[0].slide_hooks.suggested_slides.push(document.scenes[1].slide_hooks.suggested_slides[0]);
    delete document.scenes[1].slide_hooks;
  });
  editYaml(directory, 'delivery/script.yaml', (document) => {
    const script = /** @type {Record<string, unknown>} */ (document.script);
    script.scenes = [{
      scene_id: 'SC001', spoken_text: 'First and second.',
      cues: [
        { kind: 'slide', slide_ref: 'SL001', at: 'First' },
        { kind: 'slide', slide_ref: 'SL002', at: 'second' },
        { kind: 'slide', slide_ref: 'SL003', at: 'absent' },
      ],
    }];
  });
  const report = validateNarrative({ modelPath: directory, schemasPath: SCHEMAS_DIR });
  const { findings } = report;
  assert.deepEqual(findings.filter(({ code }) => code === 'slide_words_missing').map(({ file, path }) => [file, path]), [
    ['delivery/script.yaml', 'script.on_slide'],
  ]);
  assert.deepEqual(findings.filter(({ code }) => code.startsWith('script_slide_cue')).map(({ code, path }) => [code, path]), [
    ['script_slide_cue_unknown_slide', 'script.scenes[0].cues[2].slide_ref'],
    ['script_slide_cue_anchor_unmatched', 'script.scenes[0].cues[2].at'],
    ['script_slide_cue_out_of_order', 'script.scenes[0].cues[1].at'],
  ]);
  assertCoreDeckCorrespondence(directory, report);
});

test('derived graph, semantic check and next-ID agree on authored slide IDs', (context) => {
  const directory = createDerivedDeckModel(context);
  editYaml(directory, 'orchestration/scenes.yaml', (document) => {
    document.scenes[1].slide_hooks.suggested_slides[0].body_blocks = [{ type: 'image_ref', asset_ref: 'A002' }];
  });
  const toolsDirectory = path.dirname(VALIDATOR_DIR);
  const runTool = (tool, args) => spawnSync(process.execPath, [path.join(toolsDirectory, tool, 'cli.mjs'), ...args], { encoding: 'utf8' });
  const snapshot = path.join(directory, 'model.json');
  const builder = runTool('model-builder', [directory, '--output', snapshot]);
  assert.equal(builder.status, 0, builder.stderr);
  const model = JSON.parse(fs.readFileSync(snapshot, 'utf8'));
  assert.deepEqual(model.entities.filter(({ id }) => id.startsWith('SL')).map(({ id }) => id), ['SL001', 'SL002']);
  assert.deepEqual(model.relations.filter(({ source, target }) => source.startsWith('SL')
    && /^(SL|A)/u.test(target))
    .map(({ location }) => location.path).sort(), [
    'scenes[0].slide_hooks.suggested_slides[0].visual.trace_refs[0]',
    'scenes[1].slide_hooks.suggested_slides[0].body_blocks[0].asset_ref',
    'scenes[1].slide_hooks.suggested_slides[0].visual.asset_ref',
  ]);
  assert.equal(model.entities.find(({ id }) => id === 'A001').data.deck_picture.uri, 'media/example.{language}.svg');
  assert.deepEqual(model.occurrences.resolvedReferencesWithoutSource.filter(({ relationType }) => relationType === 'script_words_slide')
    .map(({ targetId }) => targetId), ['SL001', 'SC003']);
  const nextId = runTool('next-id', [snapshot, 'SL']);
  assert.equal(nextId.status, 0, nextId.stderr);
  assert.equal(nextId.stdout.trim(), 'SL003');
  const semantic = runTool('semantic-checker', [directory, '--json']);
  assert.equal(semantic.status, 0, semantic.stdout + semantic.stderr);
  assert.equal(JSON.parse(semantic.stdout).validation.valid, true);

  editYaml(directory, 'orchestration/scenes.yaml', (document) => {
    document.deck_projection = { slide_refs: ['SL001', 'SL002'] };
  });
  const ordered = runTool('model-builder', [directory]);
  assert.equal(ordered.status, 0, ordered.stderr);
  assert.deepEqual(JSON.parse(ordered.stdout).occurrences.resolvedReferencesWithoutSource.filter(({ field }) => field === 'slide_refs')
    .map(({ location }) => location.path), ['deck_projection.slide_refs[0]', 'deck_projection.slide_refs[1]']);
});

test('certainty fields, story_shape_basis, legacy character_relation.basis, and 1.8.14 guards behave consistently in strict and compat modes', (context) => {
  const dir = createMinimalModel(context);
  editYaml(dir, 'narrative.yaml', (manifest) => {
    manifest.schemaVersion = LEGACY_RELEASE;
    manifest.planes.knowledge.storyworld = 'knowledge/storyworld.yaml';
    manifest.planes.knowledge.evidence = 'knowledge/evidence.yaml';
  });
  put(dir, 'knowledge/evidence.yaml', YAML.stringify({
    version: '1.0.0',
    evidence: [{ id: 'E001', title: 'Harbour ledger', kind: 'internal', citation: 'Page 7.' }],
  }));
  put(dir, 'knowledge/storyworld.yaml', YAML.stringify({
    version: '1.0.0',
    characters: [
      { id: 'CHR001', name: 'Mara', appearances: [{ scene: 'SC001', presence: 'on_screen' }] },
      { id: 'CHR002', name: 'Tomas', appearances: [{ scene: 'SC001', presence: 'on_screen' }] },
    ],
    character_relations: [
      { id: 'CRL001', from_character_ref: 'CHR001', to_character_ref: 'CHR002', kind: 'trusts', basis: '   ' },
    ],
    story_events: [
      {
        id: 'EVT001',
        title: 'The lamp is lit',
        occurs_in: 'SC001',
        certainty: 'inferred',
        basis: 'Smoke rises from the tower window.',
        evidence: ['E001'],
      },
    ],
    story_facts: [
      { id: 'FCT001', statement: 'The spare wick stayed dry.', certainty: 'stated' },
    ],
  }));
  editYaml(dir, 'orchestration/scenes.yaml', (doc) => {
    doc.story_shape = 'rise';
    doc.story_shape_basis = 'The lantern is repaired before the storm reaches shore.';
  });

  // Valid on 1.8.14 (including legacy ungraded whitespace-only character_relation.basis).
  for (const compat of [false, true]) {
    const report = validateNarrative({ modelPath: dir, schemasPath: SCHEMAS_DIR, compat });
    assert.equal(report.exit_code, 0, `compat=${compat}: ${JSON.stringify(report.findings)}`);
  }

  // Invalid certainty value and evidence shape remain fatal in compat mode.
  editYaml(dir, 'knowledge/storyworld.yaml', (doc) => {
    doc.story_events[0].certainty = 'guessed';
    doc.story_events[0].evidence = [];
  });
  for (const compat of [false, true]) {
    const report = validateNarrative({ modelPath: dir, schemasPath: SCHEMAS_DIR, compat });
    assert.equal(report.exit_code, 1, `bad certainty compat=${compat}`);
    assert.ok(report.findings.some((f) => f.code === 'schema_violation' && f.path === '/story_events/0/certainty'));
    assert.ok(report.findings.some((f) => f.code === 'schema_violation' && f.path === '/story_events/0/evidence'));
  }

  // Restore valid 1.8.14 fields, then downgrade pin to 1.8.13 and confirm 1.8.14 features are refused.
  editYaml(dir, 'knowledge/storyworld.yaml', (doc) => {
    doc.story_events[0].certainty = 'inferred';
    doc.story_events[0].evidence = ['E001'];
  });
  const preCertaintyRelease = '1.8.13';
  editYaml(dir, 'narrative.yaml', (manifest) => {
    manifest.schemaVersion = preCertaintyRelease;
  });
  for (const compat of [false, true]) {
    const report = validateNarrative({ modelPath: dir, schemasPath: SCHEMAS_DIR, compat });
    assert.equal(report.exit_code, 1, `1.8.13 pin compat=${compat}`);
    const gated = report.findings
      .filter((f) => f.code === 'release_feature_unsupported')
      .map((f) => f.path)
      .sort();
    assert.deepEqual(gated, [
      '/story_events/0/basis',
      '/story_events/0/certainty',
      '/story_events/0/evidence',
      '/story_facts/0/certainty',
      '/story_shape_basis',
    ]);
  }
});

test('presenceOrder matches the storyworld appearance presence enum and strongestPresence ranks in_story_off_stage', () => {
  const storyworldSchema = YAML.parse(
    fs.readFileSync(path.join(CURRENT_SCHEMAS_DIR, 'knowledge/narrative.storyworld.schema.yaml'), 'utf8'),
  );
  const schemaEnum = storyworldSchema.$defs.appearance.properties.presence.enum;

  assert.deepEqual([...presenceOrder], schemaEnum);
  assert.equal(strongestPresence(['in_story_off_stage']), 'in_story_off_stage');
  assert.equal(strongestPresence(['mentioned', 'in_story_off_stage']), 'in_story_off_stage');
  assert.equal(strongestPresence(['in_story_off_stage', 'heard']), 'heard');
  assert.equal(strongestPresence(['in_story_off_stage', 'on_screen']), 'on_screen');
  assert.equal(strongestPresence(['unknown_value']), null);
});

test('gap_unreferenced_evidence accepts every citing surface and reports only uncited evidence', (context) => {
  const dir = createMinimalModel(context);
  editYaml(dir, 'narrative.yaml', (manifest) => {
    manifest.schemaVersion = LEGACY_RELEASE;
    manifest.planes.knowledge.evidence = 'knowledge/evidence.yaml';
    manifest.planes.knowledge.storyworld = 'knowledge/storyworld.yaml';
    manifest.planes.delivery.script = 'delivery/script.yaml';
    manifest.planes.delivery.slides = 'delivery/slides.yaml';
    manifest.planes.assurance = { folder: 'assurance', qa: 'assurance/qa.yaml' };
  });
  editYaml(dir, 'intent/intent.yaml', (intent) => {
    intent.audience.assumed_concepts = [{ concept: 'C001', basis: 'Familiar to the group.', evidence: ['E011'] }];
  });
  put(dir, 'knowledge/evidence.yaml', YAML.stringify({
    version: '1.0.0',
    evidence: [
      { id: 'E001', title: 'Claim source', kind: 'paper', citation: 'Paper 1' },
      { id: 'E002', title: 'Backs claim source', kind: 'paper', citation: 'Paper 2', backs_claims: ['CLM001'] },
      { id: 'E003', title: 'Scene cover source', kind: 'paper', citation: 'Paper 3' },
      { id: 'E004', title: 'QA source', kind: 'paper', citation: 'Paper 4' },
      { id: 'E005', title: 'Uncited source', kind: 'paper', citation: 'Paper 5' },
      { id: 'E006', title: 'Authored slide source', kind: 'paper', citation: 'Paper 6' },
      { id: 'E007', title: 'Character wording source', kind: 'paper', citation: 'Paper 7' },
      { id: 'E008', title: 'Story event source', kind: 'paper', citation: 'Paper 8' },
      { id: 'E009', title: 'Story fact source', kind: 'paper', citation: 'Paper 9' },
      { id: 'E010', title: 'Theme source', kind: 'paper', citation: 'Paper 10' },
      { id: 'E011', title: 'Assumed concept source', kind: 'paper', citation: 'Paper 11' },
      { id: 'E012', title: 'Character relation source', kind: 'paper', citation: 'Paper 12' },
      { id: 'E013', title: 'Scene intent source', kind: 'paper', citation: 'Paper 13' },
      { id: 'E014', title: 'Scene account source', kind: 'paper', citation: 'Paper 14' },
      { id: 'E015', title: 'Scene tension source', kind: 'paper', citation: 'Paper 15' },
      { id: 'E016', title: 'Promise source', kind: 'paper', citation: 'Paper 16' },
      { id: 'E017', title: 'Suggested slide source', kind: 'paper', citation: 'Paper 17' },
      { id: 'E018', title: 'Script scene source', kind: 'paper', citation: 'Paper 18' },
      { id: 'E019', title: 'Evidence supports concept', kind: 'paper', citation: 'Paper 19', supports_concepts: ['C001'] },
      { id: 'E020', title: 'Script quote source', kind: 'paper', citation: 'Paper 20' },
      { id: 'E021', title: 'Evidence used in scene', kind: 'paper', citation: 'Paper 21', used_in_scenes: ['SC001'] },
    ],
  }));
  editYaml(dir, 'knowledge/claims.yaml', (claimsDoc) => {
    claimsDoc.claims[0].evidence_refs = ['E001'];
  });
  put(dir, 'knowledge/storyworld.yaml', YAML.stringify({
    version: '1.0.0',
    characters: [
      { id: 'CHR001', name: 'Mara', appearances: [{ scene: 'SC001', presence: 'on_screen' }] },
      { id: 'CHR002', name: 'Tomas', appearances: [{ scene: 'SC001', presence: 'on_screen' }] },
    ],
    character_relations: [
      { id: 'CRL001', from_character_ref: 'CHR001', to_character_ref: 'CHR002', kind: 'trusts', evidence: ['E012'] },
    ],
    thematic_throughlines: [
      {
        id: 'THM001',
        statement: 'Careful checks avoid silent errors.',
        realizations: [{ cause_event_ref: 'EVT001', consequence_event_ref: 'EVT002' }],
        evidence: ['E010'],
      },
    ],
    story_events: [
      { id: 'EVT001', title: 'Lantern lit', occurs_in: 'SC001', evidence: ['E008'] },
      { id: 'EVT002', title: 'Harbour boat guided home', occurs_in: 'SC001', requires_events: ['EVT001'] },
    ],
    story_facts: [
      { id: 'FCT001', statement: 'The matchbox is dry.', evidence: ['E009'] },
    ],
  }));
  editYaml(dir, 'orchestration/scenes.yaml', (scenesDoc) => {
    scenesDoc.scenes[0].covers.evidence = ['E003'];
    scenesDoc.scenes[0].tension_level = 3;
    scenesDoc.scenes[0].tension_evidence = ['E015'];
    scenesDoc.scenes[0].scene_intents = [
      { character_ref: 'CHR001', objective: 'Light the lantern.', evidence: ['E013'] },
    ];
    scenesDoc.scenes[0].accounts = [
      { source_character_ref: 'CHR002', fact_ref: 'FCT001', stance: 'asserts', evidence: ['E014'] },
    ];
    scenesDoc.scenes[0].slide_hooks = {
      suggested_slides: [{ id: 'SL001', title: 'Overview', kind: 'diagram', refs: { evidence: ['E017'] } }],
    };
    scenesDoc.dramatic_promises = [
      {
        id: 'PRM001',
        prompt: 'Will the lamp light?',
        opened_in_scene_ref: 'SC001',
        expectation: 'answer',
        closed_in_scene_refs: ['SC001'],
        evidence: ['E016'],
      },
    ];
  });
  put(dir, 'delivery/script.yaml', YAML.stringify({
    version: '1.0.0',
    narrative_id: 'N001',
    generation: { status: 'draft' },
    voice: { language: 'en-US', reading_level: 'technical', tone: 'pragmatic' },
    script: {
      scenes: [
        {
          scene_id: 'SC001',
          spoken_text: 'Mara checks the matchbox and lights the lantern.',
          refs: { evidence: ['E018'] },
          interactive: [{ id: 'INT001', kind: 'poll', prompt: 'Check the lamp?' }],
        },
      ],
      on_slide: [
        { slide_ref: 'SL001', title: 'Overview', quote: { text: 'Quoted note', evidence_ref: 'E020' } },
      ],
      record_titles: [{ target_ref: 'E005', title: 'Localized uncited title' }],
      character_wording: [{ character_ref: 'CHR001', pronouns: 'she/her', basis: 'Plain diction.', evidence: ['E007'] }],
    },
  }));
  put(dir, 'delivery/slides.yaml', YAML.stringify({
    version: '1.0.0',
    slides: [{ id: 'SL001', title: 'Overview', scene_id: 'SC001', evidence_refs: ['E006'] }],
  }));
  put(dir, 'assurance/qa.yaml', YAML.stringify({
    version: '1.0.0',
    qa: [{ id: 'AQ001', question: 'Why this source?', category: 'clarification', short_answer: 'Measured directly.', refs: { evidence: ['E004'] } }],
  }));

  const report = validateNarrative({ modelPath: dir, schemasPath: SCHEMAS_DIR });
  assert.equal(report.exit_code, 0, JSON.stringify(report.findings));
  const gapWarnings = report.findings
    .filter((f) => f.code === 'gap_unreferenced_evidence')
    .map((f) => [f.path, f.severity, f.message]);
  assert.deepEqual(gapWarnings, [
    ['evidence[4]', 'warning', 'Gap: evidence E005 is not cited by any record'],
  ]);
});

test('narrative.unread-file-names-path warns without opening or editing the file', (context) => {
  const modelPath = createMinimalModel(context);
  const file = 'knowledge/spare/forgotten claims.yml';
  const contents = 'claims: [unterminated';
  put(modelPath, file, contents);
  put(modelPath, 'separate-model/narrative.yaml', '{}');
  put(modelPath, 'separate-model/claims.yaml', contents);

  const run = spawnSync(process.execPath, [CLI_PATH, modelPath, '--schemas', SCHEMAS_DIR, '--json'], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  const report = JSON.parse(run.stdout);
  assert.equal(report.valid, true);
  assert.deepEqual(report.findings.filter(({ code }) => code === 'unread_model_file'), [{
    layer: 'load',
    code: 'unread_model_file',
    severity: 'warning',
    file,
    path: 'root',
    section: 'warnings',
    message: 'Unread YAML file "knowledge/spare/forgotten claims.yml". Name it in narrative.yaml if it belongs to the model, or move it outside the model folder.',
  }]);
  assert.equal(fs.readFileSync(path.join(modelPath, file), 'utf8'), contents);
});

test('narrative.root-layer-round-trip keeps authored records and root file provenance', (context) => {
  const modelPath = createMinimalModel(context);
  const layers = [
    ['orchestration', 'scenes', 'orchestration/scenes.yaml', 'opening.scene.yml'],
    ['knowledge', 'claims', 'knowledge/claims.yaml', 'argument.yaml'],
  ];
  const layerContents = (/** @type {ReturnType<typeof readNarrativeSource>} */ source) =>
    source.pointers.filter(({ status }) => status === 'loaded').map(({ label, content }) => [label, content]);
  const original = readNarrativeSource(modelPath);
  const verdict = validateNarrative({ modelPath, schemasPath: SCHEMAS_DIR });
  assert.equal(verdict.exit_code, 0);

  const manifest = YAML.parse(fs.readFileSync(path.join(modelPath, 'narrative.yaml'), 'utf8'));
  for (const [plane, role, from, to] of layers) {
    fs.renameSync(path.join(modelPath, from), path.join(modelPath, to));
    manifest.planes[plane].folder = '.';
    manifest.planes[plane][role] = './' + to;
  }
  put(modelPath, 'narrative.yaml', YAML.stringify(manifest));

  const adopted = readNarrativeSource(modelPath);
  assert.deepEqual(layerContents(adopted), layerContents(original));
  for (const [plane, role, , to] of layers) {
    assert.equal(adopted.pointers.find(({ label }) => label === plane + '.' + role)?.relativeFile, to);
  }
  assert.equal(validateNarrative({ modelPath, schemasPath: SCHEMAS_DIR }).exit_code, verdict.exit_code);
});

test('supported side files preserve the legacy records, verdict and bytes', (context) => {
  const modelPath = createMinimalModel(context);
  const before = validateNarrative({ modelPath, schemasPath: SCHEMAS_DIR });
  const pointers = readNarrativeSource(modelPath).pointers;
  const sideFiles = [
    '_studio_player_timing.json', '_studio_media_inventory.json', '_studio_previews/scene.yml',
    'notes.md', '.narrative-lint.yml', 'reports/validation.json', 'build/presentation.yaml', 'build/film.DLV001.yaml',
    'media/scene.pl-PL.yaml', 'visuals/diagram.en-US.yaml', 'visual-config.yaml',
    'motion/deck.motion.yaml', 'motion/film.motion.yaml',
    'delivery/slides.yaml', 'delivery/slide-thumbnails.yaml', 'presentation.en-US.yaml',
    'flow-routes.pl-PL.yaml', '.artifacts/render.manifest.yaml', 'preparation.yaml',
    'cq-suite.yaml', 'wave1-cq-suite.yaml', 'wave1-expectations.yaml', 'probes/control.cq-suite.yaml',
    'versions.yaml', 'film.tokens.yaml', 'film.tokens.v02.yaml', 'film.product.yaml',
    'knowledge/story-claims.yaml', 'motion/film.motion.pl-PL.yaml', 'motion/film-a.motion.yaml',
  ];
  const contents = '\uFEFF# Preserve these bytes\r\nnot: [model YAML\r\n';
  for (const file of sideFiles) put(modelPath, file, contents);
  const after = validateNarrative({ modelPath, schemasPath: SCHEMAS_DIR });

  assert.deepEqual(readNarrativeSource(modelPath).pointers, pointers);
  assert.deepEqual(after, before);
  for (const file of sideFiles) {
    assert.deepEqual(fs.readFileSync(path.join(modelPath, file)), Buffer.from(contents));
  }
});

test('historical compat ignores a root slides key when checking deck source conflicts', (context) => {
  const modelPath = fs.mkdtempSync(path.join(os.tmpdir(), 'narrative-compat-slides-'));
  context.after(() => fs.rmSync(modelPath, { recursive: true, force: true }));
  const { stories } = JSON.parse(fs.readFileSync(path.join(VALIDATOR_DIR, 'contract-190.cases.json'), 'utf8'));
  for (const [file, contents] of Object.entries(stories['story-1.8.15'])) {
    put(modelPath, file, String(contents));
  }
  editYaml(modelPath, 'narrative.yaml', (doc) => {
    doc.slides = doc.planes.delivery.slides;
    delete doc.planes.delivery.slides;
  });
  editYaml(modelPath, 'orchestration/scenes.yaml', (doc) => {
    doc.deck_projection = {};
  });
  const result = runCli(['--model', modelPath, '--schemas', SEALED_SCHEMAS_DIR, '--compat', '--json']);
  const { findings } = JSON.parse(result.stdout);
  assert.ok(!findings.some(({ code }) => code === 'slide_source_conflict'));
  assert.ok(findings.some(({ code }) => code === 'compat_schema_warning'));
  assert.equal(result.status, 0);
});
