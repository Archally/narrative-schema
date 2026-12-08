# Narrative Schema Update

Convert a Narrative 1.7 legacy deck to a model-derived deck in 1.8. The updater moves the deck structure into the scene hooks, uses the declared delivery scripts for slide words, and binds pictures through the asset catalog.

## Usage

```sh
npm run schema:update -- <model-root> --dry-run
npm run schema:update -- <model-root> --dry-run --json
npm run schema:update -- <model-root> --output <new-root>
```

The direct entry point accepts the same arguments.

```sh
node tools/schema-update/cli.mjs <model-root> --dry-run [--json]
node tools/schema-update/cli.mjs <model-root> --output <new-root> [--json]
node tools/schema-update/cli.mjs --help
```

## Preview and apply

Preview reads the model and lists the proposed file changes. Each legacy slide must identify a unique hook in its owning scene. Unsupported content and ambiguous bindings produce diagnostics with the file and field. Fix those fields to convert the deck, or continue using the legacy model.

Apply copies the model to a fresh directory under an existing parent and validates it before publishing. The source and destination must be separate trees. Use regular files and directories reached without symbolic links. Keep the source as your original. The updated copy also retains the old slide file at its original relative path, byte for byte, and removes the manifest pointer to it.

Document versions and slide identities carry over. The updater retains delivery selections and notes, existing asset records, picture templates, and picture words files. Apply to a model that already uses a derived deck, or to a model with no legacy deck, succeeds without creating a copy.

## Reports

The default report is text. With `--json`, stdout contains one object with the migration description, mode, outcome, relative file paths, counts, and issues. Counts cover slides, added and total asset records, and added script entries. Paths identify changed or created files and the retained snapshot. Each issue includes `file`, `path`, and `message`.

| Exit code | Meaning |
| --- | --- |
| `0` | Preview is ready, the validated copy was published, or the model needs no conversion. |
| `1` | Conversion or validation found blocking content. |
| `2` | Invalid arguments, unsafe paths, or an input/output failure. |

Licence: FSL-1.1-Apache-2.0
