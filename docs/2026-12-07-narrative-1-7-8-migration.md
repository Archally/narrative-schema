# Narrative 1.7.8 migration notes

Narrative 1.7.8 is **backward-compatible** with existing 1.7.3 models.
Keep your files, manifest pointers and model document versions.
Check your model from the repository root with `node tools/validator/cli.mjs path/to/model --schemas schema/v1.7`.

## What is new (all optional)

### 1.7.4: Screenplay foundation

- To add a screenplay, create `orchestration/screenplay.yaml` and point to it from `planes.orchestration.screenplay` in `narrative.yaml`.
  A screenplay scene can carry a `setting` with place, location and time, a printed `number` and ordered `blocks` for action, speech, parentheticals and transitions.
  Optional `title_pages` carry credits and draft details.
  See the [screenplay schema](https://github.com/Archally/narrative-schema/blob/v1.7.8/schema/v1.7/orchestration/narrative.screenplay.schema.yaml).
- Name places in `locations` in `knowledge/storyworld.yaml`.
  Use `script.screenplay` to word blocks and `script.record_titles` to supply character and location names in each delivery language.
  See the [storyworld schema](https://github.com/Archally/narrative-schema/blob/v1.7.8/schema/v1.7/knowledge/narrative.storyworld.schema.yaml) and [script schema](https://github.com/Archally/narrative-schema/blob/v1.7.8/schema/v1.7/delivery/narrative.script.schema.yaml).

### 1.7.5: Interactive screenplays

- Divide screenplay scenes into `segments`.
  In the story graph, `from_segment` places a transition after a segment, `to_segment` identifies where it enters, and `decisions` can set `no_input_choice` or `time_limit_seconds` at a scene or `after_segment` anchor.
  A screenplay block of kind `decision` marks where choices appear.
  Use `story_transition_refs` on a closing action or transition block to give a choice its own closing passage.
  See the [graph scenes schema](https://github.com/Archally/narrative-schema/blob/v1.7.8/schema/v1.7/orchestration/narrative.scenes.v1.1.schema.yaml) and [screenplay schema](https://github.com/Archally/narrative-schema/blob/v1.7.8/schema/v1.7/orchestration/narrative.screenplay.schema.yaml).
- List routes in `paths`, pick the primary route with `main_path`, and choose a delivery variant's route with `path_ref`.
  Use screenplay `packets` to group routes into reading documents and `record_path_refs` to name which routes are recorded.
  See the [Lighthouse Fork graph](../examples/storyworld-branching/orchestration/scenes.yaml), its [screenplay](../examples/storyworld-branching/orchestration/screenplay.yaml) and the [variants schema](https://github.com/Archally/narrative-schema/blob/v1.7.8/schema/v1.7/delivery/narrative.variants.schema.yaml).
- Supply `value_labels` on graph variables and translate them with `script.state_labels`.
  Use `script.ending_labels` for ending titles and `script.record_titles` for transition, path, packet and segment labels.
  Add a spoken-text cue of kind `slide` with `slide_ref` and its text anchor `at` to place a slide change.
  See the [graph scenes schema](https://github.com/Archally/narrative-schema/blob/v1.7.8/schema/v1.7/orchestration/narrative.scenes.v1.1.schema.yaml) and [script schema](https://github.com/Archally/narrative-schema/blob/v1.7.8/schema/v1.7/delivery/narrative.script.schema.yaml).

### 1.7.6: Post series and infographics

- Set intent format to `post_series` for one written post per scene, with untimed scenes and no duration.
  Give the variant a `posts.channel` and supply the hook, body, closing, hashtags and optional call to action in each language's `script.posts`.
  See the [intent schema](https://github.com/Archally/narrative-schema/blob/v1.7.8/schema/v1.7/intent/narrative.intent.schema.yaml), [variants schema](https://github.com/Archally/narrative-schema/blob/v1.7.8/schema/v1.7/delivery/narrative.variants.schema.yaml) and [script schema](https://github.com/Archally/narrative-schema/blob/v1.7.8/schema/v1.7/delivery/narrative.script.schema.yaml).
- Declare `planes.knowledge.infographics` to load a file such as `knowledge/infographics.yaml`.
  Each infographic records its picture edition and nodes and can name the scenes it illustrates, groups, connections, a renderer and a background theme.
  Use `mark` for a shared signature and `script.infographics` for language-specific titles, alternative text and labels.
  See the [infographics schema](https://github.com/Archally/narrative-schema/blob/v1.7.8/schema/v1.7/knowledge/narrative.infographics.schema.yaml) and [script schema](https://github.com/Archally/narrative-schema/blob/v1.7.8/schema/v1.7/delivery/narrative.script.schema.yaml).
- Use evidence `kind: first_party_page` with a `url` and `author` to cite a party's public description of its own product or service.
  Use `accessed_on` to record when you read a linked source.
  See the [evidence schema](https://github.com/Archally/narrative-schema/blob/v1.7.8/schema/v1.7/knowledge/narrative.evidence.schema.yaml).

### 1.7.7: Route-specific cast and places

- Use appearance `on_transitions` to name the arrivals or departures where a character is present.
  A whole-scene appearance can coexist with a scoped appearance.
  A story event can name its place with `location_ref`.
  See the [storyworld schema](https://github.com/Archally/narrative-schema/blob/v1.7.8/schema/v1.7/knowledge/narrative.storyworld.schema.yaml).
- Use screenplay scene `route_settings` to give departing choices their own place and heading.
  Each entry names departing transitions through `story_transition_refs` and supplies a `setting`.
  Other routes use the scene setting.
  See the [screenplay schema](https://github.com/Archally/narrative-schema/blob/v1.7.8/schema/v1.7/orchestration/narrative.screenplay.schema.yaml).

### 1.7.8: Arrival and decision pictures

- Use `graph.transitions[].arrival_picture_ref` for the picture on entry through a transition.
  Use `graph.decisions[].picture_ref` for the picture at a choice point.
  Each reference must resolve to an asset with a model-local PNG, JPEG or WebP source.
  A decision with only a picture waits for the reader to choose.
  See the [graph scenes schema](https://github.com/Archally/narrative-schema/blob/v1.7.8/schema/v1.7/orchestration/narrative.scenes.v1.1.schema.yaml), the [Lighthouse Fork graph](../examples/storyworld-branching/orchestration/scenes.yaml) and its [assets](../examples/storyworld-branching/knowledge/assets.yaml).

## Upgrading an existing model

1. Run the validator on your existing model before adopting fields.
   Keep the same command after edits to check declared screenplay and infographics files, appearance scopes, and graph picture assets and pictured choice anchors.
   The standalone validator checks the infographic file's schema, and renderer-specific infographic checks belong to the renderer named by the model.
   See the [standalone validator](../tools/validator/README.md) and [infographics schema](https://github.com/Archally/narrative-schema/blob/v1.7.8/schema/v1.7/knowledge/narrative.infographics.schema.yaml).
2. Add only the fields you need.
   Strict validation against older schema revisions rejects new properties.
   To export a model that uses only the 1.7.8 additions for a 1.7.7 reader, remove the two graph picture fields and any decision left with only its anchor, then validate the copy using the target schema.
   A model using additions from several revisions needs the relevant fields removed before validation against 1.7.3.
   See the [graph scenes schema](https://github.com/Archally/narrative-schema/blob/v1.7.8/schema/v1.7/orchestration/narrative.scenes.v1.1.schema.yaml) for the current decision fields and use `--schemas` to select the target schema directory.
3. Try the local tools on the same example.

   ```sh
   node tools/validator/cli.mjs examples/storyworld-branching --schemas schema/v1.7
   node tools/renderer/index.mjs examples/storyworld-branching --language pl-PL --output build/outline.md
   node tools/semantic-checker/cli.mjs examples/storyworld-branching --json
   node tools/model-builder/cli.mjs examples/storyworld-branching --output build/model.json
   node tools/next-id/cli.mjs build/model.json SB --count 2 --json
   ```

   The Markdown outline includes a Mermaid graph when the model declares one.
   Pass `--no-graph` to see a numbered scene list.
   The semantic checker runs the validator before its rules for source models and reports `preflight_failed` in JSON if conformance fails.
   Pass `--skip-preflight` when you validate source separately, or pass the built JSON snapshot to run the rules on that snapshot.
   See the [renderer](../tools/renderer/README.md), [semantic checker](../tools/semantic-checker/README.md), [model builder](../tools/model-builder/README.md) and [next-ID tool](../tools/next-id/README.md).
