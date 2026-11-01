import type { SongResult } from '../types';
import type { OmniProviderId } from '../types/onlineMusic';
import { omni } from './onlineMusic/omni';
import { getProviderSongMetadata } from './onlineMusic/songMetadata';
import { calculateMatchScoreDetails } from '../utils/lyrics/matchScore';
import { normalizeSongTitleForLyricSearch } from '../utils/lyrics/searchQuery';

// src/services/autoCoverMatch.ts
// 封面自动匹配：歌曲本身没有封面时（NAS 上没刮到图、本地文件没内嵌图），按「歌名 + 歌手」去在线平台
// 找一首同名的歌，取它的封面。
//
// 判定规则与自动匹配歌词一致（utils/lyrics/matchScore）：标题必须命中、歌手或专辑至少命中一个。
// 宁可没有封面，也不要给用户一张张冠李戴的图。

const COVER_MATCH_SEARCH_LIMIT = 10;
/**
 * 封面比歌词宽容：歌名对上、歌手对上就够。歌词错了会显示成别人的词，封面只是一张图，
 * 而网易云/QQ 对同一首歌常给出不同的专辑名，卡「专辑也要像」会让「同歌不同专辑」的曲目全部匹配不上。
 * 身份分只看歌名（权重 45）+ 歌手（权重 25），乘上时长系数前满 100，这里取 55 过线。
 */
const COVER_MATCH_MIN_IDENTITY_SCORE = 55;
const COVER_MATCH_MIN_TITLE_ONLY_SIMILARITY = 0.9;
/** 单次搜索的上限。匹配不再挡起播（见 useLibraryPlaybackController），所以可以给得宽一点。 */
const COVER_MATCH_TIMEOUT_MS = 4000;
/** 整轮匹配的总预算：多个平台 × 多轮查询，超过它就直接收手，别让后台请求挂太久。 */
const COVER_MATCH_TOTAL_BUDGET_MS = 9000;
/** 网易云的封面最全；QQ、酷狗作为没兜底。 */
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

/** 一次搜索尝试：查什么，以及用哪个歌名去跟候选比对。 */
export type CoverSearchAttempt = {
    query: string;
    target: AutoCoverTarget;
};

/**
 * 把曲线救国的查询排出来。抓轨来的曲库标题常带噪声，按「最干净优先」的顺序试：
 *
 * 1. 歌名里重复了一遍歌手（`周杰伦 - 晴天`）——歌词搜索也是先去掉这一段，这里保持一致；
 * 2. 歌手字段是空的、标题里却写着 `某人 - 歌名`：取破折号后半段，不然整串丢进搜索什么都搜不到；
 * 3. 不带歌手，只用歌名：有些老歌的歌手标签是「群星」「未知艺术家」，带上反而搜不到。
 *
 * 返回的 `target.title` 已经换成本轮用于比对的那个歌名——用带前缀的原标题去算相似度，
 * 标题分会被前缀拉到 0.4 以下，`titleMatched` 直接不过线。
 */
export const buildCoverSearchAttempts = (target: AutoCoverTarget): CoverSearchAttempt[] => {
    const rawTitle = target.title?.trim() ?? '';
    if (!rawTitle) return [];

    const artist = target.artist?.trim() ?? '';
    const primaryArtist = artist
        .split(/[,&、/]|feat\.?|ft\.?|featuring/iu)[0]
        ?.trim() ?? '';
    const strippedTitle = normalizeSongTitleForLyricSearch(rawTitle, artist).trim() || rawTitle;

    const attempts: CoverSearchAttempt[] = [];
    const add = (title: string, withArtist: string) => {
        const cleanTitle = title.trim();
        if (!cleanTitle) return;
        const query = [cleanTitle, withArtist.trim()].filter(Boolean).join(' ');
        if (!query || attempts.some(attempt => attempt.query === query)) return;
        attempts.push({ query, target: { ...target, title: cleanTitle } });
    };

    // 歌手缺失时才需要拆前缀：有歌手字段的话下面那步已经按它去掉了。拆出来的这一段更像歌名，
    // 所以排在原样标题前面——原样那串带着人名，丢进搜索常常一条都对不上。
    if (!artist) {
        const separator = rawTitle.match(/^(.{1,24}?)\s+-\s+(.+)$/u);
        if (separator?.[2]) add(separator[2], '');
    }

    add(strippedTitle, primaryArtist);
    add(strippedTitle, '');

    return attempts.slice(0, 3);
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
 * 找一张封面：按 provider 顺序搜索，每个平台依次试 `buildCoverSearchAttempts` 给出的几组查询，
 * 第一个命中就用它。
 * 任何失败（没网、平台未配置、超时）都静默返回 null——封面是锦上添花，不该让播放流程报错。
 * 失败时打 `[AutoCover]` 日志：封面拿不到时，用户能凭它看出是「搜不到」还是「分数不够」。
 */
export const autoMatchCover = async (
    target: AutoCoverTarget,
    options: { providers?: OmniProviderId[]; timeoutMs?: number; budgetMs?: number } = {},
): Promise<AutoCoverMatchResult | null> => {
    const attempts = buildCoverSearchAttempts(target);
    if (attempts.length === 0) return null;

    const providers = options.providers ?? COVER_MATCH_PROVIDERS;
    const perRequestTimeout = options.timeoutMs ?? COVER_MATCH_TIMEOUT_MS;
    const deadline = Date.now() + (options.budgetMs ?? COVER_MATCH_TOTAL_BUDGET_MS);

    for (const providerId of providers) {
        for (const attempt of attempts) {
            const remaining = deadline - Date.now();
            if (remaining < 300) {
                console.info(`[AutoCover] 超时收手，未试：${providerId}「${attempt.query}」`);
                return null;
            }

            const page = await withTimeout(
                omni.searchProviderSongs(providerId, attempt.query, { limit: COVER_MATCH_SEARCH_LIMIT, offset: 0 })
                    .catch((error) => {
                        console.info(`[AutoCover] ${providerId} 搜索失败：「${attempt.query}」`, error?.message ?? error);
                        return null;
                    }),
                Math.min(perRequestTimeout, remaining),
            );
            if (!page?.items?.length) {
                console.info(`[AutoCover] ${providerId} 无结果：「${attempt.query}」`);
                continue;
            }

            const candidate = pickCoverCandidate(page.items, attempt.target);
            if (!candidate) {
                const best = page.items
                    .map(song => ({ song, details: calculateMatchScoreDetails({ ...attempt.target, durationMs: attempt.target.durationMs ?? 0 }, song) }))
                    .sort((a, b) => b.details.score - a.details.score)[0];
                console.info(
                    `[AutoCover] ${providerId}「${attempt.query}」候选 ${page.items.length} 首，最高 ${best?.details.score ?? 0} 分未达标：`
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
    }
    console.info(`[AutoCover] 全部平台都没找到：「${target.title}」`);
    return null;
};
