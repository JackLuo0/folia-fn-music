import { create } from 'zustand';

// src/services/fnosMatchedCovers.ts
//
// 播放时在线匹配到的飞牛「真封面」，按曲目 guid 记在内存里。生成的兜底海报只是显示占位，
// 真封面是起播时 autoMatchCover 找回来、并写进匹配缓存（持久层）的那张图。这里让同一个会话里
// 还没重建的数据——集合网格的曲目、墙上的卡片——也能同步拿到它，而不必重新读一遍 NAS。
//
// 持久层是 NavidromeMatchCache（useLibraryPlaybackController 写入的 matchedCoverUrl）：
// 重启应用后的第一批封面会在各自动画重新播放时逐首补回来，这里不做全量预读。

type FnosMatchedCoverState = {
    byGuid: Readonly<Record<string, string>>;
    record: (guid: string, coverUrl: string) => void;
};

export const useFnosMatchedCovers = create<FnosMatchedCoverState>((set, get) => ({
    byGuid: {},
    record: (guid, coverUrl) => {
        if (!guid || !coverUrl || get().byGuid[guid] === coverUrl) return;
        set(state => ({ byGuid: { ...state.byGuid, [guid]: coverUrl } }));
    },
}));

/** 同步读取（构建队列/卡片时用； zustand 的 getState 随时可读）。 */
export const getFnosMatchedCover = (guid: string | null | undefined): string | undefined => (
    guid ? useFnosMatchedCovers.getState().byGuid[guid] : undefined
);

/** 播放控制器在在线匹配命中时调用：guid → 真封面。 */
export const recordFnosMatchedCover = (guid: string, coverUrl: string): void => {
    useFnosMatchedCovers.getState().record(guid, coverUrl);
};
