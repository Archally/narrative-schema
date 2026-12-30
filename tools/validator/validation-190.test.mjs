// SPDX-License-Identifier: Apache-2.0
// @ts-check
// Portable conformance tests for Narrative 1.9.0 validation: unpinned release handling,
// plain messages for removed and calculable fields, strict formats, scene-owned presence,
// F5 conditional preconditions, localized overlays, read_alone, and legacy slides.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import {
  loadNarrativeSchemaRegistry,
  resolveDefaultSchemasDir,
  resolveHistoricalSchemasDir,
  validateNarrative,
} from './index.mjs';
import { resolveAuthoredLocation } from './core/validation-190.mjs';

const VALIDATOR_DIR = path.dirname(fileURLToPath(import.meta.url));
const CLI_PATH = path.join(VALIDATOR_DIR, 'cli.mjs');
const SCHEMAS_DIR = resolveDefaultSchemasDir(VALIDATOR_DIR);
const SEALED_1815_SCHEMAS_DIR = resolveHistoricalSchemasDir();
const BUNDLE = JSON.parse(
  fs.readFileSync(path.join(VALIDATOR_DIR, 'contract-190.cases.json'), 'utf8'),
);

test('authored locations use the nearest parent in the requested document', () => {
  const provenance = {
    'scenes#': { file: 'scenes.yaml', path: '/' },
    'scenes#/scenes': { file: 'part-a.scenes.yaml', path: '/scenes' },
    'scenes#/scenes/2': { file: 'part-b.scenes.yaml', path: '/scenes/0' },
    'script:en-GB#/scenes/2/title': { file: 'en-GB.script.yaml', path: '/title' },
  };
  assert.deepEqual(resolveAuthoredLocation(provenance, 'scenes', '/scenes/2/title', 'fallback.yaml'), {
    file: 'part-b.scenes.yaml', path: '/scenes/0/title',
  });
  assert.deepEqual(resolveAuthoredLocation(provenance, 'scenes', '/scenes/20/title', 'fallback.yaml'), {
    file: 'part-a.scenes.yaml', path: '/scenes/20/title',
  });
});

test('authored locations use the root entry for the root and its unmatched descendants', () => {
  const provenance = { 'scenes#': { file: 'scenes.yaml', path: '/' } };
  assert.deepEqual(resolveAuthoredLocation(provenance, 'scenes', '/', 'fallback.yaml'), {
    file: 'scenes.yaml', path: '/',
  });
  assert.deepEqual(resolveAuthoredLocation(provenance, 'scenes', '/title', 'fallback.yaml'), {
    file: 'scenes.yaml', path: '/title',
  });
});

test('authored locations retain the fallback when the document has no matching entry', () => {
  const provenance = { 'scenes#/scenes': { file: 'scenes.yaml', path: '/scenes' } };
  assert.deepEqual(resolveAuthoredLocation(provenance, 'scenes', '/title', 'fallback.yaml'), {
    file: 'fallback.yaml', path: '/title',
  });
});

test('authored locations preserve matching for pointers without a leading slash', () => {
  const provenance = { 'scenes#scenes': { file: 'scenes.yaml', path: '/scenes' } };
  assert.deepEqual(resolveAuthoredLocation(provenance, 'scenes', 'scenes/0', 'fallback.yaml'), {
    file: 'scenes.yaml', path: '/scenes/0',
  });
});

test('authored location lookup never enumerates provenance keys', () => {
  const provenance = new Proxy({
    'scenes#/scenes/2': { file: 'scenes.yaml', path: '/scenes/0' },
  }, {
    ownKeys() { throw new Error('provenance keys must not be enumerated'); },
  });
  assert.deepEqual(resolveAuthoredLocation(provenance, 'scenes', '/scenes/2/title', 'fallback.yaml'), {
    file: 'scenes.yaml', path: '/scenes/0/title',
  });
});

/** @param {string} segment */
function decodePointerSegment(segment) {
  return segment.replace(/~1/g, '/').replace(/~0/g, '~');
}

/**
 * Apply an RFC 6902 patch array to a parsed YAML value.
 * @param {unknown} root
 * @param {Array<{ op: string, path: string, value?: unknown }>} ops
 */
function applyPatch(root, ops = []) {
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

/**
 * Resolve a fixture document path such as `story-1.9.0/orchestration/scenes.yaml` or `documents/film.yaml`.
 * @param {string} basePath
 */
function readBundleText(basePath) {
  if (Object.hasOwn(BUNDLE.documents, basePath)) {
    return BUNDLE.documents[basePath];
  }
  const slash = basePath.indexOf('/');
  if (slash !== -1) {
    const storyName = basePath.slice(0, slash);
    const rel = basePath.slice(slash + 1);
    if (Object.hasOwn(BUNDLE.stories, storyName) && Object.hasOwn(BUNDLE.stories[storyName], rel)) {
      return BUNDLE.stories[storyName][rel];
    }
  }
  throw new Error(`Unknown bundle document: ${basePath}`);
}

/**
 * Materialize a story tree into a temp directory with optional file mutations.
 * @param {import('node:test').TestContext} context
 * @param {string} baseStory
 * @param {Record<string, any>} [fileOps]
 */
function materializeStory(context, baseStory, fileOps = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'narrative-v190-'));
  context.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const files = { ...BUNDLE.stories[baseStory] };

  for (const [relPath, spec] of Object.entries(fileOps)) {
    if (spec === null || spec?.delete === true) {
      delete files[relPath];
      continue;
    }
    if (typeof spec?.rename === 'string') {
      files[spec.rename] = files[relPath];
      delete files[relPath];
      continue;
    }
    if (typeof spec?.copy === 'string') {
      let text = readBundleText(spec.copy);
      if (Array.isArray(spec.patch) && spec.patch.length > 0) {
        text = YAML.stringify(applyPatch(YAML.parse(text), spec.patch));
      }
      files[relPath] = text;
      continue;
    }
    if (typeof spec?.content === 'string') {
      files[relPath] = spec.content;
      continue;
    }
    if (Array.isArray(spec?.patch)) {
      const current = files[relPath];
      assert.ok(current !== undefined, `Cannot patch missing file ${relPath}`);
      const patched = applyPatch(YAML.parse(current), spec.patch);
      files[relPath] = YAML.stringify(patched);
    }
  }

  for (const [relPath, text] of Object.entries(files)) {
    const full = path.join(dir, ...relPath.split('/'));
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, text, 'utf8');
  }
  return dir;
}

/**
 * Materialize a full story containing one patched document (for message/format cases).
 * @param {import('node:test').TestContext} context
 * @param {'story-1.9.0' | 'story-1.8.15'} storyName
 * @param {string} baseDocPath
 * @param {Array<{ op: string, path: string, value?: unknown }>} [ops]
 */
function materializeStoryWithDocPatch(context, storyName, baseDocPath, ops = []) {
  if (baseDocPath === 'documents/film.yaml') {
    const filmText = YAML.stringify(applyPatch(YAML.parse(readBundleText(baseDocPath)), ops));
    if (storyName === 'story-1.9.0') {
      return materializeStory(context, 'story-1.9.0', {
        'orchestration/film.yaml': { content: filmText },
      });
    }
    return materializeStory(context, 'story-1.8.15', {
      'orchestration/film.yaml': { content: filmText },
      'narrative.yaml': {
        patch: [{ op: 'add', path: '/planes/orchestration/film', value: 'orchestration/film.yaml' }],
      },
    });
  }
  const slash = baseDocPath.indexOf('/');
  const rel = baseDocPath.slice(slash + 1);
  if (storyName === 'story-1.8.15' && rel === 'delivery/pl-PL.script.yaml') {
    return materializeStory(context, 'story-1.8.15', {
      'delivery/script.pl-PL.yaml': { patch: ops },
    });
  }
  return materializeStory(context, storyName, {
    [rel]: { patch: ops },
  });
}

/**
 * Resolve schema URN for an ajv contract case document.
 * @param {string} kind
 * @param {Record<string, unknown>} doc
 */
function urnOf(kind, doc) {
  if (kind === 'manifest') {
    return 'urn:narrative:talk:1.0.0';
  }
  if (kind === 'scenes' && doc.graph) {
    return 'urn:narrative:scenes:1.1.0';
  }
  return `urn:narrative:${kind}:1.0.0`;
}

// ---------------------------------------------------------------------------
// 1. Clean 1.9.0 single-file and split stories pass with zero findings
// ---------------------------------------------------------------------------

test('story-1.9.0 passes standalone validator with zero findings', (t) => {
  const dir = materializeStory(t, 'story-1.9.0');
  const report = validateNarrative({ modelPath: dir, schemasPath: SCHEMAS_DIR });
  assert.equal(report.exit_code, 0, JSON.stringify(report.findings, null, 2));
  assert.equal(report.valid, true);
  assert.deepEqual(report.findings, []);
  assert.deepEqual(report.notices, []);
});

test('story-1.9.0-split passes standalone validator with zero findings', (t) => {
  const dir = materializeStory(t, 'story-1.9.0-split');
  const report = validateNarrative({ modelPath: dir, schemasPath: SCHEMAS_DIR });
  assert.equal(report.exit_code, 0, JSON.stringify(report.findings, null, 2));
  assert.equal(report.valid, true);
  assert.deepEqual(report.findings, []);
  assert.deepEqual(report.notices, []);
});

// ---------------------------------------------------------------------------
// 2. Contract AJV cases (56) through live 1.9.0 schema registry
// ---------------------------------------------------------------------------

test('all 56 contract ajv cases match the live 1.9.0 schema registry', () => {
  const registry = loadNarrativeSchemaRegistry(SCHEMAS_DIR);
  assert.equal(registry.releaseVersion, '1.9.0');
  for (const entry of BUNDLE.ajv) {
    const baseDoc = YAML.parse(readBundleText(entry.base));
    const doc = applyPatch(baseDoc, entry.patch ?? []);
    const variants = entry.also_without_graph
      ? [doc, { ...(({ graph: _g, ...rest }) => rest)(doc), version: '1.0.0' }]
      : [doc];
    for (const candidate of variants) {
      const validate = registry.getValidator(urnOf(entry.document, candidate));
      assert.ok(validate, `Missing validator for ${entry.case}`);
      const valid = validate(candidate);
      assert.equal(valid, entry.expect.valid, `${entry.case}: ${JSON.stringify(validate.errors)}`);
      if (!entry.expect.valid) {
        const errors = validate.errors ?? [];
        assert.ok(
          errors.some((err) => err.keyword === entry.expect.keyword && err.instancePath === entry.expect.path),
          `${entry.case}: expected (${entry.expect.keyword}, ${entry.expect.path}), got ${JSON.stringify(errors)}`,
        );
      }
    }
  }
});

// ---------------------------------------------------------------------------
// 3. Contract message cases (11): plain finding replaces Ajv error
// ---------------------------------------------------------------------------

for (const entry of BUNDLE.message) {
  test(`contract message case: ${entry.case}`, (t) => {
    const dir = materializeStoryWithDocPatch(t, 'story-1.9.0', entry.base, entry.patch ?? []);
    const report = validateNarrative({ modelPath: dir, schemasPath: SCHEMAS_DIR });
    assert.equal(report.exit_code, 1, `${entry.case}: expected exit_code 1`);
    assert.equal(report.valid, false);
    const errors = report.findings.filter((f) => f.severity === 'error');
    assert.equal(
      errors.length,
      1,
      `${entry.case}: expected exactly 1 error finding (no Ajv noise beside it), got ${JSON.stringify(errors, null, 2)}`,
    );
    assert.equal(errors[0].code, entry.expect.finding.code);
    assert.equal(errors[0].path, entry.expect.finding.path);
    assert.equal(errors[0].message, entry.expect.finding.message);
  });
}

// ---------------------------------------------------------------------------
// 4. Contract semantic cases (21)
// ---------------------------------------------------------------------------

for (const entry of BUNDLE.semantic) {
  test(`contract semantic case: ${entry.case}`, (t) => {
    const dir = materializeStory(t, entry.base, entry.files ?? {});
    const report = validateNarrative({ modelPath: dir, schemasPath: SCHEMAS_DIR });
    const expected = entry.expect.findings ?? [];
    if (expected.length === 0) {
      const errors = report.findings.filter((f) => f.severity === 'error');
      assert.equal(report.exit_code, 0, `${entry.case}: unexpected errors ${JSON.stringify(errors, null, 2)}`);
      assert.deepEqual(errors, [], `${entry.case}: unexpected errors ${JSON.stringify(errors, null, 2)}`);
      return;
    }
    assert.equal(report.exit_code, 1, `${entry.case}: expected exit_code 1, got ${JSON.stringify(report.findings, null, 2)}`);
    const errors = report.findings.filter((f) => f.severity === 'error');
    assert.equal(
      errors.length,
      expected.length,
      `${entry.case}: expected ${expected.length} error(s), got ${JSON.stringify(errors, null, 2)}`,
    );
    for (let i = 0; i < expected.length; i += 1) {
      assert.equal(errors[i].code, expected[i].code, `${entry.case}[${i}].code`);
      assert.equal(errors[i].file, expected[i].file, `${entry.case}[${i}].file`);
      assert.equal(errors[i].path, expected[i].path, `${entry.case}[${i}].path`);
      assert.equal(errors[i].message, expected[i].message, `${entry.case}[${i}].message`);
    }
  });
}

// ---------------------------------------------------------------------------
// 5. Contract format cases (8): strict error on 1.9.0, warning on 1.8.15
// ---------------------------------------------------------------------------

for (const entry of BUNDLE.format) {
  test(`contract format case: ${entry.case} (1.9.0 error vs 1.8.15 warning, repaired, omitted)`, (t) => {
    const prepare = entry.prepare ?? [];
    const malformedOps = [...prepare, { op: 'add', path: entry.path, value: entry.malformed }];
    const repairedOps = [...prepare, { op: 'add', path: entry.path, value: entry.repaired }];

    // 1.9.0 malformed -> schema_format_invalid error in schema section
    const dir190Bad = materializeStoryWithDocPatch(t, 'story-1.9.0', entry.base, malformedOps);
    const bad190 = validateNarrative({ modelPath: dir190Bad, schemasPath: SCHEMAS_DIR });
    assert.equal(bad190.exit_code, 1, `${entry.case} 1.9.0 malformed must fail`);
    const bad190Hits = bad190.findings.filter((f) => f.code === entry.expect.malformed['1.9.0'].code);
    assert.equal(bad190Hits.length, 1, `${entry.case} 1.9.0: ${JSON.stringify(bad190.findings)}`);
    assert.equal(bad190Hits[0].severity, 'error');
    assert.equal(bad190Hits[0].section, 'schema');
    assert.equal(bad190Hits[0].path, entry.expect.malformed['1.9.0'].path);
    assert.equal(bad190Hits[0].message, entry.expect.malformed.message);

    // 1.9.0 repaired -> no format finding
    const dir190Good = materializeStoryWithDocPatch(t, 'story-1.9.0', entry.base, repairedOps);
    const good190 = validateNarrative({ modelPath: dir190Good, schemasPath: SCHEMAS_DIR });
    assert.equal(good190.exit_code, 0, `${entry.case} 1.9.0 repaired: ${JSON.stringify(good190.findings)}`);
    assert.deepEqual(good190.findings.filter((f) => f.code.startsWith('schema_format_')), []);

    // 1.8.15 malformed -> schema_format_warning warning in warnings section
    const dir1815Bad = materializeStoryWithDocPatch(t, 'story-1.8.15', entry.base, malformedOps);
    const bad1815 = validateNarrative({ modelPath: dir1815Bad, schemasPath: SCHEMAS_DIR });
    assert.equal(bad1815.exit_code, 0, `${entry.case} 1.8.15 malformed must stay warning-only`);
    const bad1815Hits = bad1815.findings.filter((f) => f.code === entry.expect.malformed['1.8.15'].code);
    assert.equal(bad1815Hits.length, 1, `${entry.case} 1.8.15: ${JSON.stringify(bad1815.findings)}`);
    assert.equal(bad1815Hits[0].severity, 'warning');
    assert.equal(bad1815Hits[0].section, 'warnings');
    assert.equal(bad1815Hits[0].path, entry.expect.malformed['1.8.15'].path);
    assert.equal(bad1815Hits[0].message, entry.expect.malformed.message);

    // 1.9.0 omitted -> no format finding (omit the optional field or its optional container)
    if (entry.omitted) {
      const baseParsed = applyPatch(YAML.parse(readBundleText(entry.base)), prepare);
      const omitPath = entry.path.endsWith('/call_to_action/url')
        ? entry.path.slice(0, -'/url'.length)
        : entry.path;
      const segments = omitPath.slice(1).split('/').map(decodePointerSegment);
      const leaf = segments.pop();
      let parent = baseParsed;
      for (const seg of segments) {
        parent = Array.isArray(parent) ? parent[Number(seg)] : parent?.[seg];
      }
      const omitOps = parent && leaf !== undefined && Object.hasOwn(parent, leaf)
        ? [...prepare, { op: 'remove', path: omitPath }]
        : [...prepare];
      const dir190Omit = materializeStoryWithDocPatch(t, 'story-1.9.0', entry.base, omitOps);
      const omit190 = validateNarrative({ modelPath: dir190Omit, schemasPath: SCHEMAS_DIR });
      assert.equal(omit190.exit_code, 0, `${entry.case} 1.9.0 omitted: ${JSON.stringify(omit190.findings)}`);
      assert.deepEqual(omit190.findings.filter((f) => f.code.startsWith('schema_format_')), []);
    }
  });
}

// ---------------------------------------------------------------------------
// 6. Contract unpinned cases (4)
// ---------------------------------------------------------------------------

test('contract unpinned case: older-model keeps valid verdict and emits one notice', (t) => {
  const entry = BUNDLE.unpinned.find((c) => c.case === 'older-model');
  const dir = materializeStory(t, entry.base, entry.files);
  const report = validateNarrative({ modelPath: dir, schemasPath: SCHEMAS_DIR });
  assert.equal(report.valid, true);
  assert.equal(report.exit_code, 0);
  assert.deepEqual(report.findings, []);
  assert.equal(report.notices.length, 1);
  assert.equal(report.notices[0].code, 'schema_version_missing');
  assert.equal(report.notices[0].file, 'narrative.yaml');
  assert.equal(report.notices[0].path, '/schemaVersion');
  assert.equal(report.notices[0].message, entry.expect.message);

  // CLI text prints notice above result and exits 0
  const cli = spawnSync(process.execPath, [CLI_PATH, dir, '--schemas', SCHEMAS_DIR], { encoding: 'utf8' });
  assert.equal(cli.status, 0, cli.stderr);
  assert.ok(cli.stdout.startsWith(`Notice: ${entry.expect.message}`), cli.stdout);
});

test('contract unpinned case: older-model-with-pinned-fields keeps 1.8.15 unpinned findings and notice', (t) => {
  const entry = BUNDLE.unpinned.find((c) => c.case === 'older-model-with-pinned-fields');
  const dir = materializeStory(t, entry.base, entry.files);
  const report = validateNarrative({ modelPath: dir, schemasPath: SCHEMAS_DIR });
  const sealedReport = validateNarrative({
    modelPath: dir,
    schemasPath: SEALED_1815_SCHEMAS_DIR,
    explicitSchemasDir: true,
  });
  assert.equal(report.valid, false);
  assert.equal(report.exit_code, 1);
  assert.deepEqual(report.findings, sealedReport.findings);
  assert.equal(report.notices.length, 1);
  assert.equal(report.notices[0].message, entry.expect.message);
});

test('contract unpinned case: newer-model emits one schema_version_missing error (not downgraded by compat)', (t) => {
  const entry = BUNDLE.unpinned.find((c) => c.case === 'newer-model');
  const dir = materializeStory(t, entry.base, entry.files);
  for (const compat of [false, true]) {
    const report = validateNarrative({ modelPath: dir, schemasPath: SCHEMAS_DIR, compat });
    assert.equal(report.valid, false, `compat=${compat}`);
    assert.equal(report.exit_code, 1, `compat=${compat}`);
    assert.deepEqual(report.notices, []);
    assert.equal(report.findings.length, 1, JSON.stringify(report.findings, null, 2));
    assert.equal(report.findings[0].code, 'schema_version_missing');
    assert.equal(report.findings[0].layer, 'load');
    assert.equal(report.findings[0].severity, 'error');
    assert.equal(report.findings[0].file, 'narrative.yaml');
    assert.equal(report.findings[0].path, '/schemaVersion');
    assert.equal(report.findings[0].message, entry.expect.message);
  }
});

test('contract unpinned case: newer-model-pinned-to-an-older-release is read as 1.8.15', (t) => {
  const entry = BUNDLE.unpinned.find((c) => c.case === 'newer-model-pinned-to-an-older-release');
  const dir = materializeStory(t, entry.base, entry.files);
  const report = validateNarrative({ modelPath: dir, schemasPath: SCHEMAS_DIR });
  assert.equal(report.valid, false);
  assert.equal(report.exit_code, 1);
  assert.deepEqual(report.notices, []);
  // Judged by sealed 1.8.15 schema: missing planes required property on root
  assert.ok(
    report.findings.some((f) => f.file === 'narrative.yaml' && f.message.includes('planes')),
    JSON.stringify(report.findings, null, 2),
  );
});

// ---------------------------------------------------------------------------
// 7. Discovery load errors in standalone validator (including manifest-still-lists-files)
// ---------------------------------------------------------------------------

test('discovery manifest-still-lists-files replaces Ajv error with one manifest_lists_files finding', (t) => {
  const entry = BUNDLE.discovery.find((c) => c.case === 'manifest-still-lists-files');
  const dir = materializeStory(t, entry.base, entry.files);
  const report = validateNarrative({ modelPath: dir, schemasPath: SCHEMAS_DIR });
  assert.equal(report.exit_code, 1);
  assert.equal(report.findings.length, 1, JSON.stringify(report.findings, null, 2));
  assert.equal(report.findings[0].code, 'manifest_lists_files');
  assert.equal(report.findings[0].file, 'narrative.yaml');
  assert.equal(report.findings[0].path, '/planes');
  assert.equal(report.findings[0].message, entry.expect.findings[0].message);
});

// ---------------------------------------------------------------------------
// Reading decks, preserved slides, shots across scene boundaries, and split provenance.
// ---------------------------------------------------------------------------

test('read_alone: true skips variant_over_duration, variant_under_duration, and variant_missing_timebox', (t) => {
  // Variant with duration_minutes: 10, scenes summing to 25 minutes -> over without read_alone, clean with read_alone: true
  const withoutReadAloneDir = materializeStory(t, 'story-1.9.0', {
    'orchestration/scenes.yaml': {
      patch: [
        { op: 'replace', path: '/scenes/0/timebox/target', value: 15 },
        { op: 'replace', path: '/scenes/2/timebox/target', value: 10 },
      ],
    },
    'delivery/variants.yaml': {
      patch: [
        { op: 'replace', path: '/variants/0/duration_minutes', value: 35 },
      ],
    },
  });
  const overReport = validateNarrative({ modelPath: withoutReadAloneDir, schemasPath: SCHEMAS_DIR });
  assert.ok(
    overReport.findings.some((f) => f.code === 'variant_over_duration'),
    JSON.stringify(overReport.findings, null, 2),
  );

  const withReadAloneDir = materializeStory(t, 'story-1.9.0', {
    'orchestration/scenes.yaml': {
      patch: [
        { op: 'replace', path: '/scenes/0/timebox/target', value: 15 },
        { op: 'replace', path: '/scenes/2/timebox/target', value: 10 },
      ],
    },
    'delivery/variants.yaml': {
      patch: [
        { op: 'replace', path: '/variants/0/duration_minutes', value: 35 },
        { op: 'add', path: '/variants/1/read_alone', value: true },
      ],
    },
  });
  const readAloneReport = validateNarrative({ modelPath: withReadAloneDir, schemasPath: SCHEMAS_DIR });
  assert.equal(readAloneReport.exit_code, 0, JSON.stringify(readAloneReport.findings, null, 2));
  assert.deepEqual(
    readAloneReport.findings.filter((f) =>
      ['variant_over_duration', 'variant_under_duration', 'variant_missing_timebox'].includes(f.code)),
    [],
  );

  // Also skips variant_under_duration and variant_missing_timebox when read_alone: true
  const underAndMissingDir = materializeStory(t, 'story-1.9.0', {
    'orchestration/scenes.yaml': {
      patch: [{ op: 'remove', path: '/scenes/0/timebox' }],
    },
    'delivery/variants.yaml': {
      patch: [
        { op: 'replace', path: '/variants/0/duration_minutes', value: 16 },
        { op: 'replace', path: '/variants/1/duration_minutes', value: 60 },
        { op: 'add', path: '/variants/1/read_alone', value: true },
      ],
    },
  });
  const underReport = validateNarrative({ modelPath: underAndMissingDir, schemasPath: SCHEMAS_DIR });
  assert.equal(underReport.exit_code, 0, JSON.stringify(underReport.findings, null, 2));
  assert.deepEqual(
    underReport.findings.filter((f) =>
      f.path.startsWith('variants[1]') &&
      ['variant_over_duration', 'variant_under_duration', 'variant_missing_timebox'].includes(f.code)),
    [],
  );

  // Also valid when slides come from deck_projection instead of legacy slides
  const deckProjectionReadAloneDir = materializeStory(t, 'story-1.9.0', {
    'narrative.yaml': {
      patch: [{ op: 'remove', path: '/slides' }],
    },
    'delivery/slides.yaml': null,
    'orchestration/scenes.yaml': {
      patch: [
        { op: 'add', path: '/deck_projection', value: {} },
        { op: 'replace', path: '/scenes/0/timebox/target', value: 15 },
        { op: 'replace', path: '/scenes/2/timebox/target', value: 10 },
      ],
    },
    'delivery/variants.yaml': {
      patch: [
        { op: 'replace', path: '/variants/0/duration_minutes', value: 35 },
        { op: 'add', path: '/variants/1/read_alone', value: true },
      ],
    },
  });
  const deckProjReport = validateNarrative({ modelPath: deckProjectionReadAloneDir, schemasPath: SCHEMAS_DIR });
  assert.equal(deckProjReport.exit_code, 0, JSON.stringify(deckProjReport.findings, null, 2));
  assert.deepEqual(
    deckProjReport.findings.filter((f) =>
      ['variant_over_duration', 'variant_under_duration', 'variant_missing_timebox'].includes(f.code)),
    [],
  );
});

test('1.9.0 slides alone gives no warning; with deck_projection gives only slide_source_conflict; 1.8.15 keeps legacy_slides_deprecated', (t) => {
  const slidesOnly190 = materializeStory(t, 'story-1.9.0');
  const rep190 = validateNarrative({ modelPath: slidesOnly190, schemasPath: SCHEMAS_DIR });
  assert.equal(rep190.exit_code, 0);
  assert.deepEqual(rep190.findings, []);

  const conflict190 = materializeStory(t, 'story-1.9.0', {
    'orchestration/scenes.yaml': { patch: [{ op: 'add', path: '/deck_projection', value: {} }] },
  });
  const repConflict190 = validateNarrative({ modelPath: conflict190, schemasPath: SCHEMAS_DIR });
  assert.equal(repConflict190.exit_code, 1);
  assert.equal(repConflict190.findings.length, 1, JSON.stringify(repConflict190.findings, null, 2));
  assert.equal(repConflict190.findings[0].code, 'slide_source_conflict');
  assert.equal(repConflict190.findings[0].file, 'narrative.yaml');
  assert.equal(repConflict190.findings[0].path, 'slides');
  assert.equal(repConflict190.findings[0].message, 'deck_projection competes with narrative.yaml:slides.');

  const conflict1815 = materializeStory(t, 'story-1.8.15', {
    'orchestration/scenes.yaml': { patch: [{ op: 'add', path: '/deck_projection', value: {} }] },
  });
  const repConflict1815 = validateNarrative({ modelPath: conflict1815, schemasPath: SCHEMAS_DIR });
  assert.equal(repConflict1815.exit_code, 1);
  assert.ok(
    repConflict1815.findings.some((f) => f.code === 'legacy_slides_deprecated' && f.severity === 'warning'),
    JSON.stringify(repConflict1815.findings, null, 2),
  );
  assert.ok(
    repConflict1815.findings.some((f) => f.code === 'slide_source_conflict' && f.message.includes('planes.delivery.slides')),
    JSON.stringify(repConflict1815.findings, null, 2),
  );
});

test('shot-across-two-scenes gives new text on 1.9.0 and legacy text on 1.8.15', (t) => {
  const dir190 = materializeStory(t, 'story-1.9.0', {
    'orchestration/film.yaml': {
      copy: 'documents/film.yaml',
      patch: [{ op: 'replace', path: '/shots/1/spans/to_line_ref', value: 'LN003' }],
    },
  });
  const rep190 = validateNarrative({ modelPath: dir190, schemasPath: SCHEMAS_DIR });
  const hit190 = rep190.findings.find((f) => f.code === 'film_span_cross_scene');
  assert.ok(hit190, JSON.stringify(rep190.findings, null, 2));
  assert.equal(
    hit190.message,
    'Film check 3: shot SH002 spans lines of SC001 and SC003. A shot belongs to one scene. Divide the shot.',
  );

  const dir1815 = materializeStory(t, 'story-1.8.15', {
    'narrative.yaml': {
      patch: [{ op: 'add', path: '/planes/orchestration/film', value: 'orchestration/film.yaml' }],
    },
    'orchestration/film.yaml': {
      copy: 'documents/film.yaml',
      patch: [
        { op: 'add', path: '/shots/1/scene_ref', value: 'SC001' },
        { op: 'replace', path: '/shots/1/spans/to_line_ref', value: 'LN003' },
      ],
    },
  });
  const rep1815 = validateNarrative({ modelPath: dir1815, schemasPath: SCHEMAS_DIR });
  const hit1815 = rep1815.findings.find((f) => f.code === 'film_span_cross_scene');
  assert.ok(hit1815, JSON.stringify(rep1815.findings, null, 2));
  assert.equal(
    hit1815.message,
    'Film check 3: shot SH002 (scene_ref SC001) spans line LN003 of scene SC003, outside its own scene',
  );
});

test('split 1.9.0 story attributes removed_field and semantic findings to the slice file and local path', (t) => {
  // festival/parade.scenes.yaml holds SC004 at /scenes/0
  const removedInSlice = materializeStory(t, 'story-1.9.0-split', {
    'festival/parade.scenes.yaml': {
      patch: [{ op: 'add', path: '/scenes/0/sequence', value: { prev: 'SC002' } }],
    },
  });
  const repRemoved = validateNarrative({ modelPath: removedInSlice, schemasPath: SCHEMAS_DIR });
  assert.equal(repRemoved.exit_code, 1);
  const errorsRemoved = repRemoved.findings.filter((f) => f.severity === 'error');
  assert.equal(errorsRemoved.length, 1, JSON.stringify(errorsRemoved, null, 2));
  assert.equal(errorsRemoved[0].code, 'removed_field');
  assert.equal(errorsRemoved[0].file, 'festival/parade.scenes.yaml');
  assert.equal(errorsRemoved[0].path, '/scenes/0/sequence');

  // Unknown character on SC004 inside festival/parade.scenes.yaml
  const semanticInSlice = materializeStory(t, 'story-1.9.0-split', {
    'festival/parade.scenes.yaml': {
      patch: [{ op: 'replace', path: '/scenes/0/appearances/0/character_ref', value: 'CHR009' }],
    },
  });
  const repSem = validateNarrative({ modelPath: semanticInSlice, schemasPath: SCHEMAS_DIR });
  assert.equal(repSem.exit_code, 1);
  const errorsSem = repSem.findings.filter((f) => f.severity === 'error');
  assert.equal(errorsSem.length, 1, JSON.stringify(errorsSem, null, 2));
  assert.equal(errorsSem[0].code, 'missing_reference');
  assert.equal(errorsSem[0].file, 'festival/parade.scenes.yaml');
  assert.equal(errorsSem[0].path, '/scenes/0/appearances/0/character_ref');
  assert.match(errorsSem[0].message, /festival\/parade\.scenes\.yaml \/scenes\/0\/appearances\/0\/character_ref.*CHR009.*Correct the ID or add the character/);
});

test('repairs stray scene discovery before advising removal of explicit order', (t) => {
  const modelPath = materializeStory(t, 'story-1.9.0-split');
  fs.mkdirSync(path.join(modelPath, 'undeclared'));
  const fragment = path.join(modelPath, 'festival/parade.scenes.yaml');
  const moved = path.join(modelPath, 'undeclared/parade.scenes.yaml');
  fs.renameSync(fragment, moved);
  const validate = () => validateNarrative({ modelPath, schemasPath: SCHEMAS_DIR });
  const result = validate();
  assert.ok(result.findings.some(({ code, file }) => code === 'stray_model_folder' && file === 'undeclared'));
  assert.ok(!result.findings.some(({ code }) => code === 'linear_scene_order_unneeded'));

  fs.renameSync(moved, fragment);
  assert.equal(validate().exit_code, 0);
});

test('F5 conditional duration allows manual duration_seconds when a scene has zero screenplay segments', (t) => {
  // SC002 has screenplay blocks without segments -> duration_seconds is legal
  const dir = materializeStory(t, 'story-1.9.0', {
    'orchestration/scenes.yaml': {
      patch: [
        { op: 'add', path: '/scenes/2/duration_seconds', value: 120 },
      ],
    },
  });
  const report = validateNarrative({ modelPath: dir, schemasPath: SCHEMAS_DIR });
  assert.equal(report.exit_code, 0, JSON.stringify(report.findings, null, 2));
  assert.deepEqual(report.findings.filter((f) => f.code === 'calculable_value_written'), []);
});

test('validate-presentation.mjs resolves 1.9.0 and unpinned 1.9.0 model IDs through discovery when present', (t) => {
  const validatePresentationPath = path.resolve(VALIDATOR_DIR, '..', '..', 'v1', 'validation', 'validate-presentation.mjs');
  if (!fs.existsSync(validatePresentationPath)) {
    return;
  }
  const suiteDir = path.resolve(VALIDATOR_DIR, '..', '..', 'v1');
  const pinnedDir = materializeStory(t, 'story-1.9.0-split');
  const unpinnedDir = materializeStory(t, 'story-1.9.0-split', {
    'narrative.yaml': { patch: [{ op: 'remove', path: '/schemaVersion' }] },
  });
  const irDir = fs.mkdtempSync(path.join(os.tmpdir(), 'narrative-pres-190-'));
  t.after(() => fs.rmSync(irDir, { recursive: true, force: true }));
  const irPath = path.join(irDir, 'presentation.yaml');
  fs.writeFileSync(
    irPath,
    YAML.stringify({
      deck: {
        title: 'Clockmaker',
        language: 'en-GB',
        format: 'talk',
        source_narrative: { id: 'N001', path: 'narrative.yaml' },
        generated_by: { tool: 'narrative-presentation@v1', mode: 'projection' },
      },
      slides: [
        {
          id: 'SL001',
          order: 1,
          kind: 'title',
          title: 'Parade',
          provenance: { scene_ref: 'SC004', claim_refs: ['CLM001'] },
        },
      ],
    }),
    'utf8',
  );
  for (const modelDir of [pinnedDir, unpinnedDir]) {
    const res = spawnSync(
      process.execPath,
      [validatePresentationPath, '--ir', irPath, '--model', modelDir, '--schemas', suiteDir],
      { encoding: 'utf8' },
    );
    assert.equal(res.status, 0, `${res.stdout}\n${res.stderr}`);
  }
});


for (const readAlone of [false, true]) {
  for (const [pathRef, code] of [
    ['PTH999', 'missing_reference'],
    ['PTH002', 'graph_path_not_replayable'],
  ]) {
    test(`rejects ${pathRef} with read_alone=${readAlone}`, (t) => {
      const modelPath = materializeStory(t, 'story-1.9.0', {
        'delivery/variants.yaml': { patch: [
          { op: 'replace', path: '/variants/0/path_ref', value: pathRef },
          { op: 'add', path: '/variants/0/read_alone', value: readAlone },
        ] },
        'orchestration/scenes.yaml': { patch: [
          { op: 'add', path: '/graph/paths/-', value: {
            id: 'PTH002', name: 'Disconnected route', transitions: ['TR001', 'TR004'],
          } },
        ] },
      });
      const { findings } = validateNarrative({ modelPath, schemasPath: SCHEMAS_DIR });
      const hits = findings.filter((finding) => finding.path === 'variants[0].path_ref');
      assert.deepEqual(hits.map(({ code, file, severity }) => [code, file, severity]),
        [[code, 'delivery/variants.yaml', 'error']]);
      assert.ok(hits[0].message.includes(pathRef));
      assert.ok(!findings.some((finding) => finding.path === 'variants[0].duration_minutes'));
    });
  }
}

for (const [from, to, code] of [
  ['LN001', 'LN999', 'missing_reference'],
  ['LN002', 'LN001', 'film_span_backwards'],
  ['LN001', 'LN003', 'film_span_cross_scene'],
]) {
  test(`reports ${code} in a shot that also writes scene_ref`, (t) => {
    const modelPath = materializeStory(t, 'story-1.9.0', {
      'orchestration/film.yaml': { copy: 'documents/film.yaml', patch: [
        { op: 'add', path: '/shots/1/scene_ref', value: 'SC001' },
        { op: 'replace', path: '/shots/1/spans', value: { from_line_ref: from, to_line_ref: to } },
      ] },
    });
    const { findings } = validateNarrative({ modelPath, schemasPath: SCHEMAS_DIR });
    const errors = findings.filter((finding) => finding.severity === 'error');
    assert.deepEqual(errors.map(({ code, file, path }) => [code, file, path]), [
      ['calculable_value_written', 'orchestration/film.yaml', '/shots/1/scene_ref'],
      [code, 'orchestration/film.yaml', code === 'missing_reference' ? '/shots/1/spans/to_line_ref' : '/shots/1/spans'],
    ]);
  });
}

test('reports one Ajv error for repeating a transition within an appearance', (t) => {
  const modelPath = materializeStory(t, 'story-1.9.0', {
    'orchestration/scenes.yaml': { patch: [
      { op: 'replace', path: '/scenes/0/appearances/1/on_transitions', value: ['TR001', 'TR001'] },
    ] },
  });
  const errors = validateNarrative({ modelPath, schemasPath: SCHEMAS_DIR }).findings
    .filter(({ severity }) => severity === 'error');
  assert.deepEqual(errors.map(({ code, file, path }) => [code, file, path]),
    [['schema_violation', 'orchestration/scenes.yaml', '/scenes/0/appearances/1/on_transitions']]);
  assert.match(errors[0].message, /duplicate|unique/i);
});

test('names the authored event index in a split storyworld reference message', (t) => {
  const file = 'workshop/apprentice.storyworld.yaml';
  const modelPath = materializeStory(t, 'story-1.9.0-split', {
    [file]: { patch: [
      { op: 'add', path: '/story_events', value: [{ id: 'EVT003', title: 'The clock strikes', occurs_in: 'SC999' }] },
    ] },
  });
  const hit = validateNarrative({ modelPath, schemasPath: SCHEMAS_DIR }).findings
    .find(({ code, message }) => code === 'missing_reference' && message.includes('SC999'));
  assert.ok(hit);
  assert.equal(hit.file, file);
  assert.equal(hit.path, 'story_events[0].occurs_in');
  assert.equal(hit.message, "Missing reference 'SC999' (scene) at knowledge.storyworld.story_events.[0].occurs_in");
});

/** @param {boolean} byPath @param {string[]} sceneIds */
function firstVariantSelection(byPath, sceneIds) {
  return byPath ? [] : [
    { op: 'remove', path: '/variants/0/path_ref' },
    { op: 'add', path: '/variants/0/scene_selection', value: { scene_ids: sceneIds } },
  ];
}

for (const byPath of [false, true]) {
  const selection = byPath ? 'path_ref' : 'scene_selection.scene_ids';
  for (const [code, subject] of [
    ['deck_slide_missing_words', 'SL001 (SC003)'],
    ['deck_trace_missing_title', 'SC003 (en-GB)'],
    ['deck_part_missing_title', 'G002'],
  ]) {
    test(`checks ${code} for a deck selected by ${selection}`, (t) => {
      const modelPath = materializeStory(t, 'story-1.9.0', {
        'delivery/variants.yaml': { patch: [
          { op: 'replace', path: '/variants/0/language', value: 'pl-PL' },
          ...firstVariantSelection(byPath, ['SC001', 'SC003']),
          { op: 'remove', path: '/variants/1' },
        ] },
        'orchestration/scenes.yaml': { patch: [
          { op: 'add', path: '/graph/paths/0/transitions', value: ['TR001'] },
          { op: 'add', path: '/scenes/0/supports_goals', value: ['G001'] },
          { op: 'add', path: '/scenes/1/supports_goals', value: ['G002'] },
          { op: 'add', path: '/scenes/1/slide_hooks', value: {
            suggested_slides: [{ id: 'SL001', title: 'The key', kind: 'diagram' }],
          } },
        ] },
        'intent/intent.yaml': { patch: [
          { op: 'add', path: '/goals/-', value: { id: 'G002', statement: 'Find the key.', priority: 'must' } },
        ] },
      });
      const { findings } = validateNarrative({ modelPath, schemasPath: SCHEMAS_DIR });
      assert.deepEqual(findings.filter(({ severity }) => severity === 'error'), []);
      const hits = findings.filter((finding) => finding.code === code && finding.message.includes(subject));
      assert.deepEqual(hits.map(({ file, path }) => [file, path]),
        [['delivery/variants.yaml', `variants[0].${selection}`]]);
    });
  }
}

for (const byPath of [false, true]) {
  const selection = byPath ? 'path_ref' : 'scene_selection';

  for (const [code, duration, removeTimebox, field] of [
    ['variant_over_duration', 5, false, 'duration_minutes'],
    ['variant_under_duration', 30, false, 'duration_minutes'],
    ['variant_missing_timebox', 20, true, selection],
  ]) {
    test(`checks ${code} with ${selection}`, (t) => {
      const modelPath = materializeStory(t, 'story-1.9.0', {
        'delivery/variants.yaml': { patch: [
          ...firstVariantSelection(byPath, ['SC001', 'SC003', 'SC002', 'SC004']),
          { op: 'replace', path: '/variants/0/duration_minutes', value: duration },
          { op: 'remove', path: '/variants/1' },
        ] },
        ...(removeTimebox ? { 'orchestration/scenes.yaml': { patch: [
          { op: 'remove', path: '/scenes/3/timebox' },
        ] } } : {}),
      });
      const { findings } = validateNarrative({ modelPath, schemasPath: SCHEMAS_DIR });
      assert.deepEqual(findings.filter((finding) => finding.code === code).map(({ file, path }) => [file, path]),
        [['delivery/variants.yaml', `variants[0].${field}`]]);
    });
  }

  test(`checks silent scenes and outside material for a cut selected by ${selection}`, (t) => {
    const modelPath = materializeStory(t, 'story-1.9.0', {
      'orchestration/film.yaml': { copy: 'documents/film.yaml' },
      'delivery/variants.yaml': { patch: [
        ...firstVariantSelection(byPath, ['SC001', 'SC003', 'SC002']),
        { op: 'add', path: '/variants/0/film', value: {
          voice: { source: 'none' },
          outside_scenes: [{ kind: 'credits', after_scene_ref: 'SC004', seconds: 2 }],
        } },
        { op: 'remove', path: '/variants/1' },
      ] },
      'orchestration/scenes.yaml': { patch: [
        { op: 'replace', path: '/graph/paths/0/transitions', value: ['TR001', 'TR003', 'TR002'] },
      ] },
    });
    const { findings } = validateNarrative({ modelPath, schemasPath: SCHEMAS_DIR });
    const silent = findings.find(({ code }) => code === 'film_silent_scene');
    assert.ok(silent);
    assert.equal(silent.file, 'delivery/variants.yaml');
    assert.equal(silent.path, byPath ? 'variants[0].path_ref' : 'variants[0].scene_selection.scene_ids');
    assert.match(silent.message, /SC002/);
    const outside = findings.find(({ code }) => code === 'variant_outside_scene_unselected');
    assert.ok(outside);
    assert.equal(outside.file, 'delivery/variants.yaml');
    assert.equal(outside.path, 'variants[0].film.outside_scenes[0].after_scene_ref');
    assert.match(outside.message, /SC004/);
  });
}

test('names a divided script title at its authored index', (t) => {
  const file = 'workshop/search.en-GB.script.yaml';
  const modelPath = materializeStory(t, 'story-1.9.0-split', {
    'en-GB.script.yaml': { patch: [
      { op: 'add', path: '/script/record_titles', value: [{ target_ref: 'SC001', title: 'The clock' }] },
    ] },
    [file]: { patch: [
      { op: 'add', path: '/script/record_titles', value: [{ target_ref: 'SC999', title: 'Missing scene' }] },
    ] },
  });
  const hit = validateNarrative({ modelPath, schemasPath: SCHEMAS_DIR }).findings
    .find(({ code, message }) => code === 'missing_reference' && message.includes('SC999'));
  assert.ok(hit);
  assert.equal(hit.file, file);
  assert.equal(hit.path, 'script.record_titles[0].target_ref');
  assert.equal(hit.message, "Missing reference 'SC999' (scene) at delivery.script.script.record_titles[0].target_ref");
});

for (const byPath of [false, true]) {
  const selection = byPath ? 'path_ref' : 'scene_selection';
  test(`checks excluded trace subjects in a projected deck selected by ${selection}`, (t) => {
    const modelPath = materializeStory(t, 'story-1.9.0', {
      'narrative.yaml': { patch: [{ op: 'remove', path: '/slides' }] },
      'delivery/slides.yaml': null,
      'delivery/variants.yaml': { patch: [
        ...firstVariantSelection(byPath, ['SC001', 'SC003']),
        { op: 'replace', path: '/variants/0/language', value: 'pl-PL' },
        { op: 'remove', path: '/variants/1' },
      ] },
      'orchestration/scenes.yaml': { patch: [
        { op: 'add', path: '/deck_projection', value: { slide_refs: ['SL001', 'SL002'] } },
        { op: 'replace', path: '/graph/paths/0/transitions', value: ['TR001'] },
        { op: 'add', path: '/scenes/1/slide_hooks', value: {
          suggested_slides: [{ id: 'SL001', visual: { kind: 'trace', trace_refs: ['SL002'] } }],
        } },
        { op: 'add', path: '/scenes/2/slide_hooks', value: {
          suggested_slides: [{ id: 'SL002', kind: 'concept', title: 'The window' }],
        } },
      ] },
    });
    const { findings } = validateNarrative({ modelPath, schemasPath: SCHEMAS_DIR });
    assert.deepEqual(findings.filter(({ severity }) => severity === 'error'), []);
    const trace = findings.filter(({ code }) => code === 'slide_trace_ref_excluded');
    assert.deepEqual(trace.map(({ file, path, message }) => [file, path, message]), [
      ['orchestration/scenes.yaml', 'scenes[1].slide_hooks.suggested_slides[0].visual.trace_refs[0]',
        'Delivery excludes SL002, a trace subject of SL001.'],
    ]);
    const untranslated = findings.filter(({ code }) => code === 'slide_words_missing');
    assert.equal(untranslated.length, 1);
    assert.match(untranslated[0].message, /^SL001 /);
  });
}
