import type { SongResult } from '../types';
import type { OmniProviderId } from '../types/onlineMusic';
import { omni } from './onlineMusic/omni';
import { getProviderSongMetadata } from './onlineMusic/songMetadata';
import { calculateMatchScoreDetails } from '../utils/lyrics/matchScore';

// src/services/autoCoverMatch.ts
// 封面自动匹配：歌曲本身没有封面时（NAS 上没刮到图、本地文件没内嵌图），按「歌名 + 歌手」去在线平台
// 找一首同名的歌，取它的封面。
//
// 判定规则与自动匹配歌词完全一致（utils/lyrics/matchScore）：标题必须命中、歌手或专辑至少命中一个，
// 且分数到 75。宁可没有封面，也不要给用户一张张冠李戴的图。

const COVER_MATCH_SEARCH_LIMIT = 10;
const COVER_MATCH_MIN_SCORE = 75;
const COVER_MATCH_TIMEOUT_MS = 2000;
/** 默认只在网易云找：它的封面最全，且不需要额外授权。 */
const COVER_MATCH_PROVIDERS: OmniProviderId[] = ['netease', 'qq'];

export type AutoCoverTarget = {
    title: string;
    artist: string;
    album?: string;
    durationMs?: number;
};

export type AutoCoverMatchResult = {
    coverUrl: string;
    /** 用来取封面的那首在线歌（调用方可能要顺手记下歌手 / 专辑名）。 */
    song: SongResult;
    providerId: OmniProviderId;
};

/** 从候选里挑一首最像的（纯函数，单测直接喂数据）。 */
export const pickCoverCandidate = (
    candidates: readonly SongResult[],
    target: AutoCoverTarget,
): SongResult | null => {
    if (!target.title.trim() || candidates.length === 0) return null;
    const scored = candidates
        .slice(0, COVER_MATCH_SEARCH_LIMIT)
        .map(song => ({ song, details: calculateMatchScoreDetails({ ...target, durationMs: target.durationMs ?? 0 }, song) }))
        .sort((a, b) => b.details.score - a.details.score);

    const best = scored[0];
    if (!best) return null;
    const reliable = best.details.titleMatched
        && (best.details.artistMatched || best.details.albumMatched === true)
        && best.details.score >= COVER_MATCH_MIN_SCORE;
    return reliable ? best.song : null;
};

const withTimeout = async <T>(promise: Promise<T>, timeoutMs: number): Promise<T | null> => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    try {
        return await Promise.race([
            promise,
            new Promise<null>(resolve => {
                timer = setTimeout(() => resolve(null), timeoutMs);
            }),
        ]);
    } catch {
        return null;
    } finally {
        if (timer) clearTimeout(timer);
    }
};

/**
 * 找一张封面：按 provider 顺序搜索，第一个命中就用它。
 * 任何失败（没网、平台未配置、超时）都静默返回 null——封面是锦上添花，不该让播放流程报错。
 */
export const autoMatchCover = async (
    target: AutoCoverTarget,
    options: { providers?: OmniProviderId[]; timeoutMs?: number } = {},
): Promise<AutoCoverMatchResult | null> => {
    const title = target.title?.trim();
    if (!title) return null;

    const query = [title, target.artist].filter(Boolean).join(' ').trim();
    const providers = options.providers ?? COVER_MATCH_PROVIDERS;

    for (const providerId of providers) {
        const page = await withTimeout(
            omni.searchProviderSongs(providerId, query, { limit: COVER_MATCH_SEARCH_LIMIT, offset: 0 })
                .catch(() => null),
            options.timeoutMs ?? COVER_MATCH_TIMEOUT_MS,
        );
        if (!page?.items?.length) continue;

        const candidate = pickCoverCandidate(page.items, target);
        if (!candidate) continue;
        const coverUrl = getProviderSongMetadata(candidate, providerId).coverUrl;
        if (!coverUrl) continue;
        return { coverUrl: coverUrl.replace(/^http:/, 'https:'), song: candidate, providerId };
    }
    return null;
};
