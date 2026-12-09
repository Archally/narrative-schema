# Single-Source Narrative Delivery (Public Deck Example)

A compact, synthetic Narrative **v1.8** deck model (`N001`, 3 scenes, English `en-US`) built as the quickest entry point for learning the format and testing every local tool.

It connects audience intent, concepts, claims, evidence, one SVG diagram asset (`media/pipeline-overview.svg`), a 3-scene ABT arc, and an English delivery script and variant.

## Layout

```text
narrative.yaml                  manifest naming every plane file
intent/intent.yaml              audience, goals (G001-G002), duration
knowledge/                      concepts, claims, evidence, assets
orchestration/scenes.yaml       three scenes (SC001-SC003) in ABT order
delivery/                       script.en-US.yaml and variants.yaml
media/pipeline-overview.svg     local vector diagram referenced by A001
```

## Validate and inspect

From the repository root (after `npm ci`):

```sh
npm run validate:example
npm run check:semantic:example
npm run build:model -- examples/public-deck --pretty --output /tmp/public-deck.model.json
npm run next-id -- /tmp/public-deck.model.json CLM
```

Try the hands-on [claim-revision walkthrough](../walkthrough/2026-11-25-revise-a-claim.md) on this model, or browse [all examples](../README.md).
