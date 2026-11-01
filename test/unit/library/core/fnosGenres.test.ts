import { describe, expect, it } from 'vitest';
import type { TFunction } from 'i18next';
import {
    FNOS_ALL_TRACKS_GENRE_ID,
    FNOS_FAVORITES_PLAYLIST_ID,
    buildFnosGenreCards,
    fnosSectionEmptyFallback,
    fnosSectionEmptyKey,
    isNoiseFnosGenre,
    resolveFnosCollectionType,
} from '@/library/core/home/fnos/fnosHomeModel';

// test/unit/library/core/fnosGenres.test.ts
// 飞牛「风格」页的模型：杂项标签（抓轨工具写进文件标签的域名）不进卡片，第一张是「全部歌曲」——
// 风格没收录的歌只在这里，它也是「不选风格」的入口；打开卡片时交给集合的类型按 id 分流。

const t = ((key: string) => `t:${key}`) as unknown as TFunction;
const coverUrl = (coverId: string | null | undefined) => (coverId ? `cover:${coverId}` : undefined);

describe('fnOS genre cards', () => {
    it('drops empty names, empty genres and domain-like tags written by rippers', () => {
        expect(isNoiseFnosGenre({ guid: 'a', name: 'pop', trackCount: 160 })).toBe(false);
        expect(isNoiseFnosGenre({ guid: 'b', name: '一般中国流行合集', trackCount: 14 })).toBe(false);
        expect(isNoiseFnosGenre({ guid: 'c', name: 'CNHiFi.COM', trackCount: 3 })).toBe(true);
        expect(isNoiseFnosGenre({ guid: 'd', name: 'www.example.net', trackCount: 9 })).toBe(true);
        expect(isNoiseFnosGenre({ guid: 'e', name: '   ', trackCount: 9 })).toBe(true);
        expect(isNoiseFnosGenre({ guid: 'f', name: 'Blues', trackCount: 0 })).toBe(true);
    });

    it('puts "all songs" first and sorts the genres by track count', () => {
        const cards = buildFnosGenreCards({
            genres: [
                { guid: 'g-blues', name: 'Blues', trackCount: 144 },
                { guid: 'g-noise', name: 'CNHiFi.COM', trackCount: 2 },
                { guid: 'g-pop', name: 'pop', trackCount: 160, coverId: 'cover-1' },
            ],
            totalTracks: 1831,
        }, { t, coverUrl });

        expect(cards.map(card => card.id)).toEqual([FNOS_ALL_TRACKS_GENRE_ID, 'g-pop', 'g-blues']);
        expect(cards[0]).toMatchObject({
            name: 't:fnos.allTracks',
            trackCount: 1831,
            type: 'genre',
            isVirtual: true,
            description: 't:fnos.allTracksDesc',
        });
        expect(cards[1]).toMatchObject({ name: 'pop', trackCount: 160, coverUrl: 'cover:cover-1', description: 't:fnos.genres' });
    });

    it('resolves the collection type from the section and the card id', () => {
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
