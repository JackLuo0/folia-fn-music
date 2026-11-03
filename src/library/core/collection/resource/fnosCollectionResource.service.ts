import type { SongResult } from '../../../../types';
import type { FnosGridViewCollectionDescriptor } from '../collection.contract';
import type { CollectionResource } from '../../shared/resource.contract';
import { getPlaybackSongKey } from '../../../../utils/appPlaybackGuards';
import { fnosTrackGuidOf } from '../../../../utils/appFnosLyrics';
import { collectionRevision } from '../collectionIdentity';
import { createCollectionResourceState } from './collectionResourceState.service';
import { resolveFnosGridViewTracks } from './fnosCollectionTracks.service';
import { useFnosMatchedCovers } from '../../../../services/fnosMatchedCovers';

// src/library/core/collection/resource/fnosCollectionResource.service.ts
// 飞牛集合资源：一次取完，不分页、不缓存（随机/收藏每次打开都应该重读）。照 navidromeCollectionResource 的形状。

export type FnosTracksLoader = (descriptor: FnosGridViewCollectionDescriptor) => Promise<{ tracks: SongResult[]; failed: boolean }>;

const FNOS_READ_FAILED = { kind: 'generic', message: '' } as const;

export const createFnosCollectionResource = (
    key: string,
    loadTracks: FnosTracksLoader = resolveFnosGridViewTracks,
): CollectionResource => {
    const state = createCollectionResourceState(key, 'fnos');
    let generation = 0;
    let disposed = false;

    // 播放时在线匹配到的真封面到了：原地替掉曲目数据里的生成海报，网格不用重读 NAS。
    // （新读的列表在 resolveFnosGridViewTracks → buildFnosQueue 里也会查同一份记录。）
    const applyMatchedCovers = () => {
        const { byGuid } = useFnosMatchedCovers.getState();
        const guids = Object.keys(byGuid);
        if (guids.length === 0 || disposed) return;
        let changed = false;
        const tracks = state.get().tracks.map(track => {
            const guid = fnosTrackGuidOf(track as unknown as Parameters<typeof fnosTrackGuidOf>[0]);
            const coverUrl = guid ? byGuid[guid] : undefined;
            if (!coverUrl || (track as { album?: { coverUrl?: string } }).album?.coverUrl === coverUrl) return track;
            changed = true;
            const carrier = track as SongResult & { navidromeData?: { coverArtUrl?: string } };
            return {
                ...track,
                album: track.album ? { ...track.album, coverUrl } : track.album,
                ...(carrier.navidromeData ? { navidromeData: { ...carrier.navidromeData, coverArtUrl: coverUrl } } : {}),
            } as SongResult;
        });
        if (changed) state.set({ tracks }, 'urgent');
    };
    useFnosMatchedCovers.subscribe(applyMatchedCovers);

    // 从头取一遍；更晚的一次加载或销毁会让这一次的结果作废。
    const load = async (descriptor: FnosGridViewCollectionDescriptor) => {
        const current = ++generation;
        state.set({ status: 'loading', tracks: [], generation: current, revision: collectionRevision(descriptor) }, 'urgent');
        let tracks: SongResult[] = [];
        let failed = false;
        try {
            ({ tracks, failed } = await loadTracks(descriptor));
        } catch (error) {
            console.error('[LibraryUi] Failed to load fnOS collection tracks:', error);
            failed = true;
        }
        if (disposed || current !== generation) return;
        state.set(failed ? { status: 'error', tracks, error: FNOS_READ_FAILED } : { status: 'ready', tracks, error: null }, 'urgent');
    };

    let started = false;

    return {
        key,
        kind: 'fnos',
        getSnapshot: state.get,
        subscribe: state.subscribe,
        ensure: (descriptor) => {
            if (disposed || descriptor.source !== 'fnos') return;
            if (started && state.get().revision === collectionRevision(descriptor)) return;
            started = true;
            void load(descriptor);
        },
        reload: () => {},
        resumeSync: () => {},
        canReuse: () => false,
        pause: () => {
            generation += 1;
        },
        dispose: () => {
            disposed = true;
            generation += 1;
            state.clear();
        },
        removeTracks: async (match) => {
            state.set({ tracks: state.get().tracks.filter(track => !match(track)) }, 'urgent');
        },
        removeAt: (index, expectedKey) => {
            const current = state.get().tracks;
            if (!current[index] || getPlaybackSongKey(current[index]) !== expectedKey) return false;
            state.set({ tracks: current.filter((_, position) => position !== index) }, 'urgent');
            return true;
        },
        replaceTrackAt: (index, expectedKey, next) => {
            const current = state.get().tracks;
            if (!current[index] || getPlaybackSongKey(current[index]) !== expectedKey) return false;
            state.set({ tracks: current.map((track, position) => (position === index ? next : track)) }, 'urgent');
            return true;
        },
        replaceAll: async (loadAll) => {
            state.set({ tracks: await loadAll() }, 'urgent');
            return true;
        },
    };
};
