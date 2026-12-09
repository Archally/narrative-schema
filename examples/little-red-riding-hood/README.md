# Little Red Riding Hood (Two Tellings in One Storyworld)

A bilingual (**English `en-US`** and **Polish `pl-PL`**) model-derived talk and storyworld (`N001`) that compares Perrault's 1697 telling and the Grimms' 1812 first episode as two ordered variants of one shared storyworld.

## What it demonstrates

- **Multiple variants over one storyworld**: shared characters, locations, events, and scenes in `knowledge/storyworld.yaml` and `orchestration/scenes.yaml`, selected into distinct variants in `delivery/variants.yaml`.
- **Model-derived 1.8 deck** with explicit slide selection (`deck_projection.slide_refs`), illustrated scene pictures under `media/`, and localized cards under `visuals/`.
- **Bibliographic evidence and screenplay**: edition locators in `knowledge/evidence.yaml` (indexed in [`2026-11-27-source-coverage.md`](./2026-11-27-source-coverage.md)) alongside `orchestration/screenplay.yaml`.

## Validate and inspect

From the repository root (after `npm ci`):

```sh
npm run validate -- --model examples/little-red-riding-hood
npm run build:model -- examples/little-red-riding-hood --stats
npm run check:semantic -- examples/little-red-riding-hood
```

See also: [All examples](../README.md) · [1.8.0 authoring guide](../../docs/2026-12-08-narrative-1-8-0-migration.md).
