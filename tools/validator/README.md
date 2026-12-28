# Narrative Conformance Validator

Standalone, zero-build Apache-2.0 conformance validator for Narrative v1 models.
Depends only on Node 22 built-ins, `ajv`, and `yaml`.

## Usage

```bash
# Validate the worked example
npm run validate:example

# Validate a model directory (positional path or --model)
npm run validate -- path/to/model
node tools/validator/cli.mjs examples/public-deck
node tools/validator/cli.mjs --model examples/public-deck --schemas schema/v1.8

# Emit a structured JSON report
node tools/validator/cli.mjs --model examples/public-deck --json

# Relax schema errors into warnings (cross-schema and graph errors remain fatal)
node tools/validator/cli.mjs --model path/to/model --compat
```

The validator loads the files named by manifest pointers, including files beside
`narrative.yaml`. To place a layer in that directory, use `folder: "."` for its
plane and give the layer a root-relative pointer such as `scenes: scenes.yaml`.
An unread YAML file is reported by its model-relative path as
`unread_model_file` with warning severity. Name the file in the manifest if it
holds model records, or move it outside the model folder. This warning alone
preserves a passing verdict.

## Options

| Flag | Default | Description |
| --- | --- | --- |
| `[PATH]` / `--model`, `-m` | `.narrative/v1` | Narrative model directory (containing `narrative.yaml`) or direct path to `narrative.yaml`. |
| `--schemas`, `-s` | Latest installed schema line | Run `node tools/validator/cli.mjs --help` to see the selected line, or pass a schema version folder such as `schema/v1.8` or a suite directory containing `schema/`. |
| `--compat`, `-c` | `false` | Downgrade ordinary JSON Schema violations to warnings. Missing files and cross-file checks still fail validation. |
| `--json` | `false` | Print the structured `NarrativeValidationReport` JSON to stdout. |
| `--help`, `-h` | `false` | Print CLI usage and exit 0. |

## Enforced Checks

1. **JSON Schema 2020-12** (`Ajv2020`) against native `urn:narrative:*` URNs.
   - Validates screenplay and infographics files declared in the manifest against their respective schemas.
   - `orchestration.scenes` dispatches by own-property presence of `graph`: absent selects `urn:narrative:scenes:1.0.0`, present selects `urn:narrative:scenes:1.1.0` (even for `null`, empty, or malformed `graph` values).
   - Declared schema-bound files must be readable. On legacy models, read-only `delivery.slides` files have no schema binding and are checked for readability.
   - A scenes file with `deck_projection` defines the deck source. Validation checks explicit slide IDs, order, traces, picture assets and paths, and script wording and cues. A simultaneous `delivery.slides` declaration is a source error. Missing picture files and unavailable translations are warnings.
2. **Duplicate IDs and cross-file references**: warns on duplicate entity IDs (`^[A-Z]{1,5}[0-9]{3}$`, plus open-ended `SB` block IDs from `SB1000` on from `schemaVersion: 1.8.14`) and fails on unresolved local references for supported reference fields.
3. **Scene structure**: validates `beat` values against root `structure_framework` and verifies `pays_off` targets exist, differ from self, and appear earlier in `scenes`.
4. **Opt-in branching graph**: when `orchestration.scenes` declares `graph`, enforces `version: "1.1.0"`, unique scene IDs, valid entry/ending/transition references, non-empty endings with unique `scene_id`/`code`, no outgoing transitions from endings, at most one `default` transition per scene without a `when` guard, and declared state variable domains in `when`/`effects` (fatal in both strict and compat modes).
5. **Storyworld and audience assumptions**: resolves character appearance scenes, story event scenes, transitions, required characters, required events, and audience assumed concepts and evidence to their declared entity kinds; rejects duplicate character or story-event IDs, repeated appearance scenes per character, repeated assumed concepts, cyclic event dependencies, `on_transitions` or `recorded_by` without a graph, unknown state keys, transitions that do not touch `occurs_in`, and incomplete `effects` assignments (fatal in both strict and compat modes).
6. **Delivery variants**: rejects duplicate scene selections, overrides targeting unselected scenes, and duration overruns; warns on missing timeboxes or under-filled duration budgets.
7. **Film checks**: active only when `planes.orchestration.film` names a film file (contiguous lines per scene, valid shot line spans, unique language scripts, script word coverage, spoken timing estimates and `max_seconds` limits, anchor-in-span, analogy claim linkage, and single call-to-action per cut).
8. **Picture and external links**: rejects duplicate `media.shows.subjects[].id` per asset and duplicate external entity links on goals, concepts, or characters.
9. **Gap analysis (warnings only)**: reports goals uncovered by any scene, `strong` claims without `evidence_refs`, and evidence records not cited by any record (including claims, scenes, Q&A items, authored slides, audience assumptions, script wording, and certainty citations).

## Stage performance and event prerequisites

The validator reports an error when the minimum audience age exceeds the maximum. A delivery
variant's minutes override supplies the effective scene budget and clears the scene's timing
basis and note. An event marked as expecting a prerequisite needs an authored dependency.
A bare event reference or a typed dependency satisfies that expectation. Typed entries require
a Narrative 1.8.11 or newer model declaration. When the declaration is missing or names an older supported release, the
validator reports `release_feature_unsupported` for the typed entry. The optional file-order
advisory compares runs of bare references.

## Stage interactions, cues, joint speech and passage edits

Interaction kinds `collective_answer`, `quiz`, `join_in` and `physical_involvement`, expected
answers, join-in fields, caused events, block anchors and directions, `audience_agent`, sound
cues, sung speech, name forms, source cue labels, wording options, production notes, joint
speakers, off-stage story presence, performer tracks, passage edits, choice assessments and
`choice_assessments` require a Narrative 1.8.12 model declaration. When the declaration is
missing or names an older release, the validator reports `release_feature_unsupported` for each
field as an error in strict and compatibility modes.

The validator checks these fields across files. Each interaction has one instruction source, and
an anchor belongs to the interaction's scene. A direction sits at an action block, and an
anchor without a prompt or direction names a speech block. Every language version of an
identified interaction agrees on its kind, anchor, caused events and whether it has an expected
answer. Caused events are told in the interaction's scene. A wording option that repeats the
performed text is an error. A character belongs to one performer track per delivery, and the
validator warns when one track's characters may be needed at the same time. For each selected
delivery, the validator applies passage edits to the authored blocks in their original order.
It reports targets that are out of order, discontinuous, overlapping, recursive, in another
scene or segment, or that empty a scene, and replacement identifiers that collide. It also
reports an interaction anchor that an edit removes and deliveries in one sequence group that
play different blocks.

## Story diagnostics

Declare `schemaVersion: 1.8.15` in `narrative.yaml` for current models. Support for
`cause_event_ref`, `story_shape`, and optional `knowledge.concepts` and `knowledge.claims`
starts at 1.8.13. The CLI uses the selected schema
directory and applies release-specific rules from the model declaration. It reports
`schema_version_outdated` for a known older declaration. An unknown declaration reports
`schema_version_unknown` in strict mode and `compat_schema_warning` with `--compat`.
Both point to `/schemaVersion`. Use strict mode to check release support.

| Condition | Code and location | Strict and compatibility results |
| --- | --- | --- |
| Event cause or story shape under an older or missing declaration | `release_feature_unsupported` on each authored field | Error in both modes. |
| Event cause fails to resolve uniquely | `theme_realization_cause_unresolved` on the realization’s `cause_event_ref` | Error in both modes. |
| Consequence fails to resolve uniquely | `theme_realization_event_unresolved` on the realization’s `consequence_event_ref` | Error in both modes. |
| Consequence has no authored dependency path to its event cause | `theme_realization_not_caused` on `consequence_event_ref` | Error in both modes. |
| Choice realization has no branching graph | `theme_realization_requires_graph` on `thematic_throughlines` | Error in both modes. |
| Choice fails to resolve, resolves to a transition of another kind, or has no attribution to that consequence | `theme_realization_choice_unresolved` or `theme_realization_requires_choice` on `choice_transition_ref`, or `theme_realization_not_attributed` on `consequence_event_ref` | Error in both modes. |
| Scene, plot thread or claim refers to an unresolved theme | `theme_ref_unresolved` on the item in `theme_refs` | Error in both modes. |
| Realization has both causes, lacks a cause or consequence, or contains an invalid event reference | `schema_violation` in the storyworld document | Error in both modes for a 1.8.13 declaration. |
| Unsupported shape value | `schema_violation` at `/story_shape` or `/variants/<index>/story_shape` | Error in both modes for a 1.8.13 declaration. |
| Omitted concepts or claims pointer under an older or missing declaration | `missing_required_pointer` at `planes.knowledge.concepts` or `planes.knowledge.claims` | Error in strict mode. Compatibility reports `compat_schema_warning`. |
| Declared knowledge file is missing | `missing_model_file` at the manifest pointer | Exit 1 in both modes. |
| Declared knowledge file is unreadable or malformed YAML | `plane_read_error` or `plane_parse_error` | Load error, exit 2 in both modes. |
| Empty, whitespace-only or non-string concepts or claims pointer at 1.8.13 | `invalid_pointer` at the manifest pointer, with `schema_violation` at the JSON Pointer when it violates the manifest schema. An explicit YAML null reports `schema_violation`. | Error in both modes. |

Omitting concepts or claims at 1.8.13 or newer adds no finding by itself. A declared document still
gets schema checks. A link to an absent concept or claim reports `missing_reference` at the
referring field in both modes. Ordinary document
schema violations become `compat_schema_warning` in compatibility mode.

## Certainty, shape basis and longer screenplays (1.8.14)

Declare `schemaVersion: 1.8.14` in `narrative.yaml` to use `certainty`, `basis` (on story events,
story facts, thematic throughlines, scene objectives, and character accounts), `evidence`
citations on those six record kinds (including character relations), `story_shape_basis`,
localized story-event `basis` in delivery script `record_overlays`, or screenplay block IDs from
`SB1000` onward.

- Under `<= 1.8.13` or an absent `schemaVersion`, each 1.8.14 field or four-digit `SB` block ID
  reports `release_feature_unsupported` as an error in both strict and compatibility modes.
- Under `1.8.14`, omitting `basis` or supplying whitespace-only `basis` when `certainty` is
  `inferred` or `assumed`, supplying `story_shape_basis` without `story_shape`, or supplying an
  invalid `certainty` or `evidence` shape remains a fatal schema error in both strict and
  compatibility modes. Ungraded legacy character relations without `certainty` keep their
  existing `basis` rules.
- Every `E###` identifier listed in `evidence` on those six record kinds must resolve to a
  declared evidence record (`missing_reference` or wrong-kind target error in both modes).
- Evidence cited by an audience assumption, certainty citation, Q&A item, scene, script wording,
  or authored slide satisfies `gap_unreferenced_evidence`.
- An event whose `location_ref` is a nested child location (via `part_of_location_ref`) inside
  its scene's effective location matches cleanly without raising
  `storyworld_event_location_mismatch`.

## False beliefs, groups, thread roles and unnamed voices (1.8.15)

Declare `schemaVersion: 1.8.15` in `narrative.yaml` to use `false_beliefs`, `is_group` with the
relation kinds `member_of` and `leads`, `about_character_refs`, name forms of kind `full`,
`modality: alleged`, a `role` on a plot thread, `answer_fact_ref` on a promise, `obstacle` and
`objective_result` on a scene objective, `heading` blocks, or a speech with a `speaker_cue` and no
speaker.

- Under `<= 1.8.14` or an absent `schemaVersion`, each of these fields and values reports
  `release_feature_unsupported` as an error in both strict and compatibility modes.
- A relation of kind `member_of` or `leads` points to a character marked `is_group: true`
  (`membership_target_not_group`). A
  `speaker_member` needs a group as its speaker, and a `member_cue` needs a group
  (`speaker_member_without_group`, `member_cue_without_group`).
- A speech that names no speaker needs a cue in each script of its telling
  (`speaker_cue_missing`). A cue beside a cast speaker, or on a block that is no speech, reports
  `speaker_cue_with_cast_speaker` or `speaker_cue_without_speech`.
- One event cannot both teach a fact to somebody and leave the same person with a false belief
  about it (`false_belief_with_reveal`).
- A parenthetical stands directly before its speech. A `heading` between them reports
  `screenplay_parenthetical_without_speech`.

## Format Validation Policy

The validator uses Ajv draft 2020-12 for structural validation. The selected schema suite determines format checking.

- Suites 1.8.10 through 1.8.15 check supplied strings declared as `date`, `date-time` or `uri`. Script timestamps require `T` and an explicit offset or `Z`. Post call-to-action destinations require an absolute HTTP(S) URL with a valid authority.
- A malformed string produces a `schema_format_warning` with its file and JSON Pointer. Strict and compat modes both treat these findings as warnings. Omitted values remain quiet, and structural type errors keep their usual severity for the selected mode.
- Earlier schema suites treat date, date-time and URI formats as annotations.

## Exit Codes

| Code | Meaning |
| --- | --- |
| `0` | Passed (gap warnings or info lines may be present; in `--compat` mode, schema warnings alone still exit `0`). |
| `1` | Validation failed (schema errors in strict mode, or missing declared files and cross-file errors in either mode). |
| `2` | Runner or usage error (invalid CLI flags, missing model path or `narrative.yaml`, unreadable manifest or declared file, invalid YAML in manifest or schema-bound plane file, or unavailable/invalid schema directory). |

## Module Layout

| Path | Responsibility |
| --- | --- |
| `cli.mjs` | Executable CLI entry point (`narrative-validate`). |
| `index.mjs` | Programmatic exports, CLI argument parser, default schema discovery, text report formatter. |
| `core/reader.mjs` | Manifest and plane pointer reader plus presence-dispatched `resolveScenesSchemaUrn`. |
| `core/native-schema.mjs` | Ajv2020 schema registry loader for native `$id` URNs and flexible schema directory resolution. |
| `core/feature-release.mjs` | Release gate for thread roles, groups, false beliefs, headings inside a scene, unnamed voices and promise answers. |
| `core/format-warnings.mjs` | Release-specific format checks and advisory findings. |
| `core/source-status.mjs` | Separates exit-2 load failures from exit-1 validation findings. |
| `core/occurrences.mjs` | Pure entity, reference, duplicate, and external-link occurrence extractor. |
| `core/stage-annotations.mjs` | Release gate and local checks for stage interactions, annotations, cues and performer tracks. |
| `core/stage-links.mjs` | Typed stage links between interactions, anchors, events, characters and cues. |
| `core/stage-block-edits.mjs` | Passage edit spans and the effective block order of a selected delivery. |
| `core/stage-performance.mjs` | Selected visits, joint turns, presence and performer-track overlap. |
| `core/baseline.mjs` | Schema, cross-reference, structure, branching-graph, variant, film, picture, link, and gap checks. |
| `validator.test.mjs` | Self-contained conformance test suite (`node --test tools/validator/validator.test.mjs`). |
