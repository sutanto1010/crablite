import { Component, Show, createSignal } from "solid-js";
import { isConnecting } from "../lib/store";
import Icon from "./Icon";

const RedisConnectionForm: Component<{ connect: (url: string) => void }> = (props) => {
  const [fields, setFields] = createSignal(false);
  const [showUrl, setShowUrl] = createSignal(false);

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
        <button type="button" class="tool" aria-pressed={fields()} onClick={() => setFields(true)}>Host and port</button>
      </div>
      <p class="text-xs text-muted-foreground">Use an address reachable from the Crablite server.</p>
      <Show when={fields()} fallback={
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
      }>
        <div class="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
          <label class="col-span-2">Host
            <input name="host" class="input mt-1" required pattern="[^\/\s@?#]+" placeholder="localhost" spellcheck={false} />
          </label>
          <label>Port<input name="port" class="input mt-1" type="number" min="1" max="65535" required value="6379" /></label>
          <label>Database<input name="db" class="input mt-1" type="number" min="0" required value="0" /></label>
          <label class="col-span-2">Username<input name="username" class="input mt-1" placeholder="Optional" /></label>
          <label class="col-span-2">Password<input name="password" type="password" class="input mt-1" placeholder="Optional" /></label>
          <label class="col-span-2 flex items-center gap-2"><input name="tls" type="checkbox" />Use TLS</label>
        </div>
      </Show>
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
