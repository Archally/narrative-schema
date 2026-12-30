# Changelog

## [1.9.0] - 2026-12-30

- **Files and order.** A model discovers documents by filename at its root, in
  reserved plane folders and in declared slices. Split scenes use one explicit
  `linear_scene_order`. Language scripts are named by language.
- **Scene cast and timing.** Scenes own the ordered presence of their characters.
  Scene neighbours come from the order, a path supplies its first-visit scene
  selection, timed segments supply scene length, and spanned shots derive their scene.
- **Sources and pictures.** Claims name their evidence. Assets name the claims and
  concepts they illustrate. Readers can follow all three links in either direction.
- **Translations and decks.** Language overlays can translate mistaken beliefs and
  scene objectives and obstacles. `read_alone` marks a deck for independent reading
  whether it uses a projection or a slide file bound in the manifest.
- **Validation and migration.** Malformed dates, timestamps, source URIs and post
  links are errors. The portable validator accepts a post series with untimed scenes and
  reports `post_series_requires_untimed` when its scenes are timed. See the [migration guide](docs/2026-12-28-narrative-1-9-0-migration.md) to preview a move and validate a copy.

## [1.8.15]

- **Groups, bounded membership and full names.** A character record can mark a collective with
  `is_group: true`, and `character_relations` adds `member_of` and `leads` with optional
  `starts_with_event_ref` and `ends_with_event_ref` bounds (disallowing `shifts_in_scene_ref`
  and `on_transitions` on those kinds). `leads` includes membership for its interval.
  `name_forms[].kind` adds `full` for a character's complete or official name.
- **False beliefs, fact subjects and alleged events.** A story event can record `false_beliefs`
  naming the true `fact_ref`, a nonblank `belief`, and `audience: true`, `character_refs`, or
  both (untold events allow only characters). A story fact can name whom it is about with
  `about_character_refs`. `story_events[].modality` adds `alleged` for unresolved in-story
  reports paired with an actual recounting event via `recounts_events`.
- **Thread roles, scene objective outcomes and answered promises.** `plot_threads[].role`
  accepts `main` or `subplot` across both scenes schema versions without choosing `main_path`.
  `scene_intents` adds `objective_result` (`achieved`, `failed`, `abandoned`, `open`) and
  nonblank external `obstacle`. `dramatic_promises` adds `answer_fact_ref` when
  `expectation` is `answer`.
- **Mid-scene screenplay headings and unnamed voices.** Screenplay blocks add `kind: heading`
  with required `setting` (`place`, `location_ref`, optional `time`) to move places inside a
  scene without creating a new scene or segment. A singular group speech can carry scene-local
  integer `speaker_member >= 1` (localized via `character_wording[].member_cue`), and a speech
  without `speaker_ref`, `speaker_refs` or `line_ref` takes its localized `speaker_cue` in
  each language script without adding a cast member.
- **Validation and route checks.** Static checks in the portable validator and Archally Pro
  enforce group targets, empty or worded headings, missing or conflicting speaker cues, and
  same-event reveal/belief contradictions (`membership_target_not_group`,
  `screenplay_heading_without_content`, `screenplay_heading_has_words`,
  `speaker_member_without_group`, `member_cue_without_group`, `speaker_cue_missing`,
  `speaker_cue_with_cast_speaker`, `speaker_cue_without_speech`, `false_belief_with_reveal`).
  Archally Pro's route checks add `membership_cycle`, `membership_ends_before_it_starts`,
  `membership_stated_twice`, `false_belief_after_knowledge`, and `promise_answer_not_revealed`.
- **Release declaration and examples.** Declare `schemaVersion: 1.8.15` to use these fields.
  Existing models require no migration; the schema updater can advance a valid `1.8.14` model
  by updating its release declaration. See
  [Record false beliefs, groups, thread roles and mid-scene headings](docs/2026-12-28-author-beliefs-groups-threads-and-headings.md)
  and [Migrate to Narrative 1.8.15](docs/2026-12-28-narrative-1-8-15-migration.md) for examples
  in [Harbour Patrol](examples/harbour-patrol/narrative.yaml) and the
  [Harbour Watch exercise](examples/harbour-watch-exercise/README.md).

## [1.8.14]

- **Certainty, basis and supporting evidence.** An author can mark a story event, story fact,
  thematic throughline, character relation, scene objective or character account as stated in
  the work, inferred from it, or assumed by the modeler, and cite declared evidence records
  beside it. An inferred or assumed record requires a nonblank written basis explaining why it
  is recorded that way, and a language script can localize the basis of a story event.
- **Reason for a story shape.** A scenes document or a delivery variant can record a written
  basis explaining why its story shape was chosen.
- **Longer screenplays.** Screenplay block identifiers continue past three digits (`SB1000`
  and above), so a feature-length screenplay fits in one model.
- **Story integrity and evidence checks.** The film semantic profile adds four shared warnings
  for conflicting kinship roles on one character pair, a real event caused by a dreamed or
  imagined event, a character acting in a scene without an applicable appearance there, and an
  unused story fact. Archally Pro's telling-order checks add two informational advisories for
  a story fact revealed twice to the audience on one route and a character asserting a fact
  before learning it, and report when a branching story has more routes than the check could
  follow.
- **Evidence, place containment and teaching checks.** Any evidence record cited by a claim,
  scene, Q&A item, authored slide, audience assumption, script wording or certainty citation
  counts as used in both validation and semantic checks. An event placed in a nested child
  location matches a scene set in its containing location. A concept prerequisite taught in
  the same scene satisfies the check, and an untaught term that enters only through a claim's
  key terms is reported as advice rather than a warning.
- **Release declaration and examples.** Declare `schemaVersion: 1.8.14` to use certainty
  grades, certainty citations, a story shape basis, a localized story-event basis or four-digit
  screenplay block identifiers. Existing models require no migration; the schema updater can
  advance a valid 1.8.13 model by updating its release declaration. See
  [Record certainty and run story checks](docs/2026-12-26-author-certainty-and-checks.md) for
  examples in [Little Red Riding Hood](examples/little-red-riding-hood/narrative.yaml).

## [1.8.13]

- **Theme evidence.** A thematic throughline can name a cause event and a consequence
  event. The consequence must depend on the cause through one or more authored
  `requires_events` links. A branching realization can name a choice transition that
  attributes its consequence event.
- **Story shape.** A scenes document can give the protagonist's fortune a shape. A delivery
  variant can override it for that telling.
- **Optional knowledge files.** The knowledge folder stays required. A story may omit
  the concepts and claims pointers independently. Declared pointers still need readable,
  valid documents, and authored references still need targets.
- Use `schemaVersion: 1.8.13` for these features. The updater can write a validated
  1.8.13 copy by changing the release declaration of a valid 1.8.12 model. See
  [Author theme and shape](docs/2026-12-22-author-theme-and-shape.md) for examples and the
  [validator diagnostics](tools/validator/README.md#story-diagnostics) for the exact codes.

## [1.8.12]

- **Audience participation.** A script interaction can be a collective answer, a quiz, a
  join-in or physical involvement. A quiz states the expected answer, and a collective answer
  may state one. A join-in names how participants join in (chant, sing or clap) and who joins
  in. An interaction with an `INT###` identifier can cause story events told in its scene, and
  a story event can credit the audience as an agent with `audience_agent: true`.
- **Script annotations and sound cues.** A screenplay action can carry a music or sound effect
  cue, and a speech can be marked as sung. Script words for a speech can record the source's
  speaker label and how it was attributed, editorial wording options and a production note. Only
  the block's text is performed. A character can list name forms by language.
- **Anchored interactions.** An interaction can take place after a screenplay block. It takes
  its instruction from a prompt, from a direction at an action block, or from the words of the
  anchored speech in the delivery's language.
- **Joint speech, off-stage presence and doubling.** A speech can name several speakers in
  order. It is one turn with one duration and credits every speaker. A character can be present
  in the story off stage without making an entrance. A delivery variant can assign characters to
  performer tracks, each acting, puppetry or voice.
- **Passage edits.** A delivery variant can omit or replace consecutive blocks of a scene. The
  base screenplay and other deliveries keep the authored blocks, and the script selected by the
  delivery words the replacement blocks.
- **Assessed choices.** A choice in a branching story can be marked expected, acceptable or
  wrong, with feedback that scripts can translate. A delivery variant can hide the assessments.
- A model using these fields must declare `schemaVersion: 1.8.12`. With an older or missing
  declaration, the validator reports `release_feature_unsupported` for each field in strict and
  compatibility modes. Existing models require no migration. The updater can advance a declared
  1.8.10 or 1.8.11 model by changing its release declaration. The
  [stage interactions walkthrough](docs/2026-12-21-narrative-1-8-12-stage-interactions.md)
  shows each change on the stage example and explains what a return to 1.8.11 requires.

## [1.8.11]

- **Stage performance** records the delivery format and the audience's age range. Give the
  youngest or oldest age, or both. The youngest age cannot exceed the oldest.
- **Timing and booking** record the basis of a scene timebox or a delivery variant's duration,
  with room for a note. When a variant overrides a scene's minutes, the new budget drops the
  basis and note from the original timebox.
- **Web page evidence** records a page's title, citation, publisher and URL. Edit its details on
  the evidence record.
- **Typed event dependencies** mark an earlier event as a cause, a necessary condition or a
  motivation. A bare event reference also satisfies a declared prerequisite. The file-order
  advisory applies to runs of bare references.
- The [stage performance walkthrough](docs/2026-12-20-narrative-1-8-11-stage-performance.md)
  shows the booking and evidence fields and how to author a typed dependency. Existing models
  require no migration. The updater can advance a declared 1.8.10 model to 1.8.11 by changing
  its release declaration.

## [1.8.10] - 2026-12-18

- The standalone validator warns about malformed access and variant dates, script generation
  timestamps, call-to-action links, and source identifiers on claims, assets and concepts.
  Each warning names the file and field. These warnings do not change strict or compatibility
  validation exits, and existing models require no migration.

## [1.8.9] - 2026-12-17

- Relationship shifts can name the transitions that enter or leave their scene. The shift appears
  on the matching visit, and an unscoped shift still appears on every visit to its scene.
- An event marked `causal_expectation: prerequisite_expected` needs an authored prerequisite
  in `requires_events`. Existing reference and continuity rules still apply.
- A graph choice can attribute consequences to named story events. Core checks that the choice
  and event can occur on one legal route, including when a scene tells the event before the
  choice. It reports uncertainty when the proof cannot finish or an off-screen event is unplaced.
- `thematic_throughlines` gives each theme a `THM###` identity, a statement and exact choice and
  consequence evidence. Scene, plot thread and claim records can cite those themes.
- Expanded property descriptions for presentation, visual configuration and film IR without
  changing their validation keywords.
- The additions are optional and existing models require no migration. Use 1.8.9 tools for
  opted-in fields. The updater can advance a declared 1.8.8 model by changing only
  `schemaVersion` in `narrative.yaml`.

## [1.8.8]

- Give a character a scene objective, name opposing characters and describe their inner conflict.
- Record viewpoint independently of narration in both scene formats.
- Attribute an assertion, denial or question about a story fact to a character. A scene carries one account per source and fact pair.
- Declare the schema release a model targets as `schemaVersion` in `narrative.yaml`, beside the model's own `version`. The validator warns when the declared release is older than the installed one and reports an error for an unknown or newer release. The schema updater reads the declaration, requires `--from` when it is absent, and writes the new release after a successful update.
- The new scene fields are optional. Existing 1.8.7 models require no migration. Use the 1.8.8 tools to read models that use these fields.
- Explore these fields in [The Garden Plan](examples/storyworld-branching-accounts/2026-12-17-fixture-guide.md).

## [1.8.7]

- Describe fixed scenic elements inside a location. Scenes and story events can reference those elements directly, and delivery scripts can localize their names and descriptions.
- Describe locations nested inside other locations and name physical connections between places independently of story routes.

## [1.8.6]

- Localize reader-facing prose through per-record script overlays, including ending outcome summaries.

## [1.8.5]

- Record story facts, untold events, dreams and imagined events, parent relationships, and characters whose convictions hold steady.
- Give scenes a location, a basis for their tension, and a measured timebox. Record film cards and credits outside scenes.

## [1.8.4]

- Describe character life stages and localize character wording and additional record titles.
- State scene places and times, and reuse a primary screenplay heading across scenes.

## [1.8.3]

- Add character portraits, story-object pictures, moodboards and credited visual references.

## [1.8.2]

- Track dramatic promises, plot threads, character arcs, scene tension, playback timing and scene cover pictures.
- Keep bilingual script and variant wording aligned across the model.

## [1.8.1]

- Describe a character's story role and authoring-language archetype.

## [1.8.0]

- Author model-derived decks with `deck_projection` and `slide_hooks` in `orchestration/scenes.yaml`, `deck_picture` metadata in `knowledge/assets.yaml`, and per-language `on_slide` wording in `delivery/script.<lang>.yaml`. Existing 1.7 decks with `planes.delivery.slides` remain supported. See the [1.8.0 migration and authoring guide](docs/2026-12-08-narrative-1-8-0-migration.md).
- The FSL-1.1-ALv2 schema updater in `tools/schema-update/` previews legacy 1.7 deck conversions and writes fresh, validated 1.8 copies. Run it with `npm run schema:update`.
- The validator checks explicit slide IDs, order, trace labels, and picture assets for model-derived decks. It rejects a model that declares both `deck_projection` and `planes.delivery.slides`.
- The model builder includes `semantic_facts` version 1 and relations for model-derived decks. The semantic checker supports the `auto`, `base`, and `film` profiles, `--lens` to select additional rules, and `--list` to list rules. The film profile checks continuity for character entrances, presence at events, and event prerequisites.
- The [Poland talk](examples/poland-talk/narrative.yaml), [Little Red Riding Hood](examples/little-red-riding-hood/narrative.yaml), and [Lighthouse Fork talk](examples/lighthouse-fork-talk/narrative.yaml) use model-derived decks and keep detached `delivery/slides.yaml` snapshots.

## [1.7.10]

The schema is unchanged. The tools report errors that 1.7.9 accepted, and the renderer protects model files.
A model with one of these errors now fails.

- The Markdown renderer refuses an `--output` path that is one of the model's own files, escapes prose that starts with a Markdown block marker, and ends quietly when its output pipe closes.
- The validator reports an infographic or a screenplay block that names a record the model does not declare, and warns when two screenplay segments share an ID.
- The semantic checker rejects an unknown entity kind in a built snapshot and a scene timebox whose bounds are not numbers, so neither passes `--strict`.
- The model builder keeps a resolved reference whose source is not an entity, with its YAML location.

## [1.7.9]

The schema is unchanged. The standalone validator reports three authoring errors that it accepted in 1.7.8.
A model with one of them now fails validation.

- A story event's `location_ref` must name a location the storyworld declares.
- A story event's location must match the place of the screenplay route it happens on.
- A decision with a `picture_ref` cannot anchor to a segment ID that two screenplay scenes declare.

## [1.7.8]

Each schema revision below is backward-compatible with existing models.
The [migration notes](docs/2026-12-07-narrative-1-7-8-migration.md) show where to add each field and how to check the model.

### Schema revisions

- **1.7.4, screenplay foundation.** Declare a screenplay with `planes.orchestration.screenplay`.
  Record scene `setting`, printed `number`, ordered `blocks` and `title_pages`.
  Name places in storyworld `locations` and supply block text in `script.screenplay`.
  Script titles can name characters and locations.
- **1.7.5, interactive screenplays.** Add screenplay `segments`, `packets` and `record_path_refs`.
  Anchor graph transitions with `from_segment` and `to_segment` and author choice points through `decisions`.
  List named `paths`, select a `main_path` and select a variant's route with `path_ref`.
  Scope closing blocks to choices with `story_transition_refs`.
  Label state values with graph `value_labels` and translate state and ending labels with `script.state_labels` and `script.ending_labels`.
  Script titles can name transitions, paths, packets and segments, and a spoken-text cue of kind `slide` uses `slide_ref`.
- **1.7.6, post series and infographics.** Author one untimed post per scene with intent format `post_series`, variant `posts.channel` and language-specific `script.posts`.
  Declare `planes.knowledge.infographics` and describe the pictures through `infographics` records with `picture_edition`, `scene_refs`, `groups`, `nodes`, `connections`, `renderer` and `theme`.
  Add a shared signature with `mark` and supply language-specific text in `script.infographics`.
  Evidence accepts `kind: first_party_page` and `accessed_on`.
- **1.7.7, route-specific cast and places.** Scope an appearance with `on_transitions`, give a screenplay scene's departing choices their own `route_settings`, and place a story event with `location_ref`.
- **1.7.8, arrival and decision pictures.** Name an arrival picture with `arrival_picture_ref` on a graph transition and a choice-point picture with `picture_ref` on a graph decision.
  A decision can carry a picture and wait for the reader to choose.

### Tools

- The standalone validator checks declared screenplay and infographics files against their schemas.
  It also checks appearance scopes, graph picture asset references and pictured decision anchors.
- The [Markdown renderer](tools/renderer/README.md) runs conformance preflight and writes an outline with audience, goals, scenes, cast and evidence.
  It can include a Mermaid story graph, use delivery-language labels or show a numbered scene list.
- The semantic checker runs conformance preflight before evaluating rules on source models.
  It also accepts built JSON snapshots and can skip preflight when source validation runs separately.
- The model builder includes screenplay and infographic records in its authored graph and can emit JSON statistics.
  The next-ID tool reads the schema's prefix inventory and can suggest a contiguous batch of IDs in JSON.

### Examples with pictures

- [Poland and the core of Europe’s economy](examples/poland-talk/narrative.yaml) includes charts, maps, story maps and cards for an English and Polish talk.
- [Little Red Riding Hood](examples/little-red-riding-hood/narrative.yaml) includes illustrated scenes and cards for two tellings in one storyworld.
- [Lighthouse Fork](examples/storyworld-branching/narrative.yaml) includes pictures for scenes, route-specific arrivals and an open choice.
- [Lighthouse Fork talk](examples/lighthouse-fork-talk/narrative.yaml) includes English and Polish diagrams of the story's choices and endings.

## [1.7.3]

- Extend characters in `knowledge/storyworld.yaml` with optional dramatic profiles: `traits`, `stated_goals`, `hidden_goals`, `stakes`, `flaw`, and `acting_cues`.
- Model typed inter-character relationships in `character_relations` (`CRL###`, kinds such as `opposes`, `depends_on`, `trusts`, `distrusts`, `hides_from`, `allies_with`, `mentors`, `blames`, `reports_to`) with optional `shifts_in_scene_ref` anchoring the resulting state after a scene turn.
- Backward-compatible with existing 1.7 models; all new fields are optional.

## [1.7.2]

- Title each goal in each script's language, so a deck can name the part the goal heads. The validator reports a part whose goal has no title in a deck variant's language.

## [1.7.1]

- Set the deck title and word individual slides in each script's language.
- Title scenes, claims and evidence in deck traces using the same model IDs across languages. The validator reports which trace labels fall back to the authoring language.
- Read each slide's wording language and the resolved trace labels in the presentation IR.

## [1.7.0]

- Position events in story time and record prerequisites separately from the order in which scenes tell them.
- Model story objects and record gains, transfers, uses and losses in events.
- Describe how a character's presence changes within a scene.
- Author an explicitly untimed reading outline without scene timeboxes or variant budgets.

## [1.6.0]

- Model characters and record how each character is present in a scene.
- Record story events in their scenes. In a branching story, name the transitions that tell an event and the state keys those transitions assign.
- Declare which concepts the audience is assumed to know in the narrative intent.
- Explore Lighthouse Ladder, a four-scene example with two characters and two story events.

## [1.5.1]

- The Narrative agent kit helps you model a talk or deck in Claude Code, Codex, and Cursor.
- `next-id` suggests the next available model ID, `model-builder` builds a graph from the model's YAML files, and the semantic checker checks model quality. All three tools are licensed under FSL-1.1-ALv2.

## [1.5.0]

- Narrative is defined by JSON Schema 2020-12 resources in `schema/v1.5/`. These cover intent, knowledge, orchestration, delivery, assurance, and presentation.
- The standalone validator checks model conformance locally. Run `npm run validate:example` to check the included synthetic deck.
- The integrity verifier checks the files in the repository against the release checksums.
