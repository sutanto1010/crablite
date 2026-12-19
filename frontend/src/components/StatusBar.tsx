import { Component, Show } from "solid-js";
import { A } from "@solidjs/router";
import { isSQLite, isRedis, health, lastExecutionMs, currentDbPath, isQuerying } from "../lib/store";
import Icon from "./Icon";

const StatusBar: Component = () => {
  return (
    <footer class="flex h-8 shrink-0 items-center gap-4 border-t border-border bg-card px-3 text-xs text-muted-foreground" aria-label="Status bar">
      <A href="/databases" class="flex min-w-0 items-center gap-1.5 hover:text-foreground">
        <Icon name="database" class="size-3.5 shrink-0" />
        <Show when={currentDbPath()}><strong>{isRedis() ? "Redis" : "SQLite"}</strong></Show>
        <span class="truncate font-mono" title={currentDbPath() || "No database connected"}>
          {currentDbPath() || "No database"}
        </span>
      </A>
      <span class="hidden items-center gap-1.5 sm:flex" role="status">
        <span class={`size-2 rounded-full ${health()?.status === "ok" ? "bg-success" : "bg-destructive"}`} aria-hidden="true" />
        {health()?.status === "ok" ? `healthy${health()?.version ? ` · v${health()?.version}` : ""}` : "unreachable"}
      </span>
      <span class="ml-auto flex shrink-0 items-center gap-1.5 whitespace-nowrap font-mono" aria-live="polite">
        <Show when={isQuerying()} fallback={
          <>
            <Icon name="bolt" class="size-3.5" />
            {lastExecutionMs() != null ? `${lastExecutionMs()!.toFixed(1)} ms last run` : "idle"}
          </>
        }>
          running…
        </Show>
      </span>
      <Show when={isSQLite()}>
        <A href="/internals" class="hidden items-center gap-1 hover:text-foreground md:flex">
          <Icon name="memory" class="size-3.5" />
          internals
        </A>
      </Show>
    </footer>
  );
};

export default StatusBar;
