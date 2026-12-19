// ---------------------------------------------------------------- sources
const SOURCES = {
  esri: { tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
          tileSize: 256, maxzoom: 19, attribution: 'Imagery © Esri, Maxar, Earthstar Geographics' },
  s2:   { tiles: ['https://tiles.maps.eox.at/wms?service=WMS&version=1.1.1&request=GetMap&layers=s2cloudless-2020_3857&styles=&format=image/jpeg&srs=EPSG:3857&width=256&height=256&bbox={bbox-epsg-3857}'],
          tileSize: 256, maxzoom: 15, attribution: 'Sentinel-2 cloudless 2020 © EOX IT Services GmbH (contains modified Copernicus Sentinel data 2020)' },
  osm:  { tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
          tileSize: 256, maxzoom: 19, attribution: '© OpenStreetMap contributors' },
};

// places, grouped the same way in both tabs (Area: a view; Line: a line, see js/line.js)
const ZONES = ['Deserts', 'Mountains & ice', 'Coasts & fjords', 'Rainforest', 'Farmland', 'Cities', 'Planet'];
const TOUR = [
  { zone: 'Deserts', label: 'Great Sand Sea', center: [25.5, 26.0], zoom: 11 },
  { zone: 'Deserts', label: 'Badain Jaran', center: [102.4, 39.8], zoom: 10 },
  { zone: 'Mountains & ice', label: 'Alps', center: [7.66, 45.98], zoom: 11 },
  { zone: 'Mountains & ice', label: 'Himalaya', center: [86.93, 27.99], zoom: 10 },
  { zone: 'Coasts & fjords', label: 'Norway fjords', center: [6.6, 61.1], zoom: 9 },
  { zone: 'Coasts & fjords', label: 'Ganges delta', center: [89.5, 22.0], zoom: 8 },
  { zone: 'Rainforest', label: 'Amazon', center: [-62.0, -3.4], zoom: 10 },
  { zone: 'Farmland', label: 'Iowa fields', center: [-93.6, 42.0], zoom: 13 },
  { zone: 'Cities', label: 'Bonn', center: [7.0982, 50.7339], zoom: 13 },
  { zone: 'Cities', label: 'Tokyo', center: [139.767, 35.681], zoom: 14 },
  { zone: 'Cities', label: 'Manhattan', center: [-73.985, 40.758], zoom: 14 },
  { zone: 'Planet', label: 'Whole Earth', center: [10, 20], zoom: 1.5 },
];
// chip buttons grouped by zone; items: { zone, label, title? }, onPick(index)
function placeChips(el, items, onPick) {
  el.innerHTML = '';
  for (const z of ZONES) {
    const idx = items.map((p, i) => p.zone === z ? i : -1).filter(i => i >= 0);
    if (!idx.length) continue;
    const g = document.createElement('div'); g.className = 'tourgrp';
    g.innerHTML = `<span class="tourcat">${z}</span>`;
    for (const i of idx) {
      const b = document.createElement('button'); b.textContent = items[i].label; b.dataset.i = i;
      if (items[i].title) b.title = items[i].title;
      b.onclick = () => onPick(i); g.appendChild(b);
    }
    el.appendChild(g);
  }
}

const map = new maplibregl.Map({
  container: 'map',
  style: { version: 8, sources: {}, layers: [] },
  center: [7.0982, 50.7339], zoom: 12,
  preserveDrawingBuffer: true,   // so we can read the rendered pixels
  attributionControl: { compact: true },
  maxPitch: 0, dragRotate: false,
});
map.touchZoomRotate.disableRotation();
map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-left');

function setSource(key) {
  if (map.getLayer('base')) map.removeLayer('base');
  if (map.getSource('base')) map.removeSource('base');
  map.addSource('base', { type: 'raster', ...SOURCES[key] });
  map.addLayer({ id: 'base', type: 'raster', source: 'base' }, map.getLayer('field') ? 'field' : map.getLayer('ln-casing') ? 'ln-casing' : undefined);
}
map.on('load', () => { setSource('esri'); });
document.getElementById('source').onchange = e => setSource(e.target.value);

placeChips(document.getElementById('tour'), TOUR, i => map.flyTo({ center: TOUR[i].center, zoom: TOUR[i].zoom, duration: 6000, essential: true }));

