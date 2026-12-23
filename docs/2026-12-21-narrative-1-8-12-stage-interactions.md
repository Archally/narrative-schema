# Model stage interactions, cues, joint speech and passage edits in Narrative 1.8.12

Open [Little Red Riding Hood on stage](../examples/stage-show/narrative.yaml). It declares
`schemaVersion: 1.8.13`. Copy the example folder and try each change below in the copy. Each
change validates on its own, and all five validate together.

## 1. Let the audience take part

In the [English script](../examples/stage-show/delivery/script.en-US.yaml), add an entry for
**Perrault's errand** (`SC002`) under `script.scenes`:

```yaml
- scene_id: SC002
  spoken_text: "Where is the girl going? Say it with me: Go!"
  interactive:
    - id: INT901
      kind: quiz
      prompt: Where is the girl going?
      expected_answer: To Granny's house.
    - id: INT902
      kind: join_in
      prompt: "Say it with me: Go!"
      response_mode: chant
      participants: audience_and_cast
      causes_event_refs: [EVT002]
```

A quiz needs a prompt and an expected answer. A collective answer (`collective_answer`) may
state the words the audience calls out, and other kinds have no expected answer. Every language
version of an identified interaction states an expected answer, or none does. A join-in names
how participants join in (`chant`, `sing` or `clap`) and who joins in (`audience` or
`audience_and_cast`). Physical involvement (`physical_involvement`) asks participants to act
rather than answer.

An interaction that causes story events needs an `INT###` identifier, and each event must be
told in the interaction's scene. To credit the audience in a story event regardless of any
interaction, set `audience_agent: true` on the story event **Mother sends custard and butter**
(`EVT002`) in the [storyworld](../examples/stage-show/knowledge/storyworld.yaml).

## 2. Annotate words, cues and names

In the [screenplay](../examples/stage-show/orchestration/screenplay.yaml), give the action
`SB003` a sound cue and mark Mother's speech `SB004` as sung:

```yaml
- id: SB003
  kind: action
  stage_cue: { number: "4", title: Basket theme, role: music, source: recorded, start: on_action, stop: fade }
- { id: SB004, kind: speech, speaker_ref: CHR003, sung: true }
```

In the English script's `screenplay` words, add to the entry for `SB004`:

```yaml
cue_as_written: MAMA
cue_attribution: explicit
wording_options: ["Take this basket to Granny."]
production_note: Trim the silence before the song.
```

The performed words come from `text`. A wording option is an alternative an editor can choose
later, and it must differ from the performed text. A production note is for staff and adds no
words or time. The source label in `cue_as_written` keeps how the source printed the cue, while
the block's speaker decides who speaks. An `inferred` attribution has no source label.

In the storyworld, give **Little Red Riding Hood** (`CHR001`) a name form. It leaves her
display name unchanged:

```yaml
name_forms:
  - { text: Red, language: en-US, kind: diminutive }
```

## 3. Anchor an interaction to a block

Add an entry for **A wolf in the woods** (`SC004`) to the English script:

```yaml
- scene_id: SC004
  interactive:
    - id: INT903
      kind: physical_involvement
      block_ref: SB011
      direction: Show the basket to the front row.
    - id: INT904
      kind: collective_answer
      block_ref: SB015
```

Each interaction takes its instruction from one source. Use a prompt, a direction at an action
block, or a speech block anchor with no prompt or direction. Then the anchored speech's words in
the delivery's language become the prompt. Physical involvement needs a prompt or a direction.
Set `improvised: true` beside a direction to leave its execution to the performer. A script
entry whose interactions are all anchored needs no spoken text. The anchor must belong to the
interaction's scene. A delivery whose passage edits remove the anchor fails validation.

## 4. Share a speech, keep a character off stage and double a role

In the screenplay, replace Mother's `speaker_ref` on `SB004` with an ordered list, and set the
English words of `SB004` to `Off to Granny!`:

```yaml
- { id: SB004, kind: speech, speaker_refs: [CHR003, CHR001] }
```

The shared speech is one turn with one duration. Mother and the girl each get credit for it.

In the storyworld, change the presence of **Woodcutters** (`CHR006`) in **Two routes to
the village** (`SC005`) to `in_story_off_stage`. They stay part of the scene's story, unseen and
silent, and the scene is not their entrance.

In the [delivery variants](../examples/stage-show/delivery/variants.yaml), give the Perrault
variant (`DLV001`) a performer track:

```yaml
cast_tracks:
  - id: TRK001
    assignments:
      - { character_ref: CHR003, mode: acting }
      - { character_ref: CHR004, mode: puppetry }
```

Track identifiers are unique within a variant, and a character belongs to one track. The
validator warns when one track's characters may be needed at the same time.

## 5. Cut a passage for one delivery

In the Perrault variant, add passage edits under `scene_selection` and move the variant to its
own sequence group:

```yaml
sequence_group: perrault-short
scene_selection:
  scene_ids: [SC001, SC002, SC004, SC005, SC006, SC007, SC008, SC016]
  block_edits:
    - { scene_ref: SC002, target_refs: [SB003], operation: omit }
    - scene_ref: SC002
      target_refs: [SB004]
      operation: replace
      blocks: [{ id: SB901, kind: speech, speaker_ref: CHR003 }]
```

Then add the replacement words to the English script's `screenplay` list:

```yaml
- block_ref: SB901
  text: "Mind the path, Red!"
```

This delivery plays `SB901` and then `SB005` in `SC002`. The screenplay and every other
delivery keep `SB003` through `SB005`. Targets are consecutive blocks of one scene or segment
in their authored order. Edits cannot overlap, edit a replacement block, cross a segment or
empty a scene. A replacement block takes a fresh identifier. Deliveries in one sequence group
must play the same blocks. A translated delivery of the same cut can reuse the replacement
identifier when its span matches. The Polish Perrault variant keeps the full passage, so the
English cut moves to its own group.

## 6. Assess the choices of a branching story

Open [the Lighthouse Fork talk](../examples/lighthouse-fork-talk/narrative.yaml). In its
[scenes](../examples/lighthouse-fork-talk/orchestration/scenes.yaml), the decision in `SC004`
marks **Meet Tomas on the cliff** (`TR003`) as `expected` and the other two choices as `wrong`.
Each choice has feedback. The Polish script translates the feedback in `record_overlays` under
each choice's `TR###` identifier. In the
[delivery variants](../examples/lighthouse-fork-talk/delivery/variants.yaml), **The Direct
Pier** (`DLV005`) sets `choice_assessments: hidden`, so readers of that delivery show neither
assessments nor feedback. At an assessed decision every choice is assessed, and at least one is
expected.

## What each delivery performs

A reader of one delivery uses its language, its scene order and its passage edits. Wording
options, production notes and source cue labels stay available to editors and staff but are not
performed. A hidden assessment stays in the story graph for other deliveries.

## Which release to declare

Keep the example’s `schemaVersion: 1.8.13` in `narrative.yaml`. These fields require a declaration of 1.8.12 or newer. With the 1.8.12
validator, a model that has no declaration or declares an older release fails with
`release_feature_unsupported` for each field, also with `--compat`. A model that declares 1.8.10
or 1.8.11 and uses none of these fields passes with a `schema_version_outdated` warning. In
1.8.10 through 1.8.12, malformed dates, timestamps and URLs produce warnings with a file and
field and leave exits unchanged.

The 1.8.11 validator fails a model that declares 1.8.12. It reports that the model targets a
newer release and rejects the new fields as schema errors. With `--compat`, it reports them as
warnings and exits 0 without reading them, so use the 1.8.12 tools to check these models.

## Update a model and return to 1.8.11

Run `npm run schema:update -- <model-root> --dry-run` to preview an update. A declared 1.8.10 or
1.8.11 model needs only a release declaration change. Specify `--output <new-root>` to write the
validated copy. No tool moves a model to an older release. To return to 1.8.11, work on a copy
and remove what 1.8.11 cannot express:

| 1.8.12 content | Change for 1.8.11 | Risk |
| --- | --- | --- |
| New interaction kinds, expected answers, join-in fields, caused events, anchors, directions | Rewrite as an older kind with a prompt, or remove | An anchor-only interaction needs its prompt copied from the speech. The interaction loses its place in the block sequence. |
| `audience_agent` | Remove | The audience is no longer credited in the event. |
| Sound cues, `sung`, name forms, source cue labels, wording options, production notes | Remove | The performed text stays. Keep the annotations elsewhere if staff need them. |
| `speaker_refs` | Choose one `speaker_ref`, or split into consecutive speeches | One speaker keeps the credit, or the turn count and spoken duration change. |
| `in_story_off_stage` | Use `mentioned`, or remove the appearance | `on_screen` would create a visible entrance. |
| `cast_tracks` | Remove | The doubling plan is lost. |
| Choice assessments, feedback and `choice_assessments` | Remove, with feedback overlays | Every delivery shows the plain story. |
| `block_edits` | Rematerialize the cut as authored scenes | See below. |

### Why a cut needs authored scenes

In 1.8.11 a delivery variant selects, orders and times scenes but cannot change a scene's blocks:
different content needs a different scene. An omit or replace edit plays a sequence that no
scene of the screenplay holds. Deleting the edits makes the delivery play the full passage again
without an error, which changes what the audience hears and how long it takes. To keep the cut in
1.8.11, add a scene for it. Give the scene its own identifier, screenplay blocks in the cut's
order, script words for each block in each language, and the appearances and story events it
needs. Then select that scene in the variant in place of the original. Repoint any claim,
picture or title that refers to the original scene for that delivery.

Run `npm run validate -- --model <model-root>` after each change.
