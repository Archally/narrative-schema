# Narrative 1.7.3 migration notes

Narrative 1.7.3 is **backward-compatible** with existing 1.7.2 and earlier 1.7 models.

## What is new (all optional)

- **Character profiles (`characters[]` in `knowledge/storyworld.yaml`):**
  - `traits`: recurring behavioral tendencies or temperaments.
  - `stated_goals`: explicit goals the character openly pursues.
  - `hidden_goals`: unspoken motivations or tensions.
  - `stakes` and `flaw`: what the character risks losing and what blind spot holds them back.
  - `acting_cues`: visual posture, gaze, silhouette, or prop cues for visual storytelling.
- **Inter-character relationships (`character_relations[]` in `knowledge/storyworld.yaml`):**
  - Typed edges (`CRL###`) between `from_character_ref` and `to_character_ref` with `kind`, `basis`, `tension`, and optional `shifts_in_scene_ref` (identifying the scene after which the anchored `kind` holds).

## Upgrading an existing model

1. Existing 1.7.2 and earlier 1.7 models validate unchanged under `schema/v1.7/`.
2. To adopt character profiles or relationships, add the optional fields to `knowledge/storyworld.yaml` and run `npm run validate -- --model <path>`.
