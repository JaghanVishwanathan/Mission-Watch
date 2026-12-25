import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { Shell } from './shell';

describe('Shell', () => {
  it('shows the same pages in the menu as in the main navigation', async () => {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    const fixture = TestBed.createComponent(Shell);
    await fixture.whenStable();
    const labels = (selector: string) =>
      [...(fixture.nativeElement as HTMLElement).querySelectorAll(`${selector} a`)].map((a) =>
        a.textContent?.trim(),
      );
    expect(labels('nav.primary')).toEqual(['Live', 'Launches', 'Globe', 'Analytics']);
    expect(labels('nav.menu')).toEqual(labels('nav.primary'));
  });

  it('moves the focus to a new page, but not for filters, and back after Escape', async () => {
    @Component({ template: '' })
    class Page {}
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: '**', component: Page }]),
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    });
    const fixture = TestBed.createComponent(Shell);
    const el = fixture.nativeElement as HTMLElement;
    document.body.append(el);
    const router = TestBed.inject(Router);
    const button = el.querySelector<HTMLButtonElement>('.menu-btn')!;

    await router.navigateByUrl('/a');
    expect(document.activeElement).toBe(document.body);
    await router.navigateByUrl('/b');
    expect(document.activeElement?.id).toBe('main');

    button.focus();
    await router.navigateByUrl('/b?q=x');
    expect(document.activeElement).toBe(button);

    button.click();
    button.blur();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(document.activeElement).toBe(button);
    el.remove();
  });
});
