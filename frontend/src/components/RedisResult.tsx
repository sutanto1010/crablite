import { Component, For, Show, createMemo, createSignal } from "solid-js";
import { activeTab, addTab, runRedisPage, isQuerying } from "../lib/store";
import { redisPreview, type RedisTable } from "../lib/redisPreview";
import Dialog from "./Dialog";
import Icon from "./Icon";
import RedisValue, { CopyValue, displayValue } from "./RedisValue";

function replyType(reply: unknown) {
  if (reply === null) return "nil";
  if (Array.isArray(reply)) return `array · ${reply.length} items`;
  if (typeof reply === "object") return "hex" in reply ? "binary" : "integer";
  return typeof reply === "number" ? "integer" : "string";
}

const Collection: Component<{ data: RedisTable; reply: unknown; timing: string }> = (props) => {
  const [raw, setRaw] = createSignal(false);
  const [cell, setCell] = createSignal<{ label: string; value: unknown }>();
  const page = () => activeTab().redisPages?.length ?? 1;
  return (
    <>
      <div class="flex shrink-0 flex-wrap items-center gap-x-2 border-b px-3 py-1 text-xs text-muted-foreground">
        <strong class="text-foreground">{props.data.rows.length} rows</strong>
        <button class="tool" onClick={() => setRaw(!raw())}>{raw() ? "Table" : "Raw reply"}</button>
        <span>{props.timing}</span>
        <nav aria-label="Collection pages" class="order-last flex w-full items-center justify-center gap-1 md:order-none md:ml-auto md:w-auto">
          <button class="tool" aria-label="First page" disabled={isQuerying() || page() <= 1} onClick={() => runRedisPage("first")}>First</button>
          <button class="tool" aria-label="Previous page" disabled={isQuerying() || page() <= 1} onClick={() => runRedisPage("previous")}>Previous</button>
          <span class="px-1 tabular-nums">Page {page()}</span>
          <button class="tool" aria-label="Next page" disabled={isQuerying() || !props.data.next}
            onClick={() => props.data.next && runRedisPage({ next: props.data.next })}>Next</button>
        </nav>
        <CopyValue value={props.reply} />
      </div>
      <Show when={!raw()} fallback={<pre class="overflow-auto whitespace-pre-wrap break-all p-4 font-mono text-sm">{displayValue(props.reply)}</pre>}>
        <div class="overflow-auto">
          <table class="data-table" aria-label="Redis collection">
            <thead><tr><For each={props.data.columns}>{name => <th>{name}</th>}</For></tr></thead>
            <tbody class="font-mono">
              <For each={props.data.rows}>{(row, index) => <tr>
                <For each={row}>{(value, col) => {
                  const label = () => `${props.data.columns[col()]} · row ${index() + 1}`;
                  return <td class="border-r">
                    <button class="block w-full truncate text-left hover:text-primary hover:underline" title={`Inspect ${label()}`}
                      onClick={() => setCell({ label: label(), value })}>{displayValue(value)}</button>
                  </td>;
                }}</For>
              </tr>}</For>
            </tbody>
          </table>
          <Show when={!props.data.rows.length}><p class="p-4 text-sm text-muted-foreground">No entries on this page.</p></Show>
        </div>
      </Show>
      <Show when={cell()} keyed>{selected =>
        <Dialog title={selected.label} open onClose={() => setCell(undefined)}>
          <div class="flex max-h-[60dvh] flex-col overflow-hidden rounded-md border">
            <RedisValue value={selected.value} />
          </div>
        </Dialog>
      }</Show>
    </>
  );
};

const RedisResult: Component = () => {
  const result = () => activeTab().result;
  const table = createMemo(() => activeTab().redisPages && redisPreview(activeTab().preview, activeTab().executedSql, result()?.reply));
  return (
    <section class="card flex min-h-0 flex-1 flex-col overflow-auto" aria-label="Redis reply">
      <Show when={result()} keyed fallback={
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
        {response => {
          const timing = `${response.executionTime?.toFixed(1)} ms`;
          return <Show when={!response.error} fallback={<p class="p-4 font-mono text-sm text-destructive" role="alert">{response.error}</p>}>
            <Show when={table()} fallback={
              <RedisValue value={response.reply}><span>{replyType(response.reply)}</span><span>{timing}</span></RedisValue>
            }>
              {data => <Collection data={data()} reply={response.reply} timing={timing} />}
            </Show>
          </Show>;
        }}
      </Show>
    </section>
  );
};

export default RedisResult;
