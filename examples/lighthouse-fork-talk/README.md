# Lighthouse Fork Talk (Bilingual Companion Deck)

A bilingual (**English `en-US`** and **Polish `pl-PL`**) model-derived 16-slide talk (`N004`) explaining how the branching [Lighthouse Fork](../storyworld-branching/) story works: how choices split routes, what each route carries forward, and what each ending requires.

## What it demonstrates

- **Model-derived 1.8 deck**: slide structure, dual inline picture ordering, and trace links live in [`orchestration/scenes.yaml`](./orchestration/scenes.yaml) with picture assets in [`knowledge/assets.yaml`](./knowledge/assets.yaml) and localized scripts under `delivery/`.
- **Modeled routes**: the story scenes carry a branching graph in [`orchestration/scenes.yaml`](./orchestration/scenes.yaml). At the fork in `SC004` Mara goes straight along the pier (`TR002` to `SC017`) or meets Tomas on the cliff (`TR003` to `SC018`, which sets `has_lens`). At the lighthouse, `TR004` relights the lamp only when `has_lens` is true, and `TR005` is the dark fallback. With no input at the fork, `TR006` keeps Mara in the harbour. The linear talks `DLV001` and `DLV002` keep all 16 slides; `DLV003` to `DLV006` deliver the cliff and pier routes in both languages.
- **Flow diagrams and illustrations**: ships localized SVG flow details (`flow-storm`, `flow-routes`, `flow-endings`) with their Polish word sidecars and local scene illustrations in `media/`.
- **Who knows where the spare lens is**: the audience learns during the radio scene that Tomas has brought the spare lens to the cliff (`FCT001)). Mara learns it only at the cliff handover. On the pier route she reaches the lighthouse without that knowledge. Relighting needs both her knowledge and Tomas's earlier off-screen trip to bring the lens to the cliff.
- **The handover's location**: the cliff scene supplies the location for the handover. The event leaves its own location unset.

Po polsku: publiczność dowiaduje się podczas rozmowy radiowej, że Tomasz zabrał zapasową soczewkę na klif. Wniesienie soczewki odbywa się poza kadrem. Mara dowiaduje się o soczewce dopiero, gdy Tomasz jej ją przekazuje. Gdy wybiera pomost, dociera do latarni bez tej wiedzy. Miejsce przekazania soczewki określa scena na klifie.

## Validate and inspect

From the repository root (after `npm ci`):

```sh
npm run validate -- --model examples/lighthouse-fork-talk
npm run build:model -- examples/lighthouse-fork-talk --stats
npm run check:semantic -- examples/lighthouse-fork-talk
```

See also: [Lighthouse Fork storyworld](../storyworld-branching/) · [All examples](../README.md).
