# Rumbles of the Earth

**Live demo:** https://meo-lab.com/rumbles-of-the-earth/

The Earth's surface is a composition of spatial fields. This demo turns whatever is on the map
into its spatial power spectrum, and plays that spectrum as sound. Zooming out reveals low spatial frequencies
(low pitch); zooming in reveals high spatial frequencies (high pitch). A desert rumbles, a city hisses.

Everything runs client-side in a single `index.html` — no build step, no backend.

## How it works

1. The square in the middle of the map is resampled to a 256×256 multi-channel image
   (currently RGB from satellite / WMS tiles; embeddings such as AlphaEarth are planned).
2. Per channel: mean removal, 2D Hann window, 2D FFT. Power is summed over channels
   (the trace of the cross-spectral matrix) and radially averaged to P(k).
3. Spatial frequency k (cycles/m, corrected for Web Mercator scale) is mapped to audio frequency
   `f = f0 · (k / 5e-8)^s`, so one zoom level shifts pitch by `s` octaves.
4. The audio spectrum `P(k)·k^α` gets random phases and is inverse-FFT'd into a seamless loop.

## Run locally

```sh
python3 -m http.server 8000   # then open http://localhost:8000
```

## Data sources

- Esri World Imagery — © Esri, Maxar, Earthstar Geographics
- Sentinel-2 cloudless 2020 (WMS) — © EOX IT Services GmbH (contains modified Copernicus Sentinel data 2020)
- OpenStreetMap tiles — © OpenStreetMap contributors

MEO Lab, University of Bonn.
