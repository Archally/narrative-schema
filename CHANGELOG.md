# Changelog

## [1.7.7]

- Write a narrative as a screenplay with the new `orchestration/screenplay.yaml` (`schema/v1.7/orchestration/narrative.screenplay.schema.yaml`): each scene's setting, printed number and ordered blocks (action, speech, parenthetical, transition, decision), plus title pages. Each language's script words the blocks through `script.screenplay`, so one screenplay file serves every language. Name the places of the story in storyworld `locations`.
- Describe an interactive story's choices: divide a long screenplay scene into `segments`, offer a choice after a segment with `from_segment` and enter one with `to_segment`, set what happens when the viewer gives no answer in the story graph's `decisions`, and name routes through the story in `paths` and `main_path`. A screenplay groups a branching story into `packets` and marks the paths to record with `record_path_refs`.
- Give state values readable statements with `value_labels` in the story graph, and translate them and ending labels in each script with `state_labels` and `ending_labels`.
- Deliver one named path of a branching story with a variant's `path_ref`, and place a slide change in a scene's spoken text with a `slide` cue and its `slide_ref`.
- Deliver a narrative as a series of written posts: intent format `post_series`, a variant's `posts` with its `channel`, and each language's post copy in `script.posts`.
- Describe the pictures of a narrative in the new `knowledge/infographics.yaml` (`schema/v1.7/knowledge/narrative.infographics.schema.yaml`): what each infographic shows as groups, nodes and connections, which scenes it illustrates, which renderer draws it and an optional signature `mark`. Each language's script words the pictures in `script.infographics`.
- Record a page on which the party the narrative speaks for describes its own product as evidence with `kind: first_party_page`, and the day a linked source was read with `accessed_on`.
- Scope a character's appearance to an arrival or departure with optional `on_transitions`, so readers can tell which choices bring the character into view.
- Give a screenplay scene's closing passages their own settings with optional `route_settings`, so departing choices can take place in different locations within the same scene.
- Name a story event's place with optional `location_ref`, so readers can locate the action in an outline without a screenplay.
- Existing models need no data migration. Strict readers using earlier schemas reject the new fields. Readers that ignore them lose the screenplay, choice, post, picture, route-specific cast and place details. The standalone validator checks appearance scopes and does not read screenplay or infographics files; check those files against their schemas with a JSON Schema 2020-12 validator. See the [migration notes](docs/2026-12-07-narrative-1-7-7-migration.md).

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
