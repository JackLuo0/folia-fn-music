import { beforeEach, describe, expect, it, vi } from 'vitest';

// test/unit/library/core/fnosArtistAlbums.test.ts
// 飞牛歌手的专辑清单：直读 /album/artist-detail/list 并分页读完。
// 关键回归点是「不止第一页」——早先的实现只拉 120 首歌再反推专辑，歌多的歌手会静默漏掉后面的专辑。

vi.mock('@/services/fnosMusicService', () => ({
    fnosApi: { getArtistAlbums: vi.fn() },
    getFnosCoverUrl: (_config: unknown, coverId: string) => `cover:${coverId}`,
}));

import { fnosApi } from '@/services/fnosMusicService';
import {
    FNOS_ARTIST_ALBUM_MAX_PAGES,
    FNOS_ARTIST_ALBUM_PAGE_SIZE,
    groupFnosAlbumsFromTracks,
    loadFnosArtistAlbums,
} from '@/library/core/artist/fnosArtistAlbums.service';
import type { FnosAlbum, FnosConfig } from '@/types/fnos';

const config = { serverUrl: 'http://nas', username: 'me', passwordHash: 'x', token: 't' } as FnosConfig;

const album = (guid: string, trackCount = 10): FnosAlbum => ({ guid, name: guid, coverId: `c-${guid}`, trackCount });

const mockPages = (pages: { list: FnosAlbum[]; total: number }[]) => {
    const spy = vi.mocked(fnosApi.getArtistAlbums);
    spy.mockReset();
    pages.forEach(page => spy.mockResolvedValueOnce(page));
    return spy;
};

describe('fnOS artist albums', () => {
    beforeEach(() => {
        vi.mocked(fnosApi.getArtistAlbums).mockReset();
    });

    it('reads past the first page when the artist has more albums than one page', async () => {
        const spy = mockPages([
            { list: [album('a1'), album('a2')], total: 3 },
            { list: [album('a3')], total: 3 },
        ]);

        const albums = await loadFnosArtistAlbums(config, 'artist-1');

        expect(albums.map(item => item.id)).toEqual(['a1', 'a2', 'a3']);
        expect(spy).toHaveBeenCalledTimes(2);
        expect(spy).toHaveBeenNthCalledWith(2, 'artist-1', 2, FNOS_ARTIST_ALBUM_PAGE_SIZE);
    });

    it('stops as soon as the collected count reaches total', async () => {
        const spy = mockPages([{ list: [album('a1'), album('a2')], total: 2 }]);

        await loadFnosArtistAlbums(config, 'artist-1');

        expect(spy).toHaveBeenCalledTimes(1);
    });

    it('does not spin when the server ignores the page parameter', async () => {
        const spy = mockPages([
            { list: [album('a1')], total: 99 },
            { list: [album('a1')], total: 99 },
        ]);

        const albums = await loadFnosArtistAlbums(config, 'artist-1');

        expect(albums).toHaveLength(1);
        expect(spy).toHaveBeenCalledTimes(2);
    });

    it('caps the number of pages read', async () => {
        const spy = vi.mocked(fnosApi.getArtistAlbums);
        let index = 0;
        spy.mockImplementation(async () => {
            index += 1;
            return { list: [album(`a${index}`)], total: 10_000 };
        });

        await loadFnosArtistAlbums(config, 'artist-1');

        expect(spy).toHaveBeenCalledTimes(FNOS_ARTIST_ALBUM_MAX_PAGES);
    });

    it('keeps covers and track counts from the album payload', async () => {
        mockPages([{ list: [{ guid: 'a1', name: 'Album', coverId: 'cov', trackCount: 12 }], total: 1 }]);

        const [first] = await loadFnosArtistAlbums(config, 'artist-1');

        expect(first).toMatchObject({ id: 'a1', name: 'Album', coverUrl: 'cover:cov', trackCount: 12 });
    });

    it('falls back to grouping tracks when the album endpoint is unavailable', () => {
        const albums = groupFnosAlbumsFromTracks(config, [
            { guid: 't1', coverId: 'cov-1', album: { guid: 'a1', name: 'Album 1' } },
            { guid: 't2', album: { guid: 'a1', name: 'Album 1' } },
            { guid: 't3', album: { guid: 'a2', name: 'Album 2' } },
            { guid: 't4', album: null },
        ]);

        expect(albums.map(item => [item.id, item.trackCount])).toEqual([['a1', 2], ['a2', 1]]);
        expect(albums[0].coverUrl).toBe('cover:cov-1');
    });
});
