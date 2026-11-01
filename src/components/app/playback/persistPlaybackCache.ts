import { removeFromCache, saveToCache } from '../../../services/db';
import { usePlaybackStore } from '../../../stores/usePlaybackStore';
import type { SongResult, UnifiedSong } from '../../../types';
import { isStagePlaybackSong, normalizePlaybackSongSource } from '../../../utils/appPlaybackGuards';

// src/components/app/playback/persistPlaybackCache.ts

const sanitizePlaybackSong = (song: SongResult): SongResult => {
    const unified = normalizePlaybackSongSource(song) as UnifiedSong & { localData?: { id?: string } };
    const localSongId = unified.localRef?.songId || unified.localData?.id;
    if (!localSongId) return unified;
    const { localData: _legacyLocalData, ...snapshot } = unified;
    return { ...snapshot, isLocal: true, localRef: { songId: localSongId } } as UnifiedSong;
};

// Persists local playback as a lightweight songId reference while excluding Stage snapshots.
// The personal-FM flag is saved alongside: on its own it is the one piece of the session the queue
// cannot imply, and without it a relaunch came back with a radio queue that had no radio tab (and
// stopped at the last fetched song). Read from the store rather than taken as a parameter: every
// caller already writes the queue the store holds, and none of them is in a position to say better.
export const persistPlaybackCache = async (song: SongResult | null, queue: SongResult[]) => {
    if (!song || isStagePlaybackSong(song)) {
        return;
    }

    const sanitizedSong = sanitizePlaybackSong(song);
    const sanitizedQueue = queue
        .filter(queuedSong => !isStagePlaybackSong(queuedSong))
        .map(sanitizePlaybackSong);
    await Promise.all([
        saveToCache('last_song', sanitizedSong),
        saveToCache('last_queue', sanitizedQueue),
        saveToCache('last_is_fm', usePlaybackStore.getState().isFmMode === true),
    ]);
};

// Forgets the saved song and queue, so the next launch restores nothing: the player was emptied.
export const forgetPlaybackCache = async () => {
    await Promise.all([
        removeFromCache('last_song'),
        removeFromCache('last_queue'),
        removeFromCache('last_is_fm'),
    ]);
};
