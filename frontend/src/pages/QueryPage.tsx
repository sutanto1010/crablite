import { Component, For, Show, createEffect, createSignal } from "solid-js";
import { A } from "@solidjs/router";
import QueryEditor from "../components/QueryEditor";
import QueryPanel from "../components/QueryPanel";
import RedisResult from "../components/RedisResult";
import DataGrid from "../components/DataGrid";
import EngineIcon from "../components/EngineIcon";
import Icon from "../components/Icon";
import {
  isRedis, tabs, activeTabId, setActiveTabId, addTab, closeTab, updateActiveTab, activeTab,
  runQuery, isQuerying, setIsSaveModalOpen, panel, setPanel, connection, currentDbPath,
  isConnecting, pushToast,
} from "../lib/store";

const QueryPage: Component = () => {
  const [selection, setSelection] = createSignal("");
  const [height, setHeight] = createSignal(isRedis() ? 24 : 43);
  const statement = () => selection().trim() || activeTab().sql.trim();
  const run = () => runQuery(statement());
  const resize = (value: number) => setHeight(Math.min(80, Math.max(10, Math.round(value))));
  let split!: HTMLDivElement;
  let tabBar!: HTMLDivElement;
  createEffect(() => {
    activeTabId();
    queueMicrotask(() => tabBar.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest", inline: "nearest" }));
  });

  const explain = () => {
    const sql = statement().replace(/;$/, "");
    if (!/^(select|with|insert|update|delete|replace)\b/i.test(sql) || sql.includes(";")) {
      return pushToast("error", "Select a single statement without embedded semicolons to explain.");
    }
    void runQuery(`EXPLAIN QUERY PLAN ${sql}`);
  };

  return (
    <div class="flex min-h-0 min-w-0 flex-1">
      <div class="flex min-w-0 flex-1 flex-col bg-card">
        <div class="query-tabs" role="tablist" aria-label="Query tabs" ref={tabBar}>
          <For each={tabs()}>{tab => (
            <div role="tab" aria-selected={tab.id === activeTabId()} class="query-tab" title={tab.name}>
              <button class="flex min-w-0 flex-1 items-center gap-2 self-stretch" onClick={() => setActiveTabId(tab.id)} aria-label={tab.name}>
                <Icon name={tab.preview ? (isRedis() ? "key" : "table") : (isRedis() ? "terminal" : "code")}
                  class={`size-4 ${tab.preview ? "text-success" : "text-primary"}`} />
                <span class="truncate">{tab.name}</span>
              </button>
              <button class="flex rounded p-0.5 hover:bg-accent" onClick={() => closeTab(tab.id)}
                aria-label={`Close ${tab.name}`} title="Close tab">
                <Icon name="close" class="size-3.5" />
              </button>
            </div>
          )}</For>
          <button class="tool mx-1 shrink-0" onClick={() => addTab()} aria-label="New query tab" title="New tab"><Icon name="add" class="size-4" /></button>
        </div>
        <div class="query-actions">
          <button class="tool text-success" onClick={run} title="Run (Ctrl+Enter)" disabled={isQuerying() || isConnecting() || !statement()}>
            <Icon name="play_arrow" filled class="size-[19px]" />
            {isQuerying() ? "Running…" : selection().trim() ? "Run selection" : "Run"}
          </button>
          <Show when={!isRedis()}>
            <button class="tool" title="Explain query plan" onClick={explain} disabled={!statement() || isQuerying() || isConnecting()}>
              <Icon name="account_tree" class="size-4 text-violet-500" />Explain
            </button>
          </Show>
          <span class="divider" />
          <button class="tool" title="Save query (Ctrl+S)" aria-label="Save" onClick={() => setIsSaveModalOpen(true)} disabled={!activeTab().sql.trim()}>
            <Icon name="save" class="size-[17px] text-primary" /><span class="hidden sm:inline">Save</span>
          </button>
          <button class="tool" title="Rename tab" aria-label="Rename tab" onClick={() => {
            const name = window.prompt("Rename tab", activeTab().name);
            if (name?.trim()) updateActiveTab({ name: name.trim() });
          }}><Icon name="edit" class="size-4" /></button>
          <A href="/databases" class="ml-auto flex min-w-0 items-center gap-1.5 px-2 text-xs font-medium" title={currentDbPath()}>
            <EngineIcon kind={connection()!.kind} class="size-4" />
            <span class="max-w-60 truncate">{currentDbPath()}</span>
            <Icon name="chevron_right" class="size-3.5 rotate-90" />
          </A>
        </div>
        <div class="flex min-h-0 flex-1 flex-col" ref={split}>
          <div class="min-h-14" style={{ height: `${height()}%` }}>
            <Show when={activeTabId()} keyed>{(_id) =>
              <QueryEditor value={activeTab().sql} onChange={(sql) => updateActiveTab({ sql })} onSelect={setSelection}
                onRun={run} onSave={() => setIsSaveModalOpen(true)} />
            }</Show>
          </div>
          <div role="separator" aria-label="Editor height" aria-orientation="horizontal" aria-valuenow={height()}
            aria-valuemin={10} aria-valuemax={80} tabindex="0" class="splitter"
            onPointerDown={e => e.currentTarget.setPointerCapture(e.pointerId)}
            onPointerMove={e => {
              if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
              const rect = split.getBoundingClientRect();
              resize(100 * (e.clientY - rect.top) / rect.height);
            }}
            onDblClick={() => setHeight(43)}
            onKeyDown={e => {
              if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                e.preventDefault();
                resize(height() + (e.key === "ArrowUp" ? -5 : 5));
              }
            }} />
          <div class="result-pane">
            <div class="flex h-9 shrink-0 items-center gap-2 border-b px-3 text-xs">
              <Icon name={isRedis() ? "terminal" : "table"} class="size-4 text-primary" />
              <strong class="font-semibold">{activeTab().executedSql?.startsWith("EXPLAIN QUERY PLAN ") ? "Query plan" : "Results"}</strong>
              <Show when={activeTab().result}>
                <span class={`size-1.5 shrink-0 rounded-full ${activeTab().result?.error ? "bg-destructive" : "bg-success"}`} />
                <span class="truncate font-mono text-muted-foreground" title={activeTab().executedSql}>{activeTab().executedSql}</span>
              </Show>
              <button class="tool ml-auto" title="History" onClick={() => setPanel(panel() === "history" ? null : "history")}><Icon name="history" class="size-4" />History</button>
            </div>
            <Show when={isRedis()} fallback={<DataGrid />}><RedisResult /></Show>
          </div>
        </div>
      </div>
      <Show when={panel()}><QueryPanel /></Show>
    </div>
  );
};

export default QueryPage;
