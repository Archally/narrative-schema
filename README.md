<p>
  <a href="https://narrative.archally.pro">
    <img src="docs/assets/logo.svg" alt="Archally Narrative" width="56" height="56">
  </a>
</p>

# Archally Narrative Schema

Narrative is a YAML format for modeling talks, presentations, films, stage performances, and reading outlines. It connects audience goals, claims and evidence, scenes, and delivery scripts. The [JSON Schema definitions](schema/v1.9/) describe the format.

**Website:** [narrative.archally.pro](https://narrative.archally.pro) · [Archally](https://archally.pro)

## Quickstart

With Node.js 22 or newer, clone the repository and install its dependencies. This release (1.9.0) ships the `v1.9` schema line in `schema/v1.9`. The standalone validator automatically selects the latest installed line. The package also exports the frozen `v1.8` schemas for existing integrations.

```sh
git clone https://github.com/Archally/narrative-schema.git
cd narrative-schema
npm ci
SNAPSHOT_DIR="$(mktemp -d)"
npm run validate:example
npm run build:model -- examples/public-deck --pretty --output "$SNAPSHOT_DIR/model.json"
npm run check:semantic -- "$SNAPSHOT_DIR/model.json" --strict
npm run next-id -- "$SNAPSHOT_DIR/model.json" CLM
```

| Command | What it tells you | Exit codes |
| --- | --- | --- |
| `validate` | Checks schema conformance, declared files, and cross-file references. Legacy slide pointers are checked for readability. | `0` passed, possibly with warnings. `1` validation findings. `2` usage or load failure. |
| `build:model` | Builds the authored graph as JSON. With `--stats`, prints entity, plane, and relation counts to stderr and skips JSON output. | `0` built successfully. `2` usage, load, pointer, or write failure. |
| `check:semantic` | Evaluates enabled semantic rules on the snapshot. Strict mode counts warnings as failures. Use the validator for schema conformance. | `0` rules passed. `1` failing findings. `2` usage or runner failure. |
| `next-id` | Suggests an ID from the authored IDs in the snapshot without reserving it. Rebuild the snapshot after edits. | `0` suggestion printed. `1` ID range exhausted. `2` usage or input failure. |
| `schema:update` | Previews or writes a validated upgraded copy from a legacy 1.7 deck or an earlier 1.8 release. | `0` ready, converted, or already current. `1` blocking content. `2` usage or file failure. |
| `atlas` / `atlas:check` | Generates or verifies the Markdown schema atlas under `docs/atlas/` from `schema/v1.9`. | `0` current or generated. `1` missing, stale, or obsolete pages. `2` usage or read failure. |
| `doc-snippets` | Extracts named YAML examples from guides and validates them with the shipped validator while counting fragments. | `0` all named examples valid. `1` invalid example or path collision. `2` usage or file failure. |

Explore the [worked examples](examples/README.md) and the [format and tools](docs/README.md). See the [1.8.0 migration and authoring guide](docs/2026-12-08-narrative-1-8-0-migration.md) to work with model-derived decks.

[Lighthouse Ladder](examples/storyworld-linear/narrative.yaml) is a four-scene example with two characters and two story events. The [reading outline walkthrough](docs/2026-11-27-author-a-reading-outline.md) uses it to show how to track story time, visible entrances, and who holds an object. See the [1.7 migration notes](docs/2026-11-27-narrative-1-7-migration.md) for compatibility and timing requirements.

[Little Red Riding Hood on stage](docs/2026-12-20-narrative-1-8-11-stage-performance.md)
shows how to record audience ages, booking and timing, cite a web page, and name an event
dependency. The [stage interactions walkthrough](docs/2026-12-21-narrative-1-8-12-stage-interactions.md)
adds audience participation, sound cues, joint speech, performer tracks and passage edits.

[The Paper Boat](examples/story-minimal/narrative.yaml) validates with just intent, storyworld
and scenes. [Author theme and shape](docs/2026-12-22-author-theme-and-shape.md) follows an event pair in Little Red
Riding Hood, shows where to give each telling its shape, and explains the release declaration
and optional knowledge files.

[Record certainty and run story checks](docs/2026-12-26-author-certainty-and-checks.md) shows
how to mark records as `stated`, `inferred`, or `assumed` with a written basis and evidence
citations, explain a telling's story shape in English or Polish, write four-digit screenplay
block IDs (`SB1000` and above), and run the story-integrity checks in the `film` profile.

## Use it with your agent

Open this checkout as your project in Claude Code, Codex, or Cursor. Ask the Narrative modeler for help with a talk or deck and give it the model directory. When working from another project, also give it the path to this checkout.

In Claude Code or Cursor, run `/narrative-check --example` to validate the bundled deck, or replace `--example` with your model directory. In Codex, ask it to follow the [Narrative check procedure](.agents/commands/narrative-check.md) for the same example or directory. <!-- public-docs-scan:allow -->

## Licence

The schema, examples, documentation, agent kit, validator and integrity tools are [Apache-2.0](LICENSE-APACHE). The model builder, next-id allocator, semantic checker, renderer, and schema updater are [FSL-1.1-ALv2](LICENSE-FSL): free for internal use, education, research and professional services, and each version becomes Apache-2.0 two years after release. The [licence map](LICENSE) lists every path. [Contribution terms](CONTRIBUTING.md) apply by path.

Learn more about Narrative and Archally Pro at [narrative.archally.pro](https://narrative.archally.pro).
