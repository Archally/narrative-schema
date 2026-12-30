# Narrative 1.7.2 migration notes

Use [schema/v1.7](https://github.com/Archally/narrative-schema/tree/v1.7.2/schema/v1.7) to validate Narrative models with their existing document versions, IDs, and references. Every 1.7.1 model stays valid without a change.

In the [script schema](https://github.com/Archally/narrative-schema/blob/v1.7.2/schema/v1.7/delivery/narrative.script.schema.yaml), a `script.record_titles` entry can name a goal, such as `G002`, as its `target_ref`. Give it a short heading in the script's language. A goal states an outcome for the audience, so its title lives only in the scripts, one per language, and the goal itself has no title field.

A deck whose delivered scenes divide into parts uses the title as the subtitle of the part the goal heads. A part is a run of consecutive scenes that each support the same single goal; a deck divides into parts when it has two or more such runs and no goal returns after another. A part whose goal has no entry in the deck's language shows no subtitle, and the validator reports it with `deck_part_missing_title`, once per deck variant and goal. Title the goal in every script whose language a deck variant uses, the authoring language included.

The [presentation IR](https://github.com/Archally/narrative-schema/blob/v1.7.2/schema/v1.7/presentation/narrative.presentation.schema.yaml) records a resolved goal title in `deck.trace_titles` by goal ID, always with `source: script`. A deck trace never shows a goal.
