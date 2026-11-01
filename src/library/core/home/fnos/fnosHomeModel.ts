import type { TFunction } from 'i18next';
import type { FnosAlbum, FnosArtist, FnosGenre, FnosPlaylist, FnosTrack } from '../../../../types/fnos';
import type { LibraryHomeCard, LibraryHomeListAction, LibraryFnosHomeData } from '../homeModel.contract';
import { createCoverPlaceholder, pickRandomSongCoverUrl } from '../../../../utils/coverPlaceholders';

// src/library/core/home/fnos/fnosHomeModel.ts
// 飞牛音乐 (fnOS) 页签的模型，照 Navidrome 页签的形状：四个 section、各 section 的卡片（歌单里含一个虚拟
// 「收藏」）、打开卡片时的集合类型、刷新动作。封面 URL 由调用方注入（fnosApi 的 getFnosCoverUrl 绑好配置）；
// NAS 的封面接口只认 cookie（桥在登录时写进会话），URL 本身不带鉴权参数。

export type FnosHomeSection = 'albums' | 'recently-played' | 'playlists' | 'artists' | 'genres';

export const FNOS_FAVORITES_PLAYLIST_ID = '__fnos_favorites__';
/** 风格页里的「全部歌曲」卡：不按风格筛选（风格没收录的歌只能从这里进）。 */
export const FNOS_ALL_TRACKS_GENRE_ID = '__fnos_all_tracks__';

/** section 的顺序与文案 key（专辑、歌单、艺术家复用 Navidrome 的通用段落文案，风格用飞牛自己的）。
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
        case 'playlists': return 'navidrome.noPlaylistsFound';
        case 'artists': return 'navidrome.noArtistsFound';
        case 'genres': return 'fnos.noGenresFound';
        default: return 'navidrome.noAlbumsFound';
    }
};

/** 空列表文案缺失时的兜底（与 emptyKey 配套）。 */
export const fnosSectionEmptyFallback = (section: FnosHomeSection): string => {
    switch (section) {
        case 'playlists': return 'No playlists found';
        case 'artists': return 'No artists found';
        case 'genres': return 'No genres found';
        default: return 'No albums found';
    }
};

/** 飞牛封面 id → URL（getFnosCoverUrl 绑好当前配置）。 */
export type FnosCoverUrl = (coverId: string | null | undefined, size?: number) => string | undefined;

const coverFor = (coverId: string | null | undefined, name: string, kind: 'playlist' | 'artist', coverUrl: FnosCoverUrl): string | undefined => (
    coverId ? coverUrl(coverId, 600) : createCoverPlaceholder(name, kind)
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
        coverUrl: coverFor(album.coverId, album.name || 'Album', 'playlist', coverUrl),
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
            coverUrl: favoritesCover || createCoverPlaceholder(favoritesLabel, 'playlist'),
            description: favoritesLabel,
            trackCount: data.favoriteTracks.length,
            type: 'playlist',
            isVirtual: true,
        },
        ...data.playlists.map(playlist => ({
            id: playlist.guid,
            name: playlist.name || 'Playlist',
            coverUrl: coverFor(playlist.coverId, playlist.name || 'Playlist', 'playlist', coverUrl),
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
    coverUrl: coverFor(artist.coverId, artist.name || 'Artist', 'artist', coverUrl),
    description: t('navidrome.artists'),
    trackCount: artist.trackCount,
}));

/**
 * 抓轨工具写进文件标签的杂项也算一个「风格」（`CNHiFi.COM`、`www.xxx.com`）：这类条目不给卡片。
 * 名字为空、一首歌都没有的同样略过。被略过的歌仍在「全部歌曲」里。
 */
const FNOS_GENRE_NOISE = /(^|\.)(com|net|org|cn|cc|me|info|tv|xyz)$|www\./i;

export const isNoiseFnosGenre = (genre: FnosGenre): boolean => {
    const name = String(genre.name || '').trim();
    if (!name) return true;
    if ((genre.trackCount ?? 0) <= 0) return true;
    return FNOS_GENRE_NOISE.test(name);
};

/**
 * 风格卡：第一张是「全部歌曲」——不按风格筛选，风格没收录的歌只在这里；它也是「从全部歌曲漫游」的入口
 * （NAS 的漫游接口本来就对整个曲库生效）。其余风格按曲目数从多到少。
 */
export const buildFnosGenreCards = (
    data: Pick<LibraryFnosHomeData, 'genres' | 'totalTracks'>,
    { t, coverUrl }: { t: TFunction; coverUrl: FnosCoverUrl },
): LibraryHomeCard[] => {
    const allLabel = t('fnos.allTracks') || '全部歌曲';
    const genres = [...data.genres]
        .filter(genre => !isNoiseFnosGenre(genre))
        .sort((left, right) => (right.trackCount ?? 0) - (left.trackCount ?? 0));
    return [
        {
            id: FNOS_ALL_TRACKS_GENRE_ID,
            name: allLabel,
            coverUrl: createCoverPlaceholder(allLabel, 'playlist'),
            description: t('fnos.allTracksDesc') || '不按风格筛选，整个曲库',
            trackCount: data.totalTracks,
            type: 'genre',
            isVirtual: true,
        },
        ...genres.map(genre => ({
            id: genre.guid,
            name: genre.name || 'Genre',
            coverUrl: coverFor(genre.coverId, genre.name || 'Genre', 'playlist', coverUrl),
            description: t('fnos.genres') || 'Genres',
            trackCount: genre.trackCount,
            type: 'genre',
        })),
    ];
};

/** 某个 section 的卡片。 */
export const buildFnosSectionCards = (
    section: FnosHomeSection,
    data: LibraryFnosHomeData,
    deps: { t: TFunction; coverUrl: FnosCoverUrl },
): LibraryHomeCard[] => {
    switch (section) {
        case 'albums': return buildFnosAlbumCards(data.albums, deps.coverUrl);
        case 'recently-played': return buildFnosAlbumCards(data.recentlyPlayedAlbums, deps.coverUrl);
        case 'playlists': return buildFnosPlaylistCards(data, deps);
        case 'artists': return buildFnosArtistCards(data.artists, deps);
        case 'genres': return buildFnosGenreCards(data, deps);
    }
    return [];
};

/** 打开卡片时的集合类型：专辑 section 是 album，歌手是 artist，虚拟收藏是 favorites，风格页里第一张是全部歌曲。 */
export const resolveFnosCollectionType = (
    section: FnosHomeSection,
    cardId: string | number,
): 'album' | 'artist' | 'favorites' | 'playlist' | 'genre' | 'all-tracks' => {
    if (section === 'albums' || section === 'recently-played') return 'album';
    if (section === 'artists') return 'artist';
    if (section === 'genres') return cardId === FNOS_ALL_TRACKS_GENRE_ID ? 'all-tracks' : 'genre';
    if (cardId === FNOS_FAVORITES_PLAYLIST_ID) return 'favorites';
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
    totalTracks: 0,
}) as LibraryFnosHomeData;
