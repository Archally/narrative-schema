# Lighthouse Fork Talk (Bilingual Companion Deck)

A bilingual (**English `en-US`** and **Polish `pl-PL`**) model-derived 16-slide talk (`N004`) explaining how the branching [Lighthouse Fork](../storyworld-branching/) story works: how choices split routes, what each route carries forward, and what each ending requires.

## What it demonstrates

- **Model-derived 1.8 deck**: slide structure, dual inline picture ordering, and trace links live in [`orchestration/scenes.yaml`](./orchestration/scenes.yaml) with picture assets in [`knowledge/assets.yaml`](./knowledge/assets.yaml) and localized scripts under `delivery/`.
- **Flow diagrams and illustrations**: ships localized SVG flow details (`flow-storm`, `flow-routes`, `flow-endings`) with their Polish word sidecars and local scene illustrations in `media/`.

## Validate and inspect

From the repository root (after `npm ci`):

```sh
npm run validate -- --model examples/lighthouse-fork-talk
npm run build:model -- examples/lighthouse-fork-talk --stats
npm run check:semantic -- examples/lighthouse-fork-talk
```

See also: [Lighthouse Fork storyworld](../storyworld-branching/) · [All examples](../README.md).
