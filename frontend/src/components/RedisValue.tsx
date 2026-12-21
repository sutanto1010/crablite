import { Component, For, Show, createMemo, createSignal, type JSX } from "solid-js";
import type { Node } from "jsonc-parser";
import { redisJson } from "../lib/redisJson";
import { pushToast } from "../lib/store";
import Icon from "./Icon";

export function displayValue(value: unknown) {
  if (value === null) return "(nil)";
  if (typeof value === "string") return value || '""';
  return JSON.stringify(value, null, 2);
}

export const CopyValue: Component<{ value: unknown }> = (props) => {
  const copy = async () => {
    try {
      const value = props.value;
      await navigator.clipboard.writeText(typeof value === "string" ? value : displayValue(value));
      pushToast("success", "Reply copied");
    } catch {
      pushToast("error", "Copy failed");
    }
  };
  return (
    <button class="btn btn-ghost btn-sm ml-auto" aria-label="Copy reply" onClick={copy}>
      <Icon name="content_copy" class="size-4" /><span class="hidden sm:inline">Copy</span>
    </button>
  );
};

const JsonNode: Component<{ text: string; node: Node; depth: number; comma?: boolean }> = (props) => {
  const source = (node: Node) => props.text.slice(node.offset, node.offset + node.length);
  const property = props.node.type === "property" ? props.node.children : undefined;
  const node = property ? property[1] : props.node;
  const children = node.children ?? [];
  const [open, setOpen] = createSignal(props.depth === 0 || (props.depth === 1 && children.length <= 100));
  const [limit, setLimit] = createSignal(100);
  const [start, end] = node.type === "array" ? ["[", "]"] : ["{", "}"];
  return (
    <div>
      <Show when={children.length}>
        <button class="-ml-5 inline-flex w-5 align-middle text-muted-foreground hover:text-primary" aria-expanded={open()}
          aria-label={`Toggle ${property ? source(property[0]) : node.type}`} onClick={() => setOpen(!open())}>
          <Icon name="chevron_right" class={`size-4 ${open() ? "rotate-90" : ""}`} />
        </button>
      </Show>
      <Show when={property} keyed>{pair => <><span class="text-primary">{source(pair[0])}</span>{": "}</>}</Show>
      <Show when={children.length} fallback={
        <span class={node.type === "string" ? "text-success" : "text-warning"}>{source(node)}</span>
      }>
        {start}
        <Show when={open()} fallback={<span class="text-muted-foreground"> … {children.length} </span>}>
          <div class="ml-1 border-l pl-5">
            <For each={children.slice(0, limit())}>{(child, i) =>
              <JsonNode text={props.text} node={child} depth={props.depth + 1} comma={i() < children.length - 1} />
            }</For>
            <Show when={children.length > limit()}>
              <button class="tool text-primary" onClick={() => setLimit(n => n + 100)}>Show more ({children.length - limit()} remaining)</button>
            </Show>
          </div>
        </Show>
        {end}
      </Show>
      {props.comma ? "," : ""}
    </div>
  );
};

const RedisValue: Component<{ value: unknown; children?: JSX.Element }> = (props) => {
  const json = createMemo(() => redisJson(props.value));
  const [raw, setRaw] = createSignal(false);
  return (
    <>
      <div class="flex shrink-0 items-center gap-2 border-b px-3 py-1 text-xs text-muted-foreground">
        {props.children}
        <Show when={json()}>
          <button class="tool" aria-pressed={!raw()} onClick={() => setRaw(false)}>JSON</button>
          <button class="tool" aria-pressed={raw()} onClick={() => setRaw(true)}>Raw</button>
        </Show>
        <CopyValue value={props.value} />
      </div>
      <Show when={!raw() && json()} keyed fallback={
        <pre class="overflow-auto whitespace-pre-wrap break-all p-4 font-mono text-sm">{displayValue(props.value)}</pre>
      }>
        {doc => <div aria-label="Redis JSON" class="overflow-auto whitespace-pre-wrap break-all p-4 pl-8 font-mono text-[13px] leading-6">
          <JsonNode text={doc.text} node={doc.root} depth={0} />
        </div>}
      </Show>
    </>
  );
};

export default RedisValue;
