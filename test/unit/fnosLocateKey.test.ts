// 飞牛曲目在「队列里的原始载体」与「正在播放的统一歌」两种形态下的播放键必须一致：
// 集合网格的定位（playing-song-locator）就是拿这两种形态的键互相比对的——不一致的话，
// 明明在这一页的歌会被答成「这里没有正在播放的歌」。
import { describe, expect, it } from 'vitest';
import { buildFnosQueue, buildUnifiedNavidromeSong } from '@/services/playbackAdapters';
import { getPlaybackSongKey } from '@/utils/appPlaybackGuards';
import type { FnosTrack } from '@/types/fnos';

describe('fnos playback keys', () => {
    it('a queue item and the unified song shown for it share one playback key', () => {
        const track: FnosTrack = {
            guid: 'g1',
            title: 'A Song',
            duration: 1000,
            artists: [{ guid: 'ar1', name: '歌手' }],
            album: { guid: 'al1', name: '专辑' },
        };
        const [queueItem] = buildFnosQueue([track]);
        const unified = buildUnifiedNavidromeSong(queueItem, { coverUrl: 'x' });

        expect(getPlaybackSongKey(queueItem)).toBe('navidrome:fnos-g1');
        expect(getPlaybackSongKey(unified)).toBe(getPlaybackSongKey(queueItem));
    });
});
