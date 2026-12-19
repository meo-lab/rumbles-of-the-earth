// ---------------------------------------------------------------- sources
const SOURCES = {
  esri: { tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
          tileSize: 256, maxzoom: 19, attribution: 'Imagery © Esri, Maxar, Earthstar Geographics' },
  s2:   { tiles: ['https://tiles.maps.eox.at/wms?service=WMS&version=1.1.1&request=GetMap&layers=s2cloudless-2020_3857&styles=&format=image/jpeg&srs=EPSG:3857&width=256&height=256&bbox={bbox-epsg-3857}'],
          tileSize: 256, maxzoom: 15, attribution: 'Sentinel-2 cloudless 2020 © EOX IT Services GmbH (contains modified Copernicus Sentinel data 2020)' },
  osm:  { tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
          tileSize: 256, maxzoom: 19, attribution: '© OpenStreetMap contributors' },
};

const TOUR = [
  ['Bonn', [7.0982, 50.7339], 13],
  ['Great Sand Sea', [25.5, 26.0], 11],
  ['Tokyo', [139.767, 35.681], 14],
  ['Manhattan', [-73.985, 40.758], 14],
  ['Amazon', [-62.0, -3.4], 10],
  ['Iowa fields', [-93.6, 42.0], 13],
  ['Alps', [7.66, 45.98], 11],
  ['Ganges delta', [89.5, 22.0], 8],
  ['Whole Earth', [10, 20], 1.5],
];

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

const tourEl = document.getElementById('tour');
for (const [name, center, zoom] of TOUR) {
  const b = document.createElement('button');
  b.textContent = name;
  b.onclick = () => map.flyTo({ center, zoom, duration: 6000, essential: true });
  tourEl.appendChild(b);
}

