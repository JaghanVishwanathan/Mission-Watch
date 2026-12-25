import { Injectable, signal } from '@angular/core';
import { ADMIN_TOKEN_KEY, LIVE_DATA } from '../../core/config';

const API = 'https://api.github.com';
const REPO = `/repos/${LIVE_DATA.owner}/${LIVE_DATA.repo}`;
const FILE = `${REPO}/contents/${LIVE_DATA.path}`;

export class GitHubError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** The file changed on GitHub after it was loaded here. */
export class PublishConflict extends Error {
  constructor() {
    super(
      'The live settings were changed somewhere else. Reload them, then make your change again.',
    );
  }
}

/** Identifies what a publish replaces. */
export interface Revision {
  /** Blob SHA of the file; absent when it does not exist yet. */
  sha?: string;
  branchExists: boolean;
}

/** The token is kept for this tab only: the Live page runs third-party scripts on this origin. */
function storedToken(): string {
  try {
    return sessionStorage.getItem(ADMIN_TOKEN_KEY) ?? '';
  } catch {
    return '';
  }
}

const toBase64 = (text: string) =>
  btoa(Array.from(new TextEncoder().encode(text), (b) => String.fromCharCode(b)).join(''));
const fromBase64 = (data: string) =>
  new TextDecoder().decode(Uint8Array.from(atob(data.replace(/\s/g, '')), (c) => c.charCodeAt(0)));

/** Reads and writes the live settings file with the owner's fine-grained GitHub token. */
@Injectable({ providedIn: 'root' })
export class GitHubService {
  readonly token = signal(storedToken());

  signIn(token: string): void {
    this.token.set(token);
    try {
      sessionStorage.setItem(ADMIN_TOKEN_KEY, token);
    } catch {
      // Storage unavailable: signed in until the page is reloaded.
    }
  }

  signOut(): void {
    this.token.set('');
    try {
      sessionStorage.removeItem(ADMIN_TOKEN_KEY);
    } catch {
      // Nothing stored.
    }
  }

  /** Accepts only a token of the site owner that can write to the repository. */
  async verify(token: string): Promise<string> {
    let login: string;
    try {
      login = (await this.request<{ login: string }>('/user', { token })).login;
    } catch (e) {
      throw new Error(
        e instanceof GitHubError && e.status === 401
          ? 'GitHub did not accept this token. It may be mistyped or expired.'
          : 'GitHub could not be reached. Try again.',
      );
    }
    if (login.toLowerCase() !== LIVE_DATA.owner.toLowerCase()) {
      throw new Error(`This token belongs to @${login}, not to the site owner.`);
    }
    const repo = await this.request<{ permissions?: { push?: boolean } }>(REPO, { token }).catch(
      () => undefined,
    );
    if (!repo?.permissions?.push) {
      throw new Error(`This token cannot write to the ${LIVE_DATA.repo} repository.`);
    }
    return login;
  }

  /** The published settings (undefined before the first publish) and their revision. */
  async read(): Promise<{ json?: unknown; revision: Revision }> {
    try {
      const file = await this.request<{ content: string; sha: string }>(
        `${FILE}?ref=${LIVE_DATA.branch}`,
      );
      return {
        json: JSON.parse(fromBase64(file.content)),
        revision: { sha: file.sha, branchExists: true },
      };
    } catch (e) {
      if (!(e instanceof GitHubError && e.status === 404)) throw e;
    }
    const branchExists = await this.request(`${REPO}/git/ref/heads/${LIVE_DATA.branch}`).then(
      () => true,
      (e) => {
        if (e instanceof GitHubError && e.status === 404) return false;
        throw e;
      },
    );
    return { revision: { branchExists } };
  }

  /** Writes the settings as one commit and returns the new revision. */
  async publish(json: unknown, message: string, revision: Revision): Promise<Revision> {
    const text = `${JSON.stringify(json, null, 2)}\n`;
    try {
      return revision.branchExists
        ? await this.update(text, message, revision)
        : await this.createBranch(text, message);
    } catch (e) {
      if (!(e instanceof GitHubError)) throw e;
      // 409: another commit came first. 422: the branch or file appeared since it was read.
      if (e.status === 409 || e.status === 422) throw new PublishConflict();
      if (e.status === 401) throw new Error('Your token has expired. Sign out and in again.');
      if (e.status === 403 || e.status === 404) {
        throw new Error('This token cannot write files. It needs "Contents: Read and write".');
      }
      throw e;
    }
  }

  private async update(text: string, message: string, revision: Revision): Promise<Revision> {
    const res = await this.request<{ content: { sha: string } }>(FILE, {
      method: 'PUT',
      body: {
        message,
        content: toBase64(text),
        sha: revision.sha,
        branch: LIVE_DATA.branch,
      },
    });
    return { sha: res.content.sha, branchExists: true };
  }

  /** First publish: a branch with no parent, so it holds only the settings file. */
  private async createBranch(text: string, message: string): Promise<Revision> {
    const post = (path: string, body: unknown) =>
      this.request<{ sha: string }>(`${REPO}/git/${path}`, { method: 'POST', body });
    const blob = await post('blobs', { content: text, encoding: 'utf-8' });
    const tree = await post('trees', {
      tree: [{ path: LIVE_DATA.path, mode: '100644', type: 'blob', sha: blob.sha }],
    });
    const commit = await post('commits', { message, tree: tree.sha, parents: [] });
    await post('refs', { ref: `refs/heads/${LIVE_DATA.branch}`, sha: commit.sha });
    return { sha: blob.sha, branchExists: true };
  }

  private async request<T>(
    path: string,
    options: { method?: string; body?: unknown; token?: string } = {},
  ): Promise<T> {
    const res = await fetch(API + path, {
      method: options.method ?? 'GET',
      cache: 'no-store',
      headers: {
        Authorization: `Bearer ${options.token ?? this.token()}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
    });
    if (!res.ok) {
      const detail = await res.json().catch(() => undefined);
      throw new GitHubError(res.status, detail?.message ?? `GitHub answered HTTP ${res.status}.`);
    }
    return res.json() as Promise<T>;
  }
}
