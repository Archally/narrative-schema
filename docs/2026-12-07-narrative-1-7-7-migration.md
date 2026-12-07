# Narrative 1.7.7 migration notes

Narrative 1.7.7 adds two optional plane files and optional fields in existing files.
Existing models need no data migration. Resource URNs and model document versions stay the same.

## What is new (all optional)

### Screenplays and interactive stories

- **Screenplay file** `orchestration/screenplay.yaml`, named by `planes.orchestration.screenplay`
  in `narrative.yaml`. For each scene it records the setting (place, location and time),
  the printed number and the blocks in print order: `action`, `speech`, `parenthetical`,
  `transition` and `decision`. Optional `title_pages` carry credits and draft details.
  The file holds no prose: each language's script words the blocks in `script.screenplay`.
- **Locations** in `knowledge/storyworld.yaml` (`locations`, `LOC###`) name the places that
  scene settings, route settings and story events refer to.
- **Segments and decisions.** A screenplay scene can be divided into `segments`. In the story
  graph of `orchestration/scenes.yaml` (scenes 1.1), a choice can be offered after a segment
  with `from_segment` and can enter a scene at a segment with `to_segment`. `decisions` state
  the choice taken when the viewer gives no answer, a time limit, or both.
- **Named paths.** `paths` list exact routes through the story and `main_path` selects the
  route a complete reading copy prints first. A variant delivers one path with `path_ref`.
  A screenplay groups a branching story into `packets` and marks the paths to record with
  `record_path_refs`.
- **Readable state.** A graph variable's `value_labels` give statements for its values. A
  script translates them in `state_labels` and translates ending labels in `ending_labels`.
- **Slide cues.** A spoken-text cue of kind `slide` names the slide that appears at that point
  with `slide_ref`.

### Post series and infographics

- **Post series.** Intent format `post_series` delivers a narrative as written posts, one per
  scene, with untimed scenes and no duration. A variant's `posts` names the `channel`, and each
  language's script holds the copy in `script.posts`: hook, body, closing, hashtags and an
  optional call to action.
- **Infographics file** `knowledge/infographics.yaml`, named by `planes.knowledge.infographics`.
  Each infographic (`IG###`) states what it shows as groups, nodes and connections, the scenes
  it illustrates, its picture edition, the renderer that draws it and an optional background
  theme. An optional `mark` is a signature drawn on every infographic. Each language's script
  words the pictures in `script.infographics`.
- **Evidence.** `kind: first_party_page` records a public page on which the party the narrative speaks for
  describes its own product or service (it needs a url and an author), and
  `accessed_on` records the day a linked source was read.

### Route-specific cast and places

- **Appearance `on_transitions`** in `knowledge/storyworld.yaml` names the arrivals or
  departures on which an appearance holds. A character can be heard throughout a scene
  and appear on screen on one choice. The strongest presence that applies to the visit wins.
- **Scene `route_settings`** in `orchestration/screenplay.yaml` associates a setting with
  departing transitions through `story_transition_refs`. The setting supplies the heading
  before the first closing block for that route. Other routes use the scene setting.
- **Story event `location_ref`** in `knowledge/storyworld.yaml` gives the event a place
  even in an outline without a screenplay. When omitted, a story reader uses the
  applicable screenplay location when available.

## Upgrading an existing model

1. Keep the existing model files and their document versions.
2. To adopt a field, add it where you need it. To add a screenplay or infographics, create
   the file and name it in `narrative.yaml`.
3. The standalone validator checks the files it already read in 1.7.3, the new fields in the
   script, variants, intent, evidence, scenes and storyworld files, and the appearance scopes.
   It does not read `orchestration/screenplay.yaml` or `knowledge/infographics.yaml`. Check
   those files against `schema/v1.7/orchestration/narrative.screenplay.schema.yaml` and
   `schema/v1.7/knowledge/narrative.infographics.schema.yaml` with a JSON Schema 2020-12
   validator. References between a screenplay, its scripts and the story graph, route
   settings, and agreement between event and screenplay locations need a screenplay-aware
   validator.
4. Use a reader that supports these fields for models that adopt them. Strict readers
   using earlier versions of the affected schemas reject the new properties. A reader
   that ignores them loses the screenplay, choice, post, picture, route-specific cast and
   place details.
