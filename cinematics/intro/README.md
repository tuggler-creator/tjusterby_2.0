# Intro cinematic

A standalone three.js film, separate from the game (not linked from it yet): a winter drive at dusk in an old
American muscle car, the studio card, a star-trail time-lapse and the game's title. Every model, texture and sound
is made here from scratch (nothing is shared with `src/`). The look borrows from late-90s PC games, early CGI and
CD-ROM edutainment. About 50 seconds.

## The film

1. **The road (0–9.4 s).** Dusk, light snow, a winding road with an 80 sign, a field with farms on the left, a
   cliff on the right. A crane shot comes down as the car approaches; the V8 swells a little as it nears.
2. **Inside (9.4–21.8 s).** Behind the driver's shoulder. He takes his phone from its clip on the dash, taps a
   made-up arena card game twice, swipes to the music player ("Spellista · Bängerin") and taps play. The song starts,
   he smiles, and 0.4 s later floors it: the automatic kicks down and the engine winds up. The camera swings round to
   his face (the phone's back, a realme C100, faces it), then he clips the phone back and cruises with one hand on the
   wheel. The radio shows the time.
3. **Outside (21.8 s on).** The car pulls away at well over 130 km/h; a speed camera by the road flashes as it
   passes. The camera tilts up to the northern sky; "Gupi Games Studio presents" fades in, 14.3 s after the song
   started.
4. **The time-lapse.** Once round: evening, a clear night with the stars wheeling round the pole star ("Gupi Games
   Studio presents" stays up through it), and the next morning with clouds racing by, where "Tjusterby Tycoon" fades
   in. Picture and sound fade out together.

The titles are dark matte letters with a soft bevel whose edges catch the light of the picture behind them.

## Watch it

```sh
bun run dev        # then open /cinematics/intro/index.html
```

Click "Spela intro" to play. The song is not in the repository: choose a local audio file on the start screen and it
starts when the driver taps play. `?t=20` starts at 20 seconds.

## Render a video

```sh
bun cinematics/intro/render.js --song ~/path/to/song.opus     # -> cinematics/intro/out/intro.mp4 (git-ignored)
bun cinematics/intro/render.js --song ~/song.opus --out ~/Downloads/intro.mp4
bun cinematics/intro/render.js --still 4,21.8,38 --w 960 --h 540  # PNG stills of single moments, for checking shots
```

`render.js` serves the page with Vite, opens it in headless Chromium (Playwright's, or `--chrome path`) with
`?render`, pipes every frame into ffmpeg (H.264, CRF 14) and muxes the soundtrack, which the page renders offline.
The song is read from where it lies and only served to the page; never commit it. A full 1080p render takes about
80 s on a GPU. If the page fails, it reports the error and the render stops. Options: `--w --h --fps`, `--from --to`
(frames), `--gl swiftshader` without a GPU, `--q "nobloom&hide=driver,cabin,snow,birches"` for debugging.

## How it is built

- `lib/` is pure logic, no DOM and no three.js, tested in `tests/` (run by `bun test` with the game's tests):
  - `timeline.js`: when each shot starts (`T`), the car's drive (cruise, kickdown, the shift), the driver's
    gestures, the phone's screens, the hour of the day and the time-lapse's pace, snow, clouds, fades and the two
    title cards.
  - `road.js`: the road as an arc-length curve; `side` is positive to the left of travel (the field).
  - `shots.js`: the car's pose and the three shots' cameras, and what the microphone hears.
  - `astro.js`: the sun and the stars over Borgå in February.
  - `v8.js`, `sfx.js` and `soundscape.js`: the cross-plane V8, tyres, wind, and the short effects (phone taps and
    blips, the clip, the gearbox's clunks, whooshes at the cuts), synthesised sample by sample.
- `gfx/` builds the scene: terrain and cliff, forest, farms (smoke from the main houses) and road furniture, the car
  (lofted body with its cabin, the radio clock), the driver (cap, glasses, hoodie) and his phone, the sky with
  clouds and star trails, snow, and the 90s post-processing (bloom, lens flare, Bayer dither, grain, letterbox, the
  title cards).
- `audio.js` plays the engine, the effects and the song through the same graph live and offline.

Everything is a pure function of time, so a render is deterministic.
