import { execRedis, execSql, type Connection, type QueryPage, type QueryResult } from "./api";

export type Engine = Connection["kind"];

interface EngineAdapter {
    label: string;
    editor: string;
    description: string;
    schema: boolean;
    execute: (text: string, key: string, page: QueryPage, unauthorized: () => void) => Promise<QueryResult>;
}

export const engines = {
    sqlite: { label: "SQLite", description: "Local database file", editor: "Query", schema: true, execute: execSql },
    redis: {
        label: "Redis", description: "Key-value server", editor: "Console", schema: false,
        execute: (text, key, _page, unauthorized) => execRedis(text, key, unauthorized),
    },
} satisfies Record<Engine, EngineAdapter>;

export const engineKinds = Object.keys(engines) as Engine[];
