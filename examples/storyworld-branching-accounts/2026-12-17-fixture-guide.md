# The Garden Plan

The English (`en-US`) deliveries follow two routes through the same story. At the garden gate, Ada and Ben pursue opposing objectives, Ada has an inner conflict, and Ren narrates while the viewpoint follows Ada. Ada and Ben give different accounts of the same fact on both routes.

From the package root, validate the example and save the route report.

```sh
npm run --silent validate -- --model examples/storyworld-branching-accounts --json > garden-plan.json
```

In `story_deliveries`, compare Attic (`DLV001/PTH001`) and Market (`DLV002/PTH002`). Use the report for the visit and knowledge results and the linked YAML for the scene annotations.

| Delivery and route | Visit | Scene | What to check |
| --- | --- | --- | --- |
| `DLV001/PTH001` Attic | 2 | `SC002` Where to look | All three annotations are omitted at `scenes[1]`. Expect no objective, viewpoint or account to be inferred. |
| `DLV001/PTH001` Attic | 4, arriving via `TR004` | `SC005` At the garden gate | Read both objectives and opposing characters, Ada's inner conflict, Ada's viewpoint and both accounts. |
| `DLV002/PTH002` Market | 4, arriving via `TR005` | `SC005` At the garden gate | Expect the same authored answers at this visit, even though Ada has only learned the fact on the Attic route. |
| Both routes | 5 | `SC006` The next morning | Ada asserts the same fact again at `scenes[5].accounts[0]`. This is a separate telling. |

Paths below are zero-based. Scene fields are in [orchestration/scenes.yaml](orchestration/scenes.yaml), and cast and fact declarations are in [knowledge/storyworld.yaml](knowledge/storyworld.yaml).

| Check at `SC005` | Expected reader answer | Source |
| --- | --- | --- |
| Scene objectives | Ada (`CHR001`) wants to post the garden plan before the neighbours leave. Ben (`CHR002`) wants to keep it off the noticeboard until they can discuss it. Each names the other as opposing their own objective. | `scenes[4].scene_intents[0]` and `[1]`, including `opposed_by_character_refs[0]` in each row. Names resolve through `characters[0]` and `[1]`. |
| Inner conflict | Ada wants to post it now but worries Ben will walk away from the project. | `scenes[4].scene_intents[0].inner_conflict` |
| Focal character and narrator | The mode is internal and the scene follows Ada's access. Ren (`CHR003`) narrates the scene. | `scenes[4].viewpoint.mode` and `.character_ref`, `characters[2].story_role`, and `scenes[0].blocks[0].speaker_ref` in [orchestration/screenplay.yaml](orchestration/screenplay.yaml) for voice-over block `SB001`. |
| Competing accounts | Ada asserts and Ben denies “The council approved the garden plan on Monday.” Keep both names and stances beside the same fact (`FCT001`). | `scenes[4].accounts[0]` and `scenes[4].accounts[1]`, each with `source_character_ref`, `fact_ref` and `stance`. The statement is at `story_facts[0].statement`. |

The example deliberately omits cast appearance records for Ada (`CHR001`) and Ben (`CHR002`) at the garden gate (`SC005`). Compare the appearance records in [the storyworld](knowledge/storyworld.yaml) with Ada and Ben's on-screen dialogue in screenplay blocks `SB002` and `SB003`.

## Route control

The audience learns `FCT001` at visit 1 on both routes through `EVT001` (`story_events[0].reveals_facts[0]`). On Attic, Ada learns it at `SC003`, visit 3, through `EVT002` (`story_events[1].reveals_facts[0]`). That satisfies `EVT003` at `SC005`, visit 4. On Market, Ada still lacks modeled knowledge at visit 4, while the audience retains the fact. The two accounts in `SC005` and the later assertion in `SC006` leave the story fact and disclosure rows unchanged.

To check whether the accounts affect what Ada knows, copy the example to a scratch folder and remove `story_events[2].on_transitions` from its `knowledge/storyworld.yaml`. This applies Ada's knowledge requirement at `EVT003` to both routes. Run the same validator command with `--model` pointing to the copy and save the report. Remove the `accounts` arrays from `SC005` and `SC006` in the copy and rerun the validator into a second report. Compare `story_deliveries` in the two reports. Attic satisfies the requirement in both runs. Market reports `fact_not_known_before_need` at `story_events[2].requires_known_facts[0]` with reason `unrevealed_on_route` in `story_knowledge.findings` in both runs.
