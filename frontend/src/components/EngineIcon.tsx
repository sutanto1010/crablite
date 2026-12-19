import { Component, Show } from "solid-js";
import type { Engine } from "../lib/engines";

const EngineIcon: Component<{ kind: Engine; class?: string }> = (props) => (
  <svg aria-hidden="true" viewBox="0 0 32 32" class={`shrink-0 ${props.class ?? "size-[18px]"}`}>
    <Show when={props.kind === "redis"} fallback={
      <>
        <rect x="2" y="5" width="22" height="23" rx="3" fill="#0879c9" />
        <path d="M2 8a3 3 0 0 1 3-3h18L7 28H5a3 3 0 0 1-3-3z" fill="#45b8f4" />
        <path d="M12 29c1-12 8-27 16-27 4 0 2 5 1 7l-5 3 4-1-3 5-6 3 4-1c-2 3-4 4-7 5l-2 6Z" fill="#003d70" stroke="#a6e3ff" stroke-width="1" />
        <path d="M12 30Q15 16 26 5" fill="none" stroke="#b4edff" />
      </>
    }>
      <path d="M1 20v4l15 7 15-7v-4l-15-6Z" fill="#a82118" />
      <path d="M1 20l15 7 15-7-15-7Z" fill="#f74936" />
      <path d="M1 14v4l15 7 15-7v-4l-15-6Z" fill="#b32117" />
      <path d="M1 14l15 7 15-7-15-7Z" fill="#ff5145" />
      <path d="M1 8v4l15 7 15-7V8L16 2Z" fill="#c42319" />
      <path d="M1 8l15 7 15-7-15-7Z" fill="#ff4236" />
      <path d="M7 8l4-2 4 2-4 2Zm10 2 4-2 4 2-4 2Zm-3-5 3-1 3 1-3 1Z" fill="white" />
    </Show>
  </svg>
);

export default EngineIcon;
