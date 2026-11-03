import { describe, expect, it, vi } from 'vitest';
import {
    createAlbumPoster,
    isGeneratedCoverPlaceholder,
    createCoverPlaceholder,
    pickRandomSongCoverUrl,
    resolveNavidromeArtistCoverUrl,
} from '@/utils/coverPlaceholders';

describe('coverPlaceholders', () => {
    it('creates a light-blue svg placeholder data url', () => {
        const placeholder = createCoverPlaceholder('Artist Name', 'artist');
        const decoded = decodeURIComponent(placeholder);

        expect(placeholder.startsWith('data:image/svg+xml')).toBe(true);
        expect(decoded).toContain('<svg');
        expect(decoded).toContain('linearGradient');
        expect(decoded).toContain('stop-color="#e0f2fe"');
    });

    it('prefers artistImageUrl over coverArt for navidrome artists', () => {
        const getCoverArtUrl = vi.fn((coverArtId: string, size?: number) => `cover:${coverArtId}:${size}`);

        const resolved = resolveNavidromeArtistCoverUrl({
            artistImageUrl: 'https://img.test/artist.jpg',
            coverArt: 'artist-cover',
        }, getCoverArtUrl, 512);

        expect(resolved).toBe('https://img.test/artist.jpg');
        expect(getCoverArtUrl).not.toHaveBeenCalled();
    });

    it('falls back to coverArt when artistImageUrl is unavailable', () => {
        const getCoverArtUrl = vi.fn((coverArtId: string, size?: number) => `cover:${coverArtId}:${size}`);

        const resolved = resolveNavidromeArtistCoverUrl({
            coverArt: 'artist-cover',
        }, getCoverArtUrl, 512);

        expect(resolved).toBe('cover:artist-cover:512');
        expect(getCoverArtUrl).toHaveBeenCalledWith('artist-cover', 512);
    });

    it('samples up to three songs and returns the first hit with coverArt', () => {
        const randomSpy = vi.spyOn(Math, 'random');
        randomSpy
            .mockReturnValueOnce(0)
            .mockReturnValueOnce(0)
            .mockReturnValueOnce(0);

        const getCoverArtUrl = vi.fn((coverArtId: string, size?: number) => `cover:${coverArtId}:${size}`);
        const resolved = pickRandomSongCoverUrl([
            {},
            {},
            { coverArt: 'hit-cover' },
            { coverArt: 'unused-cover' },
        ], getCoverArtUrl, 600, 3);

        expect(resolved).toBe('cover:hit-cover:600');
        expect(getCoverArtUrl).toHaveBeenCalledTimes(1);

        randomSpy.mockRestore();
    });

    it('returns undefined when three attempts do not find any cover art', () => {
        const randomSpy = vi.spyOn(Math, 'random');
        randomSpy
            .mockReturnValueOnce(0)
            .mockReturnValueOnce(0)
            .mockReturnValueOnce(0);

        const getCoverArtUrl = vi.fn();
        const resolved = pickRandomSongCoverUrl([
            {},
            {},
            {},
            { coverArt: 'fourth-cover' },
        ], getCoverArtUrl, 600, 3);

        expect(resolved).toBeUndefined();
        expect(getCoverArtUrl).not.toHaveBeenCalled();

        randomSpy.mockRestore();
    });
});

describe('createAlbumPoster', () => {
    it('paints a dark svg poster with the album title and artist', () => {
        const poster = createAlbumPoster('无封面专辑', '某歌手');
        const decoded = decodeURIComponent(poster);

        expect(poster.startsWith('data:image/svg+xml')).toBe(true);
        expect(decoded).toContain('无封面专辑');
        expect(decoded).toContain('某歌手');
    });

    it('is stable for the same album and escapes markup characters in the title', () => {
        const first = createAlbumPoster('A&B <合集>', '歌手');
        expect(createAlbumPoster('A&B <合集>', '歌手')).toBe(first);
        // & 和 < 被 XML 转义，浏览器不会把 SVG 解析坏（标题折行可能拆行，按片段断言）。
        const decoded = decodeURIComponent(first);
        expect(decoded).toContain('A&amp;B');
        expect(decoded).toContain('&lt;');
        expect(decoded).not.toContain('A&B <');
    });

    it('clamps very long titles to four lines with an ellipsis', () => {
        const poster = createAlbumPoster('一'.repeat(40));
        const decoded = decodeURIComponent(poster);
        expect(decoded).toContain('…');
        // 省略号之外的内容不再完整出现。
        expect(decoded).not.toContain('一'.repeat(30));
    });
});

describe('generated poster marker', () => {
    it('marks generated posters so playback still tries an online cover match', () => {
        const poster = createAlbumPoster('无封面专辑', '歌手');
        expect(isGeneratedCoverPlaceholder(poster)).toBe(true);
        // 真封面（网关 URL、远程图）不能被误判成生成图。
        expect(isGeneratedCoverPlaceholder('http://192.168.31.100:1108/music/api/v1/cover/abc?size=600')).toBe(false);
        expect(isGeneratedCoverPlaceholder(undefined)).toBe(false);
        expect(isGeneratedCoverPlaceholder(null)).toBe(false);
    });
});
