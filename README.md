<p align="center">
  <img src="frontend/public/logo.png" width="96" alt="Crablite logo">
</p>

# Crablite

Crablite is a lightweight, self-hosted web workspace for **SQLite and Redis**. Open a SQLite file, run a query, then switch to Redis to check a cached value. Each connection keeps its own tabs, results, and recent commands while you work.

[Get started](#usage) · [Features](#features) · [Screenshots](#screenshots) · [Configuration](#configuration) · [API](#api-overview)

![SQLite workspace showing a bookstore query, ten orders in the results grid, and the optional SQL assistant](doc/workspace-sqlite.png)

## Features

### Workspace

- **Connections** — Crablite remembers each connection in this browser until you remove it. Green dots mark live connections. Select a disconnected entry under **Saved connections** to reconnect.
- **Resizable sidebar** — On desktop, drag the right edge of the Connections panel or focus the divider and use the left and right arrow keys. Crablite remembers the width in this browser. Double-click the divider to reset it.
- **Editor tabs** — Preview a table, view, or Redis key in its own tab. Edit a preview to keep it as a draft. Right-click a tab or press `Shift+F10` to rename, duplicate, or close tabs.
- **Saved queries** — Save SQL and Redis commands per database. Search by name or text, filter by tag, and sort by name, creation date, or last update. Open a saved query or history entry for review before running it.
- **Session restore** — Reopen Crablite in the same browser to restore open connections, the active editor, and up to 20 tabs per database. Results and recent history stay in memory only.
- **Keyboard shortcuts** — Open the command palette with `Ctrl+K`, run with `Ctrl+Enter`, and save with `Ctrl+S`. Use `Cmd` on macOS. The responsive layout supports light and dark themes.

### SQLite

- **Query editor** — Run a selection or the entire editor, use table name completion, and inspect a query plan with **Explain**.
- **Results** — Browse paginated rows, switch between table, JSON, and CSV views, or export a page or selected rows as CSV.
- **Row editing** — Edit cells or delete selected rows in eligible single-table results that include the primary key. Duplicate rows when SQLite can assign a new integer primary key.
- **Schema and internals** — Inspect columns, foreign keys, indexes, views, and triggers. Copy schema DDL or check PRAGMA values and `sqlite_schema` entries.
- **File management** — Create, upload, rename, and delete `.db` files under `DB_DIR`. Crablite scans subdirectories and checks the SQLite header on uploads up to 256 MiB.
- **Optional SQL assistant** — Generate or fix SQL with an OpenAI-compatible provider. Selecting a table sends its schema and a sample row with your prompt. Review the response in a new tab before you run it.

### Redis

- **Key explorer** — Scan by pattern, filter by type, and switch between a flat list and a tree of colon-separated prefixes. Each key shows its type and remaining lifetime at scan time.
- **Value inspector** — Browse collection pages, open individual cells, and expand nested JSON. Copy the original text from either the formatted or raw view.
- **Console** — Run one command at a time and switch between collection tables and raw replies. The key menu drafts commands to set or remove an expiry, rename a key, or delete it. You decide when to run them.

### Access

Sign in with an API key to start a 30-day session with a signed HttpOnly cookie. API clients can use the `x-api-key` header. Cloudflare Turnstile is optional.

## Screenshots

### Redis key explorer

Select a sorted set to see each member’s rank and score. The editor keeps the first preview command while the results header shows the command for the current page.

![Redis in dark mode showing the books:weekly sorted set with ten ranked titles and their scores](doc/workspace-redis.png)

<details>
<summary><strong>Redis JSON viewer</strong> — browse a key by prefix and inspect its nested values</summary>

![Redis tree expanded to user:42:profile with the profile displayed as collapsible JSON](doc/workspace-redis-json.png)

</details>

### Tab context menu

Right-click a background tab without leaving your current query. Duplicate its text without running it, or close tabs to either side. Crablite asks for confirmation if closing a group of tabs would discard drafts.

The tab menu landed after v26.12.1. [Build from source](#development) to try it on `master`.

![Context menu on the customers tab while Recent orders remains active](doc/workspace-tabs.png)

<details>
<summary><strong>SQLite schema explorer</strong> — columns, foreign keys, and indexes</summary>

![Orders table with foreign keys to books and customers and indexes on date and customer](doc/workspace-schema.png)

</details>

<details>
<summary><strong>Saved queries</strong> — search, tags, and sorting</summary>

![Six saved bookstore queries sorted by name with sales, inventory, and shipping tags](doc/workspace-saved.png)

</details>

## Tech Stack

- **Backend**: Rust, Axum, SQLx, redis-rs, Tokio
- **Frontend**: Solid.js, Solid Router, Vite, TailwindCSS v4, CodeMirror, Kobalte

The workspace design takes inspiration from [DBX](https://github.com/t8y2/dbx).

## Usage

Choose a [prebuilt binary](#prebuilt-binary-linuxmacoswindows) from this repository or run the Docker image below. For the latest changes on `master`, [build from source](#development).

### Docker Run

```bash
docker run -d \
  -p 3000:3000 \
  -v $(pwd)/data:/app/db \
  -e API_KEY=your_secret_key \
  --name crablite \
  wangyucode/crablite
```

### Docker Compose

```yaml
services:
  crablite:
    image: wangyucode/crablite
    ports:
      - "3000:3000"
    volumes:
      - ./data:/app/db
    environment:
      - API_KEY=your_secret_key
```

### Prebuilt Binary (Linux/macOS/Windows)

1. Download the archive for your operating system and architecture from [GitHub Releases](https://github.com/sutanto1010/crablite/releases).
2. Extract the archive and run the application from the extracted directory:

```bash
tar -xzf crablite-v<VERSION>-<TARGET>.tar.gz
cd crablite-v<VERSION>-<TARGET>
API_KEY=your_secret_key ./crablite
```

`<TARGET>` is the Rust target triple, e.g. `x86_64-unknown-linux-musl`, `aarch64-unknown-linux-musl`, or `x86_64-pc-windows-gnu`. Windows archives are `.zip` and contain `crablite.exe`. Keep `dist/` in the extracted directory because it contains the WebUI assets. Open `http://localhost:3000` after the application starts.

To update a prebuilt binary in place later, run from the extracted directory:

```bash
./crablite --update
```

This checks `sutanto1010/crablite` GitHub Releases, downloads the matching `<TARGET>` archive, and replaces the binary plus `dist/` (old binary kept as `.bak`). The install writes to a temp file and renames over the old binary, so updating while the old binary is running no longer fails with `Text file busy (ETXTBSY)`. Use `./crablite --update --check-only` to check only (exit `10` = update available), or `-y`/`--yes` to skip confirmation. Inside Docker use `docker pull` instead.

For system installs (e.g. `/opt/crablite`), use the shipped `update.sh` instead — it handles `sudo`, atomic binary replacement, `dist/` backup, and `systemd` restart:

```bash
sudo /opt/crablite/update.sh --dir /opt/crablite --yes
```

Each release archive contains `update.sh`, and it is also published as a standalone release asset:

```bash
curl -fsSL https://github.com/sutanto1010/crablite/releases/latest/download/update.sh | sudo bash -s -- --dir /opt/crablite --yes
```

Useful flags: `--check-only`, `--version X.Y.Z`, `--no-restart`, `--service NAME` (empty disables `systemd` handling), `--dir DIR`.

### Connecting to a database

For **SQLite**, mount or copy your `.db` files into `DB_DIR`. Choose a file in **New connection → SQLite** or create one there.

For **Redis**, choose **New connection → Redis**. Enter a URL or choose **Host and port** to set the host, port, database number, optional credentials and TLS. The address must be reachable from the Crablite server. In Docker, use the Redis service name on the shared network. For example, `redis://cache:6379/0` selects database 0 on the service named `cache`. Use `redis://:password@host:6379/1` for password authentication or `rediss://user:password@host:6380/1` for ACL credentials over TLS. Percent-encode special characters in credentials.

Use the **Keys** search box to scan by pattern such as `user:*`. Choose a type or switch to **Tree** to group keys like `user:42:profile` under `user:` and `42:`. Filters and group counts cover only the keys scanned so far. A **+** means the scan is incomplete. **Scan more** continues even after an empty page and keeps expanded groups open.

Select a key to preview it. For hashes, lists, sets, sorted sets and streams, use **First**, **Previous** and **Next** to navigate within a tab. Each step reads live data, so results can change between visits. Selecting the key again returns to the first page.

Click any collection cell to inspect its full value. Strings containing a JSON object or array open in **JSON** view. Expand nested values or choose **Raw** to see the original text. **Copy** preserves the original string, including whitespace and large numbers.

The console accepts one command per run. Try each line separately.

```text
SET greeting "hello world" EX 60
GET greeting
TTL greeting
```

The console supports common read and write commands against a standalone Redis server. It excludes server administration, scripts, transactions, blocking commands, and subscriptions. To change databases, reconnect with a different database number. The server needs permission to run `PING` for connection checks and `SCAN`, `TYPE`, and `TTL` for key browsing.

Crablite remembers open connections in this browser using their IDs, SQLite paths, and Redis addresses without credentials. The server keeps up to 32 live connections in memory. After a server restart or eviction, Crablite tries to reopen existing SQLite files and Redis connections that used no credentials. If Redis requires a login, select the saved address and enter your credentials again.

Disconnecting or logging out closes live sessions and keeps the saved list for your next login. To remove an entry, disconnect it and select **Remove from saved connections** in the sidebar. This leaves the SQLite file or Redis database, saved queries, and editor tabs intact.

Editor contents, including command arguments, are saved in browser storage and Crablite's SQLite metadata database. Keep secrets out of the editor.

### Configuration

**DB files**: Database files are scanned recursively under `DB_DIR` (default: `db`, which is `/app/db` in Docker). Subdirectory paths (e.g., `rust/sqlite.db`) are supported for Docker volume mounts like `./rust/data/db:/app/db/rust`. The metadata database `.crablite_metadata.db` is created in the same directory and hidden from listings.

**Environment Variables**:

| Variable | Default | Description |
| --- | --- | --- |
| API_KEY | `your-super-secure-key` | Authentication key for accessing the WebUI and `x-api-key` API header. |
| DB_DIR | `db` (`/app/db` in Docker) | Directory used to discover and store SQLite database files. |
| PORT | `3000` | Port on which the backend listens. Must be a valid `u16` port number. |
| RUST_LOG | `crablite=debug,tower_http=debug` | Logging level configuration. Docker image defaults to `info`. |
| OPENAI_API_KEY | - | OpenAI API key (required for AI assistant). |
| OPENAI_BASE_URL | `https://api.openai.com/v1` | OpenAI API base URL. |
| OPENAI_MODEL | `gpt-5.4-mini` | OpenAI model name. |
| TURNSTILE_SECRET_KEY | - | Cloudflare Turnstile Secret Key (optional; enables CAPTCHA verification alongside API key). |
| TURNSTILE_SITE_KEY | - | Cloudflare Turnstile Public Site Key (optional; required if `TURNSTILE_SECRET_KEY` is configured). |
| SESSION_SECRET | Derived from `API_KEY` | Secret key used to sign HttpOnly session cookies (optional). |

To use a different database directory in Docker, set `DB_DIR` and mount your volume at the same path, for example `-e DB_DIR=/data -v $(pwd)/data:/data`. To use a different port, set `PORT` and publish the same container port, for example `-e PORT=8080 -p 8080:8080`.

> **Tip**: For development, create a `.env` file in `backend/` directory to configure these variables.

## API Overview

All endpoints except `GET /api/health` and `GET /api/auth/config` require either the session cookie from `POST /api/auth/login` or the `x-api-key` header.

- `GET /api/health` - health check with binary version.
- `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/config` - session auth and Turnstile config.
- `POST /api/connect` accepts `{"kind":"sqlite","path":"app.db","create":true}` or `{"kind":"redis","url":"redis://cache:6379/0"}`. Send the returned `id` in `x-connection-id` with database requests. Older SQLite clients can still send a path without `kind` to use the shared default connection.
- `GET /api/connection` returns the workspace connection's `id`, `kind`, and `name`. `DELETE /api/connection` disconnects it.
- `POST /api/redis/keys` accepts `{"pattern":"user:*","cursor":"0"}` and returns keys and the next cursor as a string. Cursor `"0"` in a reply marks the end.
- `POST /api/redis/command` accepts `{"command":"GET greeting"}` and returns `reply`, `execution_time` in milliseconds and `refresh_keys`. Binary data outside UTF-8 is returned as a hex object.
- `GET /api/db-files`, `PUT /api/db-files/{path}`, `DELETE /api/db-files/{path}`, `POST /api/db-files/rename` - database file management.
- `GET /api/tables`, `GET /api/schema`, `GET /api/schema/table?name=...`, `GET /api/internals` - metadata for the connected database.
- `POST /api/query` - execute SQL; `SELECT`/`PRAGMA`/`EXPLAIN`/`WITH`/`RETURNING` queries are paginated (`limit` defaults to 100, max 1000) with `total_rows`.
- `POST /api/correct` - AI SQL correction (`{ sql, table }`).
- `GET/POST /api/saved-queries`, `PUT/DELETE /api/saved-queries/{id}` - saved queries scoped by `db` with optional `search` and `tag` filters.

## Development

### 1. Start Frontend Development Server

Node.js (v18+) and pnpm are required.

```bash
cd frontend
pnpm install
pnpm start
```

The frontend service runs at `http://localhost:5173` by default and proxies `/api` to `http://localhost:3000`.

### 2. Start Backend API Service

Rust (cargo) is required.

```bash
cd backend
cargo run
```

The backend service runs at `http://localhost:3000`.

### Tests

Run `cargo test` in `backend/` and `pnpm exec tsc --noEmit` in `frontend/`. To exercise a disposable Redis instance, run `CRABLITE_TEST_REDIS_URL=redis://localhost:6379/0 cargo test -- --include-ignored`. The Redis integration test writes a randomly named key with a 60-second expiry and deletes it.

To run the workspace tests, build the backend with `cargo build` in `backend/`. In `frontend/`, run `pnpm build`, `pnpm exec playwright install chromium` and `pnpm exec playwright test`. Set `CHROME_CHANNEL=chrome` to use installed Chrome. The tests start Crablite with a temporary database directory. Set `CRABLITE_TEST_REDIS_URL` to a disposable instance to include the live Redis browser test.

### Adding an engine

Define its connection target and session variant in `backend/src/handlers/connection.rs` and `backend/src/database.rs`. Add the corresponding target in `frontend/src/lib/api.ts` and register its label, editor, capabilities and execution adapter in `frontend/src/lib/engines.ts`. Supply an engine-specific connection form, explorer and result view where needed. Use a stable, credential-free database name for saved queries and tabs. Test switching, disconnecting and restoring sessions alongside both existing engines.

### 3. Build for Release

**Build Frontend**:

```bash
cd frontend
pnpm build
```

The build artifacts are located in `frontend/dist`.

**Build Backend**:

```bash
cd backend
cargo build --release
```

The release binary is located in `backend/target/release`. At runtime the backend serves static files from `./dist`, so copy `frontend/dist` to `dist/` next to the binary for local runs.

## How to Release

Install and authenticate the [GitHub CLI](https://cli.github.com/) before publishing. Pushing to `master` also triggers the existing Docker image publish workflow.

1. Update `version` in `backend/Cargo.toml`, update the lockfile, and commit and push the changes:

```bash
cargo check --manifest-path backend/Cargo.toml
```

2. Run the release script from a clean worktree:

```bash
./release.sh
```

The script requires `cargo`, `cargo-zigbuild`, `gh`, `git`, `pnpm`, `rustc`, `rustup`, `tar`, `zip`, and `zig`. It builds the frontend, builds the backend for the host plus `x86_64-unknown-linux-musl`, `aarch64-unknown-linux-musl`, `x86_64-pc-windows-gnu`, and `aarch64-pc-windows-gnullvm`, packages each binary with `frontend/dist`, pushes the `v<VERSION>` tag, and publishes the archives to GitHub Releases. To add archives built on other platforms to an existing release, use `gh release upload "v${VERSION}" <ARCHIVE>`.

## Documentation

For detailed design documentation, please refer to [doc/design.md](doc/design.md).
