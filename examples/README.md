# Worked examples

[Single-Source Narrative Delivery](public-deck/narrative.yaml) is a synthetic deck model that illustrates how claims and evidence connect to scenes. Its 1.8.15 manifest lists the model files. The 1.9.0 examples below discover their documents by filename.

[Revise a claim and validate the deck](walkthrough/2026-11-25-revise-a-claim.md).

[Lighthouse Ladder](storyworld-linear/narrative.yaml) is a four-scene example with two characters and two story events.

[The Paper Boat](story-minimal/narrative.yaml) is an untimed reading outline with two scenes, one character and one story event. Its intent, storyworld and scenes form a reading outline without a script, concepts or claims.

[Poland and the core of Europe's economy](poland-talk/narrative.yaml) is a two-language talk whose claims each trace to public statistics. Its English deck is marked for independent reading (`read_alone`). [Follow the catch-up chart to its source](poland-talk/2026-11-28-follow-the-catch-up-chart.md).

[Little Red Riding Hood](little-red-riding-hood/narrative.yaml) models Perrault's 1697 telling and the Grimms' 1812 first episode as two tellings of one storyworld. The Perrault tellings show an event pair that supports a theme and use `fall` with English and Polish shape explanations; the Grimm tellings use `fall_rise` with matching explanations. The storyworld and Perrault's errand also demonstrate `stated`, `inferred`, and `assumed` certainty grades with written bases and evidence citations. [Record certainty and run story checks](../docs/2026-12-26-author-certainty-and-checks.md). [Follow the theme and shapes](../docs/2026-12-22-author-theme-and-shape.md). [Source coverage and act index](little-red-riding-hood/2026-11-27-source-coverage.md).

[Lighthouse Fork](storyworld-branching/narrative.yaml) is a branching story in which the reader chooses a route; each scene, arrival and decision names its picture. [The Lighthouse Fork talk](lighthouse-fork-talk/narrative.yaml) explains how its choices and endings work. It assesses the storm decision's choices with translated feedback, and one of its deliveries hides the assessments.

[The Garden Plan](storyworld-branching-accounts/2026-12-17-fixture-guide.md) follows two routes through a story with opposing objectives, a focal character and differing accounts of a fact.

[Harbour Patrol](harbour-patrol/narrative.yaml) is a ten-scene bilingual branching story (`en-US` and `pl-PL`) about a missing ferry and an unchecked permit. It uses thread roles, nested groups with event-bounded leadership and membership, a fact about a group, false beliefs that end at different moments for Mira and the audience, an alleged rumour event, inline scene headings with and without a time, route closings, numbered group voices and an unnamed radio cue, full names, an abandoned objective with an obstacle, and a promise answered by a fact. The Polish script translates a false belief and a scene objective and obstacle in `record_overlays`.

[The Harbour Watch exercise](harbour-watch-exercise/README.md) provides a three-scene starting outline (`harbour-watch-exercise/narrative.yaml`) and a worked solution (`harbour-watch-exercise/solution/narrative.yaml`) for marking a group, adding a member, and recording one mistaken belief.

[Little Red Riding Hood on stage](stage-show/narrative.yaml) models two tellings with scripts in
English and Polish. The [stage performance walkthrough](../docs/2026-12-20-narrative-1-8-11-stage-performance.md)
follows an audience age range, a booked variant, a scene timebox and a web page citation. The
[stage interactions walkthrough](../docs/2026-12-21-narrative-1-8-12-stage-interactions.md)
adds audience participation, cues, joint speech, performer tracks and a passage cut to a copy of
the example.

The three talks ship the pictures their slides point at, in English (`en-US`) and Polish (`pl-PL`): the charts, map, story maps, cards and file excerpts under `poland-talk/visuals/`, the cards under `little-red-riding-hood/visuals/` and the flow details `lighthouse-fork-talk/flow-*.svg`. They were drawn from the models and their chart specifications by Archally Pro's deck builder. A picture copies model text, so after you change a model its pictures keep the earlier text until they are drawn again. The fonts embedded in these pictures are listed with their licence in the repository's NOTICE.

The illustrations in `little-red-riding-hood/media/`, `storyworld-branching/media/` and `lighthouse-fork-talk/media/` were generated locally from text prompts with the FLUX.2 [klein] 4B model, whose weights are released under Apache-2.0. They are distributed with the examples under the repository's Apache-2.0 licence.
