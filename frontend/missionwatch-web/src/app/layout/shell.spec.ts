import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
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
});
