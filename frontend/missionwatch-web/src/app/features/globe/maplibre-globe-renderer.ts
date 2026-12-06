import {
  type ExpressionSpecification,
  GeoJSONSource,
  Map as MapLibreMap,
  type MapLayerMouseEvent,
  setWorkerUrl,
  type StyleSpecification,
} from 'maplibre-gl';
import { GlobeMarker, GlobeRenderer, GlobeTarget } from './globe-renderer';
import { zoomForHeightKm } from './globe-util';

/** OpenFreeMap: free OpenStreetMap vector tiles with no key, account or usage limits. */
const STYLE_URL = 'https://tiles.openfreemap.org/styles/dark';
const CSS_ID = 'mw-maplibre-css';
const SITES = 'mw-sites';
const MARKER_LAYERS = [`${SITES}-glow`, `${SITES}-dot`];
/** Degrees of longitude per frame for the idle spin (about one turn every two minutes). */
const SPIN_DEG = 360 / (120 * 60);
const LABEL_FONT = ['Noto Sans Bold'];

/**
 * Night palette applied over OpenFreeMap's monochrome dark style: navy water, faint green parks,
 * slate land, softer labels. Layer ids are OpenFreeMap's; missing ones are skipped.
 */
const PAINT: [layer: string, property: string, value: unknown][] = [
  ['background', 'background-color', '#1a1f27'],
  ['water', 'fill-color', '#060d17'],
  ['waterway', 'line-color', '#0a1626'],
  ['landuse_park', 'fill-color', '#1a2a20'],
  ['landcover_wood', 'fill-color', '#1a2a20'],
  ['landuse_residential', 'fill-color', '#1e242d'],
  ['aeroway-area', 'fill-color', '#232a34'],
  ['building', 'fill-color', '#272e39'],
  ['building', 'fill-outline-color', '#323a47'],
  ['highway_minor', 'line-color', '#2c3440'],
  ['highway_path', 'line-color', '#29303b'],
  ['highway_major_inner', 'line-color', '#3a4352'],
  ['highway_major_casing', 'line-color', '#141920'],
  ['highway_motorway_inner', 'line-color', '#465062'],
  ['highway_motorway_casing', 'line-color', '#141920'],
  ['boundary_country_z0-4', 'line-color', '#3a4250'],
  ['boundary_country_z5-', 'line-color', '#3a4250'],
  ['place_country_major', 'text-color', '#8f99a8'],
  ['place_country_minor', 'text-color', '#7f8897'],
  ['place_country_other', 'text-color', '#7f8897'],
  ['place_city_large', 'text-color', '#a3acba'],
  ['place_city', 'text-color', '#8f99a8'],
  ['water_name', 'text-color', '#3f5f7f'],
];

/**
 * MapLibre GL implementation of the globe: a vector globe (globe projection) on OpenFreeMap's
 * dark style, recoloured to a night palette, with 3D buildings when zoomed in to a pad.
 */
export class MapLibreGlobeRenderer implements GlobeRenderer {
  private map?: MapLibreMap;
  private selectHandler?: (id: string) => void;
  private markers: GlobeMarker[] = [];
  private signal = '#7cc4ff';
  private spinFrame?: number;
  private readonly stopSpin = () => this.setIdleSpin(false);

  async init(container: HTMLElement): Promise<void> {
    if (!webglAvailable()) throw new Error('WebGL is unavailable');
    loadCss();
    // The worker is copied next to the app by angular.json (the bundler can't locate it).
    setWorkerUrl(new URL('maplibre/maplibre-gl-worker.mjs', document.baseURI).href);
    const signal = getComputedStyle(container).getPropertyValue('--signal').trim();
    if (signal) this.signal = signal;

    const map = new MapLibreMap({
      container,
      style: STYLE_URL,
      center: [-40, 20],
      zoom: zoomForHeightKm(20_000),
      maxPitch: 70,
      attributionControl: { compact: true },
      maplibreLogo: false,
      // Keeps the globe from being dragged off-screen at low zoom.
      renderWorldCopies: false,
      transformStyle: (_previous, next) => nightStyle(next),
    });
    this.map = map;

    await new Promise<void>((resolve, reject) => {
      map.once('load', () => resolve());
      // Only a style that never loads is fatal; later tile errors are not.
      const onError = (e: unknown) => {
        if (!map.isStyleLoaded()) reject((e as { error?: Error }).error ?? e);
      };
      map.on('error', onError);
      map.once('load', () => map.off('error', onError));
    });

    map.setProjection({ type: 'globe' });
    map.setSky({
      'sky-color': '#000000',
      'horizon-color': '#0b1a2b',
      'fog-color': '#000000',
      'sky-horizon-blend': 0.6,
      'horizon-fog-blend': 0.5,
      'fog-ground-blend': 0.8,
      'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 1, 5, 1, 7, 0],
    });
    this.addMarkerLayers();

    for (const layer of MARKER_LAYERS) {
      map.on('click', layer, (e: MapLayerMouseEvent) => {
        const id = e.features?.[0]?.properties?.['id'];
        if (typeof id === 'string') this.selectHandler?.(id);
      });
      map.on('mouseenter', layer, () => (map.getCanvas().style.cursor = 'pointer'));
      map.on('mouseleave', layer, () => (map.getCanvas().style.cursor = ''));
    }
    // Any direct handling of the map stops the idle spin.
    for (const type of ['mousedown', 'touchstart', 'wheel', 'dragstart'] as const) {
      map.on(type, this.stopSpin);
    }
  }

  setMarkers(markers: GlobeMarker[]): void {
    this.markers = markers;
    const source = this.map?.getSource<GeoJSONSource>(SITES);
    source?.setData(toGeoJson(markers));
  }

  focus(target: GlobeTarget, animate: boolean): void {
    const map = this.map;
    if (!map) return;
    const camera = {
      center: [target.longitude, target.latitude] as [number, number],
      zoom: zoomForHeightKm(target.heightKm),
      pitch: target.tilt ? 55 : 0,
      bearing: target.tilt ? -20 : 0,
    };
    if (animate) map.flyTo({ ...camera, duration: 3200, essential: false });
    else map.jumpTo(camera);
  }

  setIdleSpin(on: boolean): void {
    if (!on) {
      if (this.spinFrame !== undefined) cancelAnimationFrame(this.spinFrame);
      this.spinFrame = undefined;
      return;
    }
    if (this.spinFrame !== undefined || !this.map) return;
    const tick = () => {
      const map = this.map;
      if (!map) return;
      // Wait for camera flights to finish before turning.
      if (!map.isMoving()) {
        const c = map.getCenter();
        map.jumpTo({ center: [c.lng - SPIN_DEG, c.lat] });
      }
      this.spinFrame = requestAnimationFrame(tick);
    };
    this.spinFrame = requestAnimationFrame(tick);
  }

  onSelect(handler: (markerId: string) => void): void {
    this.selectHandler = handler;
  }

  destroy(): void {
    this.setIdleSpin(false);
    this.map?.remove();
    this.map = undefined;
  }

  private addMarkerLayers(): void {
    const map = this.map!;
    const selected: ExpressionSpecification = ['get', 'selected'];
    map.addSource(SITES, { type: 'geojson', data: toGeoJson(this.markers) });
    map.addLayer({
      id: `${SITES}-glow`,
      type: 'circle',
      source: SITES,
      paint: {
        'circle-color': this.signal,
        'circle-radius': ['case', selected, 26, ['+', 12, ['min', ['get', 'count'], 6]]],
        'circle-opacity': ['case', selected, 0.35, 0.22],
        'circle-blur': 0.9,
      },
    });
    map.addLayer({
      id: `${SITES}-ring`,
      type: 'circle',
      source: SITES,
      filter: ['==', selected, true],
      paint: {
        'circle-radius': 15,
        'circle-color': 'rgba(0,0,0,0)',
        'circle-stroke-color': this.signal,
        'circle-stroke-width': 2,
        'circle-pitch-alignment': 'map',
      },
    });
    map.addLayer({
      id: `${SITES}-dot`,
      type: 'circle',
      source: SITES,
      paint: {
        'circle-radius': ['case', selected, 6, 5],
        'circle-color': ['case', selected, '#ffffff', this.signal],
        'circle-stroke-color': ['case', selected, this.signal, '#ffffff'],
        'circle-stroke-width': 2,
      },
    });
    map.addLayer({
      id: `${SITES}-label`,
      type: 'symbol',
      source: SITES,
      filter: ['any', ['==', selected, true], ['>=', ['zoom'], 4]],
      layout: {
        'text-field': [
          'case',
          ['>', ['get', 'count'], 1],
          ['concat', ['get', 'label'], '  ·  ', ['to-string', ['get', 'count']]],
          ['get', 'label'],
        ],
        'text-font': LABEL_FONT,
        'text-size': 13,
        'text-anchor': 'left',
        'text-offset': [1.4, 0],
        'symbol-sort-key': ['case', selected, 0, 1],
      },
      paint: {
        'text-color': '#ffffff',
        'text-halo-color': 'rgba(0,0,0,0.85)',
        'text-halo-width': 1.6,
      },
    });
  }
}

/** Recolours the style to the night palette and adds 3D buildings under the labels. */
function nightStyle(style: StyleSpecification): StyleSpecification {
  const layers = style.layers.map((layer) => {
    const edits = PAINT.filter(([id]) => id === layer.id);
    if (!edits.length || !('paint' in layer)) return layer;
    const paint = { ...(layer.paint as Record<string, unknown>) };
    for (const [, property, value] of edits) paint[property] = value;
    // The wood pattern reads as noise on a dark map.
    if (layer.id === 'landcover_wood') delete paint['fill-pattern'];
    return { ...layer, paint } as typeof layer;
  });
  const firstLabel = layers.findIndex((l) => l.type === 'symbol');
  layers.splice(firstLabel < 0 ? layers.length : firstLabel, 0, {
    id: 'mw-buildings-3d',
    type: 'fill-extrusion',
    source: 'openmaptiles',
    'source-layer': 'building',
    minzoom: 14,
    paint: {
      'fill-extrusion-color': '#2e3644',
      'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 6],
      'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
      'fill-extrusion-opacity': ['interpolate', ['linear'], ['zoom'], 14, 0, 15, 0.9],
    },
  });
  return { ...style, layers };
}

type SiteCollection = Extract<
  Parameters<GeoJSONSource['setData']>[0],
  { type: 'FeatureCollection' }
>;

function toGeoJson(markers: GlobeMarker[]): SiteCollection {
  return {
    type: 'FeatureCollection',
    features: markers.map((m) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [m.longitude, m.latitude] },
      properties: { id: m.id, label: m.label, count: m.count, selected: m.selected },
    })),
  };
}

function webglAvailable(): boolean {
  try {
    const canvas = document.createElement('canvas');
    return !!(canvas.getContext('webgl2') ?? canvas.getContext('webgl'));
  } catch {
    return false;
  }
}

/** MapLibre's control styles, emitted as a separate bundle and added only when the globe loads. */
function loadCss(): void {
  if (document.getElementById(CSS_ID)) return;
  const link = document.createElement('link');
  link.id = CSS_ID;
  link.rel = 'stylesheet';
  link.href = new URL('maplibre.css', document.baseURI).href;
  document.head.appendChild(link);
}
