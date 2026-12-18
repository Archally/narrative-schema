# Author a model-derived deck in Narrative 1.8.0

Existing Narrative 1.7 models that declare `planes.delivery.slides` continue to validate and work in 1.8. Conversion is optional. For a model-derived deck, declare `deck_projection` in the scenes file and omit the slide file pointer from `narrative.yaml`.

## Where to make edits

| To change | Edit |
| --- | --- |
| Slide structure, order, visuals, and traces | In `orchestration/scenes.yaml`, use the owning scene's `slide_hooks.suggested_slides`. Give each suggested slide an explicit ID. Use `visual` and `body_blocks` for visuals, and `refs` for records to trace from the slide. Set `deck_projection: {}` to use scene and hook order, or list the selected slide IDs in `deck_projection.slide_refs` to set the order. |
| Localized slide wording and titles | In `delivery/script.<lang>.yaml`, use `script.on_slide` for slide wording and titles. Set `slide_ref` to a suggested slide's ID or `scene_ref` to the scene ID for its default slide. Use `script.record_titles` for localized trace labels and goal titles, and `script.title` for the localized deck title. |
| Picture files and metadata | In `knowledge/assets.yaml`, add `deck_picture` metadata to the asset named by the slide. Use `deck_picture.uri` for the picture path or let it fall back to `media.uri`. Put `alt` and `caption` in `deck_picture` in the model's authoring language. Use `{language}` in the picture path for language-specific files. Keep any optional localized picture-word sidecars alongside their pictures. |
| Typography, colors, and layout | Edit the renderer's theme configuration separately from the model files. |

When rendering a deck with Archally Pro, you can pair a localized picture such as `chart.pl-PL.svg` with `chart.pl-PL.yaml` in the same directory. The sidecar's `description` supplies localized alt text. Its `title` translates the caption when the model supplies one.

See the [scenes schema](../schema/v1.8/orchestration/narrative.scenes.schema.yaml), [script schema](../schema/v1.8/delivery/narrative.script.schema.yaml), [asset schema](../schema/v1.8/knowledge/narrative.assets.schema.yaml), and [Poland talk example](../examples/poland-talk/narrative.yaml).

## Convert a legacy deck

From the repository root, preview the conversion and review the reported changes.

```sh
npm run schema:update -- <model-root> --from 1.7 --dry-run
npm run schema:update -- <model-root> --from 1.7 --dry-run --json
npm run schema:update -- <model-root> --from 1.7 --output <new-root>
```

Replace the placeholders with your paths. Choose a new directory under an existing parent. The preview lists the files to review and any blocking findings. The updater validates the new copy before making it available at the output path.

Compare the listed files with the source. Check the slide IDs and order, the wording in each script, and the picture and trace references. The source directory stays intact and is your complete original 1.7 model. The converted copy keeps the original `delivery/slides.yaml` byte for byte as a detached snapshot alongside the updated files. If the manifest pointed to a different slide file, the copy keeps the snapshot at that path.

## Verify the converted model

Replace `<new-root>` with your converted model directory.

```sh
npm run validate -- --model <new-root>
npm run build:model -- <new-root> --output /tmp/narrative-model.json
npm run check:semantic -- <new-root>
npm run schema:update -- <new-root> --dry-run
```

The last command reports that the model uses the current schema release. See the [schema updater](../tools/schema-update/README.md) for the report fields and exit codes.
