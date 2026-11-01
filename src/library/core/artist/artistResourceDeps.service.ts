import { omni } from '../../../services/onlineMusic/omni';
import { getNavidromeConfig, navidromeApi } from '../../../services/navidromeService';
import { getLocalCoverAssetUrl } from '../../../services/localCoverAssetUrl';
import { applyLocalSongCoverDisplay, buildLocalQueue, buildFnosQueue } from '../../../services/playbackAdapters';
import { fnosApi, fnosMediaConfig } from '../../../services/fnosMusicService';
import { groupFnosAlbumsFromTracks, loadFnosArtistAlbums } from './fnosArtistAlbums.service';
import type { ArtistResourceDeps } from './artistResource.service';

// src/library/core/artist/artistResourceDeps.service.ts
// 歌手资源的默认装配：在线经 omni，Navidrome 读 localStorage 的配置后经 navidromeApi，本地歌的封面与播放曲目
// 照原 ArtistGridView 的做法（512 的本地封面、优先在线元数据封面；buildLocalQueue 带 catalog 显示名）。
// 翻译由调用方给（宿主的绑定传 i18n 的 t，调用时读当前语言）。单测给 createArtistResource 注入假 deps，不经过这里。

/** 歌手的歌取第一页：只用于「热门歌曲」的前 10 首。 */
const FNOS_ARTIST_TRACK_PAGE_SIZE = 120;

export const createArtistResourceDeps = (t: ArtistResourceDeps['t']): ArtistResourceDeps => ({
    getArtistDetail: descriptor => omni.getArtistDetail(descriptor as Parameters<typeof omni.getArtistDetail>[0]),
    getArtistSongs: (descriptor, page) => omni.getArtistSongs(descriptor as Parameters<typeof omni.getArtistSongs>[0], page),
    getArtistAlbums: (descriptor, page) => omni.getArtistAlbums(descriptor as Parameters<typeof omni.getArtistAlbums>[0], page),
    connectNavidrome: () => {
        const config = getNavidromeConfig();
        if (!config) return null;
        return {
            getArtist: artistId => navidromeApi.getArtist(config, artistId),
            getAlbum: albumId => navidromeApi.getAlbum(config, albumId),
            coverArtUrl: coverArtId => navidromeApi.getCoverArtUrl(config, coverArtId, 600),
            toSong: song => navidromeApi.toNavidromeSong(config, song),
        };
    },
    connectFnos: () => {
        const config = fnosMediaConfig();
        if (!config) return null;
        return {
            load: async (artistId) => {
                // 专辑与歌并行取：专辑走 /album/artist-detail/list 拿全，歌只用来给「热门歌曲」找载体。
                // 专辑接口失败（旧版 NAS）时退回按歌分组——这条路径只能看到前 120 首，属于降级形态。
                const [albumList, tracksPage] = await Promise.all([
                    loadFnosArtistAlbums(config, artistId).catch(error => {
                        // 接口失败会静默降级成「按歌分组」，这条日志是区分「真的只有这些专辑」和「接口没通」的唯一线索。
                        console.warn('[ArtistResource] fnOS artist albums failed, falling back to track grouping:', error);
                        return null;
                    }),
                    fnosApi.getArtistTracks(artistId, 1, FNOS_ARTIST_TRACK_PAGE_SIZE),
                ]);
                const tracks = tracksPage.list || [];
                const albums = albumList?.length ? albumList : groupFnosAlbumsFromTracks(config, tracks);
                return {
                    topSongs: buildFnosQueue(tracks).slice(0, 10),
                    albums,
                    trackCount: tracksPage.total ?? tracks.length,
                };
            },
        };
    },
    local: {
        resolveCoverUrl: (song) => {
            const localCoverUrl = getLocalCoverAssetUrl(song.localCoverAssetId, 512);
            return (song.useOnlineCover ? (song.onlineMetadata?.coverUrl || localCoverUrl) : localCoverUrl) || undefined;
        },
        toTracks: (songs, catalog) => buildLocalQueue(songs, undefined, catalog),
        applyCover: (track, coverUrl) => applyLocalSongCoverDisplay(track, coverUrl),
    },
    t,
    wait: ms => new Promise(resolve => setTimeout(resolve, ms)),
});
