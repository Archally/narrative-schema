# Harbour Patrol (Branching Bilingual Story Example)

A ten-scene branching story (`N001`, **English `en-US`** and **Polish `pl-PL`**) about a missing harbour ferry, an unchecked permit, and Mira's choice between a public inquiry and a quiet repair.

## What it demonstrates

- **Threads by role**: two main threads (`THD001`, `THD003`), one subplot (`THD004`), and one unclassified thematic thread (`THD002`).
- **Groups and bounded membership**: the Harbour Patrol (`CHR005`) belongs to the Harbour Authority (`CHR006`), Henrik (`CHR002`) leads the Patrol until his resignation (`EVT008`) on the public inquiry route, and Mira (`CHR001`) moves from member to leader at that same event; on the quiet repair route, the resignation does not occur.
- **Facts about groups and false beliefs**: `FCT002` names the Harbour Patrol as its subject; wreckage in `SC001` leaves both Mira and the audience believing the ferry sank (`FCT001`), until Mira learns the truth on the headset in `SC003` and the audience learns it in `SC004`.
- **Headings, route closings, and voices**: `SC004` moves from Fog Cove into the Ferry Cabin and back out under a heading without a time; `SC005` closes into Authority Hall or Outer Breakwater by route; `SC001`, `SC008`, and `SC009` use numbered Patrol voices (`Patroller` / `Strażnik`), and `SC001` adds an unnamed radio dispatcher cue in each language.
- **Alleged events, full names, obstacles, and answered promises**: `EVT002` is an unproven sabotage rumour recounted by `EVT003`; Mira and Henrik carry full name forms; Mira abandons launching the cutter in `SC003` because of fog and a falling tide; `PRM001` closes in `SC004` when `FCT001` is revealed.

Po polsku: dziesięcioscenowa, rozgałęziona opowieść dwujęzyczna o zaginionym promie Albatros, pominiętym przeglądzie i wyborze Miry między jawnym dochodzeniem przed Zarządem Portu a cichym odholowaniem statku. W zależności od obranej drogi Henryk składa rezygnację i oddaje Mirze dowództwo Patrolu Portowego albo zachowuje stanowisko.

## Validate and render

From the repository root (after `npm ci`):

```sh
npm run validate -- --model examples/harbour-patrol
npm run check:semantic -- examples/harbour-patrol --strict
```

See also: [Harbour Watch exercise](../harbour-watch-exercise/) and [all examples](../README.md).
