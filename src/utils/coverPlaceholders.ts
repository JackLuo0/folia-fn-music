type PlaceholderVariant = 'artist' | 'playlist';

const svgToDataUrl = (svg: string) => `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
const hashString = (value: string) => Array.from(value).reduce((acc, char) => acc + char.charCodeAt(0), 0);

/** 生成海报的埋点标记（encodeURIComponent 不会改动它，data URL 里原样可查）。 */
export const POSTER_MARKER = 'folia-generated-poster';

/** 这张封面是不是本地生成的兜底海报？播放器拿它判断「要不要去在线匹配真封面」：海报只是显示兜底，
 * 不算真的有封面。 */
export const isGeneratedCoverPlaceholder = (url: string | null | undefined): boolean => (
    typeof url === 'string' && url.includes(POSTER_MARKER)
);

const getDisplayText = (label: string, fallback: string) => {
    const trimmed = label.trim();
    if (!trimmed) {
        return fallback;
    }

    const words = trimmed.split(/\s+/).filter(Boolean);
    if (words.length >= 2) {
        return words
            .slice(0, 2)
            .map(word => word.charAt(0).toUpperCase())
            .join('');
    }

    return Array.from(trimmed).slice(0, 2).join('').toUpperCase();
};

export const createCoverPlaceholder = (
    label: string,
    variant: PlaceholderVariant = 'playlist'
): string => {
    const palettes: Record<PlaceholderVariant, Array<{ start: string; end: string; text: string; }>> = {
        artist: [
            { start: '#dbeafe', end: '#bfdbfe', text: '#1e3a8a' },
            { start: '#e0f2fe', end: '#bae6fd', text: '#0f3a5b' },
            { start: '#ede9fe', end: '#ddd6fe', text: '#4c1d95' },
            { start: '#fce7f3', end: '#fbcfe8', text: '#831843' },
        ],
        playlist: [
            { start: '#dcfce7', end: '#bbf7d0', text: '#166534' },
            { start: '#ecfccb', end: '#d9f99d', text: '#365314' },
            { start: '#fef3c7', end: '#fde68a', text: '#92400e' },
            { start: '#fee2e2', end: '#fecaca', text: '#991b1b' },
        ],
    };

    const symbol = getDisplayText(label, variant === 'artist' ? 'A' : 'M');
    const paletteGroup = palettes[variant];
    const paletteIndex = hashString(`${variant}:${label.trim().toLowerCase()}`) % paletteGroup.length;
    const config = paletteGroup[paletteIndex];
    const svg = `
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600">
            <!-- ${POSTER_MARKER}：标记这张图是本地生成的兜底海报，在线封面匹配把它当「没有封面」。 -->
            <defs>
                <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stop-color="${config.start}" />
                    <stop offset="100%" stop-color="${config.end}" />
                </linearGradient>
            </defs>
            <rect width="600" height="600" fill="url(#bg)" />
            <text
                x="300"
                y="320"
                text-anchor="middle"
                dominant-baseline="middle"
                font-size="148"
                font-family="ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
                font-weight="700"
                letter-spacing="8"
                fill="${config.text}"
            >${symbol}</text>
        </svg>
    `;

    return svgToDataUrl(svg);
};

/** SVG 文本转义：专辑/歌手名里可能有 `&`、`<` 这类字符，直接塞进 `<text>` 会把 SVG 破坏成裂图。 */
const escapeSvgText = (value: string) => value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/** 深色海报的标题折行与字号：短的整行放下；长的贪心装行——英文单词（含数字/撇号/连字符）不拆开，
 *  中文逐字算，每行不超过 maxPerLine 个字符。返回若干行 + 字号，供海报复用。 */
const layoutPosterTitle = (name: string, maxPerLine = 6) => {
    const chars = Array.from(name);
    if (chars.length <= 7) {
        const fontSize = chars.length <= 3 ? 76 : chars.length <= 4 ? 64 : 52;
        return { lines: [name], fontSize, lineHeight: fontSize * 1.24 };
    }
    const tokens = name.match(/[A-Za-z0-9]+(?:['’\-][A-Za-z0-9]+)*|\s+|\S/g) || [];
    const lines: string[] = [];
    let current = '';
    let currentLen = 0;
    for (const token of tokens) {
        if (/^\s+$/.test(token)) {
            if (current) {
                current += ' ';
                currentLen += 1;
            }
            continue;
        }
        const tokenLen = Array.from(token).length;
        if (currentLen > 0 && currentLen + tokenLen > maxPerLine) {
            lines.push(current.trimEnd());
            current = token;
            currentLen = tokenLen;
        } else {
            current += token;
            currentLen += tokenLen;
        }
    }
    if (current.trim()) lines.push(current.trimEnd());
    const longest = Math.max(...lines.map(line => Array.from(line).length));
    const fontSize = longest <= 3 ? 76 : longest <= 4 ? 64 : longest <= 6 ? 52 : 42;
    return { lines, fontSize, lineHeight: fontSize * 1.24 };
};

/**
 * 专辑/单曲的海报（飞牛上没封面的专辑用）：和风格海报同一套视觉——深色卡、右下角半张黑胶、左上角
 * 完整的专辑名，名字下面是歌手。曲库里同一张专辑的每首歌都得到同一张图（按名字取色相，不含随机）。
 *
 * 播放器的封面走 `album.coverUrl`、平铺网格走 `navidromeData.coverArtUrl`，两处都用这张 data URL 兜底，
 * 所以墙上、网格里、正在播放看到的是同一张海报，不会再出现「墙上有图、点进去变空」。
 */
const albumPosterCache = new Map<string, string>();

export const createAlbumPoster = (title: string, subtitle?: string): string => {
    const name = (title || '').trim() || 'Unknown Album';
    const artist = (subtitle || '').trim();
    const cacheKey = `${name}\u0000${artist}`;
    const cached = albumPosterCache.get(cacheKey);
    if (cached) return cached;

    const hue = hashString(name.toLowerCase()) % 360;
    const bgStart = `hsl(${hue}, 14%, 13%)`;
    const bgEnd = `hsl(${hue}, 17%, 21%)`;
    const labelText = `hsl(${hue}, 46%, 58%)`;
    const groove = 'hsla(0, 0%, 100%, 0.06)';
    const titleColor = 'hsla(0, 0%, 97%, 0.95)';
    const artistColor = 'hsla(0, 0%, 100%, 0.56)';
    // 最多四行：曲库里有超长的合集名（括号、版本号全写上），折出来七八行会画出画面。
    const laid = layoutPosterTitle(name);
    const lines = laid.lines.slice(0, 4);
    if (laid.lines.length > 4) {
        const last = lines[3];
        const chars = Array.from(last);
        lines[3] = (chars.length > 5 ? chars.slice(0, 5).join('') : last) + '…';
    }
    const fontSizeBase = laid.fontSize;
    // 标题块整体限高：行数多了就把字号压下来，保证画在画面里、不压到歌手小字。
    const rawLineHeight = fontSizeBase * 1.24;
    const rawBlock = lines.length * rawLineHeight;
    const scale = rawBlock > 400 ? Math.max(0.55, 400 / rawBlock) : 1;
    const fontSize = Math.max(30, Math.round(fontSizeBase * scale));
    const lineHeight = fontSize * 1.24;
    // 标题整体从 40% 的高度起排，多行时往上挪一点，让整块居中偏上。
    const blockHeight = lines.length * lineHeight;
    const startY = 300 - blockHeight / 2 + fontSize * 0.8;
    const tspans = lines
        .map((line, index) => `<tspan x="52" y="${(startY + index * lineHeight).toFixed(1)}">${escapeSvgText(line)}</tspan>`)
        .join('');
    // 歌手小字贴在标题块下面（太长就截断，副标题不参与折行）。
    const artistLabel = Array.from(artist).slice(0, 18).join('');
    const artistY = startY + (lines.length - 1) * lineHeight + fontSize * 0.95;
    const svg = `
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600">
            <!-- ${POSTER_MARKER}：标记这张图是本地生成的兜底海报，在线封面匹配把它当「没有封面」。 -->
            <defs>
                <linearGradient id="bg" x1="0%" y1="0%" x2="0%" y2="100%">
                    <stop offset="0%" stop-color="${bgStart}" />
                    <stop offset="100%" stop-color="${bgEnd}" />
                </linearGradient>
                <radialGradient id="sheen" cx="18%" cy="4%" r="90%">
                    <stop offset="0%" stop-color="hsla(0, 0%, 100%, 0.09)" />
                    <stop offset="100%" stop-color="hsla(0, 0%, 100%, 0)" />
                </radialGradient>
            </defs>
            <rect width="600" height="600" fill="url(#bg)" />
            <rect width="600" height="600" fill="url(#sheen)" />
            <g opacity="0.85">
                <circle cx="524" cy="452" r="196" fill="#0b0b0d" />
                ${[186, 168, 150, 132, 114].map(r => `<circle cx="524" cy="452" r="${r}" fill="none" stroke="${groove}" stroke-width="1.4" />`).join('')}
                <circle cx="524" cy="452" r="62" fill="${labelText}" fill-opacity="0.85" />
                <circle cx="524" cy="452" r="62" fill="none" stroke="hsla(0, 0%, 0%, 0.22)" stroke-width="2" />
                <circle cx="524" cy="452" r="7" fill="#0f0f11" />
            </g>
            <text
                text-anchor="start"
                font-size="${fontSize}"
                font-family="ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Microsoft YaHei', sans-serif"
                font-weight="700"
                fill="${titleColor}"
            >${tspans}</text>
            ${artistLabel ? `<text
                x="52"
                y="${artistY.toFixed(1)}"
                text-anchor="start"
                font-size="26"
                font-family="ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Microsoft YaHei', sans-serif"
                font-weight="500"
                fill="${artistColor}"
            >${escapeSvgText(artistLabel)}</text>` : ''}
        </svg>
    `;
    const url = svgToDataUrl(svg);
    // 一张专辑的每首歌都会问一次：按名字缓存，1831 首里缺封面的 103 首只画 83 张。
    if (albumPosterCache.size > 2000) albumPosterCache.clear();
    albumPosterCache.set(cacheKey, url);
    return url;
};

/** 风格墙的海报（fnos 风格卡没有 NAS 封面时用）：照飞牛自家风格页的样子画——深色卡、右侧露出半张黑胶
 * （唱片沟槽用几圈淡环，盘心标签的颜色按名字取色相，同名风格在墙上颜色稳定）、左上角完整的风格名。
 * 浅色粉彩的通用占位和深色墙面不搭。 */
export const createGenrePoster = (label: string): string => {
    const name = label.trim() || 'Genre';
    const hue = hashString(name.toLowerCase()) % 360;
    const bgStart = `hsl(${hue}, 16%, 15%)`;
    const bgEnd = `hsl(${hue}, 18%, 22%)`;
    const labelText = `hsl(${hue}, 52%, 62%)`;
    const groove = 'hsla(0, 0%, 100%, 0.07)';
    const title = 'hsla(0, 0%, 96%, 0.94)';
    // 名字折成每行最多 6 字（中英都按字数算），字号随最长行收；左上角起排。
    const chars = Array.from(name);
    const perLine = chars.length <= 7 ? chars.length : Math.min(6, Math.ceil(chars.length / 2));
    const lines: string[] = [];
    for (let i = 0; i < chars.length; i += perLine) lines.push(chars.slice(i, i + perLine).join(''));
    const longest = Math.max(...lines.map(line => Array.from(line).length));
    const fontSize = longest <= 3 ? 76 : longest <= 4 ? 64 : longest <= 6 ? 52 : 42;
    const lineHeight = fontSize * 1.24;
    const tspans = lines
        .map((line, index) => `<tspan x="52" y="${(132 + index * lineHeight).toFixed(1)}">${line}</tspan>`)
        .join('');
    const svg = `
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600">
            <!-- ${POSTER_MARKER}：标记这张图是本地生成的兜底海报，在线封面匹配把它当「没有封面」。 -->
            <defs>
                <linearGradient id="bg" x1="0%" y1="0%" x2="0%" y2="100%">
                    <stop offset="0%" stop-color="${bgStart}" />
                    <stop offset="100%" stop-color="${bgEnd}" />
                </linearGradient>
                <radialGradient id="sheen" cx="86%" cy="8%" r="80%">
                    <stop offset="0%" stop-color="hsla(0, 0%, 100%, 0.10)" />
                    <stop offset="100%" stop-color="hsla(0, 0%, 100%, 0)" />
                </radialGradient>
            </defs>
            <rect width="600" height="600" fill="url(#bg)" />
            <rect width="600" height="600" fill="url(#sheen)" />
            <g>
                <circle cx="512" cy="312" r="238" fill="#0c0c0e" />
                ${[226, 204, 182, 160, 138].map(r => `<circle cx="512" cy="312" r="${r}" fill="none" stroke="${groove}" stroke-width="1.6" />`).join('')}
                <circle cx="512" cy="312" r="76" fill="${labelText}" />
                <circle cx="512" cy="312" r="76" fill="none" stroke="hsla(0, 0%, 0%, 0.25)" stroke-width="2" />
                <circle cx="512" cy="312" r="9" fill="#101012" />
                <circle cx="512" cy="312" r="238" fill="none" stroke="hsla(0, 0%, 100%, 0.05)" stroke-width="2" />
            </g>
            <text
                x="52"
                text-anchor="start"
                font-size="${fontSize}"
                font-family="ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Microsoft YaHei', sans-serif"
                font-weight="700"
                fill="${title}"
            >${tspans}</text>
        </svg>
    `;
    return svgToDataUrl(svg);
};

export const resolveNavidromeArtistCoverUrl = (
    artist: { coverArt?: string; artistImageUrl?: string; },
    getCoverArtUrl: (coverArtId: string, size?: number) => string,
    size = 600
): string | undefined => {
    if (artist.artistImageUrl) {
        return artist.artistImageUrl;
    }

    if (artist.coverArt) {
        return getCoverArtUrl(artist.coverArt, size);
    }

    return undefined;
};

export const pickRandomSongCoverUrl = (
    songs: Array<{ coverArt?: string; }>,
    getCoverArtUrl: (coverArtId: string, size?: number) => string,
    size = 600,
    maxAttempts = 3
): string | undefined => {
    if (!songs.length) {
        return undefined;
    }

    const pool = [...songs];

    for (let attempt = 0; attempt < maxAttempts && pool.length > 0; attempt += 1) {
        const index = Math.floor(Math.random() * pool.length);
        const [candidate] = pool.splice(index, 1);
        if (candidate?.coverArt) {
            return getCoverArtUrl(candidate.coverArt, size);
        }
    }

    return undefined;
};
