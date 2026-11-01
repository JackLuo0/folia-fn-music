import type { SongResult } from '../types';
import type { FnosRoamEntry } from '../types/fnos';
import { fnosApi, fnosMediaConfig } from './fnosMusicService';
import { buildFnosQueue } from './playbackAdapters';

// src/services/fnosRoamService.ts
//
// 飞牛（fnOS NAS）的「漫游」：/track/roam-start 一次给出 current + next 两条，之后每次
// /track/roam-next（带上一跳的 roamId）再续一对。这里把它拆成「一次取 N 首」的批次，
// 供私人 FM 的队列续播（usePlaybackQueueController 的补队逻辑）和首页的「漫游」按钮使用。
//
// 曲目依旧转成 Navidrome 载体形态（buildFnosQueue），因此播放、歌词、封面、收藏都走同一条链路。

/** 一次漫游取回的曲目；没有连接或接口失败时是空数组。 */
export const fetchFnosRoamTracks = async (count = 5): Promise<SongResult[]> => {
    if (count <= 0 || !fnosMediaConfig()) return [];

    const first = await fnosApi.roamStart();
    if (!first) return [];

    const entries: FnosRoamEntry[] = [];
    let pending: FnosRoamEntry[] = [first.current, first.next].filter((entry): entry is FnosRoamEntry => Boolean(entry));
    let lastRoamId = '';

    // roam-start 已经预取了第二条；之后每次 roam-next 再补一对，直到凑够数量。
    while (entries.length < count) {
        if (pending.length === 0) {
            if (!lastRoamId) break;
            const page = await fnosApi.roamNext(lastRoamId);
            if (!page) break;
            pending = [page.current, page.next].filter((entry): entry is FnosRoamEntry => Boolean(entry));
            if (pending.length === 0) break;
        }
        const entry = pending.shift() as FnosRoamEntry;
        entries.push(entry);
        lastRoamId = entry.roamId;
    }

    const seen = new Set<string>();
    const tracks = entries
        .map(entry => entry.track)
        .filter(track => {
            if (!track || !track.guid || seen.has(track.guid)) return false;
            seen.add(track.guid);
            return true;
        });
    return buildFnosQueue(tracks);
};
