import { describe, expect, it, vi } from 'vitest';
import type { TFunction } from 'i18next';
import {
    EMPTY_FNOS_HOME_DATA,
    FNOS_ALL_TRACKS_GENRE_ID,
    FNOS_FAVORITES_PLAYLIST_ID,
    FNOS_HOME_SECTIONS,
    buildFnosAllTracksCard,
    buildFnosGenreCards,
    buildFnosSectionCards,
    fnosSectionEmptyFallback,
    fnosSectionEmptyKey,
    fnosSectionLabelKey,
    fnosTrackOfCard,
    isFnosTrackCard,
    isNoiseFnosGenre,
    resolveFnosCollectionType,
} from '@/library/core/home/fnos/fnosHomeModel';

// test/unit/library/core/fnosGenres.test.ts
// 飞牛「风格」页的模型：空名与零曲目的占位不进卡片，其余照 NAS 原样显示（包括抓轨工具写的域名标签），
// 第一张是「全部歌曲」——风格没收录的歌只在这里，它也是「不选风格」的入口；打开卡片时交给集合的类型按 id 分流。

import { FNOS_GENRE_PAGE_SIZE, FNOS_TRACK_PAGE_SIZE, loadAllFnosGenres, loadAllFnosTracks } from '@/library/core/home/fnos/fnosHomeLibrary.service';

const t = ((key: string) => `t:${key}`) as unknown as TFunction;
const coverUrl = (coverId: string | null | undefined) => (coverId ? `cover:${coverId}` : undefined);

describe('fnOS genre cards', () => {
    it('drops empty names and empty genres but keeps every real tag, however odd it looks', () => {
        expect(isNoiseFnosGenre({ guid: 'a', name: 'pop', trackCount: 160 })).toBe(false);
        expect(isNoiseFnosGenre({ guid: 'b', name: '一般中国流行合集', trackCount: 14 })).toBe(false);
        // 抓轨工具写进标签的域名也是真实存在的风格，与 NAS 自家风格页同一口径，不过滤。
        expect(isNoiseFnosGenre({ guid: 'c', name: 'CNHiFi.COM', trackCount: 1 })).toBe(false);
        expect(isNoiseFnosGenre({ guid: 'd', name: 'www.example.net', trackCount: 9 })).toBe(false);
        expect(isNoiseFnosGenre({ guid: 'e', name: '   ', trackCount: 9 })).toBe(true);
        expect(isNoiseFnosGenre({ guid: 'f', name: 'Blues', trackCount: 0 })).toBe(true);
    });

    it('sorts the genres by track count and leaves "all songs" out of the genre wall', () => {
        const cards = buildFnosGenreCards({
            genres: [
                { guid: 'g-blues', name: 'Blues', trackCount: 144 },
                { guid: 'g-noise', name: 'CNHiFi.COM', trackCount: 2 },
                { guid: 'g-pop', name: 'pop', trackCount: 160, coverId: 'cover-1' },
            ],
        }, { t, coverUrl });

        expect(cards.map(card => card.id)).toEqual(['g-pop', 'g-blues', 'g-noise']);
        expect(cards[0]).toMatchObject({ name: 'pop', trackCount: 160, coverUrl: 'cover:cover-1', badgeLabel: 't:fnos.genres', description: '' });
    });

    it('lays the whole library out as one card per song in its own section', () => {
        const cards = buildFnosSectionCards('all', {
            ...EMPTY_FNOS_HOME_DATA,
            totalTracks: 2,
            tracks: [
                { guid: 't1', title: '晴天', coverId: 'c1', album: { guid: 'a1', name: '叶惠美' }, artists: [{ guid: 'ar1', name: '周杰伦' }] },
                { guid: 't2', title: 'Blues Walk', album: { guid: 'a2', name: 'Blues' }, artists: [{ name: 'Lou Donaldson' }, { name: 'Guest' }] },
            ],
        }, { t, coverUrl });

        expect(cards).toEqual([
            expect.objectContaining({
                id: 't1',
                name: '晴天',
                type: 'song',
                description: '周杰伦',
                summary: '叶惠美',
                coverUrl: 'cover:c1',
            }),
            expect.objectContaining({
                id: 't2',
                name: 'Blues Walk',
                type: 'song',
                description: 'Lou Donaldson / Guest',
                summary: 'Blues',
            }),
        ]);
        // 单曲卡自己就是一首歌：不带曲目数（徽标不会落成「歌曲 · 1」），原始 track 挂在 raw 上供起播。
        expect(cards.every(card => card.trackCount === undefined && card.raw)).toBe(true);        expect(isFnosTrackCard(cards[0])).toBe(true);
        expect(fnosTrackOfCard(cards[0])?.guid).toBe('t1');
        // section 里没有「全部歌曲」：它是工具格/动作区的直达按钮，不占页签。
        expect(FNOS_HOME_SECTIONS.map(section => section.key)).toEqual(['albums', 'recently-played', 'playlists', 'artists', 'genres']);
    });

    it('paints one album poster for every song of an album the NAS has no cover for', () => {
        const cards = buildFnosSectionCards('all', {
            ...EMPTY_FNOS_HOME_DATA,
            tracks: [
                { guid: 't1', title: '第一首', album: { guid: 'a1', name: '无封面专辑' }, artists: [{ name: '某歌手' }] },
                { guid: 't2', title: '第二首', album: { guid: 'a1', name: '无封面专辑' }, artists: [{ name: '某歌手' }] },
            ],
        }, { t, coverUrl });

        expect(String(cards[0].coverUrl).startsWith('data:image/svg+xml')).toBe(true);
        // 同一张专辑的两首歌共用一张海报（网格里不会出现两张颜色不同的「同专辑」图）。
        expect(cards[0].coverUrl).toBe(cards[1].coverUrl);
    });

    it('keeps the "all songs" collection card for the flatten action, out of the wall', () => {
        const card = buildFnosAllTracksCard({ ...EMPTY_FNOS_HOME_DATA, totalTracks: 1831 }, { t });
        expect(card).toMatchObject({
            id: FNOS_ALL_TRACKS_GENRE_ID,
            name: 't:fnos.allTracks',
            trackCount: 1831,
            type: 'genre',
            isVirtual: true,
            description: 't:fnos.allTracksDesc',
        });
        // 它不在任何 section 的卡片里：只有「再点一次页签 → 平铺」时才用它。
        const allCards = buildFnosSectionCards('all', { ...EMPTY_FNOS_HOME_DATA, totalTracks: 1831 }, { t, coverUrl });
        expect(allCards.some(entry => entry.id === FNOS_ALL_TRACKS_GENRE_ID)).toBe(false);
    });

    it('resolves the collection type from the section and the card id', () => {
        expect(resolveFnosCollectionType('all', FNOS_ALL_TRACKS_GENRE_ID)).toBe('all-tracks');
        expect(resolveFnosCollectionType('genres', FNOS_ALL_TRACKS_GENRE_ID)).toBe('all-tracks');
        expect(resolveFnosCollectionType('genres', 'g-pop')).toBe('genre');
        expect(resolveFnosCollectionType('playlists', FNOS_FAVORITES_PLAYLIST_ID)).toBe('favorites');
        expect(resolveFnosCollectionType('playlists', 'p1')).toBe('playlist');
        expect(resolveFnosCollectionType('artists', 'a1')).toBe('artist');
        expect(resolveFnosCollectionType('albums', 'al1')).toBe('album');
    });

    it('has an empty-state text and a fallback for the genres section', () => {
        expect(fnosSectionEmptyKey('genres')).toBe('fnos.noGenresFound');
        expect(fnosSectionEmptyFallback('genres')).toBe('No genres found');
    });
});

describe('fnOS genre loading', () => {
    const genre = (guid: string) => ({ guid, name: guid, trackCount: 1 });

    it('reads every page: a full page means there may be more, a short one ends the walk', async () => {
        const full = Array.from({ length: FNOS_GENRE_PAGE_SIZE }, (_, index) => genre(`g${index}`));
        const getGenres = vi.fn(async (size: number, offset: number) => ({
            list: offset === 0 ? full : [genre('tail')],
        }));

        const genres = await loadAllFnosGenres({ getGenres });

        expect(getGenres).toHaveBeenCalledTimes(2);
        expect(getGenres.mock.calls[0]).toEqual([FNOS_GENRE_PAGE_SIZE, 0]);
        expect(getGenres.mock.calls[1]).toEqual([FNOS_GENRE_PAGE_SIZE, FNOS_GENRE_PAGE_SIZE]);
        expect(genres).toHaveLength(FNOS_GENRE_PAGE_SIZE + 1);
    });

    it('stops after one page when the NAS already lists everything', async () => {
        const getGenres = vi.fn(async () => ({ list: [genre('pop'), genre('Blues')] }));
        await loadAllFnosGenres({ getGenres });
        expect(getGenres).toHaveBeenCalledTimes(1);
    });
});

describe('fnOS all-tracks loading', () => {
    const track = (guid: string) => ({ guid, title: guid });

    it('reads every page and de-duplicates what a page repeats', async () => {
        const full = Array.from({ length: FNOS_TRACK_PAGE_SIZE }, (_, index) => track(`t${index}`));
        const getTracks = vi.fn(async (page: number) => (
            // 第二页重复了第一页的最后一首，第三页只有两首：总数按去重后的算。
            page === 1 ? { list: full, total: FNOS_TRACK_PAGE_SIZE + 3 } : page === 2 ? { list: [full[full.length - 1], track('x'), track('y')], total: FNOS_TRACK_PAGE_SIZE + 3 } : { list: [track('z')], total: FNOS_TRACK_PAGE_SIZE + 3 }
        ));

        const tracks = await loadAllFnosTracks({ getTracks });

        expect(getTracks).toHaveBeenCalledTimes(3);
        expect(tracks).toHaveLength(FNOS_TRACK_PAGE_SIZE + 3);
        expect(new Set(tracks.map(entry => entry.guid)).size).toBe(tracks.length);
    });

    it('stops on a short page when the NAS gives no total', async () => {
        const getTracks = vi.fn(async () => ({ list: [track('a'), track('b')] }));
        const tracks = await loadAllFnosTracks({ getTracks });
        expect(getTracks).toHaveBeenCalledTimes(1);
        expect(tracks.map(entry => entry.guid)).toEqual(['a', 'b']);
    });
});
