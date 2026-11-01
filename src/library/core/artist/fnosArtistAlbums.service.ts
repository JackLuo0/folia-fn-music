// src/library/core/artist/fnosArtistAlbums.service.ts
// 飞牛歌手的专辑清单：走 `/album/artist-detail/list` 分页读完。
// 早先是「拉歌手的 120 首歌、按歌的专辑归属反推」，歌多的歌手会漏掉落在后面的专辑；这里改成直读专辑。
// 接口不可用（旧版 NAS）时仍回退到那个分组法，所以两个函数放在一起，调用方按可用性二选一。

import { fnosApi, getFnosCoverUrl } from '../../../services/fnosMusicService';
import type { FnosAlbum, FnosConfig, FnosTrack } from '../../../types/fnos';
import type { LibraryArtistAlbum } from './artist.contract';

/** 歌手专辑每页条数与页数上限：常见歌手 1~2 页读完，避免极端情况下无限翻页。 */
export const FNOS_ARTIST_ALBUM_PAGE_SIZE = 200;
export const FNOS_ARTIST_ALBUM_MAX_PAGES = 10;

const toFnosArtistAlbum = (config: FnosConfig, album: FnosAlbum): LibraryArtistAlbum => ({
    id: album.guid,
    name: album.name || '',
    coverUrl: album.coverId ? getFnosCoverUrl(config, album.coverId) : undefined,
    trackCount: album.trackCount,
});

export const loadFnosArtistAlbums = async (
    config: FnosConfig,
    artistId: string,
): Promise<LibraryArtistAlbum[]> => {
    const albums: LibraryArtistAlbum[] = [];
    const seen = new Set<string>();
    let total = Number.POSITIVE_INFINITY;
    for (let page = 1; page <= FNOS_ARTIST_ALBUM_MAX_PAGES; page += 1) {
        const data = await fnosApi.getArtistAlbums(artistId, page, FNOS_ARTIST_ALBUM_PAGE_SIZE);
        const list = data?.list || [];
        if (typeof data?.total === 'number' && data.total >= 0) total = data.total;
        if (!list.length) break;
        const before = albums.length;
        list.forEach(album => {
            if (!album?.guid || seen.has(album.guid)) return;
            seen.add(album.guid);
            albums.push(toFnosArtistAlbum(config, album));
        });
        // 按 total 收口（服务端单页上限可能小于请求值）；本页没有新增（page 被忽略）时也停，避免空转。
        if (albums.length >= total || albums.length === before) break;
    }
    return albums;
};

/** 兜底：接口不可用（旧版 NAS）时仍按歌的归属分组，只能看到拿到的那些歌，属于降级形态。 */
export const groupFnosAlbumsFromTracks = (
    config: FnosConfig,
    tracks: readonly FnosTrack[],
): LibraryArtistAlbum[] => {
    const albumMap = new Map<string, LibraryArtistAlbum>();
    tracks.forEach(track => {
        const albumId = track.album?.guid;
        if (!albumId) return;
        const existing = albumMap.get(albumId);
        if (existing) {
            albumMap.set(albumId, { ...existing, trackCount: (existing.trackCount || 0) + 1 });
            return;
        }
        albumMap.set(albumId, {
            id: albumId,
            name: track.album?.name || '',
            coverUrl: track.coverId ? getFnosCoverUrl(config, track.coverId) : undefined,
            trackCount: 1,
        });
    });
    return Array.from(albumMap.values());
};
