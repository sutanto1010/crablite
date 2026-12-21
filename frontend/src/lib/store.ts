import { batch, createSignal, createMemo } from "solid-js";
import * as api from "./api";
import { loadWorkspace, saveWorkspace, restoreSession, rememberConnection, type RememberedConnection } from "./workspace";
import { engines } from "./engines";

export type QueryResult = api.QueryResult;
export type SavedQuery = api.SavedQuery;
export type DbFileInfo = api.DbFileInfo;

export interface QueryTab {
    id: string;
    name: string;
    sql: string;
    result: QueryResult | null;
    page: number;
    pageSize: number;
    executedSql?: string;
    preview?: string;
    redisPages?: string[];
}

export interface Toast {
    id: number;
    kind: "error" | "success" | "info";
    message: string;
}

const uid = () => `${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;
let toastId = 0;

export const [apiKey, setApiKey] = createSignal<string>(localStorage.getItem("api_key") || "");
export const [isAuthModalOpen, setIsAuthModalOpen] = createSignal<boolean>(false);
export const [toasts, setToasts] = createSignal<Toast[]>([]);

export const [theme, setTheme] = createSignal<"light" | "dark">(
    (localStorage.getItem("theme") as "light" | "dark" | null) || (window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light"),
);

export const applyTheme = (value: "light" | "dark") => {
    setTheme(value);
    localStorage.setItem("theme", value);
    document.documentElement.classList.toggle("dark", value === "dark");
};

export const [connection, setConnection] = createSignal<api.Connection | null>(null);
export const engine = () => engines[connection()?.kind ?? "sqlite"];
const [sessions, setSessions] = createSignal<RememberedConnection[]>([]);
export { sessions };
export const [explorerOpen, setExplorerOpen] = createSignal(window.matchMedia("(min-width: 48rem)").matches);
export const [panel, setPanel] = createSignal<"history" | "assistant" | null>(null);
export const currentDbPath = () => connection()?.name || "";
export const isRedis = () => connection()?.kind === "redis";
export const isSQLite = () => connection()?.kind === "sqlite";
export const [isConnecting, setIsConnecting] = createSignal(false);
export const [redisRevision, refreshRedisKeys] = createSignal(0);
export const [dbFiles, setDbFiles] = createSignal<DbFileInfo[]>([]);
export const [isLoadingDbFiles, setIsLoadingDbFiles] = createSignal(false);

export const [savedQueries, setSavedQueries] = createSignal<api.SavedQuery[]>([]);
export const [savedSearch, setSavedSearch] = createSignal("");
export const [savedTag, setSavedTag] = createSignal("");
export const [isLoadingSavedQueries, setIsLoadingSavedQueries] = createSignal<boolean>(false);
export const [isSaveModalOpen, setIsSaveModalOpen] = createSignal<boolean>(false);

export const [tables, setTables] = createSignal<string[]>([]);
export const [currentTable, setCurrentTable] = createSignal<string | null>(null);

const defaultTab = (): QueryTab => ({ id: uid(), name: `${engine().editor} 1`, sql: "", result: null, page: 1, pageSize: 100 });

// --- Persistent tabs (localStorage, scoped per DB) ---
type PersistedTab = { id: string; name: string; sql: string };
type PersistedState = { v: 1; tabs: PersistedTab[]; activeTabId: string; pending?: string };

const MAX_PERSISTED_TABS = 20;
const MAX_SQL_CHARS = 100_000;

const tabsKey = (dbPath: string) => `crablite:tabs:${dbPath || "__none__"}`;

const sanitizePersisted = (raw: unknown): PersistedState | null => {
    if (!raw || typeof raw !== "object") return null;
    const parsed = raw as Partial<PersistedState>;
    if (!Array.isArray(parsed.tabs) || parsed.tabs.length === 0) return null;
    const seen = new Set<string>();
    const tabs: PersistedTab[] = [];
    for (const entry of parsed.tabs.slice(0, MAX_PERSISTED_TABS)) {
        const e = entry as Partial<PersistedTab>;
        if (typeof e.sql !== "string" || typeof e.name !== "string") continue;
        let id = typeof e.id === "string" && e.id ? e.id : uid();
        if (seen.has(id)) id = uid();
        seen.add(id);
        tabs.push({ id, name: e.name.slice(0, 100) || "Query", sql: e.sql.slice(0, MAX_SQL_CHARS) });
    }
    if (tabs.length === 0) return null;
    const activeTabId = typeof parsed.activeTabId === "string" && seen.has(parsed.activeTabId) ? parsed.activeTabId : tabs[0].id;
    return { v: 1, tabs, activeTabId, pending: typeof parsed.pending === "string" ? parsed.pending : undefined };
};

const loadTabsForDb = (dbPath: string): PersistedState | null => {
    try {
        const raw = localStorage.getItem(tabsKey(dbPath));
        if (!raw) return null;
        return sanitizePersisted(JSON.parse(raw));
    } catch {
        return null;
    }
};

const toQueryTabs = (persisted: PersistedState): QueryTab[] =>
    persisted.tabs.map((t) => ({ id: t.id, name: t.name, sql: t.sql, result: null, page: 1, pageSize: 100 }));

const [tabsSignal, _setTabs] = createSignal<QueryTab[]>([defaultTab()]);
const [activeTabIdSignal, _setActiveTabId] = createSignal<string>(tabsSignal()[0].id);

export const tabs = tabsSignal;
export const activeTabId = activeTabIdSignal;

// A window may close between the local write and the debounced server save.
// Only the matching server acknowledgement can mark that draft as synced.
const pendingTabs = new Map<string, string>();
let persistTimer: number | undefined;
let serverPersistTimer: number | undefined;
const buildServerPayload = () => {
    const current = tabsSignal();
    const active = activeTabIdSignal();
    // Keep the active tab and drafts ahead of reproducible previews when
    // a browsing session grows beyond the server's tab limit.
    const keep = new Set([active, ...current.filter(tab => !tab.preview).map(tab => tab.id), ...current.map(tab => tab.id)]);
    const included = new Set([...keep].slice(0, MAX_PERSISTED_TABS));
    return {
        tabs: current.filter(tab => included.has(tab.id)).map((t) => ({
            id: t.id,
            name: t.name,
            sql: (t.sql || "").slice(0, MAX_SQL_CHARS),
        })),
        activeTabId: current.some((t) => t.id === active) ? active : current[0]?.id || "",
    };
};
const writePersistNow = () => {
    try {
        if (!currentDbPath()) return;
        const key = tabsKey(currentDbPath());
        const { tabs: payloadTabs, activeTabId: payloadActive } = buildServerPayload();
        if (!payloadActive) return;
        const payload: PersistedState = { v: 1, tabs: payloadTabs, activeTabId: payloadActive, pending: pendingTabs.get(currentDbPath()) };
        localStorage.setItem(key, JSON.stringify(payload));
    } catch {
        // Quota or private-mode failures should never break the editor.
    }
};
const saveTabsToServerNow = async (dbPath?: string) => {
    try {
        const targetDb = dbPath ?? currentDbPath();
        const key = apiKey();
        if (!key || !targetDb) return;
        const { tabs: payloadTabs, activeTabId: payloadActive } = buildServerPayload();
        if (!payloadActive || payloadTabs.length === 0) return;
        const pending = pendingTabs.get(targetDb);
        if (!pending) return;
        await api.saveOpenTabs(targetDb, payloadTabs, payloadActive, key, onUnauthorized);
        if (pendingTabs.get(targetDb) !== pending) return;
        pendingTabs.delete(targetDb);
        const local = loadTabsForDb(targetDb);
        if (local?.pending === pending) {
            delete local.pending;
            localStorage.setItem(tabsKey(targetDb), JSON.stringify(local));
        }
    } catch {
        // Offline / server errors must never break editing; localStorage remains source of truth.
    }
};
const schedulePersist = () => {
    pendingTabs.set(currentDbPath(), uid());
    window.clearTimeout(persistTimer);
    persistTimer = window.setTimeout(writePersistNow, 250);
    window.clearTimeout(serverPersistTimer);
    serverPersistTimer = window.setTimeout(() => void saveTabsToServerNow(), 1000);
};
export const flushPersistedTabs = () => {
    const dbPath = currentDbPath();
    window.clearTimeout(persistTimer);
    window.clearTimeout(serverPersistTimer);
    writePersistNow();
    if (dbPath) void saveTabsToServerNow(dbPath);
};

if (typeof window !== "undefined") {
    window.addEventListener("pagehide", writePersistNow);
    window.addEventListener("beforeunload", writePersistNow);
}

export const setTabs: typeof _setTabs = ((...args: Parameters<typeof _setTabs>) => {
    ( _setTabs as (...a: unknown[]) => unknown)(...args);
    schedulePersist();
}) as typeof _setTabs;

export const setActiveTabId = (id: string) => {
    _setActiveTabId(id);
    schedulePersist();
};
export const activeTab = createMemo(() => tabs().find((t) => t.id === activeTabId()) ?? tabs()[0]);

export const [queryHistory, setQueryHistory] = createSignal<{ sql: string; at: number }[]>([]);
export const [isQuerying, setIsQuerying] = createSignal<boolean>(false);

export const [lastExecutionMs, setLastExecutionMs] = createSignal<number | null>(null);

export const [databaseSchema, setDatabaseSchema] = createSignal<api.DatabaseSchema | null>(null);
export const [tableSchema, setTableSchema] = createSignal<api.TableSchema | null>(null);
export const [sqliteInternals, setSqliteInternals] = createSignal<api.SqliteInternals | null>(null);
export const [selectedSchemaObject, setSelectedSchemaObject] = createSignal<string | null>(null);
export const [isMetadataLoading, setIsMetadataLoading] = createSignal(false);
export const [metadataError, setMetadataError] = createSignal<string | null>(null);
export const [health, setHealth] = createSignal<api.HealthResult | null>(null);

const desktop = window.matchMedia("(min-width: 48rem)");
export const [wideLayout, setWideLayout] = createSignal(desktop.matches);
desktop.addEventListener("change", () => setWideLayout(desktop.matches));

export const [paletteOpen, setPaletteOpen] = createSignal(false);

const onUnauthorized = () => setIsAuthModalOpen(true);
export const quoteIdentifier = (value: string) => `"${value.replace(/"/g, '""')}"`;

export const pushToast = (kind: Toast["kind"], message: string) => {
    const id = ++toastId;
    setToasts((prev) => [...prev.slice(-3), { id, kind, message }]);
    window.setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 5000);
};

export const dismissToast = (id: number) => setToasts((prev) => prev.filter((t) => t.id !== id));

export const restoreTabsForDb = (dbPath: string) => {
    const persisted = loadTabsForDb(dbPath);
    if (persisted) {
        _setTabs(toQueryTabs(persisted));
        _setActiveTabId(persisted.activeTabId);
    } else {
        const fresh = defaultTab();
        _setTabs([fresh]);
        _setActiveTabId(fresh.id);
    }
    if (persisted?.pending) {
        pendingTabs.set(dbPath, persisted.pending);
        void saveTabsToServerNow(dbPath);
    } else {
        void syncTabsFromServer(dbPath);
    }
};

export const syncTabsFromServer = async (dbPath?: string): Promise<boolean> => {
    const targetDb = dbPath ?? currentDbPath();
    const key = apiKey();
    // Only sync the currently-visible DB to avoid applying stale responses after a switch.
    if (!key || !targetDb || targetDb !== currentDbPath()) return false;
    const before = tabsSignal();
    let server: api.OpenTabsState | null = null;
    try {
        server = await api.fetchOpenTabs(targetDb, key, onUnauthorized);
    } catch {
        return false;
    }
    if (!server || targetDb !== currentDbPath() || before !== tabsSignal()) return false;
    const sanitized = sanitizePersisted({ tabs: server.tabs, activeTabId: server.active_tab_id });
    if (!sanitized) return false;
    const local = tabsSignal();
    const localHasContent = local.some((t) => t.sql.trim() !== "");
    const serverHasContent = sanitized.tabs.some((t) => t.sql.trim() !== "");
    const localIsPristine = local.length === 1 && !localHasContent;
    // Prefer server when: local is pristine, or server has content (last-write-wins for conflicts).
    // Keep local when it has unsaved content and server is empty/missing.
    if (!localIsPristine && !serverHasContent && localHasContent) return false;
    batch(() => {
        _setTabs(toQueryTabs(sanitized));
        _setActiveTabId(sanitized.activeTabId);
    });
    writePersistNow();
    return true;
};

// Keep drafts and results in memory on switches so a slow metadata write
// cannot replace more recent edits.
const suspended = new Map<string, {
    tabs: QueryTab[]; active: string; history: ReturnType<typeof queryHistory>; table: string | null;
}>();

const activate = (next: api.Connection | null) => {
    const previous = connection();
    if (previous) {
        flushPersistedTabs();
        if (sessions().some((item) => item.id === previous.id)) {
            suspended.set(previous.id, { tabs: tabs(), active: activeTabId(), history: queryHistory(), table: currentTable() });
        }
    }
    const cached = next && suspended.get(next.id);
    if (next) suspended.delete(next.id);
    if (next) sessionStorage.setItem("connection-id", next.id);
    else sessionStorage.removeItem("connection-id");
    saveWorkspace(sessions(), next?.id ?? null);
    batch(() => {
        setConnection(next);
        setPanel(null);
        setIsMetadataLoading(false);
        setTables([]);
        setCurrentTable(null);
        setDatabaseSchema(null);
        setTableSchema(null);
        setSqliteInternals(null);
        setSelectedSchemaObject(null);
        setMetadataError(null);
        setQueryHistory([]);
        setLastExecutionMs(null);
        setSavedQueries([]);
        setSavedAllTags([]);
        setSavedSearch("");
        setSavedTag("");
        if (cached) {
            _setTabs(cached.tabs);
            _setActiveTabId(cached.active);
            setQueryHistory(cached.history);
            setCurrentTable(cached.table);
            setLastExecutionMs(activeTab().result?.executionTime ?? null);
        } else if (next) restoreTabsForDb(next.name);
        else {
            const fresh = defaultTab();
            _setTabs([fresh]);
            _setActiveTabId(fresh.id);
        }
    });
};

export const disconnectDatabase = (target = connection()) => {
    if (!target) return;
    setSessions(sessions().filter((session) => session.id !== target.id));
    suspended.delete(target.id);
    if (target.id === connection()?.id) activate(null);
    else saveWorkspace(sessions(), api.connectionId());
    void api.disconnect(apiKey(), target.id).catch(() => {});
};

export const disconnectFile = (path: string) => {
    const file = sessions().find((item) => item.kind === "sqlite" && item.name === path);
    if (file) disconnectDatabase(file);
};

export const logoutUser = async () => {
    sessions().forEach(disconnectDatabase);
    saveWorkspace([], null);
    setDbFiles([]);
    localStorage.removeItem("api_key");
    setApiKey("");
    await api.logout();
    setIsAuthModalOpen(true);
};

export const refreshHealth = async () => {
    try {
        setHealth(await api.getHealth());
    } catch {
        setHealth(null);
    }
};

export const fetchDbFiles = async () => {
    const key = apiKey();
    setIsLoadingDbFiles(true);
    try {
        const files = await api.getDbFiles(key, onUnauthorized);
        if (key === apiKey()) setDbFiles(files);
    } catch (e: any) {
        if (e?.message !== "Unauthorized") pushToast("error", e?.message || "Failed to fetch db files");
        setDbFiles([]);
    } finally {
        setIsLoadingDbFiles(false);
    }
};

export const connectDatabase = async (target?: api.ConnectionTarget | api.Connection) => {
    if (isConnecting()) return;
    const existing = target && "id" in target ? target :
        target?.kind === "sqlite" ? sessions().find((item) => item.name === target.path) : undefined;
    setIsConnecting(true);
    try {
        const next = target && !("id" in target) && !existing
            ? await api.connectDb(target, apiKey(), onUnauthorized)
            : await api.currentConnection(apiKey(), onUnauthorized, existing?.id);
        if (!apiKey()) return;
        rememberConnection(next);
        const replaced = sessions().find((item) => item.name === next.name && item.id !== next.id);
        if (replaced) disconnectDatabase(replaced);
        if (!sessions().some((session) => session.id === next.id)) {
            const needsCredentials = target?.kind === "redis" && "url" in target && target.url.includes("@");
            setSessions([...sessions(), { ...next, needsCredentials }]);
        }
        if (next.id !== connection()?.id) activate(next);
        await Promise.all([isSQLite() && fetchTables(), fetchSavedQueries()]);
    } catch (error: any) {
        if (existing && error instanceof api.ConnectionUnavailable) disconnectDatabase(existing);
        throw error;
    } finally {
        setIsConnecting(false);
    }
};

export const restoreConnection = async () => {
    const key = apiKey();
    if (!key || isConnecting()) return;
    setIsConnecting(true);
    try {
        const { connections, active } = loadWorkspace();
        const results = await Promise.allSettled(connections.map(item => restoreSession(item, key, onUnauthorized)));
        if (key !== apiKey() || isAuthModalOpen()) return;
        const live: RememberedConnection[] = [];
        let selected: RememberedConnection | null = null;
        results.forEach((result, i) => {
            const previous = connections[i];
            if (result.status === "fulfilled" && result.value) {
                live.push(result.value);
                rememberConnection(result.value);
                if (previous.id === active) selected = result.value;
            } else if (previous.kind === "redis") {
                pushToast("error", `Select ${previous.name} in Saved connections to reconnect.`);
            } else if (result.status === "rejected") {
                pushToast("error", result.reason.message || "Could not restore connection");
            }
        });
        setSessions(live);
        activate(selected);
        if (selected) await Promise.all([isSQLite() && fetchTables(), fetchSavedQueries()]);
    } finally {
        setIsConnecting(false);
    }
};

export const fetchTables = async () => {
    const source = connection();
    if (!isSQLite()) return;
    try {
        const schema = await api.fetchDatabaseSchema(apiKey(), onUnauthorized);
        const next = schema.objects.filter((object) => object.object_type === "table").map((object) => object.name);
        if (source !== connection()) return;
        setDatabaseSchema(schema);
        setTables(next);
        const selected = currentTable();
        const table = selected && next.includes(selected) ? selected : next[0] || null;
        setCurrentTable(table);
    } catch (e: any) {
        if (source !== connection()) return;
        if (e?.message !== "Unauthorized") pushToast("error", e?.message || "Failed to fetch tables");
        setTables([]);
        setCurrentTable(null);
    }
};

export const loadSchema = async (selectedName: string | null) => {
    const source = connection();
    setIsMetadataLoading(true);
    setMetadataError(null);
    try {
        const database = await api.fetchDatabaseSchema(apiKey(), onUnauthorized);
        if (source !== connection()) return;
        setDatabaseSchema(database);
        const selectedObject = database.objects.find((object) => object.name === selectedName);
        if (selectedObject?.object_type === "table") {
            const schema = await api.fetchTableSchema(selectedObject.name, apiKey(), onUnauthorized);
            if (source !== connection()) return;
            setTableSchema(schema);
            setSelectedSchemaObject(selectedObject.name);
            setCurrentTable(selectedObject.name);
        } else {
            setTableSchema(null);
            setSelectedSchemaObject(selectedObject?.name || null);
        }
    } catch (error: any) {
        if (source === connection()) setMetadataError(error.message);
    } finally {
        if (source === connection()) setIsMetadataLoading(false);
    }
};

export const openSqliteInternals = async () => {
    const source = connection();
    setIsMetadataLoading(true);
    setMetadataError(null);
    try {
        const data = await api.fetchSqliteInternals(apiKey(), onUnauthorized);
        if (source === connection()) setSqliteInternals(data);
    } catch (error: any) {
        if (source === connection()) setMetadataError(error.message);
    } finally {
        if (source === connection()) setIsMetadataLoading(false);
    }
};

export const refreshMetadata = async (view: string) => {
    if (view === "internals") await openSqliteInternals();
    else if (view === "schema") await loadSchema(selectedSchemaObject() || tableSchema()?.name || null);
};

export const [savedSort, setSavedSort] = createSignal<api.SavedQuerySort>("updated");
export const [savedAllTags, setSavedAllTags] = createSignal<string[]>([]);

export const allSavedTags = createMemo(() => {
    const tags = new Set<string>(savedAllTags());
    for (const q of savedQueries()) {
        for (const t of (q.tags || "").split(",").map((s) => s.trim()).filter(Boolean)) tags.add(t);
    }
    return [...tags].sort((a, b) => a.localeCompare(b));
});

export const fetchSavedTags = async () => {
    const db = currentDbPath();
    if (!db) {
        setSavedAllTags([]);
        return;
    }
    try {
        const tags = await api.fetchSavedQueryTags(db, apiKey(), onUnauthorized);
        if (db === currentDbPath()) setSavedAllTags(tags);
    } catch {
        // Keep page-derived tags as fallback; don't toast on tags-only failure.
    }
};

export const fetchSavedQueries = async () => {
    const db = currentDbPath();
    if (!db) {
        setSavedQueries([]);
        return;
    }
    setIsLoadingSavedQueries(true);
    try {
        const queries = await api.fetchSavedQueries(db, apiKey(), { search: savedSearch(), tag: savedTag(), sort: savedSort() }, onUnauthorized);
        if (db === currentDbPath()) setSavedQueries(queries);
    } catch (e: any) {
        if (e?.message !== "Unauthorized") pushToast("error", e?.message || "Failed to fetch saved queries");
        setSavedQueries([]);
    } finally {
        setIsLoadingSavedQueries(false);
    }
};

export const saveQuery = async (name: string, sql: string, tags: string, idToUpdate?: number) => {
    const db = currentDbPath();
    if (!db) throw new Error("No database connected");
    if (idToUpdate) {
        const updated = await api.updateSavedQuery(idToUpdate, { name, query: sql, tags }, apiKey(), onUnauthorized);
        setSavedQueries((prev) => prev.map((q) => (q.id === idToUpdate ? updated : q)));
        void fetchSavedTags();
        return updated;
    }
    const created = await api.createSavedQuery(db, name, sql, apiKey(), tags, onUnauthorized);
    setSavedQueries((prev) => [created, ...prev]);
    void fetchSavedTags();
    return created;
};

export const duplicateSavedQuery = async (id: number) => {
    const db = currentDbPath();
    if (!db) throw new Error("No database connected");
    const orig = savedQueries().find((q) => q.id === id);
    if (!orig) throw new Error("Saved query not found");
    const created = await api.createSavedQuery(db, `${orig.name} (copy)`, orig.query, apiKey(), orig.tags, onUnauthorized);
    setSavedQueries((prev) => [created, ...prev]);
    void fetchSavedTags();
    return created;
};

export const removeSavedQuery = async (id: number) => {
    await api.deleteSavedQuery(id, apiKey(), onUnauthorized);
    setSavedQueries((prev) => prev.filter((q) => q.id !== id));
    void fetchSavedTags();
};

export const updateTab = (id: string, patch: Partial<QueryTab>) => {
    setTabs((prev) => prev.map((t) => {
        if (t.id !== id) return t;
        const edited = patch.sql !== undefined && patch.sql !== t.sql;
        return { ...t, ...(edited && { preview: undefined, redisPages: undefined }), ...patch };
    }));
};

export const updateActiveTab = (patch: Partial<QueryTab>) => updateTab(activeTabId(), patch);

export const addTab = (sql = "", name?: string) => {
    const existing = new Set(tabs().map((t) => t.name));
    let n = tabs().length + 1;
    while (existing.has(`${engine().editor} ${n}`)) n++;
    const tab: QueryTab = { id: uid(), name: name || `${engine().editor} ${n}`, sql, result: null, page: 1, pageSize: 100 };
    batch(() => {
        setTabs((prev) => [...prev, tab]);
        setActiveTabId(tab.id);
    });
};

export const closeTabs = (ids: string[], fallbackId?: string) => {
    const closing = new Set(ids);
    const next = tabs().filter(tab => !closing.has(tab.id));
    if (next.length === tabs().length) return;
    if (!next.length) next.push(defaultTab());
    batch(() => {
        setTabs(next);
        if (closing.has(activeTabId())) {
            const fallback = next.find(tab => tab.id === fallbackId) ?? next[next.length - 1];
            setActiveTabId(fallback.id);
        }
    });
};

export const runQuery = (sqlOverride?: string, pageOverride?: number) => executeQuery(sqlOverride, pageOverride);

// Store commands, not replies. Previous must replay the actual cursor or stream ID.
export const runRedisPage = (target: "first" | "previous" | { next: string }) => {
    const pages = activeTab().redisPages;
    if (!pages || !isRedis()) return;
    const history = typeof target === "string"
        ? pages.slice(0, target === "first" ? 1 : -1)
        : [...pages, target.next];
    if (history.length) return executeQuery(history.at(-1), undefined, history);
};

async function executeQuery(sqlOverride?: string, pageOverride?: number, redisPages?: string[]) {
    const tab = activeTab();
    const sql = (sqlOverride ?? tab.sql).trim();
    const source = connection();
    if (!source || !sql || isQuerying() || isConnecting()) return;
    const setResult = (result: QueryResult) => {
        if (connection() !== source) return;
        const patch: Partial<QueryTab> = { result, executedSql: sql };
        if (source.kind === "redis") {
            // An edit during the request may have turned the preview into a draft.
            const preview = tabs().find(item => item.id === tab.id)?.preview;
            patch.redisPages = preview && !result.error
                ? redisPages ?? (sql === preview ? [sql] : undefined)
                : undefined;
        }
        updateTab(tab.id, patch);
    };
    const pageSize = tab.pageSize;
    const page = pageOverride ?? 1;
    const offset = (page - 1) * pageSize;
    setIsQuerying(true);
    updateActiveTab({ page });
    const startTime = performance.now();
    try {
        const data = await engines[source.kind].execute(sql, apiKey(), { limit: pageSize, offset }, onUnauthorized);
        if (source !== connection()) return;
        setLastExecutionMs(data.executionTime ?? performance.now() - startTime);
        setResult(data);
        setQueryHistory((prev) => [{ sql, at: Date.now() }, ...prev].slice(0, 50));
        if (source.kind === "redis") {
            if (data.refreshKeys) refreshRedisKeys((n) => n + 1);
            return;
        }
        const lower = sql.toLowerCase();
        if (/^\s*(create|drop|alter)\s+(table|view|index|trigger)\b/.test(lower)) {
            await fetchTables();
        }
    } catch (error: any) {
        if (source !== connection()) return;
        // A failed page request should leave the current page available to retry.
        if (!redisPages) setResult({
            columns: [],
            rows: [],
            executionTime: performance.now() - startTime,
            error: error.message,
        });
        pushToast("error", error.message);
    } finally {
        setIsQuerying(false);
    }
}

export const openPreview = async (name: string, sql: string) => {
    if (isConnecting() || isQuerying()) return;
    // Restored tabs only have a name and text. Reuse an exact match and
    // never run modified editor contents when a tree item is clicked.
    const existing = tabs().find(tab => tab.sql === sql && (tab.preview === sql || tab.name === name));
    if (existing) setActiveTabId(existing.id);
    else addTab(sql, name);
    updateActiveTab({ preview: sql });
    await runQuery(sql, 1);
};

export const openTablePreview = (name: string) => {
    if (tables().includes(name)) setCurrentTable(name);
    return openPreview(name, `SELECT * FROM ${quoteIdentifier(name)}`);
};
