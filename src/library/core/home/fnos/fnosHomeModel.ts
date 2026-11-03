import type { TFunction } from 'i18next';
import type { FnosAlbum, FnosArtist, FnosGenre, FnosPlaylist, FnosTrack } from '../../../../types/fnos';
import type { LibraryHomeCard, LibraryHomeListAction, LibraryFnosHomeData } from '../homeModel.contract';
import { createAlbumPoster, createGenrePoster, pickRandomSongCoverUrl } from '../../../../utils/coverPlaceholders';

// src/library/core/home/fnos/fnosHomeModel.ts
// 飞牛音乐 (fnOS) 页签的模型，照 Navidrome 页签的形状：四个 section、各 section 的卡片（歌单里含一个虚拟
// 「收藏」）、打开卡片时的集合类型、刷新动作。封面 URL 由调用方注入（fnosApi 的 getFnosCoverUrl 绑好配置）；
// NAS 的封面接口只认 cookie（桥在登录时写进会话），URL 本身不带鉴权参数。

export type FnosHomeSection = 'all' | 'albums' | 'recently-played' | 'playlists' | 'artists' | 'genres';

export const FNOS_FAVORITES_PLAYLIST_ID = '__fnos_favorites__';
/** 曲库「全部歌曲」卡（首页的 section，不再是风格页的第一张）。 */
export const FNOS_ALL_TRACKS_GENRE_ID = '__fnos_all_tracks__';

/** section 的顺序与文案 key（「全部歌曲」排第一，专辑、歌单、艺术家复用 Navidrome 的通用段落文案，风格用飞牛自己的）。
 *  fallback 给没有这两块文案的语言（vi/in）兜底，免得页签显示成 i18n key。 */
export const FNOS_HOME_SECTIONS: readonly { key: FnosHomeSection; labelKey: string; fallback: string }[] = [
    { key: 'albums', labelKey: 'navidrome.albums', fallback: 'Albums' },
    { key: 'recently-played', labelKey: 'navidrome.recents', fallback: 'Recently played' },
    { key: 'playlists', labelKey: 'home.playlists', fallback: 'Playlists' },
    { key: 'artists', labelKey: 'navidrome.artists', fallback: 'Artists' },
    { key: 'genres', labelKey: 'fnos.genres', fallback: 'Genres' },
];

export const DEFAULT_FNOS_HOME_SECTION: FnosHomeSection = 'albums';

export const isFnosHomeSection = (value: unknown): value is FnosHomeSection => (
    FNOS_HOME_SECTIONS.some(section => section.key === value)
);

export const fnosSectionLabelKey = (section: FnosHomeSection): string => (
    FNOS_HOME_SECTIONS.find(entry => entry.key === section)?.labelKey ?? 'navidrome.albums'
);

/** 文案缺失时的兜底（与 labelKey 配套）。 */
export const fnosSectionFallbackLabel = (section: FnosHomeSection): string => (
    FNOS_HOME_SECTIONS.find(entry => entry.key === section)?.fallback ?? 'Albums'
);

/** 列表为空时的文案 key。 */
export const fnosSectionEmptyKey = (section: FnosHomeSection): string => {
    switch (section) {
        case 'all': return 'navidrome.noSongsFound';
        case 'playlists': return 'navidrome.noPlaylistsFound';
        case 'artists': return 'navidrome.noArtistsFound';
        case 'genres': return 'fnos.noGenresFound';
        default: return 'navidrome.noAlbumsFound';
    }
};

/** 空列表文案缺失时的兜底（与 emptyKey 配套）。 */
export const fnosSectionEmptyFallback = (section: FnosHomeSection): string => {
    switch (section) {
        case 'all': return 'No songs found';
        case 'playlists': return 'No playlists found';
        case 'artists': return 'No artists found';
        case 'genres': return 'No genres found';
        default: return 'No albums found';
    }
};

/** 飞牛封面 id → URL（getFnosCoverUrl 绑好当前配置）。 */
export type FnosCoverUrl = (coverId: string | null | undefined, size?: number) => string | undefined;

/** 有 NAS 封面用封面；没有就画一张深色海报（专辑名 + 歌手）。浅色粉彩占位在深色墙上很扎眼，
 *  而且同一张专辑的每首歌都要拿到同一张图——海报按名字取色相，不含随机。 */
const coverFor = (coverId: string | null | undefined, name: string, coverUrl: FnosCoverUrl, subtitle?: string, matchedCover?: string): string => (
    coverUrl(coverId, 600) || matchedCover || createAlbumPoster(name, subtitle)
);

const albumArtistNames = (album: FnosAlbum): string => {
    const names = (album.artists && album.artists.length ? album.artists : album.artist ? [album.artist] : [])
        .map(artist => artist.name).filter(Boolean);
    return names.join(' / ');
};

/** 专辑卡（全部专辑、最近播放共用）。 */
export const buildFnosAlbumCards = (albums: readonly FnosAlbum[], coverUrl: FnosCoverUrl): LibraryHomeCard[] => (
    albums.map(album => ({
        id: album.guid,
        name: album.name || 'Album',
        coverUrl: coverFor(album.coverId, album.name || 'Album', coverUrl, albumArtistNames(album)),
        description: albumArtistNames(album),
        trackCount: album.trackCount,
        albumYear: typeof album.year === 'number' ? album.year : undefined,
    }))
);

/** 歌单卡：虚拟的「收藏」在前（isVirtual），然后是 NAS 上的歌单。 */
export const buildFnosPlaylistCards = (
    data: Pick<LibraryFnosHomeData, 'favoriteTracks' | 'playlists'>,
    { t, coverUrl }: { t: TFunction; coverUrl: FnosCoverUrl },
): LibraryHomeCard[] => {
    const favoritesLabel = t('navidrome.favorites') || 'Favorites';
    const favoritesCover = pickRandomSongCoverUrl(
        data.favoriteTracks.map(track => ({ coverArt: track.coverId })),
        (coverId: string) => coverUrl(coverId, 600) || '',
    );
    return [
        {
            id: FNOS_FAVORITES_PLAYLIST_ID,
            name: favoritesLabel,
            coverUrl: favoritesCover || createAlbumPoster(favoritesLabel),
            description: favoritesLabel,
            trackCount: data.favoriteTracks.length,
            type: 'playlist',
            isVirtual: true,
        },
        ...data.playlists.map(playlist => ({
            id: playlist.guid,
            name: playlist.name || 'Playlist',
            coverUrl: coverFor(playlist.coverId, playlist.name || 'Playlist', coverUrl, t('home.playlists')),
            description: t('home.playlists'),
            trackCount: playlist.trackCount,
            type: 'playlist',
        })),
    ];
};

/** 歌手卡。 */
export const buildFnosArtistCards = (
    artists: readonly FnosArtist[],
    { t, coverUrl }: { t: TFunction; coverUrl: FnosCoverUrl },
): LibraryHomeCard[] => artists.map(artist => ({
    id: artist.guid,
    name: artist.name || 'Artist',
    coverUrl: coverFor(artist.coverId, artist.name || 'Artist', coverUrl, t('navidrome.artists')),
    description: t('navidrome.artists'),
    trackCount: artist.trackCount,
}));

/** 空名字、一首歌都没有的条目不进卡片（NAS 聚合出来的占位）。被略过的歌仍在「全部歌曲」里。
 *  名字奇怪但真实存在的风格（抓轨工具写的域名、别名等）照常显示——和飞牛自家风格页同一口径。 */
export const isNoiseFnosGenre = (genre: FnosGenre): boolean => {
    const name = String(genre.name || '').trim();
    if (!name) return true;
    return (genre.trackCount ?? 0) <= 0;
};

/** 一首歌的歌手名（多个用「 / 」连）。 */
const trackArtistNames = (track: FnosTrack): string => (
    (track.artists || []).map(artist => artist?.name).filter(Boolean).join(' / ')
);

/**
 * 「全部歌曲」section 的卡：整个曲库，一首歌一张卡（和专辑页一样横着排）。
 * 卡片带 raw（原始 track），打开时直接起播这首歌、队列是整排的歌；平铺看全部走左侧「全部歌曲」页签再点一次。
 * 自己就是一首歌，所以不带曲目数（徽标只有「歌曲」，不落成「歌曲 · 1」）。
 */
export const buildFnosTrackCards = (
    tracks: readonly FnosTrack[],
    coverUrl: FnosCoverUrl,
    matchedCoverOf?: (guid: string) => string | undefined,
): LibraryHomeCard[] => tracks.map(track => {
    const title = track.title || 'Unknown Title';
    const albumName = track.album?.name || '';
    return {
        id: track.guid,
        name: title,
        // 曲目自己的封面 → 专辑封面（飞牛上常有某一首缺 coverId 但专辑有）→ 播放时在线匹配到的
        // 真封面 → 按专辑名画的海报。
        coverUrl: coverFor(
            track.coverId || track.album?.coverId,
            albumName || title,
            coverUrl,
            trackArtistNames(track),
            matchedCoverOf?.(track.guid),
        ),
        description: trackArtistNames(track),
        summary: albumName,
        type: 'song',
        raw: track,
    };
});

/** 「全部歌曲」卡：整个曲库（不按风格筛选，风格没收录的歌只在这里）。
 *  它不再是墙上的第一张卡（section 里是歌曲本身），只在「再点一次页签 → 平铺」时作为集合的标题卡。 */
export const buildFnosAllTracksCard = (
    data: Pick<LibraryFnosHomeData, 'totalTracks'>,
    { t }: { t: TFunction },
): LibraryHomeCard => {
    const allLabel = t('fnos.allTracks') || '全部歌曲';
    return {
        id: FNOS_ALL_TRACKS_GENRE_ID,
        name: allLabel,
        coverUrl: createGenrePoster(allLabel),
        description: t('fnos.allTracksDesc') || '不按风格筛选，整个曲库',
        // 徽标与 section 同名（「全部歌曲 · 1831」），不落成「歌单 · N」。
        badgeLabel: allLabel,
        trackCount: data.totalTracks,
        type: 'genre',
        isVirtual: true,
    };
};

/** 风格卡：按曲目数从多到少（「全部歌曲」已挪到自己的 section）。 */
export const buildFnosGenreCards = (
    data: Pick<LibraryFnosHomeData, 'genres'>,
    { t, coverUrl }: { t: TFunction; coverUrl: FnosCoverUrl },
): LibraryHomeCard[] => (
    [...data.genres]
        .filter(genre => !isNoiseFnosGenre(genre))
        .sort((left, right) => (right.trackCount ?? 0) - (left.trackCount ?? 0))
        .map(genre => ({
            id: genre.guid,
            name: genre.name || 'Genre',
            // 有 NAS 封面用封面；没有就照飞牛自家风格页的样子画一张黑胶海报（浅色粉彩占位在深色墙上很扎眼）。
            coverUrl: genre.coverId ? coverUrl(genre.coverId, 600) : createGenrePoster(genre.name || 'Genre'),
            // 徽标写「风格 · N」；副标题不写（每张卡都重复「风格」是噪音）。
            badgeLabel: t('fnos.genres') || 'Genres',
            description: '',
            trackCount: genre.trackCount,
            type: 'genre',
        }))
);

/** 某个 section 的卡片。matchedCoverOf 供播放时在线匹配到的真封面（guid → URL），由 hook 层注入——
 * 这个文件是纯变换，不碰 store/service。 */
export const buildFnosSectionCards = (
    section: FnosHomeSection,
    data: LibraryFnosHomeData,
    deps: { t: TFunction; coverUrl: FnosCoverUrl; matchedCoverOf?: (guid: string) => string | undefined },
): LibraryHomeCard[] => {
    switch (section) {
        case 'all': return buildFnosTrackCards(data.tracks, deps.coverUrl, deps.matchedCoverOf);
        case 'albums': return buildFnosAlbumCards(data.albums, deps.coverUrl);
        case 'recently-played': return buildFnosAlbumCards(data.recentlyPlayedAlbums, deps.coverUrl);
        case 'playlists': return buildFnosPlaylistCards(data, deps);
        case 'artists': return buildFnosArtistCards(data.artists, deps);
        case 'genres': return buildFnosGenreCards(data, deps);
    }
    return [];
};

/** 单曲卡（「全部歌曲」section）：点了直接起播，不打开集合。 */
export const isFnosTrackCard = (card: LibraryHomeCard): boolean => card.type === 'song';

/** 单曲卡背后的原始曲目（调用方先用 isFnosTrackCard 判过）。 */
export const fnosTrackOfCard = (card: LibraryHomeCard): FnosTrack | null => (
    card.type === 'song' && card.raw ? card.raw as FnosTrack : null
);

/** 打开卡片时的集合类型。虚拟卡的两个 id 是全局唯一常量，先按 id 判——直达入口在哪个 section 都可能被点，
 * 按 section 反推会把「收藏」在风格页判成 genre（拿虚拟 guid 去查风格曲目，网关回 invalid arguments）。 */
export const resolveFnosCollectionType = (
    section: FnosHomeSection,
    cardId: string | number,
): 'album' | 'artist' | 'favorites' | 'playlist' | 'genre' | 'all-tracks' => {
    if (cardId === FNOS_ALL_TRACKS_GENRE_ID) return 'all-tracks';
    if (cardId === FNOS_FAVORITES_PLAYLIST_ID) return 'favorites';
    if (section === 'all') return 'all-tracks';
    if (section === 'albums' || section === 'recently-played') return 'album';
    if (section === 'artists') return 'artist';
    if (section === 'genres') return 'genre';
    return 'playlist';
};

/** 飞牛页签右上角的刷新（读取中禁用）。 */
export const resolveFnosHomeActions = (isLoading: boolean): LibraryHomeListAction[] => [{
    id: 'refresh',
    labelKey: 'options.audioOutputRefresh',
    fallbackLabel: 'Refresh',
    pending: isLoading,
    disabled: isLoading,
}];

export const EMPTY_FNOS_HOME_DATA: LibraryFnosHomeData = Object.freeze({
    albums: [],
    recentlyPlayedAlbums: [],
    playlists: [],
    artists: [],
    favoriteTracks: [],
    genres: [],
    tracks: [],
    totalTracks: 0,
}) as LibraryFnosHomeData;
