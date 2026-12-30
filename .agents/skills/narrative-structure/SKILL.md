---
name: narrative-structure
description: Plan audience goals, a throughline, scenes, claims, evidence, and a first script in Narrative YAML.
---

# Narrative Structure

Paths below start at the Narrative Schema checkout. Create or revise the model in the author's chosen directory and keep the examples as a reference. Use the version folder under `schema/` to check field shapes.

This skill describes a model with `schemaVersion: "1.9.0"`. A model pinned to 1.8.x lists its files under `planes` in `narrative.yaml` and keeps the fields of its release, as `examples/public-deck` shows. [Move it to 1.9.0](#move-an-older-model) only when the author asks.

## Start with the audience

Record the topic in `topic_statement`, the audience in `audience`, and the intended audience outcomes in `goals` in `intent/intent.yaml`. Put the one idea the audience should remember in `north_star.statement`. Try to say it in 15 words. Use `constraints.duration_minutes` to set the size of the argument.

## Choose a short arc

| Audience need | How to arrange the scenes | `narrative_arc` |
| --- | --- | --- |
| Understand a problem and act on it | Establish the situation, show the complication, explain the response and its benefit. | `problem_solution` |
| Learn from a concrete case | Show the starting conditions, the attempt, what happened, and what the audience can reuse. | `case_driven` |
| Follow a change over time | Establish the starting point, show the turning point, and end with what changed. | `journey` |

A first talk can use three scenes with the roles `hook`, `teach`, and `payoff`. In `orchestration/scenes.yaml`, give each scene one idea and a job for the audience. The order of the `scenes` list is the order of telling. Assign each scene of a talk a `timebox.target` in minutes and compare the total with the available time. A story without timing uses `timing: untimed` and leaves the timeboxes out.

## Put each file where it is found

A model has six planes, which group related writing decisions: Intent, Knowledge, Orchestration, Delivery, Assurance and Presentation. The start of a model, `narrative.yaml`, names no files. Each file is found by its name, beside `narrative.yaml` or directly in the folder of its plane:

| Folder | Files |
| --- | --- |
| `intent/` | `intent.yaml` |
| `knowledge/` | `storyworld.yaml`, `concepts.yaml`, `claims.yaml`, `evidence.yaml`, `assets.yaml`, `infographics.yaml` |
| `orchestration/` | `scenes.yaml`, `screenplay.yaml`, `film.yaml` |
| `delivery/` | `<language>.script.yaml`, such as `en-US.script.yaml`, and `variants.yaml` |
| `assurance/` | `qa.yaml`, `rehearsal.yaml`, `views.yaml` |

Only `intent.yaml` and `scenes.yaml` are needed at the start. When a list grows long, move some of its entries to a file with a subject in front of the name. Two files of scenes need `linear_scene_order` in the plain `scenes.yaml`, with every scene once:

```yaml
# orchestration/scenes.yaml
version: "1.0.0"
narrative_arc: journey
timing: untimed
linear_scene_order: [SC001, SC002]
scenes:
  - id: SC001
    title: The crack
    idea: Nora finds a hairline crack in the harbor bell.
    role: setup
    covers: {}
    appearances:
      - { character_ref: CHR001, presence: [on_screen] }
```

```yaml
# orchestration/fog.scenes.yaml
scenes:
  - id: SC002
    title: The signal
    idea: Nora rings the mended bell as fog rolls in.
    role: payoff
    covers: {}
    appearances:
      - { character_ref: CHR001, presence: [on_screen] }
```

A file with a subject holds list entries only. Settings of the whole document, such as `narrative_arc`, stay in the plain file. To keep files of one subject together, list a folder name under `slices` in `narrative.yaml` and put the files directly in that folder. Intent, screenplay, film, variants and the files of Assurance stay whole. `docs/2026-12-28-author-a-narrative-1-9-0-model.md` has the full rules.

## Write each fact once

Tools read these links in both directions, so write them on one side only:

| Fact | Where to write it |
| --- | --- |
| Who is in a scene, and how | `appearances` of the scene, with `presence` as an ordered list |
| Who an event cannot happen without | `required_characters` of the event. It adds nobody to a scene. |
| Which source supports a claim | `evidence_refs` of the claim |
| What a picture shows | `illustrates.claims` and `illustrates.concepts` of the asset |
| Which scene comes next | the order of the scenes |

## Ground the claims and write the script

- In `knowledge/claims.yaml`, state what the audience should believe and use `supports_goals` to link each claim to an outcome. Use a scene's `covers.claims` to show where the audience hears or sees the claim.
- In `knowledge/evidence.yaml`, record the actual source in `citation` and link it from the claim's `evidence_refs`. Use a scene's `covers.evidence` where the evidence appears. Write `accessed_on` as a calendar date such as `"2026-03-14"`, or leave it out when you do not know it. Mark missing sources in your handoff and keep claims within what the evidence supports.
- In `delivery/en-US.script.yaml`, use `script.scenes` entries with `scene_id` and `spoken_text` for a first spoken draft, as below. The language in the file name matches `voice.language`. Read aloud to check that examples are understandable, each scene leads into the next, and the payoff delivers on the opening.
- For a second language, add a script such as `delivery/pl-PL.script.yaml` and name the main one in `primary_language` in `narrative.yaml`. Translate record titles in `script.record_titles`, and longer wording, a mistaken belief or a scene objective in `script.record_overlays`. `examples/harbour-patrol` shows both.
- For a deck that people read without a speaker, set `read_alone: true` on its variant. `duration_minutes` is then the reading time. `examples/poland-talk` shows one.

```yaml
# delivery/en-US.script.yaml
version: "1.0.0"
generation: { status: draft }
voice: { language: en-US }
script:
  scenes:
    - scene_id: SC001
      spoken_text: "Look at the rim. That line was not there in spring."
```

Follow the kit's `narrative-check` command after editing. Read the diagnostics and review the argument and evidence as well as the validator result.

## Move an older model

Preview the move, then write a copy to a new folder. The source stays as it is.

```bash
npm run schema:update -- "$MODEL_DIR" --to 1.9.0 --dry-run
npm run schema:update -- "$MODEL_DIR" --to 1.9.0 --output "$NEW_MODEL_DIR"
```

Show the author the one-sided links and every refusal from the preview. `docs/2026-12-28-narrative-1-9-0-migration.md` explains what changes and how to repair a refused value.
