import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Intelligence } from './intelligence';

describe('Intelligence', () => {
  let http: HttpTestingController;
  const open = () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(Intelligence);
    fixture.detectChanges();
    http
      .expectOne((r) => r.url.endsWith('launch-history.json'))
      .flush('', {
        status: 503,
        statusText: 'Unavailable',
      });
    return fixture;
  };
  const dataset = () => http.expectOne((r) => r.url.endsWith('/dataset.json'));

  it('says there is no dataset, and never shows a probability', async () => {
    const fixture = open();
    dataset().flush('', { status: 404, statusText: 'Not Found' });
    await fixture.whenStable();
    const text = fixture.nativeElement.textContent;
    expect(text).toContain('No schedule dataset yet');
    expect(text).toContain('no probability is shown for any launch');
    expect(text).toContain('0 of 300');
  });

  it('reports an unreadable dataset instead of showing empty numbers', async () => {
    const fixture = open();
    dataset().flush({ schema: 2 });
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelectorAll('mw-error-state').length).toBe(2);
  });

  it('skips damaged observations', async () => {
    const fixture = open();
    dataset().flush({
      schema: 1,
      source: 'LL2',
      launches: [
        { id: 'x', name: 'Broken', observations: [['soon', 'later', 1, null], null] },
        null,
      ],
    });
    await fixture.whenStable();
    expect(fixture.nativeElement.textContent).toContain('No schedule dataset yet');
  });
});
