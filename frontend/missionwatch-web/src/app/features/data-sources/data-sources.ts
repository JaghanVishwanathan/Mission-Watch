import { ChangeDetectionStrategy, Component } from '@angular/core';
import { CACHE_POLICY, LL2_LIST_LIMIT } from '../../core/config';
import { Icon } from '../../shared/ui/icon';
import { PageHeader } from '../../shared/ui/page-header';

const minutes = (ms: number) => Math.round(ms / 60_000);

@Component({
  selector: 'mw-data-sources',
  imports: [Icon, PageHeader],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './data-sources.html',
  styleUrl: './data-sources.scss',
})
export class DataSources {
  protected readonly listLimit = LL2_LIST_LIMIT;
  protected readonly listTtl = minutes(CACHE_POLICY.lists.ttlMs);
  protected readonly detailTtl = minutes(CACHE_POLICY.detail.ttlMs);

  /** Only services the site uses. Credits and licences are shown where the content appears. */
  protected readonly providers = [
    { name: 'Launch Library 2 (The Space Devs)', url: 'https://thespacedevs.com/llapi' },
    {
      name: 'GCAT, General Catalog of Artificial Space Objects (J. C. McDowell)',
      url: 'https://planet4589.org/space/gcat',
    },
    { name: 'NASA Image and Video Library', url: 'https://images.nasa.gov' },
    { name: 'MapLibre GL JS', url: 'https://maplibre.org/' },
    { name: 'OpenFreeMap', url: 'https://openfreemap.org/' },
    { name: 'YouTube', url: 'https://www.youtube.com' },
    { name: 'X', url: 'https://x.com' },
  ];
}
