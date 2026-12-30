# Narrative Semantic Checker

Validates Narrative source and evaluates semantic rules and profiles over its authored graph using the `@archally/semantic-checker` engine and the shared pure evaluator (`evaluate.mjs`).

## Usage

From the repository root:

```sh
npm run check:semantic -- examples/public-deck
npm run check:semantic -- examples/public-deck --strict
npm run check:semantic -- examples/public-deck --profile base
npm run check:semantic -- --list
```

Direct invocation accepts a model directory, a `narrative.yaml` manifest, or a built `model.json`.

```sh
node tools/semantic-checker/cli.mjs <path> [--profile auto|base|film] [--lens <id>...] [--variant <DLV###>] [--language <tag>] [--config|--rules-config <file>] [--skip-preflight] [--strict] [--json]
```

## Profiles and rules

Supported profiles are `auto`, `base`, and `film`, with precedence `explicit --profile > config profile > auto`.

- `base` evaluates the 8 base semantic rules:
  - Declarative YAML rules (`rules/default.rules.yaml`): `orphan-concepts`, `orphan-assets`, `orphan-evidence` (recognizing all citing surfaces, including audience assumptions and certainty citations), `unlinked-qa`, `scene-without-goal-or-claim`.
  - Custom extension rules (`rules/extensions.rules.yaml`): `unused-scene-in-variants`, `asset-substitution-target-type`, `timebox-ordering`.
- `film` adds 9 rules (17 rules loaded together with `base`):
  - **Four shared story-integrity rules (`warn`)** evaluated directly by both the standalone checker and Archally Pro without extra providers: `character_kinship_conflict`, `event_cause_not_real`, `scene_bearer_absent`, and `story_fact_unused`.
  - **Three continuity rules (`warn`)** requiring Archally Pro's `storyworld_continuity` provider and `semantic_facts` version 1 data: `character-entrance-after-need`, `character-absent-from-event`, and `event-before-its-requirement`.
  - **Two Core-only telling-order advice rules (`info`)** requiring Archally Pro's `storyworld_continuity` provider: `fact_revealed_again` (two distinct events reveal the same story fact to the audience on one selected telling or reachable route) and `account_before_knowledge` (a character asserts a story fact on a visit strictly earlier than the visit where that character first learns it). Both are Archally Pro Core-only rules so telling-order route replay stays in one engine. When a branching story exceeds the route search limit, Archally Pro reports partial coverage (`status: incomplete`, `coverage: partial`) at `info` level instead of passing silently.
- `auto` selects `film` when a declared `film`, `storyworld`, or `screenplay` plane is loaded in `semantic_facts` (version 1), and `base` otherwise.
- Repeatable `--lens <id>` requests add to the active profile in canonical catalog order and honor rule severity overrides including `off`, `info`, `warn`, and `error`. In Archally Pro's opt-in `prerequisite-untaught` lens, a prerequisite taught in the same scene satisfies the check, and an untaught concept entering only through a claim's key terms is reported as `info` advice rather than `warn`.
- **Severity and `--strict`:** `warn` and `error` findings fail `--strict`; `info` findings remain advisory even under `--strict`.
- **Provider availability and timing-aware rule counts:** in the standalone checker (where Archally Pro continuity providers are not registered), `auto` mode evaluates all available rules and lists the 5 provider-backed rules in `unavailable_rules` with `coverage.film: "unavailable"`. On a timed `film` model without providers, `rules_loaded` is `17`, `rules_evaluated` is `12` minus disabled rules, and `rules_unavailable` is `5`. On an untimed `film` model without providers, `timebox-ordering` is also unavailable (`timing` unavailable), so `rules_evaluated` is `11` minus disabled rules and `rules_unavailable` is `6`. With Archally Pro providers registered, `0` continuity rules are unavailable (`17` evaluated on timed `film`, `16` on untimed `film`, minus disabled rules). Explicitly requesting `--profile film` or a `--lens` whose provider or facts are unavailable returns exit code `2` with no passing verdict.

Use `--list` to see which rules have providers in this installation. Use `--profile auto` or `--profile base` for standalone checks, and request only lenses marked provider available. The full `film` profile requires Archally Pro.

## Source and snapshot inputs

For a directory or manifest, the checker runs standalone validation with the default installed schema suite. In text mode, it prints the validation report first. If validation fails, the checker returns the validator's exit code and states that semantic rules were not evaluated. Validation warnings are advisory. `--strict` makes semantic rule warnings fail the check.

Use `--skip-preflight` when you validate source separately. The checker still loads the source, checks for blocking file diagnostics, and evaluates the enabled rules.

For a built `model.json`, the checker verifies the Narrative graph format and version, entity and relation fields, occurrence counts, source locations, manifest metadata, blocking file diagnostics, and `semantic_facts.version` when present. Legacy snapshots without `semantic_facts` still evaluate the 8 base rules, report unavailable film coverage in `auto` mode, and exit `2` if `--profile film` or a fact-dependent lens is explicitly requested.

## JSON output

`--json` writes one report to standard output for a check or rule listing. Invalid arguments are reported on standard error.

| `status` | Report fields |
|---|---|
| `checked` | `profile`, `profile_source`, `effective_profile`, `selected_scope`, `facts_version`, `rules_loaded`, `rules_evaluated`, `rules_disabled`, `rules_unavailable`, `rule_ids`, `active_rules`, `skipped_rules`, `unavailable_rules`, `coverage`, `issues`, `counts`, `passed`, `exit_code`, `input_mode`, and `validation` (or `null` in snapshot mode / `--skip-preflight`). |
| `preflight_failed` | `input_mode: "source"`, the standalone `validation` report with findings, `rules_evaluated: false`, `passed: false`, and the validator's `exit_code`. |
| `engine_error` | An `error` object with `name`, optional `code`, and `message`, `passed: false`, and `exit_code: 2`. |
| `listed` | `rules` with default severities, profile membership and `provider_available` when invoked with `--list`. |

## Configuration

The checker looks for `.narrative-lint.yaml` or `.narrative-lint.yml` in the model root or beside the snapshot. Use `--config <path>` (or `--rules-config <path>`) to replace model-local discovery.

```yaml
profile: auto
rules:
  orphan-concepts: error
  unused-scene-in-variants: off
```

Unknown profiles, lenses, rule IDs, or severity values are rejected with exit code `2`.

## Exit codes

- `0` means the check passed. Semantic warnings are advisory unless you use `--strict`.
- `1` means source conformance failed or semantic rules produced failing findings.
- `2` means a usage, configuration, unknown profile/rule/lens, unavailable requested provider or facts, input load, snapshot format, rule pack, or engine error occurred.
