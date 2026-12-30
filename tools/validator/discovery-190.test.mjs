// SPDX-License-Identifier: Apache-2.0
// @ts-check
// Portable conformance tests for Narrative 1.9.0 discovery and composition.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import {
  compareIdOrKey,
  composeNarrative,
  discoverNarrativeFiles,
} from './core/discovery-190.mjs';
import { normalizeNarrativeModel } from './core/normalize-190.mjs';
import { readNarrativeSource } from './core/reader.mjs';
import { collectUnreadModelFiles } from './core/unread-files.mjs';
import { resolveDefaultSchemasDir, validateNarrative } from './index.mjs';

const VALIDATOR_DIR = path.dirname(fileURLToPath(import.meta.url));
const BUNDLE = JSON.parse(
  fs.readFileSync(path.join(VALIDATOR_DIR, 'contract-190.cases.json'), 'utf8'),
);

/**
 * Decode one RFC 6901 pointer segment.
 * @param {string} segment
 */
function decodePointerSegment(segment) {
  return segment.replace(/~1/g, '/').replace(/~0/g, '~');
}

/**
 * Apply an RFC 6902 patch array to a parsed YAML value.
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

/**
 * Materialize one test case's file map from the bundled story fixtures.
 * @param {any} testCase
 * @param {{ reverse?: boolean }} [options]
 * @returns {Map<string, string | null>}
 */
function materializeCaseFiles(testCase, options = {}) {
  const baseFiles = BUNDLE.stories[testCase.base];
  assert.ok(baseFiles, `Unknown base story: ${testCase.base}`);
  /** @type {Map<string, string | null>} */
  const map = new Map(Object.entries(baseFiles));

  for (const [relPath, change] of Object.entries(testCase.files ?? {})) {
    if (change.delete) {
      map.delete(relPath);
      continue;
    }
    if (change.rename) {
      const existing = map.get(relPath);
      assert.notEqual(existing, undefined, `Cannot rename missing file: ${relPath}`);
      map.delete(relPath);
      map.set(change.rename, existing ?? null);
      continue;
    }
    if (change.copy) {
      const copied = BUNDLE.documents[change.copy];
      assert.ok(typeof copied === 'string', `Unknown copy source: ${change.copy}`);
      map.set(relPath, copied);
      continue;
    }
    if (Object.hasOwn(change, 'content')) {
      const value = change.content;
      map.set(relPath, typeof value === 'string' ? value : YAML.stringify(value));
      continue;
    }
    if (Array.isArray(change.patch)) {
      const currentText = map.get(relPath);
      assert.equal(typeof currentText, 'string', `Cannot patch missing file: ${relPath}`);
      const patched = applyPatch(YAML.parse(currentText), change.patch);
      map.set(relPath, YAML.stringify(patched));
    }
  }

  if (options.reverse) {
    return new Map([...map.entries()].reverse());
  }
  return map;
}

/**
 * Strip layer/severity boilerplate when comparing against expected contract finding entries.
 * @param {Array<{ layer: string, code: string, severity: string, file: string, path: string, message: string }>} findings
 */
function simplifyFindings(findings) {
  return findings.map(({ code, file, path: findingPath, message }) => ({
    code,
    file,
    path: findingPath,
    message,
  }));
}

/**
 * @param {any} testCase
 * @param {boolean} reverse
 */
function assertDiscoveryCase(testCase, reverse) {
  const files = materializeCaseFiles(testCase, { reverse });
  const discovered = discoverNarrativeFiles(files);
  const composed = composeNarrative(discovered);

  for (const finding of composed.findings) {
    assert.equal(finding.layer, 'load', `Finding ${finding.code} must be in layer load`);
    assert.equal(finding.severity, 'error', `Finding ${finding.code} must have severity error`);
  }

  assert.deepEqual(
    simplifyFindings(composed.findings),
    testCase.expect.findings,
    `Case ${testCase.case} (reverse=${reverse}) findings mismatch`,
  );

  if (Object.hasOwn(testCase.expect, 'primary_language')) {
    assert.equal(composed.primaryLanguage, testCase.expect.primary_language);
  }
  if (Array.isArray(testCase.expect.scene_order)) {
    const scenes = Array.isArray(composed.documents.scenes?.scenes)
      ? composed.documents.scenes.scenes.map((scene) => scene.id)
      : [];
    assert.deepEqual(scenes, testCase.expect.scene_order);
  }
  if (Array.isArray(testCase.expect.scripts)) {
    assert.deepEqual(Object.keys(composed.scripts), testCase.expect.scripts);
  }
  if (testCase.expect.file_prefixes) {
    for (const [filePath, expectedPrefix] of Object.entries(testCase.expect.file_prefixes)) {
      const matched = discovered.files.find((item) => item.file === filePath);
      assert.ok(matched, `Expected discovered file ${filePath}`);
      assert.equal(matched.file_prefix, expectedPrefix);
    }
  }
}

for (const testCase of BUNDLE.discovery) {
  test(`discovery case: ${testCase.case}`, () => {
    assertDiscoveryCase(testCase, false);
  });

  if (testCase.base === 'story-1.9.0-split') {
    test(`discovery case (reversed arrival order): ${testCase.case}`, () => {
      assertDiscoveryCase(testCase, true);
    });
  }
}

test('split story provenance matches expected provenance-split.json identically in forward and reversed arrival order', () => {
  const forward = composeNarrative(
    discoverNarrativeFiles(new Map(Object.entries(BUNDLE.stories['story-1.9.0-split']))),
  );
  const reversed = composeNarrative(
    discoverNarrativeFiles(new Map(Object.entries(BUNDLE.stories['story-1.9.0-split']).reverse())),
  );
  assert.deepEqual(forward.findings, []);
  assert.deepEqual(reversed.findings, []);
  assert.deepEqual(forward.provenance, BUNDLE.expected.provenanceSplit);
  assert.deepEqual(reversed.provenance, BUNDLE.expected.provenanceSplit);
  assert.deepEqual(reversed.documents, forward.documents);
  assert.deepEqual(reversed.scripts, forward.scripts);
});

test('discovery-190.mjs has zero Node built-in or workspace package imports', () => {
  const source = fs.readFileSync(path.join(VALIDATOR_DIR, 'core', 'discovery-190.mjs'), 'utf8');
  const specifiers = [...source.matchAll(/(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]/g)].map(
    (match) => match[1],
  );
  for (const specifier of specifiers) {
    assert.ok(!specifier.startsWith('node:'), `Node built-in import forbidden: ${specifier}`);
    assert.ok(!specifier.startsWith('@archally/'), `Workspace import forbidden: ${specifier}`);
    assert.ok(
      specifier === 'yaml' || specifier.startsWith('./'),
      `Only yaml or sibling relative imports allowed, found: ${specifier}`,
    );
  }
});

test('hostile inputs produce findings and never crash', () => {
  // Invalid YAML syntax in manifest and model file
  const brokenYaml = new Map([
    ['narrative.yaml', 'version: [unterminated\n'],
    ['intent.yaml', 'version: "1.0.0"\ntopic_statement: "ok"\n'],
    ['scenes.yaml', 'scenes: [unterminated\n'],
  ]);
  const res1 = composeNarrative(discoverNarrativeFiles(brokenYaml));
  assert.ok(res1.findings.some((f) => f.code === 'parse_error' && f.file === 'narrative.yaml'));
  assert.ok(res1.findings.some((f) => f.code === 'parse_error' && f.file === 'scenes.yaml'));

  // Null where lists are expected and missing planes
  const nullLists = new Map([
    ['narrative.yaml', YAML.stringify({ version: '1.0.0', name: 'Hostile', schemaVersion: '1.9.0', slices: null })],
    ['intent.yaml', YAML.stringify({ version: '1.0.0', goals: null })],
    ['scenes.yaml', YAML.stringify({ version: '1.0.0', scenes: null })],
    ['storyworld.yaml', YAML.stringify({ version: '1.0.0', characters: null })],
    ['en-GB.script.yaml', YAML.stringify({ version: '1.0.0', voice: null, script: null })],
  ]);
  const res2 = composeNarrative(discoverNarrativeFiles(nullLists));
  assert.deepEqual(res2.findings, []);
  assert.equal(res2.primaryLanguage, 'en-GB');
  assert.equal(res2.documents.scenes?.scenes, null);
  assert.equal(res2.documents.storyworld?.characters, null);
  assert.equal(res2.scripts['en-GB']?.script, null);
  assert.equal(res2.provenance['scenes#/scenes']?.file, 'scenes.yaml');
  assert.equal(res2.provenance['storyworld#/characters']?.file, 'storyworld.yaml');
  assert.equal(res2.provenance['script:en-GB#/script']?.file, 'en-GB.script.yaml');

  // Duplicate IDs within the same file do not crash and do not trigger cross-file record_written_twice
  const sameFileDup = new Map([
    ['narrative.yaml', YAML.stringify({ version: '1.0.0', name: 'Same file dup', schemaVersion: '1.9.0' })],
    ['intent.yaml', YAML.stringify({ version: '1.0.0' })],
    ['scenes.yaml', YAML.stringify({ version: '1.0.0', scenes: [{ id: 'SC001' }, { id: 'SC001' }] })],
  ]);
  const res3 = composeNarrative(discoverNarrativeFiles(sameFileDup));
  assert.equal(res3.findings.some((f) => f.code === 'record_written_twice'), false);

  // Uppercase .YAML ending is rejected as unread_model_file
  const upperYaml = new Map([
    ['narrative.yaml', YAML.stringify({ version: '1.0.0', name: 'Upper', schemaVersion: '1.9.0' })],
    ['intent.yaml', YAML.stringify({ version: '1.0.0' })],
    ['scenes.yaml', YAML.stringify({ version: '1.0.0', scenes: [] })],
    ['NOTES.YAML', 'a: 1\n'],
  ]);
  const res4 = composeNarrative(discoverNarrativeFiles(upperYaml));
  assert.ok(res4.findings.some((f) => f.code === 'unread_model_file' && f.file === 'NOTES.YAML'));
});

test('review probes: malformed lists and containers are preserved with provenance, and non-object records stay for Ajv', () => {
  const baseManifest = YAML.stringify({ version: '1.0.0', name: 'Malformed', schemaVersion: '1.9.0' });
  const baseIntent = YAML.stringify({ version: '1.0.0' });
  const baseScenes = YAML.stringify({ version: '1.0.0', scenes: [{ id: 'SC001' }] });

  // Owner assets: null + valid added + malformed added -> keeps null with owner provenance, no new finding
  const ownerNullAssets = composeNarrative(discoverNarrativeFiles(new Map([
    ['narrative.yaml', baseManifest],
    ['intent.yaml', baseIntent],
    ['scenes.yaml', baseScenes],
    ['assets.yaml', YAML.stringify({ version: '1.0.0', assets: null })],
    ['a.assets.yaml', YAML.stringify({ assets: [{ id: 'A001' }] })],
    ['b.assets.yaml', YAML.stringify({ assets: 42 })],
  ])));
  assert.deepEqual(ownerNullAssets.findings, []);
  assert.equal(ownerNullAssets.documents.assets?.assets, null);
  assert.equal(ownerNullAssets.provenance['assets#/assets']?.file, 'assets.yaml');
  assert.equal(ownerNullAssets.provenance['assets#/assets']?.path, '/assets');

  // Valid owner assets + malformed added assets: 42 -> keeps 42 with added file provenance
  const addedBadAssets = composeNarrative(discoverNarrativeFiles(new Map([
    ['narrative.yaml', baseManifest],
    ['intent.yaml', baseIntent],
    ['scenes.yaml', baseScenes],
    ['assets.yaml', YAML.stringify({ version: '1.0.0', assets: [{ id: 'A001' }] })],
    ['bad.assets.yaml', YAML.stringify({ assets: 42 })],
  ])));
  assert.deepEqual(addedBadAssets.findings, []);
  assert.equal(addedBadAssets.documents.assets?.assets, 42);
  assert.equal(addedBadAssets.provenance['assets#/assets']?.file, 'bad.assets.yaml');

  // Malformed scenes contribution in an added file
  const addedBadScenes = composeNarrative(discoverNarrativeFiles(new Map([
    ['narrative.yaml', baseManifest],
    ['intent.yaml', baseIntent],
    ['scenes.yaml', YAML.stringify({ version: '1.0.0', linear_scene_order: ['SC001'], scenes: [{ id: 'SC001' }] })],
    ['extra.scenes.yaml', YAML.stringify({ scenes: 42 })],
  ])));
  assert.deepEqual(addedBadScenes.findings, []);
  assert.equal(addedBadScenes.documents.scenes?.scenes, 42);
  assert.equal(addedBadScenes.provenance['scenes#/scenes']?.file, 'extra.scenes.yaml');

  // Malformed script container on owner is not overwritten by added file
  const ownerBadScript = composeNarrative(discoverNarrativeFiles(new Map([
    ['narrative.yaml', baseManifest],
    ['intent.yaml', baseIntent],
    ['scenes.yaml', baseScenes],
    ['en-GB.script.yaml', YAML.stringify({ version: '1.0.0', voice: { language: 'en-GB' }, script: null })],
    ['extra.en-GB.script.yaml', YAML.stringify({ script: { scenes: [{ scene_id: 'SC001' }] } })],
  ])));
  assert.deepEqual(ownerBadScript.findings, []);
  assert.equal(ownerBadScript.scripts['en-GB']?.script, null);
  assert.equal(ownerBadScript.provenance['script:en-GB#/script']?.file, 'en-GB.script.yaml');

  // Malformed script container on added file is not swallowed
  const addedBadScript = composeNarrative(discoverNarrativeFiles(new Map([
    ['narrative.yaml', baseManifest],
    ['intent.yaml', baseIntent],
    ['scenes.yaml', baseScenes],
    ['en-GB.script.yaml', YAML.stringify({ version: '1.0.0', voice: { language: 'en-GB' }, script: { scenes: [{ scene_id: 'SC001' }] } })],
    ['extra.en-GB.script.yaml', YAML.stringify({ script: 42 })],
  ])));
  assert.deepEqual(addedBadScript.findings, []);
  assert.equal(addedBadScript.scripts['en-GB']?.script, 42);
  assert.equal(addedBadScript.provenance['script:en-GB#/script']?.file, 'extra.en-GB.script.yaml');

  // Malformed script row list on added file is not swallowed
  const addedBadScriptRows = composeNarrative(discoverNarrativeFiles(new Map([
    ['narrative.yaml', baseManifest],
    ['intent.yaml', baseIntent],
    ['scenes.yaml', baseScenes],
    ['en-GB.script.yaml', YAML.stringify({ version: '1.0.0', voice: { language: 'en-GB' }, script: { scenes: [{ scene_id: 'SC001' }] } })],
    ['extra.en-GB.script.yaml', YAML.stringify({ script: { scenes: 'oops' } })],
  ])));
  assert.deepEqual(addedBadScriptRows.findings, []);
  assert.equal(addedBadScriptRows.scripts['en-GB']?.script?.scenes, 'oops');
  assert.equal(addedBadScriptRows.provenance['script:en-GB#/script/scenes']?.file, 'extra.en-GB.script.yaml');

  // Non-object records inside divided lists are preserved for Ajv
  const nonObjectRecords = composeNarrative(discoverNarrativeFiles(new Map([
    ['narrative.yaml', baseManifest],
    ['intent.yaml', baseIntent],
    ['scenes.yaml', baseScenes],
    ['assets.yaml', YAML.stringify({ version: '1.0.0', assets: [{ id: 'A001' }, 42] })],
    ['extra.assets.yaml', YAML.stringify({ assets: ['bad', { id: 'A002' }] })],
  ])));
  assert.deepEqual(nonObjectRecords.findings, []);
  assert.deepEqual(nonObjectRecords.documents.assets?.assets, [{ id: 'A001' }, { id: 'A002' }, 42, 'bad']);
});

test('review probes: shared YAML aliases are detached and prototype identifiers survive JSON', () => {
  const aliasedAssetsYaml = [
    'version: "1.0.0"',
    'assets:',
    '  - id: constructor',
    '    illustrates: &shared',
    '      claims: [valueOf]',
    '  - id: toString',
    '    illustrates: *shared',
  ].join('\n');
  const discovered = discoverNarrativeFiles(new Map([
    ['narrative.yaml', YAML.stringify({ version: '1.0.0', name: 'Proto', schemaVersion: '1.9.0' })],
    ['intent.yaml', YAML.stringify({ version: '1.0.0' })],
    ['scenes.yaml', YAML.stringify({ version: '1.0.0', scenes: [{ id: '__proto__' }] })],
    ['assets.yaml', aliasedAssetsYaml],
  ]));
  const composed = composeNarrative(discovered);
  assert.deepEqual(composed.findings, []);
  const assets = composed.documents.assets?.assets;
  assert.equal(Array.isArray(assets), true);
  assert.notEqual(assets[0].illustrates, assets[1].illustrates);
  assets[0].illustrates.claims.push('CLM999');
  assert.deepEqual(assets[1].illustrates.claims, ['valueOf']);
  assert.deepEqual(JSON.parse(JSON.stringify(composed)), composed);

  // Cross-file duplicate __proto__ ID is detected as normal data
  const dupProto = composeNarrative(discoverNarrativeFiles(new Map([
    ['narrative.yaml', YAML.stringify({ version: '1.0.0', name: 'ProtoDup', schemaVersion: '1.9.0' })],
    ['intent.yaml', YAML.stringify({ version: '1.0.0' })],
    ['scenes.yaml', YAML.stringify({ version: '1.0.0', scenes: [{ id: '__proto__' }] })],
    ['assets.yaml', YAML.stringify({ version: '1.0.0', assets: [{ id: '__proto__' }] })],
  ])));
  assert.deepEqual(simplifyFindings(dupProto.findings).map((f) => f.code), ['record_written_twice']);
});

test('review probes: compareIdOrKey is a total order across all permutations of a2, a10, a1x', () => {
  const perms = [
    ['a2', 'a10', 'a1x'],
    ['a2', 'a1x', 'a10'],
    ['a10', 'a2', 'a1x'],
    ['a10', 'a1x', 'a2'],
    ['a1x', 'a2', 'a10'],
    ['a1x', 'a10', 'a2'],
  ];
  const expectedOrder = ['a1x', 'a2', 'a10'];
  for (const perm of perms) {
    assert.deepEqual([...perm].sort(compareIdOrKey), expectedOrder, `sort(${perm.join(',')})`);
    const composed = composeNarrative(discoverNarrativeFiles(new Map([
      ['narrative.yaml', YAML.stringify({ version: '1.0.0', name: 'Order', schemaVersion: '1.9.0' })],
      ['intent.yaml', YAML.stringify({ version: '1.0.0' })],
      ['scenes.yaml', YAML.stringify({ version: '1.0.0', scenes: [{ id: 'SC001' }] })],
      ['assets.yaml', YAML.stringify({ version: '1.0.0', assets: [{ id: perm[0] }] })],
      ['p1.assets.yaml', YAML.stringify({ assets: [{ id: perm[1] }] })],
      ['p2.assets.yaml', YAML.stringify({ assets: [{ id: perm[2] }] })],
      ['en-GB.script.yaml', YAML.stringify({ version: '1.0.0', voice: { language: 'en-GB' }, script: { on_screen: [{ text_ref: perm[0], text: 't0' }] } })],
      ['p1.en-GB.script.yaml', YAML.stringify({ script: { on_screen: [{ text_ref: perm[1], text: 't1' }] } })],
      ['p2.en-GB.script.yaml', YAML.stringify({ script: { on_screen: [{ text_ref: perm[2], text: 't2' }] } })],
    ])));
    assert.deepEqual(composed.findings, []);
    assert.deepEqual(composed.documents.assets?.assets.map((a) => a.id), expectedOrder);
    assert.deepEqual(composed.scripts['en-GB']?.script?.on_screen.map((r) => r.text_ref), expectedOrder);
  }
});

test('review probes: backslash paths are unsafe_model_path, key order does not change findings, and presentation/ allows only its three side files', () => {
  const baseManifest = YAML.stringify({ version: '1.0.0', name: 'Paths', schemaVersion: '1.9.0' });
  const baseIntent = YAML.stringify({ version: '1.0.0' });
  const baseScenes = YAML.stringify({ version: '1.0.0', scenes: [{ id: 'SC001' }] });

  // Backslash path rejected as unsafe_model_path
  const backslashRes = composeNarrative(discoverNarrativeFiles(new Map([
    ['narrative.yaml', baseManifest],
    ['intent.yaml', baseIntent],
    ['scenes.yaml', baseScenes],
    ['orchestration\\extra.scenes.yaml', YAML.stringify({ scenes: [{ id: 'SC002' }] })],
  ])));
  assert.deepEqual(
    simplifyFindings(backslashRes.findings).filter((f) => f.code === 'unsafe_model_path'),
    [{
      code: 'unsafe_model_path',
      file: 'orchestration\\extra.scenes.yaml',
      path: 'root',
      message: '"orchestration\\extra.scenes.yaml" is no safe path inside the model folder.',
    }],
  );

  // Findings do not depend on key order in an added file
  const keyOrderA = composeNarrative(discoverNarrativeFiles(new Map([
    ['narrative.yaml', baseManifest],
    ['intent.yaml', baseIntent],
    ['scenes.yaml', YAML.stringify({ version: '1.0.0', linear_scene_order: ['SC001', 'SC002'], scenes: [{ id: 'SC001' }] })],
    ['extra.scenes.yaml', 'timing: timed\nnarrative_arc: linear\nscenes:\n  - id: SC002\n'],
  ])));
  const keyOrderB = composeNarrative(discoverNarrativeFiles(new Map([
    ['narrative.yaml', baseManifest],
    ['intent.yaml', baseIntent],
    ['scenes.yaml', YAML.stringify({ version: '1.0.0', linear_scene_order: ['SC001', 'SC002'], scenes: [{ id: 'SC001' }] })],
    ['extra.scenes.yaml', 'narrative_arc: linear\ntiming: timed\nscenes:\n  - id: SC002\n'],
  ])));
  assert.deepEqual(keyOrderA.findings, keyOrderB.findings);

  // presentation/ in 1.9.0 leaves alone only visual-config, presentation, film-ir
  const presRes = composeNarrative(discoverNarrativeFiles(new Map([
    ['narrative.yaml', baseManifest],
    ['intent.yaml', baseIntent],
    ['scenes.yaml', baseScenes],
    ['presentation/visual-config.yaml', 'theme: default\n'],
    ['presentation/presentation.yaml', 'slides: []\n'],
    ['presentation/film-ir.yaml', 'scenes: []\n'],
    ['presentation/story-claims.yaml', 'claims: []\n'],
  ])));
  assert.deepEqual(
    simplifyFindings(presRes.findings).map((f) => ({ code: f.code, file: f.file })),
    [{ code: 'unread_model_file', file: 'presentation/story-claims.yaml' }],
  );

  // Pre-1.9.0 collectUnreadModelFiles keeps today's result for presentation/story-claims.yaml
  const legacyUnread = collectUnreadModelFiles(
    { manifestFile: 'narrative.yaml', pointers: [] },
    ['narrative.yaml', 'presentation/story-claims.yaml'],
  );
  assert.deepEqual(legacyUnread, []);
});

/**
 * Materialize a file map onto disk inside a temporary directory.
 * @param {import('node:test').TestContext} context
 * @param {Record<string, string>} files
 * @param {string} prefix
 */
function writeStoryToDisk(context, files, prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  context.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [relPath, content] of Object.entries(files)) {
    const full = path.join(dir, ...relPath.split('/'));
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content, 'utf8');
  }
  return dir;
}

test('disk reader wires 1.9.0 split stories through discovery-190 with exact provenance and normalized parity', (context) => {
  const dir = writeStoryToDisk(context, BUNDLE.stories['story-1.9.0-split'], 'nr-reader-190-split-');
  const source = readNarrativeSource(dir);

  assert.ok(source.composed, 'expected composed 1.9.0 narrative on NarrativeSource');
  assert.deepEqual(source.composed.findings, []);
  assert.deepEqual(source.diagnostics, []);
  assert.deepEqual(source.provenance, BUNDLE.expected.provenanceSplit);
  assert.deepEqual(normalizeNarrativeModel(source.composed, source.slides), BUNDLE.expected.normalized);

  const loadedLabels = source.pointers
    .filter((pointer) => pointer.status === 'loaded')
    .map((pointer) => pointer.label);
  assert.deepEqual(loadedLabels, [
    'intent',
    'knowledge.concepts',
    'knowledge.claims',
    'knowledge.evidence',
    'knowledge.assets',
    'knowledge.storyworld',
    'orchestration.scenes',
    'orchestration.screenplay',
    'delivery.script',
    'delivery.scripts[0]',
    'delivery.slides',
    'delivery.variants',
  ]);
  const scenesPointer = source.pointers.find((pointer) => pointer.label === 'orchestration.scenes');
  assert.equal(scenesPointer?.schemaUrn, 'urn:narrative:scenes:1.1.0');
  const primaryScript = source.pointers.find((pointer) => pointer.label === 'delivery.script');
  assert.equal(primaryScript?.relativeFile, 'en-GB.script.yaml');
  const extraScript = source.pointers.find((pointer) => pointer.label === 'delivery.scripts[0]');
  assert.equal(extraScript?.relativeFile, 'pl-PL.script.yaml');

  // Validator does not crash on a 1.9.0 split model read from disk.
  const report = validateNarrative({ modelPath: dir, schemasPath: resolveDefaultSchemasDir(VALIDATOR_DIR) });
  assert.equal(report.load_status, 'loaded');
});

test('disk reader keeps unpinned 1.8.15 on legacy pointer reading and flags unpinned 1.9.0 with schema_version_missing', (context) => {
  const legacyFiles = { ...BUNDLE.stories['story-1.8.15'] };
  const legacyManifest = YAML.parse(legacyFiles['narrative.yaml']);
  delete legacyManifest.schemaVersion;
  legacyFiles['narrative.yaml'] = YAML.stringify(legacyManifest);
  const legacyDir = writeStoryToDisk(context, legacyFiles, 'nr-reader-unpinned-1815-');
  const legacySource = readNarrativeSource(legacyDir);
  assert.equal(legacySource.composed, undefined);
  assert.deepEqual(legacySource.diagnostics, []);

  const modernFiles = { ...BUNDLE.stories['story-1.9.0-split'] };
  const modernManifest = YAML.parse(modernFiles['narrative.yaml']);
  delete modernManifest.schemaVersion;
  modernFiles['narrative.yaml'] = YAML.stringify(modernManifest);
  const modernDir = writeStoryToDisk(context, modernFiles, 'nr-reader-unpinned-190-');
  const modernSource = readNarrativeSource(modernDir);
  assert.ok(modernSource.composed);
  assert.deepEqual(
    modernSource.diagnostics.map((d) => ({ code: d.code, file: d.location.file, path: d.location.path })),
    [{ code: 'schema_version_missing', file: 'narrative.yaml', path: '/schemaVersion' }],
  );
  assert.match(modernSource.diagnostics[0].message, /Write schemaVersion: "1\.9\.0"\./);
});

test('disk reader refuses symlinks, unsafe paths, and unreadable files on 1.9.0 with one clear finding and never escapes root', (context) => {
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'nr-reader-outside-'));
  context.after(() => fs.rmSync(outside, { recursive: true, force: true }));
  const secretFile = path.join(outside, 'outside.yaml');
  fs.writeFileSync(secretFile, 'scenes:\n  - id: SC999\n    title: SECRET_OUTSIDE_CONTENT\n', 'utf8');

  // 1. Symlinked YAML file inside a slice.
  const symFileDir = writeStoryToDisk(context, BUNDLE.stories['story-1.9.0-split'], 'nr-reader-sym-file-');
  fs.symlinkSync(secretFile, path.join(symFileDir, 'workshop', 'linked.scenes.yaml'));
  const symFileSource = readNarrativeSource(symFileDir);
  assert.equal(symFileSource.diagnostics.length, 1, JSON.stringify(symFileSource.diagnostics));
  assert.equal(symFileSource.diagnostics[0].code, 'unsafe_model_path');
  assert.equal(symFileSource.diagnostics[0].location.file, 'workshop/linked.scenes.yaml');
  assert.equal(JSON.stringify(symFileSource.composed).includes('SECRET_OUTSIDE_CONTENT'), false);

  // 2. Symlinked slice directory.
  const symDirRoot = writeStoryToDisk(context, BUNDLE.stories['story-1.9.0-split'], 'nr-reader-sym-dir-');
  fs.rmSync(path.join(symDirRoot, 'festival'), { recursive: true, force: true });
  fs.symlinkSync(outside, path.join(symDirRoot, 'festival'), 'dir');
  const symDirSource = readNarrativeSource(symDirRoot);
  const symDirCodes = symDirSource.diagnostics.map((d) => ({ code: d.code, file: d.location.file }));
  assert.ok(symDirCodes.some((d) => d.code === 'unsafe_model_path' && d.file === 'festival'));
  assert.equal(symDirCodes.some((d) => d.code === 'slice_without_files'), false);
  assert.equal(JSON.stringify(symDirSource.composed).includes('SECRET_OUTSIDE_CONTENT'), false);

  // 3. Symlinked slides target.
  const symSlidesDir = writeStoryToDisk(context, BUNDLE.stories['story-1.9.0-split'], 'nr-reader-sym-slides-');
  fs.rmSync(path.join(symSlidesDir, 'delivery', 'slides.yaml'));
  fs.symlinkSync(secretFile, path.join(symSlidesDir, 'delivery', 'slides.yaml'));
  const symSlidesSource = readNarrativeSource(symSlidesDir);
  assert.equal(symSlidesSource.diagnostics.length, 1, JSON.stringify(symSlidesSource.diagnostics));
  assert.equal(symSlidesSource.diagnostics[0].code, 'unsafe_model_path');
  assert.equal(symSlidesSource.slides, null);

  // 4. Escaping relative path in manifest.slides.
  const unsafeSlidesFiles = { ...BUNDLE.stories['story-1.9.0-split'] };
  const unsafeSlidesManifest = YAML.parse(unsafeSlidesFiles['narrative.yaml']);
  unsafeSlidesManifest.slides = '../outside.yaml';
  unsafeSlidesFiles['narrative.yaml'] = YAML.stringify(unsafeSlidesManifest);
  const unsafeSlidesDir = writeStoryToDisk(context, unsafeSlidesFiles, 'nr-reader-unsafe-slides-');
  const unsafeSlidesSource = readNarrativeSource(unsafeSlidesDir);
  assert.ok(unsafeSlidesSource.diagnostics.some((d) => d.code === 'unsafe_model_path'));
  assert.equal(unsafeSlidesSource.slides, null);

  // 5. Backslash filename inside root is flagged as unsafe_model_path without reading it.
  if (process.platform !== 'win32') {
    const bsDir = writeStoryToDisk(context, BUNDLE.stories['story-1.9.0'], 'nr-reader-backslash-');
    fs.writeFileSync(path.join(bsDir, 'bad\\extra.scenes.yaml'), 'scenes: [{ id: SC999 }]\n', 'utf8');
    const bsSource = readNarrativeSource(bsDir);
    assert.deepEqual(
      bsSource.diagnostics.map((d) => ({ code: d.code, file: d.location.file })),
      [{ code: 'unsafe_model_path', file: 'bad\\extra.scenes.yaml' }],
    );
  }

  // 6. Symlinked top-level side directory (media/) is left alone.
  const sideSymDir = writeStoryToDisk(context, BUNDLE.stories['story-1.9.0-split'], 'nr-reader-side-sym-');
  fs.symlinkSync(outside, path.join(sideSymDir, 'media'), 'dir');
  const sideSymSource = readNarrativeSource(sideSymDir);
  assert.deepEqual(sideSymSource.diagnostics, []);

  // 7. Unreadable YAML file fails with one clear read_error finding (when non-root POSIX).
  if (process.platform !== 'win32' && typeof process.getuid === 'function' && process.getuid() !== 0) {
    const unreadableDir = writeStoryToDisk(context, BUNDLE.stories['story-1.9.0'], 'nr-reader-unreadable-');
    const unreadableFile = path.join(unreadableDir, 'orchestration', 'scenes.yaml');
    fs.chmodSync(unreadableFile, 0o000);
    context.after(() => {
      try { fs.chmodSync(unreadableFile, 0o644); } catch {}
    });
    const unreadableSource = readNarrativeSource(unreadableDir);
    assert.equal(unreadableSource.diagnostics.length, 1, JSON.stringify(unreadableSource.diagnostics));
    assert.equal(unreadableSource.diagnostics[0].code, 'read_error');
    assert.equal(unreadableSource.diagnostics[0].location.file, 'orchestration/scenes.yaml');
  }
});

test('review 1: the selected manifest owns discovery and its findings', (context) => {
  const files = { ...BUNDLE.stories['story-1.9.0'] };
  const manifest = YAML.parse(files['narrative.yaml']);
  files['narrative.yaml'] = YAML.stringify({ ...manifest, id: 'N002' });
  files['story.yaml'] = YAML.stringify({ ...manifest, id: 'N001', name: 'Selected', schemaVersion: undefined });
  const dir = writeStoryToDisk(context, files, 'nr-selected-manifest-');
  const selected = path.join(dir, 'story.yaml');
  const readFile = fs.readFileSync;
  const other = path.join(dir, 'narrative.yaml');
  const reads = [];
  context.mock.method(fs, 'readFileSync', (file, ...args) => {
    if (file === other) reads.push(file);
    return readFile(file, ...args);
  });
  const refused = readNarrativeSource(selected);
  assert.deepEqual(reads, []);
  assert.equal(refused.diagnostics.length, 1);
  assert.match(refused.diagnostics[0].message, /story\.yaml.*narrative\.yaml/);
  assert.equal(refused.diagnostics[0].location.file, 'story.yaml');
  assert.equal(refused.composed?.manifest.id, 'N001');
  assert.deepEqual(refused.composed?.documents, {});
  fs.unlinkSync(other);
  const loaded = readNarrativeSource(selected);
  assert.equal(loaded.composed?.manifest.id, 'N001');
  assert.deepEqual(loaded.diagnostics.map(({ code, location }) => ({ code, file: location.file })), [
    { code: 'schema_version_missing', file: 'story.yaml' },
  ]);
  assert.match(loaded.diagnostics[0].message, /story\.yaml/);
  fs.writeFileSync(selected, YAML.stringify({ ...manifest, schemaVersion: '1.9.0', planes: {} }));
  const withPlanes = readNarrativeSource(selected);
  assert.equal(withPlanes.diagnostics[0].code, 'manifest_lists_files');
  assert.equal(withPlanes.diagnostics[0].location.file, 'story.yaml');
  assert.match(withPlanes.diagnostics[0].message, /^story\.yaml lists model files/);
});

test('review 2: inspect a linked manifest first and never stat or read a refused child', (context) => {
  const targetDir = writeStoryToDisk(context, BUNDLE.stories['story-1.9.0'], 'nr-link-target-');
  const target = path.join(targetDir, 'narrative.yaml');
  const linkDir = writeStoryToDisk(context, {}, 'nr-linked-manifest-');
  const link = path.join(linkDir, 'narrative.yaml');
  fs.symlinkSync(target, link);
  const dir = writeStoryToDisk(context, BUNDLE.stories['story-1.9.0'], 'nr-linked-child-');
  const child = path.join(dir, 'linked.scenes.yaml');
  fs.symlinkSync(target, child);
  const calls = [];
  for (const method of ['lstatSync', 'statSync', 'readFileSync']) {
    const original = fs[method];
    context.mock.method(fs, method, (file, ...args) => {
      if ([link, child, target].includes(file)) calls.push([method, file]);
      return Reflect.apply(original, fs, [file, ...args]);
    });
  }
  const refused = readNarrativeSource(link);
  assert.deepEqual(calls[0], ['lstatSync', link]);
  assert.ok(calls.every(([method]) => method !== 'statSync'));
  assert.deepEqual(refused.diagnostics.map(({ code }) => code), ['unsafe_model_path']);
  assert.deepEqual(refused.root, {});
  assert.deepEqual(refused.composed?.manifest, {});
  fs.writeFileSync(target, '[malformed');
  assert.deepEqual(readNarrativeSource(linkDir).diagnostics.map(({ code }) => code), ['unsafe_model_path']);
  fs.writeFileSync(target, BUNDLE.stories['story-1.8.15']['narrative.yaml']);
  assert.equal(readNarrativeSource(link).composed, undefined);
  assert.equal(readNarrativeSource(linkDir).id, YAML.parse(fs.readFileSync(target, 'utf8')).id);

  calls.length = 0;
  assert.deepEqual(readNarrativeSource(dir).diagnostics.map(({ code }) => code), ['unsafe_model_path']);
  assert.deepEqual(calls, []);
});

test('review 4: a failed disk read masks only the missing file it accounts for', (context) => {
  const files = { ...BUNDLE.stories['story-1.9.0'], 'orchestration/film.yaml': '{}' };
  delete files['orchestration/scenes.yaml'];
  const dir = writeStoryToDisk(context, files, 'nr-disk-missing-');
  const read = fs.readFileSync;
  context.mock.method(fs, 'readFileSync', (file, ...args) => {
    if (file === path.join(dir, 'orchestration/film.yaml')) throw new Error('test disk error');
    return read(file, ...args);
  });
  assert.deepEqual(readNarrativeSource(dir).diagnostics.map(({ code }) => code), ['read_error', 'missing_model_file']);
});

test('reports the YAML parser reason and line for an unreadable manifest or scene file', () => {
  for (const file of ['narrative.yaml', 'evening.scenes.yaml']) {
    const texts = new Map([
      ['narrative.yaml', 'schemaVersion: "1.9.0"\n'],
      ['scenes.yaml', 'scenes: []\n'],
    ]);
    texts.set(file, '# First line\nscenes:\n\t- id: SC002\n');
    const finding = discoverNarrativeFiles(texts).findings.find((entry) => entry.code === 'parse_error');
    assert.equal(finding?.file, file);
    assert.match(finding?.message ?? '', /Tabs are not allowed as indentation at line 3/);
  }
});
