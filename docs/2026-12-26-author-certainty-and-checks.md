# Record certainty, explain story shape and run story checks

Narrative 1.8.14 lets an author record how firmly the work supports a modeled assertion, explain why a telling has its story shape, write longer screenplays past three-digit block identifiers, and run story-integrity checks over the model.

## Record how sure a record is

Six record kinds accept optional `certainty`, `basis`, and `evidence` fields:

- story events (`story_events` in `knowledge/storyworld.yaml`),
- story facts (`story_facts` in `knowledge/storyworld.yaml`),
- thematic throughlines (`thematic_throughlines` in `knowledge/storyworld.yaml`),
- character relations (`character_relations` in `knowledge/storyworld.yaml`),
- scene objectives (`scene_intents` in `orchestration/scenes.yaml`),
- character accounts (`accounts` in `orchestration/scenes.yaml`).

Choose one of three grades for `certainty`, or omit the field to leave certainty unrecorded:

- `stated` - the work states the record directly. `basis` is optional.
- `inferred` - the record follows from what the work shows or says. A nonblank `basis` is required.
- `assumed` - the modeler supplies the reading for staging or analysis without direct statement in the work. A nonblank `basis` is required.

Use `evidence` to list declared `E###` evidence identifiers from `knowledge/evidence.yaml`. Any evidence cited by a certainty record, audience assumption, claim, scene, Q&A item, authored slide, or script wording counts as used in both validation and semantic checks. A language script can also localize a story event's `basis` through a `record_overlays` entry for that `EVT###` target.

### Worked example in Little Red Riding Hood

Open [Little Red Riding Hood's storyworld](../examples/little-red-riding-hood/knowledge/storyworld.yaml) to compare a stated relation and an inferred relation citing `E001` (Charles Welsh's translation of Perrault):

```yaml
- id: CRL005
  from_character_ref: CHR004
  to_character_ref: CHR006
  kind: distrusts
  certainty: stated
  basis: Perrault states on pp. 80-81 that the wolf dares not eat the girl in the woods because woodcutters are working nearby.
  evidence: [E001]
  shifts_in_scene_ref: SC005

- id: CRL002
  from_character_ref: CHR001
  to_character_ref: CHR002
  kind: trusts
  certainty: inferred
  basis: Perrault never names her trust directly, but on pp. 80-82 the girl carries custard and butter across the woods, explains away the hoarse voice at the door as a cold, and enters the bed on her grandmother's word.
  evidence: [E001]
  shifts_in_scene_ref: SC011
```

Open [Little Red Riding Hood's scenes](../examples/little-red-riding-hood/orchestration/scenes.yaml) at `SC002` (Perrault's errand, selected by Perrault variants `DLV001` and `DLV005` and excluded from Grimm variants `DLV002` and `DLV006`) for an assumed scene objective:

```yaml
scene_intents:
  - character_ref: CHR003
    objective: Send custard and butter to her ill mother while assuming the woodland road to the next village is safe for the child alone.
    certainty: assumed
    basis: Perrault records only the mother's request to carry food and check on her grandmother; treating her silence about danger as quiet confidence in the road is the modeler's reading for staging the scene.
```

## Explain why a telling has its shape

Beside `story_shape`, both `orchestration/scenes.yaml` and any delivery variant in `delivery/variants.yaml` accept a nonblank `story_shape_basis`. Supplying `story_shape_basis` requires `story_shape` on the same record.

Open [Little Red Riding Hood's delivery variants](../examples/little-red-riding-hood/delivery/variants.yaml) to see paired English (`DLV001`, `DLV002`) and Polish (`DLV005`, `DLV006`) shape explanations for Perrault (`fall`) and Grimm (`fall_rise`).

## Write longer screenplays

From `schemaVersion: 1.8.14`, screenplay block identifiers continue from `SB999` to `SB1000` and above (`^SB(?:[0-9]{3}|[1-9][0-9]{3,})$`), so a feature-length screenplay fits in one model. Screenplay block IDs with four or more digits require `schemaVersion: 1.8.14` or newer.

## Story integrity checks

The `film` semantic profile includes six story-integrity rules in addition to the three existing continuity rules:

| Rule | Severity | Where it runs | What it checks |
| --- | --- | --- | --- |
| `character_kinship_conflict` | `warn` | Standalone checker and Archally Pro | One pair of characters combines conflicting kinship roles (`parent_of`, `sibling_of`, `partner_of`). |
| `event_cause_not_real` | `warn` | Standalone checker and Archally Pro | A real story event lists a dreamed or imagined event as a direct `cause`. |
| `scene_bearer_absent` | `warn` | Standalone checker and Archally Pro | In a scene that records character appearances, a character who learns a fact, holds an objective, carries an internal viewpoint, or gives an account lacks an applicable appearance on that visit. |
| `story_fact_unused` | `warn` | Standalone checker and Archally Pro | A declared story fact is neither revealed nor required by any event and is not named by any account. |
| `fact_revealed_again` | `info` | Archally Pro only | Two distinct events reveal the same story fact to the audience on one selected telling or reachable route. |
| `account_before_knowledge` | `info` | Archally Pro only | A character asserts a story fact on a visit strictly earlier than the visit where that character first learns it. |

The four shared `warn` rules evaluate in both checkers. The standalone checker lacks providers for the two telling-order rules and the three continuity rules `character-entrance-after-need`, `character-absent-from-event` and `event-before-its-requirement`. Explicitly requesting an unavailable rule or the full `film` profile exits `2`. Archally Pro can run the full profile.

Run `npm run check:semantic -- --list` to see which rules have providers in your installation. Add `--json` for the `provider_available` field. A provider can still need facts or timing that your model does not supply. Use the default `--profile auto` to run supported checks and report unavailable coverage, or `--profile base` for base checks. With either profile, use `--lens` to select an additional rule marked provider available.

When a branching story has more routes than Archally Pro's telling-order check can explore within its search limit, the check reports partial coverage (`status: incomplete`, `coverage: partial`) instead of passing silently.

Validation and continuity checks also recognize three common story structures cleanly:

- **Nested places:** an event placed in a child location matches a scene set in its containing location (through `part_of_location_ref`).
- **All evidence citations:** evidence cited by an audience assumption, certainty citation, Q&A item, scene, script wording, or authored slide counts as used.
- **Same-scene teaching:** in Archally Pro's `prerequisite-untaught` lens, a prerequisite taught in the same scene satisfies the check, and an untaught concept referenced only through a claim's key terms is reported as `info` advice rather than a warning.

## Declare the release and check your model

Declare `schemaVersion: 1.8.14` in `narrative.yaml` to use certainty grades, certainty citations, `story_shape_basis`, localized story-event `basis`, or four-digit screenplay block IDs. Under an older or omitted declaration, the validator reports `release_feature_unsupported` in both strict and compatibility modes.

Validate and check the worked example from the package root:

```sh
npm run validate -- --model examples/little-red-riding-hood
npm run check:semantic -- examples/little-red-riding-hood --strict
```

To advance a valid `1.8.13` model to `1.8.14`, preview the declaration update and write a validated copy:

```sh
npm run schema:update -- <model-root> --dry-run
npm run schema:update -- <model-root> --output <new-root>
```
