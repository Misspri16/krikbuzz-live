const KEY = 'kb_session';

// The login token and user are kept in the browser so a refresh keeps you signed in.
export const session = {
  get() { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } },
  set(v) { localStorage.setItem(KEY, JSON.stringify(v)); },
  clear() { localStorage.removeItem(KEY); },
};

export async function api(path, { method = 'GET', body } = {}) {
  const s = session.get();
  const res = await fetch(`/api${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(s ? { Authorization: `Bearer ${s.token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && s) { session.clear(); location.reload(); } // token expired
    throw Object.assign(new Error(data.error || 'Request failed'), { status: res.status });
  }
  return data;
}
