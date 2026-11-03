import type { SongResult } from '../../../../types';
import type { FnosTrack } from '../../../../types/fnos';
import type { FnosGridViewCollectionDescriptor } from '../collection.contract';
import { fnosMediaConfig, fnosApi } from '../../../../services/fnosMusicService';
import { buildFnosQueue } from '../../../../services/playbackAdapters';

// src/library/core/collection/resource/fnosCollectionTracks.service.ts
// 飞牛集合的曲目：按集合类型调用对应的飞牛接口，再统一转成 Navidrome 载体形态的播放歌曲
// （buildFnosQueue；流地址指向 NAS，鉴权靠桥写进会话的 cookie）。照 navidromeCollectionTracks 的形状：
// 读不到（没连接、接口空答）时 failed=true，不抛错。

/** 当前飞牛连接的作用域：换服务器或换账号时，同 id 的集合不是同一份数据。 */
export const resolveFnosServerScope = (): string => {
    const config = fnosMediaConfig();
    return config ? `${config.serverUrl}|${config.username}` : '';
};

/** 「全部歌曲」按页读：每页 500，最多 20 页（一万首以内一次拿完，超出就先给这些）。 */
export const FNOS_ALL_TRACKS_PAGE_SIZE = 500;
export const FNOS_ALL_TRACKS_MAX_PAGES = 20;
/** 专辑 / 歌单 / 歌手用的小页：NAS 上单页上限未知，200 是个不惹眼又够用的值。 */
export const FNOS_COLLECTION_PAGE_SIZE = 200;

/**
 * 逐页读完一个 track 列表。服务端给了 total 就按 total 收口，没给就当「不满一页即结束」；
 * 一页没有新增（服务端忽略了 page 参数）也停，避免死循环。
 * 「全部歌曲」、风格、专辑、歌单、歌手都走它：只取第一页会静默少歌。
 */
const loadFnosTrackPages = async (
    fetchPage: (page: number, size: number) => Promise<{ list: FnosTrack[]; total?: number }>,
    pageSize: number = FNOS_COLLECTION_PAGE_SIZE,
): Promise<FnosTrack[]> => {
    const tracks: FnosTrack[] = [];
    const seen = new Set<string>();
    for (let page = 1; page <= FNOS_ALL_TRACKS_MAX_PAGES; page += 1) {
        const data = await fetchPage(page, pageSize);
        const list = data?.list || [];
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
        const total = typeof data?.total === 'number' ? data.total : undefined;
        if (total !== undefined ? tracks.length >= total : list.length < pageSize) break;
        if (added === 0) break;
    }
    return tracks;
}

export const resolveFnosGridViewTracks = async (
    descriptor: FnosGridViewCollectionDescriptor,
): Promise<{ tracks: SongResult[]; failed: boolean }> => {
    const config = fnosMediaConfig();
    if (!config) {
        return { tracks: [], failed: true };
    }

    try {
        // all-tracks：不按风格筛选的整个曲库（风格没收录的歌只在这里）。空库是「空」，不是读失败。
        if (descriptor.type === 'all-tracks') {
            const tracks = await loadFnosTrackPages((page, size) => fnosApi.getTracks(page, size), FNOS_ALL_TRACKS_PAGE_SIZE);
            return { tracks: buildFnosQueue(tracks), failed: false };
        }
        // genre：同一个风格也可能有几百首，同样按页读完。
        if (descriptor.type === 'genre') {
            const tracks = await loadFnosTrackPages((page, size) => fnosApi.getGenreTracks(descriptor.id, page, size), FNOS_ALL_TRACKS_PAGE_SIZE);
            return { tracks: buildFnosQueue(tracks), failed: false };
        }
        if (descriptor.type === 'album') {
            const tracks = await loadFnosTrackPages((page, size) => fnosApi.getAlbumTracks(descriptor.id, page, size));
            return { tracks: buildFnosQueue(tracks), failed: !tracks.length };
        }
        if (descriptor.type === 'playlist') {
            const tracks = await loadFnosTrackPages((page, size) => fnosApi.getPlaylistTracks(descriptor.id, page, size));
            return { tracks: buildFnosQueue(tracks), failed: !tracks.length };
        }
        if (descriptor.type === 'artist') {
            const tracks = await loadFnosTrackPages((page, size) => fnosApi.getArtistTracks(descriptor.id, page, size));
            return { tracks: buildFnosQueue(tracks), failed: !tracks.length };
        }
        // favorites：首页虚拟收藏卡片。同样按页读完（收藏多的人不止一页）；
        // 空收藏是「空」，不是读失败——真正的接口错误走下面的 catch。
        const tracks = await loadFnosTrackPages((page, size) => fnosApi.getFavorites(page, size));
        return { tracks: buildFnosQueue(tracks), failed: false };
    } catch (error) {
        console.error('[LibraryUi] Failed to load the fnOS collection tracks:', error);
        return { tracks: [], failed: true };
    }
};
