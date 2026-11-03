import React, { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Clock3, Disc3, ListMusic, Loader2, Music4, RefreshCw, Settings2, Shuffle, Tags, User } from 'lucide-react';
import DesktopGrid3DSurface, { DesktopGrid3DAction } from './DesktopGrid3DSurface';
import { Theme } from '../../../../types';
import type { SongResult } from '../../../../types';
import type { FnosTrack } from '../../../../types/fnos';
import { fetchFnosRoamTracks } from '../../../../services/fnosRoamService';
import { buildFnosQueue } from '../../../../services/playbackAdapters';
import type { GridViewCollectionDescriptor } from '../../../../components/app/home/gridViewCollectionAdapters';
import type { LibraryHomeActionsController, LibraryHomeCard, LibraryHomeListState, LibraryFnosHomeResource } from '../../../core/home/homeModel.contract';
import type { LibraryDeclaredActions } from '../../../core/suite/suite.contract';
import { isFnosHomeSection, isFnosTrackCard, fnosTrackOfCard, resolveFnosCollectionType, type FnosHomeSection } from '../../../core/home/fnos/fnosHomeModel';
import { useLibraryHomeFnos } from '../../../core/home/fnos/useLibraryHomeFnos';
import { useLibraryHomeListRegistration } from '../../../core/home/useLibraryHomeSurfaceRegistration';

// src/library/suites/grid/home/FnosGrid3DView.tsx
// Desktop-only fnOS (飞牛) Grid3D overview, mirroring NavidromeGrid3DView: the overview requests, the
// section memory, the cards (with the virtual favorites playlist) and the collection types on open all
// come from Library Core (core/home/fnos/); this file keeps only the icons and the per-section focus.

const SECTION_ICONS: Record<FnosHomeSection, React.ReactNode> = {
    all: <Music4 size={13} />,
    albums: <Disc3 size={13} />,
    'recently-played': <Clock3 size={13} />,
    playlists: <ListMusic size={13} />,
    artists: <User size={13} />,
    genres: <Tags size={13} />,
};

interface FnosGrid3DViewProps {
    onOpenSettings?: () => void;
    onOpenGridView?: (collection: GridViewCollectionDescriptor) => void;
    /** 起播（首页宿主给的 playSong）：漫游按钮用它把漫游队列当作私人 FM 起播。 */
    onPlaySong?: (song: SongResult, queue?: SongResult[], isFmCall?: boolean) => void;
    /** 首页动作控制器（打开卡片；宿主创建）。 */
    homeActions: LibraryHomeActionsController;
    /** 飞牛概览（首页宿主持有，见 homeResources.fnosOverview；换 suite 不重新请求）。 */
    overview: LibraryFnosHomeResource;
    /** 首页模型算好的目录会话 key（core/home/homeSources 的 resolveHomeDirectoryKey）。 */
    directoryKey: string;
    /** 网格 suite 声明的首页动作（交给 GridMap 的目录 surface 取交集）。 */
    declaredHomeActions?: LibraryDeclaredActions;
    theme: Theme;
    isDaylight: boolean;
    hasFloatingPlayer?: boolean;
    isInteractive?: boolean;
}

export const FnosGrid3DView: React.FC<FnosGrid3DViewProps> = ({
    onOpenSettings,
    onOpenGridView,
    onPlaySong,
    homeActions,
    overview,
    directoryKey,
    declaredHomeActions,
    theme,
    isDaylight,
    hasFloatingPlayer = false,
    isInteractive = true,
}) => {
    const { t } = useTranslation();
    const [focusedAllTracksIndex, setFocusedAllTracksIndex] = useState(0);
    const [focusedAlbumIndex, setFocusedAlbumIndex] = useState(0);
    const [focusedPlaylistIndex, setFocusedPlaylistIndex] = useState(0);
    const [focusedArtistIndex, setFocusedArtistIndex] = useState(0);
    const [focusedRecentlyPlayedIndex, setFocusedRecentlyPlayedIndex] = useState(0);
    const [focusedGenreIndex, setFocusedGenreIndex] = useState(0);
    const fnos = useLibraryHomeFnos(overview);
    const { config, section, setSection, isLoading } = fnos;

    const focus: Record<FnosHomeSection, [number, (index: number) => void]> = {
        all: [focusedAllTracksIndex, setFocusedAllTracksIndex],
        albums: [focusedAlbumIndex, setFocusedAlbumIndex],
        'recently-played': [focusedRecentlyPlayedIndex, setFocusedRecentlyPlayedIndex],
        playlists: [focusedPlaylistIndex, setFocusedPlaylistIndex],
        artists: [focusedArtistIndex, setFocusedArtistIndex],
        genres: [focusedGenreIndex, setFocusedGenreIndex],
    };
    const [focusedIndex, setFocusedIndex] = focus[section];

    // 「全部歌曲」直达：不占 section，一击炸开平铺（整个曲库的集合，定位/侧边列表都是现成的）。
    const openAllTracksCollection = useCallback(() => {
        if (!fnos.allTracksCard) return;
        homeActions.openFnosCard(fnos.allTracksCard, 'all-tracks', collection => onOpenGridView?.(collection));
    }, [fnos.allTracksCard, homeActions, onOpenGridView]);

    const tabs: DesktopGrid3DAction[] = fnos.sections.map(entry => ({
        id: entry.key,
        label: entry.label,
        icon: SECTION_ICONS[entry.key],
        active: entry.active,
        onClick: () => setSection(entry.key),
    }));

    // 单曲卡（「全部歌曲」那一行）：点了直接起播，队列是整排的歌；没有播放端口时退回打开整个曲库的集合。
    // 队列在第一次点时建一次（一万首以内，之后一直复用），不在首页渲染时算。
    const allTracksQueueRef = useRef<{ tracks: readonly FnosTrack[]; queue: SongResult[] } | null>(null);
    const playTrackCard = useCallback((card: LibraryHomeCard): boolean => {
        const track = fnosTrackOfCard(card);
        if (!track) return false;
        if (!onPlaySong) {
            if (fnos.allTracksCard) homeActions.openFnosCard(fnos.allTracksCard, 'all-tracks', collection => onOpenGridView?.(collection));
            return true;
        }
        const cached = allTracksQueueRef.current;
        const entry = cached && cached.tracks === fnos.allTracks
            ? cached
            : { tracks: fnos.allTracks, queue: buildFnosQueue(fnos.allTracks) };
        allTracksQueueRef.current = entry;
        if (entry.queue.length === 0) return false;
        const start = entry.queue.findIndex(song => song.id === `fnos-${track.guid}`);
        onPlaySong(entry.queue[start >= 0 ? start : 0], entry.queue);
        return true;
    }, [fnos.allTracks, fnos.allTracksCard, homeActions, onOpenGridView, onPlaySong]);

    const [roaming, setRoaming] = useState(false);
    // 漫游：从 NAS 的 /track/roam-start|next 取一批歌，当作私人 FM 起播（队列末端的续播也走漫游）。
    const startRoam = async () => {
        if (roaming || !onPlaySong) return;
        setRoaming(true);
        try {
            const tracks = await fetchFnosRoamTracks(20);
            if (tracks.length > 0) onPlaySong(tracks[0], tracks, true);
        } finally {
            setRoaming(false);
        }
    };

    const actions: DesktopGrid3DAction[] = [
        ...fnos.actions.map(action => ({
            id: action.id,
            label: t(action.labelKey) || action.fallbackLabel,
            icon: action.pending ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />,
            disabled: action.disabled,
            onClick: () => void fnos.refresh(),
            title: t(action.titleKey ?? action.labelKey) || action.fallbackLabel,
        })),
        {
            id: 'fnos-all-tracks',
            label: t('fnos.allTracks', '全部歌曲'),
            icon: <Music4 size={13} />,
            onClick: openAllTracksCollection,
            title: t('fnos.allTracksHint', '打开整个曲库的平铺网格'),
        },
        {
            id: 'fnos-roam',
            label: t('fnos.roam', '漫游'),
            icon: roaming ? <Loader2 size={13} className="animate-spin" /> : <Shuffle size={13} />,
            disabled: roaming || !onPlaySong,
            onClick: () => void startRoam(),
            title: t('fnos.roamHint', '从 NAS 随机漫游，接私人 FM 续播'),
        },
    ];

    // 首页模型交给 core 的首页 surface 句柄（探针与以后的命令面板读它，不读组件树）。
    useLibraryHomeListRegistration({
        enabled: Boolean(config),
        getState: (): LibraryHomeListState => ({
            tab: 'fnos',
            directoryKey,
            hiddenScope: 'fnos',
            sections: fnos.sections.map(entry => ({ id: entry.key, label: entry.label, active: entry.active })),
            items: fnos.items,
            isLoading,
            actions: [
                { id: 'fnos-all-tracks', label: t('fnos.allTracks') || '全部歌曲', disabled: false },
                ...fnos.actions.map(action => ({ id: action.id, label: t(action.labelKey) || action.fallbackLabel || '', disabled: action.disabled })),
                { id: 'fnos-roam', label: t('fnos.roam') || '漫游', disabled: !onPlaySong },
            ],
            batchSelectionType: null,
        }),
        setSection: id => {
            if (!isFnosHomeSection(id)) return false;
            setSection(id);
            return true;
        },
        runAction: id => {
            if (id === 'fnos-all-tracks') {
                openAllTracksCollection();
                return Boolean(fnos.allTracksCard);
            }
            if (id === 'fnos-roam') {
                void startRoam();
                return Boolean(onPlaySong);
            }
            const action = fnos.actions.find(candidate => candidate.id === id);
            if (!action || action.disabled) return false;
            void fnos.refresh();
            return true;
        },
    });

    if (!config) {
        return (
            <div className="w-full h-full flex flex-col items-center justify-center gap-5 opacity-70">
                <Settings2 size={56} />
                <p className="text-sm">{t('fnos.notConnected') || 'fnOS Music is not connected.'}</p>
                <button
                    onClick={onOpenSettings}
                    className="px-6 py-3 rounded-full bg-white/10 hover:bg-white/20 transition-colors text-sm font-semibold"
                >
                    {t('fnos.settingsTitle') || 'Connect fnOS Music'}
                </button>
            </div>
        );
    }

    return (
        <DesktopGrid3DSurface
            focusMemoryScope={JSON.stringify(['fnos', config?.serverUrl, config?.username, section])}
            title={fnos.title}
            mapButtonLabel={t('home.allAlbums')}
            items={fnos.items}
            focusedIndex={focusedIndex}
            onFocusedIndexChange={setFocusedIndex}
            onSelect={(item) => {
                const card = item as LibraryHomeCard;
                if (isFnosTrackCard(card) && playTrackCard(card)) return;
                homeActions.openFnosCard(
                    card,
                    resolveFnosCollectionType(section, card.id),
                    collection => onOpenGridView?.(collection),
                );
            }}
            tabs={tabs}
            actions={actions}
            isLoading={isLoading}
            emptyMessage={fnos.emptyMessage}
            theme={theme}
            isDaylight={isDaylight}
            isInteractive={isInteractive}
            hasFloatingPlayer={hasFloatingPlayer}
            playlistVisibilityScope="fnos"
            directoryKey={directoryKey}
            declaredHomeActions={declaredHomeActions}
        />
    );
};

export default FnosGrid3DView;
