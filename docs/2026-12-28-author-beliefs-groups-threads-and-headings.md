# Record false beliefs, groups, thread roles and mid-scene headings

Narrative 1.8.15 lets a story author record who is mistaken about a story fact, model groups with event-bounded membership and leadership, rank plot threads, link a dramatic promise to its answering fact, record scene objective outcomes and external obstacles, and write mid-scene screenplay headings and unnamed voices.

A Narrative model is divided into planes, where each plane holds one kind of knowledge about the narrative: **Knowledge** holds the storyworld (characters, groups, relations, facts and events), **Orchestration** orders scenes, threads, promises and screenplays, **Delivery** holds language scripts and variants, and **Presentation** stands beside the manifest planes to hold generated deck and film output and visual configuration.

Every example below is quoted from [Harbour Patrol](../examples/harbour-patrol/narrative.yaml).

## Model groups, bounded membership and full names

In **Knowledge** (`knowledge/storyworld.yaml`), mark a collective entry in `characters` with `is_group: true`. Keep each named member as a separate character. Record membership with `kind: member_of` and leadership with `kind: leads` in `character_relations`, pointing from the member or leader (`from_character_ref`) to the group (`to_character_ref`). A group can belong to a larger group, and `leads` includes membership for its interval, so one `leads` entry is enough.

Use optional `starts_with_event_ref` and `ends_with_event_ref` on `member_of` and `leads` to bound membership by story events (told or untold). Omitted start means held from the beginning; omitted end means no recorded ending. An explicit bound opens or closes the interval only on routes where that event occurs, including its start event and excluding its end event. `member_of` and `leads` do not use `shifts_in_scene_ref` or `on_transitions`.

To record a character's complete or official name, add a `name_forms` entry with `kind: full`.

```yaml
# examples/harbour-patrol/knowledge/storyworld.yaml
characters:
  - id: CHR001
    name: Mira
    name_forms:
      - { text: "Mira Halden", language: en-US, kind: full }
  - id: CHR002
    name: Henrik
    name_forms:
      - { text: "Henrik Dalen", language: en-US, kind: full }
      - { text: "Henryk Dalen", language: pl-PL, kind: full }
  - id: CHR005
    name: Harbour Patrol
    is_group: true
  - id: CHR006
    name: Harbour Authority
    is_group: true

character_relations:
  - id: CRL001
    from_character_ref: CHR005
    to_character_ref: CHR006
    kind: member_of
    basis: "The Harbour Patrol operates as the sea-safety arm of the Harbour Authority."
  - id: CRL002
    from_character_ref: CHR001
    to_character_ref: CHR005
    kind: member_of
    ends_with_event_ref: EVT008
    basis: "Mira serves as an officer in the Patrol until she assumes command."
  - id: CRL003
    from_character_ref: CHR001
    to_character_ref: CHR005
    kind: leads
    starts_with_event_ref: EVT008
    basis: "The Harbour Authority appoints Mira to lead the Patrol after Henrik steps down."
  - id: CRL004
    from_character_ref: CHR002
    to_character_ref: CHR005
    kind: leads
    ends_with_event_ref: EVT008
    basis: "Henrik commands the Patrol from the opening watch unless he resigns before the Authority."
```

On the Public Inquiry path (`PTH001`), Henrik resigns in `EVT008`, ending `CRL002` and `CRL004` and starting `CRL003`. On the Quiet Repair path (`PTH002`), `EVT008` never occurs, so Henrik keeps command.

## Record false beliefs, alleged events and fact subjects

In **Knowledge**, `story_facts[].about_character_refs` names the characters or groups a fact is about, separate from who knows it (`known_from_start`, `reveals_facts`).

On a story event, `false_beliefs` records a mistaken belief caused by that event: `fact_ref` (the true fact), nonblank `belief` (what is believed instead), and `audience: true`, `character_refs`, or both. An untold event can mislead only characters. Each recipient's belief ends when an actual event reveals the true fact to that recipient, or when a later false belief about the same fact replaces it. Record a character's spoken denial in `accounts` on the scene (as Karel denies `FCT002` in `SC006`), not in `false_beliefs`.

Mark an event whose truth the story leaves unresolved with `modality: alleged`, and record the act of reporting it as a separate actual event with `recounts_events`. An alleged event changes no story objects and confers neither knowledge nor a false belief.

```yaml
# examples/harbour-patrol/knowledge/storyworld.yaml
story_facts:
  - id: FCT001
    statement: "The ferry Albatross is anchored safely in Fog Cove with a jammed rudder."
    known_from_start:
      character_refs: [CHR003]
  - id: FCT002
    statement: "The Harbour Patrol approved the ferry's overdue permit without inspecting the rudder."
    about_character_refs: [CHR005]
    known_from_start:
      character_refs: [CHR002, CHR004]

story_events:
  - id: EVT001
    title: "Broken ferry planks wash onto North Quay"
    occurs_in: SC001
    location_ref: LOC001
    false_beliefs:
      - fact_ref: FCT001
        belief: "The ferry Albatross sank in the outer channel."
        audience: true
        character_refs: [CHR001]
  - id: EVT002
    title: "Someone cuts the ferry's rudder cable before sailing"
    untold: off_screen
    modality: alleged
    certainty: stated
  - id: EVT003
    title: "Karel brings a rumour of sabotage to Patrol House"
    occurs_in: SC002
    location_ref: LOC002
    required_characters: [CHR001, CHR002]
    recounts_events: [EVT002]
```

Mira learns `FCT001` in `SC003` (`EVT004`) while the audience stays misled until `SC004` (`EVT005`).

## Rank threads, answer promises and record scene outcomes

In **Orchestration** (`orchestration/scenes.yaml`), `plot_threads[].role` accepts `main` or `subplot` (omitted leaves the thread unclassified). A story can have several `main` threads; `role` ranks a thread, the order of the list sets the display order, and neither chooses `graph.main_path`.

On a dramatic promise with `expectation: answer`, `answer_fact_ref` names the `FCT###` fact that answers the promise. Archally Pro checks that the audience learns that fact by the end of the first closing visit (`promise_answer_not_revealed`).

On a scene's `scene_intents`, `objective_result` records where the objective stands at the end of the scene (`achieved`, `failed`, `abandoned` or `open`; omit if unrecorded or route-dependent) and `obstacle` records a non-person external constraint (use `opposed_by_character_refs` for people and `inner_conflict` for internal struggle).

```yaml
# examples/harbour-patrol/orchestration/scenes.yaml
dramatic_promises:
  - id: PRM001
    prompt: "What happened to the ferry Albatross?"
    opened_in_scene_ref: SC001
    expectation: answer
    closed_in_scene_refs: [SC004]
    answer_fact_ref: FCT001
    basis: "Broken planks wash onto North Quay right as the radio reports the ferry overdue."

plot_threads:
  - id: THD001
    label: "The missing ferry"
    role: main
    scene_refs: [SC001, SC003, SC004, SC008, SC009]
  - id: THD002
    label: "Duty and silence"
    scene_refs: [SC002, SC005, SC009, SC010]
  - id: THD003
    label: "The unchecked permit"
    role: main
    scene_refs: [SC002, SC005, SC006, SC007, SC010]
  - id: THD004
    label: "Henrik's command"
    role: subplot
    scene_refs: [SC005, SC007, SC009, SC010]

scenes:
  - id: SC003
    title: "The narrow-band signal"
    scene_intents:
      - character_ref: CHR001
        objective: "Launch the rescue cutter into the outer channel."
        objective_result: abandoned
        obstacle: "Thick fog and a falling tide have closed the outer channel."
```

## Move places inside a scene and voice unnamed speakers

In **Orchestration** (`orchestration/screenplay.yaml`), a `kind: heading` block moves a scene to a new place or time without starting a new scene or segment. Its required `setting` takes `place`, `location_ref` and optional `time` (omitting `time` keeps the time in force and prints no time). A heading block cannot open a scene, must have played content under it, and has no wording entry in a language script (its location name comes from `record_titles`). Route closing blocks under `route_settings` (as in `SC005` for `TR005` and `TR006`) print their route heading instead.

For unnamed members of a group, add integer `speaker_member` (`>= 1`) beside a singular `speaker_ref` pointing to a group (`is_group: true`), without `line_ref`. The number is scene-local and credits the group as speaking and present without adding named members. For a voice outside the cast, omit `speaker_ref`, `speaker_refs` and `line_ref` on the speech block.

```yaml
# examples/harbour-patrol/orchestration/screenplay.yaml
  - scene_ref: SC001
    number: "1"
    setting: { place: exterior, location_ref: LOC001, time: dawn }
    blocks:
      - { id: SB002, kind: speech, speaker_ref: CHR005, speaker_member: 1 }
      - { id: SB003, kind: speech, speaker_ref: CHR005, speaker_member: 2 }
      - { id: SB005, kind: speech, delivery: voice_over }
  - scene_ref: SC004
    number: "4"
    setting: { place: exterior, location_ref: LOC004, time: morning }
    blocks:
      - { id: SB021, kind: action }
      - { id: SB022, kind: speech, speaker_ref: CHR001 }
      - { id: SB023, kind: heading, setting: { place: interior, location_ref: LOC003, time: continuous } }
      - { id: SB024, kind: action }
      - { id: SB028, kind: heading, setting: { place: exterior, location_ref: LOC004 } }
      - { id: SB029, kind: action }
```

In **Delivery** (`delivery/script.<lang>.yaml`), `character_wording[].member_cue` gives the singular cue printed before `speaker_member` (falling back to the localized group name when omitted). Every script that words a castless speech supplies `script.screenplay[].speaker_cue` without a `(V.O.)` or `(O.S.)` suffix, which the print formatter appends.

```yaml
# examples/harbour-patrol/delivery/en-US.script.yaml
script:
  character_wording:
    - character_ref: CHR005
      member_cue: Patroller
  screenplay:
    - block_ref: SB005
      speaker_cue: "Radio dispatcher"
      text: "North Quay, the Albatross missed the six o'clock buoy. No answer on channel sixteen."
```

In `delivery/pl-PL.script.yaml`, the same blocks use `member_cue: Strażnik` and `speaker_cue: "Dyspozytor radiowy"`.

## Diagnostics

| Code | Severity | Where it runs | Trigger |
| --- | --- | --- | --- |
| `membership_target_not_group` | `error` | Standalone validator and Archally Pro | A `member_of` or `leads` target lacks `is_group: true`. |
| `membership_cycle` | `error` | Archally Pro | Groups contain each other at the same time on a proven route. |
| `membership_ends_before_it_starts` | `warn` | Standalone (same event) and Archally Pro (route order) | A membership end event is at or before its start event. |
| `membership_stated_twice` | `warn` | Archally Pro | Two overlapping membership entries for the same pair on one route, including `member_of` beside `leads`. |
| `false_belief_with_reveal` | `error` | Standalone validator and Archally Pro | One event both reveals a fact to a recipient and gives that recipient a false belief about it. |
| `false_belief_after_knowledge` | `warn` | Archally Pro | A recipient receives a false belief about a fact they already know. |
| `screenplay_heading_without_content` | `error` | Standalone validator and Archally Pro | A written heading opens a scene or has no played block under it. |
| `screenplay_heading_has_words` | `error` | Standalone validator and Archally Pro | A language script supplies words for a heading block. |
| `speaker_member_without_group` | `error` | Standalone validator and Archally Pro | `speaker_member` targets a character without `is_group: true`. |
| `member_cue_without_group` | `error` | Standalone validator and Archally Pro | `member_cue` targets a character without `is_group: true`. |
| `speaker_cue_missing` | `error` | Standalone validator and Archally Pro | A script words a castless speech without `speaker_cue`. |
| `speaker_cue_with_cast_speaker` | `error` | Standalone validator and Archally Pro | A script adds `speaker_cue` to a speech that names a cast speaker. |
| `speaker_cue_without_speech` | `error` | Standalone validator and Archally Pro | A script adds `speaker_cue` to a block that is not a speech. |
| `promise_answer_not_revealed` | `warn` | Archally Pro | The audience has not learned `answer_fact_ref` by the end of the first closing visit. |

Existing rules also extend cleanly: `story_fact_unused` counts facts used in `false_beliefs` and `answer_fact_ref`, `event_cause_not_real` covers `alleged` events, and `storyworld_event_location_mismatch` accepts any heading place in force during the visit (or a location inside it).

## Try the exercise

Copy the three-scene starting outline in [Harbour Watch exercise](../examples/harbour-watch-exercise/README.md), mark `CHR003` (Harbour Watch) as a group, add `CRL001` (`CHR002` `member_of` `CHR003`), and add `false_beliefs` on `EVT001` for `FCT001`. Validate and compare with [`examples/harbour-watch-exercise/solution/`](../examples/harbour-watch-exercise/solution/narrative.yaml):

```sh
cp -R examples/harbour-watch-exercise examples/my-harbour-watch
npm run validate -- --model examples/my-harbour-watch
npm run check:semantic -- examples/my-harbour-watch --strict
```

See [Migrate to Narrative 1.8.15](2026-12-28-narrative-1-8-15-migration.md) for version pins and compatibility details.
