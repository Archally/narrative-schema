# Narrative Renderer

Read a Narrative model as one Markdown outline. The outline includes the modeled audience and
goals, authored scene order, scene roles, claims and evidence, and any cast appearances and events
linked to the scenes. If the model defines a story graph, a Mermaid flowchart shows the transitions
between scenes. The outline also names the entry and endings and counts omitted records by type.

## Usage

From the repository root:

```sh
node tools/renderer/index.mjs examples/storyworld-linear
node tools/renderer/index.mjs path/to/narrative.yaml --output build/outline.md
node tools/renderer/index.mjs path/to/model --language pl-PL --no-graph
```

By default, the renderer writes Markdown to stdout and uses labels in the model's authoring
language. `--language <tag>` uses available titles and ending labels from a delivery script with
that language tag. Missing labels keep their authoring-language wording. Section headings are
in English.

The flowchart shows declared connections and flags conditional choices. The outline uses a
numbered scene list when the model has no graph or when you pass `--no-graph`. When a graph exists,
the outline still names its entry and endings with `--no-graph`.

The validator checks conformance before the renderer writes output. Use `--skip-preflight` if
you run validation separately. The input and its declared files must still load. Exit code
`0` means success, help, or a stdout pipe closed by its reader. Exit code `2` means usage,
conformance, load or write failure. The renderer rejects an output destination that would
overwrite the input manifest or a loaded model file.
