import { lazy, createEffect, on, Component, onMount, onCleanup, Show, createSignal } from "solid-js";
import { Router, Route, useLocation, Navigate } from "@solidjs/router";
import Toolbar from "./components/Toolbar";
import ExplorerSidebar from "./components/ExplorerSidebar";
import StatusBar from "./components/StatusBar";
import Toasts from "./components/Toasts";
import AuthModal from "./components/AuthModal";
import SaveQueryModal from "./components/SaveQueryModal";
import CommandPalette from "./components/CommandPalette";
import DatabasesPage from "./pages/DatabasesPage";
import {
  apiKey,
  setIsAuthModalOpen,
  setPaletteOpen,
  restoreConnection,
  connection,
  isSQLite,
  wideLayout,
  explorerOpen,
  setExplorerOpen,
  panel,
  setPanel,
  fetchDbFiles,
  refreshHealth,
  runQuery,
  setIsSaveModalOpen,
  isAuthModalOpen,
  isSaveModalOpen,
  paletteOpen,
} from "./lib/store";

const QueryPage = lazy(() => import("./pages/QueryPage"));
const SchemaPage = lazy(() => import("./pages/SchemaPage"));
const InternalsPage = lazy(() => import("./pages/InternalsPage"));
const SavedPage = lazy(() => import("./pages/SavedPage"));

const Shell: Component = (props: any) => {
  const location = useLocation();
  const [restoring, setRestoring] = createSignal(Boolean(apiKey()));
  createEffect(on(apiKey, (key) => { if (key) void fetchDbFiles(); }));
  createEffect(on(wideLayout, setExplorerOpen));
  createEffect(on(() => location.pathname, (path) => {
    if (!wideLayout()) setExplorerOpen(false);
    if (path !== "/") setPanel(null);
  }));
  onMount(() => {
    refreshHealth();
    const timer = window.setInterval(refreshHealth, 30000);
    if (!apiKey()) {
      setIsAuthModalOpen(true);
    } else {
      void restoreConnection().finally(() => setRestoring(false));
    }

    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof Element && e.target.closest('[role="menu"]')) return;
      if (e.key === "Escape" && !e.defaultPrevented) {
        if (paletteOpen()) setPaletteOpen(false);
        else if (!wideLayout() && explorerOpen()) setExplorerOpen(false);
        else if (panel()) setPanel(null);
        return;
      }
      if (e.defaultPrevented || isAuthModalOpen() || isSaveModalOpen() || paletteOpen()) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen(true);
      } else if (connection() && location.pathname === "/" && mod && e.key === "Enter") {
        e.preventDefault();
        runQuery();
      } else if (connection() && location.pathname === "/" && mod && e.key.toLowerCase() === "s") {
        e.preventDefault();
        setIsSaveModalOpen(true);
      }
    };
    document.addEventListener("keydown", onKey);
    onCleanup(() => {
      window.clearInterval(timer);
      document.removeEventListener("keydown", onKey);
    });
  });

  return (
    <div class="flex h-dvh flex-col overflow-hidden bg-background text-foreground">
      <a href="#main" class="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-[80] focus:rounded focus:bg-card focus:px-3 focus:py-2">
        Skip to content
      </a>
      <AuthModal />
      <SaveQueryModal />
      <CommandPalette />
      <Toasts />
      <Toolbar />
      <div class="flex min-h-0 min-w-0 flex-1 flex-col">
        <div class="relative flex min-h-0 flex-1">
          <Show when={explorerOpen()}>
            <Show when={!wideLayout()}>
              <button aria-label="Close explorer" class="absolute inset-0 z-30 bg-black/30" onClick={() => setExplorerOpen(false)} />
            </Show>
            <ExplorerSidebar />
          </Show>
          <main id="main" class="flex min-w-0 flex-1 flex-col bg-background" tabindex="-1">
            <Show when={connection() || (!restoring() && location.pathname === "/databases")} fallback={
              <Show when={!restoring()} fallback={<p class="p-6 text-sm text-muted-foreground">Connecting…</p>}>
                <Navigate href="/databases" />
              </Show>
            }>
              {props.children}
            </Show>
          </main>
        </div>
        <StatusBar />
      </div>
      <Show when={!apiKey()}>
        <span class="sr-only" role="status">
          Authentication required
        </span>
      </Show>
    </div>
  );
};

const App: Component = () => {
  return (
    <Router root={Shell}>
      <Route path="/" component={() => <Show when={connection()} keyed>{(_connection) => <QueryPage />}</Show>} />
      <Route path="/schema" component={() => <Show when={isSQLite()} fallback={<Navigate href="/" />}><SchemaPage /></Show>} />
      <Route path="/internals" component={() => <Show when={isSQLite()} fallback={<Navigate href="/" />}><InternalsPage /></Show>} />
      <Route path="/saved" component={SavedPage} />
      <Route path="/databases" component={DatabasesPage} />
    </Router>
  );
};

export default App;
