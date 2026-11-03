import { fnosMediaConfig, fnosApi } from '../../../../services/fnosMusicService';
import type { FnosHomeLibraryDeps } from './fnosHomeLibrary.service';

// src/library/core/home/fnos/fnosHomeLibraryDeps.service.ts
// 飞牛首页概览的默认装配：配置读 localStorage，请求经 fnosApi（桥）。单测给 createFnosHomeLibrary
// 注入假 deps，不经过这里。

export const fnosHomeLibraryDeps: FnosHomeLibraryDeps = {
    getConfig: () => fnosMediaConfig(),
    getAlbums: (size, offset) => fnosApi.getAlbums(1 + Math.floor(offset / Math.max(size, 1)), size),
    getPlaylists: () => fnosApi.getPlaylists(),
    getArtists: () => fnosApi.getArtists(),
    getPlayHistory: size => fnosApi.getPlayHistory(1, size),
    getFavorites: size => fnosApi.getFavorites(1, size),
    getArtistTracks: artistGUID => fnosApi.getArtistTracks(artistGUID),
    getGenres: (size, offset) => fnosApi.getGenres(1 + Math.floor(offset / Math.max(size, 1)), size),
    getTracks: (page, size) => fnosApi.getTracks(page, size),
    getTrackTotal: () => fnosApi.getTrackTotal(),
};
