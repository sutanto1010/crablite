import { Component, For, Show, createMemo, createSignal, createResource, onCleanup } from "solid-js";
import { A, useLocation, useNavigate } from "@solidjs/router";
import {
  apiKey, connection, connectDatabase, currentDbPath, databaseSchema, dbFiles, disconnectDatabase,
  fetchDbFiles, fetchTables, isConnecting, isQuerying, openTablePreview, pushToast, refreshRedisKeys,
  sessions, setExplorerOpen, setIsAuthModalOpen, wideLayout, activeTab, quoteIdentifier,
} from "../lib/store";
import { fetchTableSchema, type Connection, type SchemaObject } from "../lib/api";
import { removeConnection, savedConnections } from "../lib/workspace";
import EngineIcon from "./EngineIcon";
import RedisExplorer from "./RedisExplorer";
import Icon from "./Icon";

const groups = [
  { type: "table", title: "Tables", icon: "table", color: "text-emerald-600 dark:text-emerald-400" },
  { type: "view", title: "Views", icon: "visibility", color: "text-violet-500" },
  { type: "index", title: "Indexes", icon: "format_list_numbered", color: "text-blue-500" },
  { type: "trigger", title: "Triggers", icon: "bolt", color: "text-amber-500" },
] as const;

const hideDrawer = () => { if (!wideLayout()) setExplorerOpen(false); };

const TreeObject: Component<{ item: SchemaObject; group: typeof groups[number] }> = (props) => {
  const navigate = useNavigate();
  const [expanded, setExpanded] = createSignal(false);
  const name = props.item.name;
  const schema = `/schema?object=${encodeURIComponent(name)}`;
  const [columns] = createResource(() => expanded() && name, async (table) => {
    try {
      return (await fetchTableSchema(table, apiKey(), () => setIsAuthModalOpen(true))).columns;
    } catch (e: any) {
      pushToast("error", e.message);
      setExpanded(false);
    }
  });
  const browse = () => {
    hideDrawer();
    navigate("/");
    void openTablePreview(name);
  };

  return (
    <>
      <div class="tree-row group pl-8" data-active={activeTab().preview === `SELECT * FROM ${quoteIdentifier(name)}`}>
        <Show when={props.group.type === "table"} fallback={<span class="size-4" />}>
          <button aria-expanded={expanded()} aria-label={`Columns of ${name}`} onClick={() => setExpanded(!expanded())}>
            <Icon name="chevron_right" class={`size-4 ${expanded() ? "rotate-90" : ""}`} />
          </button>
        </Show>
        <button class="flex min-w-0 flex-1 items-center gap-1.5" title={name} disabled={isQuerying() || isConnecting()}
          onClick={() => props.group.type === "table" || props.group.type === "view" ? browse() : navigate(schema)}>
          <Icon name={props.group.icon} class={`size-4 ${props.group.color}`} />
          <span class="truncate">{name}</span>
        </button>
        <A href={schema} class="flex opacity-0 group-hover:opacity-100 focus:opacity-100" title={`Schema of ${name}`}><Icon name="schema" class="size-4" /></A>
      </div>
      <Show when={expanded()}>
        <Show when={columns.loading}><p class="pl-16 text-xs text-muted-foreground">Loading…</p></Show>
        <For each={columns()}>{(column) =>
          <div class="tree-row pl-16 text-xs" title={column.name}>
            <Icon name={column.primary_key_position ? "key" : "table_rows"} class={`size-3.5 ${column.primary_key_position ? "text-amber-500" : "text-muted-foreground"}`} />
            <span class="truncate">{column.name}</span>
            <span class="ml-auto max-w-20 truncate text-[10px] text-muted-foreground">{column.declared_type}</span>
          </div>
        }</For>
      </Show>
    </>
  );
};

const ObjectTree: Component<{ filter: string }> = (props) => (
  <For each={groups}>{(group) => {
    const [open, setOpen] = createSignal(group.type === "table");
    const objects = createMemo(() => databaseSchema()?.objects.filter(item =>
      item.object_type === group.type && item.name.toLowerCase().includes(props.filter)) ?? []);
    const expanded = () => !!props.filter || open();
    return (
      <Show when={!props.filter || objects().length}>
        <button class="tree-row pl-5" aria-expanded={expanded()} onClick={() => setOpen(!open())}>
          <Icon name="chevron_right" class={`size-4 ${expanded() ? "rotate-90" : ""}`} />
          <Icon name={group.icon} class={`size-4 ${group.color}`} />
          {group.title}<span class="text-xs text-muted-foreground">{objects().length}</span>
        </button>
        <Show when={expanded()}>
          <For each={objects()} fallback={<p class="py-1 pl-11 text-xs text-muted-foreground">No {group.title.toLowerCase()}</p>}>
            {(item) => <TreeObject group={group} item={item} />}
          </For>
        </Show>
      </Show>
    );
  }}</For>
);

const widthKey = "crablite:explorer-width";
const defaultWidth = 256;
const minWidth = 216;

function savedWidth() {
  try {
    const width = Number(localStorage.getItem(widthKey));
    if (Number.isFinite(width) && width >= minWidth) return width;
  } catch { /* Storage is optional. */ }
  return defaultWidth;
}

const ExplorerSidebar: Component = () => {
  const [preferredWidth, setPreferredWidth] = createSignal(savedWidth());
  const [viewport, setViewport] = createSignal(window.innerWidth);
  const maxWidth = () => Math.min(640, Math.floor(viewport() / 2));
  const width = () => Math.min(preferredWidth(), maxWidth());
  const trackViewport = () => setViewport(window.innerWidth);
  window.addEventListener("resize", trackViewport);
  onCleanup(() => window.removeEventListener("resize", trackViewport));

  let dragOffset = 0;
  function resize(value: number) {
    setPreferredWidth(Math.max(minWidth, Math.min(maxWidth(), Math.round(value))));
  }
  function saveWidth() {
    try { localStorage.setItem(widthKey, String(preferredWidth())); } catch { /* Keep the in-memory width. */ }
  }

  const navigate = useNavigate();
  const location = useLocation();
  const [search, setSearch] = createSignal("");
  const [collapsed, setCollapsed] = createSignal("");
  const filter = () => search().trim().toLowerCase();
  const saved = createMemo(() => apiKey() ? savedConnections().filter(item =>
    !sessions().some(session => session.name === item.name) && item.name.toLowerCase().includes(filter())) : []);
  const files = createMemo(() => dbFiles().filter(file =>
    !sessions().some(item => item.name === file.path) &&
    !saved().some(item => item.name === file.path) && file.path.toLowerCase().includes(filter())));

  async function open(target: Connection | { kind: "sqlite"; path: string }) {
    try {
      await connectDatabase(target);
      setCollapsed("");
      setSearch("");
      navigate("/");
      hideDrawer();
    } catch (e: any) {
      pushToast("error", e.message);
    }
  }

  function refresh() {
    if (!apiKey()) return setIsAuthModalOpen(true);
    void fetchDbFiles();
    if (connection()?.kind === "sqlite") void fetchTables();
    else refreshRedisKeys(n => n + 1);
  }

  return (
    <aside id="connections" aria-label="Connections" class="explorer" style={{ width: wideLayout() ? `${width()}px` : undefined }}>
      <div class="pane-title">
        Connections
        <A href="/databases" title="Add connection" class="tool ml-auto" onClick={hideDrawer}><Icon name="add" class="size-4" /></A>
        <button class="tool" onClick={refresh} aria-label="Refresh connections" title="Refresh"><Icon name="refresh" class="size-4" /></button>
        <button class="tool" aria-label="Collapse sidebar" title="Collapse sidebar" onClick={() => setExplorerOpen(false)}><Icon name="chevron_left" class="size-4" /></button>
      </div>
      <label class="relative m-2 flex items-center">
        <Icon name="search" class="absolute left-2 size-4 text-muted-foreground" />
        <input class="input h-8 pl-7 text-xs" type="search" aria-label="Filter connections and objects" placeholder="Search connections, objects…" value={search()} onInput={e => setSearch(e.currentTarget.value)} />
      </label>
      <div class="min-h-0 flex-1 overflow-auto px-1 pb-3">
        <For each={sessions()}>{(item) => {
          const active = () => item.id === connection()?.id;
          const expanded = () => active() && collapsed() !== item.id;
          const toggle = () => {
            if (!active() || location.pathname !== "/") return open(item);
            setCollapsed(expanded() ? item.id : "");
          };
          return (
            <Show when={active() || item.name.toLowerCase().includes(filter())}>
              <div class="tree-row group" data-active={active()}>
                <button class="flex min-w-0 flex-1 items-center gap-1.5" aria-expanded={expanded()} disabled={isConnecting()} title={item.name} onClick={toggle}>
                  <Icon name="chevron_right" class={`size-4 ${expanded() ? "rotate-90" : ""}`} />
                  <EngineIcon kind={item.kind} />
                  <span class="truncate font-medium">{item.name}</span>
                  <span class="size-1.5 shrink-0 rounded-full bg-success" />
                </button>
                <button class="flex opacity-50 hover:opacity-100" disabled={isConnecting()} aria-label={`Disconnect ${item.name}`} title="Disconnect"
                  onClick={() => disconnectDatabase(item)}><Icon name="close" class="size-3.5" /></button>
              </div>
              <Show when={expanded()}>
                <Show when={item.kind === "sqlite"} fallback={<div class="px-2 py-2"><RedisExplorer /></div>}>
                  <ObjectTree filter={currentDbPath().toLowerCase().includes(filter()) ? "" : filter()} />
                </Show>
              </Show>
            </Show>
          );
        }}</For>
        <Show when={saved().length}>
          <p class="px-2 pt-4 pb-1 text-[11px] font-semibold text-muted-foreground">Saved connections</p>
          <For each={saved()}>{item =>
            <div class="tree-row group">
              <button class="flex min-w-0 flex-1 items-center gap-1.5" title={`Open ${item.name}`} disabled={isConnecting()}
                onClick={() => {
                  if (item.kind === "sqlite") return open({ kind: "sqlite", path: item.name });
                  navigate("/databases", { state: { redisAddress: item.name } });
                  hideDrawer();
                }}>
                <Icon name="chevron_right" class="size-4" /><EngineIcon kind={item.kind} />
                <span class="truncate">{item.name}</span>
              </button>
              <button class="opacity-50 hover:text-destructive hover:opacity-100" disabled={isConnecting()}
                aria-label={`Remove connection ${item.name}`} title="Remove from saved connections"
                onClick={() => removeConnection(item.name)}>
                <Icon name="delete" class="size-4" />
              </button>
            </div>
          }</For>
        </Show>
        <Show when={files().length}>
          <p class="px-2 pt-4 pb-1 text-[11px] font-semibold text-muted-foreground">SQLite files</p>
          <For each={files()}>{file =>
            <button class="tree-row" title={`Open ${file.path}`} disabled={isConnecting()} onClick={() => open({ kind: "sqlite", path: file.path })}>
              <Icon name="chevron_right" class="size-4" /><EngineIcon kind="sqlite" /><span class="truncate">{file.path}</span>
            </button>
          }</For>
        </Show>
        <Show when={!sessions().length && !saved().length && !files().length}>
          <p class="p-3 text-xs text-muted-foreground">{filter() ? "No matching files" : "No open connections"}</p>
        </Show>
      </div>
      <A class="flex items-center gap-2 border-t px-4 py-3 text-xs font-medium text-muted-foreground hover:bg-accent" href="/databases" onClick={hideDrawer}>
        <Icon name="database" class="size-4" />Manage databases
      </A>
      <Show when={wideLayout()}>
        <div class="explorer-resizer" role="separator" tabindex="0" aria-label="Connections width"
          aria-controls="connections" aria-orientation="vertical" aria-valuemin={minWidth} aria-valuemax={maxWidth()}
          aria-valuenow={width()} aria-valuetext={`${width()} pixels`} title="Drag to resize connections. Double-click to reset."
          onPointerDown={e => {
            if (!e.isPrimary || e.button !== 0) return;
            dragOffset = e.clientX - width();
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={e => {
            if (e.currentTarget.hasPointerCapture(e.pointerId)) resize(e.clientX - dragOffset);
          }}
          onLostPointerCapture={saveWidth}
          onDblClick={() => { resize(defaultWidth); saveWidth(); }}
          onKeyDown={e => {
            switch (e.key) {
              case "ArrowLeft": resize(width() - 16); break;
              case "ArrowRight": resize(width() + 16); break;
              case "Home": resize(minWidth); break;
              case "End": resize(maxWidth()); break;
              default: return;
            }
            e.preventDefault();
            saveWidth();
          }} />
      </Show>
    </aside>
  );
};

export default ExplorerSidebar;
