# Little Red Riding Hood (Two Tellings in One Storyworld)

A bilingual (**English `en-US`** and **Polish `pl-PL`**) model-derived talk and storyworld (`N001`) that compares Perrault's 1697 telling and the Grimms' 1812 first episode as two ordered variants of one shared storyworld.

## What it demonstrates

- **Multiple variants over one storyworld**: shared characters, locations, events, and scenes in `knowledge/storyworld.yaml` and `orchestration/scenes.yaml`, selected into distinct variants in `delivery/variants.yaml`.
- **Model-derived 1.8 deck** with explicit slide selection (`deck_projection.slide_refs`), illustrated scene pictures under `media/`, and localized cards under `visuals/`.
- **Bibliographic evidence and screenplay**: edition locators in `knowledge/evidence.yaml` (indexed in [`2026-11-27-source-coverage.md`](./2026-11-27-source-coverage.md)) alongside `orchestration/screenplay.yaml`.
- **Relations and character change**: both scripts describe Mother's guidance as a full sentence. In the Grimm telling, the girl's arc ends with her resolve to stay on the path. Mother holds the same conviction throughout.
- **Why the rescue is tense**: the huntsman opens the wolf before he knows whether either victim is alive. The Grimm edition also grounds the promise about heeding Mother's warning and the wording that introduces the protagonist as a little girl.

Po polsku: oba skrypty opisują pełnym zdaniem, czego mama uczy dziewczynkę. W wersji braci Grimm dziewczynka po ocaleniu postanawia trzymać się ścieżki. Mama od początku uważa, że tak będzie najbezpieczniej. Myśliwy rozcina wilka, zanim wie, czy choć jedna z ofiar żyje. Wydanie braci Grimm uzasadnia pytanie, czy bohaterka posłucha ostrzeżenia mamy, i określenie bohaterki jako małej dziewczynki.

## Validate and inspect

From the repository root (after `npm ci`):

```sh
npm run validate -- --model examples/little-red-riding-hood
npm run build:model -- examples/little-red-riding-hood --stats
npm run check:semantic -- examples/little-red-riding-hood
```

See also: [All examples](../README.md) · [1.8.0 authoring guide](../../docs/2026-12-08-narrative-1-8-0-migration.md).
