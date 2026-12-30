# Narrative tools

Run these commands from the repository root with Node.js 22 or newer and dependencies installed with `npm ci`.

| Command | Purpose |
| --- | --- |
| `npm run validate:example` | Check the included deck model. |
| `npm run validate -- --model path/to/model` | Check the model directory containing `narrative.yaml` against the included schema. |
| `npm run build:model -- examples/public-deck --pretty --output /tmp/public-deck.model.json` | Build a deterministic authored-graph `model.json` snapshot. |
| `npm run next-id -- /tmp/public-deck.model.json CLM` | Suggest the next available ID for a schema-backed prefix from a built `model.json` snapshot. |
| `npm run check:semantic:example` | Run the base semantic rules against the included deck model in strict mode. |
| `npm run check:semantic -- path/to/model` | Run the semantic checker against a model directory, manifest, or built `model.json`. |
| `node tools/renderer/index.mjs examples/storyworld-linear` | Render a Markdown outline (add `--graph` for a Mermaid story graph). |
| `npm run schema:update -- path/to/model --dry-run` | Preview an upgrade from a legacy 1.7 deck or an earlier 1.8 release. |
| `npm run schema:update -- path/to/model --output path/to/updated-model` | Write a validated upgraded copy (from 1.7 or an earlier 1.8 release) in a new directory. |
| `npm run atlas` | Generate the Markdown schema atlas under `docs/atlas/` from `schema/v1.9`. |
| `npm run atlas:check` | Verify that generated atlas pages under `docs/atlas/` match `schema/v1.9`. |
| `npm run doc-snippets` | Validate named YAML model examples in the documentation guides against `schema/v1.9`. |
| `npm run port:verify` | Check the repository files against the release checksums. |
| `npm run release:check` | Check agreement between the package version, schema version, and release files. |

See the [Markdown renderer](renderer/README.md), [schema updater](schema-update/README.md), and [tool licences](LICENSE) for details and terms.
