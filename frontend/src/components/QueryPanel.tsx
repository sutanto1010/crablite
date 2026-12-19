import { Component, For, Show, createSignal } from "solid-js";
import { correctSql } from "../lib/api";
import { activeTab, addTab, apiKey, currentTable, queryHistory, setIsAuthModalOpen, panel, setPanel, tables } from "../lib/store";
import Icon from "./Icon";

const Assistant: Component = () => {
  const [table, setTable] = createSignal(currentTable() || "");
  const [prompt, setPrompt] = createSignal("");
  const [answer, setAnswer] = createSignal("");
  const [error, setError] = createSignal("");
  const [busy, setBusy] = createSignal(false);

  async function generate() {
    if (busy() || !prompt().trim()) return;
    setBusy(true);
    setAnswer("");
    setError("");
    try {
      const result = await correctSql(prompt(), table(), apiKey(), () => setIsAuthModalOpen(true));
      if (!result.sql) throw new Error(result.error || "The assistant returned no SQL.");
      setAnswer(result.sql);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div class="flex flex-1 flex-col gap-4 overflow-auto p-3 text-xs">
      <Show when={answer()} fallback={
        <div class="m-auto max-w-60 py-4 text-center">
          <Icon name="smart_toy" class="mb-2 size-7 text-primary" />
          <h3 class="text-sm font-semibold">Generate or fix SQL</h3>
          <p class="mt-1 leading-5 text-muted-foreground">Describe a query or use the current editor text. Review the SQL here before opening it in a tab.</p>
        </div>
      }>
        <pre class="overflow-auto rounded-md border bg-muted p-3 font-mono leading-5 whitespace-pre-wrap">{answer()}</pre>
        <button class="btn btn-outline btn-sm" onClick={() => addTab(answer())}>Open in new tab</button>
      </Show>
      <Show when={error()}><p class="text-destructive" role="alert">{error()}</p></Show>
      <form class="mt-auto space-y-2" onSubmit={e => { e.preventDefault(); void generate(); }}>
        <select class="select text-xs" aria-label="Table context" value={table()} onChange={e => setTable(e.currentTarget.value)}>
          <option value="">No table context</option>
          <For each={tables()}>{name => <option value={name}>{name}</option>}</For>
        </select>
        <textarea class="textarea resize-y text-xs" rows={5} placeholder="What should the query do?" aria-label="Ask for SQL"
          value={prompt()} onInput={e => setPrompt(e.currentTarget.value)} />
        <p class="text-[11px] leading-4 text-muted-foreground">
          Sends your prompt{table() ? ", table schema and a sample row" : ""} to the configured AI provider.
        </p>
        <div class="flex justify-between gap-2">
          <button type="button" class="btn btn-outline btn-sm" disabled={!activeTab().sql} onClick={() => setPrompt(activeTab().sql)}>Use editor text</button>
          <button class="btn btn-default btn-sm" disabled={busy() || !prompt().trim()}>{busy() ? "Generating…" : "Generate"}</button>
        </div>
      </form>
    </div>
  );
};

const QueryPanel: Component = () => (
  <aside class="query-panel">
    <div class="pane-title">
      <Icon name={panel() === "assistant" ? "smart_toy" : "history"} class="size-4" />
      {panel() === "assistant" ? "SQL assistant" : "History"}
      <button class="tool ml-auto" onClick={() => setPanel(null)} aria-label="Close panel"><Icon name="close" class="size-4" /></button>
    </div>
    <Show when={panel() === "assistant"} fallback={
      <div class="overflow-auto text-xs">
        <For each={queryHistory()} fallback={<p class="p-4 text-muted-foreground">Your recent runs will appear here.</p>}>
          {entry => <button class="block w-full border-b p-3 text-left hover:bg-accent" title="Open in a new tab" onClick={() => addTab(entry.sql)}>
            <span class="flex justify-between text-muted-foreground">{new Date(entry.at).toLocaleTimeString()}<Icon name="add_notes" class="size-4" /></span>
            <code class="mt-1 line-clamp-4 break-all whitespace-pre-wrap">{entry.sql}</code>
          </button>}
        </For>
      </div>
    }>
      <Assistant />
    </Show>
  </aside>
);

export default QueryPanel;
