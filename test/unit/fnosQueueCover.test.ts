import { describe, expect, it, vi } from 'vitest';

// test/unit/fnosQueueCover.test.ts
// 飞牛队列的封面兜底：NAS 上没封面的专辑（实测 1845 首里 103 首、83 张专辑）在平铺网格与播放器里
// 也要有一张图，而不是空卡。网格读 album.coverUrl、播放器读 navidromeData.coverArtUrl，两处必须一致。

vi.mock('@/services/fnosMusicService', () => ({
    fnosMediaConfig: () => null,
    getFnosStreamUrl: () => '',
    getFnosCoverUrl: () => undefined,
}));

import { buildFnosQueue } from '@/services/playbackAdapters';

describe('fnOS queue covers', () => {
    it('paints an album poster when neither the track nor its album has a cover', () => {
        const [song] = buildFnosQueue([
            { guid: 't1', title: '某首歌', album: { guid: 'a1', name: '某张专辑' }, artists: [{ guid: 'ar1', name: '某歌手' }] },
        ]);

        expect(song.album?.coverUrl?.startsWith('data:image/svg+xml')).toBe(true);
        // 播放器从 navidromeData 取图，必须和网格用的 album.coverUrl 是同一张。
        expect(song.navidromeData?.coverArtUrl).toBe(song.album?.coverUrl);
    });

    it('gives every song of the same album the same poster', () => {
        const queue = buildFnosQueue([
            { guid: 't1', title: '第一首', album: { guid: 'a1', name: '同一张专辑' }, artists: [{ name: '某歌手' }] },
            { guid: 't2', title: '第二首', album: { guid: 'a1', name: '同一张专辑' }, artists: [{ name: '某歌手' }] },
            { guid: 't3', title: '另一张', album: { guid: 'a2', name: '别的专辑' }, artists: [{ name: '别人' }] },
        ]);

        expect(queue[0].album?.coverUrl).toBe(queue[1].album?.coverUrl);
        expect(queue[0].album?.coverUrl).not.toBe(queue[2].album?.coverUrl);
    });

    it('titles the poster with the album, not with the song', () => {
        // 同一张专辑的歌应该长得一样：海报标题用专辑名，歌名只出现在卡片文字上。
        const [song] = buildFnosQueue([
            { guid: 't9', title: '歌名不该出现在海报上', album: { guid: 'a9', name: '专辑名' }, artists: [] },
        ]);
        const decoded = decodeURIComponent(String(song.album?.coverUrl));
        expect(decoded).toContain('专辑名');
        expect(decoded).not.toContain('歌名不该出现在海报上');
    });
});
