import { Component, Show } from "solid-js";
import { A, useNavigate } from "@solidjs/router";
import {
  connection, engine, explorerOpen, setExplorerOpen, setPaletteOpen, apiKey, setIsAuthModalOpen,
  logoutUser, addTab, panel, setPanel, wideLayout,
} from "../lib/store";
import ThemeSwitch from "./ThemeSwitch";
import Icon from "./Icon";

const Toolbar: Component = () => {
  const navigate = useNavigate();
  function togglePanel(name: NonNullable<ReturnType<typeof panel>>) {
    if (!wideLayout()) setExplorerOpen(false);
    setPanel(panel() === name ? null : name);
    navigate("/");
  }

  return (
    <nav aria-label="Primary" class="toolbar">
      <A href={connection() ? "/" : "/databases"} class="flex shrink-0 items-center gap-2 pr-2 font-semibold tracking-tight">
        <img src="./logo.png" class="size-7 object-contain" alt="Crablite" />
        <span class="hidden lg:inline">Crablite</span>
      </A>
      <button class="tool" title="Toggle connections" aria-label="Toggle connections" aria-expanded={explorerOpen()}
        onClick={() => { setExplorerOpen(!explorerOpen()); if (!wideLayout()) setPanel(null); }}>
        <Icon name="left_panel_open" class="size-[18px]" />
      </button>
      <span class="divider" />
      <A href="/databases" class="tool" title="New connection" aria-label="New connection" activeClass="selected">
        <Icon name="cable" class="size-[18px]" /><span class="hidden sm:inline">New connection</span>
      </A>
      <Show when={connection()}>
        <button class="tool" title={`New ${engine().editor.toLowerCase()}`} aria-label={`New ${engine().editor.toLowerCase()}`}
          onClick={() => { addTab(); navigate("/"); }}>
          <Icon name="add_notes" class="size-[18px]" /><span class="hidden sm:inline">New {engine().editor.toLowerCase()}</span>
        </button>
        <span class="divider hidden md:block" />
        <A href="/" end activeClass="selected" class="tool" title="Workspace" aria-label="Workspace">
          <Icon name="terminal" class="size-[18px]" /><span class="hidden lg:inline">Workspace</span>
        </A>
        <Show when={engine().schema}>
          <A href="/schema" class="tool" activeClass="selected" title="Schema" aria-label="Schema">
            <Icon name="schema" class="size-[18px]" /><span class="hidden md:inline">Schema</span>
          </A>
          <A href="/internals" class="tool hidden md:flex" activeClass="selected" title="SQLite internals">
            <Icon name="memory" class="size-[18px]" /><span class="hidden xl:inline">Internals</span>
          </A>
        </Show>
        <A href="/saved" class="tool" activeClass="selected" title="Saved queries" aria-label="Saved queries">
          <Icon name="bookmark" class="size-[18px]" /><span class="hidden md:inline">Saved</span>
        </A>
      </Show>
      <div class="ml-auto flex items-center">
        <button class="tool" onClick={() => setPaletteOpen(true)} title="Command palette (Ctrl+K)" aria-label="Open command palette">
          <Icon name="search" class="size-[18px]" />
        </button>
        <Show when={connection()}>
          <button class="tool" aria-pressed={panel() === "history"} onClick={() => togglePanel("history")} title="History" aria-label="History">
            <Icon name="history" class="size-[18px]" />
          </button>
          <Show when={engine().schema}>
            <button class="tool" aria-pressed={panel() === "assistant"} onClick={() => togglePanel("assistant")} title="SQL assistant" aria-label="SQL assistant">
              <Icon name="smart_toy" class="size-[18px]" />
            </button>
          </Show>
        </Show>
        <ThemeSwitch />
        <button class="tool" title={apiKey() ? "Log out" : "Log in"} aria-label={apiKey() ? "Log out" : "Log in"}
          onClick={() => apiKey() ? logoutUser() : setIsAuthModalOpen(true)}>
          <Icon name={apiKey() ? "logout" : "key"} class="size-[18px]" />
        </button>
      </div>
    </nav>
  );
};

export default Toolbar;
