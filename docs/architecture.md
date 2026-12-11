# Architecture

How the code is built: the layers, the game state and how the map is drawn. The workflow, commands and conventions are in [CLAUDE.md](../CLAUDE.md), and how the game is meant to play is in [game-design.md](game-design.md).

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
     `TIPS` in land.js, each spur off a road at a right angle), each tip by a way of its own (Borgå by r15 to r7 south of town, clear of the lights in Borgå; Hindhår on the E18; on one-way
     ramps the way home is its own path, `P.hem`, running from home to the tip so it is driven back with dir -1):
     off the road along a dirt spur to a turning patch, where they tip onto a pile (`TIPS`, `tipEnd`, `TIP_PILE` in land.js,
     kept clear as pads; drawn by infra.js `dirtWorks`, the pile grey gravel while a väglag's order is being driven, `infra.tips`,
     `worldState().grus`), and back (`roam` in `vehicles.js`, `vehicles.dumpers`). Home is the loading spot in Box Schakt's yard (`SCHAKT_YARD`,
     `schaktAt` and `SITES.schaktA` in land.js; drawn by `schakt()` in sites.js, on its own pad): every path starts there and leaves
     by the gate onto r0. Coming home a truck turns off to the right into the dock (`SCHAKT_YARD.dock`, `routes.dock`, roam's
     `dock`: `legTo` legs, `dockStage`) and reverses from there under the loader; the next waits in the dock, the one after it at
     the turn-off. One truck is loaded at a time (`LOADING`), by the loader, the
     yard's first excavator, which swings a bucketful from the heap into its bed (`loader()`, `yard.update` driven by
     `dumpers.loading()`). For `JOB_TIME` after a project with `haul` is bought the trucks
     go to its building site instead of their own tips (`infra.routes.jobs`, `dumpers.job`, from `api.project`), as many at a
     time as it has room for (`P.room`: two where its track is long enough for one to wait its turn, else one, `HAUL_ROOM`;
     the rest drive their usual trips meanwhile, `pick`): they set out empty (`v.empty`), the excavator there loads them
     (`v.site`, `SITE_LOAD`), and they bring the earth home and tip it in the yard before loading up (`backHome`). A truck
     on its way to the site when the job ends still goes. A 'field' piece in `route` is a straight haul track off the roads
     (`HAULS` in land.js): to the airport, the data centre, and the railway works by Tjusterby C (Östbanan at the
     rail, `RAIL_AT`; the station building's site beside it, `STATION_AT`, and the double track's further east,
     `DUBBEL_AT`, so no dig ends inside the station once it stands). Once its project is bought a dirt road lies along it with a patch of bare earth at its end, the dig
     (`infra.haulRoads`, from `worldState().done`; one road for the projects that share a track), and the forest keeps
     clear of the tracks from the start (`L.haulD`). No two trees stand closer than `TREE_GAP` (3) trunk to trunk (`spacing` in nature.js,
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
     The paint follows the sticker (`PAINT`): IFK's trucks blue, Jokerit's red with rust. The lorries (`lastbil`) are all tankers, articulated: a tractor and a tank semi-trailer drawn in Tinkercad and imported as a pair (`tanker.js`; `KINGPIN` and `TRAILER_AXLE` from the model's hinge and the trailer's wheels; its side markers always lit, only the low corner lamps blinking) (`userData.trailer`, steered by `articulate`: the tractor's front axle runs in the lane and its rear axle is dragged after it, the trailer's axle dragged after the kingpin, so on bends the rear wheels and the trailer cut inside and the trailer lags; it folds at most `FOLD`, 46°; `tests/articulate.test.js`). They park at Kullo åkeri, each in a bay of its own
     on the lot east of the depot (`DEPOT_LOT`, `depotAt` and `SITES.depotA` in land.js; drawn in sites.js `depot()`, with its own
     pad): in from the Sköldvik road up the rear aisle and forward into the bay, out by the front aisle (`routes.lastbil` and
     `lastbilHem` are lists, a path per bay; `shuttle` takes lists, and `park` is how long each stands at home).
     Every other tanker (the first bought among them) delivers to the Snigel petrol station instead of leaving the board on
     the E18: by r0, r1, the Kungsporten roundabout (`kp` in infra.js) and r23 to the apron beside the forecourt (`SNIGEL_TANK`, `snigelAt` in
     land.js), where it unloads with its hose out (`userData.hose`; the back path's `unload`) and drives on forward round a wide loop on
     the lot west of the forecourt (`SNIGEL_TANK.round`, clear of the tank lids) and back along the front onto its way home; one at a
     time (`zone` to `zoneEnd`: the next drives into Snigel and waits on the front's far lane, `SNIGEL_TANK.wait`, well left of the canopy, the rest queued behind it along the front, off the roundabout and clear of the cars' way in on the shop side). Snigel's pad covers the forecourt, that lot and a strip along the front.
     The model's tipper is its own group (`userData.bed`, hinged at its back) with the load in it (`userData.load`): a truck
     drives out loaded, turns round at the end (`turn`: a three-point turn, `threePoint`, where there is room for one, else a
     swing round), tips (`TIP`; its hazard lights and the roof beacon flash while it turns round loaded and tips,
     `userData.hazard`, `addHazards`); one at a time at a tip: the next waits on the road before the spur's turn-off (`qOf`), its hazards on, pulled over onto the verge (`v.pull`, `PULL`) so the traffic behind it can get by,
     until the one there is out of the spur, and queued ones go in turn (`tipBusy`, `v.tipQ`, `v.qAt`) and drives home empty to load up (`LOADING`). It slows on
     bends and keeps `GAP` behind the truck in front, and a route change mid-trip (`reroute`) turns it back to where the new
     path branches off (`prefix`): every path in `roam` starts at home. A path without a way home of its own (`P.hem`) is
     driven out and back, but a roundabout only one way round: back over a 'ring' piece a truck goes on round the same
     way, the rest of the way round (`rbacks`, roam's `target`, `ringK` keeping its pace).
     Coffee (`dumpState`, `S.dumpT`): after `DUMP_SHIFT` s of work the drivers stop ('tired', no dumper income) and park in
     the yard's bays (`infra.routes.yard`, one path per bay; from there they go home to load up before they set off) until
     `p_biltema` is bought; with it they take `DUMP_BREAK` s at `SITES.biltema`: they drive there along Kungsvägen, round the
     Kungsporten roundabout, out on the way in to its car park (r14) and down Biltema's own road (r13), and drive forward into a bay (`infra.routes.coffee`, one path per bay,
     `dumpers.mode`), and leave one at a time, reversing round to the left into the lane in front of the bays and on
     forward from there (`P.backOut`, roam's `turn`). Biltema's pad has a height of its own (`y`, as high as the E18's side of the
     car park) and no `lift`, so r13 meets the car park level. Biltema and r13 only show once it is bought; the store is
     then built like Kreppelby's towers (`updateBiltema` in sites.js: a crane, dust, the shed rising).
     Stopped dumpers still count towards `haul`.
   - Gravel orders (`gravelStep`, `S.gravel`, `acceptGravel`, `declineGravel`): once there are dump trucks, now and then an
     invented resident or a väglag in one of `GRAVEL_PLACES` orders gravel (the Grusbeställningar card in the panel). A job
     takes `GRAVEL_TRIP` s. Hax pays `HAX_PAY` times as much, but half way, on the unpaved Hax road (r12, gravel on the map),
     the truck breaks its axle with `HAX_BREAK` chance and is scrap (`own.dumper` down, no pay, anger or mood, the flag
     `haxbroke` in the paper). `p_haxvag` paves the road (`infra.pave`, `haxRisky`): no more breakdowns.
     On the map one truck drives `routes.hax` (r6 then r12) and bounces on the gravel (`vehicles.hax`, `world.haxGo`/`haxBreak`).
     Unpaved, r12 is drawn bumpy (a `grus` segment: ruts, humps and potholes from `haxBump` in roadmesh.js, loose stones) and the cars on it
     rattle; `infra.pave` makes its segments a country road.
   - Strömsberg (Östbanan only): `p_strom` buys the fish ladder; while its upkeep is paid (`stromOn`, `toggleStrom`,
     `S.strom === false` when stopped) income is `STROM_UPKEEP` lower and influence grows by `STROM_INFL` a second.
     While it runs the salmon climb it (`S.lax`, `LAX_RATE` a second, a pink shimmer at the ladder unless dammed); at each
     of `LAX_FEST` the free Laxfest in Saxby (`laxFestDue`, `laxfest`, `SITES.laxfest`, `world.laxfest`) lowers anger by
     `LAX_ANG` or raises council mood by `LAX_MOOD`. Googol instead dams Borgå å (`p_damm`, from 10 data centres): data
     centres cost `DAMM_INFL` times the influence, the salmon die and Saxby protests at the dam (`SITES.damm`).
     Hax, Saxby, Box, Strömsberg and the Hax road (r12) were placed by hand from a map, like Jackarbyvägen.
   - Kungsporten has one roundabout (`MAIN.roundabouts`, `ringArms` in roadnet.js) for Kungsvägen r1, Mäntsälävägen r6,
     Västra Mannerheimleden r9, r23 into Snigel and r14 into Kungsporten's car park (a short arm, its own `reaches`
     entry so its far end stays at the car park). Biltema's road (r13) leaves r14 at a T on its east side (`MAIN.armSide`:
     `attach` in roadnet.js otherwise picks the gentlest curve, which would cross to the car park's side), and the E18's
     west ramps leave r9 between the roundabout and the viaduct. The ring is a `ring` node, drawn over its roads' ends in roadmesh.js (the
     give-way dashes where a road comes in), and while r13 is hidden the gap it leaves in r14's edge line is painted in
     (a line across the arm's mouth, the node's `fills`). The cars go in by one road, anticlockwise
     round the ring and out by another (traffic.js).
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
     silver taxi (a Tinkercad model, `ville206.js`; `vehicles.ville`, kind 'ville', followable) drives `infra.routes.ville.out` from Tjusterby by r0 and r2 onto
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
     (`timeMode`), and a chain of old American cars nose to tail, amber flashers blinking (glow sprites in two sets), takes over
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
     the Lovisa section of the panel shows from anywhere, with a button (`#golovisa`) that travels there and back. Rubbish trucks (`sopbil`, after `p_sophamn`; `p_sopsort` doubles them and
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
2. **`src/main.js`: UI.** Panel, clicker, endings, and save/load to `localStorage`
   (`SAVE = 'tjusterby-idle-v2'`). The game is unpublished, so there are no saves to preserve:
   change the shape of `S` freely, never write migrations, and never change the key. A save is laid over a new game
   with `restore` (game.js), one level deep, so a field added since (a new building in `S.own`, a new field of `S.sop`)
   starts at its fresh value instead of `undefined`. The panel's SVG icons (`ICONS`, one for every building in `BUILD`)
   are in `src/icons.js`. It loads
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
   (`radioNews`: the newest line `news()` recorded in `S.news`, which is no longer shown on screen), read by a local Swedish speech voice if the device has one (never a network voice). A Jokerit truck's radio is
   a wreck (`radioPoor`: thin, distorted, crackling, out of tune, cutting out); `world` passes the followed object to `onFollow`. `worldState()` maps `S` to a
   flat description of what the map should show and passes it to `world.sync()`; `tip()` holds the
   hover texts for map objects.
   Layout and glass (#101): the map (`#mapbox`, fixed, the whole window) lies under everything, and the panel floats over its
   left side (on a phone: a sheet from the map's top band down). `mapCover()` measures how many px of the map the panel
   covers, from the layout rather than its sliding transform, and passes it to `world.setCover` (and `createWorld`'s
   `cover`), so the camera frames the rest: `world/view.js` (no three.js) turns the cover into `camera.aspect` and
   `camera.setViewOffset`, with the field of view spanning the free part's height, and eases it when the panel slides.
   Picking, labels and `screen()` all go through the camera's matrices, so they follow without change. In `style.css` the
   panel and the settings are frosted glass (`backdrop-filter` with `--blur`, `--sat` and the theme's `--bd` tone, under the
   `--frost` tint), the boxes over the map a lighter glass (`--glass`), and the controls inside the panel lit glass with no
   blur of their own, so the page pays for one large blur. The boxes over the map stand clear of the panel with `--inset`
   (a registered property that eases with the panel). `prefers-reduced-transparency` and browsers without
   `backdrop-filter` get solid surfaces (`--panel`, `--glass-solid`). `tests/glass.test.js` reads every theme's colours
   from the stylesheet and checks text contrast over the worst map behind the glass.
3. **`src/world/`: the diorama.** `index.js` builds the scene and returns the API `main.js` uses
   (`sync`, `pop`, `flyTo`, `kuvert`, `party`, `spawnGolden`, `buildAirport`, `endGem`, `project`,
   …). `api.project(id)` maps project ids to the map site where a beacon appears.
   `land.js` (and `geo.js`) compute terrain, distance fields and site positions without three.js;
   the other modules build meshes from them.
   The 3D models live in `src/assets/`, one file per asset, in a folder per family: `nature/` (tree, rock,
   sailboat, motorboat, gull (a herring gull whose wings bend at the wrist and glide between bursts of flapping, `wingPose`; all
   the gulls are one flock, `gullFlock`: five instanced meshes, five draw calls), bale), `buildings/` (house, cathedral, manor, kungsporten, refinery, dataCentre, tower,
   runway, snigelLogo, benkku, gupiMast, strom, rink, pitch, swimHall, busStop), `vehicles/` (tractor, tanker,
   dumpTruck, lowboy, digger, rubbishTruck, bus, train, freight, car, ville, cruiser, raggare, plane; `parts.js` and
   `lights.js` hold what they share: wheels, lamps, headlight beams, indicators; `models.js` is `MODELS`, the
   builder of each kind by name), `machines/` (crane, excavator, loader), `people/` (person, envelope, worker), `lovisa/`
   (church, townhall, pernaChurch, fort, plant, harbourCrane, ship, dataCentre, bags) and `tabletop/` (die, note,
   spareHouse; `canvas.js` the texture helper they share). An asset only builds its model (geometry,
   materials and the colours it comes in) at the origin and knows nothing of the land, the game or where it stands; the
   world modules import the files they need and place, instance and animate them. `world/vehicles.js` sizes the
   models for the board in a `MODELS` of its own (`BIG_SIZE`, `CAR_SIZE`). The terrain is its own module too:
   `world/terrain.js` builds the ground, its painted texture and the water from the land's data in `land.js`. The
   `tests/assets*.test.js` build every asset on its own; the ones that paint a canvas texture do so under `bun test`
   with `tests/canvas-stub.js`.
   A vehicle can also be drawn in Tinkercad and imported into code (`scripts/model-import.js`, the rules in
   `src/assets/vehicles/README.md`): its OBJ export is read with its colours, each shape sorted by colour (white
   headlights, red tail lights, orange indicators, magenta or a `--tint` colour the paint, cyan the second paint,
   the rest body; the lights split a lamp a part), turned (z up; its long side along x; the headlights to the front),
   scaled to `--length` and stood on the ground, and written as `src/assets/vehicles/<name>.js`, a `part(shape(…))`
   a shape in lists `paint`, `paint2`, `rest`, `front`, `rear`, `blink`, with the shapes' triangles in
   `<name>.shapes.js` (`shape.js` makes them geometries). So the asset editor edits an imported model like any other.
   The raggare's yank was the first (`yank.js`, used by `cruiser.js`: the meetups' `raggCar` and the night cruise,
   which takes its flashers and beam from it (amber flashers in front, the model's orange `blink` parts or two lamps of its
   own until it has them; behind, the outer red tail light a side flashes, as on an old American car (`cruiserTail`); glows at `AMBER_AT` and `TAIL_AT`;
   `CRUISER_BEAM`), and has no roof of its own colour
   when `cruiserRoof` is null). Its Tinkercad export is in `scripts/models/yank/`. `tests/model-import.test.js`.
   The keyboard moves the camera too (`world/keys.js`, both maps): the keys are read by place (`KeyboardEvent.code`), so
   the WASD places work on any layout (Dvorak, AZERTY); the arrows do the same, Q and E turn round the point looked at,
   Space rises straight up and Shift sinks straight down (camera x and z stay, shifting the target on the ground to keep
   the view angle, inside `minDistance`–`maxDistance`),
   R (by place) is faster, and the speed scales with the camera's distance. `createKeys` tracks held physical codes (not
   while typing in a field, nor with Ctrl, Cmd or Alt; `keyTyping` lets Space press a button reached with Tab via
   `:focus-visible`, while taking Space from a button only clicked; cleared on `blur`, `visibilitychange`, or an unprevented
   / Shift `contextmenu` so browser menus cannot leave a key stuck, and `syncShift` drops stale Shift state), and `keyStep`
   moves the camera and its target together each frame, inside the board's bounds; moving lets go of a follow and stops a
   flight. It replaces MapControls' own arrow keys (`listenToKeyEvents`), which only worked with the map focused.
   Following (`startFollow`, `followTo`, in `index.js`): a click on a vehicle follows it, and so does a click near a gull
   (on both maps; `buildGulls` in `world/nature.js` gives each gull an empty stand-in, kind 'mås', and `near` finds the one
   drawn within `NEAR_PX` of the pointer, since a gull is only a few pixels wide; it has no radio, and the chip's arrows
   leave it out); the follow chip's arrows step
   through the types on the board (`followCycle`, order `CYCLE`; IFK's and Jokerit's dump trucks are two types), and its ✕
   (`#fstop`) or Escape lets go. While following, the camera glides onto the vehicle and then moves with it rigidly
   (`folCam`: the vehicle's own motion is added to target and camera each frame), so the player can pan, turn and zoom as
   usual and the offset chosen is kept (to look ahead along its way); moving the camera never drops the follow (on both
   maps: `src/simple/index.js` does the same). With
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
`MAIN.turnarounds` puts a turning circle at a road's dead end (the Sköldvik road, by the refinery). `MAIN.works` lists
roads whose dead end is a workplace (the Sköldvik road: Kullo åkeri, the tip, Neste's gate): the road cars never drive down
them to turn round (traffic.js `toWork`); the workers' cars stand parked there instead (`staffCars` in sites.js: on Kullo
åkeri's apron, in Box Schakt's yard by the hut, and Neste's staff car park by the gate, `NESTE_STAFF`).
The lip also runs round the junctions' rounded corners (`net.mouths`) and the roundabouts' rings, but not along an edge
that is open (a mouth, a merge lane's inner edge: the edge lines' breaks).
Ramps (`interchange` in roadnet.js; `MAIN.interchange` is a list): Kullo's (`KULLO_RAMPS`) and Kungsporten's
(`KUNGSPORTEN_RAMPS`: ramp5 and ramp6 off r9 east of the E18, ramp7 and ramp8 off it west of the E18; an interchange can also have its ramps as arms of a roundabout, `ring`). The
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
`Builder.dry` in towns.js checks a footprint every 3 units, inside the board and 1 unit clear of every road. Every building
is also reached by road: `Builder.add` turns down one whose footprint's edge is more than `ROAD_REACH` (12) from a road's
edge (`nearRoad`, on land.js `roadD`), and the towns, villages and farms (main board and Lovisa) try their spots through
`Builder.roadside`, which pulls a spot out of reach in to the near side of the nearest road (within 60 units; the roads'
points kept in 20-unit cells), so they still fill out along their roads.
Sköldvik refinery is laid out in `src/world/refineryplan.js` (no three.js): a few big tanks (`CRUDE`, floating roofs;
`PRODUCT`, cone roofs), each in a square bund (`bundOf`), a row of LPG spheres (`SPHERES`), the process unit (`PROCESS`,
its parts within `PROCESS_FOOT`), the stacks (`STACKS`), the flare (`FLARE`, at the north edge), the control building
by the staff car park (`CONTROL`), the light masts (`MASTS`) and pipe racks
(`RACKS`: paths of right-angle runs, `rackRuns`; `loop` puts an expansion loop on the longest run, `loopOf`). Each
rack's pipes are planned there too (`rackPipes`: one path per pipe round the corners and the loop, down into the ground
at both ends), and the process unit's in the model file (`PROCESS_PIPES`: each from the run along the ground into a
column or the heater), so no pipe ends in the air. They stand on
the OSM outline `REF` and `REF_YARD`, the bay of land east of its southern tongue, paved and built up with it (land.js
`MAIN`). towns.js `refinery` draws the plan with the models in `assets/buildings/refinery.js` (`tankFarm`, `bunds`,
`sphereSet`: one merged mesh each; `processUnits`, `rack`, `stack`, `lightMast`). The big sign stands at `SITES.refSign`
(turned `refSignA`), clear of Neste's staff car park (sites.js `NESTE_LOT`). The workers in blue and yellow
(`WORKERS`; `workerSpots` places them on the ground, the process unit's decks and platforms, a ladder, a floating roof,
a sphere and a stack, from the same heights the models use) are one merged mesh (`assets/people/worker.js` `workers`),
shown by day only and not once the refinery is shut (`workersOut`). The tests stand the models up and cast rays at them
to check that each worker stands on something and inside nothing. The workers are the size of the game's other people
(person.js, ~3.6 tall: `WORKER_SCALE`). The flare (`flareStack`: the stack in a lattice derrick, red warning lights on
MAT.red) burns after dark only: `flareLook(night, t, off, wind)` (refineryplan.js, no three.js) gives how much of the
flame shows (none by day), its flicker, its lean downwind (particles.js `WIND`), its glow and how much smoke and how many
sparks; `flareFlame` draws it as three nested teardrops with a shader of their own (tongues, wobble, lean, edges fading)
and two additive glow sprites. Platform railings are closed rings (`railing`): an open cylinder's far side is culled. `tests/refinery.test.js` checks
that everything stays on that ground, clear of the shore, the road, the gate and each other, and that the racks run
through nothing, and that their pipes neither clash nor dangle.
The tanker at the Sköldvik pier (the Eagle S) sails on the world clock: `src/world/voyage.js` (no three.js) holds its
route down Sköldviksfjärden to past the board's south edge (a Catmull-Rom line through `ROUTE`, the heading taken from a
chord along it so a long ship turns slowly), and `makeVoyage().pose(t)` gives the phase (`docked`, `back` off the berth,
`turn` round in the wide water, `out` bow first off the board, `away`, `in` bow first to the berth), place, heading and
speed at any time, each visit's stay drawn from a seeded source (`DOCK`, `AWAY`). `src/world/tanker.js` builds the model
(one hull per livery, so each ship that calls looks different) and moves it; its materials clip it at the board's edge
(`renderer.localClippingEnabled`), so it sails off the model and not over the frame. With reduced motion it stays docked.
In winter it breaks a lane in the ice: `iceLane(V, t)` (voyage.js) gives the ship's footprints every `LANE.step` seconds
of world time over the last `LANE.life` (on a fixed grid of times, so they stay put), each open for `LANE.hold` seconds and
then freezing over from its edges (`laneOpen`), with its floes (`laneFloes`, seeded per piece). Each piece is only as
wide as the hull (`LANE.pad`), so the ice meets the ship, and its outline is ragged (`laneOutline`, seeded per piece).
tanker.js draws them a few times a second as grey slush of broken ice a shade darker than the sea ice, a thin ridge of
crushed ice round it (another outline of the piece) and floes packed in it, scaled by how frozen the water is (`winterK`).
The fishing spot in the bay east of the berth (`FISH_SPOT`): `src/world/fishspot.js` (no three.js) plans where things go
from the land's `sdf` and a seeded source (`fishingPlan`: anchored rowboats in deep water, an angler on the nearest bank,
holes in the ice each with a fisher sitting `FISH.seat` from it facing it, someone drilling a new one (`drill`), a
kicksled clear of them), and `src/world/fishing.js` draws a summer group and a winter group. `update` shows one by
`winterK` (as the boats are hidden on the ice), bobs the boats, jigs the rods and turns the ice auger (not with reduced
motion), and hides both once the paperclips reach the spot (`inGem`).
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
The road network (`src/world/roadgraph.js`, `roadgeom.js`, no three.js; `roadmesh.js` draws it; `roadtool.js` the
tools): every road on a board is a segment between two nodes, `L.net.N = { nodes, segs, marks }`. A node is `plain` (a
junction, a bend or a dead end), `ring` (a roundabout), `turn` (a turning circle), `edge` (where a road leaves the
board) or `merge` (a merge lane's end beside the E18); a segment has a `type` (`TYPES`: `grus`, `sten`, `vag`, `gata`,
`motorvag`, `ramp`, each with its width, its `kind` as the traffic sees it, its lane and its tightest bend; `gata` also
`park`, its parking lanes: `parkingBays` gives a segment's bays, and roadmesh.js paints their ends and parks cars in
about half, none on a bridge or by a joining road's mouth), its points
`[x, z, y]`, and its `street`: the name of the road it is part of. `buildLand` still shapes and levels the map's roads
with roadnet.js, then reads them into the network (`fromShaped`: junctions become nodes at the junction's middle, the
arms reaching on to it; a crossing road's two arms meet there; `MAIN.gravel` names the gravel roads), replays the
player's actions on it (`replay`, `actionsOf`, set from `createWorld`'s `opts.roads` by `setRoadActions`), and only
then stamps the roads into the ground, so a road the player built is carved in like the map's own. `streets(N)` chains
the segments back into streets (the map's ids, `v1`, `v2`… for new roads): `L.roads` are these, and `streetNet` gives
`L.net` from them (`yOn`, `project`, `surfaceY`, `turnarounds` and the traffic `graph`, each road with its `lane`), so the
routes, lights, parks and the rest work as before. `L.net.base` is roadnet.js's own result.
Actions (`applyAction`; saved in `S.roads` by board as `{ op: 'build', type, a, b, via? }`, `{ op: 'upgrade', at, type }`,
`{ op: 'bulldoze', at }`, `at` a point on the segment): `buildRoad` plans the line (`planRoad`: straight, or a quadratic
curve through `via`; the checks and their Swedish reasons), splits the segments it meets into junctions (`splitSeg`), goes
over the motorway on a bridge (or a motorway over a road), and gives the new road heights from the ground (`heightsOf`:
smoothed, bridges over water and over what it crosses, eased into the nodes at its ends). `upgrade` refuses
the kept streets (`keptStreets`: `ROUTE_ROADS`, parks, stops, the interchange, roundabouts, turnarounds, `roadOver`, loops)
a change of kind; `bulldoze` takes any segment (only a motorway with a ramp still on it waits for the ramp). `fromShaped`
keeps each map street whole in `N.whole`; `streetNet` gives `cut` (the map streets no longer whole), `street(id)` (a cut
one as it was whole, its ghost: what infra.js's routes, land.js's bus stops and loops and sites.js lay themselves out on,
and what `yOn`/`project`/`surfaceY` use for a street that is gone altogether), `gaps` (a ghost's points every 2 units with
no road under them) and `gapAt(x, z)`. The game's vehicles keep driving their routes, and `hideOnGaps` (vehicles.js) hides
a road vehicle while it is over a gap; the background traffic on a bulldozed stretch fades out (`retraffic`). An action that no longer fits when replayed is skipped (`replay`).
Shapes (`roadgeom.js`): `nodeShape` picks the road through a node (the two segments of one width nearest in line): they
meet untrimmed in one mitred row, so the road and its lines run on through it (two alone make a bend), and every other
segment is an arm, trimmed back to that road's edge and joined to it in two rounded corners (`fills`: the arm's mouth,
`corners`, and `gaps`, where the through road's edge lines and kerbs open). A node with no road through it is trimmed
all round with the asphalt in the middle. `segShape` gives a segment's rows from node to node. A ramp built onto the
motorway (`rampMerge` in roadgraph.js) does not split it: it ends in a `merge` node beside it, its first points a
merge lane with rows of their own (widening out of the motorway's edge), its `dir` an exit or an entrance by the
right-hand traffic on that side, and `N.marks` dash the motorway's edge line beside it.
`roadmesh.js` (`createRoadLayer`) draws each segment (its type's surface, lines, skirts, bridges, kerbs and lamps, guard
rails, ramp arrows, the gravel's humps and stones) and each node (a junction's asphalt and corner lines, a roundabout, a
turning circle) as groups of their own; `update(change)` redraws what an action touched. `infra.js` holds the layer
(`infra.layer`, `infra.refresh`) with the signs, cones and vehicle routes; `infra.pave` turns the Hax road's map
segments from gravel to a country road. `roadtool.js`: `applyLive` does an action on a board (the network, its streets
and traffic graph in place, the ground lowered and the trees cleared under a new road, the meshes, `vehicles.retraffic`),
and `createRoadTool` is the tool on the map. `tests/roadnet.test.js` covers it.
`tests/roads.test.js` (`bun test`) checks that the plan rebuilds today's network exactly and that every edit works.
Background traffic: `net.graph` is the network as the cars see it (nodes where roads meet, a roundabout one node; road ends
that are 'edge', off the board, or 'dead'). `traffic.js` gives each car a tour of its own through it, in its lane (straight on
or round a curve at a junction, anticlockwise round a roundabout, round in a loop at a dead end; at a dead end into a car park, the
map's `parks` in land.js, it noses into one of the bays left `free` for it (`plan(bay)`: its legs in, back and out, `rowPlan`
for a row of bays; given as its tour is planned: the one with fewest others bound for it or standing in it, `traffic`'s
`taken`; a car park with every bay taken is not driven to at all, unless it is the only way), stands there a while (`T`),
`P.park`, backs out, `P.rev`, and drives back the way it came: Kungsporten's `KUNGS_LOT` (every bay but the meetups',
the paving long enough at the far end, `WEST`, for its end bays to back out on; its lanes in and out start `edge`, a few
units in from the east end, so a car has room to swing over from r14's end, and the two bays beside the way in turn
straight in off the road), Snigel's pumps (`SNIGEL_PUMPS`: in on the shop side to one of the two pump lanes nearest the shop, out round the front of the canopy, no reversing; the front, left of the canopy, is the tankers') and Hax Bil & Plåt
(`HAX_GARAGE`, at the end of r12: a garage the cars drive into for repairs, `haxGarage` in sites.js)). Now and then the
raggare meet at Kungsporten or Snigel (`meetStep`, every `MEET_EVERY` s, `MEETS`; at Snigel `SNIGEL_MEET`, bays along its lot's west edge): five old cars (`RAGG_KINDS`, models `raggCar`: an eighties
hatchback (`golf.js`) and estate (`volvo.js`, with daytime running lights: `MAT.drl`), a seventies Soviet saloon
(`lada.js`), a Japanese saloon (`corolla.js`, with fog lights: `MAT.fog`) and a fifties American, all from Tinkercad; cars in `cars` with `c.ragg`, drawn as `c.model` in place of
their instances) come in from the nearest edges by the shortest way (`TR.toLot`: a tour with a goal, `goalCost` over
`distFrom`), cruising slowly, park side by side in the front row's meet bays (`KUNGS_MEET`, `KUNGS_LOT.meet`) and leave the
nearest way; Kungsporten queues meanwhile (`hooks.onMeet(place)`, once the first has parked: the news, `MEET_NEWS[place]` in main.js). The stores are Korvkungen,
Bygg-Bosse and Motonet (towns.js `kungsporten`), and `updateCars` in
`vehicles.js` drives them: each keeps its distance from what is in its way ahead, claims a junction before it drives in
(`junction`; one that has waited goes next), and queues at the blockade. Cars come and go only at the edge of the board, never in
the middle of it; at night some fade out where they are (and back in by day), and so do those on a road that is closed. The
lorries likewise leave and rejoin the board on the E18, to the north-east.
Commuters and yards: a car park may keep `staff` bays out of its `free` ones (Kungsporten's far end of the back row). Each
staff bay has a commuter (`c.job`, one more than the bays, vehicles.js `WORK_T`, `HOME_T`, `toWork`): by day (`nightK` under
.4) it drives in from an edge to a staff bay that is free (`TR.toLot`), stands there `WORK_T` s, drives home and stays home
`HOME_T` s. Commuters are out at night too (`k` 0), so a car parked at work stays. Home is for now the nearest edge of the
board (toLot's way out). When yards are added: give the map a list of yards (a dead end each, with bays and a `plan` like a
car park's, land.js `rowPlan`), give each commuter its own yard (`c.home`), start it there instead of off the board, and
send it home with a tour that has the yard for its goal (`walk`'s `goal`, `goalCost` over `distFrom` seeded at the yard's
dead end, as `toLot` is) in place of `goal = { edge: true }`; the tour to work then starts from the yard (`TR.from` its road)
instead of `fromEdge`. Keep `HOME_T` as the time spent at home, and let the night (`nightK`) keep them there. Another
workplace's car park gets commuters by giving it `staff` bays and adding it to the map's `parks`.
How many of each fleet the map draws is capped in normal play (src/caps.js `MAP_CAP`: tankers 5, dump trucks 8, rubbish
trucks 4, tractors 8, trains 4; the buses one per line, `routes.buss.length`), however many the player owns. Jokerit's
sticker goes on one of the first `JOK_BY` dump trucks bought, and only among the `JOK_SHOWN` (`MAP_CAP.dumper`) the map
draws. Debug mode's stress test (settings: 1×, 2×, 3×, `prefs.debugStress`, `stressOf`) multiplies the caps
(`vehicles.setStress`, `world.setStress`) and puts as many times the road cars on the board: each road car has
`STRESS_MAX - 1` spares (`c.spare` 2, 3, …), off the board until the test wants them and faded out again when it no longer
does.
The buses (`routes.buss` out, `bussHem` back: one line to each bus, in the order bought, `LINES` in infra.js) set off from
Borgå busstation (`BUS_ST`, `SITES.busSt`, `busStAt` in land.js; drawn by `busStation` in sites.js), right out onto Lovisavägen
(r4) into town and along the old Helsinki road (r0), and each drives out to a road that leaves the board (edgeOut) and back the
same way (edgeIn), left into the station to its platform, where it stands (`park`) before the next trip (two at a time,
`zone` on the way in, `zoneEnd` on the way out, `zoneRoom` 2: the second pulls up behind the one at the stop). The lines: Hagalund (r1 past Tjusterby's stop, r10), Helsingfors (the E18 west by
Kungsporten's ramp8, home by ramp6), Mäntsälä (r6), Pellinge (r3), Kotka (the E18 north-east by ramp5, home by ramp7), Emsalö
(r7), Box (r0 west) and Seitlax (r3, r16, r18). Roundabouts are driven as the cars do (`kp`, `ringWay` in infra.js).
At Tjusterby's stop (`BUS_STOP` in land.js: a road and a point by it; `L.stops` shapes it: `at(u)` along the road, `frame`, and a
bay on each side, one for each way, with its `shape` and shelter) the road is wider for a stretch (`BAY`): sites.js `busBays`
lays the bays' asphalt with `drape`'s `shape` and a kerb behind, and puts a shelter behind each; `nearSite` and `B.occ` keep
houses and trees off. A bus pulls into the bay (its lane a function of the point, `route`'s `ln`), stands there (`P.stops`,
`P.cost.left`: the clock stands still for `BUS_DWELL` s, and runs slow either side and in the station, `busWays` in infra.js)
while the cars go by, and pulls out without waiting: with its indicator on (the last moments at the stop, then `P.pull`) it
has right of way (`yieldOut`), and the cars and trucks coming up behind it stop and let it out (the movers in `updateCars`,
`clearAhead`), from the moment it indicates, so a gap opens beside it as the one alongside moves on. Its
indicators (`userData.blink`) follow `P.blink`: right into the bay, left out of it, right out of each roundabout, left into the
station, right out of it. The trip's money pops up at the stop and at the station. The trucks (tankers and their trailers, dump trucks, rubbish
trucks, the low-loader) and the buses carry small amber side marker lamps (`sideMarkers` in assets/vehicles/lights.js,
`userData.markers(side, t)`): lit while they drive, off parked, and those on one side blinking coming up to a turn that way.
Where a route turns is worked out from its shape (`turnsOf` in world/blinker.js, no three.js, tests/blinker.test.js: the
heading swinging by more than `MIN` within `WIN` units; round a roundabout only the right indicator on the way out), and
`P.blink` where a route says (the rubbish trucks' loops); a dump truck's hazards blink them all, and the low-loader's
follow the truck towing it; a bus's blink with its own indicators. The bus is a Tinkercad model (`bus10.js`, in its own
livery): `bus.js` sorts its orange lamps into indicators (at its ends) and side markers (along its sides, `markerSides`),
and draws only the number on its route displays (`#FBFBFB`, `BUS_SIGN`; `userData.route(text)`, dim orange, dark
until a route sets one). Turning loops (`L.loops`, `turnLoop` in
sites.js, `loopIn`/`loopOut`/`loopWays` in infra.js) are left for Lovisa's rubbish trucks at Valkom.
Traffic lights (`lights.js`, the map's `lights`: [through road, other road] pairs) stand at the big junctions on r0 and r1: a
post at each way in at its stop line (`light.stop`: where the cars stop, traffic.js `BOX`; the post just ahead of a
waiting car's front; a truck or bus waits `LIGHT_BACK` (vehicles.js) further back, so one turning in from the road across
can swing round its front), and a two-phase cycle (the through road, then the other). The through phase is the
through road's ways in, and where the through road ends at the junction the way straight on from it too (`mainStreets`
in signal.js, `light.main`, `light.phaseOf(road id)`: on the simplified map a road can change its name at a light,
Helsingforsvägen going on as Nya Borgåvägen, and its two halves must share a green). The cars stop at red
in `junction` (`c.lit`), and the player's fleets too (`lights.onPath`: where a route passes each, and its phase either way).
The cycle itself is `signal.js` (no three.js; tests/signal.test.js): each light keeps its own clock (`light.sig`), and the
all-red before a green is held while anyone is still in the junction box (`boxBusy` in vehicles.js, up to `HOLD_MAX`), so
something that came in late is never crossing when the other way gets green. A car standing still for the red does not
count: it stops short of its way into the junction, and where another junction is close by (Alexandersgatan's light on the
simplified map, Fredsgatan's junction a few units off) its stop line lies inside the box, so the all-red would wait for it
while it waits for its green. The green is actuated: each light counts the queue on its
phases' ways in (`light.ways`: pieces back along each road from the stop line, `approachLoad` in signal.js, a truck or bus
counting double, and anyone asking `lights.stop` within 40 of it, so nobody waiting is missed), and `stepSignal` holds a
green past its time while more than `CLEARED` is still queued on it (up to `MAX_GREEN`; for good while nobody waits on the
other road), and ends it early after `MIN_GREEN` once nothing comes on it and the other road waits. Which queue that is,
on the green phase, is the last-car rule (`markGreen`, `greenStep` in signal.js, kept as `light.ctl` on the group's first
light): as a phase turns green, each of its ways in has its queue counted (`queueOn`: from the stop line back, each within
`QUEUE_GAP` of the one before) and the last of each marked, and the green lasts until all those cars have left the
junction (off their way in and out of the box: `CLEARED` is 0, `MAX_GREEN` a safety cap). One who comes up meanwhile
goes too, as the way's new last, while more than `LAST_LEFT` are still to go, at most `LAST_EXT` times a way each green;
otherwise it takes the light as amber (`lights.stop(light, ph, d, who)`, `toldStop`) and waits for the next green. With
nobody waiting on the other road nobody is stopped, and the green stays. The room past the box (`roomPast`, `j:box`,
`linkFree`, below) keeps the last car from going in to stand in the middle. Lights grouped on one
clock (`SYNC_R`: K8, K7 and K5 on r0 in Borgå) sum their queues. Each light of a group decides, as the group's through-road
green ends, whether to skip its own other road that cycle (`skipSide`, `light.skip`: it keeps its through road green
instead): when nobody waits there, or when a light of the group closer than `RIVAL_R` has a bigger queue on its other road
(K7 beside K8: what r9 lets out at K8 fills the 29 units between them at once, so K7 takes it on green rather than stop it
in K8's box; K7's own queue grows until it is the bigger one). A skipping light's other-road queue does not count towards
the group's: holding the others' green for it would only keep everyone waiting. At a grouped light the all-red does not
wait for a truck or bus held in the box, nor a car stopped a while behind another there (`boxBusy`): what holds them waits
at the next light of the group, on the same clock. A truck or bus does not go through on green when the next light along
is so close (`nextLight`, `linkClear` in signal.js: room between the boxes less than its length and `LINK_SPARE`) and red
for it: it would be left standing in the box behind; and it waits at the car's stop line, not `LIGHT_BACK` further back,
on such a short stretch (`SHORT_LINK`), so it leaves the box behind clear. The followed junction's readout shows them (`kö` through road/other). Nobody goes in on green without room past
the box either: a fleet vehicle checks its path beyond the box for its own length (`roomPast`, reason `box`, `by` what
takes the room), and a car the same stretch for stopped cars and for trucks and buses (`j:box`). Only what goes its way or
across takes that room, never one coming the other way (`moverTakes`, `carTakes` in signal.js): the lanes close in at a
junction's mouth, and two buses facing each other across one would otherwise each wait for the other for good.
At a roundabout nothing goes on to the ring with no room past its way out of it: it would stop on the ring, those behind
it on the ring too, and a full ring stops every way in (r9's queue back from K8 locked the Kungsporten ring, K10 and the
car park's exit, and the buses and tankers on it, each 'ahead' of the next). A car (`exitFull`, reason `j:exit`) wants a
car's length and `RING_CLEAR` past the ring's edge, one more for each car already on the ring for the same way out, with
anyone slower than `EXIT_CRAWL` there counting as standing; it looks again until it is over the give-way line, dropping
its claim. A truck or bus (`ringYield`, reason `ring`, `by` what takes the room) wants its own length past its stop line
there and `RING_CLEAR` (`roomFrom`, as `roomPast` at a light).
Nothing drives through anything: the player's vehicles on the road are `movers` each frame, the cars stop behind them as
behind each other, and the fleets (`shuttle`, `roam`) slow behind cars and each other (`clearAhead`) by running their clocks
slow (eased, `easeF`: quick to brake, gentle to pull away; a shuttle's path without a cost of its own is slower round bends,
`bendCost`); one held for good reason (`legit`: a red light, the blockade, Snigel taken, or behind one that is) is waited for.
Nobody drives through anybody to get on (`givesUp`): only a true deadlock, a ring of vehicles each waiting behind the next
(`inCycle`, through `heldBy`), is broken after `PATIENT` seconds, any other wait after `STUCK_LONG`. At a roundabout the fleets give
way to the ring (`ringYield`: they stop at its edge while anything on it is at or coming round to where they join; `ringRuns`
finds a path's 'ring' pieces). On the E18 a truck's lanes are laid out in place in its path (infra.js `route`), so a ramp's end
joins its merge lane directly. Where a route turns from one road, ramp or haul track onto another, `route` rounds the
corner (`fillet`: a curve through it, up to `FILLET` either side and wider round a sharp turn, the lane drawn in towards
the middle only round a hairpin, past 120°), so a truck swings round a turn in its own lane and never pivots on a junction's
corner point. A road piece given the ordinary lane (`ROAD_LANE`, 1.3) drives that road's own (`laneOn`: the road graph's
`lane`, roadgraph.js `TYPES`, the one the cars keep to), so on the roads every vehicle shares one line, and the fleets leave
it only for their own stops, yards, tips and sites. On the E18 the trucks and buses keep to the outer lane and the cars to
the inner one, so the cars don't queue behind them.
A roundabout's ring pieces (`ringWay`) start and end in the lane (`LANE` right of the centre line), and `laneAt` is drawn
straight from one point's lane to the next's, so a path's way onto or off a ring keeps to its side. Those pieces and the E18's
(`LAID`) are not smoothed into the road beside them.
Right of way, without lights: buses go first; otherwise the main road, the roundabout and the E18 go before the side road, the
ring and the ramps, and the right before the left. The fleets (`junctionYield`, `mergeYield` in vehicles.js; `JN`,
`majorAt`, `jPasses`) slow for the cars coming on the main road or from the right at the next junction they pass, and a
ramp's merge waits for the E18. Each publishes where it goes next (`v.jNext`: the node, how far, whether it is on a side
road, a bus, going), and the cars in `junction` wait for one that is in the junction, a bus, one about to go, or one on the
main road when they are on a side road (unless it is held itself, `jNext.held`), then for the main road, an oncoming car
going straight when they turn, and from the right (`c.jwhy` says which; after `CAR_PATIENT` s a car goes). The rules do not
apply at lights. A large vehicle stalled for `STALL` s (`stallStep`) takes the way (`v.boss` for `BOSS` s: it ignores the
lights and the yielding, and the cars wait for it).
The collision boxes are each kind's own body (`BOX`: half length and half width, scaled by `BIG_SIZE`; `CAR_HW`), and
`pathClear` and the cars measure to the box's edge (`rectD`), not to a circle.
In developer mode (`world.setDev`, from main.js `DEV`) a shift-click on one of the player's vehicles calls
`vehicles.sendHome`: a timetabled fleet's vehicle (`shuttle`: tankers, buses, rubbish trucks) has its clock offset set so it
stands at the start of its round, a bus on to the next of `LINES`; a dump truck (`roam`) is put on its way home a little
short of it, empty, and drives in to load as after any trip.
The B key in developer mode (`showBoxes`) draws the collision boxes over the map (`drawBoxes`): the fleets orange, magenta
while yielding or taking the way, the cars cyan, and anything driving through another red.
Debug mode (Felsökningsläge, `src/debug.js`: DOM-free and tested) is a switch in the settings that shows only in
developer mode, saved in `prefs.debug` and ignored outside developer mode. While on:
- every vehicle the map holds is on it (`debugFleet` in main.js `worldState`: each fleet asked for `MANY`, and each fleet's
  own cap in vehicles.js keeps it to what it holds; the depot, Box Schakt, the bus stops and the railway with them). Only
  what is drawn changes, not the game or the save.
- `world/debugview.js` draws the roads as the cars see them (`L.net.graph`, pale blue, crosses at the nodes; drawn again
  when the network changes), the fleets' routes (every path in `infra.routes`, orange), a diamond over each vehicle held
  up in the colour of why (`vehicles.debugHeld`, `reasonColor`: red lights, giving way, queueing, the blockade, parked), and
  for the vehicle followed its way ahead (a green ribbon) to a ring at its goal. The collision boxes are on too.
- `world/debugmode.js` `debugMode` holds the rest of debug mode's part of the world, for the old board and the simplified
  map alike (each gives it its scene, land, routes, vehicles, overlay, camera and following): the junctions' K labels, the
  vehicles' ids when zoomed in, the traffic log, and what the world's API passes on (`setDebug`, `debugStats`, `debugLog`,
  `debugLogClear`, `debugReport`, `debugShot`).
- A click on a vehicle follows it, as always, and a click near a background car follows that (debugmode.js `carNear`, by its
  place on the screen; `carProxy`, a stand-in moved to it each frame, is what the camera follows).
- main.js `setDebug` refreshes a readout in the map's bottom-right corner (`#dbg`, folded away with its header, saved in
  `prefs.debugFold`) twice a second from `world.debugStats(HELD)`: the frame rate, the cars, each fleet on the road and how
  many have stood for more than `HELD` s, how many are held up for each reason, and the vehicle followed
  (`vehicles.debugInfo`: its state, why it waits and for how long, its goal and the roads ahead; `selLines`).
Why a vehicle is held up is a reason code set where it slows: `v.why` in `shuttle` and `roam` (the strongest limit that
frame: `light`, `giveway`, `zone`, `ring`, `junction`, `merge`, `ahead`, `path`, `busout`, `queue`, `tipq`, `home`), `c.why`
for a car (`light`, `blockade`, `park`, `car`, `mover`, or `j:` and `junction`'s own reason, `c.jwhy`), with `v.wt` / `c.wt`
how long. `REASONS` in src/debug.js gives each its Swedish text and colour. A route's goal is `P.goal` (and `P.goalBack`
for one driven back along itself), set at the end of infra.js `buildRoads`; a car's comes from its tour (`carGoal`: a
car park's `name`, the edge, or the next tour). New debug views go behind the same switch.
The traffic log (`src/debuglog.js`, DOM-free and tested) runs while debug mode is on. Every junction of the traffic graph has
an id and a name (`nameNodes`: K1…Kn in the order of the names, so the same network gives the same ids; the name from the
roads that meet, 'r0×r2' or 'Rondell r1/r9/r23', and a kind: rondell, ljus, korsning or möte), labelled on the map
(debugmode.js `nameJunctions`, again when the network changes). The vehicles have ids (vehicles.js `idOf`: TANK-n, BUS-n, DUMP-n,
SOP-n by their place in the fleet, BIL-n / RAGG-n by the car pool's slot), and so do the routes (`P.routeId` in infra.js:
TANK:snigel-1, BUS:Pellinge, BUS:Pellinge:hem, DUMP:hindhar, …; a car's tour `TOUR-n`, traffic.js `tourId`). Twice a second
debugmode.js gives `jamLog` the vehicles held up (`vehicles.debugList`: id, why, the junction it is at or coming to, what holds it
up), and the drive-throughs and stall breaks as they happen (`vehicles.debugEvents`, from `givesUp` and `stallStep`). The log
keeps each junction's vehicle-seconds held, its peak and its reasons, jam events, and a sample every `SAMPLE_EVERY` s.
A vehicle queued behind another (`FOLLOW`: car, mover, ahead, path) takes the reason of the one at the head of its queue
(`settle` in src/debug.js, by the `by` ids; the map's marks and the readout too, `settleRows`), so a queue at a red light is
the red light. Only a stuck vehicle is a jam (`isStuck`): one in a ring of vehicles each waiting for the next (`loop`, a
deadlock, after `JAM_AFTER` s; magenta on the map), or one held `LONG_WAIT` s whatever the reason (a parked car never is). The readout lists the
junctions where something got stuck ("Fastnat", by each junction's `stuck` seconds); "Spara logg" first asks what the player saw
(the `#dbgdlg` dialog: text required), then shows it all as JSON to copy (`#dbgcopy`: the clipboard, else the text
selected for the person to copy; an app's web view, such as the preview's, may allow no downloads) or download (`#dbgdl`), with a picture of
the map as it was when "Spara logg" was pressed (`world.debugShot`: the view rendered, the labels and debug tags drawn in from
the HTML overlay, a JPEG) shown beside it to save or download (`#dbgimgdl`) under the log's name, both shared at once where
the page may (`#dbgshare`, the share sheet), its name in `details.screenshot` (`world.debugLog(meta, details)`, `exportLog`: a `readme`
with instructions for whoever reads it, then `details`: that text, the vehicle or junction followed and the camera, then
only what is blocked: the junctions where something got stuck and those in `focus` (the one followed, the one the camera
looks at), the vehicles stuck now with what holds them up and the head of their queue (`stuckNow`), those held at those
junctions, the one followed, and their routes, reasons and events, with the last samples), "Nollställ" starts it again.
For a script stress-testing the junctions (debug mode on, `prefs.debugStress` 1–3, `world.noRender` to run the traffic
without drawing it) `world.debugReport()` (dev only) returns the whole log instead: every junction that held anyone (`nodes`,
with name and kind), all events, the samples and every named junction's place.
Scripts need not wait for the traffic in real time: with `world.paused` set the frame loop leaves the world alone, and
`world.debugStep(secs, dt)` runs the main board's traffic on by `secs` of world time as fast as it computes, the log kept
as in play. Scenarios set traffic up on purpose: `world.debugQueue(road, toward, n)` stands up to `n` background cars
nose to tail on `road` back from its junction with `toward` (`debugQueue('r9', 'r0')`: r9 from K8 back to the
Kungsporten roundabout), each on a tour of its own from there; `debugQueueLeft(ids)` counts those not yet through that
junction and `debugQueueState(ids)` gives each one's state; `debugLights()` every light's place, roads (`thru`, `side`),
states, skip, hold and queues; `debugClaims(x, z)` who has claimed, is committed to or has priority at the junctions near
a point. All of these work on both maps (`src/world/index.js` and `src/simple/index.js`, `world.noRender` too); on the
simplified map a road is named by its street (`debugQueue('Grönkullavägen', 'Nya Borgåvägen')`). The log sampling is
debugmode.js `sample`, which both the frame and `debugStep` call.
A click on a junction's K label (or near its middle, with no vehicle there) follows the junction (`crossProxy`,
`followJunction`): the readout shows its lights and who waits there, longest first (`crossInfo`, `jamLog.heldAt`,
debug.js `crossLines`). Zoomed in (the camera within `TAG_ZOOM`), every vehicle near what the camera looks at wears its id
(`drawTags`, overlay.js `tags`), red while held and magenta when stuck. An agent can do the same from Playwright on the dev server:
`window.__world.debugLog()`. Keep `LOG_README` in step with what the file holds.
While debug mode is on the game can't end badly: main.js sets `S.noEnd` (every tick, and in `setDebug`), and game.js then
skips jail on the second exposé (`exposeDue`), Albert's sabotage (`albertStep`) and GEM's ending project (`gemProject`).
The win (`p_flyg`) still ends the game. `S.noEnd` goes into the save with the rest of `S`, but each tick sets it again from
the switch, so a save loaded without debug mode can still end.
A truck held up behind a car for `LATE` s (or late on its timetable, a shuttle's clock behind) flashes its high beams
(`v.flash`, `flashOf`) and, where the road ahead is its own, about straight, without lights and with nothing coming for
`PASS_LOOK` (`passable`, `oncoming`), overtakes: `passStep` gives the follow to use, `passLane` the lane offset's factor (out
in the other lane at `v.ov` 1; a semi-trailer follows it out, `articulate`'s `m`), and the cars coming the other way stop for
one out in their lane. Not the buses. Nothing may be in the other lane for `PASS_LOOK` along the way (`otherLaneBusy`), no
light for 140 beyond the pass; one out passing goes back in if something comes before it is alongside, and never stops at a
red light out there. The trucks and dumpers also look along their own way for anything on it (`pathClear`: round a
roundabout or a bend, where `clearAhead`'s straight look misses), and the cars stop for any part of a truck's body (`bodyD`). Two of the
player's vehicles meeting in a bend, each held up by the other and coming towards each other, are passing, not queueing
(`passing`, signal.js `oncomingMutual`): the first to look goes on, and the other waits for it to pass. Without it both
stood for good where their long boxes swing across the middle of the bend.
Their speed (`paceAt`): the E18's, less on other roads, slow in lots, fields, loops and roundabouts and near Kungsporten,
Kullo åkeri, Box Schakt, Biltema and Snigel (the tankers' paths are timed by it: `bendCost`'s rate).
Time of day (`src/world/daytime.js`, DOM-free and tested): `tod` runs round the clock (`DAY_T` midday, `NIGHT_T`
midnight, the sun up until .7). The sun/moon button (main.js, `prefs.time`) goes day, night, cycle (`nextMode`); in the
cycle, the default, a day lasts `CYCLE` s (`stepTod`), and switching to day or night eases forward through dusk or dawn.
world/index.js `applyTime` lights the board from `tod` and gives the vehicles the night (`nightK`), which thins the
background traffic and keeps the commuters home. A night cruise holds it at night whatever the mode.
The season likewise (daytime.js `SEASONS`, `prefs.season`): the leaf/snowflake button goes summer, winter, cycle
(`nextSeason`); in the cycle, the default, summer and winter take turns `SEASON_DAYS` days each (`winterAt`, over
world/index.js `yearT`), and winter.js eases the snow in and out.
Headlights (`addBeams`, `headlights(o, night, high)`): the trucks, buses, rubbish trucks and Ville's taxi light the road ahead
at night (`nightK`, the update's night), and the high beams flash a glare at the lamps by day too. Each vehicle has one
quad of light ahead of its lamps, textured with `beamAlpha` (`world/beam.js`, no three.js, tested in `tests/beam.test.js`):
a rounded fan, narrow at the car and widening ahead, in which two spots by the lamps widen and run together into one
pool over a faint spill, with a dim glow on the road at the lamps; the right side reaches a little further. Old
vehicles (the raggare's cars, the cruise, tractors, Neste's diesel, `OLD_SHARE` of the background cars: `c.old`) have
warm lamps (`MAT.lamp`, `TONE.old`), the rest white ones (`MAT.ledLamp`, `TONE.modern`); `lampTone(g, old)` sets a
model's, and the background cars draw their front lamps in instanced meshes, one per tone. A car standing in its bay
dims to parking lights (`c.pk`, `parkFade`, `PARK`): its beam goes out (the instanced beam's tint, or `headlights`'s
`park`) and its lamps switch to `MAT.lampPark`/`MAT.ledLampPark`, lit at `PARK.glass` of their full night glow.

## Cinematics

`cinematics/` holds films made apart from the game, not linked from it yet. `cinematics/intro/` is the intro: its
own three.js scene with its own, more detailed models, textures and synthesised sound, nothing imported from `src/`.
Like the game, its logic (`lib/`: timeline, road, cameras, sky, sound) has no DOM or three.js and is tested in
`cinematics/intro/tests/`; `render.js` renders it to a video through headless Chromium and ffmpeg. Its README
describes the film, the commands and the files. The song it plays is never in the repository.

## The asset editor

`editor.html` (on the dev server only: `bun run dev`, then `/editor.html`; the build leaves it out) edits the vehicle
models where they are written. Every model is `part(geometry, colour, { x, y, z, rx, ry, rz, sx, sy, sz })` calls merged
into a geometry (world/kit.js). The editor sets `globalThis.__ASSET_TRACE` before the models load: then `part` keeps
where it was called from (`userData.src`, `file:line:col` from the stack) and `merge` which vertices came from which call
(`userData.parts`; the game never sets it). The page (src/editor/main.js) draws a model with the game's own builder
(`MODELS`), picks a part by the face clicked, outlines every piece that call makes (one in a loop or a shared helper
makes several), and sends an edit (move, size, colour) to the dev server (`/__asset/edit`, the `asset-editor` plugin in
vite.config.js), which rewrites that call in the file (src/editor/source.js `editPart`: numbers added to or multiplied,
missing keys added, a worked-out value wrapped, `(sd * 1.325) + .2`; a colour or placing not written out there is
refused, not guessed). Vite reloads the page with the change, and the model, part and camera are kept. Only files
under src/ are written. tests/assetedit.test.js covers the rewriting.

The view is drawn sharp (at least twice the screen's pixels), lit as the game lights its vehicles (ACES, a room
environment) with soft shadows; Frame (F) puts the camera on the whole model, Shadows and Wire switch those. Every part has
a short name, `dumpTruck:30 · box 6×2.6×2.7` (`partLabel`, `shortGeo`: the file, the line and the geometry with its first
sizes as written), and the model's parts are listed by it on the left (`/__asset/infos` names them all in one request;
a swatch of each part's colour, `·2` for a second call of the same name on one line, `×n` for the pieces one call makes):
hovering one outlines it, clicking picks it. A picked part has arrows (TransformControls on a pivot at its middle):
dragging moves its vertices for the preview, snapped to the step in the part's own frame, and letting go writes the move.
The arrow keys (x, z) and PgUp/PgDn (y) move it by the step (Shift: ten), and its placing as written (`partInfo` `values`: a
number, or the text where it is worked out) can be typed in. None of this changes the game's models: they stay merged
geometries, one draw per material.

Close up, the trucks and the bus show more detail (assets/vehicles/detail.js: rounder tyres with rims and caps, mirrors,
grille bars, steps, amber roof lamps, a fuel tank, the tanker's bands and ladder): each model's detail is one merged
geometry shared by all of that model, in a `THREE.LOD` (`addDetail`) that the renderer shows only within `DETAIL_NEAR` of
the camera, so the map far off draws what it drew before and vehicles.js does nothing for it per frame.

## The realistic-scale map (being built, issue #89)

A new map at 1 unit = 1 metre is being built beside the board, from real map data. Until it has everything the board has, the board stays the game's map.

- `scripts/osm-import.js [main|lovisa]` (Bun; `--refetch` to download again) fetches the board's area from OpenStreetMap through Overpass in chunks (cached in `scripts/.osm-cache/`, git-ignored; a chunk the servers refuse is asked for again in four parts) and the terrain heights from Copernicus GLO-30, and writes `public/map/<board>/`: `meta.json`, one `t_<ix>_<iz>.json` for each 1 km tile, `height.bin` (a 30 m grid of Int16 decimetres) and `overview.png` (the whole board as one picture, 8 m to a pixel, its alpha the kind of ground). These files are committed, and the build copies them as they are, so the game makes no outside requests. Never edit them by hand.
- `src/map/` is shared by the import and the game, with no DOM and no three.js: `frame.js` (the projection: the same origin as the old board, so an old map point times `OLD`, 1000 / 44, is the same place; `BOARDS`, the tile grid), `tilefmt.js` (the tile format: `encodeTile`, `decodeTile`, `ROAD_CLASSES`, `FLAG`), `style.js` (the ground's colours, shared by the overview picture and the game), `raster.js` (scanline painting, exact distance fields), `ground.js` (the height grid, the shore field of a tile, `groundY`: the land climbs out of the sea in a low beach and the sea bed slopes away) and `store.js` (`openMap`: loads the meta, the heights and tiles on demand). For a host that serves no `.bin` files and only so many files (the preview artifact: at most 512), `scripts/pack-preview.js` copies `dist/` to `dist-preview/` with the heights as base64 JSON (`heightBytes`) and the tiles packed one file per column (`meta.packs`, read by `packed`).
- `scripts/mapimport/` is the import's own logic, also without IO: `geom.js` (simplify, clip, split at the tile grid, join ways into rings, the sea from coastlines: land on the left, water on the right), `build.js` (`buildTiles`: OpenStreetMap elements to tiles; `classify` for roads, `areaKind` for areas), `roadheight.js` (every road point gets a height: on the ground, bridges as level decks lifted clear of what they cross, embankments up to them no steeper than `GRADE`), `height.js` (Copernicus is a surface model, so the lowest of each neighbourhood is taken and blurred) and `overview.js` (the picture and a PNG writer).
- A tile holds its roads (split at junctions and at the tile borders, each with its two node ids, class, name in Swedish where there is one, flags, lanes and points `[x, z, y]`), buildings (footprint, floors, kind, name), areas by kind (polygons of rings filled by the even-odd rule: `sea`, `tide` for inland water at sea level, `lake`, `forest`, `farm`, `res`, …) and lines (`rail`, `river`, `pier`, `runway`). Tiles that are only open sea are listed in the meta and not written.
- `tests/mapimport.test.js` and `tests/mapground.test.js` cover all of it on small made-up maps.
- `src/world2/` is the world that draws it, opened with `?map=ny1` (`main.js` picks `world2/index.js` over `world/index.js`; methods it does not have yet answer with a no-op). From far away the board is one coarse mesh with `overview.png` on it; closer in, `tiles.js` loads the 1 km tiles round the point the camera looks at (`showRadius`), one a frame, and each layer adds its part to a tile's group: `terrain.js` (ground mesh from the height grid and shore field, a texture painted from the tile's areas, a water sheet), `roads.js`, `buildings.js` and `trees.js`. The coarse mesh is cut away where a tile is shown.
- The layers' shapes are plain arrays made in `src/map/`, testable without three.js: `roadshape.js` (`specOf`: a road's width, surface and lines from its class, lanes and flags; `tileNet`: a tile's segments and the neighbours' that meet them as a small network for `world/roadgeom.js`, which takes a per-segment width `w` and an adjacency index `N.at`; `tileRoads`: asphalt, painted lines, embankments and bridge sides), `buildshape.js` (`lookOf`: shed, house, block, hall, shop, tank, church or public from the kind, the size and the land; gabled roofs on near-rectangles, flat roofs by ear clipping) and `treeplace.js` (`tileTrees`: a steady, evenly thinning list of spruce, pine and birch off the roads, buildings and water; `treeShare`: how many a far tile draws). `tests/mapshape.test.js` covers them.

## The simplified map at 1:6 (the game's map, issue #136)

A second map from the same real data, made to play on rather than to be exact: the real place, but the game's own roads,
houses and trees at the game's size on it, about six times bigger than at true scale. It is the game's map (issue #150):
`main.js` picks `simple/index.js` by default (`src/mapchoice.js` `mapFor`; methods it does not have answer with a
no-op). The old board stays reachable with `?map=gammal` (`world/index.js`) and the realistic-scale map with `?map=ny1`
until they are removed; `?map=ny` still opens this one. The old board's roads (`S.roads.main`) and this map's
(`S.roads['ny-main']`, `'ny-lovisa'`) are saved apart, so a save's roads built on the old board are not on this map.

- Scale (`src/simple/frame.js`): `K` = 8 m of the real map to a unit, while the models keep the old board's size (about
  1.35 m to a unit), so `RATIO` ≈ 6. Heights are drawn at `VZ` = 2 times the map's own scale (`hUnits`). The boards are
  the realistic map's (`src/map/frame.js` `BOARDS`) divided by `K`.
- `scripts/simplemap.js [main|lovisa]` (Bun) builds it from what `scripts/osm-import.js` left (the OpenStreetMap cache
  and `public/map/<board>/`'s tiles: run that first) and the National Land Survey of Finland's 2 m elevation model
  (bare earth, 6 by 6 km GeoTIFF sheets from the kapsi.fi mirror, cached in `scripts/.dem-cache/2m/`, git-ignored;
  `scripts/simplemap/dem.js` names the sheets and samples them every 0.625 units, 5 m, each sample the weighted mean of
  the 3 x 3 pixels round it). It writes `public/map/simple-<board>/`: `meta.json`, `roads.json` (the
  road network in the game's own format, `world/roadgraph.js`), `height.bin` (that grid as Int16 centi-units, each
  row as differences from the one above, deflated; kept as Int16 in the game too), `water.bin` (each lake's and river's
  level, a pixel to a unit, Int16 centi-units, deflated), `ground.png` (the kind of ground, a pixel to a unit, as an index
  into `src/simple/paint.js` `KINDS` in its red channel), `houses.json` and `places.json`. Committed; never edit by hand.
- The import's logic, without IO, in `scripts/simplemap/`: `roads.js` (`buildNetwork`: picks the prominent roads (every
  tertiary road and up, the lesser ones only when their name runs far, and the ones the game names), joins them at
  OpenStreetMap's shared nodes, makes each roundabout one ring node, pulls a divided road's two carriageways onto one
  two-way road between them, takes the motorway's ramps out (the game builds its own), merges close nodes, drops
  duplicate and short dead-end pieces, thins parallel lesser roads, merges junctions closer than 8 units, spreads arms
  that meet too sharply, joins pieces end to end and smooths them), `net.js` (`writeNet`: heights from the ground,
  bridges over water (at the water's own level: `heightsOf` takes `env.waterY` as a function too) and where OpenStreetMap
  had them, a junction by a bridge raised to its ramp, then the ramps with `roadgraph.js buildRoad`), `land.js` (the
  picture of kinds, the water and the sea, the height grid: banks over the water beside them, a bed under all water),
  `water.js` (each lake's and river's level from the model, which lays them flat at their surface; the shore as a
  smoothed distance field so it runs smooth between pixels), `houses.js` (`pickHouses`: about one
  real building in fifteen, the bigger first, each as one of the game's houses with room round it, off the roads,
  within a short drive of one, its long side along the road), `places.js` (the old board's place names where
  OpenStreetMap has them, the refinery's tanks from the real ones), `gamesites.js` (the game's places, below) and `png.js`.
- `src/simple/` draws it: `index.js` (the world: camera, lights, the frame loop, live `Grafik -> Låg / Hög` quality
  switching), `terrain.js` (the ground in 128-unit chunks grouped into coarse 512-unit `q = 8` super-chunks when far,
  each chunk as fine as its distance asks in `lod.js` with a ~2.5 ms/frame rebuild budget and pre-allocated TypedArrays;
  seams share their normals; distance-faded noise detail disabled on Low), `paint.js` (the kinds' colours, in the old board's palette, and the
  sea bed by its depth), `ground.js` (`groundY`: the ground cut and filled to a road's bed; `groundAt` and zero-allocation
  `roadBeds().heightAt`/`distAt`: to every road near at once, the most
  any raises it less the most any lowers it, never above a road over it, so it runs smooth where roads meet or run side
  by side at different heights; a bridge's deck, more than `FILL` over the natural ground, leaves the ground under it
  be; `wetness`: the water smoothed across its shore, so the ground is never filled into a lake or river), `land.js`
  (`groundOf`: the ground and how far a road is, as the game reads them), `water.js` (one greedy-merged sheet of water over the lakes and rivers at their
  levels; the sea is a plane at 0), `roads.js` (the game's own road layer, its static and instanced meshes merged by 512-unit area, with
  low-quality toggle for loose pebbles and E18 posts), `forest.js`, `treechunks.js` and
  `nature.js` (trees baked into merged static vertex-colored chunk meshes across 3 LOD tiers: pre-built whole-map 512-unit
  LOD 2 super-chunks plus lazy time-budgeted 128-unit LOD 1/LOD 0 chunks with per-chunk frustum culling, LOD 0 shadows and
  wind sway on High only; the houses),
  `places.js` (the cathedral and Kungsporten's stores via `buildPlaces`, and the full reworked Sköldvik oil refinery via
  `buildRefinery`, ported from `world/towns.js` with `src/assets/buildings/refinery.js` and `assets/people/worker.js`:
  crude/product tanks in walled bunds, LPG spheres, process unit, pipe racks with expansion loop, stacks, light masts,
  control room, 16 daytime workers, animated night flare with PointLight glow/smoke/sparks, GEM-1 shutdown, and the
  `SKÖLDVIK OLJERAFFINADERI` entrance sign; the pier and tanker stay on the Sköldvik coast via `sea.js` `harbour`),
  `refinery.js` (no three.js, issue #178: `planRefinery` shifts `world/refineryplan.js` intact onto Sköldvik's industrial
  ground with `L.map.nesteStaff` placing Neste's staff car park beside the control room's door, `levelRefinery` levels a
  graded pad under the footprints while leaving roads and shore untouched, `signAngle` aligns the entrance sign along
  Nestevägen with posts behind it, and `clearances` / `onRefinery` keep trees, houses and player-built roads off the
  plant; tested by `tests/simplerefinery.test.js`). Place names use
  the old board's overlay. `world/geo.js` `setBoard` sets the board's rectangle for the road code before anything is
  built.
- Graphics quality (`Grafik -> Låg / Hög`, issues #171–#175): `main.js` sets `data-quality="low"` on `<html>` (disabling
  `backdrop-filter` glass blur in `style.css` via solid fallbacks) and calls `world.setQuality(q)` live so pixel ratio,
  shadows (off on Low, 4096 PCF on High), tree chunk LOD/density/shadows/sway, terrain LOD/detail noise/anisotropy,
  road pebbles/posts, vehicle close-up detail LOD (`detail.js` `setDetailLow`), IBL intensity, snowfall/star draw ranges,
  and particle spawn rates update immediately without reload (only MSAA antialiasing requires a reload).
- The game's places (issue #139, part of the port tracked in #138). The old board is a plain projection of the real
  map (`frame.js` `OLD`, `oldToLatLon`, `fromOld`: `scripts/osm-import.py`'s `P` inverted exactly), so every
  place in `world/land.js` `SITES`, `DC_SPOTS`, `TJ` and `data.js` `AIR`, `KREPPELBY` has a real point.
  `scripts/simplemap/gamesites.js` `placeGame` moves each one there, then (`fitSite`) to the nearest free ground
  that has room for it (its radius in `SPEC`: off the water, the roads, the houses and the other places, near a road;
  by the shore, or on the water, where it must be), or where OpenStreetMap names it (`real`), or where the map
  already builds it (`fixed`: the cathedral, Kungsporten); the points that go with a place (`with`, a `list`) move with
  it, keeping their offsets from it in units as on the old board: they are parts of one thing at the models' size
  (the bar's terrace and screen, Radio Gupi's hut, Tolkis's two pitches), and this map is about 2.8 times the old
  board's scale (125 units a km against 44), so converting each from latitude and longitude on its own would pull them
  apart. It writes them to `places.json` `game` (and each one's room, `rooms`). `game.js` `gameFootprints` gives the
  ground each takes (its room, and `PART_R` round each part and each spot of a list), which the houses (they are
  dropped there, as on the airport's plot) and the trees keep off. In the game,
  `src/simple/game.js` `useGamePlaces` lays them over those tables before anything is built, and points
  `land.js` `OLD_AT` at this map: `oldAt(x, z)` turns the few spots `sites.js` gives as numbers (the E18
  blockade, Neste's staff car park, the Hax road's beacon) into this map's; the rest of `sites.js` places its things
  relative to `SITES` and `TJ`. `fieldsOf` lays out farm fields on the farmland (for the golden bale, later the
  tractors). `index.js` then builds `world/sites.js` and `world/particles.js` as the board does, with stand-ins for
  what this map does not have yet (the railway: the old line moved over, for the stations to stand by; no trains or
  trucks), and its `sync` shows what the game has bought, with the board's beacons, events (party, Laxfest, Benkku,
  the envelope, the dinner) and the golden bale.
- The camera, the panel and the clock (issue #140). The panel floats over the map as on the board: `setCover` and
  `world/view.js` frame the camera in the part of the window it leaves free; `camera.js` `homeView` is home over
  Tjusterby (closer in a narrow window). Day and night run on `world/daytime.js`'s clock; `sky.js` (`sunAt`: the
  sun's direction, the night and the dusk by the time of day; `buildSky`: the light, the sky's colour by theme, the
  moon and the stars) lights the map, and the windows and lamps (`house.js` `windowMats`, `kit.js` `NIGHT_MATS`) glow
  at night. Winter is `world/winter.js` as on the board (snow on what faces up, ice on the water; Snäckviken's own
  winter stays the board's), its patch laid on the trees and houses as they are planted. `hear` is `world/listen.js`
  over this board, its forest from the ground picture. Hover tips and clicks on the game's buildings, a double click
  to fly in, and following: `followable` is the list the vehicles' pieces will add to, `camera.js` `followNext` the
  follow chip's order, `eventAt` an event to follow or fly to.
- The traffic (issue #141): `index.js` builds `world/vehicles.js` as the board does, over this map's street network,
  with the player's vehicles' routes from #142 and #143 and the railway from #144. The background cars drive every street; `L.map.carEvery` (360: a car each so many units
  of street, none on a street shorter) keeps them about as many as on the board, since this map has nine times the
  streets. `traffic.js` `pickLights` puts traffic lights (`L.map.lights`, as `world/lights.js` reads them) at the
  junctions where two big streets meet (by OpenStreetMap's class), the biggest first and kept apart. The car parks
  wait for #152.
- The tankers and dump trucks (issue #142): the board writes each route by hand, street by street (`world/infra.js`);
  here `ways.js` `planner` finds the shortest way along the streets through the traffic graph, round the roundabouts
  on it, snapping a point to the nearest street that is joined to the rest (not the motorway, which only its ramps join).
  The trucks and buses keep to the main roads: its `weight` (`smallStreets`) makes a small street (OpenStreetMap's
  unclassified, residential and the like, or a lot's road with no class) cost `SMALL_COST` (4) times its length, so it
  is taken only where it must be (a yard's own road, the last way in), never as a shortcut (the tankers once ran down
  Drägsby gårds väg).
  `fleet.js` `fleetRoutes` builds the routes `world/vehicles.js` reads (`infra.routes`) with the board's own route
  builder, `world/infra.js` `routeKit`: the tankers out of Kullo depot's lot to the Snigel station and back, or off the
  board towards Kotka (the street end nearest the north-east corner); the dump trucks from Box Schakt's yard to the four
  tips, the building sites, coffee at Biltema and the gravel run to Hax. Before that, `faceStreets` turns the depot
  and the yard (`SITES.depotA`, `SITES.schaktA`) so their gates face their street, and `placeDirt` lays the tips
  (`TIPS`: a spur off the street nearest where the board has each, on open ground, never within `JUNCTION_GAP` of a
  junction, ways.js `spurNear`: a dump truck queueing to tip would stand in it) and the haul tracks to the building
  sites (`HAULS`), which the trees then keep off; `world/infra.js` `dirtWorks` draws them as on the board. Each haul
  track starts at the street point nearest its site with open ground all the way in (`haulTrack`: no house, water,
  railway embankment or other street on it, and not off a junction). The railway's three sites (Östbanan, Tjusterby C,
  the double track) would lie on the line's embankment if moved from the board as they are, so each is a dig of its own
  beside the line (`RAIL_DIGS`: how far along from the station; `besideLine`, `fitPad`), its track in from a street that
  doesn't cross the line.
- The buses, Ville's taxi, the tractors and the night cruise (issue #143, `buses.js`): the stop in Tjusterby
  (`L.stops.busA`, `placeStop`) is laid with the board's own `land.js` `busStopOn` on the street nearest where the
  board has it, kept off that street's junctions; `world/sites.js` draws its bays and shelters. `faceStreets` turns Borgå
  busstation (`SITES.busStA`) square to its street and sets it back so the street runs along its frame's `z = road`.
  `busRoutes` builds the eight lines (`LINES`, named as on the board) from the station along the streets to the map's
  edge in the direction each leaves the board (`pickEdges`: the edge end nearest, a different one each), Hagalund's
  through the stop; Ville's taxi from the stop off the map to the west; and `cruiseOn` the cruise's loop on the street
  past Kreppelby's towers, which also makes it a deep night as on the board. The tractors need only the fields.
- Östbanan and the trains (issue #144, `rail.js`): the board's line (`data.js` `RAIL`, through `fromOld`) laid on this
  map's ground as it is: `railProfile` eases its height along it, never under the ground, takes it over the big roads
  (tertiary and up, the motorway) and the water on viaducts `RAIL_CLEAR` up, climbing to them no steeper than
  `RAIL_GRADE`, and level across the small streets, bridging one only where the ground round it is too steep to come
  down to it. `L.railY` and `L.railD` come from it. `world/infra.js` `buildRail` draws it, given a land whose ground
  under the track is the embankment's top (`bankAt`), so it lays a deck only on the viaducts and its shoulder slopes
  down to the real ground (`L.map.railBankW` out). Houses on its way are left out and the trees keep off it, as on the
  board. `sync` lays it down when Östbanan is bought and runs the trains and freight as the board does.
- The projects' landmarks and events (issue #145). Most stand where `useGamePlaces` puts them and need nothing more
  (`world/sites.js`: the data centres, the dam, the fish ladder and Laxfest, Benkku, Radio Gupi, Kreppelby's towers,
  Biltema, the party, dinner, envelope and golden bale). Three needed the map itself:
  - The airport (`airport.js`): its plot round `AIR` is laid over the real ground before the roads and the ground are
    shaped, as the board has it from the start. `levelPlot` levels the ground there to its mean height (`L.airH`) and
    eases it back over `PLOT.blend`; `clearPlot` takes the streets running onto it off the network; the houses on it
    are left out, its ground is painted as meadow and its brook taken off the water. `world/nature.js` `buildAirForest`
    plants its forest (only on the plot), felled by p_air0, and `sync` builds the four stages and the plane as the
    board does. The plane's circuit (`world/vehicles.js`) is given on the board's coordinates, through `oldAt`.
  - Hammars' flood (`world/flood.js`): where the board has it, as far round in this map's units (`at`, `R`), and
    every road keeps its ground (`sunk: null`). This ground is drawn in chunks, so the flood does not move the
    terrain's points: it gives `groundY` (the ground with the sea as far up as it has come, an island left round Radio
    Gupi's mast), which the terrain and the forest draw from, and `chunks.refresh` rebuilds their chunks round Hammars
    as the sea rises (`terrain.refresh`, `forest.refresh`; the forest leaves out the trees under it once it is in).
  - GEM-1 (`world/gem.js`): the front starts from the data centres and Tjusterby where this map has them, and from
    Borgå and Sköldvik through `oldAt`; `buildGem`'s `k` scales its reach, the paperclips' number and `stageView`'s
    camera distances to this map's units. `endGem` sinks the data centres and raises the giant paperclip.
  The tabletop, the man in the Hindhår forest and developer mode's send-home are left for issue #153.
- The sea (issue #146, `sea.js`): `seaSdf` works out how far each point is from the shore from the map's own water
  (`L.sdf`, as the board's sea-going modules ask). `harbour` lays Sköldvik's harbour on this coast: a jetty out from
  the shore nearest where the board has its pier, the tanker alongside it bow to the shore, and its way out straight
  astern and then down the board's route (`voyage.js` `ROUTE`, through `oldAt`) to beyond the south edge.
  `world/tanker.js` `buildTanker` takes that as its plan (`makeVoyage`'s berth, route, turn and `k`, which keeps
  the board's timings on the longer way). `fishSpot` moves the fishing spot (`fishspot.js` `FISH_SPOT`) to the
  water near where the board has it, about as far out as there. The boats keep to the sea south of where the board has
  them (`buildBoats` `z0`, more of them), and the gulls fly where the board has them (`buildGulls`'s `at`).
- The ground under the game's places (`level.js`): the new map has no pads of its own (land.js `MAIN.pads` is the
  board's), so `padsOf` makes one per footprint (game.js `gameFootprints`; a place's parts, `PAD_GROUP`, share one) and
  `levelPads` levels each flat at a low quantile of the ground over it (cut into a slope rather than built up on a
  shelf), easing back over `padBlend(r)`. Water keeps its own ground and counts for nothing, so a place by the shore is
  levelled on its dry part. It wraps `natural`, so the roads, houses and everything after stand on it.
- The car parks (issue #152, `lots.js`): the board's lots (`land.js` `KUNGS_LOT`, `SNIGEL_PUMPS`, `HAX_GARAGE` and the
  raggare's `KUNGS_MEET`, `SNIGEL_MEET`) each hang off the dead end of a road of their own (`SPURS`). `fitSite`
  first moves and turns Snigel and Hax Bil & Plåt to the nearest pose where their lot lies on no street, water or
  slope and their road, straight out the way the board's runs, meets a street square on and clear of its junctions:
  the road keeps `JUNCTION_CLEAR` (18) from every street's end all the way out, since a roundabout's ring is not yet
  among the points and its middle would look like open ground (Snigel's road once ran across K194's ring). A spur with
  `ring` (Snigel) is instead an arm of the roundabout nearest it (`ringNear`, `fitRing`: out of the ring's widest gap,
  at least 45 degrees from the other arms, its lot clear as fitSite's), laid from the ring's node and cut back under the
  ring (`layRingArm`). Before any of it, `tuckRingArms` runs every road into a roundabout on to `RING_IN` under its ring:
  the map's import stops them at the ring's edge, which left a sliver of ground between road and ring (Kungsporten stays with its stores, which the import placed, turned `kungsA` with them). Biltema is fitted the same
  way, with a road of its own (`Biltemas infart`) and no lot for the road cars: the import starts it just west of
  Kungsporten's stores, north of the E18 (`gamesites.js` `by`), and the dump trucks' coffee runs drive in along it. `layLots` lays each road on
  the network before the streets are built from it (first on a copy, to fit the places; then the ground is levelled
  under every game place where it now stands, `level.js`; then for real on that ground, nothing moved: `again`), one at a time, so each lot is fitted with the roads before it on
  the map; `parksOn` gives the map its `parks` and `meets` (`vehicles.js` reads `L.map.meets` where a map has its
  own) as copies of the board's lots on those roads. Kungsporten's lot is drawn by `towns.js` `kungsportenLot`, on
  the board and here; the houses and trees keep off the lots and their roads (`onLots`, `lotPoints`, `nearLots`).
  `layAll` does all of it as the map is built.
- The road tools (issue #147): "Bygg vägar" works on this map's network as on the board (`world/roadtool.js`). The
  player's changes are saved under the map's own key (`S.roads['ny-main']`, apart from the old board's `main`) and
  replayed (`roadgraph.js` `replay`) on the network as the map has it, after the airport's plot is cleared and the car
  parks' roads are laid, before the streets are built from it. `roads.js` keeps the road layer (`createRoadLayer`)
  out of the scene and draws it baked into a few meshes per square of the board; `refresh(change)` redraws what a change
  touched in the layer and bakes only the squares it lies in again. A change live (`applyRoad`, the tool's `apply`):
  `applyLive` changes the network, the streets and the traffic; `infra.refresh` redraws the roads and works the ground
  out again from the streets (`land.js` `groundOf`: `L.height`, `L.roadD`), and the terrain and forest are drawn
  again over the box it covers (`terrain.refresh`, `forest.refresh`: the trees keep off the new road, and grow back
  where one was bulldozed). What a road can't run through: houses (`L.houses`), the landmarks and the game's places
  (`L.nearSite`), the airport's plot and the car parks (`L.keepOut`), and the railway (`L.net.env.rail`).
- Lovisa (issue #148): `scripts/simplemap.js lovisa` builds its board into `public/map/simple-lovisa/` as it does the
  main one. Lovisa's old board is a projection of its own (`frame.js` `OLD_LOVISA`; `fromOld` takes the board's own), so
  `scripts/simplemap/lovisasites.js` `placeLovisa` moves `data-lovisa.js` `SITES` over, to their real spots where
  OpenStreetMap names them near the old one (the church, the power station, Svartholm, Pernå's church), the rest to the
  nearest ground with room (`LOVISA_SPEC`: the harbour by the shore, the rubbish heaps clear of every road), into
  `places.json` `game`; the labels are Lovisa's (`placeLabels`'s `labels`). `src/simple/board.js` reads a board's files
  and makes its land ready (`loadBoard`, `paintBoard`, `roadSurface`, `railOn`), for the main map and Lovisa alike.
  `src/simple/lovisa.js` `buildLovisa` builds Lovisa the first time the player goes there, as `world/lovisa.js` does on
  the board: its own scene, terrain, roads, houses, forest and overlay, the landmarks, Valkom's cranes, ship, containers
  and heaps, the data centre, the crowd and Albert's fire, Östbanan and Lovisa station, the old freight line to the
  harbour and its train, the farmers, the boats and gulls. `src/simple/lovisaland.js` (no three.js) has its places
  (`lovisaSites`), the lines (`railOf`, `freightOf`), the rubbish trucks' turning loop beside the heaps
  (`valkomLoop`, with `world/land.js` `turningLoop`, now its own function) and their way there from the board's west
  edge along the streets and back (`sopRoutes`). `index.js` `travel` swaps the scene on show (Borgå station there,
  Lovisa station back, `api.travel`, Albert's sabotage), moves the lights, the moon and the stars with it, and keeps a
  view for each board; while in Lovisa only Lovisa is animated, as on the board. The player's roads there are saved
  under `LOVISA_ROADS` ('ny-lovisa') and the road tools work there too.
- `tests/simpletraffic.test.js` covers which junctions get lights.
- `tests/simplerail.test.js` covers the line's height: over the ground, bridges, climbs, level crossings, the embankment.
- Debug mode (issue #149) runs on the main map as on the board, through `world/debugmode.js`; in Lovisa it waits, as its
  traffic does. The log's `meta.board` is 'ny-main' (or 'ny-lovisa').
- The tabletop, the watcher and developer mode (issue #153, #172): `src/simple/table.js` stands the board (main and Lovisa) on
  its table as the old one is: its sides and frame (`world/frame.js` `buildSides`, moved out of `world/terrain.js`, and
  `buildFrame`, now sized from the board it is built for) with the plaque at this map's scale (1:12 000), and the table,
  coloured by the theme and hidden with OLED (`index.js` `applyTable`). `world/tabletop.js` places the dice, play money
  and spare houses on the table beside the board (the interactive compass and its depth probe were removed in #172). The man in the Hindhår forest (`world/watcher.js`) sits in a gap among this map's
  own trees: `src/simple/watch.js` moves the forest's outline over (`hindharForest`) and gathers the trees `forest.js`
  plants inside it (`treesIn`), and `sighting.js` `watcherSpots` takes the outline. Developer mode's shift-click sends a
  truck or bus home and B shows the collision boxes (`api.setDev`), as on the board.
- The hay bales on the fields nearest Tjusterby (`world/towns.js` `buildBales`, as far round as on the board: `reach`),
  Ville's crash and the raggare's meetups (the vehicles' `onVilleCrash`, `onMeet` hooks) and the scripts' debug helpers
  (`debugBale`, `debugVehicle`, `debugAll`, `debugLoops`) are on this map too (issue #150).
- `tests/mapchoice.test.js` covers which map the page opens.
- `tests/simpletable.test.js` covers the plaque's scale, the tabletop props beside the board, and
  the watcher's forest and spots on the main map.
- `tests/treechunks.test.js`, `tests/perf-opt.test.js` and `tests/terrain-opt.test.js` cover merged tree-chunks and 3-tier
  LOD, road baking/gravel/water/shader/particle/tanker optimizations, and terrain super-chunks/LOD/sky quality switching.
- `tests/debugmode.test.js` covers debug mode's part of the world: on and off, the K labels, the log, the readout's
  numbers, the log file, and following a junction or a car by a click.
- `tests/simplelovisa.test.js` covers Lovisa's places (moved, fitted, on land), its lines, the loop beside the heaps and
  the rubbish trucks' way there and back.
- `tests/simpleroads.test.js` covers building, rebuilding and bulldozing on the main map's network, saving and replaying
  apart from the old board, and a map built with a new road.
- `tests/simplelots.test.js` covers fitting a place to the streets, and the cars, commuters and raggare finding their
  way into each lot on the main map's network.
- `tests/simplesea.test.js` covers the distance to the shore, the harbour, the fishing spot and a voyage in another
  harbour.
- `tests/simpleevents.test.js` covers the airport's plot (levelled, its streets taken off), the flood on a ground in
  chunks (its height, the island, the chunks rebuilt) and GEM-1's front and views on a bigger map.
- `tests/simplebuses.test.js` covers the lines' edges, the station square to its street, the stop off the junctions
  and the cruise's loop.
- `tests/simplefleet.test.js` covers the way along the streets, the tip spurs (and their gap from the junctions), the
  haul tracks and the railway's digs beside the line, the depot and yard facing their street, and that the main board's
  streets are joined.
- `tests/simplecamera.test.js` covers home, the follow chip's order and the sun through the day.
- `tests/simplegame.test.js` covers the old board's projection, fitting a place, placing every place on a made-up
  map, `useGamePlaces`, the fields, and that every place written for the main board is on it.
- `tests/simplemap.test.js` covers the frame, the sheets, the road builder on made-up ways, the ground under roads,
  the houses, trees and tanks, and checks the network written for the main board (two-way, joined, no sharp junctions).

Adding a building or project usually touches all three layers: the entry in `game.js`, its panel
text and possibly `worldState()` in `main.js`, and its model and `sync` handling (or a beacon site
in `api.project`) in `src/world/`.

