import type { FnosConfig } from '../../../../types/fnos';
import type { LibraryFnosHomeResource, LibraryFnosHomeSnapshot } from '../homeModel.contract';
import { EMPTY_FNOS_HOME_DATA } from './fnosHomeModel';

// src/library/core/home/fnos/fnosHomeLibrary.service.ts
// 飞牛首页概览的读取，照 navidromeHomeLibrary 的形状：专辑按页读完（每页 500，最多 20 页）、最近播放取
// play-history 里去重后的专辑、歌单、歌手与收藏的歌。每次 load 先重读连接配置，领一个 generation，旧的
// 读取晚到时丢掉。上游经注入的 deps（默认装配在 fnosHomeLibraryDeps）。
// 资源由首页宿主持有（library/app/useLibraryHomeResources），显示飞牛页签的 surface 挂载时 ensure；
// 宿主在离开飞牛页签或首页时 invalidate，下次进来重读。

export const FNOS_ALBUM_PAGE_SIZE = 500;
export const FNOS_MAX_ALBUM_PAGES = 20;
export const FNOS_RECENT_TRACK_LIMIT = 200;
export const FNOS_FAVORITE_TRACK_LIMIT = 300;
/** 风格页每页 200（与飞牛 Web 客户端一致），最多读 10 页：曲库标签再多也不会漏。 */
export const FNOS_GENRE_PAGE_SIZE = 200;
export const FNOS_MAX_GENRE_PAGES = 10;
/** 「全部歌曲」section 的曲目：每页 500，最多 20 页（和集合页的读法一致，一万首以内一次拿完）。 */
export const FNOS_TRACK_PAGE_SIZE = 500;
export const FNOS_MAX_TRACK_PAGES = 20;

export type FnosHomeLibraryDeps = {
    getConfig(): FnosConfig | null;
    getAlbums(size: number, offset: number): Promise<{ list: import('../../../../types/fnos').FnosAlbum[] }>;
    getArtistTracks(artistGUID: string): Promise<{ list: import('../../../../types/fnos').FnosTrack[] }>;
    getPlaylists(): Promise<{ list: import('../../../../types/fnos').FnosPlaylist[] }>;
    getArtists(): Promise<{ list: import('../../../../types/fnos').FnosArtist[] }>;
    getPlayHistory(size: number): Promise<{ list: import('../../../../types/fnos').FnosTrack[] }>;
    getFavorites(size: number): Promise<{ list: import('../../../../types/fnos').FnosTrack[] }>;
    /** 风格列表（`/genre/list`）：NAS 侧按曲目标签聚合，条目随新增/重新刮削变化，所以按页读完、不写死。 */
    getGenres(size: number, offset: number): Promise<{ list: import('../../../../types/fnos').FnosGenre[] }>;
    /** 曲库曲目（「全部歌曲」section 的横排卡片）。 */
    getTracks(page: number, size: number): Promise<{ list: import('../../../../types/fnos').FnosTrack[]; total?: number }>;
    /** 曲库总曲目数（平铺「全部歌曲」时的计数）。 */
    getTrackTotal(): Promise<number>;
};

/** 读完全部专辑：某一页不满一页就停；读取作废时不再请求后面的页。 */
export const loadAllFnosAlbums = async (
    deps: Pick<FnosHomeLibraryDeps, 'getAlbums'>,
    isCurrent: () => boolean = () => true,
): Promise<import('../../../../types/fnos').FnosAlbum[]> => {
    const albums: import('../../../../types/fnos').FnosAlbum[] = [];
    for (let page = 1; page <= FNOS_MAX_ALBUM_PAGES && isCurrent(); page += 1) {
        const pageData = await deps.getAlbums(FNOS_ALBUM_PAGE_SIZE, (page - 1) * FNOS_ALBUM_PAGE_SIZE);
        const list = pageData.list || [];
        albums.push(...list);
        if (list.length < FNOS_ALBUM_PAGE_SIZE) break;
    }
    return albums;
};

/** 读完全部风格：某一页不满一页就停；读取作废时不再请求后面的页。
 *  风格条目由 NAS 按曲目标签聚合出来，用户往曲库加歌 / 重新刮削后可能变多，所以不写死一份列表。 */
export const loadAllFnosGenres = async (
    deps: Pick<FnosHomeLibraryDeps, 'getGenres'>,
    isCurrent: () => boolean = () => true,
): Promise<import('../../../../types/fnos').FnosGenre[]> => {
    const genres: import('../../../../types/fnos').FnosGenre[] = [];
    for (let page = 1; page <= FNOS_MAX_GENRE_PAGES && isCurrent(); page += 1) {
        const pageData = await deps.getGenres(FNOS_GENRE_PAGE_SIZE, (page - 1) * FNOS_GENRE_PAGE_SIZE);
        const list = pageData.list || [];
        genres.push(...list);
        if (list.length < FNOS_GENRE_PAGE_SIZE) break;
    }
    return genres;
};

/** 读完全部曲目：服务端给了 total 就按 total 收口，没给就当「不满一页即结束」；
 *  一页没有新增（服务端忽略了 page 参数）也停，避免死循环。读取作废时不再请求后面的页。 */
export const loadAllFnosTracks = async (
    deps: Pick<FnosHomeLibraryDeps, 'getTracks'>,
    isCurrent: () => boolean = () => true,
): Promise<import('../../../../types/fnos').FnosTrack[]> => {
    const tracks: import('../../../../types/fnos').FnosTrack[] = [];
    const seen = new Set<string>();
    for (let page = 1; page <= FNOS_MAX_TRACK_PAGES && isCurrent(); page += 1) {
        const pageData = await deps.getTracks(page, FNOS_TRACK_PAGE_SIZE);
        const list = pageData?.list || [];
        let added = 0;
        list.forEach(track => {
            const key = track?.guid;
            if (key) {
                if (seen.has(key)) return;
                seen.add(key);
            }
            tracks.push(track);
            added += 1;
        });
        const total = typeof pageData?.total === 'number' ? pageData.total : undefined;
        if (total !== undefined ? tracks.length >= total : list.length < FNOS_TRACK_PAGE_SIZE) break;
        if (added === 0) break;
    }
    return tracks;
};

/** 最近播放的歌 → 去重后的专辑列表（保持播放顺序，最新的在前）。 */
export const resolveRecentlyPlayedAlbums = (tracks: readonly import('../../../../types/fnos').FnosTrack[]): import('../../../../types/fnos').FnosAlbum[] => {
    const albums: import('../../../../types/fnos').FnosAlbum[] = [];
    const seen = new Set<string>();
    for (const track of tracks) {
        const guid = track.album?.guid;
        if (!guid || seen.has(guid)) continue;
        seen.add(guid);
        albums.push({
            guid,
            name: track.album?.name,
            coverId: track.album?.coverId,
            year: track.album?.year,
            artists: track.artists || null,
            trackCount: undefined,
        });
    }
    return albums;
};

export const createFnosHomeLibrary = (deps: FnosHomeLibraryDeps): LibraryFnosHomeResource => {
    let snapshot: LibraryFnosHomeSnapshot = { config: deps.getConfig(), isLoading: false, data: EMPTY_FNOS_HOME_DATA };
    let generation = 0;
    /** 作废之后发起过读取（正在读或已经读完）：ensure 不再读。 */
    let requested = false;
    let inFlight: Promise<void> = Promise.resolve();
    const listeners = new Set<() => void>();

    const commit = (next: LibraryFnosHomeSnapshot) => {
        snapshot = next;
        listeners.forEach(listener => listener());
    };

    const resource: LibraryFnosHomeResource = {
        getSnapshot: () => snapshot,
        subscribe: (listener) => {
            listeners.add(listener);
            return () => {
                listeners.delete(listener);
            };
        },
        load: () => {
            requested = true;
            inFlight = load();
            return inFlight;
        },
        ensure: () => (requested ? inFlight : resource.load()),
        invalidate: () => {
            requested = false;
        },
    };

    /** 读一次概览：先重读配置，领一个 generation，作废的读取不再写入。 */
    async function load(): Promise<void> {
        const ticket = ++generation;
        const isCurrent = () => ticket === generation;
        const config = deps.getConfig();
        if (!config) {
            commit({ config: null, isLoading: false, data: EMPTY_FNOS_HOME_DATA });
            return;
        }
        commit({ ...snapshot, config, isLoading: true });
        try {
            const albums = await loadAllFnosAlbums(deps, isCurrent);
            if (!isCurrent()) return;
            const [playHistory, playlists, artists, favoriteTracks] = await Promise.all([
                deps.getPlayHistory(FNOS_RECENT_TRACK_LIMIT),
                deps.getPlaylists(),
                deps.getArtists(),
                deps.getFavorites(FNOS_FAVORITE_TRACK_LIMIT),
            ]);
            if (!isCurrent()) return;
            // 风格是较新的接口：旧版本 NAS 上读不到时不该拖垮整个概览，风格页留空即可。
            // 曲目读不到同理：section 里那一行「全部歌曲」空着，点左侧页签照样能平铺。
            const [genres, tracks, totalTracks] = await Promise.all([
                loadAllFnosGenres(deps, isCurrent).catch(() => []),
                loadAllFnosTracks(deps, isCurrent).catch(() => []),
                deps.getTrackTotal().catch(() => 0),
            ]);
            if (!isCurrent()) return;
            commit({
                config,
                isLoading: false,
                data: {
                    albums,
                    recentlyPlayedAlbums: resolveRecentlyPlayedAlbums(playHistory.list || []),
                    playlists: playlists.list || [],
                    artists: artists.list || [],
                    favoriteTracks: favoriteTracks.list || [],
                    genres,
                    tracks,
                    totalTracks: typeof totalTracks === 'number' ? totalTracks : tracks.length,
                },
            });
        } catch (error) {
            if (!isCurrent()) return;
            console.error('[LibraryHome] Failed to load the fnOS overview:', error);
            commit({ ...snapshot, isLoading: false });
        }
    }

    return resource;
};
