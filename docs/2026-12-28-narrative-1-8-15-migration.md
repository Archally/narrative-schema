# Migrate to Narrative 1.8.15

Upgrading an existing Narrative model to `1.8.15` is optional. Every model valid under `1.8.14` or earlier keeps its schema pin and its validation verdict without changes.

## When to upgrade

Declare `schemaVersion: "1.8.15"` in `narrative.yaml` only when you want to use one or more `1.8.15` fields:

- `plot_threads[].role`, `dramatic_promises[].answer_fact_ref`, `scene_intents[].objective_result`, or `scene_intents[].obstacle` in `orchestration/scenes.yaml`,
- `characters[].is_group`, `characters[].name_forms[].kind: full`, `character_relations[].kind` (`member_of`, `leads`) with `starts_with_event_ref` / `ends_with_event_ref`, `story_facts[].about_character_refs`, `story_events[].false_beliefs`, or `story_events[].modality: alleged` in `knowledge/storyworld.yaml`,
- `kind: heading` with `setting`, `speaker_member`, or a castless speech block in `orchestration/screenplay.yaml`,
- `character_wording[].member_cue` or `script.screenplay[].speaker_cue` in `delivery/script.<lang>.yaml`.

## How to update the pin

To advance a valid `1.8.14` model to `1.8.15`, preview the update and write a validated copy with the schema updater:

```sh
npm run schema:update -- <model-root> --dry-run
npm run schema:update -- <model-root> --output <new-root>
```

You can also change `schemaVersion` directly in `narrative.yaml` to `"1.8.15"` and verify the result:

```sh
npm run validate -- --model <model-root>
npm run check:semantic -- <model-root> --strict
```

## What older pins and older validators answer

- **Older or missing pin with the current validator.** Using any `1.8.15` field under a pin older than `1.8.15` (or with no `schemaVersion`) reports `release_feature_unsupported` in strict mode. In `--compat` mode, those checks remain errors except for a castless speech block on pins before `1.8.12` (where compatibility mode already tolerated a speech without a speaker), which stays a warning.
- **Older installed validator.** A validator installed from `1.8.14` or earlier does not know release `1.8.15` and rejects both the `1.8.15` pin and any `1.8.15` fields. Upgrade the validator before validating a `1.8.15` model.

## Formats that stay valid

Narrative `1.8.15` is additive and keeps every existing format valid:

- both scenes schema versions (`1.0.0` linear and `1.1.0` branching),
- timed models (`duration_minutes` + `timebox.target`) and untimed outlines (`timing: untimed`),
- talks, model-derived decks, legacy `planes.delivery.slides` decks, films, stage performances, and post series with infographics,
- single-speaker (`speaker_ref`), joint-speaker (`speaker_refs`), and film-line (`line_ref`) speech blocks,
- `dreamed` and `imagined` story events and their existing reveal behaviour.

See [Record false beliefs, groups, thread roles and mid-scene headings](2026-12-28-author-beliefs-groups-threads-and-headings.md) for worked examples in [Harbour Patrol](../examples/harbour-patrol/narrative.yaml).
