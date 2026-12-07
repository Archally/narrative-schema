# Lighthouse Fork `N001`

Keep the lighthouse beam lit through the storm.

**Audience**: intermediate, engineer

## Goals

- Explain how the lighthouse beam is restored. `G001`

## Scenes

### Harbour at dawn `SC001`

- **Role**: hook
- **Cast**: Mara `CHR001` (on screen)
- **Cast**: Tomas `CHR002` (mentioned)

### The storm warning `SC002`

- **Role**: setup
- **Cast**: Mara `CHR001` (on screen)
- **Cast**: Tomas `CHR002` (heard)
- **Cast**: Tomas `CHR002` (on screen) on Meet Tomas on the cliff `TR003`
- **Event**: The lamp's lens cracks `EVT001`
- **Event**: Tomas hands over the spare lens `EVT003` on Meet Tomas on the cliff `TR003`

### At the lighthouse `SC003`

- **Role**: turn
- **Cast**: Mara `CHR001` (on screen)

### The lamp is relit `SC004`

- **Role**: payoff
- **Claim**: A spare lens restores the beam `CLM001`. **Supporting evidence**: Entry workshop syllabus `E001`
- **Cast**: Mara `CHR001` (on screen)
- **Cast**: Tomas `CHR002` (on screen)
- **Event**: The lamp is relit with the spare lens `EVT002`

### Dark harbour fallback `SC005`

- **Role**: close

## Choices and endings

**Entry**: Harbour at dawn `SC001`

```mermaid
flowchart TD
  scene1["Harbour at dawn"]
  scene2["The storm warning"]
  scene3["At the lighthouse"]
  scene4["The lamp is relit"]
  scene5["Dark harbour fallback"]
  scene1 -->|"Storm arrives (default)"| scene2
  scene2 -->|"Go straight along the pier (choice)"| scene3
  scene2 -->|"Meet Tomas on the cliff (choice)"| scene3
  scene3 -->|"Fit the spare lens (conditional choice)"| scene4
  scene3 -->|"Wait out the storm (default)"| scene5
  scene2 -->|"Stay in the harbour (choice)"| scene5
```

- **Ending**: Beam restored `relit` at The lamp is relit `SC004`
- **Ending**: Harbour dark `dark` at Dark harbour fallback `SC005`

## Not shown

Counts cover indexed model records, delivery scripts, story decisions and state variables. Listed types have at least one omitted record.

| Record type | Modeled | Omitted |
| --- | ---: | ---: |
| asset | 8 | 8 |
| concept | 3 | 3 |
| delivery script | 2 | 2 |
| location | 4 | 4 |
| packet | 3 | 3 |
| scene segment | 2 | 2 |
| screenplay block | 21 | 21 |
| story decision | 2 | 2 |
| story path | 2 | 2 |
| story state variable | 1 | 1 |
| variant | 5 | 5 |
