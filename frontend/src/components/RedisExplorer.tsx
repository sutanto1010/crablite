import { Component, For, Show, createEffect, createMemo, createSignal, on, onCleanup } from "solid-js";
import { useNavigate } from "@solidjs/router";
import { scanKeys, type RedisKey } from "../lib/api";
import { expiry, groupKeys, mergeKeys, redisTypes } from "../lib/redisKeys";
import { activeTab, apiKey, isQuerying, redisRevision, openPreview, setIsAuthModalOpen, setExplorerOpen, wideLayout, addTab } from "../lib/store";
import Icon from "./Icon";

const badges: Record<string, string> = {
  string: "text-primary", hash: "text-success", list: "text-warning", set: "text-violet-600 dark:text-violet-300",
  zset: "text-rose-600 dark:text-rose-300", stream: "text-cyan-700 dark:text-cyan-300",
};

const KeyRow: Component<{ item: RedisKey; prefix: string; workspace: () => void }> = (props) => {
  const key = props.item;
  const name = key.name || '""';
  return (
    <li class="flex items-center">
      <button type="button" class="sidebar-item min-w-0 flex-1" title={key.preview} disabled={isQuerying()}
        aria-label={name} data-active={activeTab().sql === key.preview} onClick={() => { props.workspace(); void openPreview(name, key.preview); }}>
        <span class="min-w-0 flex-1">
          <span class="block truncate font-mono text-foreground">{name.slice(props.prefix.length)}</span>
          <span class="mt-0.5 flex items-center gap-2 text-[11px]" title={key.ttl >= 0 ? `TTL ${key.ttl}s` : undefined}>
            <span class={`rounded bg-muted px-1.5 font-mono ${badges[key.kind] ?? ""}`}>{key.kind}</span>
            <span class="truncate">{expiry(key.ttl)}</span>
          </span>
        </span>
      </button>
      <select aria-label={`Actions for ${name}`} title="Prepare a command in a new tab"
        class="w-7 cursor-pointer appearance-none bg-transparent text-center text-muted-foreground"
        onChange={e => {
          const action = e.currentTarget.value;
          e.currentTarget.value = "";
          if (!action) return;
          props.workspace();
          addTab(action, `${action.split(" ")[0]} · ${name}`);
        }}>
        <option value="">•••</option>
        <option value={`EXPIRE ${key.argument} 3600`}>Set TTL…</option>
        <option value={`PERSIST ${key.argument}`}>Remove TTL…</option>
        <option value={`RENAMENX ${key.argument} "new-name"`}>Rename…</option>
        <option value={`DEL ${key.argument}`}>Delete…</option>
      </select>
    </li>
  );
};

const RedisExplorer: Component = () => {
  const navigate = useNavigate();
  const workspace = () => {
    navigate("/");
    if (!wideLayout()) setExplorerOpen(false);
  };
  const [pattern, setPattern] = createSignal("");
  const [keys, setKeys] = createSignal<RedisKey[]>([]);
  const [kind, setKind] = createSignal("");
  const [tree, setTree] = createSignal(false);
  const [expanded, setExpanded] = createSignal(new Set<string>());
  const matches = createMemo(() => kind() ? keys().filter(key => key.kind === kind()) : keys());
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
      if (scannedPattern !== filter) setExpanded(new Set<string>());
      scannedPattern = filter;
      setKeys(mergeKeys(append ? keys() : [], page.keys));
      setCursor(page.cursor);
    } catch (err: any) {
      if (request === revision) setError(err.message);
    } finally {
      if (request === revision) setLoading(false);
    }
  };

  createEffect(on(redisRevision, () => void load()));
  onCleanup(() => { revision++; });

  function toggle(path: string) {
    const next = new Set(expanded());
    if (!next.delete(path)) next.add(path);
    setExpanded(next);
  }

  const KeyTree: Component<{ items: RedisKey[]; prefix: string; depth: number }> = (props) => {
    const level = createMemo(() => groupKeys(props.items, props.prefix));
    return (
      <ul class={props.depth > 0 && props.depth <= 5 ? "ml-2 border-l pl-1" : ""}>
        <For each={[...level().groups.keys()]}>{path =>
          <li>
            <button class="tree-row" aria-expanded={expanded().has(path)} title={path} aria-label={`Prefix ${path}`} onClick={() => toggle(path)}>
              <Icon name="chevron_right" class={`size-4 shrink-0 ${expanded().has(path) ? "rotate-90" : ""}`} />
              <span class="truncate font-mono">{path.slice(props.prefix.length)}</span>
              <span class="ml-auto text-xs text-muted-foreground">{level().groups.get(path)!.length}</span>
            </button>
            <Show when={expanded().has(path)}>
              <KeyTree items={level().groups.get(path)!} prefix={path} depth={props.depth + 1} />
            </Show>
          </li>
        }</For>
        <For each={level().leaves}>{key => <KeyRow item={key} prefix={props.prefix} workspace={workspace} />}</For>
      </ul>
    );
  };

  return (
    <section aria-label="Redis keys" class="flex min-h-0 flex-col gap-2">
      <div class="flex items-center justify-between">
        <h2 class="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Keys ({matches().length}{kind() && ` of ${keys().length}`}{cursor() !== "0" ? "+" : ""})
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
      <div class="flex items-center gap-1">
        <select class="input h-8 min-w-0 flex-1 px-2 text-xs" aria-label="Redis key type" value={kind()} onChange={e => setKind(e.currentTarget.value)}>
          <option value="">All types</option>
          <For each={Object.entries(redisTypes)}>{([type, label]) => <option value={type}>{label}</option>}</For>
        </select>
        <button class="tool" aria-pressed={!tree()} onClick={() => setTree(false)}>List</button>
        <button class="tool" aria-pressed={tree()} onClick={() => setTree(true)}>Tree</button>
      </div>
      <Show when={error()}><p class="text-xs text-destructive" role="alert">{error()}</p></Show>
      <Show when={loading()}><p class="text-xs text-muted-foreground" role="status">Scanning…</p></Show>
      <Show when={!loading() && !error() && !matches().length}>
        <p class="text-xs text-muted-foreground">{cursor() === "0" ? "No matching keys." : "No matches yet. Continue scanning."}</p>
      </Show>
      <Show when={tree()} fallback={<ul><For each={matches()}>{key => <KeyRow item={key} prefix="" workspace={workspace} />}</For></ul>}>
        <KeyTree items={matches()} prefix="" depth={0} />
      </Show>
      <Show when={cursor() !== "0"}>
        <button class="btn btn-outline btn-sm" disabled={loading()} onClick={() => load(true)}>Scan more</button>
      </Show>
    </section>
  );
};

export default RedisExplorer;
