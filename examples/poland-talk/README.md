# Poland and the Core of Europe's Economy (Bilingual Talk Example)

A full two-language (**English `en-US`** and **Polish `pl-PL`**) model-derived talk (`N003`, 24 slides across two parts) examining Poland's economic catch-up since 1995. Every claim traces to public statistics (Eurostat, Statistics Poland, IMF, OECD, World Bank, and CVVM surveys).

## What it demonstrates

- **Model-derived 1.8 deck**: slide structure, order, and visual bindings live in [`orchestration/scenes.yaml`](./orchestration/scenes.yaml) (`deck_projection` and `slide_hooks`), picture metadata in [`knowledge/assets.yaml`](./knowledge/assets.yaml) (`deck_picture`), and localized slide wording and trace titles in `delivery/script.en-US.yaml` and `delivery/script.pl-PL.yaml`.
- **Evidence traceability**: claims and charts link back to dated sources in [`knowledge/evidence.yaml`](./knowledge/evidence.yaml). Follow a worked trace in [`2026-11-28-follow-the-catch-up-chart.md`](./2026-11-28-follow-the-catch-up-chart.md).
- **Localized visuals**: charts, map, story maps, and cards ship in both languages under `visuals/`. A detached `delivery/slides.yaml` comparison snapshot sits beside the converted model.

## Validate and inspect

From the repository root (after `npm ci`):

```sh
npm run validate -- --model examples/poland-talk
npm run build:model -- examples/poland-talk --stats
npm run check:semantic -- examples/poland-talk
```

See also: [1.8.0 authoring guide](../../docs/2026-12-08-narrative-1-8-0-migration.md) · [All examples](../README.md).
