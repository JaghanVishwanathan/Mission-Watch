import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';
import { AlertsService } from '../core/state/alerts.service';
import { ThemeService } from '../core/state/theme.service';
import { Icon } from '../shared/ui/icon';

interface NavItem {
  label: string;
  path: string;
  /** Shown in blinking red with a dot, for the live coverage page. */
  live?: boolean;
}

/** The site's main pages: inline in the top bar on wide screens, and in the menu panel. */
export const PRIMARY_NAV: NavItem[] = [
  { label: 'Live', path: '/live', live: true },
  { label: 'Launches', path: '/launches' },
  { label: 'Globe', path: '/globe' },
  { label: 'Analytics', path: '/analytics' },
  // Hidden until this feature ships; the route still exists.
  // { label: 'Intelligence', path: '/intelligence' },
];

@Component({
  selector: 'mw-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:keydown.escape)': 'menuOpen.set(false)',
    '(window:scroll)': 'onScroll()',
  },
  templateUrl: './shell.html',
  styleUrl: './shell.scss',
})
export class Shell {
  private readonly document = inject(DOCUMENT);
  protected readonly theme = inject(ThemeService);
  protected readonly unread = inject(AlertsService).unread;
  protected readonly nav = PRIMARY_NAV;
  protected readonly menuOpen = signal(false);
  /** The top bar is transparent over the dashboard hero until the page scrolls. */
  protected readonly scrolled = signal(false);
  protected readonly year = new Date().getFullYear();

  constructor() {
    const sub = inject(Router)
      .events.pipe(filter((e) => e instanceof NavigationEnd))
      .subscribe(() => {
        this.menuOpen.set(false);
        this.onScroll();
      });
    inject(DestroyRef).onDestroy(() => sub.unsubscribe());
  }

  protected onScroll(): void {
    this.scrolled.set((this.document.defaultView?.scrollY ?? 0) > 24);
  }

  protected focusMain(event: Event): void {
    event.preventDefault();
    this.document.getElementById('main')?.focus();
  }
}
