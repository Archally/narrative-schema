import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { comparePopulation } from './coverage.mjs';
import { resolveDefaultSchemaDir } from './cli.mjs';
import { readSuite } from './introspect.mjs';
import { generatedBanner, indexName, renderAtlas } from './render.mjs';

const schemaDir = resolveDefaultSchemaDir(import.meta.dirname);
const metamodel = 'narrative.metamodel.schema.yaml';
const manifest = 'narrative.talk.schema.yaml';

function fieldAt(atlas, file, pointer) {
  const field = atlas.fileRows.get(`schema/${file}`).find(row => row.kind === 'field' && row.pointer === pointer);
  assert.ok(field, `${file}#${pointer}`);
  return field;
}

function copySuite(context) {
  // Put the fixture under the tool so Node resolves the same YAML dependency.
  const fixture = mkdtempSync(join(import.meta.dirname, 'atlas-test-'));
  context.after(() => rmSync(fixture, { recursive: true, force: true }));
  const cliDir = join(fixture, '.shared', 'schema-atlas');
  const schemas = join(fixture, 'v1', 'schema');
  const output = join(fixture, 'docs', 'atlas');
  mkdirSync(cliDir, { recursive: true });
  for (const name of ['cli', 'coverage', 'introspect', 'relations', 'render']) {
    copyFileSync(join(import.meta.dirname, `${name}.mjs`), join(cliDir, `${name}.mjs`));
  }
  cpSync(schemaDir, schemas, { recursive: true });
  const run = mode => {
    const result = spawnSync(process.execPath, [join(cliDir, 'cli.mjs'), mode], {
      encoding: 'utf8', cwd: fixture, timeout: 10_000,
    });
    assert.ifError(result.error);
    assert.equal(result.signal, null);
    return result;
  };
  return { schemas, output, run };
}

test('renders a link to each plane and lists Music cue under reserved identifiers', () => {
  const atlas = readSuite(schemaDir);

  const pages = renderAtlas(atlas);

  const index = pages.get(indexName);
  assert.doesNotMatch(index, /step \d{2}|\.shared\/|previews\/|\binventory\b/i);
  const [active, reserved] = index.split('## Reserved identifiers');
  assert.match(active, /Character \| `CHR`/);
  assert.doesNotMatch(active, /Music cue/);
  assert.match(reserved, /Music cue \| `MU`/);
  assert.match(reserved, /\bAudio cue\b/);
  for (const plane of atlas.planes) {
    const linkedPage = active.match(new RegExp(`\\[${plane.label}\\]\\(([^)]+)\\)`))?.[1];
    assert.ok(pages.has(linkedPage), plane.label);
  }
});

test('preserves local requiredness, conditional records, and forbidden fields', () => {
  const atlas = readSuite(schemaDir);
  const sceneFile = 'orchestration/narrative.scenes.v1.1.schema.yaml';

  const pages = renderAtlas(atlas);

  const documentRequired = file => atlas.fileRows.get(`schema/${file}`).find(row => row.kind === 'document').required;
  assert.equal(documentRequired(manifest), true);
  assert.equal(documentRequired('intent/narrative.intent.schema.yaml'), true);
  assert.equal(documentRequired('orchestration/narrative.scenes.schema.yaml'), true);
  assert.equal(documentRequired('knowledge/narrative.claims.schema.yaml'), false);
  assert.equal(documentRequired('knowledge/narrative.storyworld.schema.yaml'), false);
  assert.equal(fieldAt(atlas, sceneFile, '/$defs/deck_slide_visual/allOf/0/if/properties/kind').required, true);
  const orchestration = [...pages.values()].find(page => page.startsWith(
    `${generatedBanner}\n\n# Narrative Schema Atlas · orchestration`,
  ));
  assert.match(orchestration, /\| `trace_refs` \| .* \| `forbidden` \| Forbidden \|/);
  assert.match(orchestration, /\| `#\/if` \| constraint \| .*\| `timing` \|/);
  assert.match(orchestration, /## narrative-scenes\n/);
  assert.match(orchestration, /## narrative-scenes-v1-1\n/);
});

test('reports local, external, and generated links with descriptions and skips identifier declarations', () => {
  const atlas = readSuite(schemaDir);

  const local = fieldAt(atlas, 'knowledge/narrative.storyworld.schema.yaml', '/$defs/character_relation/properties/shifts_in_scene_ref');
  const external = fieldAt(atlas, metamodel, '/$defs/external_link/properties/entity_id');
  const generated = fieldAt(atlas, 'presentation/narrative.film-ir.schema.yaml', '/$defs/render_address/properties/project');
  // A manifest names the slide file at its top level, or among the files of the delivery plane.
  const slides = atlas.manifestListsFiles ? '/properties/planes/properties/delivery/properties/slides' : '/properties/slides';
  const localFile = fieldAt(atlas, manifest, slides);

  assert.equal(local.linkKind, 'Local link');
  assert.match(local.description, /scene/i);
  assert.equal(external.linkKind, 'External link');
  assert.match(external.description, /linked entity/);
  assert.equal(generated.linkKind, 'Generated back-reference');
  assert.match(generated.description, /render manifest/);
  assert.equal(localFile.linkKind, 'Local link');
  assert.equal(fieldAt(atlas, manifest, '/properties/id').linkKind, undefined);
});

test('reports a population omission when a field is present but its relation role is absent', () => {
  const field = { file: 'schema/sample.schema.yaml', pointer: '/properties/scene', kind: 'field' };
  const relation = { ...field, kind: 'relation' };

  const result = comparePopulation([field], [field, relation]);

  assert.equal(result.covered, 1);
  assert.deepEqual(result.omissions, [relation]);
});

test('rejects stale pages after a schema-only change and passes after regeneration', context => {
  const { schemas, output, run } = copySuite(context);
  const first = run('generate');
  assert.equal(first.status, 0, first.stderr);
  const source = join(schemas, manifest);
  const original = readFileSync(source, 'utf8');
  const page = join(output, '2026-12-21-shared-reference.md');
  const generated = readFileSync(page, 'utf8');
  const needle = 'additionalProperties: false';
  assert.ok(original.includes(needle));
  const changed = original.replace(needle, 'additionalProperties: false\nminProperties: 1');
  assert.notEqual(changed, original);
  writeFileSync(source, changed, 'utf8');

  const stale = run('check');

  assert.equal(stale.status, 1, stale.stderr);
  assert.match(stale.stderr, /stale: 2026-12-21-shared-reference\.md/);
  assert.equal(readFileSync(page, 'utf8'), generated);
  const refreshed = run('generate');
  assert.equal(refreshed.status, 0, refreshed.stderr);
  const current = run('check');
  assert.equal(current.status, 0, current.stderr);
  assert.match(current.stdout, /current \(8 pages\)/);
});

test('reports a missing generated page without creating it in check mode', context => {
  const { output, run } = copySuite(context);
  const initial = run('generate');
  assert.equal(initial.status, 0, initial.stderr);
  const page = join(output, indexName);
  rmSync(page);

  const result = run('check');

  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /missing: 2026-12-21-narrative-schema-atlas\.md/);
  assert.throws(() => readFileSync(page), { code: 'ENOENT' });
});

test('generates and checks atlas pages from explicit --schemas and --out in an installed schema/v1.8 layout', context => {
  const fixture = mkdtempSync(join(import.meta.dirname, 'atlas-installed-'));
  context.after(() => rmSync(fixture, { recursive: true, force: true }));
  const toolDir = join(fixture, 'tools', 'schema-atlas');
  const installedSchemas = join(fixture, 'schema', 'v1.8');
  const installedOut = join(fixture, 'docs', 'atlas');
  mkdirSync(toolDir, { recursive: true });
  for (const name of ['cli', 'coverage', 'introspect', 'relations', 'render']) {
    copyFileSync(join(import.meta.dirname, `${name}.mjs`), join(toolDir, `${name}.mjs`));
  }
  cpSync(schemaDir, installedSchemas, { recursive: true });

  const run = (mode, extra = []) => {
    const result = spawnSync(process.execPath, [join(toolDir, 'cli.mjs'), mode, ...extra], {
      encoding: 'utf8', cwd: fixture, timeout: 10_000,
    });
    assert.ifError(result.error);
    assert.equal(result.signal, null);
    return result;
  };

  const generated = run('generate', ['--schemas', 'schema/v1.8', '--out', 'docs/atlas']);
  assert.equal(generated.status, 0, generated.stderr);
  const indexText = readFileSync(join(installedOut, indexName), 'utf8');
  assert.match(indexText, /\[schema\/v1\.8\]\(\.\.\/\.\.\/schema\/v1\.8\/\)/);
  assert.match(indexText, /npm run atlas\b/);
  assert.match(indexText, /npm run atlas:check\b/);
  assert.doesNotMatch(indexText, /\.\.\/\.\.\/v1\/schema/);

  const current = run('check', ['--schemas', 'schema/v1.8', '--out', 'docs/atlas']);
  assert.equal(current.status, 0, current.stderr);
  assert.match(current.stdout, /current \(8 pages\)/);

  const sharedPage = join(installedOut, '2026-12-21-shared-reference.md');
  writeFileSync(sharedPage, `${readFileSync(sharedPage, 'utf8')}\n<!-- stale -->\n`, 'utf8');
  const stale = run('check', ['--schemas', 'schema/v1.8', '--out', 'docs/atlas']);
  assert.equal(stale.status, 1, stale.stderr);
  assert.match(stale.stderr, /stale: 2026-12-21-shared-reference\.md/);
});
