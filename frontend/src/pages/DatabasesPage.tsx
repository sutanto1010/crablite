import { Component, For, Show, createSignal, createEffect, on } from "solid-js";
import { useNavigate } from "@solidjs/router";
import * as api from "../lib/api";
import Icon from "../components/Icon";
import Dialog from "../components/Dialog";
import {
  apiKey,
  dbFiles,
  isLoadingDbFiles,
  fetchDbFiles,
  currentDbPath,
  connection,
  isConnecting,
  disconnectDatabase,
  connectDatabase,
  pushToast,
} from "../lib/store";

const formatSize = (bytes: number) => {
  if (!bytes) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let size = bytes;
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024;
    unit++;
  }
  return `${size.toFixed(size >= 10 || unit === 0 ? 0 : 1)} ${units[unit]}`;
};

const DatabasesPage: Component = () => {
  const navigate = useNavigate();
  const [engine, setEngine] = createSignal<api.Connection["kind"]>(connection()?.kind ?? "sqlite");
  const [url, setUrl] = createSignal("");
  const [showUrl, setShowUrl] = createSignal(false);
  const [filter, setFilter] = createSignal("");
  const [newName, setNewName] = createSignal("");
  const [creating, setCreating] = createSignal(false);
  const [renaming, setRenaming] = createSignal<string | null>(null);
  const [renameValue, setRenameValue] = createSignal("");
  const [uploading, setUploading] = createSignal(false);
  const [busy, setBusy] = createSignal<string | null>(null);

  createEffect(on([apiKey, engine], () => {
    if (apiKey() && engine() === "sqlite") void fetchDbFiles();
  }));

  const files = () => {
    const q = filter().trim().toLowerCase();
    return dbFiles().filter((f) => !q || f.path.toLowerCase().includes(q));
  };

  const connect = async (target: api.ConnectionTarget) => {
    if (isConnecting()) return;
    try {
      await connectDatabase(target);
      setUrl("");
      pushToast("success", `Connected to ${currentDbPath()}`);
      navigate("/");
    } catch (e: any) {
      pushToast("error", e?.message || "Connect failed");
    }
  };

  const create = async () => {
    const name = newName().trim();
    if (!name || isConnecting()) return;
    const path = name.endsWith(".db") ? name : `${name}.db`;
    setCreating(true);
    try {
      await connectDatabase({ kind: "sqlite", path, create: true });
      setNewName("");
      await fetchDbFiles();
      pushToast("success", `Created ${path}`);
      navigate("/");
    } catch (e: any) {
      pushToast("error", e?.message || "Create failed");
    } finally {
      setCreating(false);
    }
  };

  const remove = async (path: string) => {
    if (!window.confirm(`Delete database file "${path}"? This cannot be undone.`)) return;
    setBusy(path);
    try {
      await api.deleteDbFile(path, apiKey());
      if (currentDbPath() === path) disconnectDatabase();
      await fetchDbFiles();
      pushToast("success", `Deleted ${path}`);
    } catch (e: any) {
      pushToast("error", e?.message || "Delete failed");
    } finally {
      setBusy(null);
    }
  };

  const commitRename = async (from: string) => {
    const to = renameValue().trim();
    if (!to || to === from) {
      setRenaming(null);
      return;
    }
    setBusy(from);
    try {
      await api.renameDbFile(from, to.endsWith(".db") ? to : `${to}.db`, apiKey());
      if (currentDbPath() === from) disconnectDatabase();
      setRenaming(null);
      await fetchDbFiles();
      pushToast("success", `Renamed to ${to}`);
    } catch (e: any) {
      pushToast("error", e?.message || "Rename failed");
    } finally {
      setBusy(null);
    }
  };

  const upload = async (file: File | undefined) => {
    if (!file) return;
    const fallback = file.name.endsWith(".db") ? file.name : `${file.name}.db`;
    const path = window.prompt("Upload as path (relative .db path):", fallback);
    if (!path) return;
    setUploading(true);
    try {
      const data = await file.arrayBuffer();
      await api.uploadDbFile(path.trim(), data, apiKey());
      if (currentDbPath() === path.trim()) disconnectDatabase();
      await fetchDbFiles();
      pushToast("success", `Uploaded ${path.trim()}`);
    } catch (e: any) {
      pushToast("error", e?.message || "Upload failed");
    } finally {
      setUploading(false);
    }
  };

  return (
    <div class="flex min-h-0 flex-1 flex-col gap-4 overflow-auto p-4 sm:p-6">
      <div class="flex flex-wrap items-center gap-3">
        <h1 class="text-xl font-semibold tracking-tight">Databases</h1>
        <Show when={connection()}>
          <div class="ml-auto flex min-w-0 items-center gap-2 text-xs">
            <span class="size-2 shrink-0 rounded-full bg-success" />
            <button class="truncate font-mono hover:underline" title="Open workspace" onClick={() => navigate("/")}>{currentDbPath()}</button>
            <button class="btn btn-outline btn-sm" onClick={disconnectDatabase} disabled={isConnecting()}>Disconnect</button>
          </div>
        </Show>
      </div>
      <div class="flex gap-2 border-b" role="group" aria-label="Database type">
        <For each={["sqlite", "redis"] as const}>
          {(kind) => (
            <button class="tab-btn" data-active={engine() === kind} aria-pressed={engine() === kind}
              onClick={() => setEngine(kind)} disabled={isConnecting()}>
              <Icon name={kind === "sqlite" ? "database" : "cable"} class="size-4" />
              {kind === "sqlite" ? "SQLite" : "Redis"}
            </button>
          )}
        </For>
      </div>
      <Show when={engine() === "redis"}>
        <form class="card max-w-2xl space-y-4 p-5" onSubmit={(event) => {
          event.preventDefault();
          void connect({ kind: "redis", url: url().trim() });
        }}>
          <div>
            <h2 class="font-semibold">Connect to Redis</h2>
            <p class="mt-1 text-sm text-muted-foreground">Use an address reachable from the Crablite server. Use rediss:// for TLS.</p>
          </div>
          <div>
            <label for="redis-url" class="mb-1.5 block text-sm font-medium">Redis URL</label>
            <div class="flex gap-2">
              <input id="redis-url" required type={showUrl() ? "text" : "password"} autocomplete="off" spellcheck={false}
                class="input input-mono min-w-0 flex-1" placeholder="redis://localhost:6379/0" value={url()}
                onInput={(e) => setUrl(e.currentTarget.value)} />
              <button type="button" class="btn btn-outline" onClick={() => setShowUrl(!showUrl())}>{showUrl() ? "Hide" : "Show"}</button>
            </div>
            <p class="mt-2 text-xs leading-5 text-muted-foreground">
              For password access, use <code class="break-all">redis://user:password@host:6379/0</code>. The final number selects the database.
            </p>
          </div>
          <button type="submit" class="btn btn-default" disabled={!url().trim() || isConnecting()}>
            <Icon name="cable" class="size-4" /> {isConnecting() ? "Connecting…" : "Connect"}
          </button>
        </form>
      </Show>
      <Show when={engine() === "sqlite"}>
        <div class="flex flex-wrap items-center gap-2">
          <h2 class="font-semibold">SQLite files</h2>
          <div class="ml-auto flex items-center gap-2">
            <input class="input h-9 w-48" placeholder="Filter files…" value={filter()} onInput={(e) => setFilter(e.currentTarget.value)} aria-label="Filter database files" />
            <button type="button" class="btn btn-ghost btn-sm btn-icon" onClick={() => fetchDbFiles()} title="Refresh" aria-label="Refresh database files">
              <Icon name="refresh" class="size-4" />
            </button>
          </div>
        </div>

        <div class="card flex flex-wrap items-center gap-2 p-3">
          <input
            class="input h-9 min-w-48 flex-1 font-mono"
            placeholder="new-database.db"
            value={newName()}
            onInput={(e) => setNewName(e.currentTarget.value)}
            onKeyDown={(e) => e.key === "Enter" && create()}
            aria-label="New database name"
          />
          <button type="button" class="btn btn-default btn-sm" onClick={create} disabled={isConnecting() || creating() || !newName().trim()}>
            <Icon name="add" class="size-4" /> {creating() ? "Creating…" : "Create & connect"}
          </button>
          <label class="btn btn-outline btn-sm cursor-pointer">
            <Icon name="upload" class="size-4" /> {uploading() ? "Uploading…" : "Upload .db"}
            <input type="file" accept=".db,application/octet-stream" class="sr-only" onChange={(e) => upload(e.currentTarget.files?.[0])} disabled={uploading()} />
          </label>
        </div>

        <Show when={isLoadingDbFiles()}>
          <div class="grid flex-1 place-items-center text-muted-foreground" role="status">
            <p>Loading database files…</p>
          </div>
        </Show>

        <Show when={!isLoadingDbFiles() && files().length === 0}>
          <div class="grid flex-1 place-items-center rounded-md border border-dashed border-border p-8 text-center">
            <div>
              <Icon name="database" class="mx-auto mb-2 size-8 text-muted-foreground" />
              <p class="text-sm font-medium">No database files found</p>
              <p class="mt-1 text-xs text-muted-foreground">Create one above or upload an existing .db file.</p>
            </div>
          </div>
        </Show>

        <Show when={!isLoadingDbFiles() && files().length > 0}>
          <div class="overflow-auto rounded-lg border border-border">
            <table class="data-table">
              <thead>
                <tr>
                  <th scope="col">Path</th>
                  <th scope="col">Size</th>
                  <th scope="col">Modified</th>
                  <th scope="col"><span class="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                <For each={files()}>
                  {(file) => (
                    <tr data-selected={currentDbPath() === file.path}>
                      <td>
                        <div class="flex items-center gap-2 font-mono">
                          <Icon name="database" class="size-4 shrink-0 text-primary" />
                          <span class="truncate" title={file.path}>{file.path}</span>
                          <Show when={currentDbPath() === file.path}>
                            <span class="badge badge-primary">connected</span>
                          </Show>
                        </div>
                      </td>
                      <td class="font-mono">{formatSize(file.size_bytes)}</td>
                      <td class="font-mono">{file.modified_at ? new Date(Number(file.modified_at) * 1000).toLocaleString() : "—"}</td>
                      <td>
                        <div class="flex items-center justify-end gap-1">
                          <button type="button" class="btn btn-default btn-sm" onClick={() => connect({ kind: "sqlite", path: file.path })} disabled={isConnecting() || busy() === file.path}>
                            Connect
                          </button>
                          <button type="button" class="btn btn-ghost btn-sm" onClick={() => { setRenaming(file.path); setRenameValue(file.path); }}>
                            Rename
                          </button>
                          <button type="button" class="btn btn-ghost btn-sm text-destructive" onClick={() => remove(file.path)} disabled={busy() === file.path} aria-label={`Delete ${file.path}`}>
                            <Icon name="delete" class="size-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
          </div>
        </Show>

      </Show>

      <Dialog
        open={renaming() !== null}
        onClose={() => setRenaming(null)}
        title="Rename database file"
        icon="edit"
        footer={
          <>
            <button type="button" class="btn btn-ghost" onClick={() => setRenaming(null)}>Cancel</button>
            <button type="button" class="btn btn-default" onClick={() => renaming() && commitRename(renaming()!)}>Rename</button>
          </>
        }
      >
        <label class="mb-1.5 block text-xs font-medium uppercase tracking-wider text-muted-foreground" for="rename-path">
          New path
        </label>
        <input id="rename-path" class="input input-mono w-full" value={renameValue()} onInput={(e) => setRenameValue(e.currentTarget.value)} placeholder="renamed.db" />
      </Dialog>
    </div>
  );
};

export default DatabasesPage;
