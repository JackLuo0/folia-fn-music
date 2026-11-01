import { beforeEach, describe, expect, it, vi } from 'vitest';

// test/unit/services/autoCoverMatch.test.ts
// 封面自动匹配：标题必须命中、歌手或专辑至少命中一个、分数过线；宁可没有封面，也不要给错图。

vi.mock('@/services/onlineMusic/omni', () => ({
    omni: { searchProviderSongs: vi.fn() },
}));

import { omni } from '@/services/onlineMusic/omni';
import { autoMatchCover, buildCoverSearchAttempts, pickCoverCandidate } from '@/services/autoCoverMatch';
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
        // 每个平台会依次试「带歌手」「不带歌手」两组查询，网易云两次都空才该落到 QQ。
        search.mockResolvedValueOnce({ items: [] } as never);
        search.mockResolvedValueOnce({ items: [] } as never);
        search.mockResolvedValueOnce({
            items: [song('Melody (Original mix)', 'As h', 'Melody (Original Mix)', 'https://cover.qq.com/x.jpg')],
        } as never);

        const result = await autoMatchCover(target, { providers: ['netease', 'qq'] });

        expect(result?.coverUrl).toBe('https://cover.qq.com/x.jpg');
        expect(result?.providerId).toBe('qq');
        expect(search).toHaveBeenCalledTimes(3);
    });

    it('retries with the plain title when the artist-tagged query finds nothing', async () => {
        const search = vi.mocked(omni.searchProviderSongs);
        search.mockResolvedValueOnce({ items: [] } as never);
        search.mockResolvedValueOnce({
            items: [song('Melody (Original mix)', 'As h', 'Melody (Original Mix)', 'https://p1.music.126.net/cover.jpg')],
        } as never);

        const result = await autoMatchCover(target, { providers: ['netease'] });

        expect(result?.coverUrl).toBe('https://p1.music.126.net/cover.jpg');
        expect(search).toHaveBeenNthCalledWith(1, 'netease', 'Melody (Original mix) As h', expect.anything());
        expect(search).toHaveBeenNthCalledWith(2, 'netease', 'Melody (Original mix)', expect.anything());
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

describe('the queries a cover match makes', () => {
    it('drops a "artist - title" prefix the artist field already repeats', () => {
        const attempts = buildCoverSearchAttempts({ title: '周杰伦 - 晴天', artist: '周杰伦' });

        expect(attempts[0]).toEqual({
            query: '晴天 周杰伦',
            target: expect.objectContaining({ title: '晴天' }),
        });
        expect(attempts.map(attempt => attempt.query)).toContain('晴天');
    });

    it('splits a dashed title when the artist field is empty', () => {
        // 抓轨成 "歌手 - 歌名" 却没有歌手标签：整串丢进搜索什么都搜不到，先拿后半段试。
        const attempts = buildCoverSearchAttempts({ title: 'Katherine Li - Blend In', artist: '' });

        expect(attempts[0]).toEqual({
            query: 'Blend In',
            target: expect.objectContaining({ title: 'Blend In' }),
        });
        expect(attempts.map(attempt => attempt.query)).toContain('Katherine Li - Blend In');
    });

    it('scores against the cleaned title, not the noisy one', () => {
        // 用带前缀的原标题去算相似度，标题分会被前缀压到 0.4 以下，titleMatched 直接不过线。
        const noisy = { title: 'G.E.M.邓紫棋 - Mascara 烟熏妆', artist: '' };
        const attempt = buildCoverSearchAttempts(noisy)[0];

        const picked = pickCoverCandidate([
            song('Mascara 烟熏妆', 'G.E.M.邓紫棋', '18'),
        ], attempt.target);

        expect(picked?.name).toBe('Mascara 烟熏妆');
        expect(pickCoverCandidate([song('Mascara 烟熏妆', 'G.E.M.邓紫棋', '18')], noisy)).toBeNull();
    });

    it('keeps the artist on later queries only when there is one', () => {
        const withArtist = buildCoverSearchAttempts({ title: '晴天', artist: '周杰伦' });
        const withoutArtist = buildCoverSearchAttempts({ title: '晴天', artist: '' });

        expect(withArtist.map(attempt => attempt.query)).toEqual(['晴天 周杰伦', '晴天']);
        expect(withoutArtist.map(attempt => attempt.query)).toEqual(['晴天']);
    });
});
