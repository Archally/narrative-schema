# Narrative Model Builder

Builds a deterministic authored-graph JSON file (`model.json`) from a Narrative model directory or `narrative.yaml` manifest.

For a scenes file with `deck_projection`, the graph includes explicit scene hooks, deck order, trace and picture references, and script addresses at their authored locations. Generated default slides are outside the entity inventory.

## Usage

From the repository root:

```sh
npm run build:model -- examples/public-deck --pretty --output build/model.json
```

Direct invocation:

```sh
node tools/model-builder/cli.mjs <path-to-model-or-manifest> [--output <file>] [--pretty]
node tools/model-builder/cli.mjs <path-to-model-or-manifest> --stats --json
```

## Output

By default the builder writes one compact graph object and a trailing newline to stdout. Use `--output` (or `-o`) to write those bytes to a file and receive a summary on stderr. `--pretty` (or `-p`) indents JSON with two spaces. `--json` on its own produces the same graph as the default. Use `--model` (or `-m`) as an alternative to the positional path.

The serialized graph has this shape. A location names a model-relative file and a path inside its YAML document. Entities are sorted by ID and include all occurrences of their definition. Relations are sorted, deduplicated edges between uniquely defined entities. The occurrence inventory carries duplicate definitions, unresolved and ambiguous references, and resolved references authored outside a source entity. Resolved references without a source entity have a null `sourceId` and are sorted by file, YAML path, target ID and relation type.

```ts
type Plane = 'root' | 'intent' | 'knowledge' | 'orchestration' | 'delivery' | 'assurance';
type Location = { file: string; path: string };
type Counts = Record<string, number>;

interface Entity {
  id: string;
  type: string;
  plane: Plane;
  pointerLabel: string;
  name: string;
  parentId?: string;
  language?: string;
  location: Location;
  occurrences: Location[];
  ambiguous: boolean;
  externalLinks: ExternalLink[];
  data: Record<string, unknown>;
}

interface ExternalLink {
  ownerId: string;
  ownerType: string;
  field: string;
  plane: Plane;
  pointerLabel: string;
  location: Location;
  link: Record<string, unknown>;
}

interface Relation {
  id: string;
  source: string;
  target: string;
  type: string;
  predicate: string;
  plane: Plane;
  location: Location;
  occurrences: Location[];
}

interface Reference {
  sourceId: string | null;
  targetId: string;
  relationType: string;
  field: string;
  plane: Plane;
  pointerLabel: string;
  language?: string;
  location: Location;
}

interface DefinitionOccurrence {
  entityType: string;
  plane: Plane;
  pointerLabel: string;
  location: Location;
}

interface Diagnostic {
  code: string;
  plane: Plane;
  role: string;
  label: string;
  pointerPath: string;
  declaredFile: string | null;
  required: boolean;
  message: string;
  location: Location;
}

interface GraphMetadata {
  name: string | null;
  id: string | null;
  version: string | null;
  schemaVersion: '1.0';
  manifestFile: string;
  totalEntities: number;
  totalRelations: number;
  totalEntityOccurrences: number;
  duplicateIdCount: number;
  unresolvedReferenceCount: number;
  ambiguousReferenceCount: number;
  diagnosticCount: number;
  entityTypeCounts: Counts;
  planeCounts: Counts;
  relationTypeCounts: Counts;
}

interface NarrativeGraph {
  schema: 'narrative';
  schemaVersion: '1.0';
  planes: Plane[];
  entities: Entity[];
  relations: Relation[];
  occurrences: {
    byIdCount: Counts;
    duplicates: { id: string; occurrences: DefinitionOccurrence[] }[];
    unresolvedReferences: Reference[];
    ambiguousReferences: Reference[];
    resolvedReferencesWithoutSource: (Reference & { sourceId: null })[];
  };
  diagnostics: Diagnostic[];
  metadata: GraphMetadata;
}
```

`GraphMetadata.version` is the version declared in the manifest. `schemaVersion` identifies the graph format. The count fields are nonnegative integers. Count maps contain entries for observed keys.

## Statistics

`--stats --json` prints the `GraphMetadata` object directly to stdout, followed by a newline. `--pretty` applies to JSON statistics as well. `--stats` alone prints human-readable counts to stderr and leaves stdout empty. Both statistics modes ignore `--output`.

## Exit codes

| Code | Meaning |
| --- | --- |
| `0` | Graph, statistics or help produced. |
| `2` | Invalid arguments, unreadable or malformed manifest, broken plane pointer, or failure creating the output directory or writing the output file. Read-only slide files must be readable. |

Failures print a diagnostic to stderr and leave stdout empty. Run the validator separately for schema conformance.
