// src/types/fnos.ts
// The fnOS (飞牛) music integration's shared types: the saved connection config, the bridge's
// result envelope, and the shapes of the gateway responses the service layer reads.

/** Saved connection. `passwordHash` is the sha256 hex the gateway's login expects; it doubles
 * as the silent re-login credential, so no plaintext password is ever persisted. */
export type FnosConfig = {
    /** Origin of the NAS gateway, e.g. `http://192.168.1.10:1108` (no `/music/api/v1`). */
    serverUrl: string;
    username: string;
    passwordHash: string;
    /** Token from password-login; attached as `Cookie: music-token=<token>` on every call. */
    token: string;
};

export type FnosUser = {
    guid?: string;
    name?: string;
    role?: string;
};

export type FnosLoginResult = {
    userToken: string;
    user?: FnosUser | null;
};

export type FnosBridgeResult<T = unknown> =
    | { ok: true; data: T }
    | { ok: false; error: { code: string; status?: number; apiCode?: number; message?: string } };

export type FnosTrackAlbum = {
    guid?: string;
    name?: string;
    coverId?: string;
    year?: number | string;
};

export type FnosTrackArtist = {
    guid?: string;
    name?: string;
};

export type FnosAudioSpec = {
    format?: string;
    codec?: string;
    bitrate?: number;
    sampleRate?: number;
    bitDepth?: number;
    duration?: number;
    size?: number;
};

/** A track as `/track/list` and friends return it. */
export type FnosTrack = {
    guid: string;
    title?: string;
    coverId?: string;
    year?: number | string;
    discNo?: number;
    trackNo?: number;
    isrc?: string;
    duration?: number;
    isCue?: boolean;
    createdAt?: number;
    updatedAt?: number;
    album?: FnosTrackAlbum | null;
    artists?: FnosTrackArtist[] | null;
    genres?: FnosTrackArtist[] | null;
    audioSpec?: FnosAudioSpec | null;
    isFavorite?: boolean;
};

export type FnosPageData<T> = {
    list: T[];
    total: number;
    sort?: string | null;
};

export type FnosAlbum = {
    guid: string;
    name?: string;
    coverId?: string;
    year?: number | string;
    artist?: FnosTrackArtist | null;
    artists?: FnosTrackArtist[] | null;
    trackCount?: number;
    createdAt?: number;
    updatedAt?: number;
};

export type FnosArtist = {
    guid: string;
    name?: string;
    coverId?: string;
    trackCount?: number;
};

export type FnosPlaylist = {
    guid: string;
    name?: string;
    coverId?: string;
    trackCount?: number;
    createdAt?: number;
    updatedAt?: number;
};

/** 风格（`/genre/list` 的一项）：来自曲目的 genre 标签，uid 用作 `/track/genre-detail/list` 的 genreGUID。 */
export type FnosGenre = {
    guid: string;
    name?: string;
    coverId?: string;
    trackCount?: number;
};

export type FnosLyricEntry = {
    guid?: string;
    content?: string;
    [key: string]: unknown;
};

export type FnosLyricResponse = {
    list?: FnosLyricEntry[];
    preferred?: string;
};

/** 漫游的一条：roamId 是下一次 roam-next 的游标。 */
export type FnosRoamEntry = {
    roamId: string;
    track: FnosTrack;
};

/** roam-start / roam-next 的应答：当前一条与预取的下一條。 */
export type FnosRoamPair = {
    current?: FnosRoamEntry | null;
    next?: FnosRoamEntry | null;
};
