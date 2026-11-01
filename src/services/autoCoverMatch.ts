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
/**
 * 封面比歌词宽容：歌名对上、歌手对上就够。歌词错了会显示成别人的词，封面只是一张图，
 * 而网易云/QQ 对同一首歌常给出不同的专辑名，卡「专辑也要像」会让「同歌不同专辑」的曲目全部匹配不上。
 * 身份分只看歌名（权重 45）+ 歌手（权重 25），乘上时长系数前满 100，这里取 55 过线。
 */
const COVER_MATCH_MIN_IDENTITY_SCORE = 55;
const COVER_MATCH_MIN_TITLE_ONLY_SIMILARITY = 0.9;
const COVER_MATCH_TIMEOUT_MS = 2000;
/** 网易云的封面最全；QQ、酷狗作为没配置网易云 API 时的兜底。 */
const COVER_MATCH_PROVIDERS: OmniProviderId[] = ['netease', 'qq', 'kugou'];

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
    const hasArtist = Boolean(target.artist?.trim());
    // 有歌手就要求歌手对上（专辑名不同不算错），没有歌手标签的歌只能靠歌名高度一致来认。
    const reliable = best.details.titleMatched && (
        hasArtist
            ? best.details.artistMatched
                && best.details.titleScore + best.details.artistScore >= COVER_MATCH_MIN_IDENTITY_SCORE
            : best.details.titleSimilarity >= COVER_MATCH_MIN_TITLE_ONLY_SIMILARITY
    );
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
 * 失败时打一行 `[AutoCover]` 日志：封面拿不到时，用户能凭它看出是「搜不到」还是「分数不够」。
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
                .catch((error) => {
                    console.info(`[AutoCover] ${providerId} 搜索失败：「${query}」`, error?.message ?? error);
                    return null;
                }),
            options.timeoutMs ?? COVER_MATCH_TIMEOUT_MS,
        );
        if (!page?.items?.length) {
            console.info(`[AutoCover] ${providerId} 无结果：「${query}」`);
            continue;
        }

        const candidate = pickCoverCandidate(page.items, target);
        if (!candidate) {
            const best = page.items
                .map(song => ({ song, details: calculateMatchScoreDetails({ ...target, durationMs: target.durationMs ?? 0 }, song) }))
                .sort((a, b) => b.details.score - a.details.score)[0];
            console.info(
                `[AutoCover] ${providerId} 候选 ${page.items.length} 首，最高 ${best?.details.score ?? 0} 分未达标：`
                + `「${best?.song.name ?? ''}」title=${best?.details.titleSimilarity.toFixed(2)} artist=${best?.details.artistSimilarity.toFixed(2)}`,
            );
            continue;
        }
        const coverUrl = getProviderSongMetadata(candidate, providerId).coverUrl;
        if (!coverUrl) {
            console.info(`[AutoCover] ${providerId} 命中的歌没有封面：「${candidate.name}」`);
            continue;
        }
        console.info(`[AutoCover] ${providerId} 命中：「${candidate.name}」→ ${coverUrl}`);
        return { coverUrl: coverUrl.replace(/^http:/, 'https:'), song: candidate, providerId };
    }
    console.info(`[AutoCover] 全部平台都没找到：「${query}」`);
    return null;
};
