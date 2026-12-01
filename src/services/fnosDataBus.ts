// src/services/fnosDataBus.ts
// 飞牛双接入（自有 fnOS 桥 + fnmusic 音源模组）的数据变更总线。两套读写的是同一台 NAS 的同一份曲库、
// 收藏与歌单：任一套写入成功后广播一次，另一套据此刷新，做到「一处操作、另一处实时体现」。
// 单独成文件，是为了让 fnosMusicService 与 fnosSourceLink 都只单向引用它，不互相引用。

export type FnosDataChangeKind = 'favorite' | 'playlist' | 'library';

const listeners = new Set<(kind: FnosDataChangeKind) => void>();

/** 广播一次飞牛数据变更（收藏、歌单或曲库）。 */
export const notifyFnosDataChanged = (kind: FnosDataChangeKind): void => {
    listeners.forEach(listener => {
        try {
            listener(kind);
        } catch (error) {
            console.warn('[fnos] data-change listener failed', error);
        }
    });
    // 同时派发窗口事件：已有的资源刷新钩子按窗口事件订阅，不必逐个改成业务订阅。
    try {
        window.dispatchEvent(new CustomEvent('folia-fnos-data-changed', { detail: { kind } }));
    } catch {
        // 测试等没有 window 的环境：上面的业务订阅者仍然收到了。
    }
};

/** 订阅飞牛数据变更；返回取消订阅的函数。 */
export const subscribeFnosDataChanged = (listener: (kind: FnosDataChangeKind) => void): (() => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};
