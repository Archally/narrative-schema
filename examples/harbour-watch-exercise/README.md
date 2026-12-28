# Exercise: Mark a Group, Add a Member, and Record a False Belief

Use the three-scene starting outline in this folder (`examples/harbour-watch-exercise`) and compare your edits against the worked solution in [`solution/`](solution/narrative.yaml). Run commands from the checkout root.

## Starting outline

Make a disposable copy so the starting folder stays clean:

```sh
cp -R examples/harbour-watch-exercise examples/my-harbour-watch
npm run validate -- --model examples/my-harbour-watch
npm run check:semantic -- examples/my-harbour-watch --strict
```

Both commands exit 0 with zero errors and zero warnings.

## Tasks

Open `examples/my-harbour-watch/knowledge/storyworld.yaml` and make three changes:

1. **Mark the group.** On `CHR003` (Harbour Watch), add `is_group: true`.
2. **Add a member.** Add a `character_relations` list with `CRL001` stating that `CHR002` (Bram, `from_character_ref`) is `member_of` `CHR003` (Harbour Watch, `to_character_ref`). The worked solution also gives a reason in the optional `basis`.
3. **Record the false belief.** On `EVT001` (the green flare in `SC001`), add `false_beliefs` for `FCT001` with the belief `"The signal tower lantern ran out of oil."` held by both `audience: true` and `character_refs: [CHR001]`.

## Check your work

```sh
npm run validate -- --model examples/my-harbour-watch
npm run check:semantic -- examples/my-harbour-watch --strict
```

Expect exit 0, zero warnings, and zero strict semantic issues. Compare your edited `knowledge/storyworld.yaml` with [`solution/knowledge/storyworld.yaml`](solution/knowledge/storyworld.yaml).

| Check | Expected result |
| --- | --- |
| Group membership | `CHR002` (Bram) is a direct member of `CHR003` (Harbour Watch), with no end event recorded. |
| False belief | Both Lena (`CHR001`) and the audience hold the mistaken belief after `EVT001` (`SC001`), and both beliefs end when `EVT002` (`SC003`) reveals `FCT001`. |

See also: [Harbour Patrol](../harbour-patrol/) and [all examples](../README.md).
