# Migrate a Narrative model to 1.9.0

A model pinned to 1.8.x still uses its declared release. For an unpinned model with a `planes` manifest, write `schemaVersion: "1.8.15"`, check it on that release and migrate a copy when ready. An unpinned model already laid out for 1.9.0 should declare `schemaVersion: "1.9.0"`. A pin selects validation rules. It does not convert the files.

## Preview and check a copy

From the package checkout after `npm ci`, pass the path to your existing model and choose a new destination.

```sh
npm run schema:update -- ../my-story --dry-run --json
npm run schema:update -- ../my-story --output ../my-story-190
npm run validate -- --model ../my-story-190
```

With the Archally Pro CLI, run these equivalent commands from the parent of the existing `my-story` folder.

```sh
nr migrate ./my-story --to 1.9.0 --dry-run --json
nr migrate ./my-story --to 1.9.0 --out ./my-story-190
nr validate ./my-story-190
```

The preview lists renames, refusals and link changes without writing files. Read `one_sided_links` for evidence or illustration relationships written on only one side of the source model. Each row says which relation it is, the two endpoints and which side held it. The copy keeps the relationship on its canonical side so it can be read in both directions. Check `link_order_changes` for removed lists whose order or duplicates change. Refusals leave the source intact. Resolve each named conflict before retrying.

## Move to filename discovery

A Narrative model has planes, which group one kind of authoring concern. In a 1.9.0 manifest, the folder names `intent`, `knowledge`, `orchestration`, `delivery`, `assurance` and `presentation` are reserved for the six planes. The chapters on [authoring a 1.9.0 model](2026-12-28-author-a-narrative-1-9-0-model.md) describe what each holds and where files go.

Migration replaces the `planes` pointers with filenames. It names scripts by language and carries the main script's language into `primary_language`. Keep one owner per layer or script language across the model. An extra file, such as `fog.scenes.yaml`, carries entries for the same layer. Put files at the root, directly in their reserved plane folder or directly in a slice named in `slices`. The file extension may be `.yaml` or `.yml`. An unrecognized YAML file or a stray folder containing model YAML is an error. For a model split across scene files, keep every scene ID once in `linear_scene_order` in `scenes.yaml`. Going from one file to two adds the order in the same edit. Going back to one puts the rows in that order and drops the extra list. Validate the composed model, including fragments.

A deck that keeps authored slides moves its binding from `planes.delivery.slides` to top-level `slides`. Keep the bound file. Its slide wording, layout and build steps cannot be recovered from scenes. It is read as authored input. A loose unbound slide file is unread YAML. Treat a saved snapshot as an archive outside the model folder. Either a bound deck or a deck built from `deck_projection` can set `read_alone: true` on its variant, with `duration_minutes` measured as reading time. Film and posts variants have their own delivery settings.

## Keep each fact where the reader can find it

| 1.8.x value | 1.9.0 source |
| --- | --- |
| `evidence[].backs_claims` | `claims[].evidence_refs`. Read the reverse relation from the same link. |
| `claims[].asset_refs` | `assets[].illustrates.claims`. |
| `concepts[].illustrated_by_assets` | `assets[].illustrates.concepts`. |
| Scalar `presence` and optional `presence_sequence` on a character's appearance | `scenes[].appearances[]` holds the character and the ordered `presence` list, including single-value lists. Readers derive the strongest value when needed. The old scalar must agree with the strongest sequenced value: `on_screen`, `heard`, `in_story_off_stage`, `mentioned` in descending order. |
| `scenes[].sequence.prev` and `.next` | Neighbours in the scene order. Any saved neighbour must agree with that order for migration. |
| `variants[].scene_selection.scene_ids` beside `path_ref` | The path's first visits, in order. Keep `scene_ids` for a variant with its own selection and no path. |
| `scenes[].duration_seconds` with one or more screenplay segments all timed | Sum of segment durations in milliseconds, with each segment rounded to the nearest millisecond. Keep the written duration when the scene still needs a measured length and the sum is unavailable. |
| `film.shots[].scene_ref` beside `spans` | Scene of the shot's contiguous forward line span. A span must stay within one scene. Keep `scene_ref` on shots without spans. |

Presence lives on the scene independently of the cast required by any event. Migration also moves an appearance-note translation into the scene's row in `script.record_overlays`, matching the character and set of arrival transitions. The same list can translate `false_beliefs[].belief` by fact and audience or character scope and `scene_intents` wording by character. The original model still owns who believes what and how an objective turns out.

When a tool edit makes a saved value calculable, it removes an equal value in the same write. This covers setting `path_ref`, assigning shot `spans` and timing the last untimed segment. When the saved and calculated values differ, the tool reports both values and refuses the entire edit. Review the saved value and the proposed change together before retrying. When editing YAML by hand, update the related fields together before validation.

## Repair dates and links

In 1.9.0 malformed values in these fields are validation errors. The right-hand values show the required shape. Substitute your actual values, and omit an optional date or timestamp if you do not know it.

| Field | Rejected | Accepted |
| --- | --- | --- |
| `evidence[].accessed_on` | `14 March 2026` | `2026-03-14` |
| `variants[].date` | `2026-02-30` | `2026-02-28` |
| `generation.created_at` | `2026-03-14 09:00` | `2026-03-14T09:00:00Z` |
| `generation.updated_at` | `2026-03-14T09:00:00` | `2026-03-14T09:00:00+01:00` |
| Claim `x-sources[]` | `the workshop diary` | `urn:isbn:9780000000001` |
| Concept `x-sources[]` | `www.example.org/clock` | `https://www.example.org/clock` |
| Asset `x-sources[]` | `clock drawing` | `https://www.example.org/drawing` |
| `script.posts[].call_to_action.url` | `mailto:ida@example.org` | `https://www.example.org/tickets` |

Quote dates and timestamps in YAML to make the intended strings explicit. Timestamps need a `T` separator and a `Z` or signed hours-and-minutes offset. Source URIs need a scheme. A post's call to action needs an absolute HTTP or HTTPS link with a valid host.
