const crypto = require('crypto');

// electron/fnos/fnosApiBridge.cjs
//
// The fnOS (飞牛) music API bridge. The NAS music gateway lives on the user's LAN
// (`http://<nas>:<port>/music/api/v1`) and sends no CORS headers, so the renderer cannot
// reach it directly (webSecurity stays on). This bridge proxies the JSON API from the main
// process with electronNet.fetch, attaches the `Cookie: music-token=<token>` the gateway
// expects, and — belt and braces — signs every request with the `authx` header the official
// web client sends (the server does not enforce it, but sending it keeps us indistinguishable).
//
// Media (track/stream, static/cover) is NOT proxied: <audio>/<img> element requests are
// no-cors and work cross-origin, provided the session carries the music-token cookie. The
// bridge injects that cookie into the default session on login / setSession, so the renderer
// can build direct media URLs and stream with Range support untouched.

const FNOS_API_PREFIX = '/music/api/v1';

// Reverse-engineered from the fnOS music web client (verified against a live login capture).
// authx = `nonce=<6 digits>&timestamp=<ms>&sign=<md5 hex>` with
// sign = md5([SECRET, pathname, nonce, timestamp, payloadHash, API_KEY].join('_'))
const FNOS_SIGN_SECRET = 'NDzZTVxnRKP8Z0jXg1VAMonaG8akvh';
const FNOS_SIGN_API_KEY = '6D5602D4-A342-4799-A0F0-BB795E7167D0';

const md5 = (value) => crypto.createHash('md5').update(value, 'utf8').digest('hex');

const sha256Hex = (value) => crypto.createHash('sha256').update(value, 'utf8').digest('hex');

const isRecord = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

// Operations the renderer may ask for. Everything is a read except favorite/roam bookkeeping,
// which the official client exposes on the same surface; none of them mutate the library files.
const OPERATIONS = {
  ping: { method: 'GET', path: '/initialization/state' },
  'track-list': { method: 'GET', path: '/track/list' },
  'album-list': { method: 'GET', path: '/album/list' },
  'album-tracks': { method: 'GET', path: '/track/album-detail/list' },
  'artist-list': { method: 'GET', path: '/artist/list' },
  'artist-tracks': { method: 'GET', path: '/track/artist-detail/list' },
  'artist-albums': { method: 'GET', path: '/album/artist-detail/list' },
  'playlist-list': { method: 'GET', path: '/playlist/list' },
  'playlist-tracks': { method: 'GET', path: '/track/playlist-detail/list' },
  'genre-list': { method: 'GET', path: '/genre/list' },
  'genre-tracks': { method: 'GET', path: '/track/genre-detail/list' },
  'favorite-list': { method: 'GET', path: '/favorite-track/list' },
  'play-history': { method: 'GET', path: '/play-history/list' },
  'lyric-list': { method: 'GET', path: '/lyric/list' },
  'search-track': { method: 'GET', path: '/search/track' },
  'search-album': { method: 'GET', path: '/search/album' },
  'search-artist': { method: 'GET', path: '/search/artist' },
  'roam-start': { method: 'GET', path: '/track/roam-start' },
  'roam-next': { method: 'GET', path: '/track/roam-next' },
  'favorite-create': { method: 'POST', path: '/favorite-track/create' },
  'favorite-delete': { method: 'POST', path: '/favorite-track/delete' },
};

// GET signing quirk (faithful to the web client): params are serialized url-encoded, and the
// payload hash is taken over the *decoded* form of that string. The server does not verify
// any of this today, so this only needs to stay consistent, not perfect.
const buildGetPayloadHash = (params) => {
  const keys = Object.keys(params || {}).sort();
  const encoded = keys.map(key => `${encodeURIComponent(key)}=${encodeURIComponent(String(params[key]))}`).join('&');
  let decoded = encoded;
  try { decoded = decodeURIComponent(encoded); } catch { /* keep encoded */ }
  return md5(decoded);
};

const buildAuthxHeader = (pathname, method, { params, body }) => {
  const nonce = String(Math.floor(100000 + Math.random() * 900000));
  const timestamp = String(Date.now());
  const payloadHash = method === 'POST'
    ? md5(body || '')
    : buildGetPayloadHash(params);
  const sign = md5([FNOS_SIGN_SECRET, pathname, nonce, timestamp, payloadHash, FNOS_SIGN_API_KEY].join('_'));
  return `nonce=${nonce}&timestamp=${timestamp}&sign=${sign}`;
};

function createFnosApiBridge({ fetch = (url, options) => require('electron').net.fetch(url, options), borrowSession = null } = {}) {
  let session = null; // { serverUrl (origin, no path), token, username }
  // True when the session came from the fnmusic source mod's saved sign-in (same NAS, same
  // account) instead of the settings page: the library keeps working when only fnmusic is signed
  // in, and nothing about it is persisted here.
  let borrowed = false;

  const getSession = () => session;

  // Adopts the fnmusic sign-in lazily, only when this bridge has no session of its own. The
  // caller (main.cjs) reads the mod's stored config and decrypts it with safeStorage.
  const adoptBorrowedSession = async () => {
    if (session || !borrowSession) return session;
    let candidate = null;
    try {
      candidate = borrowSession();
    } catch (error) {
      console.warn('[fnos-bridge] could not read the fnmusic sign-in:', error && error.message);
      return null;
    }
    if (!candidate || !candidate.serverUrl || !candidate.token) return null;
    session = {
      serverUrl: normalizeServerUrl(candidate.serverUrl),
      token: candidate.token,
      username: candidate.username || '',
    };
    borrowed = true;
    ensureMediaInterceptor(session.serverUrl);
    await injectMediaCookie(session.serverUrl, session.token);
    return session;
  };

  const normalizeServerUrl = (serverUrl) => {
    let url = String(serverUrl || '').trim().replace(/\/+$/, '');
    url = url.replace(/\/music\/api\/v1\/?$/, '');
    return url;
  };

  const mediaOrigin = (serverUrl) => {
    try { return new URL(normalizeServerUrl(serverUrl)).origin; } catch { return null; }
  };

  // The stream/cover endpoints authenticate by cookie alone, and the renderer's <audio>/<img>
  // tags cannot attach headers. A cookie stored in the session is NOT enough here: from the
  // app origin (localhost / file://) a request to the NAS is cross-site, and Chromium only
  // attaches SameSite=Lax cookies to same-site navigation — the media request would go out
  // with no cookie at all and the gateway answers 401 INVALID TOKEN. So the cookie header is
  // stamped onto every request to the NAS origin via webRequest instead (the JSON API rides
  // the isolated `fnos-bridge` partition and carries its own Cookie, untouched by this).
  let mediaInterceptorOrigin = null;
  const ensureMediaInterceptor = (serverUrl) => {
    const origin = mediaOrigin(serverUrl);
    if (!origin || mediaInterceptorOrigin === origin) return;
    mediaInterceptorOrigin = origin;
    const { session: electronSession } = require('electron');
    const cookieHeaderFor = (existing) => {
      // The jar may still hold a stale Lax token from an earlier run; never trust it — strip any
      // music-token already present and stamp the session's current one.
      const kept = String(existing || '')
        .split(';')
        .map(part => part.trim())
        .filter(part => part && !part.startsWith('music-token='));
      return [...kept, `music-token=${session.token}`].join('; ');
    };
    electronSession.defaultSession.webRequest.onBeforeSendHeaders({ urls: [`${origin}/*`] }, (details, callback) => {
      const requestHeaders = details.requestHeaders;
      if (session && details.url.startsWith(origin)) {
        const key = Object.keys(requestHeaders).find(name => name.toLowerCase() === 'cookie') || 'Cookie';
        requestHeaders[key] = cookieHeaderFor(requestHeaders[key]);
      }
      callback({ requestHeaders });
    });
    // Note: no onHeadersReceived hook here — the main window's session already registers one for
    // the online providers' CORS headers, and Electron keeps a single listener per event, so a
    // second registration would silently replace it.
    console.log('[fnos-bridge] media interceptor registered for', origin);
  };

  const injectMediaCookie = async (serverUrl, token) => {
    const origin = mediaOrigin(serverUrl);
    if (!origin) return;
    try {
      const { session: electronSession } = require('electron');
      await electronSession.defaultSession.cookies.set({
        url: origin,
        name: 'music-token',
        value: token,
        path: '/',
      });
    } catch (error) {
      console.warn('[fnos-bridge] failed to inject media cookie:', error && error.message);
    }
  };

  const clearMediaCookie = async (serverUrl) => {
    const origin = mediaOrigin(serverUrl);
    if (!origin) return;
    try {
      const { session: electronSession } = require('electron');
      await electronSession.defaultSession.cookies.remove(origin, 'music-token');
    } catch { /* nothing to clear */ }
  };

  const callApi = async ({ serverUrl, token, method, path, params, body }) => {
    const base = normalizeServerUrl(serverUrl);
    const query = params && Object.keys(params).length
      ? '?' + Object.entries(params).map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`).join('&')
      : '';
    const url = `${base}${FNOS_API_PREFIX}${path}${query}`;
    const headers = {
      'authx': buildAuthxHeader(`${FNOS_API_PREFIX}${path}`, method, { params, body }),
      'accept-language': 'zh-CN',
    };
    if (token) headers.Cookie = `music-token=${token}`;
    if (method === 'POST') headers['Content-Type'] = 'application/json';

    const response = await fetch(url, {
      method,
      headers,
      body: method === 'POST' ? (body || '{}') : undefined,
    });
    const text = await response.text();
    let json = null;
    try { json = JSON.parse(text); } catch { json = null; }

    if (response.status === 401) {
      return { ok: false, error: { code: 'session-expired', status: 401 } };
    }
    if (!isRecord(json)) {
      // Diagnostic trail for non-JSON answers (proxy error pages, HTML redirects, empty bodies):
      // shows up in the main-process console so `bad-response` is never a dead end again.
      console.warn('[fnos-bridge] non-JSON response:', response.status,
        response.headers.get('content-type'), JSON.stringify(text.slice(0, 200)));
      return { ok: false, error: { code: 'bad-response', status: response.status } };
    }
    // The gateway answers 200 for business errors: {code, msg, data}, code 0 = ok.
    if (json.code !== 0) {
      const invalidToken = json.code === 99999 || /invalid token/i.test(String(json.msg || ''));
      // Diagnostic trail for business errors: without this a failed call is invisible in the
      // main-process console (the renderer only sees the wrapped error object).
      console.warn('[fnos-bridge] api error:', path, 'code=' + json.code, 'msg=' + (json.msg || ''),
        'session=' + (token ? 'yes' : 'no'));
      return { ok: false, error: { code: invalidToken ? 'session-expired' : 'api-error', status: response.status, apiCode: json.code, message: json.msg || '' } };
    }
    return { ok: true, data: json.data };
  };

  const login = async ({ serverUrl, username, password }) => {
    const base = normalizeServerUrl(serverUrl);
    if (!base) return { ok: false, error: { code: 'bad-input', message: 'serverUrl is required' } };
    // `password` arrives plaintext from the settings form (over IPC inside this machine only);
    // the gateway expects its sha256 hex. It is never persisted in plaintext.
    const passwordHash = /^[0-9a-f]{64}$/i.test(password) ? password.toLowerCase() : sha256Hex(password);
    const deviceId = crypto.randomBytes(16).toString('hex');
    const body = JSON.stringify({ username, password: passwordHash, deviceId });
    const result = await callApi({ serverUrl: base, token: '', method: 'POST', path: '/user/password-login', body });
    if (!result.ok) {
      if (result.error && result.error.apiCode === 120001) {
        return { ok: false, error: { code: 'bad-credentials', message: '用户名或密码错误' } };
      }
      return result;
    }
    const token = result.data && result.data.userToken;
    if (!token) return { ok: false, error: { code: 'bad-response', message: 'no userToken in login response' } };
    session = { serverUrl: base, token, username };
    borrowed = false;
    ensureMediaInterceptor(base);
    await injectMediaCookie(base, token);
    return { ok: true, data: { user: result.data.user || null, serverUrl: base } };
  };

  // Restores a saved session (renderer persists the token) without re-sending credentials.
  const setSession = async ({ serverUrl, token, username }) => {
    const base = normalizeServerUrl(serverUrl);
    if (!base || !token) return { ok: false, error: { code: 'bad-input' } };
    session = { serverUrl: base, token, username: username || '' };
    borrowed = false;
    ensureMediaInterceptor(base);
    await injectMediaCookie(base, token);
    return { ok: true };
  };

  const clearSession = async () => {
    if (session) await clearMediaCookie(session.serverUrl);
    session = null;
    borrowed = false;
    return { ok: true };
  };

  const getStatus = () => ({
    available: true,
    connected: Boolean(session),
    borrowed,
    serverUrl: session ? session.serverUrl : null,
    username: session ? session.username : null,
  });

  const request = async (operation, params) => {
    if (!isRecord(params)) params = {};
    if (operation === 'login') return login(params);
    if (operation === 'set-session') return setSession(params);
    if (operation === 'clear-session') return clearSession(params);
    if (operation === 'status') {
      await adoptBorrowedSession();
      return { ok: true, data: getStatus() };
    }

    const op = OPERATIONS[operation];
    if (!op) return { ok: false, error: { code: 'unknown-operation', message: operation } };
    // No session of our own: try the fnmusic sign-in before saying not-connected.
    if (!session) await adoptBorrowedSession();
    if (!session) return { ok: false, error: { code: 'not-connected' } };

    const result = await callApi({
      serverUrl: session.serverUrl,
      token: session.token,
      method: op.method,
      path: op.path,
      params,
      body: op.method === 'POST' ? JSON.stringify(params.body || params) : undefined,
    });
    return result;
  };

  return { request, getStatus };
}

module.exports = { createFnosApiBridge };
