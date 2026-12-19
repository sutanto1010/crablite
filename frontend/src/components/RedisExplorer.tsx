import { Component, For, Show, createEffect, createSignal, on, onCleanup } from "solid-js";
import { useNavigate } from "@solidjs/router";
import { scanKeys, type RedisKey } from "../lib/api";
import { activeTab, apiKey, isQuerying, redisRevision, openPreview, setIsAuthModalOpen, setExplorerOpen, wideLayout, addTab } from "../lib/store";
import Icon from "./Icon";

const RedisExplorer: Component = () => {
  const navigate = useNavigate();
  const workspace = () => {
    navigate("/");
    if (!wideLayout()) setExplorerOpen(false);
  };
  const [pattern, setPattern] = createSignal("");
  const [keys, setKeys] = createSignal<RedisKey[]>([]);
  const [cursor, setCursor] = createSignal("0");
  const [loading, setLoading] = createSignal(false);
  const [error, setError] = createSignal("");
  let revision = 0;
  let scannedPattern = "";

  const load = async (more = false) => {
    const request = ++revision;
    const filter = pattern();
    const append = more && scannedPattern === filter;
    setLoading(true);
    setError("");
    try {
      const page = await scanKeys(filter, append ? cursor() : "0", apiKey(), () => setIsAuthModalOpen(true));
      if (request !== revision) return;
      scannedPattern = filter;
      const unique = new Map((append ? keys() : []).map((key) => [key.preview, key]));
      for (const key of page.keys) unique.set(key.preview, key);
      setKeys([...unique.values()].sort((a, b) => a.name.localeCompare(b.name)));
      setCursor(page.cursor);
    } catch (err: any) {
      if (request === revision) setError(err.message);
    } finally {
      if (request === revision) setLoading(false);
    }
  };

  createEffect(on(redisRevision, () => void load()));
  onCleanup(() => { revision++; });

  return (
    <section aria-label="Redis keys" class="flex min-h-0 flex-col gap-2">
      <div class="flex items-center justify-between">
        <h2 class="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Keys ({keys().length}{cursor() !== "0" ? "+" : ""})
        </h2>
        <button class="tool ml-auto" aria-label="New string key" title="Draft a new string key" onClick={() => {
          workspace();
          addTab('SET "key" "value" NX', "New key");
        }}><Icon name="add" class="size-4" /></button>
        <button type="button" class="btn btn-ghost btn-sm btn-icon" onClick={() => load()} aria-label="Refresh keys" title="Refresh keys">
          <Icon name="refresh" class="size-4" />
        </button>
      </div>
      <form class="flex gap-1" onSubmit={(e) => { e.preventDefault(); void load(); }}>
        <input class="input input-mono h-8 min-w-0 flex-1 text-xs" aria-label="Redis key pattern" placeholder="Match user:*"
          value={pattern()} onInput={(e) => setPattern(e.currentTarget.value)} />
        <button class="btn btn-outline btn-sm btn-icon" aria-label="Scan keys" title="Scan keys">
          <Icon name="search" class="size-4" />
        </button>
      </form>
      <Show when={error()}><p class="text-xs text-destructive" role="alert">{error()}</p></Show>
      <Show when={loading()}><p class="text-xs text-muted-foreground" role="status">Scanning…</p></Show>
      <Show when={!loading() && !error() && !keys().length}>
        <p class="text-xs text-muted-foreground">{cursor() === "0" ? "No matching keys." : "No matches yet. Continue scanning."}</p>
      </Show>
      <ul class="min-h-0 overflow-auto">
        <For each={keys()}>
          {(key) => (
            <li>
              <div class="flex items-center">
              <button type="button" class="sidebar-item min-w-0 flex-1" title={key.preview} disabled={isQuerying()}
                data-active={activeTab().sql === key.preview} onClick={() => { workspace(); void openPreview(key.name || '""', key.preview); }}>
                <span class="min-w-0 flex-1">
                  <span class="block truncate font-mono text-foreground">{key.name || '""'}</span>
                  <span class="text-xs">{key.kind} · {key.ttl < 0 ? "No expiry" : `TTL ${key.ttl}s`}</span>
                </span>
              </button>
              <select aria-label={`Actions for ${key.name}`} title="Prepare a command in a new tab"
                class="w-7 cursor-pointer appearance-none bg-transparent text-center text-muted-foreground"
                onChange={e => {
                  const action = e.currentTarget.value;
                  e.currentTarget.value = "";
                  if (!action) return;
                  workspace();
                  addTab(action, `${action.split(" ")[0]} · ${key.name}`);
                }}>
                <option value="">•••</option>
                <option value={`EXPIRE ${key.argument} 3600`}>Set TTL…</option>
                <option value={`PERSIST ${key.argument}`}>Remove TTL…</option>
                <option value={`RENAMENX ${key.argument} "new-name"`}>Rename…</option>
                <option value={`DEL ${key.argument}`}>Delete…</option>
              </select>
              </div>
            </li>
          )}
        </For>
      </ul>
      <Show when={cursor() !== "0"}>
        <button class="btn btn-outline btn-sm" disabled={loading()} onClick={() => load(true)}>Scan more</button>
      </Show>
    </section>
  );
};

export default RedisExplorer;
