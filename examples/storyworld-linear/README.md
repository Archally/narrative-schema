# Lighthouse Ladder (Linear Storyworld Example)

A four-scene untimed reading outline (`N001`, `en-US`) with two characters and two story events, designed to show how Narrative models storyworlds independently of spoken presentation timing.

## What it demonstrates

- **Untimed reading outline** without scene timeboxes or delivery duration budgets.
- **Characters and scene presence** in [`knowledge/storyworld.yaml`](./knowledge/storyworld.yaml), tracking entrances and visible presence across scenes.
- **Story chronology and objects**: events positioned in story time with prerequisites and object possession tracked separately from the scene telling order.

## Validate and render

From the repository root (after `npm ci`):

```sh
npm run validate -- --model examples/storyworld-linear
npm run check:semantic -- examples/storyworld-linear
node tools/renderer/index.mjs examples/storyworld-linear
```

See the [reading outline walkthrough](../../docs/2026-11-27-author-a-reading-outline.md) and [all examples](../README.md).
