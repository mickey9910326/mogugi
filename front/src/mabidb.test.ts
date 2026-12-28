import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DB_IDLE_MS, MabiDB } from '@/mabidb';
import { closeSqliteDb, openSqliteDb, query } from '@/lib/sqliteDb';

vi.mock('@/lib/sqliteDb', () => ({ openSqliteDb: vi.fn(async () => {}), closeSqliteDb: vi.fn(), query: vi.fn(() => []) }));

describe('MabiDB idle close', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.clearAllMocks();
    });
    afterEach(async () => {
        await vi.advanceTimersByTimeAsync(DB_IDLE_MS); // the open state is shared by the module
        vi.useRealTimers();
    });
    const db = () => new MabiDB('tw', 'tw');

    it('releases the database once no query came for a while', async () => {
        await db().getSortedListData('ItemList');
        await vi.advanceTimersByTimeAsync(DB_IDLE_MS - 1);
        expect(closeSqliteDb).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        expect(closeSqliteDb).toHaveBeenCalledTimes(1);
    });

    it('stays open while queries keep coming, sharing one open', async () => {
        const d = db();
        for (let i = 0; i < 3; i++) {
            await d.getOptionSets();
            await vi.advanceTimersByTimeAsync(DB_IDLE_MS - 1);
        }
        expect(openSqliteDb).toHaveBeenCalledTimes(1);
        expect(closeSqliteDb).not.toHaveBeenCalled();
    });

    it('opens again for a query after the release', async () => {
        const d = db();
        await d.getOptionSets();
        await vi.advanceTimersByTimeAsync(DB_IDLE_MS);
        await d.getItemDescriptions([1]);
        expect(openSqliteDb).toHaveBeenCalledTimes(2);
        expect(query).toHaveBeenCalledTimes(2);
    });
});
