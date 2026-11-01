import { beforeEach, describe, expect, it, vi } from 'vitest';

// test/unit/services/autoCoverMatch.test.ts
// 封面自动匹配：标题必须命中、歌手或专辑至少命中一个、分数过线；宁可没有封面，也不要给错图。

vi.mock('@/services/onlineMusic/omni', () => ({
    omni: { searchProviderSongs: vi.fn() },
}));

import { omni } from '@/services/onlineMusic/omni';
import { autoMatchCover, pickCoverCandidate } from '@/services/autoCoverMatch';
import type { SongResult } from '@/types';

const song = (name: string, artist: string, album: string, coverUrl?: string, durationMs = 207_146): SongResult => ({
    id: name,
    name,
    artists: [{ id: 'a1', name: artist }],
    album: { id: 'al1', name: album, ...(coverUrl ? { coverUrl } : {}) },
    durationMs,
} as SongResult);

const target = { title: 'Melody (Original mix)', artist: 'As h', album: 'Melody (Original Mix)', durationMs: 207_146 };

describe('auto cover match', () => {
    beforeEach(() => {
        vi.mocked(omni.searchProviderSongs).mockReset();
    });

    it('picks the candidate that matches the title and the artist', () => {
        const picked = pickCoverCandidate([
            song('Melody (Original mix)', 'As h', 'Melody (Original Mix)'),
            song('Melody', 'Someone Else', 'Other Album'),
        ], target);

        expect(picked?.name).toBe('Melody (Original mix)');
    });

    it('refuses a candidate whose title does not match', () => {
        const picked = pickCoverCandidate([
            song('Kalinka', 'Finger & Kadel', 'Kalinka'),
        ], target);

        expect(picked).toBeNull();
    });

    it('accepts a title+artist match even when the online album name differs', () => {
        // 网易云/QQ 常把同一首歌放在不同的专辑名里，按 75 分卡会让这类歌永远匹配不到封面。
        const picked = pickCoverCandidate([
            song('Melody (Original mix)', 'As h', 'Melody - Single'),
        ], target);

        expect(picked?.name).toBe('Melody (Original mix)');
    });

    it('refuses a same-title song by another artist', () => {
        const picked = pickCoverCandidate([
            song('Melody (Original mix)', 'Someone Else', 'Melody - Single'),
        ], target);

        expect(picked).toBeNull();
    });

    it('returns an https cover from the first provider that finds the song', async () => {
        const search = vi.mocked(omni.searchProviderSongs);
        search.mockResolvedValueOnce({
            items: [song('Melody (Original mix)', 'As h', 'Melody (Original Mix)', 'http://p1.music.126.net/cover.jpg')],
        } as never);

        const result = await autoMatchCover(target);

        expect(result?.coverUrl).toBe('https://p1.music.126.net/cover.jpg');
        expect(result?.providerId).toBe('netease');
    });

    it('falls through to the next provider when the first finds nothing', async () => {
        const search = vi.mocked(omni.searchProviderSongs);
        search.mockResolvedValueOnce({ items: [] } as never);
        search.mockResolvedValueOnce({
            items: [song('Melody (Original mix)', 'As h', 'Melody (Original Mix)', 'https://cover.qq.com/x.jpg')],
        } as never);

        const result = await autoMatchCover(target);

        expect(result?.coverUrl).toBe('https://cover.qq.com/x.jpg');
        expect(result?.providerId).toBe('qq');
        expect(search).toHaveBeenCalledTimes(2);
    });

    it('stays quiet when the search throws', async () => {
        vi.mocked(omni.searchProviderSongs).mockRejectedValue(new Error('offline'));

        await expect(autoMatchCover(target)).resolves.toBeNull();
    });

    it('does nothing without a title', async () => {
        const result = await autoMatchCover({ title: '  ', artist: 'As h' });

        expect(result).toBeNull();
        expect(omni.searchProviderSongs).not.toHaveBeenCalled();
    });
});
