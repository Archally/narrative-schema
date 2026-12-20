# Model a stage performance in Narrative 1.8.11

Open [Little Red Riding Hood on stage](../examples/stage-show/narrative.yaml). It uses the
same cast and story events for two tellings, with delivery scripts in English and Polish.

1. In [audience intent](../examples/stage-show/intent/intent.yaml), find the **stage performance**
   format and the intended **audience age range** of four to nine years. Give either age bound,
   or both. When both are present, put the younger age first.
2. In [delivery variants](../examples/stage-show/delivery/variants.yaml), find the **Perrault**
   variant and its **booked** duration basis. In [scenes](../examples/stage-show/orchestration/scenes.yaml),
   find **A red head covering**, whose one-minute timebox is an estimate based on the rehearsal
   draft. Both the variant duration and the scene timebox can carry a note about their basis.
   To budget the opening differently for one variant, set a **scene timebox override** in that
   variant. The new minutes apply to that variant and clear the effective timebox basis and
   note from the scene. The scene keeps its own timebox for other variants.
3. In [evidence](../examples/stage-show/knowledge/evidence.yaml), find the **Double casting**
   web page. Its citation names the article, its publisher is Folger Shakespeare Library, and
   its URL takes the reader to the source. When editing web evidence, keep the page title,
   citation, publisher and URL with that record.
4. In the [story events](../examples/stage-show/knowledge/storyworld.yaml), find **The wolf takes
   the short road** and its dependency on **The wolf learns the destination**. In a copy of the
   model, try replacing that bare reference with a typed entry that names the same earlier event
   and sets its kind to **necessary condition** (`necessary_condition`). A **cause** (`cause`)
   contributes to producing the later event. A **motivation** (`motivation`) gives a character
   a reason for a decision or action. Name an earlier event only once per dependency list.
   Both reference styles satisfy an explicit prerequisite expectation
   (`prerequisite_expected`). The optional file-order advisory applies to runs of bare
   references, with typed entries breaking a run.

## Validate or update a model

Run `npm run validate -- --model examples/stage-show` from the package checkout. The stage-show example
declares 1.8.11. A model using typed dependencies must declare 1.8.11.
The 1.8.11 validator reports `release_feature_unsupported` for a typed entry when the
model lacks a release declaration or declares an older supported release. Use the 1.8.11 tools when adding these fields.

With the 1.8.11 tools installed, run `npm run schema:update -- <model-root> --dry-run` to
preview an update. A 1.8.10 model needs only a release declaration change to move to 1.8.11.
Specify `--output <new-root>` to write the validated copy.

In both 1.8.10 and 1.8.11, malformed dates, timestamps and URLs in fields with those format
requirements produce warnings with a file and field location. Those warnings leave strict
and compatibility validation exits unchanged.
