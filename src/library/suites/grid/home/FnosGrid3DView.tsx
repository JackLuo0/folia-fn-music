import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Clock3, Disc3, ListMusic, Loader2, RefreshCw, Settings2, Shuffle, Tags, User } from 'lucide-react';
import DesktopGrid3DSurface, { DesktopGrid3DAction } from './DesktopGrid3DSurface';
import { Theme } from '../../../../types';
import type { SongResult } from '../../../../types';
import { fetchFnosRoamTracks } from '../../../../services/fnosRoamService';
import type { GridViewCollectionDescriptor } from '../../../../components/app/home/gridViewCollectionAdapters';
import type { LibraryHomeActionsController, LibraryHomeCard, LibraryHomeListState, LibraryFnosHomeResource } from '../../../core/home/homeModel.contract';
import type { LibraryDeclaredActions } from '../../../core/suite/suite.contract';
import { isFnosHomeSection, resolveFnosCollectionType, type FnosHomeSection } from '../../../core/home/fnos/fnosHomeModel';
import { useLibraryHomeFnos } from '../../../core/home/fnos/useLibraryHomeFnos';
import { useLibraryHomeListRegistration } from '../../../core/home/useLibraryHomeSurfaceRegistration';

// src/library/suites/grid/home/FnosGrid3DView.tsx
// Desktop-only fnOS (飞牛) Grid3D overview, mirroring NavidromeGrid3DView: the overview requests, the
// section memory, the cards (with the virtual favorites playlist) and the collection types on open all
// come from Library Core (core/home/fnos/); this file keeps only the icons and the per-section focus.

const SECTION_ICONS: Record<FnosHomeSection, React.ReactNode> = {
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
    const [focusedAlbumIndex, setFocusedAlbumIndex] = useState(0);
    const [focusedPlaylistIndex, setFocusedPlaylistIndex] = useState(0);
    const [focusedArtistIndex, setFocusedArtistIndex] = useState(0);
    const [focusedRecentlyPlayedIndex, setFocusedRecentlyPlayedIndex] = useState(0);
    const [focusedGenreIndex, setFocusedGenreIndex] = useState(0);
    const fnos = useLibraryHomeFnos(overview);
    const { config, section, setSection, isLoading } = fnos;

    const focus: Record<FnosHomeSection, [number, (index: number) => void]> = {
        albums: [focusedAlbumIndex, setFocusedAlbumIndex],
        'recently-played': [focusedRecentlyPlayedIndex, setFocusedRecentlyPlayedIndex],
        playlists: [focusedPlaylistIndex, setFocusedPlaylistIndex],
        artists: [focusedArtistIndex, setFocusedArtistIndex],
        genres: [focusedGenreIndex, setFocusedGenreIndex],
    };
    const [focusedIndex, setFocusedIndex] = focus[section];

    const tabs: DesktopGrid3DAction[] = fnos.sections.map(entry => ({
        id: entry.key,
        label: entry.label,
        icon: SECTION_ICONS[entry.key],
        active: entry.active,
        onClick: () => setSection(entry.key),
    }));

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
            actions: fnos.actions.map(action => ({ id: action.id, label: t(action.labelKey) || action.fallbackLabel || '', disabled: action.disabled })),
            batchSelectionType: null,
        }),
        setSection: id => {
            if (!isFnosHomeSection(id)) return false;
            setSection(id);
            return true;
        },
        runAction: id => {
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
