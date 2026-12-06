import { InjectionToken } from '@angular/core';

/**
 * The boundary between the globe page and the map engine. Only maplibre-globe-renderer.ts imports
 * MapLibre GL; the page talks to this interface, and tests provide a fake (jsdom has no WebGL).
 */

export interface GlobeMarker {
  id: string;
  label: string;
  latitude: number;
  longitude: number;
  /** Launches at this site in the current view. */
  count: number;
  selected: boolean;
}

export interface GlobeTarget {
  latitude: number;
  longitude: number;
  /** Camera distance from the target in kilometres. */
  heightKm: number;
  /** Look at the target at an angle (a close-up of a pad) instead of straight down. */
  tilt?: boolean;
}

export interface GlobeRenderer {
  /** Creates the globe in the element. Rejects when WebGL or the engine is unavailable. */
  init(container: HTMLElement): Promise<void>;
  setMarkers(markers: GlobeMarker[]): void;
  focus(target: GlobeTarget, animate: boolean): void;
  /** Slowly turns the globe while nothing is selected. Stops on any user interaction. */
  setIdleSpin(on: boolean): void;
  /** Called with a marker id when the viewer clicks a site marker. */
  onSelect(handler: (markerId: string) => void): void;
  destroy(): void;
}

/** Creates the renderer on demand, so MapLibre GL loads only when the globe is shown. */
export type GlobeRendererFactory = () => Promise<GlobeRenderer>;

export const GLOBE_RENDERER = new InjectionToken<GlobeRendererFactory>('GLOBE_RENDERER', {
  providedIn: 'root',
  factory: () => () =>
    import('./maplibre-globe-renderer').then((m) => new m.MapLibreGlobeRenderer()),
});
