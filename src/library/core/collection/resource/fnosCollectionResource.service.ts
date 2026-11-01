import type { SongResult } from '../../../../types';
import type { FnosGridViewCollectionDescriptor } from '../collection.contract';
import type { CollectionResource } from '../../shared/resource.contract';
import { getPlaybackSongKey } from '../../../../utils/appPlaybackGuards';
import { collectionRevision } from '../collectionIdentity';
import { createCollectionResourceState } from './collectionResourceState.service';
import { resolveFnosGridViewTracks } from './fnosCollectionTracks.service';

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
