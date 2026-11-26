// Fetch helpers + the write token, lifted from the dashboard's j()/postJSON()/store.
// Reads need no auth; writes carry X-Journal-Token, which the server re-checks on
// every call. Errors come back as thrown Errors — the caller decides what to show.

const TOKEN_KEY = 'journal_token';   // the same key the dashboard uses, so one prompt covers both pages

/** Per-viewer convenience only; the token never leaves this browser.
 *  Storage can throw in a private window, so both sides are guarded. */
export const tokenStore = {
  get() { try { return localStorage.getItem(TOKEN_KEY) || ''; } catch { return ''; } },
  set(v) { try { localStorage.setItem(TOKEN_KEY, v); } catch { /* not fatal */ } },
};

function askToken(why) {
  const t = prompt(why || 'Write token (web.write_token in config.yaml):', tokenStore.get() || '');
  if (t !== null) tokenStore.set(t.trim());
  return tokenStore.get();
}

export async function getJSON(url) {
  const r = await fetch(url);
  if (!r.ok) {
    const e = await r.json().catch(() => ({}));
    throw new Error(e.error || r.statusText);
  }
  return r.json();
}

function send(url, body, token) {
  return fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Journal-Token': token },
    body: JSON.stringify(body),
  });
}

/** POST JSON with the write token, re-prompting once if the server refuses it. */
export async function postJSON(url, body) {
  let token = tokenStore.get() || askToken();
  if (!token) throw new Error('no token — writes are refused');
  let r = await send(url, body, token);
  if (r.status === 403) {
    token = askToken('That token was rejected. Try again:');
    if (!token) throw new Error('no token — writes are refused');
    r = await send(url, body, token);
  }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`);
  return d;
}
