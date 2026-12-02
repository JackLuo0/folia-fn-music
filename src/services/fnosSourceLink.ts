import { getFnosConfig, normalizeFnosServerUrl, setFnosEnabled, isFnosExplicitlyDisabled } from './fnosMusicService';

// src/services/fnosSourceLink.ts
// 飞牛双接入的同源对齐层。两套登录方式各自独立（自有桥在设置页，fnmusic 在登录窗口），但登录后必须指向同一台
// NAS、同一个账号，数据才真正同源：
//  - 账号权威源：自有桥的设置页配置（fnos_music_config_v1），fnmusic 登录窗口据此预填地址与账号；
//  - 登录校验：fnmusic 提交的地址/账号与权威源不一致时拒绝，只能连同一台 NAS、同一个账号；
//  - fnmusic 的启停开关：先留配置键（fnmusic_music_enabled），不做设置页 UI。

const FNMUSIC_ENABLED_KEY = 'fnmusic_music_enabled';

export interface FnosAccount {
    serverUrl: string;
    username: string;
}

/** 自有桥配置里的账号；还没连过是 null。 */
export const getFnosAccount = (): FnosAccount | null => {
    const config = getFnosConfig();
    if (!config?.serverUrl || !config.username) return null;
    return { serverUrl: normalizeFnosServerUrl(config.serverUrl), username: config.username };
};

/**
 * fnmusic 登录窗口填的地址与账号，是否就是自有桥那一台、那一个账号。
 * 还没有权威源（用户先登 fnmusic）时不拦；有权威源之后必须一致。地址忽略尾部斜杠，账号忽略大小写与首尾空白。
 */
export const fnosAccountMatches = (base: string, username: string): boolean => {
    const account = getFnosAccount();
    if (!account) return true;
    return normalizeFnosServerUrl(base) === account.serverUrl
        && username.trim().toLowerCase() === account.username.trim().toLowerCase();
};

/**
 * fnmusic 登录成功后调用：让飞牛（自建库）页签也出现。
 * 桥会借用这次登录（同一台 NAS、同一个账号），于是「全部歌曲 / 歌手 / 风格 / 最近播放」这些集成能力
 * 不用再单独连一次就能用。只有用户明确在设置里关掉过飞牛时才不替他打开。
 */
export const activateFnosForBorrowedSession = (): void => {
    if (isFnosExplicitlyDisabled()) return;
    setFnosEnabled(true);
};

// --- fnmusic 开关（配置键，先不做设置页 UI）---

const enabledListeners = new Set<() => void>();

/** fnmusic 音源模组是否启用（默认启用；配置键为 '0' 时停用）。 */
export const isFnmusicEnabled = (): boolean => {
    try {
        return localStorage.getItem(FNMUSIC_ENABLED_KEY) !== '0';
    } catch {
        return true;
    }
};

/** 设置 fnmusic 的启用状态；桌面端同时让模组系统卸载/加载它，首页与搜索随之消失/出现。 */
export const setFnmusicEnabled = (enabled: boolean): void => {
    try {
        localStorage.setItem(FNMUSIC_ENABLED_KEY, enabled ? '1' : '0');
    } catch {
        // 存储不可用时只影响本次会话。
    }
    enabledListeners.forEach(listener => listener());
    // 动态引用：模组系统只在桌面端有，测试或其他环境拿不到时只留配置键这一层。
    void import('../mods/runtime/sourceSwitches')
        .then(({ switchSourceState }) => switchSourceState('fnmusic', enabled ? 'enabled' : 'disabled'))
        .catch(() => {
            // 模组切换不可用：搜索来源已按配置键过滤，不影响自有桥。
        });
};

/** 订阅 fnmusic 开关变化；返回取消订阅的函数。 */
export const subscribeFnmusicEnabled = (listener: () => void): (() => void) => {
    enabledListeners.add(listener);
    return () => {
        enabledListeners.delete(listener);
    };
};
