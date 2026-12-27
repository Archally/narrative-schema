# Narrative Next ID

Suggests the next available identifier for a schema-backed Narrative entity prefix from a built `model.json` snapshot. Fixed-width prefixes use three digits (`001`-`999`); open-ended prefixes (`SB`) use three digits up to `999` and continue at `1000` and on.

## Usage

First build `model.json`, then query the next ID:

```sh
npm run build:model -- examples/public-deck --output build/model.json
npm run next-id -- build/model.json CLM
```

Direct invocation:

```sh
node tools/next-id/cli.mjs <model.json> <PREFIX> [--metamodel PATH] [--count N] [--json]
node tools/next-id/cli.mjs --list [--metamodel PATH]
```

## Snapshot semantics

Each call is read-only and starts at `max + 1` (or `001` when unused) for the requested prefix in the snapshot's authored `entities` array. The range is model-wide and unnamespaced. References leave occupancy unchanged, and gaps stay unused. The default prints one suggestion followed by a newline. Use `--count N` with a positive safe integer to request a contiguous batch (through at most `999` for three-digit prefixes, or open-ended past `999` for `SB`), with one ID per line. A batch that exceeds the available range yields no suggestions.

For a derived deck, `SL` occupancy comes from the explicit slide hooks in the snapshot. A generated default slide leaves occupancy unchanged.

Because the command reads a static snapshot without locking, concurrent edits require rebuilding `model.json` before requesting another ID.

## JSON output

`--json` writes one JSON object followed by a newline to stdout. For example, a snapshot with three entities and two distinct claim IDs ending at `CLM002` yields this result for `CLM --count 2 --json`.

```json
{"prefix":"CLM","ids":["CLM003","CLM004"],"width":3,"occupiedCount":2,"scope":null,"entitiesScanned":3}
```

| Field | Type and meaning |
| --- | --- |
| `prefix` | String. The requested schema-backed prefix. |
| `id` | String. The suggestion for a single ID, including `--count 1`. |
| `ids` | Array of strings. The suggestions in numeric order when the count exceeds one. |
| `width` | Integer. The minimum zero-padded suffix width, always `3`. |
| `occupiedCount` | Integer. The count of distinct authored IDs matching this prefix's ID format. Repeated definitions count once. |
| `scope` | `null`. The request covers the whole supplied snapshot. |
| `entitiesScanned` | Integer. The length of the snapshot's `entities` array, across all prefixes. |

`--list` prints a tab-separated inventory of prefix, entity kind and schema path. Use `--metamodel` (or `-s`) to select a prefix inventory. The tool detects the installed metamodel by default.

## Exit codes

| Code | Meaning |
| --- | --- |
| `0` | Suggestions, prefix inventory or help printed to stdout. |
| `1` | The requested number of IDs exceeds the remaining range. |
| `2` | Invalid arguments, unknown or reserved prefix, or unreadable or malformed snapshot or metamodel. |

Failures print a diagnostic to stderr and leave stdout empty.
