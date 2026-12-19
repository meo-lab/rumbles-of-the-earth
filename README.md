# Rumbles of the Earth

**Live demo:** https://meo-lab.com/rumbles-of-the-earth/

The Earth's surface is a composition of spatial fields. This demo turns whatever is on the map
into its spatial power spectrum, and plays that spectrum as sound. Zooming out reveals low spatial frequencies
(low pitch); zooming in reveals high spatial frequencies (high pitch). A desert rumbles, a city hisses.

Everything runs client-side as a static site — no build step, no backend.

**Two modes.** *Explore* (default) is for everyone: a big Listen button, places, a one-sentence explanation of
what you hear and a "sound fingerprint". *Studio* reveals the analysis plots and sound-design controls for
musicians and researchers. Every view has a **permalink** (URL hash) that reopens the exact place, layer, line and
sound settings; the Share buttons copy it.

**Samples for music (Studio → Sample & export).** Both tabs feed one sampler: render → seamless loop (equal-power
crossfade) → optional low-pass → ADSR envelope for one-shots → peak-normalised to −1 dBFS → WAV (48 kHz/24-bit by
default). The WAV carries the root note and loop points in a `smpl` chunk and root/tempo/beats in an `acid` chunk, so
samplers (Ableton Simpler, Logic Sampler, Kontakt, …) map and loop it automatically; coordinates and data source are in
the INFO comment. Lengths can be set in seconds or in bars at a BPM. Area sounds come as a *noise texture* or a *tuned
pad* (the place's spectrum filtered through the harmonics of a root note). A one-octave keyboard (on screen, multi-touch,
or computer keys A–K) plays the current sample across pitches. Explore's *Save sound* uses the same pipeline with defaults.

**Code layout** (plain `<script>` files sharing one scope, loaded in this order): `js/engine.js` (one shared
AudioContext, iOS workarounds, one sound at a time) · `js/map.js` · `js/analysis.js` (FFT, field analysis) ·
`js/fields.js` (data layers, SatCLIP worker) · `js/audio.js` (Area sound) · `js/plots.js` · `js/area.js` ·
`js/line.js` (Line tab) · `js/tabs.js` · `js/explore.js` (Explore/Studio, explanations) · `js/sampler.js` (sample
rendering, WAV writer, keyboard) · `js/state.js` (permalinks).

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
The profile plays as one waveform cycle tuned so the selected spatial rhythm sounds at a chosen note (**Wave**),
as only that rhythm (**Tone**), or as a pitch that follows elevation along the line (**Sweep**).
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
- SatCLIP — Klemmer et al. 2023, [microsoft/satclip](https://github.com/microsoft/satclip) (MIT licence)

MEO Lab, University of Bonn.
