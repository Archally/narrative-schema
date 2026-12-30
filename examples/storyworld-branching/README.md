# Lighthouse Fork (Interactive Branching Storyworld Example)

A five-scene interactive branching story (`N001`, **English `en-US`** and **Polish `pl-PL`**) where the reader chooses a route for Mara, the lighthouse keeper, during a storm.

## What it demonstrates

- **Story graph and state**: `orchestration/scenes.yaml` (`1.1.0`) defines transitions, state guards and effects, named `paths`, a `main_path`, and two distinct endings.
- **Interactive screenplay**: `orchestration/screenplay.yaml` splits scenes into segments, decision blocks, route-specific settings (`route_settings`), and reading packets.
- **Arrival and decision pictures**: scenes, route arrivals (`arrival_picture_ref`), and choice points (`picture_ref`) bind directly to local illustrations in `media/` via `knowledge/assets.yaml`.

## Validate and render

From the repository root (after `npm ci`):

```sh
npm run validate -- --model examples/storyworld-branching
npm run check:semantic -- examples/storyworld-branching
node tools/renderer/index.mjs examples/storyworld-branching --graph
```

See the companion [Lighthouse Fork talk](../lighthouse-fork-talk/) and [all examples](../README.md).
