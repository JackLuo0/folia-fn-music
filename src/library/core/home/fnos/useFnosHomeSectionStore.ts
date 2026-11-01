import { create } from 'zustand';
import { DEFAULT_FNOS_HOME_SECTION, isFnosHomeSection, type FnosHomeSection } from './fnosHomeModel';

// src/library/core/home/fnos/useFnosHomeSectionStore.ts
// 飞牛页签上次停在哪个 section（照 useNavidromeHomeSectionStore：挂载时读一次 localStorage、每次切换写回）。

const FNOS_LAST_SECTION_KEY = 'folia_fnos_last_section';

const readStoredSection = (): FnosHomeSection => {
    if (typeof window === 'undefined') return DEFAULT_FNOS_HOME_SECTION;
    try {
        const saved = localStorage.getItem(FNOS_LAST_SECTION_KEY);
        if (isFnosHomeSection(saved)) return saved;
    } catch (e) {
        console.warn('[FnosGrid3DView] Failed to restore fnos last section:', e);
    }
    return DEFAULT_FNOS_HOME_SECTION;
};

const writeStoredSection = (section: FnosHomeSection) => {
    try {
        localStorage.setItem(FNOS_LAST_SECTION_KEY, section);
    } catch (e) {
        console.warn('[FnosGrid3DView] Failed to save fnos last section:', e);
    }
};

type FnosHomeSectionState = {
    section: FnosHomeSection;
    setSection: (section: FnosHomeSection) => void;
    /** 从存储重新读一遍（探针模拟重启时用）。 */
    hydrate: () => void;
};

export const useFnosHomeSectionStore = create<FnosHomeSectionState>((set, get) => ({
    section: readStoredSection(),
    setSection: (section) => {
        writeStoredSection(section);
        if (get().section !== section) set({ section });
    },
    hydrate: () => set({ section: readStoredSection() }),
}));
