# Author a Narrative 1.9.0 model

Start with two scenes that a reader can follow in order. Decide what changes between them, then add the people, evidence and words the reader needs. The [four-file outline](minimal-model-guide.md) is a starting point. Add a script when you have lines to write or wording to translate.

## Find the place to write

A Narrative model has six planes. Each plane groups related writing decisions. **Intent** holds your audience and goals. **Knowledge** holds the storyworld, claims, sources and assets. **Orchestration** holds scenes, screenplay and film. **Delivery** holds scripts and variants. **Assurance** holds questions, rehearsal checks and view contracts. **Presentation** holds visual configuration and generated output. Within a plane, a layer is one kind of document, such as scenes or screenplay.

Put `schemaVersion: "1.9.0"` in `narrative.yaml`. The model finds documents by filename. Put `intent.yaml` and `scenes.yaml` at the model root or directly inside `intent/` and `orchestration/` respectively. The other reserved plane folder names are `knowledge`, `delivery`, `assurance` and `presentation`. Use lowercase `.yaml` or `.yml`. A document in a reserved plane folder must belong to that plane.

When a layer becomes long, keep one unprefixed file to hold its shared settings and move selected list entries into files with descriptive prefixes. Scenes, storyworld, concepts, claims, evidence, assets, infographics and language scripts can be split this way. For example, `fog.scenes.yaml` can hold the second scene from the [four-file outline](minimal-model-guide.md), with `scenes.yaml` holding the timing mode, arc and shared order. Keep each entry in one file. A fragment may repeat the owner's document version if the value matches.

A *slice* is a folder for an authoring subject or stretch of the story. Declare its name in `slices` in the manifest and place the folder directly beside the manifest. Put its files directly inside. For instance, declare `fog` and put `fog.scenes.yaml` under `fog/`. Plane folder names are reserved and cannot name slices. Validation reports stray folders with model YAML and unread YAML files. Move the file to its plane or declare an eligible slice. The Archally Pro command `nr validate` checks the composed model, so validate the whole folder when working with a fragment in an editor.

## Put the cast and sequence with the scenes

Record each person once in the storyworld. Under a scene's `appearances`, point to the person with `character_ref` and list how they appear in `presence`, in the order the audience experiences it. The character's appearance list is assembled from the scenes. If someone takes part in an event, record the event's `required_characters` separately. An event requirement cannot substitute for an appearance. Arrival-specific appearances can name the relevant transitions in `on_transitions`.

Read a single scene file in its written list order. When there are two or more scene files, list every scene ID exactly once in `linear_scene_order` in the unprefixed `scenes.yaml`. This preserves the order after renaming files. When you recombine all scenes in one file, put the entries in that order and drop the extra list. The file edit and order change belong in the same operation. In a branching variant with `path_ref`, the path supplies the first-visit scene list. Repeated visits remain separate during playback.

## Follow a source or picture in either direction

Use `evidence_refs` on a claim to identify its sources. Use `illustrates.claims` and `illustrates.concepts` on an asset to say what it illustrates. Readers can follow these relationships backwards from the same entries. An access date or an occasion date can be left out when you do not know it. When present it must be a real calendar date.

## Keep the story while translating its wording

In [Harbour Patrol](../examples/harbour-patrol/narrative.yaml), `delivery/en-US.script.yaml` and `delivery/pl-PL.script.yaml` share the characters and scenes. Pick a language script with `primary_language`, or let intent language select it when that script exists. With just one script it can be selected automatically. Each language needs one unprefixed `<language>.script.yaml` whose `voice.language` matches. A fragment such as `search.pl-PL.script.yaml` supplies lists for that language and leaves `voice` with the owner.

Under `script.record_overlays`, the Polish script gives an event's mistaken belief new wording and translates a scene's objective and obstacle. Match the event's original belief by fact and audience or character scope. Match scene intentions by character within the scene. For an appearance note, identify the scene, character and the same set of arrival transitions, when present. These overlays change words while retaining the facts, outcomes and scope. If you translate only Mira’s objective, the Polish reader sees her objective in Polish and the obstacle in the original English.

## Choose a deck readers can use on their own

In the [Poland talk](../examples/poland-talk/narrative.yaml), the English deck variant has `read_alone: true`. Read it without the speaker notes and see whether the charts and captions make the argument understandable. The variant's `duration_minutes` is reading time. Speaking timebox comparisons do not apply. The Poland talk generates its slides from the model with `deck_projection` in `orchestration/scenes.yaml`. You can also use `read_alone` with a slide file bound by top-level `slides` in `narrative.yaml`. A bound file preserves authored wording, layouts and build steps. Use one deck source per model. The flag is for decks and is unavailable on film or posts variants.

[Move an existing model to 1.9.0](2026-12-28-narrative-1-9-0-migration.md) if it uses manifest pointers or written values now supplied by the assembled model.
