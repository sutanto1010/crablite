import { Component, For, Show } from "solid-js";
import { activeTab, pushToast, updateActiveTab } from "../lib/store";
import Icon from "./Icon";

const RedisResult: Component = () => {
  const result = () => activeTab().result;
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
              {(command) => <button class="btn btn-outline btn-sm font-mono" onClick={() => updateActiveTab({ sql: command })}>{command}</button>}
            </For>
          </div>
        </div>
      }>
        <div class="flex items-center gap-3 border-b px-4 py-2 text-xs text-muted-foreground">
          <strong class="text-foreground">Redis reply</strong>
          <Show when={!result()?.error}><span>{replyType()}</span></Show>
          {result()?.executionTime?.toFixed(1)} ms
          <Show when={!result()?.error}>
            <button class="btn btn-ghost btn-sm ml-auto" aria-label="Copy reply" onClick={copy}><Icon name="content_copy" class="size-4" /><span class="hidden sm:inline">Copy</span></button>
          </Show>
        </div>
        <Show when={result()?.error} fallback={<pre class="overflow-auto whitespace-pre-wrap break-all p-4 font-mono text-sm">{output()}</pre>}>
          <p class="p-4 font-mono text-sm text-destructive" role="alert">{result()?.error}</p>
        </Show>
      </Show>
    </section>
  );
};

export default RedisResult;
