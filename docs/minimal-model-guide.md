# Minimal Narrative Model Guide

This guide shows a minimal untimed reading outline with four files under `.narrative/v1/`: a root
manifest, audience intent, a storyworld with one character and one event, and two scenes. Run
`npm run doc-snippets` from the package root to validate these named YAML blocks against
`schema/v1.8`.

#### `.narrative/v1/narrative.yaml`

```yaml
version: "1.0.0"
schemaVersion: "1.8.15"
id: N001
name: The Brass Bell
planes:
  intent: { folder: intent, intent: intent/intent.yaml }
  knowledge: { folder: knowledge, storyworld: knowledge/storyworld.yaml }
  orchestration: { folder: orchestration, scenes: orchestration/scenes.yaml }
  delivery: { folder: delivery }
  assurance: { folder: assurance }
```

#### `.narrative/v1/intent/intent.yaml`

```yaml
version: "1.0.0"
topic_statement: Nora repairs a cracked harbor bell before the evening fog arrives.
audience: { level: beginner }
goals: []
constraints: { language: en-US, format: reading_outline }
north_star:
  statement: The reader hears the mended bell guide the last ferry safely home.
```

#### `.narrative/v1/knowledge/storyworld.yaml`

```yaml
version: "1.0.0"
characters:
  - id: CHR001
    name: Nora
    appearances:
      - { scene: SC001, presence: on_screen }
      - { scene: SC002, presence: on_screen }
story_events:
  - id: EVT001
    title: Nora rings the repaired bell
    occurs_in: SC002
    required_characters: [CHR001]
```

#### `.narrative/v1/orchestration/scenes.yaml`

```yaml
version: "1.0.0"
narrative_arc: journey
timing: untimed
scenes:
  - id: SC001
    title: The crack
    idea: Nora inspects a hairline crack along the rim of the harbor bell.
    role: setup
    covers: {}
  - id: SC002
    title: The signal
    idea: Nora rings the mended bell as fog rolls across the pier.
    role: payoff
    covers: {}
```

## Optional fragment: adding a second character

To track another character in `knowledge/storyworld.yaml`, add a `CHR###` entry under
`characters`. Because the snippet below is a partial excerpt rather than a complete file, the
snippet checker counts it as an unnamed fragment without validating it as a standalone document.

```yaml
- id: CHR002
  name: Bram
  appearances:
    - { scene: SC002, presence: heard }
```
