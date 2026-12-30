# Narrative 1.7.1 migration notes

Use [schema/v1.7](https://github.com/Archally/narrative-schema/tree/v1.7.1/schema/v1.7) to validate Narrative models with their existing document versions, IDs, and references. Keep one wording entry per text ID in each script's `on_screen` list.

Set the script's `voice.language` to the language you want to write in. In the [script schema](https://github.com/Archally/narrative-schema/blob/v1.7.1/schema/v1.7/delivery/narrative.script.schema.yaml), `script.title` supplies the deck title and `script.on_slide` supplies complete slide wording. Each entry has a `title` and optional `bullets`. Use `slide_ref` for a suggested slide or `scene_ref` for the default slide of a scene that declares no suggested slides. Omit `bullets` for a slide with no points.

A slide with no script entry uses wording from the scenes file in the authoring language set by `intent.constraints.language`. The validator reports which selected suggested slides lack wording when a deck variant uses another language. If a scene addressed by `scene_ref` declares suggested slides, the validator lists the slide IDs to use in the script.

Use `script.record_titles` to label a scene, claim or evidence record in the deck trace. Give each entry a `target_ref` such as `SC003`, `CLM001` or `E001` and a nonblank `title` in the script's language. Use each target once per script. The deck uses the matching script title when available, then the model label in the authoring language, then the ID by itself. The validator reports missing localized labels on the traces a deck variant displays.

The [presentation IR](https://github.com/Archally/narrative-schema/blob/v1.7.1/schema/v1.7/presentation/narrative.presentation.schema.yaml) can record the selected delivery variant and the wording language and source for each slide. Its optional `deck.trace_titles` lookup records the resolved title, language and source (`script` or `model`) by model ID.
