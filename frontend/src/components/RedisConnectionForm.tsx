import { Component, For, Show, createEffect, createSignal } from "solid-js";
import { apiKey, isConnecting } from "../lib/store";
import { savedConnections } from "../lib/workspace";
import Icon from "./Icon";

const RedisConnectionForm: Component<{ address?: string; connect: (url: string) => void }> = (props) => {
  const [fields, setFields] = createSignal<URL | boolean>(false);
  const [showUrl, setShowUrl] = createSignal(false);

  const addresses = () => apiKey() ? savedConnections().filter(item => item.kind === "redis") : [];
  createEffect(() => {
    if (props.address) setFields(new URL(props.address));
  });

  function submit(event: SubmitEvent & { currentTarget: HTMLFormElement }) {
    event.preventDefault();
    if (isConnecting()) return;
    const form = new FormData(event.currentTarget);
    const value = (name: string) => String(form.get(name) ?? "");
    if (!fields()) return props.connect(value("url").trim());

    const scheme = form.has("tls") ? "rediss" : "redis";
    const name = encodeURIComponent(value("username"));
    const password = encodeURIComponent(value("password"));
    const auth = name || password ? `${name}:${password}@` : "";
    const host = value("host").trim();
    const address = host.includes(":") && !host.startsWith("[") ? `[${host}]` : host;
    props.connect(`${scheme}://${auth}${address}:${value("port")}/${value("db")}`);
  }

  return (
    <form class="card space-y-4 p-5" onSubmit={submit} autocomplete="off">
      <div class="flex flex-wrap items-center gap-2">
        <h2 class="mr-auto text-sm font-semibold">Connect to Redis</h2>
        <button type="button" class="tool" aria-pressed={!fields()} onClick={() => setFields(false)}>URL</button>
        <button type="button" class="tool" aria-pressed={!!fields()} onClick={() => setFields(true)}>Host and port</button>
      </div>
      <p class="text-xs text-muted-foreground">Use an address reachable from the Crablite server.</p>
      <Show when={addresses().length}>
        <div class="max-h-40 space-y-1 overflow-y-auto">
          <h3 class="text-xs font-medium text-muted-foreground">Saved Redis connections</h3>
          <For each={addresses()}>{item =>
            <button type="button" class="tree-row font-mono" aria-label={`Use ${item.name}`} onClick={() => setFields(new URL(item.name))}>
              <Icon name="cable" class="size-4" /><span class="truncate">{item.name}</span>
            </button>
          }</For>
        </div>
      </Show>
      <Show when={fields()} keyed fallback={
        <div>
          <label for="redis-url" class="mb-1.5 block text-sm font-medium">Redis URL</label>
          <div class="flex gap-2">
            <input id="redis-url" name="url" required type={showUrl() ? "text" : "password"} spellcheck={false}
              class="input input-mono min-w-0 flex-1" placeholder="redis://localhost:6379/0" />
            <button type="button" class="btn btn-outline" onClick={() => setShowUrl(!showUrl())}>{showUrl() ? "Hide" : "Show"}</button>
          </div>
          <p class="mt-2 text-xs leading-5 text-muted-foreground">
            Use <code class="break-all">redis://user:password@host:6379/0</code> for password access or <code>rediss://</code> for TLS.
          </p>
        </div>
      }>{preset => {
        // Recreate all inputs when changing hosts, including the credential fields.
        const address = preset instanceof URL ? preset : undefined;
        return <div class="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
          <label class="col-span-2">Host
            <input name="host" value={address?.hostname ?? ""} class="input mt-1" required pattern="[^\/\s@?#]+" placeholder="localhost" spellcheck={false} />
          </label>
          <label>Port<input name="port" class="input mt-1" type="number" min="1" max="65535" required value={address?.port || "6379"} /></label>
          <label>Database<input name="db" class="input mt-1" type="number" min="0" required value={address?.pathname.slice(1) || "0"} /></label>
          <label class="col-span-2">Username<input name="username" class="input mt-1" placeholder="Optional" /></label>
          <label class="col-span-2">Password<input name="password" type="password" class="input mt-1" placeholder="Optional" /></label>
          <label class="col-span-2 flex items-center gap-2"><input name="tls" type="checkbox" checked={address?.protocol === "rediss:"} />Use TLS</label>
        </div>;
      }}</Show>
      <div class="flex flex-wrap items-center gap-3">
        <button type="submit" class="btn btn-default" disabled={isConnecting()}>
          <Icon name="cable" class="size-4" /> {isConnecting() ? "Connecting…" : "Connect"}
        </button>
        <span class="text-xs text-muted-foreground">Crablite does not save Redis credentials in your browser.</span>
      </div>
    </form>
  );
};

export default RedisConnectionForm;
