# Changelog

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
