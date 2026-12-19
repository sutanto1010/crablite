import { ContextMenu } from "@kobalte/core/context-menu";
import { Component, For, createEffect } from "solid-js";
import { activeTabId, addTab, closeTabs, isRedis, setActiveTabId, tabs, updateTab, type QueryTab } from "../lib/store";
import Icon from "./Icon";

export const renameTab = (tab: QueryTab) => {
  const name = window.prompt("Rename tab", tab.name)?.trim();
  if (name && name !== tab.name) updateTab(tab.id, { name });
};

const closeGroup = (group: QueryTab[], targetId: string) => {
  const hasDrafts = group.some(tab => !tab.preview && tab.sql.trim());
  if (hasDrafts && !window.confirm(`Close ${group.length} ${group.length === 1 ? "tab" : "tabs"}? Unsaved edits will be lost.`)) return;
  closeTabs(group.map(tab => tab.id), targetId);
};

const openMenuFromKeyboard = (event: KeyboardEvent & { currentTarget: HTMLElement }) => {
  if (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10")) return;
  event.preventDefault();
  const { left, bottom } = event.currentTarget.getBoundingClientRect();
  event.currentTarget.dispatchEvent(new MouseEvent("contextmenu", {
    bubbles: true, cancelable: true, clientX: left, clientY: bottom,
  }));
};

const QueryTabs: Component = () => {
  let tabBar!: HTMLDivElement;
  createEffect(() => {
    activeTabId();
    queueMicrotask(() => tabBar.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest", inline: "nearest" }));
  });

  return (
    <div class="query-tabs" role="tablist" aria-label="Query tabs" ref={tabBar}>
      <For each={tabs().map(tab => tab.id)}>{(id, index) => {
        const tab = () => tabs()[index()];
        return (
          <ContextMenu modal={false} overlap>
            <ContextMenu.Trigger role="tab" aria-selected={id === activeTabId()} class="query-tab" title={tab().name}
              onKeyDown={openMenuFromKeyboard}>
              <button class="flex min-w-0 flex-1 items-center gap-2 self-stretch" onClick={() => setActiveTabId(id)}
                aria-label={tab().name} aria-haspopup="menu">
                <Icon name={tab().preview ? (isRedis() ? "key" : "table") : (isRedis() ? "terminal" : "code")}
                  class={`size-4 ${tab().preview ? "text-success" : "text-primary"}`} />
                <span class="truncate">{tab().name}</span>
              </button>
              <button class="flex rounded p-0.5 hover:bg-accent" onClick={() => closeTabs([id])}
                aria-label={`Close ${tab().name}`} title="Close tab">
                <Icon name="close" class="size-3.5" />
              </button>
            </ContextMenu.Trigger>
            <ContextMenu.Portal>
              <ContextMenu.Content class="tab-menu" aria-label={`Tab options for ${tab().name}`}>
                <ContextMenu.Item onSelect={() => addTab()}>
                  <Icon name="add" class="size-4" />New tab
                </ContextMenu.Item>
                <ContextMenu.Item onSelect={() => renameTab(tab())}>
                  <Icon name="edit" class="size-4" />Rename tab
                </ContextMenu.Item>
                <ContextMenu.Item onSelect={() => addTab(tab().sql, `${tab().name} (copy)`)}>
                  <Icon name="content_copy" class="size-4" />Duplicate tab
                </ContextMenu.Item>
                <ContextMenu.Separator class="my-1 border-t" />
                <ContextMenu.Item onSelect={() => closeTabs([id])}>
                  <Icon name="close" class="size-4" />Close tab
                </ContextMenu.Item>
                <ContextMenu.Item disabled={tabs().length === 1} onSelect={() => closeGroup(tabs().filter(t => t.id !== id), id)}>
                  <Icon name="tab_close_inactive" class="size-4" />Close other tabs
                </ContextMenu.Item>
                <ContextMenu.Item disabled={index() === 0} onSelect={() => closeGroup(tabs().slice(0, index()), id)}>
                  <Icon name="tab_close_right" class="size-4 -scale-x-100" />Close tabs to the left
                </ContextMenu.Item>
                <ContextMenu.Item disabled={index() === tabs().length - 1} onSelect={() => closeGroup(tabs().slice(index() + 1), id)}>
                  <Icon name="tab_close_right" class="size-4" />Close tabs to the right
                </ContextMenu.Item>
                <ContextMenu.Item onSelect={() => closeGroup(tabs(), id)}>
                  <Icon name="tab_close" class="size-4" />Close all tabs
                </ContextMenu.Item>
              </ContextMenu.Content>
            </ContextMenu.Portal>
          </ContextMenu>
        );
      }}</For>
      <button class="tool mx-1 shrink-0" onClick={() => addTab()} aria-label="New query tab" title="New tab"><Icon name="add" class="size-4" /></button>
    </div>
  );
};

export default QueryTabs;
