import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import type { FnosConfig } from '../../../../types/fnos';
import type { LibraryHomeCard, LibraryHomeListAction, LibraryFnosHomeData, LibraryFnosHomeResource } from '../homeModel.contract';
import {
    buildFnosAllTracksCard,
    buildFnosSectionCards,
    FNOS_HOME_SECTIONS,
    fnosSectionEmptyFallback,
    fnosSectionEmptyKey,
    fnosSectionFallbackLabel,
    fnosSectionLabelKey,
    resolveFnosHomeActions,
    type FnosHomeSection,
} from './fnosHomeModel';
import { useFnosHomeSectionStore } from './useFnosHomeSectionStore';
import { fnosMediaConfig, getFnosCoverUrl } from '../../../../services/fnosMusicService';
import { useFnosMatchedCovers, getFnosMatchedCover } from '../../../../services/fnosMatchedCovers';
import { subscribeFnosDataChanged } from '../../../../services/fnosDataBus';

// src/library/core/home/fnos/useLibraryHomeFnos.ts
// 飞牛页签的模型，照 useLibraryHomeNavidrome：概览资源（首页宿主持有的 core/home/fnos/fnosHomeLibrary，
// 进页签时 ensure）、当前 section（store 记忆）、各 section 的文案、当前 section 的卡片与刷新动作。

export type LibraryHomeFnos = {
    /** 没有连接时为 null（显示「去设置」）。 */
    config: FnosConfig | null;
    section: FnosHomeSection;
    setSection: (section: FnosHomeSection) => void;
    sections: { key: FnosHomeSection; label: string; active: boolean }[];
    title: string;
    items: LibraryHomeCard[];
    /** 四个 section 各自的卡片（与 items 同一份；首页的直达入口要看当前 section 之外的卡片）。 */
    cardsBySection: Readonly<Record<FnosHomeSection, LibraryHomeCard[]>>;
    /** 「全部歌曲」集合的标题卡：再点一次「全部歌曲」页签时用它平铺整个曲库（section 里不再摆这张卡）。 */
    allTracksCard: LibraryHomeCard | null;
    /** 整个曲库的曲目（「全部歌曲」section 的横排卡片背后就是它们，点一首直接起播整排）。 */
    allTracks: LibraryFnosHomeData['tracks'];
    isLoading: boolean;
    emptyMessage: string;
    actions: LibraryHomeListAction[];
    refresh: () => Promise<void>;
};

export const useLibraryHomeFnos = (resource: LibraryFnosHomeResource): LibraryHomeFnos => {
    const { t } = useTranslation();
    // 概览资源属于首页宿主（homeResources.fnosOverview）：这里只 ensure，换 suite 挂上的新 surface 不会再读；
    // 宿主在离开飞牛页签或首页时让它作废，下次进页签重读。
    useEffect(() => {
        void resource.ensure();
    }, [resource]);
    const { config, isLoading, data } = useSyncExternalStore(resource.subscribe, resource.getSnapshot);
    const section = useFnosHomeSectionStore(state => state.section);
    const setSection = useFnosHomeSectionStore(state => state.setSection);

    // 五个 section 的卡片一起组装、只随数据变：切 section 不重挑虚拟收藏的随机封面。
    // 播放时在线匹配到的真封面（按 guid 记录）也算一份依赖：命中后横排歌卡要从海报换成真封面。
    const matchedCoverVersion = useFnosMatchedCovers(state => Object.keys(state.byGuid).length);
    const cardsBySection = useMemo(() => {
        const cards = { all: [], albums: [], 'recently-played': [], playlists: [], artists: [], genres: [] } as Record<FnosHomeSection, LibraryHomeCard[]>;
        if (!config) return cards;
        const coverUrl = (coverId: string | null | undefined, size?: number) => (
            coverId ? getFnosCoverUrl(fnosMediaConfig() || config, coverId, size) : undefined
        );
        for (const entry of FNOS_HOME_SECTIONS) {
            cards[entry.key] = buildFnosSectionCards(entry.key, data, { t, coverUrl, matchedCoverOf: getFnosMatchedCover });
        }
        return cards;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [config, data, t, matchedCoverVersion]);
    const items = cardsBySection[section];

    // 「全部歌曲」平铺入口用的标题卡（虚拟卡，不在任何 section 的卡片里）。
    const allTracksCard = useMemo(
        () => (config ? buildFnosAllTracksCard(data, { t }) : null),
        [config, data, t],
    );

    const sections = useMemo(() => FNOS_HOME_SECTIONS.map(entry => ({
        key: entry.key,
        label: t(entry.labelKey) || entry.fallback,
        active: entry.key === section,
    })), [section, t]);

    const refresh = useCallback(() => resource.load(), [resource]);

    // 两套接入同源：另一套（fnmusic）改了收藏/歌单后广播，这里刷新概览，做到一处操作另一处实时体现。
    useEffect(() => subscribeFnosDataChanged(kind => {
        if (kind === 'favorite' || kind === 'library') void resource.load();
    }), [resource]);

    return {
        config,
        section,
        setSection,
        sections,
        title: t(fnosSectionLabelKey(section)) || fnosSectionFallbackLabel(section),
        items,
        cardsBySection,
        allTracksCard,
        allTracks: data.tracks,
        isLoading,
        emptyMessage: t(fnosSectionEmptyKey(section)) || fnosSectionEmptyFallback(section),
        actions: resolveFnosHomeActions(isLoading),
        refresh,
    };
};
