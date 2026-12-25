import { DOCUMENT } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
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
];

@Component({
  selector: 'mw-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:keydown.escape)': 'closeMenu()',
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

  private readonly menuButton = viewChild.required<ElementRef<HTMLButtonElement>>('menuButton');

  constructor() {
    let page: string | undefined;
    const sub = inject(Router)
      .events.pipe(filter((e) => e instanceof NavigationEnd))
      .subscribe((e) => {
        this.menuOpen.set(false);
        // A new page starts at its content for keyboard and screen reader users. Filters that
        // only change the query keep the focus where it is.
        const next = e.urlAfterRedirects.split(/[?#]/)[0];
        if (page !== undefined && page !== next) {
          this.document.getElementById('main')?.focus({ preventScroll: true });
        }
        page = next;
        this.onScroll();
      });
    inject(DestroyRef).onDestroy(() => sub.unsubscribe());
  }

  /** Escape: the panel becomes inert, so the focus goes back to the button that opened it. */
  protected closeMenu(): void {
    if (!this.menuOpen()) return;
    this.menuOpen.set(false);
    this.menuButton().nativeElement.focus();
  }

  protected onScroll(): void {
    this.scrolled.set((this.document.defaultView?.scrollY ?? 0) > 24);
  }

  protected focusMain(event: Event): void {
    event.preventDefault();
    this.document.getElementById('main')?.focus();
  }
}
