import './cesium-base-url';
import {
  BoundingSphere,
  buildModuleUrl,
  Cartesian2,
  Cartesian3,
  Color,
  Credit,
  defined,
  DistanceDisplayCondition,
  Entity,
  HeadingPitchRange,
  HorizontalOrigin,
  ImageryLayer,
  LabelStyle,
  Math as CesiumMath,
  ScreenSpaceEventHandler,
  ScreenSpaceEventType,
  TileMapServiceImageryProvider,
  UrlTemplateImageryProvider,
  VerticalOrigin,
  Viewer,
} from 'cesium';
import { GlobeMarker, GlobeRenderer, GlobeTarget } from './globe-renderer';

const SITE_PREFIX = 'site:';
const WIDGETS_CSS_ID = 'mw-cesium-widgets-css';
/** Esri basemap tile services (public, no key needed for these tile endpoints). */
const ESRI = (service: string) =>
  `https://server.arcgisonline.com/ArcGIS/rest/services/${service}/MapServer/tile/{z}/{y}/{x}`;

/** Satellite imagery fades in below FADE_START and is fully shown below FADE_END (metres). */
const SAT_FADE_START = 600_000;
const SAT_FADE_END = 80_000;
/** Radians per frame for the idle spin (about one turn every two minutes at 60 fps). */
const SPIN_RATE = (2 * Math.PI) / (120 * 60);

/**
 * CesiumJS implementation of the globe, styled after a dark "mission control" map:
 * - Esri's Dark Gray Canvas basemap and labels for the world view,
 * - Esri World Imagery crossfading in as the camera nears the ground, so pads are visible,
 * - Cesium's bundled Natural Earth II underneath as an offline fallback.
 * No Cesium ion account or token is used.
 */
export class CesiumGlobeRenderer implements GlobeRenderer {
  private viewer?: Viewer;
  private handler?: ScreenSpaceEventHandler;
  private selectHandler?: (id: string) => void;
  private readonly markerEntities: Entity[] = [];
  private satellite?: ImageryLayer;
  private spinFrame?: number;
  private signal = Color.fromCssColorString('#7cc4ff');
  private dotImage = '';
  private selectedImage = '';

  async init(container: HTMLElement): Promise<void> {
    loadWidgetsCss();
    const css = getComputedStyle(container);
    const signal = css.getPropertyValue('--signal').trim();
    if (signal) this.signal = Color.fromCssColorString(signal);
    this.dotImage = markerImage(this.signal.toCssColorString(), false);
    this.selectedImage = markerImage(this.signal.toCssColorString(), true);

    const credits = document.createElement('div');
    credits.className = 'mw-globe-credits';
    container.appendChild(credits);

    const fallback = ImageryLayer.fromProviderAsync(
      TileMapServiceImageryProvider.fromUrl(buildModuleUrl('Assets/Textures/NaturalEarthII')),
      { brightness: 0.35, saturation: 0.2 },
    );
    this.viewer = new Viewer(container, {
      baseLayer: fallback,
      baseLayerPicker: false,
      geocoder: false,
      homeButton: false,
      sceneModePicker: false,
      navigationHelpButton: false,
      animation: false,
      timeline: false,
      fullscreenButton: false,
      infoBox: false,
      selectionIndicator: false,
      creditContainer: credits,
      // Sharp on high-DPI screens.
      useBrowserRecommendedResolution: false,
      // Redraw only when something changes: far less GPU and battery use.
      requestRenderMode: true,
      maximumRenderTimeChange: Infinity,
    });

    const { scene } = this.viewer;
    const layers = this.viewer.imageryLayers;
    layers.add(
      new ImageryLayer(
        new UrlTemplateImageryProvider({
          url: ESRI('Canvas/World_Dark_Gray_Base'),
          maximumLevel: 16,
          credit: new Credit('Basemap © Esri, HERE, Garmin, © OpenStreetMap contributors', true),
        }),
      ),
    );
    this.satellite = new ImageryLayer(
      new UrlTemplateImageryProvider({
        url: ESRI('World_Imagery'),
        maximumLevel: 19,
        credit: new Credit('Imagery © Esri, Maxar, Earthstar Geographics', true),
      }),
      { alpha: 0, show: false, brightness: 0.8, saturation: 0.75, contrast: 1.1 },
    );
    layers.add(this.satellite);
    layers.add(
      new ImageryLayer(
        new UrlTemplateImageryProvider({
          url: ESRI('Canvas/World_Dark_Gray_Reference'),
          maximumLevel: 16,
        }),
        { alpha: 0.8 },
      ),
    );

    scene.backgroundColor = Color.BLACK;
    scene.globe.baseColor = Color.fromCssColorString('#06080b');
    scene.globe.enableLighting = false;
    // Ground atmosphere washes the dark basemap out to pale blue; space stays plain black.
    scene.globe.showGroundAtmosphere = false;
    if (scene.skyBox) scene.skyBox.show = false;
    if (scene.sun) scene.sun.show = false;
    if (scene.moon) scene.moon.show = false;
    if (scene.skyAtmosphere) {
      scene.skyAtmosphere.show = true;
      scene.skyAtmosphere.brightnessShift = -0.2;
    }
    scene.screenSpaceCameraController.minimumZoomDistance = 800;
    scene.screenSpaceCameraController.maximumZoomDistance = 40_000_000;

    // Crossfade dark map → satellite as the camera comes down.
    scene.camera.percentageChanged = 0.01;
    scene.camera.changed.addEventListener(() => this.updateImageryBlend());
    this.updateImageryBlend();

    this.handler = new ScreenSpaceEventHandler(scene.canvas);
    this.handler.setInputAction((click: { position: Cartesian2 }) => {
      const picked = this.viewer?.scene.pick(click.position);
      const id: unknown = defined(picked) ? picked.id?.id : undefined;
      if (typeof id === 'string' && id.startsWith(SITE_PREFIX)) {
        this.selectHandler?.(id.slice(SITE_PREFIX.length));
      }
    }, ScreenSpaceEventType.LEFT_CLICK);
    // Any direct handling of the globe stops the idle spin.
    const stop = () => this.setIdleSpin(false);
    this.handler.setInputAction(stop, ScreenSpaceEventType.LEFT_DOWN);
    this.handler.setInputAction(stop, ScreenSpaceEventType.RIGHT_DOWN);
    this.handler.setInputAction(stop, ScreenSpaceEventType.WHEEL);
    this.handler.setInputAction(stop, ScreenSpaceEventType.PINCH_START);
  }

  setMarkers(markers: GlobeMarker[]): void {
    const viewer = this.viewer;
    if (!viewer) return;
    for (const e of this.markerEntities.splice(0)) viewer.entities.remove(e);
    // Selected last, so it draws on top.
    const ordered = [...markers].sort((a, b) => Number(a.selected) - Number(b.selected));
    for (const m of ordered) {
      this.markerEntities.push(
        viewer.entities.add({
          id: SITE_PREFIX + m.id,
          name: m.label,
          position: Cartesian3.fromDegrees(m.longitude, m.latitude),
          billboard: {
            image: m.selected ? this.selectedImage : this.dotImage,
            scale: m.selected ? 0.5 : 0.32 + Math.min(m.count, 6) * 0.02,
            verticalOrigin: VerticalOrigin.CENTER,
            // Never hidden by the ground when close; hidden behind the globe from afar.
            disableDepthTestDistance: 1_500_000,
          },
          label: {
            text: m.count > 1 ? `${m.label}  ·  ${m.count}` : m.label,
            font: '600 13px Barlow, system-ui, sans-serif',
            fillColor: Color.WHITE,
            outlineColor: Color.BLACK,
            outlineWidth: 3,
            style: LabelStyle.FILL_AND_OUTLINE,
            showBackground: true,
            backgroundColor: Color.fromCssColorString('rgba(8, 10, 14, 0.78)'),
            backgroundPadding: new Cartesian2(8, 5),
            horizontalOrigin: HorizontalOrigin.LEFT,
            verticalOrigin: VerticalOrigin.CENTER,
            pixelOffset: new Cartesian2(m.selected ? 22 : 14, 0),
            disableDepthTestDistance: 1_500_000,
            // Labels only when zoomed in, or for the selected site, to avoid clutter.
            distanceDisplayCondition: m.selected
              ? undefined
              : new DistanceDisplayCondition(0, 3_500_000),
          },
        }),
      );
    }
    viewer.scene.requestRender();
  }

  focus(target: GlobeTarget, animate: boolean): void {
    const camera = this.viewer?.camera;
    if (!camera) return;
    const duration = animate ? 2.4 : 0;
    const range = target.heightKm * 1000;
    if (target.tilt) {
      camera.flyToBoundingSphere(
        new BoundingSphere(Cartesian3.fromDegrees(target.longitude, target.latitude), 0),
        {
          offset: new HeadingPitchRange(0, CesiumMath.toRadians(-48), range),
          duration,
        },
      );
    } else {
      camera.flyTo({
        destination: Cartesian3.fromDegrees(target.longitude, target.latitude, range),
        duration,
      });
    }
  }

  setIdleSpin(on: boolean): void {
    if (!on) {
      if (this.spinFrame !== undefined) cancelAnimationFrame(this.spinFrame);
      this.spinFrame = undefined;
      return;
    }
    if (this.spinFrame !== undefined || !this.viewer) return;
    const tick = () => {
      const viewer = this.viewer;
      if (!viewer || viewer.isDestroyed()) return;
      viewer.camera.rotate(Cartesian3.UNIT_Z, -SPIN_RATE);
      viewer.scene.requestRender();
      this.spinFrame = requestAnimationFrame(tick);
    };
    this.spinFrame = requestAnimationFrame(tick);
  }

  onSelect(handler: (markerId: string) => void): void {
    this.selectHandler = handler;
  }

  destroy(): void {
    this.setIdleSpin(false);
    this.handler?.destroy();
    if (this.viewer && !this.viewer.isDestroyed()) this.viewer.destroy();
    this.viewer = undefined;
  }

  private updateImageryBlend(): void {
    const viewer = this.viewer;
    const sat = this.satellite;
    if (!viewer || !sat) return;
    const height = viewer.camera.positionCartographic.height;
    const t = (SAT_FADE_START - height) / (SAT_FADE_START - SAT_FADE_END);
    const alpha = Math.min(1, Math.max(0, t));
    sat.alpha = alpha;
    // Not drawn (and no tiles fetched) while invisible.
    sat.show = alpha > 0;
  }
}

/** A glowing dot (or, when selected, a dot inside a ring), drawn once as a data URL. */
function markerImage(color: string, selected: boolean): string {
  const size = 96;
  const c = size / 2;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  const glow = ctx.createRadialGradient(c, c, 0, c, c, c);
  glow.addColorStop(0, withAlpha(color, 0.55));
  glow.addColorStop(0.45, withAlpha(color, 0.18));
  glow.addColorStop(1, withAlpha(color, 0));
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, size, size);
  if (selected) {
    ctx.strokeStyle = color;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(c, c, 30, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = selected ? '#ffffff' : color;
  ctx.beginPath();
  ctx.arc(c, c, selected ? 13 : 15, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = selected ? color : '#ffffff';
  ctx.lineWidth = 4;
  ctx.stroke();
  return canvas.toDataURL();
}

function withAlpha(cssColor: string, alpha: number): string {
  const c = Color.fromCssColorString(cssColor);
  return Color.fromAlpha(c, alpha).toCssColorString();
}

/** Cesium's widget styles (credits, canvas sizing), added once and only when the globe loads. */
function loadWidgetsCss(): void {
  if (document.getElementById(WIDGETS_CSS_ID)) return;
  const link = document.createElement('link');
  link.id = WIDGETS_CSS_ID;
  link.rel = 'stylesheet';
  link.href = buildModuleUrl('Widgets/widgets.css');
  document.head.appendChild(link);
}
