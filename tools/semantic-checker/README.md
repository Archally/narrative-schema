# Narrative Semantic Checker

Validates Narrative source and evaluates semantic rules over its authored graph using the `@archally/semantic-checker` engine.

## Usage

From the repository root:

```sh
npm run check:semantic -- examples/public-deck
npm run check:semantic -- examples/public-deck --strict
npm run check:semantic -- --list
```

Direct invocation accepts a model directory, a `narrative.yaml` manifest, or a built `model.json`.

```sh
node tools/semantic-checker/cli.mjs <path> [--config <file>] [--skip-preflight] [--strict] [--json]
```

## Source and snapshot inputs

For a directory or manifest, the checker runs standalone validation with the default installed schema suite. In text mode, it prints the validation report first. If validation fails, the checker returns the validator's exit code and states that semantic rules were not evaluated. Validation warnings are advisory. `--strict` makes semantic rule warnings fail the check.

Use `--skip-preflight` when you validate source separately. The checker still loads the source, checks for blocking file diagnostics, and evaluates the enabled rules.

For a built `model.json`, the checker verifies the Narrative graph format and version, entity and relation fields, occurrence counts, source locations, manifest metadata, and blocking file diagnostics. Its verdict covers the enabled rules on the supplied graph. To establish source conformance or check edits made after the snapshot was built, run the checker on the source directory or manifest.

## JSON output

`--json` writes one report to standard output for a check or rule listing. Invalid arguments are reported on standard error.

| `status` | Report fields |
|---|---|
| `checked` | Semantic `issues`, `counts`, `passed`, and `exit_code`, with `input_mode` set to `source` or `snapshot`. `validation` contains the standalone validator report, or is `null` in snapshot mode or with `--skip-preflight`. |
| `preflight_failed` | `input_mode: "source"`, the standalone `validation` report with findings, `rules_evaluated: false`, `passed: false`, and the validator's `exit_code`. |
| `engine_error` | An `error` object with a name and message, `passed: false`, and `exit_code: 2`. |
| `listed` | Available `rules` when invoked with `--list`. |

## Rules (8 total, all default `warn`)

Declarative YAML rules (`rules/default.rules.yaml`):

- `orphan-concepts`
- `orphan-assets`
- `orphan-evidence`
- `unlinked-qa`
- `scene-without-goal-or-claim`

Custom extension rules (`rules/extensions.rules.yaml`):

- `unused-scene-in-variants`
- `asset-substitution-target-type`
- `timebox-ordering`

## Configuration

The checker looks for `.narrative-lint.yaml` or `.narrative-lint.yml` in the model root or beside the snapshot. Use `--config <path>` to specify a configuration file.

```yaml
rules:
  orphan-concepts: error
  unused-scene-in-variants: off
```

## Exit codes

- `0` means the check passed. Semantic warnings are advisory unless you use `--strict`.
- `1` means source conformance failed or semantic rules produced failing findings.
- `2` means a usage, configuration, input load, snapshot format, rule pack, or engine error occurred.
