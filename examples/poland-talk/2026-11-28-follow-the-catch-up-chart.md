# Follow the catch-up chart to its source

The catch-up chart shows Poland’s GDP per person rising from 44 to 81 on a scale where the EU average is 100. The values are adjusted for differences in prices. Start with this chart when sharing the example on its own.

1. Find the catch-up slide hook on `SC003` in the [deck projection and scenes](orchestration/scenes.yaml). Its picture uses the [catch-up chart specification](visuals/gdp-catch-up.en-US.yaml).
2. Find its scene, `SC003`, in the [story](orchestration/scenes.yaml). The scene makes the claim labeled `CLM001` in the [claims](knowledge/claims.yaml).
3. Follow the claim to `E001` through `E007` in the [evidence](knowledge/evidence.yaml). The first six records identify the plotted observations. The last explains the EU reference line. Open Eurostat’s table from any of the records.

## Try it on paper

Before presenting, print one copy of the [A4 story map](visuals/story-map.a4.en-US.svg) per person; the Polish talk uses [its Polish copy](visuals/story-map.a4.pl-PL.svg). On slide 18, give listeners ninety seconds to circle the step for the catch-up chart, write its claim in one sentence, and note what evidence they would ask for. Use slide 19 to check their path together.

## Check a change in a copy

From the root of the standalone Narrative repository, with its dependencies available, run these checks:

```sh
exercise_dir=$(mktemp -d)
cp -R examples/poland-talk "$exercise_dir/poland-talk"
talk_copy="$exercise_dir/poland-talk"
npm run validate -- --model "$talk_copy"
npm run check:semantic -- "$talk_copy" --strict
```

Both checks should pass. In the copy’s `knowledge/claims.yaml`, change `E001` to `E999` in `CLM001`’s `evidence_refs`. Run the validator again. It should report a missing reference and exit with code 1. Restore `E001` and rerun the two checks.

A passing link check lets you find a source. Read that source and compare it with the wording before you change what the slide says.
