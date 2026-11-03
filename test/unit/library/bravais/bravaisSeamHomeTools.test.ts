import { describe, expect, it } from 'vitest';
import type { BravaisHomeTool, BravaisHomeToolId } from '@/library/suites/bravais/bravaisHomeModels';
import { splitHomeTools } from '@/library/suites/bravais/BravaisSeamHomeTools';

// test/unit/library/bravais/bravaisSeamHomeTools.test.ts
// fb3：首页窄缝的工具格固定四格（搜索、设置、队列、「⋯」），其余进「⋯」——本页签的在前、app 级的在后。

const tool = (id: BravaisHomeToolId): BravaisHomeTool => ({ id, label: id, run: () => undefined });
const ids = (tools: readonly BravaisHomeTool[]) => tools.map(entry => entry.id);

describe('splitHomeTools', () => {
    it('keeps the stage (when offered), search, settings and queue in the dock in that order and moves the rest into the menu', () => {
        // useBravaisHomeChrome / BravaisHomeDirectory 给的顺序：搜索、本页签的、app 级的（队列、播放页、舞台、设置）。
        const split = splitHomeTools(['search', 'directory', 'manage-hidden', 'queue', 'player', 'stage', 'settings'].map(id => tool(id as BravaisHomeToolId)));
        // fb11：舞台模式开着（有 stage 这个工具）时舞台入口排在工具格最前（单独一行），不在「⋯」里。
        expect(ids(split.dock)).toEqual(['stage', 'search', 'settings', 'queue']);
        expect(ids(split.page)).toEqual(['directory', 'manage-hidden']);
        expect(ids(split.app)).toEqual(['player']);
    });

    it('puts the Navidrome refresh with the page items and leaves out tools the host does not offer', () => {
        const split = splitHomeTools(['search', 'refresh-navidrome', 'player'].map(id => tool(id as BravaisHomeToolId)));
        expect(ids(split.dock)).toEqual(['search']);
        expect(ids(split.page)).toEqual(['refresh-navidrome']);
        expect(ids(split.app)).toEqual(['player']);
    });

    it('puts the fnOS roam in the dock (right after the stage) so it is a visible button, not a menu item', () => {
        // 用户实测找不到漫游：它原本只在「⋯」里。漫游是内容入口（随机起播 NAS 的一批歌），要一直在工具格上。
        const split = splitHomeTools(['search', 'queue', 'stage', 'settings', 'refresh-fnos', 'roam-fnos'].map(id => tool(id as BravaisHomeToolId)));
        expect(ids(split.dock)).toEqual(['stage', 'roam-fnos', 'search', 'settings', 'queue']);
        // 刷新仍是「⋯」里的维护动作，不占格。
        expect(ids(split.page)).toEqual(['refresh-fnos']);
    });

    it('puts the fnOS all-tracks direct entry in the dock too', () => {
        // 「全部歌曲」不再占 section 页签：它是工具格里的直达按钮，一击打开整个曲库的平铺。
        const split = splitHomeTools(['search', 'queue', 'stage', 'all-tracks-fnos'].map(id => tool(id as BravaisHomeToolId)));
        expect(ids(split.dock)).toEqual(['stage', 'all-tracks-fnos', 'search', 'queue']);
        expect(ids(split.page)).toEqual([]);
    });
});
