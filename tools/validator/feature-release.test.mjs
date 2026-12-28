// SPDX-License-Identifier: Apache-2.0
// @ts-check
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import {
  FEATURE_RELEASE, FEATURE_USES, SCREENPLAY_FILE, SCRIPT_FILE, SEMANTIC_CASES, VALID_CONTROLS,
  WRONG_USES, ferryModel, removeFeatures,
} from './feature-release.cases.mjs';
import { NARRATIVE_DISK_SUITE_RELEASES, releaseAtLeast } from './core/suite-releases.mjs';
import { resolveDefaultSchemasDir, validateNarrative } from './index.mjs';

const SCHEMAS_DIR = resolveDefaultSchemasDir(path.dirname(fileURLToPath(import.meta.url)));
const MODES = /** @type {const} */ (['strict', 'compat']);
const olderReleases = NARRATIVE_DISK_SUITE_RELEASES.filter((release) => !releaseAtLeast(release, FEATURE_RELEASE));
const lastOlder = olderReleases.at(-1);

/** @param {import('./feature-release.cases.mjs').ModelFiles} files @param {'strict' | 'compat'} mode */
function validate(files, mode) {
  const modelPath = fs.mkdtempSync(path.join(os.tmpdir(), 'narrative-feature-release-'));
  try {
    for (const [file, document] of Object.entries(files)) {
      const target = path.join(modelPath, file);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, YAML.stringify(document));
    }
    return validateNarrative({ modelPath, schemasPath: SCHEMAS_DIR, compat: mode === 'compat' });
  } finally {
    fs.rmSync(modelPath, { recursive: true, force: true });
  }
}

/** @param {ReturnType<typeof validate>} report */
const errors = (report) => report.findings.filter(({ severity }) => severity === 'error');
/** @param {{ file: string, path: string }} place */
const placeOf = ({ file, path: pointer }) => `${file}${pointer}`;

for (const mode of MODES) {
  test(`accepts a story that uses every field of the release in ${mode} mode`, () => {
    const report = validate(ferryModel(), mode);
    assert.deepEqual(errors(report), []);
    assert.equal(report.exit_code, 0);
  });

  test(`refuses every field on the previous release and names it in ${mode} mode`, () => {
    const report = validate(ferryModel(lastOlder), mode);
    const refused = report.findings.filter(({ code }) => code === 'release_feature_unsupported');
    assert.equal(report.exit_code, 1);
    assert.deepEqual(refused.map(placeOf).sort(), FEATURE_USES.map(placeOf).sort());
    for (const finding of refused) {
      assert.equal(finding.severity, 'error');
      assert.ok(finding.message.endsWith(
        `requires schemaVersion ${FEATURE_RELEASE} or newer (declared schemaVersion '${lastOlder}').`,
      ), finding.message);
    }
  });

  test(`refuses every field in a model without a pin in ${mode} mode`, () => {
    const report = validate(ferryModel(null), mode);
    const refused = new Map(report.findings
      .filter(({ code, message }) => code === 'release_feature_unsupported' && message.includes(FEATURE_RELEASE))
      .map((finding) => [placeOf(finding), finding]));
    assert.equal(report.exit_code, 1);
    assert.deepEqual([...refused.keys()].sort(), FEATURE_USES.map(placeOf).sort());
    for (const use of FEATURE_USES) {
      const finding = refused.get(placeOf(use));
      assert.equal(finding?.severity, mode === 'compat' && 'speech' in use ? 'warning' : 'error', placeOf(use));
      assert.match(finding?.message ?? '', /\(missing schemaVersion\)\.$/u);
    }
  });

  test(`keeps a story without the new fields valid on the previous release in ${mode} mode`, () => {
    const files = ferryModel(lastOlder);
    removeFeatures(files);
    assert.deepEqual(errors(validate(files, mode)), []);
  });

  for (const { name, file, path: pointer, change } of WRONG_USES) {
    test(`refuses ${name} in ${mode} mode`, () => {
      const files = ferryModel();
      change(files);
      const report = validate(files, mode);
      assert.equal(report.exit_code, 1);
      assert.ok(errors(report).some((finding) => (
        finding.code === 'schema_violation' && finding.file === file && finding.path === pointer
      )), JSON.stringify(report.findings, null, 2));
    });
  }
}

test('reports a speech without a speaker as the release of the model does in compat mode', () => {
  for (const release of [null, ...olderReleases]) {
    const files = ferryModel(release);
    removeFeatures(files);
    const speeches = files[SCREENPLAY_FILE].scenes[1].blocks;
    speeches.pop();
    files[SCRIPT_FILE].script.screenplay.splice(4, 1);
    delete speeches[1].speaker_ref;
    const strict = validate(files, 'strict');
    const compat = validate(files, 'compat');
    assert.equal(strict.exit_code, 1, `strict ${release}`);
    assert.equal(compat.exit_code, release !== null && releaseAtLeast(release, '1.8.12') ? 1 : 0, `compat ${release}`);
  }
});

for (const mode of MODES) {
  for (const { name, code, severity, file, path: pointer, change } of SEMANTIC_CASES) {
    test(`reports ${code} (${severity}) for ${name} in ${mode} mode`, () => {
      const files = ferryModel();
      change(files);
      const report = validate(files, mode);
      assert.equal(report.exit_code, severity === 'error' ? 1 : 0, JSON.stringify(report.findings, null, 2));
      assert.ok(report.findings.some((finding) => (
        finding.code === code
        && finding.severity === severity
        && finding.file === file
        && finding.path === pointer
      )), JSON.stringify(report.findings, null, 2));
      if (code === 'block_edit_empties_scene') {
        assert.match(report.findings.find((finding) => finding.code === code)?.message ?? '',
          /retain played content/iu);
      }
    });
  }

  for (const { name, change } of VALID_CONTROLS) {
    test(`accepts valid control (${name}) in ${mode} mode`, () => {
      const files = ferryModel();
      change(files);
      const report = validate(files, mode);
      assert.deepEqual(errors(report), [], JSON.stringify(report.findings, null, 2));
      assert.equal(report.exit_code, 0);
      assert.equal(
        report.findings.filter(({ code }) => code === 'fact_listed_twice' || code === 'membership_ends_before_it_starts').length,
        0,
        JSON.stringify(report.findings, null, 2),
      );
    });
  }
}
