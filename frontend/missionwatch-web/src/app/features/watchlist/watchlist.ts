import { ChangeDetectionStrategy, Component, computed, effect, inject } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { LAUNCH_DATA } from '../../core/data';
import { AlertsService } from '../../core/state/alerts.service';
import { WATCHLIST_LIMIT, WatchlistService } from '../../core/state/watchlist.service';
import { canAddToCalendar, downloadCalendar } from '../../core/util/calendar';
import { EmptyState } from '../../shared/ui/empty-state';
import { Icon } from '../../shared/ui/icon';
import { LaunchCard } from '../../shared/ui/launch-card';
import { PageHeader } from '../../shared/ui/page-header';

@Component({
  selector: 'mw-watchlist',
  imports: [RouterLink, EmptyState, Icon, LaunchCard, PageHeader],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <mw-page-header
        eyebrow="Your missions"
        title="Watchlist"
        subtitle="The launches you follow, saved in this browser only."
      >
        @if (launches().length) {
          <button type="button" class="btn" (click)="removeAll()">Remove all</button>
        }
      </mw-page-header>
      @if (launches().length) {
        <p class="note">
          {{ launches().length }} of {{ limit }}. Changes appear under
          <a routerLink="/notifications">Notifications</a>.
        </p>
        <ul>
          @for (l of launches(); track l.id) {
            <li>
              <mw-launch-card [launch]="l" layout="row" />
              @if (canAdd(l)) {
                <button
                  type="button"
                  class="calendar"
                  (click)="download(l)"
                  [attr.aria-label]="'Add ' + l.missionName + ' to calendar'"
                >
                  <mw-icon name="calendar" [size]="14" /> Add to calendar
                </button>
              }
            </li>
          }
        </ul>
      } @else {
        <mw-empty-state
          title="You are not following any launches"
          message="Select the star on a launch to keep it here and be told when its date or status changes."
          icon="star"
        >
          <a routerLink="/launches" class="btn">Browse launches</a>
        </mw-empty-state>
      }
    </div>
  `,
  styles: `
    .page {
      display: grid;
      gap: var(--space-5);
    }
    ul {
      margin: 0;
      padding: 0;
      list-style: none;
    }
    li {
      --row-border: 0;
      padding-bottom: var(--space-3);
      border-bottom: 1px solid var(--border);
    }
    .note {
      font-size: var(--fs-sm);
      color: var(--text-muted);
    }
    .calendar {
      display: inline-flex;
      align-items: center;
      gap: var(--space-2);
      min-height: 44px;
      padding: 0 var(--space-2);
      border: 0;
      background: none;
      color: var(--text-secondary);
      font-size: var(--fs-sm);
      text-decoration: underline;
      text-underline-offset: 3px;
      cursor: pointer;
    }
  `,
})
export class Watchlist {
  private readonly watchlist = inject(WatchlistService);
  private readonly data = inject(LAUNCH_DATA);
  protected readonly launches = inject(AlertsService).launches;
  protected readonly limit = WATCHLIST_LIMIT;
  protected readonly canAdd = canAddToCalendar;
  protected readonly download = downloadCalendar;

  /** The shared, cached list of upcoming launches keeps the saved copies current. */
  private readonly any = computed(() => this.launches().length > 0);
  private readonly upcoming = rxResource({
    params: () => (this.any() ? true : undefined),
    stream: () => this.data.getUpcoming(),
  });

  constructor() {
    effect(() => {
      if (!this.upcoming.hasValue()) return;
      const { data, meta } = this.upcoming.value();
      this.watchlist.refresh(data, meta.lastRefresh);
    });
  }

  protected removeAll(): void {
    if (confirm('Remove all launches from your watchlist?')) this.watchlist.clear();
  }
}
