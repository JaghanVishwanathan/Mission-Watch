import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AlertsService } from '../../core/state/alerts.service';
import { WatchlistService } from '../../core/state/watchlist.service';
import { EmptyState } from '../../shared/ui/empty-state';
import { Icon } from '../../shared/ui/icon';
import { PageHeader } from '../../shared/ui/page-header';

@Component({
  selector: 'mw-notifications',
  imports: [DatePipe, RouterLink, EmptyState, Icon, PageHeader],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <mw-page-header
        eyebrow="Stay informed"
        title="Notifications"
        subtitle="Date and status changes of the launches you follow, and a reminder a day before liftoff."
      >
        @if (alerts.unread()) {
          <button type="button" class="btn" (click)="readAll()">Mark all as read</button>
        }
      </mw-page-header>
      @if (alerts.incomplete()) {
        <p class="note" role="status">
          Some schedule changes could not be loaded, so this list may be incomplete.
        </p>
      }
      @if (alerts.alerts().length) {
        <ul>
          @for (a of alerts.alerts(); track a.id) {
            <li [class.unread]="!a.read">
              <mw-icon [name]="a.kind === 'reminder' ? 'clock' : 'history'" [size]="18" />
              <div>
                <h2>
                  <a [routerLink]="['/launches', a.launchId]" (click)="alerts.markRead([a.id])">{{
                    a.mission
                  }}</a>
                  @if (!a.read) {
                    <span class="new">New</span>
                  }
                </h2>
                <p>{{ a.text }}</p>
                <p class="note">
                  @if (a.kind === 'schedule') {
                    Observed {{ a.at | date: 'medium' }} · Launch Library 2
                  } @else {
                    Reminder
                  }
                </p>
              </div>
            </li>
          }
        </ul>
      } @else if (watchlist.entries().length) {
        <mw-empty-state
          title="Nothing new"
          message="Changes to the launches you follow will appear here."
          icon="bell"
        >
          <a routerLink="/watchlist" class="btn">Open watchlist</a>
        </mw-empty-state>
      } @else {
        <mw-empty-state
          title="Follow a launch to get notifications"
          message="Select the star on a launch. Changes to its date or status then appear here."
          icon="bell"
        >
          <a routerLink="/launches" class="btn">Browse launches</a>
        </mw-empty-state>
      }
      <p class="note">
        Schedules are checked about once an hour. Notifications appear while MissionWatch is open;
        nothing is sent by email or to your phone.
      </p>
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
      display: grid;
      grid-template-columns: auto minmax(0, 1fr);
      gap: var(--space-4);
      padding: var(--space-4);
      border-bottom: 1px solid var(--border);
      color: var(--text-secondary);
    }
    li div {
      display: grid;
      gap: var(--space-1);
    }
    .unread {
      box-shadow: inset 3px 0 0 var(--signal);
    }
    h2 {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-3);
      font-size: var(--fs-md);
      color: var(--text);
    }
    .new {
      font-size: var(--fs-xs);
      color: var(--signal);
    }
    .note {
      font-size: var(--fs-sm);
      color: var(--text-muted);
    }
  `,
})
export class Notifications {
  protected readonly alerts = inject(AlertsService);
  protected readonly watchlist = inject(WatchlistService);

  protected readAll(): void {
    this.alerts.markRead(this.alerts.alerts().map((a) => a.id));
  }
}
