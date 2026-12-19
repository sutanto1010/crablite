import { createSignal } from "solid-js";
import * as api from "./api";

const workspaceKey = "crablite:workspace";
const maxSessions = 32;

export type RememberedConnection = api.Connection & { needsCredentials?: boolean };
type Entry = RememberedConnection | { id: string; kind?: undefined };
type Workspace = { active: string | null; connections: Entry[] };

// A reload belongs to the current window. A new window starts from the last
// workspace used in this browser, without changing other windows' active IDs.
export function saveWorkspace(connections: RememberedConnection[], active: string | null) {
    // Only store fields from the server's credential-free connection description.
    const entries = connections.filter(validConnection).map(({ id, kind, name, needsCredentials }) => ({ id, kind, name, needsCredentials }));
    const snapshot = JSON.stringify({ active, connections: entries });
    sessionStorage.setItem(workspaceKey, snapshot);
    sessionStorage.removeItem("sessions");
    sessionStorage.removeItem("sqlite-path");
    try {
        localStorage.setItem(workspaceKey, snapshot);
        localStorage.removeItem("last-db-file");
    } catch {
        // Keep the current window usable if durable storage is full.
    }
}

// Older versions stored only session IDs and the last SQLite file.
function legacyWorkspace(): Workspace {
    const active = api.connectionId();
    const path = active ? sessionStorage.getItem("sqlite-path") : localStorage.getItem("last-db-file");
    let ids: unknown;
    try { ids = JSON.parse(sessionStorage.getItem("sessions") || "[]"); } catch {}
    const previous = new Set<string>(Array.isArray(ids) ? ids.filter(id => typeof id === "string") : []);
    if (active) previous.add(active);
    const connections: Entry[] = [...previous].slice(-maxSessions).map(id => ({ id }));
    const current = connections.findIndex(item => item.id === active);
    if (path) {
        const file = { id: active ?? "", kind: "sqlite" as const, name: path };
        if (current < 0) connections.push(file);
        else connections[current] = file;
    }
    return { active: active ?? (path ? "" : null), connections };
}

// Saved connections outlive live sessions. Never persist the submitted Redis URL.
const savedKey = "crablite:connections";
export type SavedConnection = Pick<api.Connection, "kind" | "name">;

function isRedisAddress(name: string) {
    if (typeof name !== "string" || !/^rediss?:\/\/[^@/?#\s]+\/\d+$/.test(name)) return false;
    try {
        const address = new URL(name);
        return !!address.hostname && !address.username && !address.password;
    } catch {
        return false;
    }
}

function validTarget(item: SavedConnection) {
    if (!item || typeof item.name !== "string" || !item.name) return false;
    return item.kind === "sqlite" || (item.kind === "redis" && isRedisAddress(item.name));
}

function readSaved(): SavedConnection[] {
    try {
        const items = JSON.parse(localStorage.getItem(savedKey) ?? "[]");
        if (Array.isArray(items)) return items.filter(validTarget);
    } catch {}
    return [];
}

const [savedConnections, setSavedConnections] = createSignal(readSaved());
export { savedConnections };
window.addEventListener("storage", event => {
    if (event.key === savedKey || event.key === null) setSavedConnections(readSaved());
});

function writeSaved(list: SavedConnection[]) {
    setSavedConnections(list);
    try {
        localStorage.setItem(savedKey, JSON.stringify(list));
    } catch {
        // A full storage quota must not prevent a successful connection.
        console.warn("Could not persist saved connections in this browser.");
    }
}

export function rememberConnection({ kind, name }: SavedConnection) {
    if (!validTarget({ kind, name }) || savedConnections().some(item => item.name === name)) return;
    writeSaved([...savedConnections(), { kind, name }]);
}

export function removeConnection(name: string) {
    writeSaved(savedConnections().filter(item => item.name !== name));
}

export function renameSavedFile(from: string, to: string) {
    if (!savedConnections().some(item => item.name === from)) return;
    const others = savedConnections().filter(item => item.name !== from && item.name !== to);
    writeSaved([...others, { kind: "sqlite", name: to }]);
}

function validConnection(entry: RememberedConnection) {
    return validTarget(entry) && typeof entry.id === "string" && !!entry.id;
}

export function loadWorkspace(): Workspace {
    try {
        const stored = sessionStorage.getItem(workspaceKey)
            ?? (api.connectionId() ? null : localStorage.getItem(workspaceKey));
        if (stored) {
            const { active, connections } = JSON.parse(stored);
            if (Array.isArray(connections)) {
                // A saved entry may have been removed from another window.
                const names = new Set(savedConnections().map(item => item.name));
                const entries = connections.filter((item: RememberedConnection) => validConnection(item) && names.has(item.name));
                return { active, connections: entries.slice(-maxSessions) };
            }
        }
    } catch {
        // Ignore corrupt or unavailable snapshots.
    }
    return legacyWorkspace();
}

export async function restoreSession(item: Entry, key: string, unauthorized: () => void): Promise<RememberedConnection | null> {
    if (item.id) {
        try {
            const live = await api.currentConnection(key, unauthorized, item.id);
            return { ...live, needsCredentials: item.kind ? item.needsCredentials : live.kind === "redis" };
        } catch (error) {
            if (!(error instanceof api.ConnectionUnavailable)) throw error;
        }
    }
    // An expired ID must never create a missing file or reopen an authenticated
    // Redis connection as a different, anonymous user.
    if (!item.kind || item.needsCredentials) return null;
    const target: api.ConnectionTarget = item.kind === "sqlite"
        ? { kind: "sqlite", path: item.name }
        : { kind: "redis", url: item.name };
    return api.connectDb(target, key, unauthorized);
}
