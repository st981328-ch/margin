// Minimal GitHub REST client for one private repository.
const API = 'https://api.github.com';

export class GitHubError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function toBase64(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    out += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(out);
}

export class GitHub {
  constructor({ token, repo }) {
    this.token = token;
    this.repo = repo;
  }

  async call(path, { method = 'GET', body, etag, raw } = {}) {
    const headers = {
      Authorization: `Bearer ${this.token}`,
      Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
    };
    if (etag) headers['If-None-Match'] = etag;
    const res = await fetch(`${API}/repos/${this.repo}${path}`, {
      method, headers, cache: 'no-store', body: body && JSON.stringify(body),
    });
    if (res.status === 304) return { unchanged: true };
    if (!res.ok) {
      const detail = await res.json().catch(() => ({}));
      throw new GitHubError(res.status, detail.message || `HTTP ${res.status}`);
    }
    if (raw) return res.arrayBuffer();
    return { data: await res.json(), etag: res.headers.get('etag') };
  }

  async info() {
    return (await this.call('')).data;
  }

  // Path -> blob sha for the whole repository, or null when nothing changed.
  async list(etag) {
    const res = await this.call('/git/trees/main?recursive=1', { etag });
    if (res.unchanged) return null;
    const files = {};
    for (const f of res.data.tree) if (f.type === 'blob') files[f.path] = f.sha;
    return { files, etag: res.etag };
  }

  blob(sha) {
    return this.call(`/git/blobs/${sha}`, { raw: true });
  }

  async json(sha) {
    return JSON.parse(new TextDecoder().decode(await this.blob(sha)));
  }

  async shaOf(path) {
    try {
      return (await this.call(`/contents/${path}`)).data.sha;
    } catch (err) {
      if (err.status === 404) return undefined;
      throw err;
    }
  }

  async putJson(path, value, sha, message) {
    const content = toBase64(new TextEncoder().encode(JSON.stringify(value)));
    const res = await this.call(`/contents/${path}`, { method: 'PUT', body: { message, content, sha } });
    return res.data.content.sha;
  }

  async createBlob(bytes) {
    const body = { content: toBase64(bytes), encoding: 'base64' };
    return (await this.call('/git/blobs', { method: 'POST', body })).data.sha;
  }

  // One commit touching several files. A null sha deletes the path.
  async commit(message, entries) {
    const tree = entries.map(([path, sha]) => ({ path, mode: '100644', type: 'blob', sha }));
    for (let attempt = 0; ; attempt++) {
      const head = (await this.call('/git/ref/heads/main')).data.object.sha;
      const base = (await this.call(`/git/commits/${head}`)).data.tree.sha;
      const next = (await this.call('/git/trees', { method: 'POST', body: { base_tree: base, tree } })).data.sha;
      const commit = (await this.call('/git/commits', {
        method: 'POST', body: { message, tree: next, parents: [head] },
      })).data.sha;
      try {
        await this.call('/git/refs/heads/main', { method: 'PATCH', body: { sha: commit } });
        return;
      } catch (err) {
        if (err.status !== 422 || attempt >= 4) throw err;
      }
    }
  }
}
