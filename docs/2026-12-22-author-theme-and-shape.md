# Author theme and shape in a story

## Show how the story supports its theme

Open [Little Red Riding Hood’s storyworld](../examples/little-red-riding-hood/knowledge/storyworld.yaml)
and find `thematic_throughlines`. In Perrault’s telling, the child tells the wolf where her
grandmother lives, and the wolf eats the child. These two events support the theme “Talking to
strangers costs the child her life.”

```yaml
thematic_throughlines:
- id: THM001
  statement: Talking to strangers costs the child her life.
  realizations:
  - cause_event_ref: EVT004
    consequence_event_ref: EVT008
```

Each realization names one cause and one consequence. For an event cause, trace the
consequence’s `requires_events` back to the cause. The chain can use bare event references
and typed dependencies. Each event must resolve uniquely and at least one link must
connect the two, directly or through other events. A telling supports the pair when it
includes both events. For a branching choice, use `choice_transition_ref` as the cause
and name a consequence that the choice attributes. Scenes, plot threads and claims can
point to the theme with `theme_refs`.

## Give each telling a shape

Open the [delivery variants](../examples/little-red-riding-hood/delivery/variants.yaml).
The English and Polish Perrault tellings use `fall`. The English and Polish Grimm tellings
use `fall_rise`. Both combined talks leave the shape absent.

Set `story_shape` to `rise`, `fall`, `fall_rise`, `rise_fall`, `rise_fall_rise` or
`fall_rise_fall`. A variant’s value takes precedence over the scenes document’s value.
If both omit the field, the telling has no declared shape. Keep `narrative_arc` for the
organization of the story or argument. Use `structure_framework` to name a beat vocabulary.

## Start with three documents

[The Paper Boat](../examples/story-minimal/narrative.yaml) declares an intent, a storyworld
and two untimed scenes. Keep `planes.knowledge.folder` in the manifest. Add a `concepts`
or `claims` file pointer when you have content for it. Omitted documents read as empty
collections. Declared files must resolve and references to terms and claims still need
targets. Intent still needs `north_star`.

Validate both examples from the package root.

```sh
npm run validate -- --model examples/story-minimal
npm run validate -- --model examples/little-red-riding-hood
```

## Declare the release

Set `schemaVersion: 1.8.13` in `narrative.yaml` to use event causes, story shapes or
optional concepts and claims. An older or omitted declaration keeps the corresponding
release requirements. See the [portable validator](../tools/validator/README.md#story-diagnostics)
for strict and compatibility results. To advance a valid model declared at 1.8.12, preview
the declaration change with `npm run schema:update -- <model-root> --from 1.8.12 --dry-run`.
Use `--output <new-root>` to write a validated copy.
