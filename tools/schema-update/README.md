# Narrative Schema Update

Upgrade a Narrative model from the 1.7 line or a supported 1.8 release. The updater applies each successive migration through the installed schema release.

Declare the input suite as `schemaVersion` in `narrative.yaml`, for example `schemaVersion: 1.8.7`. Supply `--from <release>` when the declaration is absent. Use `--from 1.7` for the legacy 1.7 line. If you supply both, they must agree. The `version` in `narrative.yaml` describes the manifest document and is independent of the suite release.

## Usage

```sh
npm run schema:update -- <model-root> [--from <release>] --dry-run
npm run schema:update -- <model-root> [--from <release>] --dry-run --json
npm run schema:update -- <model-root> [--from <release>] --output <new-root>
```

The direct entry point accepts the same arguments.

```sh
node tools/schema-update/cli.mjs <model-root> [--from <release>] --dry-run [--json]
node tools/schema-update/cli.mjs <model-root> [--from <release>] --output <new-root> [--json]
node tools/schema-update/cli.mjs --help
```

## Preview and apply

Preview lists each release link and the proposed changes, then validates the result in a temporary copy. Each legacy slide must identify a unique hook in its owning scene. Unsupported content and ambiguous bindings produce diagnostics with the file and field. Fix those fields to convert the deck, or continue using the legacy model.

Apply validates against the installed current suite before publishing the updated model to a fresh directory under an existing parent. The source and destination must be separate trees. Use regular files and directories reached without symbolic links. Keep the source as your original. When converting a 1.7 deck, the updater moves deck structure to scene hooks, uses delivery scripts for slide wording and binds pictures through the asset catalog. The updated copy retains the original slide file byte for byte and removes the manifest pointer to it.

A declared 1.8.10, 1.8.11, 1.8.12, 1.8.13 or 1.8.14 model can move to 1.8.15 with a release declaration change alone.
Choose `--dry-run` to see the proposed change. Declare 1.8.15 when you use false beliefs, groups of
characters, thread roles, alleged events, headings inside a scene or a speech by an unnamed voice.
Declare 1.8.14 or later when you use certainty grades, certainty citations, `story_shape_basis`, localized story-event `basis` in script overlays, or
screenplay block identifiers from `SB1000` onward. Declare 1.8.13 or later when you use
`cause_event_ref` or `story_shape`, or when you leave out the concepts or claims document. Stage
interactions, cues, joint speech, performer tracks, passage edits and choice assessments need
1.8.12 or later.

The updater only moves a model forward. A return to an older release is a manual edit of a copy.
The [1.8.12 walkthrough](../../docs/2026-12-21-narrative-1-8-12-stage-interactions.md) lists what
1.8.11 cannot express and why a passage cut must become authored scenes.

Document versions and slide identities carry over. The updater retains delivery selections and notes, existing asset records, picture templates, and picture words files. Each additive link updates the release declaration alone. A valid model already on the current release succeeds without creating an output copy.

## Reports

The default report is text. With `--json`, stdout contains one object with the migration description, source and target releases, ordered links and their changed or created files, mode, outcome, relative file paths, counts, and issues. Counts cover slides, added and total asset records, and added script entries. Paths identify changed or created files and the retained snapshot. Each issue includes `file`, `path`, and `message`.

| Exit code | Meaning |
| --- | --- |
| `0` | Preview is ready, the validated copy was published, or the model already uses the current release. |
| `1` | Conversion or validation found blocking content. |
| `2` | Invalid arguments, unsafe paths, or an input/output failure. |

Licence: FSL-1.1-Apache-2.0
