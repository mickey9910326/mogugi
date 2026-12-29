// lib/sqliteDb for the native build: the host reads the database file itself.
export async function openSqliteDb(_url: string): Promise<void> { query('SELECT 1'); }
export function closeSqliteDb(): void {}

export function query<T = unknown>(sql: string, params: unknown[] = []): T[] {
    return JSON.parse(__host.sql(sql, JSON.stringify(params)));
}
export function queryOne<T = unknown>(sql: string, params: unknown[] = []): T | undefined {
    return query<T>(sql, params)[0];
}
