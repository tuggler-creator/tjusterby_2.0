# Tjusterby Tycoon

> **Östnyländsk kommunalpolitik i 3D.**

---

## Höjdpunkter

- **Levande 3D-diorama:** Byggt i Three.js utifrån OpenStreetMap-data. Dagen går över i natt och tillbaka (sol/måne-knappen växlar mellan dag, natt och dygnet runt), sommar blir vinter (löv/snöflinga-knappen: sommar, vinter eller årstiderna som växlar), och pendlarna kör till jobbet på dagen och hem igen.
- **Politik & press:** Ge kuvert, ordna korvgrillfester och bjud fullmäktige på hummermiddag.
- **Syntetiserad ljudbild:** Ljudeffekter, bilradio och kamerastyrd ambiens.

---

## Kom igång

Kör `start.cmd` (Windows) eller `./start.sh` (macOS och Linux).

Eller:

```sh
bun install          # Dependencies
bun run dev          # Development server (asset editor: /editor.html)
bun run build        # Vite build
bun test             # Run all tests
```

> [!TIP]
> **Utvecklarläge (`?dev`):** Öppna spelet med `?dev` i adressen (t.ex. `http://localhost:5173/?dev`) eller växla under *Inställningar → Utvecklarläge* för oändliga resurser och en separat sparfil.
> - **Shift + klick** på en lastbil eller buss skickar tillbaka fordonet till depån respektive busstationen.
> - **B** visar och döljer fordonens kollisionsboxar.
> - **Felsökningsläge** (under *Inställningar*, syns bara i utvecklarläget) sätter ut alla fordon kartan rymmer och visar vägarna, rutterna och kollisionsboxarna. En färgad romb över ett fordon visar varför det står (rött: rödljus, gult: väjer, blått: kö). Klicka på ett fordon, även en vanlig bil, för att följa det och se dess väg framåt, mål och status. Mätaren i hörnet kan fällas ihop. *Stresstest* (1×, 2×, 3×) sätter ut fler fordon än taket i vanligt spel, och lika många gånger fler bilar.
> - Felsökningsläget för också en **trafiklogg**: varje korsning har ett id (K1, K2 …) på kartan, fordonen och rutterna har id:n (BUS-3, TANK:snigel-1 …), och mätaren visar var det köat mest. *Spara logg* frågar först vad du såg och visar sedan allt som JSON att kopiera (och klistra in i chatten) eller ladda ner med instruktioner för den som läser filen (en människa eller en annan AI-agent); *Nollställ* börjar om. I felsökningsläget kan spelet inte sluta illa: inget fängelse, inget sabotage av Albert och inget sista gem (men vinsten går fortfarande).

---

## Filstruktur

```text
tjusterby/
├── src/
│   ├── game.js                     # Spelregler, siffror och projekt
│   ├── main.js                     # Gränssnitt, panel, sparfiler och slutscener
│   ├── paper.js                    # Borgåbladet: nyheter, insändare och extraupplagor
│   ├── icons.js                    # SVG-ikoner för byggnader och etappmål
│   ├── sound.js / radio.js         # Syntetiserat ljud, ambiens och bilradio
│   ├── style.css                   # Layout, frostat glas, färgteman och mobilvy
│   ├── data.js / mapdata.js        # Geografi och OpenStreetMap-data (Borgå–Sköldvik)
│   ├── data-lovisa.js              # Handplacerad geografi och etiketter för Lovisa
│   ├── mapdata-lovisa.js           # Genererad OpenStreetMap-data för Lovisa
│   ├── assets/                     # 3D-modeller
│   │   ├── buildings/              # Hus, domkyrkan, Kungsporten, raffinaderiet m.m.
│   │   ├── vehicles/               # Fordonsmodeller samt registret i models.js
│   │   ├── machines/               # Grävmaskiner och arbetsmaskiner
│   │   ├── nature/                 # Träd, stenar, båtar, måsar och höbalar
│   │   ├── people/                 # Invånare, demonstranter och fiskare
│   │   ├── lovisa/                 # Landmärken i Lovisa
│   │   └── tabletop/               # Tärningar, spelpengar, reservhus och kompass
│   ├── editor/                     # Modellredigeraren (editor.html, bara på utvecklingsservern)
│   └── world/                      # 3D-dioramat i Three.js
│       ├── index.js                # Renderer, ljus, kamera, interaktion och kartbyten
│       ├── lovisa.js               # Lovisa-kartan: stad, hamn, kärnkraftverk och upplopp
│       ├── terrain.js              # Terrängmesh, marktextur, vatten och bordsskiva
│       ├── land.js / geo.js        # Höjdfält, avståndsfält, tomtplatser och geometri
│       ├── frame.js / tabletop.js  # Träram med mässingsskylt samt föremål runt brädet
│       ├── roadnet.js              # Grundvägnät, korsningar, ramper och höjder
│       ├── roadgraph.js            # Väggraf för nybygge, uppgradering och rivning
│       ├── roadgeom.js             # Geometri för vägsegment och korsningar
│       ├── roadmesh.js             # 3D-rendering av vägtyper, rondeller och broar
│       ├── roadtool.js             # Verktyget "Bygg vägar" direkt på kartan
│       ├── traffic.js              # Bakgrundstrafikens rutter genom väggrafen
│       ├── vehicles.js             # Fordonsrörelser, tidtabeller och skalning
│       ├── infra.js                # Östbanan, vägskyltar, koner och fordonsrutter
│       ├── sites.js                # Byggarbetsplatser, flygplats, stationer och fester
│       ├── towns.js                # Bebyggelse i Borgå, Tjusterby, byarna och Sköldvik
│       ├── nature.js               # Skog, klippor, båtar och måsar
│       ├── tanker.js / voyage.js   # Tankfartyget vid Sköldvik och dess tidtabell
│       ├── fishing.js              # Sommar- och vinterfiske öster om Sköldvik
│       ├── fishspot.js             # Placering av båtar, fiskare och pimpelhål
│       ├── lights.js / beam.js     # Trafikljus och fordonens strålkastarkäglor
│       ├── signal.js               # Trafikljusens cykel (allrött väntar tills korsningen är tom)
│       ├── badges.js               # Klubbmärken och dekaler ritade på canvas
│       ├── watcher.js              # Nattlig observation i skogen runt Hindhår
│       ├── sighting.js             # Slump- och platslogik för nattobservationen
│       ├── winter.js               # Sommar/vinter-växling, snöshader och havsis
│       ├── flood.js / gem.js       # Översvämningen i Hammars och gem-slutfasen
│       ├── listen.js / view.js     # Kamerastyrd ljudmix och vyinramning vid panelen
│       ├── particles.js            # Rök, damm och partikeleffekter
│       ├── overlay.js              # HTML-etiketter och popup-siffror över kartan
│       └── kit.js                  # Hjälpfunktioner för 3D-modellering
├── cinematics/
│   └── intro/                      # Introfilmen (fristående three.js-film, inte i spelet än)
├── scripts/
│   ├── sim.js                      # Simulator för spelbalans och tempo
│   └── osm-import.py               # Importerar kartdata från OpenStreetMap
├── docs/
│   ├── game-design.md              # Speldesign, system och balansregler
│   └── architecture.md             # Teknisk arkitektur och kodstruktur
└── tests/                          # Headless-tester som körs med bun test
```

---

Mer teknisk dokumentation finns i [`docs/game-design.md`](docs/game-design.md) och [`docs/architecture.md`](docs/architecture.md).
