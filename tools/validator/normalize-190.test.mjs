// SPDX-License-Identifier: Apache-2.0
// @ts-check
// Portable conformance tests for the Narrative 1.9.0 normalized read model.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import {
  composeNarrative,
  discoverNarrativeFiles,
} from './core/discovery-190.mjs';
import {
  appearancesOnRoute,
  firstEntrance,
  isSpeakerIndependentDelivery,
  linearVisits,
  normalizeNarrativeModel,
  playedVisits,
  presenceCounts,
  visitDuration,
} from './core/normalize-190.mjs';
import { strongestPresence } from './core/route-scope.mjs';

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
 * @returns {Map<string, string | null>}
 */
function materializeCaseFiles(testCase) {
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
  return map;
}

/**
 * Load a 1.9.0 story map through discovery, composition and normalization.
 * @param {Map<string, string | null>} files
 */
function loadNormalized190(files) {
  const discovered = discoverNarrativeFiles(files);
  const composed = composeNarrative(discovered);
  assert.deepEqual(composed.findings, []);
  const slidesPath = typeof composed.manifest.slides === 'string' ? composed.manifest.slides : null;
  const slidesText = slidesPath ? files.get(slidesPath) : undefined;
  const slides = typeof slidesText === 'string' ? YAML.parse(slidesText) : undefined;
  return normalizeNarrativeModel(composed, slides);
}

/**
 * Compose a 1.8.15 manifest-pointer file map for normalization tests.
 * @param {Record<string, string>} storyFiles
 */
function composeLegacyStory(storyFiles) {
  const manifest = YAML.parse(storyFiles['narrative.yaml']);
  const planes = manifest.planes ?? {};
  /** @type {Record<string, Record<string, unknown>>} */
  const documents = {};
  /** @type {Record<string, Record<string, unknown>>} */
  const scripts = {};
  /** @type {string | null} */
  let primaryLanguage = null;
  let slides;

  const pointerKinds = [
    ['intent', planes.intent?.intent],
    ['concepts', planes.knowledge?.concepts],
    ['claims', planes.knowledge?.claims],
    ['evidence', planes.knowledge?.evidence],
    ['assets', planes.knowledge?.assets],
    ['storyworld', planes.knowledge?.storyworld],
    ['infographics', planes.knowledge?.infographics],
    ['scenes', planes.orchestration?.scenes],
    ['film', planes.orchestration?.film],
    ['screenplay', planes.orchestration?.screenplay],
    ['variants', planes.delivery?.variants],
    ['qa', planes.assurance?.qa],
    ['rehearsal', planes.assurance?.rehearsal],
    ['views', planes.assurance?.views],
  ];
  for (const [kind, filePath] of pointerKinds) {
    if (typeof filePath === 'string' && typeof storyFiles[filePath] === 'string') {
      documents[kind] = YAML.parse(storyFiles[filePath]);
    }
  }
  if (typeof planes.delivery?.script === 'string' && typeof storyFiles[planes.delivery.script] === 'string') {
    const primary = YAML.parse(storyFiles[planes.delivery.script]);
    const lang = primary?.voice?.language ?? 'und';
    scripts[lang] = primary;
    primaryLanguage = lang;
  }
  for (const extraPath of Array.isArray(planes.delivery?.scripts) ? planes.delivery.scripts : []) {
    if (typeof extraPath === 'string' && typeof storyFiles[extraPath] === 'string') {
      const extra = YAML.parse(storyFiles[extraPath]);
      const lang = extra?.voice?.language ?? 'und';
      scripts[lang] = extra;
    }
  }
  if (typeof planes.delivery?.slides === 'string' && typeof storyFiles[planes.delivery.slides] === 'string') {
    slides = YAML.parse(storyFiles[planes.delivery.slides]);
  }
  return {
    composed: {
      manifest,
      documents,
      scripts,
      primaryLanguage,
      provenance: {},
      findings: [],
    },
    slides,
  };
}

/**
 * Resolve route visits for a normalize contract case.
 * @param {any} model
 * @param {string | null | undefined} pathArg
 */
function resolveCaseVisits(model, pathArg) {
  if (pathArg === null || pathArg === undefined) return null;
  if (pathArg === 'linear') return linearVisits(model);
  return model.paths[pathArg]?.visits ?? null;
}

for (const testCase of BUNDLE.normalize) {
  test(`normalize case: ${testCase.case}`, () => {
    const files = materializeCaseFiles(testCase);
    const model = testCase.base === 'story-1.8.15'
      ? (() => {
          const { composed, slides } = composeLegacyStory(Object.fromEntries(files));
          return normalizeNarrativeModel(composed, slides);
        })()
      : loadNormalized190(files);
    const call = testCase.call;
    const expect = testCase.expect;

    if (call.function === 'isSpeakerIndependentDelivery') {
      const rawVariant = (model.documents.variants?.variants ?? []).find((v) => v.id === call.variant);
      assert.ok(rawVariant, `Variant ${call.variant} not found`);
      assert.equal(isSpeakerIndependentDelivery(rawVariant), expect.value);
      assert.equal(model.variants[call.variant]?.speakerIndependent, expect.value);
    } else if (call.function === 'appearancesOnRoute') {
      const visits = resolveCaseVisits(model, call.path);
      const actual = appearancesOnRoute(model, call.character, visits);
      assert.equal(actual.length, expect.rows.length);
      for (let i = 0; i < expect.rows.length; i += 1) {
        assert.equal(actual[i].strongest, strongestPresence(actual[i].presence));
        const projected = {
          visit: actual[i].visit,
          sceneId: actual[i].sceneId,
          index: actual[i].index,
          presence: actual[i].presence,
          takenTransition: actual[i].takenTransition,
        };
        assert.deepEqual(projected, expect.rows[i]);
      }
    } else if (call.function === 'scene') {
      const scene = model.scenes[call.scene];
      assert.ok(scene, `Scene ${call.scene} not found`);
      if (Object.hasOwn(expect, 'characters')) {
        assert.deepEqual(scene.appearances.map((a) => a.characterId), expect.characters);
      }
      if (Object.hasOwn(expect, 'onTransitions')) {
        assert.deepEqual(scene.appearances.map((a) => a.onTransitions), expect.onTransitions);
      }
      if (Object.hasOwn(expect, 'presence')) {
        assert.deepEqual(scene.appearances.map((a) => a.presence), expect.presence);
      }
      if (Object.hasOwn(expect, 'strongest')) {
        assert.deepEqual(scene.appearances.map((a) => a.strongest), expect.strongest);
      }
    } else if (call.function === 'firstEntrance') {
      const visits = resolveCaseVisits(model, call.path);
      assert.deepEqual(firstEntrance(model, call.character, visits), expect.entrance);
    } else if (call.function === 'presenceCounts') {
      const visits = resolveCaseVisits(model, call.path);
      assert.deepEqual(presenceCounts(model, call.character, visits), expect.counts);
    } else if (call.function === 'visitDuration') {
      assert.deepEqual(visitDuration(model, call.scene, call.played_segments), {
        durationMs: expect.durationMs,
        partial: expect.partial,
      });
    } else if (call.function === 'variant') {
      const variant = model.variants[call.variant];
      assert.ok(variant, `Variant ${call.variant} not found`);
      assert.deepEqual(
        { sceneIds: variant.sceneIds, sceneSource: variant.sceneSource },
        { sceneIds: expect.sceneIds, sceneSource: expect.sceneSource },
      );
    } else if (call.function === 'playedVisits') {
      assert.deepEqual(playedVisits(model, call.path), expect.visits);
    } else if (call.function === 'shots') {
      /** @type {Record<string, unknown>} */
      const projected = {};
      for (const [id, shot] of Object.entries(model.shots)) {
        assert.equal(shot.id, id);
        projected[id] = {
          sceneId: shot.sceneId,
          sceneSource: shot.sceneSource,
          lineIds: shot.lineIds,
        };
      }
      assert.deepEqual(projected, expect.shots);
    } else {
      assert.fail(`Unhandled call function: ${call.function}`);
    }
  });
}

test('story-1.9.0 and story-1.9.0-split normalize identically to expected/normalized.json', () => {
  const single = loadNormalized190(new Map(Object.entries(BUNDLE.stories['story-1.9.0'])));
  const split = loadNormalized190(new Map(Object.entries(BUNDLE.stories['story-1.9.0-split'])));
  assert.deepEqual(single, BUNDLE.expected.normalized);
  assert.deepEqual(split, BUNDLE.expected.normalized);
  // Plain JSON check (no undefined values anywhere)
  assert.deepEqual(JSON.parse(JSON.stringify(single)), single);
});

test('story-1.8.15 normalizes identically to expected/normalized.json except sourceRelease and links.oneSided', () => {
  const { composed, slides } = composeLegacyStory(BUNDLE.stories['story-1.8.15']);
  const legacy = normalizeNarrativeModel(composed, slides);
  assert.equal(legacy.sourceRelease, '1.8.15');
  assert.deepEqual(legacy.links.oneSided, [
    { relation: 'asset_claim', from: 'A001', to: 'CLM001', heldBy: 'assets.illustrates.claims' },
    { relation: 'asset_concept', from: 'A002', to: 'C001', heldBy: 'concepts.illustrated_by_assets' },
    { relation: 'claim_evidence', from: 'CLM001', to: 'E002', heldBy: 'evidence.backs_claims' },
  ]);
  const comparable = structuredClone(legacy);
  comparable.sourceRelease = '1.9.0';
  comparable.links.oneSided = [];
  assert.deepEqual(comparable, BUNDLE.expected.normalized);
});

test('legacy character appearance overlays merge onto existing and new scene overlay rows', () => {
  const story = structuredClone(BUNDLE.stories['story-1.8.15']);
  const scenes = YAML.parse(story['orchestration/scenes.yaml']);
  scenes.scenes[0].idea = 'A clock is stopped on purpose.';
  story['orchestration/scenes.yaml'] = YAML.stringify(scenes);

  const storyworld = YAML.parse(story['knowledge/storyworld.yaml']);
  storyworld.characters[1].summary = 'The apprentice.';
  storyworld.characters[2].appearances[0].note = 'She watches from across the street.';
  story['knowledge/storyworld.yaml'] = YAML.stringify(storyworld);

  const plScript = YAML.parse(story['delivery/script.pl-PL.yaml']);
  plScript.script.record_overlays = [
    {
      target_ref: 'CHR002',
      summary: 'Uczeń zegarmistrza.',
      appearances: [{ scene: 'SC001', on_transitions: ['TR001'], note: 'Woła ze schodów.' }],
    },
    { target_ref: 'SC001', idea: 'Ktoś zatrzymał zegar celowo.' },
    { target_ref: 'CHR003', appearances: [{ scene: 'SC001', note: 'Patrzy z drugiej strony ulicy.' }] },
    { target_ref: 'CHR001', appearances: [{ scene: 'SC002', note: 'Jej głos dobiega zza szyby.' }] },
  ];
  story['delivery/script.pl-PL.yaml'] = YAML.stringify(plScript);

  const { composed, slides } = composeLegacyStory(story);
  const normalized = normalizeNarrativeModel(composed, slides);
  assert.deepEqual(normalized.documents.scripts['pl-PL']?.script?.record_overlays, [
    { target_ref: 'CHR002', summary: 'Uczeń zegarmistrza.' },
    {
      target_ref: 'SC001',
      idea: 'Ktoś zatrzymał zegar celowo.',
      appearances: [
        { character_ref: 'CHR002', on_transitions: ['TR001'], note: 'Woła ze schodów.' },
        { character_ref: 'CHR003', note: 'Patrzy z drugiej strony ulicy.' },
      ],
    },
    {
      target_ref: 'SC002',
      appearances: [{ character_ref: 'CHR001', note: 'Jej głos dobiega zza szyby.' }],
    },
  ]);
});

test('normalize-190.mjs has zero Node built-in or workspace package imports', () => {
  const source = fs.readFileSync(path.join(VALIDATOR_DIR, 'core', 'normalize-190.mjs'), 'utf8');
  const specifiers = [...source.matchAll(/(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]/g)].map(
    (match) => match[1],
  );
  for (const specifier of specifiers) {
    assert.ok(!specifier.startsWith('node:'), `Node built-in import forbidden: ${specifier}`);
    assert.ok(!specifier.startsWith('@archally/'), `Workspace import forbidden: ${specifier}`);
    assert.ok(specifier.startsWith('./'), `Only sibling relative imports allowed, found: ${specifier}`);
  }
});

test('hostile composed inputs normalize safely without crashing', () => {
  const empty = normalizeNarrativeModel({
    manifest: {},
    documents: {},
    scripts: {},
    primaryLanguage: null,
    provenance: {},
    findings: [],
  });
  assert.equal(empty.shape, 1);
  assert.deepEqual(empty.sceneOrder, []);
  assert.deepEqual(linearVisits(empty), []);
  assert.equal(playedVisits(empty, 'PTH001'), null);
  assert.deepEqual(appearancesOnRoute(empty, 'CHR001', null), []);
  assert.equal(firstEntrance(empty, 'CHR001', null), null);
  assert.deepEqual(presenceCounts(empty, 'CHR001', null), {
    distinctSceneCount: 0,
    totalAppearances: 0,
    onScreenCount: 0,
    heardCount: 0,
    inStoryOffStageCount: 0,
    mentionedCount: 0,
  });
  assert.deepEqual(visitDuration(empty, 'SC001', null), { durationMs: null, partial: false });

  // Null lists and duplicate IDs inside documents
  const hostile = normalizeNarrativeModel({
    manifest: { name: null, version: null },
    documents: {
      scenes: { scenes: [null, { id: 'SC001', appearances: null }, { id: 'SC001', appearances: [null] }] },
      storyworld: { characters: [null, { id: 'CHR001', appearances: null }] },
      claims: { claims: [null, { id: 'CLM001', evidence_refs: null }] },
      evidence: { evidence: [null, { id: 'E001', backs_claims: null }] },
      assets: { assets: [null, { id: 'A001', illustrates: null }] },
      concepts: { concepts: [null, { id: 'C001', illustrated_by_assets: null }] },
      variants: { variants: [null, { id: 'DLV001', scene_selection: null }] },
      film: { lines: null, shots: [null, { id: 'SH001', spans: null }] },
      screenplay: { scenes: null },
    },
    scripts: { 'en-GB': { script: { record_overlays: null } } },
    primaryLanguage: 'en-GB',
    provenance: {},
    findings: [],
  });
  assert.equal(hostile.shape, 1);
  assert.deepEqual(hostile.sceneOrder, ['SC001']);
  assert.deepEqual(JSON.parse(JSON.stringify(hostile)), hostile);
});

test('review probes: visits: null follows documents.scenes.scenes, linearVisits follows sceneOrder, and 1.9.0 ignores sequence', () => {
  const legacy = normalizeNarrativeModel({
    manifest: { schemaVersion: '1.8.15', name: 'Seq', version: '1.0.0' },
    documents: {
      scenes: {
        scenes: [
          { id: 'SC002', sequence: { prev: 'SC001' } },
          { id: 'SC001', sequence: { next: 'SC002' } },
        ],
      },
      storyworld: {
        characters: [
          {
            id: 'CHR001',
            appearances: [
              { scene: 'SC001', presence: 'on_screen' },
              { scene: 'SC002', presence: 'on_screen' },
            ],
          },
        ],
      },
    },
    scripts: {},
    primaryLanguage: null,
  });
  assert.deepEqual(legacy.sceneOrder, ['SC001', 'SC002']);
  assert.deepEqual(appearancesOnRoute(legacy, 'CHR001', null).map((r) => r.sceneId), ['SC002', 'SC001']);
  assert.deepEqual(firstEntrance(legacy, 'CHR001', null), { sceneId: 'SC002', visit: null, takenTransition: null });
  assert.deepEqual(firstEntrance(legacy, 'CHR001', linearVisits(legacy)), { sceneId: 'SC001', visit: 1, takenTransition: null });

  const v190 = normalizeNarrativeModel({
    manifest: { schemaVersion: '1.9.0', name: 'NoSeq', version: '1.0.0' },
    documents: {
      scenes: {
        scenes: [
          { id: 'SC002', sequence: { prev: 'SC001' }, appearances: [{ character_ref: 'CHR001', presence: ['on_screen'] }] },
          { id: 'SC001', sequence: { next: 'SC002' }, appearances: [{ character_ref: 'CHR001', presence: ['on_screen'] }] },
        ],
      },
    },
    scripts: {},
    primaryLanguage: null,
  });
  assert.deepEqual(v190.sceneOrder, ['SC002', 'SC001']);
});

test('review probes: translated appearance overlays are never lost, mis-moved, or overwritten', () => {
  const composed = {
    manifest: { schemaVersion: '1.8.15', name: 'Overlays', version: '1.0.0' },
    documents: {
      scenes: {
        scenes: [
          { id: 'SC001' },
          { id: 'SC002' },
        ],
      },
      storyworld: {
        characters: [
          {
            id: 'CHR001',
            appearances: [
              { scene: 'SC001', presence: 'on_screen' },
              // Duplicate matching entry in SC002 (ambiguous)
              { scene: 'SC002', presence: 'heard' },
              { scene: 'SC002', presence: 'mentioned' },
            ],
          },
          {
            id: 'CHR002',
            appearances: [
              { scene: 'SC001', presence: 'heard' },
            ],
          },
        ],
      },
    },
    scripts: {
      'pl-PL': {
        script: {
          record_overlays: [
            {
              target_ref: 'CHR001',
              appearances: [
                // Matches uniquely -> moves to SC001
                { scene: 'SC001', note: 'Jedyna notatka.' },
                // Unmatched scene -> stays in CHR001
                { scene: 'SC999', note: 'Nieistniejaca scena.' },
                // Ambiguous (2 entries in SC002) -> stays in CHR001
                { scene: 'SC002', note: 'Dwuznaczna.' },
              ],
            },
            // Two translations naming the same (SC001, CHR002, null) entry -> BOTH stay as written
            {
              target_ref: 'CHR002',
              appearances: [
                { scene: 'SC001', note: 'Pierwsze tlumaczenie.' },
                { scene: 'SC001', note: 'Drugie tlumaczenie.' },
              ],
            },
          ],
        },
      },
    },
    primaryLanguage: 'pl-PL',
  };
  const normalized = normalizeNarrativeModel(composed);
  assert.deepEqual(normalized.documents.scripts['pl-PL']?.script?.record_overlays, [
    {
      target_ref: 'CHR001',
      appearances: [
        { scene: 'SC999', note: 'Nieistniejaca scena.' },
        { scene: 'SC002', note: 'Dwuznaczna.' },
      ],
    },
    {
      target_ref: 'CHR002',
      appearances: [
        { scene: 'SC001', note: 'Pierwsze tlumaczenie.' },
        { scene: 'SC001', note: 'Drugie tlumaczenie.' },
      ],
    },
    {
      target_ref: 'SC001',
      appearances: [{ character_ref: 'CHR001', note: 'Jedyna notatka.' }],
    },
  ]);
});

test('review probes: shared YAML alias objects are detached and input is never mutated', () => {
  const sharedIllustrates = { claims: ['CLM001'] };
  const input = {
    manifest: { schemaVersion: '1.8.15', name: 'Alias', version: '1.0.0' },
    documents: {
      assets: {
        assets: [
          { id: 'A001', illustrates: sharedIllustrates },
          { id: 'A002', illustrates: sharedIllustrates },
        ],
      },
      claims: {
        claims: [
          { id: 'CLM001' },
          { id: 'CLM002', asset_refs: ['A001'] },
        ],
      },
    },
    scripts: {},
    primaryLanguage: null,
  };
  const normalized = normalizeNarrativeModel(input);
  const assets = normalized.documents.assets?.assets;
  assert.notEqual(assets[0].illustrates, assets[1].illustrates);
  assert.deepEqual(assets[0].illustrates.claims, ['CLM001', 'CLM002']);
  assert.deepEqual(assets[1].illustrates.claims, ['CLM001']);
  assert.deepEqual(sharedIllustrates.claims, ['CLM001']);
  assert.deepEqual(input.documents.claims.claims[1].asset_refs, ['A001']);
});

test('review probes: __proto__, constructor and toString identifiers neither throw nor disappear and survive JSON', () => {
  const ids = ['__proto__', 'constructor', 'toString'];
  const composed = {
    manifest: { schemaVersion: '1.8.15', name: 'Proto', version: '1.0.0' },
    documents: {
      scenes: {
        scenes: ids.map((id) => ({ id, duration_seconds: 10 })),
        graph: {
          entry: '__proto__',
          transitions: [
            { id: '__proto__', from: '__proto__', to: 'constructor', kind: 'default' },
            { id: 'constructor', from: 'constructor', to: 'toString', kind: 'default' },
          ],
          paths: ids.map((id) => ({ id, transitions: ['__proto__', 'constructor'] })),
        },
      },
      storyworld: {
        characters: ids.map((id) => ({
          id,
          appearances: [{ scene: id, presence: 'on_screen' }],
        })),
      },
      claims: {
        claims: ids.map((id) => ({ id, evidence_refs: [id], asset_refs: [id] })),
      },
      evidence: {
        evidence: ids.map((id) => ({ id, backs_claims: [id] })),
      },
      assets: {
        assets: ids.map((id) => ({ id, illustrates: { claims: [id], concepts: [id] } })),
      },
      concepts: {
        concepts: ids.map((id) => ({ id, illustrated_by_assets: [id] })),
      },
      variants: {
        variants: ids.map((id) => ({ id, path_ref: id })),
      },
      film: {
        lines: [{ id: 'L1', scene_ref: '__proto__' }],
        shots: ids.map((id) => ({ id, spans: { from_line_ref: 'L1' } })),
      },
    },
    scripts: {},
    primaryLanguage: null,
  };
  const normalized = normalizeNarrativeModel(composed);
  for (const id of ids) {
    assert.equal(Object.hasOwn(normalized.scenes, id), true, `scenes.${id}`);
    assert.equal(Object.hasOwn(normalized.characters, id), true, `characters.${id}`);
    assert.equal(Object.hasOwn(normalized.links.claimsByEvidence, id), true, `claimsByEvidence.${id}`);
    assert.equal(Object.hasOwn(normalized.links.assetsByClaim, id), true, `assetsByClaim.${id}`);
    assert.equal(Object.hasOwn(normalized.links.assetsByConcept, id), true, `assetsByConcept.${id}`);
    assert.equal(Object.hasOwn(normalized.paths, id), true, `paths.${id}`);
    assert.equal(Object.hasOwn(normalized.variants, id), true, `variants.${id}`);
    assert.equal(Object.hasOwn(normalized.shots, id), true, `shots.${id}`);
  }
  assert.deepEqual(JSON.parse(JSON.stringify(normalized)), normalized);
  assert.deepEqual(visitDuration(normalizeNarrativeModel({ manifest: {}, documents: {}, scripts: {}, primaryLanguage: null }), 'toString', null), {
    durationMs: null,
    partial: false,
  });
});
