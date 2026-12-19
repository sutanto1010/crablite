import { Component, For, Show, createMemo, createSignal, createEffect, on } from "solid-js";
import { activeTab, pushToast, addTab, runQuery, isQuerying } from "../lib/store";
import { redisPreview } from "../lib/redisPreview";
import Icon from "./Icon";

const RedisResult: Component = () => {
  const result = () => activeTab().result;
  const table = createMemo(() => redisPreview(activeTab().preview, activeTab().executedSql, result()?.reply));
  const [raw, setRaw] = createSignal(false);
  createEffect(on(result, () => setRaw(false)));
  const cell = (value: unknown) => typeof value === "string" ? value || '""' : JSON.stringify(value);
  const replyType = () => {
    const reply = result()?.reply;
    if (reply === null) return "nil";
    if (Array.isArray(reply)) return `array · ${reply.length} items`;
    if (typeof reply === "object") return "hex" in reply ? "binary" : "integer";
    return typeof reply === "number" ? "integer" : "string";
  };
  const output = () => {
    const reply = result()?.reply;
    if (reply === null) return "(nil)";
    if (typeof reply === "string") return reply || '""';
    return JSON.stringify(reply, null, 2);
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(output());
      pushToast("success", "Reply copied");
    } catch {
      pushToast("error", "Copy failed");
    }
  };

  return (
    <section class="card flex min-h-0 flex-1 flex-col overflow-auto" aria-label="Redis reply">
      <Show when={result()} fallback={
        <div class="m-auto p-6 text-center">
          <Icon name="terminal" class="mx-auto mb-3 block size-7 text-muted-foreground" />
          <h2 class="text-sm font-semibold">Run a Redis command</h2>
          <p class="mt-1 text-sm text-muted-foreground">Select a key to preview its value or load an example into the editor.</p>
          <div class="mt-4 flex flex-wrap justify-center gap-2">
            <For each={["PING", "DBSIZE", "INFO server", "SCAN 0 COUNT 100"]}>
              {(command) => <button class="btn btn-outline btn-sm font-mono" onClick={() => addTab(command)}>{command}</button>}
            </For>
          </div>
        </div>
      }>
        <div class="flex shrink-0 items-center gap-3 overflow-auto border-b px-3 py-1 text-xs whitespace-nowrap text-muted-foreground">
          <Show when={table()} fallback={<Show when={!result()?.error}><span>{replyType()}</span></Show>}>
            {data => <>
              <strong class="text-foreground">{data().rows.length} rows</strong>
              <button class="tool" onClick={() => setRaw(!raw())}>{raw() ? "Table" : "Raw reply"}</button>
              <Show when={data().next}>
                <button class="tool" disabled={isQuerying()} onClick={() => runQuery(data().next)}>Next page</button>
              </Show>
              <Show when={activeTab().preview !== activeTab().executedSql}>
                <button class="tool" disabled={isQuerying()} onClick={() => runQuery()}>First page</button>
              </Show>
            </>}
          </Show>
          {result()?.executionTime?.toFixed(1)} ms
          <Show when={!result()?.error}>
            <button class="btn btn-ghost btn-sm ml-auto" aria-label="Copy reply" onClick={copy}><Icon name="content_copy" class="size-4" /><span class="hidden sm:inline">Copy</span></button>
          </Show>
        </div>
        <Show when={result()?.error}><p class="p-4 font-mono text-sm text-destructive" role="alert">{result()?.error}</p></Show>
        <Show when={!result()?.error}>
          <Show when={!raw() && table()} fallback={<pre class="overflow-auto whitespace-pre-wrap break-all p-4 font-mono text-sm">{output()}</pre>}>
            {data => (
              <div class="overflow-auto">
                <table class="data-table" aria-label="Redis collection">
                  <thead><tr><For each={data().columns}>{name => <th>{name}</th>}</For></tr></thead>
                  <tbody class="font-mono">
                    <For each={data().rows}>{row => <tr>
                      <For each={row}>{value => <td class="border-r break-all whitespace-pre-wrap">{cell(value)}</td>}</For>
                    </tr>}</For>
                  </tbody>
                </table>
              </div>
            )}
          </Show>
        </Show>
      </Show>
    </section>
  );
};

export default RedisResult;
