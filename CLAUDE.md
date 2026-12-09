# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Tjusterby Tycoon: a short incremental parody game, in Swedish, with a three.js diorama map. Plain
JavaScript (ES modules) built with Vite. README.md describes the game, both endings and the file layout.

## Commands

```sh
bun install
bun run dev                        # Vite dev server; open with ?dev for endless resources (devFill)
bun run build                      # production build into dist/
bun run preview                    # serve the build
bun run sim [clicks/s] [ostbanan|googol]   # headless playthrough, prints a timeline of purchases
```

There are no tests and no linter. `bun run sim` is how balance changes are checked: both routes
should finish in about 45 minutes (e.g. `bun run sim 4 ostbanan` and `bun run sim 4 googol`).

## Architecture

Three layers, with data flowing one way:

1. **`src/game.js`: pure rules.** All numbers and logic, no DOM and no three.js. Game state `S` is a
   plain JSON object (created by `fresh()`) that functions such as `tick`, `click`, `buy`, `project`,
   `bribe`, `party` and `aiStep` mutate in place. `scripts/sim.js` drives these same functions, so
   anything the simulator needs must stay in this file.
   - `BUILD` is the buildings; `PROJECTS` the one-off upgrades, each with a `when(S)` visibility test
     and an `fx` object (`mul`, `click`, `ang`, `infl`, `kuvert`, `lobby`, `clickPct`, `mood`,
     `moodRate`, `susp`; see the comment above `PROJECTS`). A project with `fork` picks the route (`S.route`:
     `ostbanan` or `googol`). Project descriptions (`d`) leave out anger, mood and suspicion effects: `desc()` in
     `main.js` appends them.
   - Two phases: before the municipal election (`electionDue`, `S.council`) the villagers' anger
     (`S.ang`) costs income and sausage parties lower it; it never fades by itself and counts `ANGER_PRE` (1.6) times
     (except on the Googol route, which keeps the old fading ×1 anger). After it, anger is gone and every `ang` effect
     lowers the five councillors' moods (`S.cm`, traits in `COUNCIL`) instead. An envelope goes to one
     councillor, a lobster dinner to all. The average mood scales income (`incomeFactor`), the swing vote
     (third happiest) sets influence prices, and with fewer than three yes votes (`MOOD_YES`) nothing that
     needs influence goes through (`blocked`).
   - Suspicion (`S.susp`): envelopes, dinners and shady projects raise it, ads in Borgåbladet (`advertise`)
     lower it (`adEffect`, less each time), and at 100 `exposeDue` runs the exposé (anger, or every councillor's mood). The second
     exposé (`EXPOSE_JAIL`) sets `S.jailed`: the prison ending, and nothing ticks after it.
   - `BLOCKADE`: anger at which the villagers' tractors block the E18 on the map (traffic queues via
     `vehicles.setGate`). `flooded(S)`: on the Googol route from `FLOOD_DC` data centres Hammars sinks.
   - Östbanan: the airport is six projects: `p_air0` fells the forest on the plot in Hindhår (`buildAirForest` in
     nature.js, `world.sync`'s `airCut`; stumps and log piles stay until the earthworks), then `air` stage 1–4, then
     `p_flyg` wins; the map builds each stage (`sites.airLevel`). The plot's survey stakes show from the route's choice
     until the earthworks. Neste's contracts (`contractStep`, `acceptOffer`, `S.offer`, `S.contract`) take
     `busyTrains` off passenger income until delivery; the map runs that many trains as freight (`setFreight`).
     `bun run sim 4 ostbanan nocontracts` plays without taking any.
   - Box Schakt: the excavator (`grav`, unlocked with the haulage firm `p_lastbil`, its own cost growth `grow`) and
     the rock crusher `p_kross`. A project with `dig` needs that many excavators before it can start (`digShort`): Östbanan,
     Tjusterby C, the double track, the airport stages and Googol's cooling water. The map shows them at `SITES.schakt`, in Box.
   - Dump trucks (`dumper`, Box Schakt): a project's `haul` is how many it needs, beside `dig` (`haulShort`). On the map
     they drive out from Box along r0, each to its own tip in `infra.routes.dumpers` (`v.home`, the one fewest have when it is bought: Sköldvik, Tjusterby, Borgå, Hindhår;
     `TIPS` in land.js, each spur off a road at a right angle), each tip by a way of its own (Borgå and Hindhår on the E18; on one-way
     ramps the way home is its own path, `P.hem`, running from home to the tip so it is driven back with dir -1):
     off the road along a dirt spur to a turning patch, where they tip onto a pile (`TIPS`, `tipEnd`, `TIP_PILE` in land.js,
     kept clear as pads; drawn in infra.js, the pile grey gravel while a väglag's order is being driven, `infra.tips`,
     `worldState().grus`), and back (`roam` in `vehicles.js`, `vehicles.dumpers`). Home is the loading spot in Box Schakt's yard (`SCHAKT_YARD`,
     `schaktAt` and `SCHAKT_A` in land.js; drawn by `schakt()` in sites.js, on its own pad): every path starts there and leaves
     by the gate onto r0. Coming home a truck turns off to the right into the dock (`SCHAKT_YARD.dock`, `routes.dock`, roam's
     `dock`: `legTo` legs, `dockStage`) and reverses from there under the loader; the next waits in the dock, the one after it at
     the turn-off. One truck is loaded at a time (`LOADING`), by the loader, the
     yard's first excavator, which swings a bucketful from the heap into its bed (`loader()`, `yard.update` driven by
     `dumpers.loading()`). For `JOB_TIME` after a project with `haul` is bought every
     trip goes to its building site instead (`infra.routes.jobs`, `dumpers.job`, from `api.project`); a 'field' piece
     in `route` is a straight haul track off the roads, to the airport and the data centre (`HAULS` in land.js): once its
     project is bought a dirt road lies along it (`infra.haulRoads`, from `worldState().done`), and the forest keeps clear of
     the tracks from the start (`L.haulD`). No two trees stand closer than `TREE_GAP` (3) trunk to trunk (`spacing` in nature.js,
     the Hindhår forest included). The first truck to set out for a new job tows Box Schakt's low-loader with an
     excavator on it (the kit in `roam`, `MODELS.lowboy`/`MODELS.digger`): at the site the trailer is dropped beside the way,
     turned to face home, on whichever side is clear, and the excavator drives off it to work; when `JOB_TIME` is up the next
     truck to set out fetches it (the excavator drives back on while the truck turns round, the truck stops in front of the
     trailer and hitches it) and tows it home. Meanwhile the yard shows one machine fewer (`yard.away`, `dumpers.kitAway`). One of the first `JOK_BY` bought carries Jokerit's
     sticker (`S.jokIdx`, by purchase order; `JOK_STEP` chance, rising by as much with each bought without it; only one ever, `S.jokHad`); `jokeritStep` rolls Pedro's sabotage every `JOK_TRIP` s:
     the truck is destroyed (`own.dumper` down, later `jokIdx` moved up), influence lost, Jokerit bankrupt (`S.jokBust`),
     anger down or mood up, and an extra edition (flag `jokerit`). On the map that truck burns where it is
     (`world.jokeritCrash` -> `dumpers.destroy`), and the remaining Jokerit trucks turn IFK when back at the yard.
     The stickers are badges drawn on a canvas (`badges.js`, also on the big screen by SEO) in the clubs' colours, not their real logos: keep it so.
     The paint follows the sticker (`PAINT`): IFK's trucks blue, Jokerit's red with rust. The lorries (`lastbil`) are all tankers, articulated: a tractor and a tank semi-trailer (`userData.trailer`, swung by `articulate`: its wheels run on the path, so it lies straight when it stands, and out passing they follow the tractor's track into the other lane and back, `on.m`). They park at Kullo åkeri, each in a bay of its own
     on the lot east of the depot (`DEPOT_LOT`, `depotAt` and `DEPOT_A` in land.js; drawn in sites.js `depot()`, with its own
     pad): in from the Sköldvik road up the rear aisle and forward into the bay, out by the front aisle (`routes.lastbil` and
     `lastbilHem` are lists, a path per bay; `shuttle` takes lists, and `park` is how long each stands at home).
     Every other tanker (the first bought among them) delivers to the Snigel petrol station instead of leaving the board on
     the E18: by r0, r1, both Kungsporten roundabouts (`kp` in infra.js: the small one, the link r24, the big one) and r23 to the apron beside the forecourt (`SNIGEL_TANK`, `snigelAt` in
     land.js), where it unloads with its hose out (`userData.hose`; the back path's `unload`) and drives on forward round a wide loop on
     the lot west of the forecourt (`SNIGEL_TANK.round`, clear of the tank lids) and back along the front onto its way home; one at a
     time (`zone` to `zoneEnd`: the next waits on r6). Snigel's pad covers the forecourt, that lot and a strip along the front.
     The model's tipper is its own group (`userData.bed`, hinged at its back) with the load in it (`userData.load`): a truck
     drives out loaded, turns round at the end (`turn`: a three-point turn, `threePoint`, where there is room for one, else a
     swing round), tips (`TIP`; its hazard lights and the roof beacon flash while it turns round loaded and tips,
     `userData.hazard`, `addHazards`); one at a time at a tip: the next waits on the road before the spur's turn-off (`qOf`), its hazards on,
     until the one there is out of the spur, and queued ones go in turn (`tipBusy`, `v.tipQ`, `v.qAt`) and drives home empty to load up (`LOADING`). It slows on
     bends and keeps `GAP` behind the truck in front, and a route change mid-trip (`reroute`) turns it back to where the new
     path branches off (`prefix`): every path in `roam` starts at home.
     Coffee (`dumpState`, `S.dumpT`): after `DUMP_SHIFT` s of work the drivers stop ('tired', no dumper income) and park in
     the yard's bays (`infra.routes.yard`, one path per bay; from there they go home to load up before they set off) until
     `p_biltema` is bought; with it they take `DUMP_BREAK` s at `SITES.biltema`: they drive there along Kungsvägen, round the small
     Kungsporten roundabout and down Biltema's own road (r13), and park in a bay (`infra.routes.coffee`, one path per bay,
     `dumpers.mode`), and leave one at a time. Biltema's pad has a height of its own (`y`, as high as the E18's side of the
     car park) and no `lift`, so r13 meets the car park level. Biltema and r13 only show once it is bought; the store is
     then built like Kreppelby's towers (`updateBiltema` in sites.js: a crane, dust, the shed rising).
     Stopped dumpers still count towards `haul`.
   - Gravel orders (`gravelStep`, `S.gravel`, `acceptGravel`, `declineGravel`): once there are dump trucks, now and then an
     invented resident or a väglag in one of `GRAVEL_PLACES` orders gravel (the Grusbeställningar card in the panel). A job
     takes `GRAVEL_TRIP` s. Hax pays `HAX_PAY` times as much, but half way, on the unpaved Hax road (r12, gravel on the map),
     the truck breaks its axle with `HAX_BREAK` chance and is scrap (`own.dumper` down, no pay, anger or mood, the flag
     `haxbroke` in the paper). `p_haxvag` paves the road (`infra.pave`, `haxRisky`): no more breakdowns.
     On the map one truck drives `routes.hax` (r6 then r12) and bounces on the gravel (`vehicles.hax`, `world.haxGo`/`haxBreak`).
     Unpaved, r12 is drawn bumpy (ruts, humps and potholes from `haxBump` in infra.js, loose stones) and the cars on it
     rattle; `infra.pave` swaps in a smooth road.
   - Strömsberg (Östbanan only): `p_strom` buys the fish ladder; while its upkeep is paid (`stromOn`, `toggleStrom`,
     `S.strom === false` when stopped) income is `STROM_UPKEEP` lower and influence grows by `STROM_INFL` a second.
     While it runs the salmon climb it (`S.lax`, `LAX_RATE` a second, a pink shimmer at the ladder unless dammed); at each
     of `LAX_FEST` the free Laxfest in Saxby (`laxFestDue`, `laxfest`, `SITES.laxfest`, `world.laxfest`) lowers anger by
     `LAX_ANG` or raises council mood by `LAX_MOOD`. Googol instead dams Borgå å (`p_damm`, from 10 data centres): data
     centres cost `DAMM_INFL` times the influence, the salmon die and Saxby protests at the dam (`SITES.damm`).
     Hax, Saxby, Box, Strömsberg and the Hax road (r12) were placed by hand from a map, like Jackarbyvägen.
   - Kungsporten has two roundabouts (`MAIN.roundabouts`, `ringArms` in roadnet.js): the big one (Mäntsälävägen r6,
     Västra Mannerheimleden r9, r23 into Snigel) and west of it a small one (Kungsvägen r1, r14 into the car park, r13 to
     Biltema), joined by r24, a road that is an arm of both (a straight link). Each is drawn over its roads' ends in
     infra.js (the give-way dashes where a road comes in; while r13 is hidden its gap is filled, `ringFills`), and the cars
     go in by one road, anticlockwise round the ring and out by another (traffic.js).
   - Benkku (`p_benkku`, `useless`: the simulator skips it): a gold statue in Vårberga (`SITES.benkku`) for a million that
     angers everyone, while Tel Aviv is impressed and tourists bring `BENKKU_PAY` every `BENKKU_EVERY` s (`benkkuStep`). After a random `BENKKU_FALL`
     the villagers pull it down (`S.benkkuDown`): influence cut by `BENKKU_INFL`, council mood (or anger) `BENKKU_MOOD`,
     flag `benkku` and an extra edition, `world.benkkuFall`.
   - Radio Gupi (`p_gupi`, either route): a radio mast on Teleberget (`SITES.tele`, between the two roads into Hammars), Hammars' highest point, a hill of the map's own
     (`MAIN.hills`) high enough to stand above the sea when Hammars floods (`flood.js`): then it is an island with the mast on it.
     All income +4 % and less suspicion; the mast is `gupiMast()` in sites.js (`G.gupi`); the station's hut stands on the flat
     at the hill's foot (`gupiHut`, `SITES.gupiHut`), a cable up to the mast on two poles, and goes under with Hammars (`flood.add`). The car radio becomes Radio
     Gupi 104,2, "your local gupi dealer" (in English, always; not on the sign) (`setStation` in radio.js: its name, jingle and the slogan read before the news), and its news
     fills in with Tjusterby Hö's press releases (`GUPI_FILL` in main.js). Bought after Hammars has sunk, the builders forget the
     mast (`GUPI_LATE`, `S.gupiLate`: the map shows the hut alone, `G.gupi` 'hut', the station is off the air, `gupiOnAir`; flag
     `gupiGlomd` in the paper), and it comes by rowboat.
   - Ville (`p_ville`, `useless`: the simulator skips it): an invented Åbo taxi driver who knows the board in Gupittaa. The
     Politik button sends him there with a briefcase (`sendVille`, `villeCost`); he is away `VILLE_TRIP` s (`S.villeT`) and back
     home (`villeStep`) brings `villeGain` influence (`VILLE_INFL` times the envelopes' multipliers) for only `SUSP_VILLE`
     suspicion, or with `VILLE_LOST` chance nothing (`VILLE_LOST_NEWS` in main.js); flag `ville` in the paper. On the map his
     black taxi (`vehicles.ville`, kind 'ville', followable) drives `infra.routes.ville.out` from Tjusterby by r0 and r2 onto
     the E18 at Kullo (ramp4) and off the board to the west, and back by ramp2 at the end of the trip (`G.ville`: seconds left).
     He is driven, not posed: on the clock where the road is clear, held up behind what is in his way, catching up after
     (`VILLE_CATCH`), and reckless: he flashes and overtakes at once, cars and trucks alike (`passStep`). Something coming close
     at him while he is out passing is, with `VILLE_CRASH` chance (once a leg), a car that ends in the ditch (`onClose`: a wreck
     that stands a while, `c.wreck`) and `onVilleCrash` -> `villeCrash` in game.js: `VILLE_CRASH_INFL` influence and
     `VILLE_CRASH_ANG` anger or mood, the flag `villekrasch` and an extra edition. His Pösö is indestructible, and so is he.
   - Kreppelby (`p_hk` the headquarters, then `p_krep1`–`p_krep4`, `krepBuilt`): the side quest; `fx.all` multiplies all income (`allMul`).
     From the first tower a night cruise (`cruise`, `cruiseOpen`, `cruiseReady`, `cruiseCost` growing with `S.cruises`) can be held every
     `CRUISE_EVERY` s (`S.cruiseT` counts down): anger `CRUISE_ANG` lower, or council mood `CRUISE_MOOD` up. On the map (`world.cruise(dur)`)
     it is a deeper night than usual (`deep` in `applyTime`) for `CRUISE_SHOW` s (main.js), then back to the player's day or night
     (`nightPref`), and a chain of old American cars nose to tail, amber flashers blinking (glow sprites in two sets), takes over
     `infra.routes.cruise`: a loop on Jackarbyvägen past the towers, built twice over so a car is posed on the second lap (`P.lap`)
     with room on both sides. They are instanced (`vehicles.cruise`); each car is an invisible box that picking and following use.
     The radio (Radio Gupi, or before its mast the cars' own cassettes) plays for the whole cruise (`cruiseMusic` in main.js), followed or not: synth covers of public-domain tunes
     (`COVERS` in `radio.js`, written out note by note). Never add a tune still under copyright there, covers included.
   - Lovisa (Östbanan only, `lovisaOpen`): `p_lovisa` (after `p_godstag`) opens it; `p_karn` (the power station and a data
     centre beside it) and `p_sophamn` (Valkom ships out Nyland's rubbish) are bought there (`lovisa: true`) and raise all income
     (`fx.all`). Lovisa has its own anger (`S.lang`), which climbs `LOVISA_RISE` a second for each, and nothing else does; a
     crayfish party (`lfest`, `lfestCost`) lowers it by `LFEST_ANG`. Complaints about the rubbish (`klagStep`, `S.klag`, like the
     gravel orders): `cleanUp` pays `klagCost` for `KLAG_CALM` less, `ignoreKlag` (or expiry) adds `KLAG_ANG` and a letter. From
     `RIOT` the town riots (`rioting`, `S.riotT`), and after `ALBERT_T` s of it `albertStep` sets `S.albert` and `S.jailed`: the
     losing ending (`albert`/`showAlbert` in main.js, checked before `showJail`). `worldState().lovisa` gives the board its data
     centre, rubbish, crowd on the square (`SITES.square`) and the fire (`world.albert` travels there); the station on the main
     map takes the player to Lovisa only once it is open (before that, on Östbanan, it says what is still needed). Once open,
     the Lovisa section of the panel shows from anywhere, with a button (`#golovisa`) that travels there and back, and buying
     `p_lovisa` offers the trip in its news item. Rubbish trucks (`sopbil`, after `p_sophamn`; `p_sopsort` doubles them and
     lowers `LOVISA_RISE`) each add `SOP_RISE` to Lovisa's anger; on its board they drive `routes.sopbil` from the west edge
     by r0 and r2 to their turning loop at Valkom (`L.loops.valkom`, drawn by `turnLoop` in sites.js), tip there with the hatch
     open and drive back (`sopbilHem`). Rubbish contracts (`sopStep`, `S.sop`, `acceptSop`, `declineSop`, like Neste's): a
     municipality in `SOP_PLACES` offers money for `SOP_TRIP` s of some trucks (`busySop` off their income) and `SOP_ANG` anger.
   - Jackarbyvägen (`JACKARBY` in `data.js`, r11) is not in the OSM extract: it was traced by hand from a map.
     The Kullo interchange (four ramps, `L.ramps`) is built in `land.js`; trucks go out on `ramp1` and home on `ramp3`.
   - `src/paper.js` is the newspaper, Borgåbladet: also DOM-free. `main.js` records events with
     `note(S.paper, …)` as they happen and calls `publish()` every few minutes (and for extra editions);
     `publish` turns `S.paper.since` and the state into an edition object, which `main.js` draws.
   - `SPEED` scales everything that runs by itself (income, lobbyist, GEM-1) and is the main pacing knob.
   - Once `S.gemOn` (GEM-1 switched on), normal income and purchases stop and `GEM_PROJECTS`,
     `gemRate`, `aiStep` and `S.stage` take over. GEM projects with `gen` train the next generation
     (`gen(S)`, `aiName(S)`: GEM-2, GEM-3, GEM-Ω), and each generation's lines in `main.js` are keyed by
     it. The last project waits for the conversation with GEM-Ω (`talking`, `answer`, `S.said`; the text
     is `TALK` in `main.js`, as many steps as `TALK_STEPS`).
2. **`src/main.js`: UI.** Panel, clicker, news ticker, endings, and save/load to `localStorage`
   (`SAVE = 'tjusterby-idle-v2'`). The game is unpublished, so there are no saves to preserve:
   change the shape of `S` freely, never write migrations, and never change the key. It loads
   the 3D world lazily with `import('./world/index.js')`, so three.js lives in its own chunk and the
   game still runs without WebGL. `src/sound.js` synthesises every sound with Web Audio: `sfx(name)` for
   effects (effects bus), `ambient(state, dt)` from the game loop (ambience bus); `setVolume` sets master, effects and
   ambience from the settings. The ambience is location aware: `world.hear(dc)` (`src/world/listen.js`, grids of sea,
   forest, farmland and E18 sampled round the camera's target, data centres by distance) gives levels and pans, and
   each bed only ever glides (`set`, `setTargetAtTime`), so never start, stop or jump a sound there. Single calls
   (birds, gulls, owls, cars) play into a bed's bus so they fade with it. `window.__sound()` on the dev server shows
   every bed's gain. Radio Gupi (`src/radio.js`) plays while the camera follows a vehicle (`followChip` -> `radio(kind)`), once its
   mast is built (`p_gupi`; until then there is no station, and a followed vehicle plays its worn cassette instead: the same
   music, but far worse, muffled and hissing with the pitch wobbling and the level sagging, `R.tape`, no jingle and no news):
   a synthesised band in a style per vehicle (`STYLE_OF`), invented songs and artists, through a car-radio filter on its own
   bus (`audio()`, the Radio slider) with the ambience ducked (`duckAmb`); `radioStep` in `main.js` breaks in with the news
   (`radioNews`), read by a local Swedish speech voice if the device has one (never a network voice). A Jokerit truck's radio is
   a wreck (`radioPoor`: thin, distorted, crackling, out of tune, cutting out); `world` passes the followed object to `onFollow`. `worldState()` maps `S` to a
   flat description of what the map should show and passes it to `world.sync()`; `tip()` holds the
   hover texts for map objects.
3. **`src/world/`: the diorama.** `index.js` builds the scene and returns the API `main.js` uses
   (`sync`, `pop`, `flyTo`, `kuvert`, `party`, `spawnGolden`, `buildAirport`, `endGem`, `project`,
   …). `api.project(id)` maps project ids to the map site where a beacon appears.
   `land.js` (and `geo.js`) compute terrain, distance fields and site positions without three.js;
   the other modules build meshes from them.
   Following (`startFollow`, `followTo`, in `index.js`): a click on a vehicle follows it; the follow chip's arrows step
   through the types on the board (`followCycle`, order `CYCLE`; IFK's and Jokerit's dump trucks are two types). With
   `prefs.autoFollow` (Inställningar, Kameran) the camera flies in and follows a vehicle bought if it is the first of its
   kind or a Jokerit truck, and events (`eventAt`): Jokerit's burning truck, the gravel run to Hax, the night cruise. `buildLand(M)` works on a map definition: `MAIN` (in `land.js`) or `LOVISA` (`src/data-lovisa.js`; the fields are
   listed above `MAIN`). Terrain, frame, roads, rail, vehicles, overlay, listener and winter read what differs from
   `L.map`. Lovisa is the second board, the same size, reached by clicking Borgå station (and back from Lovisa station
   or the "Tåget tillbaka" button): `world/lovisa.js` builds it lazily on the first trip, into its own scene; index.js
   moves the lights to the scene on show (`travel`, `where`), keeps a camera view per board, animates and renders only
   that board, and ignores main-map `flyTo`s while the player is away. It shows the player's trains (`G.tag`) calling at
   Lovisa station, and what the player owns there (`G.lovisa`). Snäckviken's snow spot is a shared uniform, switched off there (`snowSpot`).
   Every `MeshStandardMaterial` in the scene is patched for
   snow (`winter.js`) and then for paperclips (`gem.js`), in that order; give a new material
   `userData.noSnow` if it should stay clear in winter (roads, rail, water).
   The water is one sheet at y = 0 per board with its own shader (`waterShader` in `terrain.js`): colour, soft edge and
   foam come from a depth texture baked from the terrain mesh (`refreshDepth` after the ground moves, as `flood.js` does),
   the ripples and the sky reflection from `waterTime`/`waterSky` (set in `index.js`), and `uIce` (winter.js) turns it to ice.

Coordinates: map units are world units (about 44 per km). Each board has its own frame; `scripts/osm-import.py lovisa`
writes `src/mapdata-lovisa.js` (cache `scripts/.osm-cache-lovisa.json`). Map x is world x, map y is world z (north is −z), height
is world y. `src/mapdata.js` is generated from OpenStreetMap by `scripts/osm-import.py` (Python + shapely;
cached download in `scripts/.osm-cache.json`, git-ignored): never edit it by hand. `src/data.js` picks the
roads from it and holds the hand-placed geography (rail, airport, labels); `land.js` holds `SITES`, `TJ`
and `DC_SPOTS`; `geo.js` holds `BOARD` (must match the script's `BOARD`) and helpers such as the seeded `rng`.
After moving a site, check it isn't in water or on a road or the rail (`L.sdf`, `L.riverD`, `L.roadD`, `L.railD`).
Roads: `src/world/roadnet.js` shapes both boards' roads (`shapeRoads`, called by `land.js`; the steps are listed at the top
of the file) and gives them heights (`levelRoads`). A road end that stops near another road is carried on to meet it, and every
junction is a T (`L.junctions`): one road runs through (the map's `oneRoad` names roads that are one road in two pieces), every
other road arrives on a short straight stub at its edge, square or a little skewed, and a crossing road becomes two arms (a
point marked `.gap` is not drawn across). Every point of a road line has its height `p.y` (and maybe `.edge`, a row of edges
at heights of their own); `L.roadY(x, z, id)` is a road's height there, `L.net.surfaceY` its surface across it too. `net.mouths`
are the junctions' rounded corners and `net.breaks` where `infra.js` breaks the painted lines; `height()` in `land.js` cuts and
fills the ground to the roads' surface. Keep junctions off bridges.
Beside any road the ground climbs no steeper than 1 in 2 for the first few units (`bankY`, `roadBank` in `land.js`), so a higher
road's bank never pokes through a lower road. infra.js trims the road meshes to the board (`trimToBoard`, `clipToBoard`): a road
that leaves the board is carried level a little past the edge (`pastEdge`) and cut there, and the E18's guardrail posts stop at it.
The ground by the roads (`height()`, `ROAD_UP`, `ROAD_UNDER`, `ROAD_MARGIN`, `ROAD_EASE` in land.js): a road stands `ROAD_UP`
over the ground it is levelled from; under it and `ROAD_MARGIN` out from each edge the ground lies `ROAD_UNDER` below its
surface, easing back to the natural ground over `ROAD_EASE`, and infra.js tucks an asphalt lip under every edge into it (a
concrete skirt where the road stands higher). By a bridge's ramps (`byBridge`) the ground stays as it was. The big stores'
pads (Biltema, Kungsporten, Snigel, Kullo åkeri, the bar in Hammars) have a `rect` and lie flat over all of it; a road ending
on one ends at the pad's height plus `ROAD_UP`, as high as the car park's top (Kungsporten's way in meets its edge).
`MAIN.turnarounds` puts a turning circle at a road's dead end (the Sköldvik road, by the refinery).
The lip also runs round the junctions' rounded corners (`net.mouths`) and the roundabouts' rings, but not along an edge
that is open (a mouth, a merge lane's inner edge: the edge lines' breaks).
Ramps (`interchange` in roadnet.js; `MAIN.interchange` is a list): Kullo's (`KULLO_RAMPS`) and Kungsporten's
(`KUNGSPORTEN_RAMPS`: ramp5 and ramp6 off r9 east of the E18, ramp7 and ramp8 arms of the big roundabout, `ring`). The
E18's viaduct over r9 is short and low (`MAIN.overShort`) so they meet the E18 near the ground. Ramp ids start with `ramp`;
traffic leaves them to the lorries (`trafficGraph`).
A site's asphalt that must follow the ground and stay off the roads is `drape` in sites.js (Kullo's lot, forecourt and driveway,
Box Schakt's gravel): it lies on the ground as drawn (`L.groundY`, the terrain mesh, set by `buildTerrain`; between its points
it can stand above `L.height`, in the ditch by a road), and its edge tucks in just under a road's edge, level with it (a
driveway). A car park on a flat pad (`flat`) lies flat right to its edges and stops short of a road. A concrete skirt runs
down from the outer edge a little way into the ground (not round a `shape`, nor with `skirt` false). A road that ends on a
flat pad (`rect`) runs `LOT_IN` on into it and lies level with its top (the pad's height plus `ROAD_UP`, where every car park's top and the vehicles on it are; `LOT_UNDER` 0), sloping to that before (land.js). The car parks built with `lotMesh` (kit.js) hide it:
the roads and their markings are not drawn inside them (`clipUnderLots`, rectangles updated each frame by `updateLotClips`; nor under a roundabout's ring, `clipRing`),
so their tops need only a road's polygon offset (-2; a bigger one draws a lot over the wheels on it, far off) and their sides none.
`Builder.dry` in towns.js checks a footprint every 3 units, inside the board and 1 unit clear of every road.
The E18 goes over r0, r4 and r9 on viaducts (`overCross`); at Kullo the Sköldvik road (r2) crosses over the E18 instead
(`roadOver`), its approaches on an embankment. The Kullo ramps follow `KULLO_RAMPS` (traced from a sketch; `interchange` in
roadnet.js: each leaves r2 on a stub at a T, ramp2 forking off ramp1's, and ends in a merge lane beside the E18; ramp3 loops
round under the bridge), each on an embankment of its own and never on a bridge. A road crossing the E18 anywhere else meets
it at grade. A roundabout (`M.roundabouts`, `net.roundabouts`) takes its roads' ends: each runs straight in and stops under
the ring (`.ring`), all at the ring's height (`rb.y`); infra.js draws the ring over them.
Östbanan and the roads: the railway goes over every road it crosses on a viaduct of its own (`railLift`,
`L.railOver`: as high over each road as it needs, the E18 on its bridge over the old Helsinki road by Ölstens included,
level at the stations' pads); the roads and the ground stay where they are (no mounds). `railUnder` could list roads
that climb over it instead (`lift`); none do. r15–r18 (the 1541, the 1551 to Sondby, Kråkövägen, the Seitlax road) were
traced from a map; the map's `onLand` makes the ground under r16–r18 land where the simplified coast has water, and
Svartsån between Hindhår and Tjusterby is moved south, clear of Hindhårsvägen (`awayFrom` in data.js). Borgnäsvägen is r19 (the
bit at Hindhår) and r20, which the airport's earthworks take away (`infra.cutRoad`: cones close r19). The forest round
Hindhår is `HINDHAR_FOREST` in data.js (`buildAirForest`); only its part on the airport plot is felled. A road shown or cut off
(`infra.showRoad`, `infra.cutRoad`) is closed to traffic (`infra.closed`).
Background traffic: `net.graph` is the network as the cars see it (nodes where roads meet, a roundabout one node; road ends
that are 'edge', off the board, or 'dead'). `traffic.js` gives each car a tour of its own through it, in its lane (straight on
or round a curve at a junction, anticlockwise round a roundabout, round in a loop at a dead end; at a dead end into a car park, the
map's `parks` in land.js, it noses into one of the bays left `free` for it (`plan(bay)`: its legs in, back and out, `rowPlan`
for a row of bays), stands there a while (`T`), `P.park`, backs out, `P.rev`, and drives back the way it came: Kungsporten's
`KUNGS_LOT`, Snigel's pumps (`SNIGEL_PUMPS`: in along a pump lane, out round the back, no reversing) and Hax Bil & Plåt
(`HAX_GARAGE`, at the end of r12: a garage the cars drive into for repairs, `haxGarage` in sites.js)). Now and then the
raggare meet at Kungsporten or Snigel (`meetStep`, every `MEET_EVERY` s, `MEETS`; at Snigel `SNIGEL_MEET`, bays along its lot's west edge): five old cars (`RAGG_KINDS`, models `raggCar`: an eighties
hatchback, a boxy saloon, a coupe and a fifties American; cars in `cars` with `c.ragg`, drawn as `c.model` in place of
their instances) come in from the nearest edges by the shortest way (`TR.toLot`: a tour with a goal, `goalCost` over
`distFrom`), cruising slowly, park side by side in the front row's meet bays (`KUNGS_MEET`, `KUNGS_LOT.meet`) and leave the
nearest way; Kungsporten queues meanwhile (`hooks.onMeet(place)`, once the first has parked: the news, `MEET_NEWS[place]` in main.js). The stores are Korvkungen,
Bygg-Bosse and Motonet (towns.js `kungsporten`), and `updateCars` in
`vehicles.js` drives them: each keeps its distance from what is in its way ahead, claims a junction before it drives in
(`junction`; one that has waited goes next), and queues at the blockade. Cars come and go only at the edge of the board, never in
the middle of it; at night some fade out where they are (and back in by day), and so do those on a road that is closed. The
lorries likewise leave and rejoin the board on the E18, to the north-east.
The buses (`routes.buss` out, `bussHem` back: one line to each bus, in the order bought, `LINES` in infra.js) set off from
Borgå busstation (`BUS_ST`, `SITES.busSt`, `busStAt` in land.js; drawn by `busStation` in sites.js), right out onto Lovisavägen
(r4) into town and along the old Helsinki road (r0), and each drives out to a road that leaves the board (edgeOut) and back the
same way (edgeIn), left into the station to its platform, where it stands (`park`) before the next trip (one at a time,
`zone` on the way in, `zoneEnd` on the way out). The lines: Hagalund (r1 past Tjusterby's stop, r10), Helsingfors (the E18 west by
Kungsporten's ramp8, home by ramp6), Mäntsälä (r6), Pellinge (r3), Kotka (the E18 north-east by ramp5, home by ramp7), Emsalö
(r7), Box (r0 west) and Seitlax (r3, r16, r18). Roundabouts are driven as the cars do (`kp`, `ringWay` in infra.js).
At Tjusterby's stop (`BUS_STOP` in land.js: a road and a point by it; `L.stops` shapes it: `at(u)` along the road, `frame`, and a
bay on each side, one for each way, with its `shape` and shelter) the road is wider for a stretch (`BAY`): sites.js `busBays`
lays the bays' asphalt with `drape`'s `shape` and a kerb behind, and puts a shelter behind each; `nearSite` and `B.occ` keep
houses and trees off. A bus pulls into the bay (its lane a function of the point, `route`'s `ln`), stands there (`P.stops`,
`P.cost.left`: the clock stands still for `BUS_DWELL` s, and runs slow either side and in the station, `busWays` in infra.js)
while the cars go by, and pulls out without waiting: with its indicator on (the last moments at the stop, then `P.pull`) it
has right of way (`yieldOut`), and the cars coming up behind it stop and let it out (the movers in `updateCars`). Its
indicators (`userData.blink`) follow `P.blink`: right into the bay, left out of it, right out of each roundabout, left into the
station, right out of it. The trip's money pops up at the stop and at the station. Turning loops (`L.loops`, `turnLoop` in
sites.js, `loopIn`/`loopOut`/`loopWays` in infra.js) are left for Lovisa's rubbish trucks at Valkom.
Traffic lights (`lights.js`, the map's `lights`: [through road, other road] pairs) stand at the big junctions on r0 and r1: a
post at each way in at its stop line (`light.stop`: where the cars stop, traffic.js `BOX`; the post just ahead of a
waiting car's front), and a two-phase cycle (the through road, then the other). The cars stop at red
in `junction` (`c.lit`), and the player's fleets too (`lights.onPath`: where a route passes each, and its phase either way).
Nothing drives through anything: the player's vehicles on the road are `movers` each frame, the cars stop behind them as
behind each other, and the fleets (`shuttle`, `roam`) slow behind cars and each other (`clearAhead`) by running their clocks
slow (eased, `easeF`: quick to brake, gentle to pull away; a shuttle's path without a cost of its own is slower round bends,
`bendCost`); one held for good reason (`legit`: a red light, the blockade, Snigel taken, or behind one that is) is waited for, any
other wait gives up after `PATIENT` seconds and drives on through.
A truck held up behind a car for `LATE` s (or late on its timetable, a shuttle's clock behind) flashes its high beams
(`v.flash`, `flashOf`) and, where the road ahead is its own, about straight, without lights and with nothing coming for
`PASS_LOOK` (`passable`, `oncoming`), overtakes: `passStep` gives the follow to use, `passLane` the lane offset's factor (out
in the other lane at `v.ov` 1; a semi-trailer follows it out, `articulate`'s `m`), and the cars coming the other way stop for
one out in their lane. Not the buses. Nothing may be in the other lane for `PASS_LOOK` along the way (`otherLaneBusy`), no
light for 140 beyond the pass; one out passing goes back in if something comes before it is alongside, and never stops at a
red light out there. The trucks and dumpers also look along their own way for anything on it (`pathClear`: round a
roundabout or a bend, where `clearAhead`'s straight look misses), and the cars stop for any part of a truck's body (`bodyD`).
Their speed (`paceAt`): the E18's, less on other roads, slow in lots, fields, loops and roundabouts and near Kungsporten,
Kullo åkeri, Box Schakt, Biltema and Snigel (the tankers' paths are timed by it: `bendCost`'s rate).
Headlights (`addBeams`, `headlights(o, night, high)`): the trucks, buses, rubbish trucks and Ville's taxi light the road ahead
at night (`nightK`, the update's night), and the high beams flash a glare at the lamps by day too.

Adding a building or project usually touches all three layers: the entry in `game.js`, its panel
text and possibly `worldState()` in `main.js`, and its model and `sync` handling (or a beacon site
in `api.project`) in `src/world/`.

## Conventions

- All player-facing text is Swedish. Places are real; people, newspapers and companies are invented.
- Colour themes (Inställningar, the gear with the map buttons, top right): pine green (default), light and OLED, chosen with
  `data-theme` on `<html>` (set early by an inline script in `index.html`, then by `setTheme` in `main.js`; saved in
  `prefs.theme`). Panel and map-overlay colours in `style.css` go through the variables at the top (`--text`, `--gold`,
  `--glass`, `rgb(var(--hi) / .07)` for faint washes, …), not hard-coded hex, so all three themes follow; the light theme
  avoids pure white. `world.setTheme` sets the sky and table round the board (OLED hides the table).
- Graphics quality (`prefs.quality`: auto, low, high): the world is built at the quality it had at load;
  `world.setQuality` changes resolution and shadows at once, the rest waits for a reload. "Börja om" lives in the settings.
- Developer mode (`DEV` in main.js: `devFill`, endless resources, its own save `tjusterby-idle-v2-dev`): `?dev` on the dev
  server, or in any build the Utvecklarläge switch in the settings (`prefs.dev`), which saves and reloads the page.
- Respect `prefers-reduced-motion` (`reduce` in `main.js` and `world/index.js` shortens animations).
- Never commit to `main`: there are other developers now. Work on a feature branch and open a pull request.
- Fonts are self-hosted via `@fontsource`; the build must make no external requests.
