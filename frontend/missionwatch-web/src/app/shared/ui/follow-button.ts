import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Launch, UPCOMING_STATUSES } from '../../core/models';
import { WATCHLIST_LIMIT, WatchlistService } from '../../core/state/watchlist.service';
import { Icon } from './icon';

/** Adds a launch to the watchlist or removes it. Past launches can only be removed. */
@Component({
  selector: 'mw-follow-button',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (following() || upcoming()) {
      <button
        type="button"
        [class]="labelled() ? 'btn' : 'star'"
        [class.on]="following()"
        [attr.aria-pressed]="following()"
        [attr.aria-label]="'Follow ' + launch().missionName"
        [disabled]="blocked()"
        [title]="hint()"
        (click)="watchlist.toggle(launch())"
      >
        <mw-icon [name]="following() ? 'star-filled' : 'star'" [size]="labelled() ? 16 : 20" />
        @if (labelled()) {
          {{ following() ? 'Following' : 'Follow' }}
        }
      </button>
    }
  `,
  styles: `
    :host {
      display: inline-flex;
    }
    .star {
      display: grid;
      place-items: center;
      width: 44px;
      height: 44px;
      padding: 0;
      border: 0;
      border-radius: 50%;
      background: transparent;
      color: inherit;
      cursor: pointer;
    }
    .star:hover:not(:disabled) {
      background: var(--accent-soft);
    }
    .star:disabled {
      opacity: 0.4;
      cursor: not-allowed;
    }
  `,
})
export class FollowButton {
  protected readonly watchlist = inject(WatchlistService);
  readonly launch = input.required<Launch>();
  readonly labelled = input(false);

  protected readonly following = computed(() => this.watchlist.isFollowing(this.launch().id));
  protected readonly upcoming = computed(() => UPCOMING_STATUSES.includes(this.launch().status));
  protected readonly blocked = computed(() => !this.following() && this.watchlist.full());
  protected readonly hint = computed(() =>
    this.blocked()
      ? `Your watchlist is full (${WATCHLIST_LIMIT} launches). Remove one first.`
      : this.following()
        ? 'Remove from watchlist'
        : 'Add to watchlist',
  );
}
