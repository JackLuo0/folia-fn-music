import type {
    FnosAlbum,
    FnosArtist,
    FnosBridgeResult,
    FnosConfig,
    FnosGenre,
    FnosLyricResponse,
    FnosPlaylist,
    FnosRoamPair,
    FnosTrack,
    FnosUser,
} from '../types/fnos';
import { notifyFnosDataChanged } from './fnosDataBus';

// src/services/fnosMusicService.ts
// The fnOS (飞牛) music integration's service layer. All JSON traffic to the NAS gateway goes
// through the main-process bridge (`electron/fnos/fnosApiBridge.cjs`), because the gateway sends
// no CORS headers and the desktop app keeps webSecurity on. Media URLs (stream, cover) are built
// here and played/fetched directly by the renderer's <audio>/<img> elements — the main process
// injects the `music-token` cookie into the session, so those no-cors element requests carry it.
//
// Config is persisted in localStorage like the Navidrome config: server, account, the login
// token and the sha256 password hash (which doubles as the silent re-login credential, so no
// plaintext password is ever stored). The web build has no bridge — the service reports
// unavailable and the settings card explains the desktop-only limitation.

const STORAGE_KEY_CONFIG = 'fnos_music_config_v1';
const STORAGE_KEY_ENABLED = 'fnos_music_enabled';
const STORAGE_KEY_DEVICE = 'fnos_music_device_id';

/** 漫游接口要一个稳定的设备 id（官方客户端用它记住漫游会话）。 */
const fnosDeviceId = (): string => {
    try {
        const existing = localStorage.getItem(STORAGE_KEY_DEVICE);
        if (existing) return existing;
        const id = `folia-${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`.slice(0, 32);
        localStorage.setItem(STORAGE_KEY_DEVICE, id);
        return id;
    } catch {
        return 'folia-device';
    }
};

/** sha256 hex, the credential format the fnOS gateway's password-login expects. */
export const hashFnosPassword = (password: string): Promise<string> => (async () => {
    const bytes = new TextEncoder().encode(password);
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest)).map(byte => byte.toString(16).padStart(2, '0')).join('');
})();

export const normalizeFnosServerUrl = (serverUrl: string): string => (
    serverUrl.trim().replace(/\/+$/, '').replace(/\/music\/api\/v1\/?$/i, '')
);

const readConfig = (): FnosConfig | null => {
    try {
        const raw = localStorage.getItem(STORAGE_KEY_CONFIG);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as Partial<FnosConfig>;
        // `token` may legitimately be empty: the bridge keeps the authoritative token in its
        // own memory, and `ensureSession` recovers via the bridge's status / saved hash.
        if (!parsed.serverUrl || !parsed.username) return null;
        return {
            serverUrl: normalizeFnosServerUrl(parsed.serverUrl),
            username: parsed.username,
            passwordHash: parsed.passwordHash || '',
            token: parsed.token || '',
        };
    } catch {
        return null;
    }
};

const writeConfig = (config: FnosConfig | null): void => {
    if (config) localStorage.setItem(STORAGE_KEY_CONFIG, JSON.stringify(config));
    else localStorage.removeItem(STORAGE_KEY_CONFIG);
};

// --- enabled flag ---------------------------------------------------------------------------

/**
 * 借用来的 fnmusic 登录（同一台 NAS、同一账号）。它不在 localStorage 里，但封面与流地址要靠它拼 base，
 * 所以记住最近一次借用到的会话；自有连接存在时为空。
 */
let borrowedSession: FnosConfig | null = null;

const enabledListeners = new Set<() => void>();

/**
 * 飞牛页签是否显示。
 * 0.8.2 之前只有连接配置（fnos_music_config_v1），没有独立的启用标记：从旧版升级上来的安装里
 * enabled 键是空的，若按「必须为 '1'」判定，已经连好的飞牛会整个消失。所以键为空时回落到
 * 「有没有存过连接配置」，只有用户明确关过（'0'）才算停用。
 */
export const isFnosEnabled = (): boolean => {
    try {
        const stored = localStorage.getItem(STORAGE_KEY_ENABLED);
        if (stored === '1') return true;
        if (stored === '0') return false;
        return Boolean(localStorage.getItem(STORAGE_KEY_CONFIG));
    } catch {
        return false;
    }
};

/** 用户在设置里明确关掉过飞牛（与「旧版没写过标记」区分开）。 */
export const isFnosExplicitlyDisabled = (): boolean => {
    try {
        return localStorage.getItem(STORAGE_KEY_ENABLED) === '0';
    } catch {
        return false;
    }
};

export const setFnosEnabled = (enabled: boolean): void => {
    localStorage.setItem(STORAGE_KEY_ENABLED, enabled ? '1' : '0');
    enabledListeners.forEach(listener => listener());
};

export const subscribeFnosEnabled = (listener: () => void): (() => void) => {
    enabledListeners.add(listener);
    return () => enabledListeners.delete(listener);
};

// --- bridge availability --------------------------------------------------------------------

/** The integration is desktop-only: the web build has no main process to proxy the LAN gateway. */
export const isFnosBridgeAvailable = (): boolean => (
    typeof window !== 'undefined' && typeof window.electron?.fnosRequest === 'function'
);

const bridgeRequest = async <T>(operation: string, params?: Record<string, unknown>): Promise<FnosBridgeResult<T>> => {
    const request = window.electron?.fnosRequest;
    if (!request) return { ok: false, error: { code: 'unavailable', message: 'fnOS bridge is desktop-only' } };
    return request(operation, params) as Promise<FnosBridgeResult<T>>;
};

// --- connection lifecycle -------------------------------------------------------------------

export const getFnosConfig = (): FnosConfig | null => readConfig();

/** Logs in, persists the connection (token + sha256 hash), and returns the user profile. */
export const connectFnos = async (serverUrl: string, username: string, password: string): Promise<{ user: FnosUser | null; config: FnosConfig }> => {
    const base = normalizeFnosServerUrl(serverUrl);
    const passwordHash = await hashFnosPassword(password);
    const result = await bridgeRequest<{ user: FnosUser | null; serverUrl: string }>('login', {
        serverUrl: base,
        username,
        password, // the bridge hashes it; plaintext only travels over this machine's IPC
    });
    if (!result.ok) throw new FnosConnectError(result.error);
    // The bridge keeps the authoritative token in memory; the renderer persists only the
    // connection + sha256 hash, and `loginWithSavedConfig` re-establishes the session after a
    // restart (or token expiry) without plaintext credentials.
    const config: FnosConfig = { serverUrl: result.data.serverUrl || base, username, passwordHash, token: '' };
    writeConfig(config);
    return { user: result.data.user || null, config };
};

export class FnosConnectError extends Error {
    readonly code: string;
    constructor(error: { code: string; message?: string }) {
        super(error.message || error.code);
        this.code = error.code;
    }
}

/** Re-establishes the bridge session from the persisted config (app start / token expiry). */
export const loginWithSavedConfig = async (config: FnosConfig): Promise<boolean> => {
    if (!config.passwordHash) return false;
    const result = await bridgeRequest<{ user: FnosUser | null }>('login', {
        serverUrl: config.serverUrl,
        username: config.username,
        password: config.passwordHash, // already a sha256 hex; the bridge passes it through
    });
    return result.ok;
};

export const saveFnosToken = async (serverUrl: string, username: string, token: string): Promise<void> => {
    const current = readConfig();
    const config: FnosConfig = {
        serverUrl: normalizeFnosServerUrl(serverUrl),
        username,
        passwordHash: current?.passwordHash || '',
        token,
    };
    writeConfig(config);
    await bridgeRequest('set-session', { serverUrl: config.serverUrl, token, username });
};

export const clearFnosConfig = async (): Promise<void> => {
    writeConfig(null);
    localStorage.removeItem(STORAGE_KEY_ENABLED);
    borrowedSession = null;
    await bridgeRequest('clear-session');
};

// --- API surface ----------------------------------------------------------------------------

/** Ensures the bridge holds a live session, silently re-logging-in from the saved hash on expiry. */
const ensureSession = async (): Promise<FnosConfig | null> => {
    const config = readConfig();
    const status = await bridgeRequest<{
        connected: boolean;
        borrowed?: boolean;
        serverUrl?: string | null;
        username?: string | null;
    }>('status');
    if (config) {
        // 桥连着的是借用来的 fnmusic 登录（同一台 NAS、同一账号）时，地址以桥为准：自有配置可能是旧地址，
        // 拿它拼封面/流地址会打空。
        if (status.ok && status.data.connected && status.data.borrowed && status.data.serverUrl) {
            borrowedSession = {
                serverUrl: status.data.serverUrl,
                username: status.data.username || config.username,
                passwordHash: '',
                token: '',
            };
            return borrowedSession;
        }
        borrowedSession = null;
        if (resultIndicatesConnected(status)) return config;
        if (await loginWithSavedConfig(config)) return config;
        return null;
    }
    // 没有自己的连接：桥可能借用了 fnmusic 音源模组的登录（同一台 NAS、同一个账号）。
    // 这时也要放行，自建库的页签（全部歌曲 / 歌手 / 风格 / 最近播放）才用得上。
    if (status.ok && status.data?.connected && status.data.serverUrl) {
        borrowedSession = {
            serverUrl: status.data.serverUrl,
            username: status.data.username || '',
            passwordHash: '',
            token: '',
        };
        return borrowedSession;
    }
    return null;
};

const resultIndicatesConnected = (result: FnosBridgeResult<{ connected: boolean }>): boolean => (
    result.ok && Boolean(result.data?.connected)
);

const call = async <T>(operation: string, params?: Record<string, unknown>): Promise<T> => {
    const config = await ensureSession();
    if (!config) throw new FnosConnectError({ code: 'not-connected' });
    const result = await bridgeRequest<T>(operation, params);
    if (result.ok) return result.data;
    throw new FnosConnectError(result.error);
};

export const fnosApi = {
    /** Phase 1 smoke test: the track count proves login, gateway reachability and session health. */
    getTrackTotal: async (): Promise<number> => {
        const data = await call<{ total?: number }>('track-list', { page: 1, size: 1 });
        return data?.total ?? 0;
    },
    getTracks: (page = 1, size = 50, sort?: string): Promise<{ list: FnosTrack[]; total: number }> =>
        call('track-list', { page, size, ...(sort ? { sort } : {}) }),
    getAlbums: (page = 1, size = 50, sort?: string): Promise<{ list: FnosAlbum[]; total: number }> =>
        call('album-list', { page, size, ...(sort ? { sort } : {}) }),
    getAlbumTracks: (albumGUID: string, page = 1, size = 120): Promise<{ list: FnosTrack[]; total: number }> =>
        call('album-tracks', { albumGUID, page, size }),
    getArtists: (page = 1, size = 200): Promise<{ list: FnosArtist[]; total: number }> =>
        call('artist-list', { page, size }),
    getArtistTracks: (artistGUID: string, page = 1, size = 120): Promise<{ list: FnosTrack[]; total: number }> =>
        call('artist-tracks', { artistGUID, page, size }),
    /** 歌手名下的专辑（`/album/artist-detail/list`）：直接分页读，不必从歌里反推。 */
    getArtistAlbums: (artistGUID: string, page = 1, size = 200): Promise<{ list: FnosAlbum[]; total: number }> =>
        call('artist-albums', { artistGUID, page, size }),
    getPlaylists: (page = 1, size = 50): Promise<{ list: FnosPlaylist[]; total: number }> =>
        call('playlist-list', { page, size }),
    getPlaylistTracks: (playlistGUID: string, page = 1, size = 300): Promise<{ list: FnosTrack[]; total: number }> =>
        call('playlist-tracks', { playlistGUID, page, size }),
    /** 风格列表（`/genre/list`）：每项带 guid 与曲目数。 */
    getGenres: (page = 1, size = 200): Promise<{ list: FnosGenre[]; total: number }> =>
        call('genre-list', { page, size }),
    /** 某个风格下的曲目（`/track/genre-detail/list`，同一份 track 形态）。 */
    getGenreTracks: (genreGUID: string, page = 1, size = 120): Promise<{ list: FnosTrack[]; total: number }> =>
        call('genre-tracks', { genreGUID, page, size }),
    getFavorites: (page = 1, size = 300): Promise<{ list: FnosTrack[]; total: number }> =>
        call('favorite-list', { page, size }),
    /** 收藏 / 取消收藏（NAS 侧的「喜爱」，与面板红心同源）。 */
    setFavorite: async (trackGUID: string, favorite: boolean): Promise<boolean> => {
        try {
            await call(favorite ? 'favorite-create' : 'favorite-delete', { trackGUID });
            // 收藏已在 NAS 上变更：广播给另一套接入（fnmusic）与首页资源，两处实时体现。
            notifyFnosDataChanged('favorite');
            return true;
        } catch {
            return false;
        }
    },
    /** 漫游：开始给出 current + next 两条，之后每次 roam-next 续一条。 */
    roamStart: async (): Promise<FnosRoamPair | null> => {
        try {
            return await call<FnosRoamPair>('roam-start', { deviceId: fnosDeviceId() });
        } catch {
            return null;
        }
    },
    roamNext: async (relativeRoamId: string): Promise<FnosRoamPair | null> => {
        try {
            return await call<FnosRoamPair>('roam-next', { deviceId: fnosDeviceId(), relativeRoamId });
        } catch {
            return null;
        }
    },
    getPlayHistory: (page = 1, size = 50): Promise<{ list: FnosTrack[]; total: number }> =>
        call('play-history', { page, size }),
    searchTracks: (q: string, page = 1, size = 50): Promise<{ list: FnosTrack[]; total: number }> =>
        call('search-track', { q, page, size }),
    searchAlbums: (q: string, page = 1, size = 50): Promise<{ list: FnosAlbum[]; total: number }> =>
        call('search-album', { q, page, size }),
    searchArtists: (q: string, page = 1, size = 50): Promise<{ list: FnosArtist[]; total: number }> =>
        call('search-artist', { q, page, size }),
    getLyrics: async (trackGUID: string): Promise<FnosLyricResponse | null> => {
        try {
            return await call<FnosLyricResponse>('lyric-list', { trackGUID });
        } catch {
            return null;
        }
    },
    /** Preferred lyric text (LRC) for a track, or null when the NAS has none. */
    getLyricText: async (trackGUID: string): Promise<string | null> => {
        const response = await fnosApi.getLyrics(trackGUID);
        if (!response) return null;
        const list = response.list || [];
        const preferred = response.preferred
            ? list.find(entry => entry.guid === response.preferred)
            : undefined;
        return preferred?.content || list[0]?.content || null;
    },
};

// --- media URLs (renderer-direct, cookie-authenticated) -------------------------------------

export const getFnosStreamUrl = (config: FnosConfig, guid: string): string =>
    `${normalizeFnosServerUrl(config.serverUrl)}/music/api/v1/track/stream?guid=${encodeURIComponent(guid)}`;

export const getFnosCoverUrl = (config: FnosConfig, coverId: string, size = 320): string =>
    `${normalizeFnosServerUrl(config.serverUrl)}/music/api/v1/static/cover?coverId=${encodeURIComponent(coverId)}&size=${size}`;

/** 拼封面 / 流地址用的连接信息：自有配置优先，没有时用借用来的 fnmusic 登录。 */
export const fnosMediaConfig = (): FnosConfig | null => readConfig() ?? borrowedSession;
