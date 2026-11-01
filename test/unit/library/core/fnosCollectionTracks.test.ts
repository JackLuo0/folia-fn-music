import { beforeEach, describe, expect, it, vi } from 'vitest';

// test/unit/library/core/fnosCollectionTracks.test.ts
// 飞牛集合的曲目加载：专辑 / 歌单 / 歌手 / 风格都按页读完，不能只取第一页。
// 回归点是「大专辑被截断」——早先只读第一页（默认 120），第 121 首之后的歌静默丢失。

vi.mock('@/services/fnosMusicService', () => ({
    fnosMediaConfig: vi.fn(() => ({ serverUrl: 'http://nas', username: 'me', passwordHash: 'x', token: 't' })),
    fnosApi: {
        getTracks: vi.fn(),
        getGenreTracks: vi.fn(),
        getAlbumTracks: vi.fn(),
        getPlaylistTracks: vi.fn(),
        getArtistTracks: vi.fn(),
        getFavorites: vi.fn(),
    },
}));

vi.mock('@/services/playbackAdapters', () => ({
    buildFnosQueue: (tracks: unknown[]) => tracks,
}));

import { fnosApi } from '@/services/fnosMusicService';
import {
    FNOS_ALL_TRACKS_PAGE_SIZE,
    FNOS_COLLECTION_PAGE_SIZE,
    resolveFnosGridViewTracks,
} from '@/library/core/collection/resource/fnosCollectionTracks.service';
import type { FnosGridViewCollectionDescriptor } from '@/library/core/collection/collection.contract';

const albumDescriptor = { source: 'fnos', id: 'album-1', name: 'Album', type: 'album' } as FnosGridViewCollectionDescriptor;

const tracks = (from: number, count: number) =>
    Array.from({ length: count }, (_, index) => ({ guid: `t${from + index}` })) as never[];

const mockPages = (
    api: ReturnType<typeof vi.fn>,
    pages: { list: unknown[]; total?: number }[],
) => {
    api.mockReset();
    pages.forEach(page => api.mockResolvedValueOnce(page));
    return api;
};

describe('fnOS collection tracks', () => {
    beforeEach(() => {
        Object.values(fnosApi).forEach(fn => vi.mocked(fn).mockReset());
    });

    it('reads every page of a big album instead of stopping at the first', async () => {
        const api = mockPages(vi.mocked(fnosApi.getAlbumTracks) as never, [
            { list: tracks(0, FNOS_COLLECTION_PAGE_SIZE), total: FNOS_COLLECTION_PAGE_SIZE + 30 },
            { list: tracks(FNOS_COLLECTION_PAGE_SIZE, 30), total: FNOS_COLLECTION_PAGE_SIZE + 30 },
        ] as never);

        const { tracks: loaded, failed } = await resolveFnosGridViewTracks(albumDescriptor);

        expect(failed).toBe(false);
        expect(loaded).toHaveLength(FNOS_COLLECTION_PAGE_SIZE + 30);
        expect(api).toHaveBeenCalledTimes(2);
        expect(api).toHaveBeenNthCalledWith(2, 'album-1', 2, FNOS_COLLECTION_PAGE_SIZE);
    });

    it('stops as soon as total is reached', async () => {
        const api = mockPages(vi.mocked(fnosApi.getAlbumTracks) as never, [
            { list: tracks(0, 3), total: 3 },
        ] as never);

        await resolveFnosGridViewTracks(albumDescriptor);

        expect(api).toHaveBeenCalledTimes(1);
    });

    it('does not spin when the server ignores the page parameter', async () => {
        const api = mockPages(vi.mocked(fnosApi.getAlbumTracks) as never, [
            { list: tracks(0, 2), total: 99 },
            { list: tracks(0, 2), total: 99 },
        ] as never);

        const { tracks: loaded } = await resolveFnosGridViewTracks(albumDescriptor);

        expect(loaded).toHaveLength(2);
        expect(api).toHaveBeenCalledTimes(2);
    });

    it('keeps one entry per track when pages overlap', async () => {
        mockPages(vi.mocked(fnosApi.getAlbumTracks) as never, [
            { list: tracks(0, 2), total: 3 },
            { list: tracks(1, 2), total: 3 },
        ] as never);

        const { tracks: loaded } = await resolveFnosGridViewTracks(albumDescriptor);

        expect((loaded as unknown as { guid: string }[]).map(track => track.guid)).toEqual(['t0', 't1', 't2']);
    });

    it('pages the genre and all-tracks collections with the larger page size', async () => {
        const genreApi = mockPages(vi.mocked(fnosApi.getGenreTracks) as never, [
            { list: tracks(0, FNOS_ALL_TRACKS_PAGE_SIZE), total: FNOS_ALL_TRACKS_PAGE_SIZE + 1 },
            { list: tracks(FNOS_ALL_TRACKS_PAGE_SIZE, 1), total: FNOS_ALL_TRACKS_PAGE_SIZE + 1 },
        ] as never);

        const { tracks: loaded } = await resolveFnosGridViewTracks({
            source: 'fnos', id: 'g-pop', name: 'pop', type: 'genre',
        } as FnosGridViewCollectionDescriptor);

        expect(loaded).toHaveLength(FNOS_ALL_TRACKS_PAGE_SIZE + 1);
        expect(genreApi).toHaveBeenNthCalledWith(1, 'g-pop', 1, FNOS_ALL_TRACKS_PAGE_SIZE);
    });

    it('reports a read failure when an album has no tracks', async () => {
        mockPages(vi.mocked(fnosApi.getAlbumTracks) as never, [{ list: [], total: 0 }] as never);

        const { tracks: loaded, failed } = await resolveFnosGridViewTracks(albumDescriptor);

        expect(loaded).toHaveLength(0);
        expect(failed).toBe(true);
    });
});
