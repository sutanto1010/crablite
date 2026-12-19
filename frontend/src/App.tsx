import { Component, onMount, onCleanup, Show, createSignal } from "solid-js";
import { Router, Route, useLocation, Navigate } from "@solidjs/router";
import NavRail from "./components/NavRail";
import ExplorerSidebar from "./components/ExplorerSidebar";
import StatusBar from "./components/StatusBar";
import Toasts from "./components/Toasts";
import AuthModal from "./components/AuthModal";
import SaveQueryModal from "./components/SaveQueryModal";
import CommandPalette from "./components/CommandPalette";
import QueryPage from "./pages/QueryPage";
import SchemaPage from "./pages/SchemaPage";
import InternalsPage from "./pages/InternalsPage";
import SavedPage from "./pages/SavedPage";
import DatabasesPage from "./pages/DatabasesPage";
import {
  apiKey,
  setIsAuthModalOpen,
  setPaletteOpen,
  restoreConnection,
  connection,
  isSQLite,
  wideLayout,
  refreshHealth,
  runQuery,
  setIsSaveModalOpen,
  isAuthModalOpen,
  isSaveModalOpen,
  paletteOpen,
} from "./lib/store";

const Shell: Component = (props: any) => {
  const location = useLocation();
  const [restoring, setRestoring] = createSignal(Boolean(apiKey()));
  onMount(() => {
    refreshHealth();
    const timer = window.setInterval(refreshHealth, 30000);
    if (!apiKey()) {
      setIsAuthModalOpen(true);
    } else {
      void restoreConnection().finally(() => setRestoring(false));
    }

    const onKey = (e: KeyboardEvent) => {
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
    <div class="flex h-dvh bg-background text-foreground">
      <a href="#main" class="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-[80] focus:rounded focus:bg-card focus:px-3 focus:py-2">
        Skip to content
      </a>
      <AuthModal />
      <SaveQueryModal />
      <CommandPalette />
      <Toasts />
      <NavRail />
      <div class="flex min-w-0 flex-1 flex-col">
        <div class="flex min-h-0 flex-1">
          <Show when={connection() && location.pathname === "/" && wideLayout()}>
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
      <Route path="/" component={QueryPage} />
      <Route path="/schema" component={() => <Show when={isSQLite()} fallback={<Navigate href="/" />}><SchemaPage /></Show>} />
      <Route path="/internals" component={() => <Show when={isSQLite()} fallback={<Navigate href="/" />}><InternalsPage /></Show>} />
      <Route path="/saved" component={SavedPage} />
      <Route path="/databases" component={DatabasesPage} />
    </Router>
  );
};

export default App;
