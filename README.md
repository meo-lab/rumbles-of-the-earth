# Rumbles of the Earth

**Live demo:** https://meo-lab.com/rumbles-of-the-earth/

The Earth's surface is a composition of spatial fields. This demo turns whatever is on the map
into its spatial power spectrum, and plays that spectrum as sound. Zooming out reveals low spatial frequencies
(low pitch); zooming in reveals high spatial frequencies (high pitch). A desert rumbles, a city hisses.

Everything runs client-side as a static site — no build step, no backend.

**Three modes: Explore → Keys → Studio.** *Explore* (default) is for everyone: Listen, places, the power spectrum,
and **♥ Save** for sounds you like. *Keys* turns the current sound into an instrument: keyboard, octave buttons,
full spectrum or harmonics (with the filtered field shown on the map), analysis, sound design, sample export, and an
optional MIDI keyboard (Web MIDI, Chrome/Edge). *Studio* makes a beat from the saved sounds: rows = sounds, columns =
16th notes (1 bar to start, − / + up to 8), click or drag to place hits. Selecting a sound flies the map to where it
comes from and opens its settings: attack, decay, sustain, release, volume, pitch, hit length, and a melody
(piano roll, ±12 semitones, chords: any number of notes per step). 🎹 opens a sound in Keys to reshape it and *Replace* it in the library
and the beat; the loop
runs on the Web Audio clock (lookahead scheduler) and exports as a seamless WAV or as a ZIP for DAWs (MIDI file with one
track per row at each sound's root note, the sounds as WAVs, the rendered loop, a README). A short **introduction tour** (`js/intro.js`) opens on the first visit and from the **?** next to the title: one welcome card, then
steps that point at the real controls through Explore → Keys → Studio.

**★ Load the demo beat** (Studio) adds five sounds made with this app from real places – kick from the Great Sand Sea,
snare from Manhattan, hi-hat from Tokyo, bass from the Alxa desert, melody from the Alps – and a 2-bar beat at 96 BPM
(`data/presets/earth-beat/`, rendered with `tools/render_demo_beat.js`). The **library** lives in
the browser (IndexedDB: audio plus the permalink it came from, ↗ goes back there) and can be backed up / imported as a
ZIP. Every view has a **permalink** (URL hash) that reopens the exact place, layer, line, sound settings and mode;
the Share buttons copy it.

**Samples for music (Keys → Sample & export).** Both tabs feed one sampler: render → seamless loop (equal-power
crossfade) → optional low-pass → ADSR envelope for one-shots → peak-normalised to −1 dBFS → WAV (48 kHz/24-bit by
default). The WAV carries the root note and loop points in a `smpl` chunk and root/tempo/beats in an `acid` chunk, so
samplers (Ableton Simpler, Logic Sampler, Kontakt, …) map and loop it automatically; coordinates and data source are in
the INFO comment. Lengths can be set in seconds or in bars at a BPM. Area sounds come as the *full spectrum* or as *harmonics*
(the place's spectrum filtered into Gaussian bands of adjustable width around the harmonics of the root note). A keyboard
(C–E′, on screen, multi-touch, or computer keys A–; with octave buttons ◀ ▶ or the ← → keys) plays the current sample across pitches. Explore's *WAV* and *♥ Save* use the same pipeline with defaults.

**Code layout** (plain `<script>` files sharing one scope, loaded in this order): `js/engine.js` (one shared
AudioContext, iOS workarounds, one sound at a time) · `js/map.js` · `js/analysis.js` (FFT, field analysis) ·
`js/fields.js` (data layers, SatCLIP worker) · `js/audio.js` (Area sound) · `js/plots.js` · `js/area.js` ·
`js/line.js` (Line tab) · `js/tabs.js` · `js/explore.js` (modes) · `js/sampler.js` (sample
rendering, WAV writer, keyboard) · `js/padmap.js` (harmonics on the map) · `js/beat.js` (library, Studio beat grid,
MIDI/ZIP export, Web MIDI) · `js/state.js` (permalinks) · `js/intro.js` (introduction tour).

## How it works

1. The square in the middle of the map becomes an N×N×C field. Choose what to analyze:
   - **Basemap pixels** (RGB, live while panning)
   - **Land cover 2024** (8 classes one-hot, Esri/Impact Observatory ImageServer, raw class values)
   - **Mean land surface temperature 2024** (12 monthly MODIS WMS images from NASA GIBS, decoded via
     the GIBS colormap and averaged in the browser)
   - **AlphaEarth embeddings 2024** (on demand: read straight from the Cloud-Optimized GeoTIFFs on
     Source Cooperative with geotiff.js; the COGs store each of the 64 bands as separate tiles, so you
     choose 4/8/16/64 bands). `data/aef_index/` is a per-UTM-zone tile index built from the official
     `aef_index.csv`.
   - **SatCLIP location embeddings** (computed live in a Web Worker: spherical harmonics L=40 → SIREN → 256-d,
     ResNet50-L40 weights converted to fp16 in `data/satclip/`; matches the PyTorch model to cosine 1.000000).
     SatCLIP is band-limited by construction, which is audible: zoomed in, it goes quiet.
2. Per channel: mean removal, 2D Hann window, 2D FFT. Power is summed over channels
   (the trace of the cross-spectral matrix) and radially averaged to P(k).
3. Spatial frequency k (cycles/m, corrected for Web Mercator scale) is mapped to audio frequency
   `f = f0 · (k / 5e-8)^s`, so one zoom level shifts pitch by `s` octaves.
4. The audio spectrum `P(k)·k^α` gets random phases and is inverse-FFT'd into a seamless loop.

## Line tab

The **Line** tab (`index.html#line`) samples a profile along a line you draw (2048 points, finest tile level that fits the line):
either **elevation** (AWS Terrain Tiles) or the **brightness of the selected basemap** (for street grids, fields and rivers), and shows its 1D spatial spectrum.
18 preset lines cover deserts, mountains and ice, fjords, rainforest, farmland and cities.
The profile plays as one waveform cycle tuned so the selected spatial rhythm sounds at a chosen note (**Waveform**),
as only that rhythm (**Rhythm**), or as a pitch that follows elevation while a point flies along the line (**Fly-over**, default).
Samples export as WAV files with the line's coordinates, length and wavelength in their metadata, plus an optional JSON file with the profile.

## Run locally

```sh
python3 -m http.server 8000   # then open http://localhost:8000
```

## Data sources

- Esri World Imagery — © Esri, Maxar, Earthstar Geographics
- Sentinel-2 cloudless 2020 (WMS) — © EOX IT Services GmbH (contains modified Copernicus Sentinel data 2020)
- OpenStreetMap tiles — © OpenStreetMap contributors
- Elevation (Line tab) — AWS Terrain Tiles (Mapzen terrarium; SRTM, GMTED2010, ETOPO1, USGS 3DEP and others)
- Land cover — Esri | Impact Observatory | Microsoft, Sentinel-2 10 m Land Use/Land Cover
- Land surface temperature — NASA GIBS, MODIS Terra L3 monthly daytime LST
- The AlphaEarth Foundations Satellite Embedding dataset is produced by Google and Google DeepMind (CC-BY 4.0),
  mirrored as COGs by Taylor Geospatial Engine on Source Cooperative
- SatCLIP — Klemmer et al. 2023, [microsoft/satclip](https://github.com/microsoft/satclip) (MIT licence; notice in `data/satclip/LICENSE.txt`)

MEO Lab, University of Bonn.
