import { TestBed } from '@angular/core/testing';
import { ADMIN_TOKEN_KEY } from '../../core/config';
import { EmbedScripts } from '../live/embed-scripts';
import { GitHubService, PublishConflict } from './github.service';

type Reply = [number, unknown];

describe('GitHubService', () => {
  let calls: { method: string; path: string; body?: Record<string, unknown> }[];
  const replies = (map: Record<string, Reply>) =>
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      const path = String(url).replace(/^.*?github\.com(\/repos\/[^/]+\/[^/]+)?/, '') || '/';
      const method = init?.method ?? 'GET';
      calls.push({ method, path, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      const [status, body] = map[`${method} ${path}`] ?? [404, { message: 'Not Found' }];
      return new Response(JSON.stringify(body), { status });
    });

  beforeEach(() => {
    calls = [];
    sessionStorage.clear();
  });
  afterEach(() => vi.restoreAllMocks());

  it("accepts only the owner's token with write access", async () => {
    const service = TestBed.inject(GitHubService);
    replies({
      'GET /user': [200, { login: 'jaghanvishwanathan' }],
      'GET /': [200, { permissions: { push: true } }],
    });
    expect(await service.verify('t')).toBe('jaghanvishwanathan');
    replies({ 'GET /user': [200, { login: 'someone' }] });
    await expect(service.verify('t')).rejects.toThrow('not to the site owner');
    replies({ 'GET /user': [401, {}] });
    await expect(service.verify('t')).rejects.toThrow('did not accept');
    replies({ 'GET /user': [200, { login: 'JaghanVishwanathan' }], 'GET /': [200, {}] });
    await expect(service.verify('t')).rejects.toThrow('cannot write');
  });

  it('keeps the token for this tab only, and drops it before third-party scripts load', () => {
    TestBed.inject(GitHubService).signIn('secret');
    expect(sessionStorage.getItem(ADMIN_TOKEN_KEY)).toBe('secret');
    expect(JSON.stringify({ ...localStorage })).not.toContain('secret');

    const append = vi.spyOn(document.head, 'appendChild').mockImplementation((n) => n);
    void TestBed.inject(EmbedScripts)
      .loadYoutube()
      .catch(() => undefined);
    expect(append).toHaveBeenCalled();
    expect(sessionStorage.getItem(ADMIN_TOKEN_KEY)).toBeNull();
  });

  it('creates the branch on the first publish, holding only the settings', async () => {
    const service = TestBed.inject(GitHubService);
    replies({
      'POST /git/blobs': [201, { sha: 'blob' }],
      'POST /git/trees': [201, { sha: 'tree' }],
      'POST /git/commits': [201, { sha: 'commit' }],
      'POST /git/refs': [201, {}],
    });
    const { json, revision } = await service.read();
    expect(json).toBeUndefined();
    expect(revision).toEqual({ branchExists: false });
    expect(await service.publish({ missions: [] }, 'm', revision)).toEqual({
      sha: 'blob',
      branchExists: true,
    });
    expect(calls.find((c) => c.path === '/git/trees')?.body).not.toHaveProperty('base_tree');
    expect(calls.find((c) => c.path === '/git/commits')?.body?.['parents']).toEqual([]);
    expect(calls.at(-1)?.body).toEqual({ ref: 'refs/heads/live-data', sha: 'commit' });
  });

  it('round-trips non-ASCII text and replaces only the version it read', async () => {
    const service = TestBed.inject(GitHubService);
    replies({ 'PUT /contents/live.json': [200, { content: { sha: 'b' } }] });
    const next = await service.publish({ name: 'Ariane – été 🚀' }, 'm', {
      sha: 'a',
      branchExists: true,
    });
    expect(next.sha).toBe('b');
    const put = calls.at(-1)!.body!;
    expect(put).toMatchObject({ sha: 'a', branch: 'live-data' });

    replies({
      'GET /contents/live.json?ref=live-data': [200, { content: put['content'], sha: 'b' }],
    });
    expect((await service.read()).json).toEqual({ name: 'Ariane – été 🚀' });
  });

  it('reports a conflict instead of overwriting', async () => {
    const service = TestBed.inject(GitHubService);
    replies({ 'PUT /contents/live.json': [409, { message: 'does not match' }] });
    await expect(
      service.publish({}, 'm', { sha: 'old', branchExists: true }),
    ).rejects.toBeInstanceOf(PublishConflict);
  });
});
