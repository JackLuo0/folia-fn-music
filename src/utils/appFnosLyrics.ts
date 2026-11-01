import type { NavidromeSong } from '../types/navidrome';
import { fnosApi } from '../services/fnosMusicService';
import { resolvePreferredNavidromeLyrics } from './appNavidromeLyrics';
import type { LyricData } from '../types';

// src/utils/appFnosLyrics.ts
//
// 飞牛（fnOS NAS）曲目的原生歌词：NAS 的 /lyric/list 按 trackGUID 返回 LRC 文本，接进与 Navidrome
// 完全相同的那条链路——写进歌曲的 cachedPlainLyrics，再由 resolvePreferredNavidromeLyrics 解析、
// 判断是否可渲染。这样歌词缓存、渲染与面板的自动化逻辑都不用另开一套。
//
// 只在歌曲自带歌词缓存时跳过请求；读不到（NAS 没有歌词 / 请求失败）时静默返回 null，让调用方
// 回落到在线歌词匹配。

/** 飞牛载体的歌曲 id 形如 `fnos-<trackGUID>`。 */
export const fnosTrackGuidOf = (song: Pick<NavidromeSong, 'navidromeData'>): string | null => {
    const id = song.navidromeData?.id;
    if (typeof id !== 'string' || !id.startsWith('fnos-')) return null;
    const guid = id.slice('fnos-'.length);
    return guid || null;
};

/** 把 NAS 上的歌词取回来写进歌曲（已有缓存时不重复请求）。 */
export const hydrateFnosLyricPayload = async (song: NavidromeSong): Promise<void> => {
    if (song.cachedPlainLyrics) return;
    const guid = fnosTrackGuidOf(song);
    if (!guid) return;
    try {
        const text = await fnosApi.getLyricText(guid);
        if (text && text.trim()) song.cachedPlainLyrics = text;
    } catch (error) {
        console.warn('[App] Failed to fetch fnOS lyrics:', error);
    }
};

/** 飞牛曲目的歌词：优先 NAS 原生，没有时返回 null（调用方再去在线匹配）。 */
export const resolveFnosLyrics = async (song: NavidromeSong): Promise<LyricData | null> => {
    await hydrateFnosLyricPayload(song);
    if (!song.cachedPlainLyrics) return null;
    return resolvePreferredNavidromeLyrics(song);
};
