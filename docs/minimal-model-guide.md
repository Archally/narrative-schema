# Minimal Narrative Model Guide

This guide shows a minimal untimed reading outline with four files under `.narrative/v1/`: a root
manifest, audience intent, a storyworld with one character and one event, and two scenes. Run
`npm run doc-snippets` from the package root to validate these named YAML blocks against
`schema/v1.9`.

#### `.narrative/v1/narrative.yaml`

```yaml
version: "1.0.0"
schemaVersion: "1.9.0"
id: N001
name: The Brass Bell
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
    appearances:
      - { character_ref: CHR001, presence: [on_screen] }
  - id: SC002
    title: The signal
    idea: Nora rings the mended bell as fog rolls across the pier.
    role: payoff
    covers: {}
    appearances:
      - { character_ref: CHR001, presence: [on_screen] }
```

Add a character to `characters` in the storyworld and an appearance to each scene where the
reader sees or hears them. The story is ready for its first reading without a script. A strict
semantic check can flag the two scenes because neither cites a goal or claim. Those warnings
point to possible next edits. The four-file outline passes schema validation.

[Continue with split files, translations and decks](2026-12-28-author-a-narrative-1-9-0-model.md).
