import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { redisPreview } from "../src/lib/redisPreview";

const key = randomUUID();
const port = 32000 + Math.floor(Math.random() * 10000);
const origin = `http://127.0.0.1:${port}`;
let server: ChildProcess;
let dbDir: string;

test.use({ channel: process.env.CHROME_CHANNEL || undefined });
test.beforeAll(async () => {
  dbDir = mkdtempSync(join(tmpdir(), "crablite-test-"));
  server = spawn("../backend/target/debug/crablite", [], {
    env: { ...process.env, API_KEY: key, PORT: String(port), DB_DIR: dbDir },
    stdio: "inherit",
  });
  await expect.poll(() => fetch(origin + "/api/health").then(r => r.ok).catch(() => false)).toBe(true);
});
test.afterAll(() => {
  server?.kill();
  if (dbDir) rmSync(dbDir, { recursive: true, force: true });
});

async function login(page: Page) {
  await page.goto(origin);
  await page.getByLabel("API key").fill(key);
  await page.getByRole("dialog").getByRole("button", { name: "Log In" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
}

async function createFile(page: Page, name: string) {
  await page.getByLabel("New database name").fill(name);
  await page.getByRole("button", { name: "Create & connect" }).click();
  await expect(page.getByLabel("SQL editor")).toBeVisible();
}

test("SQL selection, tree, query plan and connection isolation", async ({ page }) => {
  const errors: Error[] = [];
  page.on("pageerror", error => errors.push(error));
  await login(page);
  await createFile(page, "one");
  const editor = page.getByLabel("SQL editor");
  await editor.fill("CREATE TABLE entries(id INTEGER PRIMARY KEY, label TEXT)");
  await page.getByRole("button", { name: "Run", exact: true }).click();
  const tree = page.getByRole("complementary", { name: "Connections" });
  await tree.getByLabel("Columns of entries").click();
  await expect(tree.getByText("label", { exact: true })).toBeVisible();
  await editor.fill("SELECT 42 AS answer; DROP TABLE entries");
  await editor.press("ControlOrMeta+Home");
  for (let i = 0; i < 19; i++) await editor.press("Shift+ArrowRight");
  await page.getByRole("button", { name: "Run selection" }).click();
  await expect(page.getByRole("cell", { name: "42" })).toBeVisible();
  await expect(editor).toContainText("DROP TABLE entries");
  await tree.getByTitle("entries", { exact: true }).click();
  await expect(editor).toHaveText('SELECT * FROM "entries"');
  await page.getByTitle("Explain query plan").click();
  await expect(page.getByRole("cell", { name: "SCAN entries" })).toBeVisible();
  await page.getByRole("link", { name: "New connection" }).click();
  await createFile(page, "two");
  await expect(editor).not.toContainText("entries");
  await tree.getByTitle("one.db", { exact: true }).click();
  await expect(page.getByRole("cell", { name: "SCAN entries" })).toBeVisible();
  await page.getByRole("button", { name: "Query 1", exact: true }).click();
  await expect(editor).toContainText("DROP TABLE entries");
  await page.getByLabel("History", { exact: true }).click();
  await page.locator(".query-panel").getByText("CREATE TABLE", { exact: false }).click();
  await expect(editor).toContainText("CREATE TABLE");
  await expect(page.getByText("No results yet")).toBeVisible();
  await page.reload();
  await expect(tree.getByTitle("two.db", { exact: true })).toBeVisible();
  await expect(tree.getByTitle("entries", { exact: true })).toBeVisible();
  await tree.getByTitle("entries", { exact: true }).click();
  await expect(page.getByRole("tablist", { name: "Query tabs" }).getByTitle("entries", { exact: true })).toHaveCount(1);
  await tree.getByLabel("Disconnect two.db").click();
  await expect(tree.getByTitle("Open two.db")).toBeVisible();
  await tree.getByLabel("Disconnect one.db").click();
  await expect(page.getByLabel("New database name")).toBeVisible();
  expect(errors).toEqual([]);
});

test("mobile tree and reviewable assistant output", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 820 });
  await login(page);
  await createFile(page, "mobile");
  await page.getByRole("button", { name: "Toggle connections" }).click();
  await expect(page.getByTitle("mobile.db", { exact: true }).first()).toBeVisible();
  await page.getByLabel("Collapse sidebar").click();
  await page.getByLabel("SQL assistant").click();
  await page.route("**/api/correct", route => route.fulfill({ json: { sql: "SELECT 42" } }));
  await page.getByLabel("Ask for SQL").fill("return forty two");
  await page.getByText("Generate", { exact: true }).click();
  await page.getByText("Open in new tab").click();
  await page.getByLabel("Close panel").click();
  await expect(page.getByLabel("SQL editor")).toHaveText("SELECT 42");
  await expect(page.getByText("No results yet")).toBeVisible();
  expect(await page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(390);
});

test("collection pages preserve binary data, cursor and rank", () => {
  const hash = 'HSCAN "a b" 0 COUNT 100';
  const result = redisPreview(hash, hash, ["17", ["id", { hex: "ff" }]]);
  expect(result?.rows).toEqual([["id", { hex: "ff" }]]);
  expect(result?.next).toBe('HSCAN "a b" 17 COUNT 100');
  const range = 'ZRANGE "rank" 0 99 WITHSCORES';
  expect(redisPreview(range, range.replace("0 99", "100 199"), ["a", "2"])?.rows).toEqual([[100, "a", "2"]]);
  const stream = 'XRANGE "log" - + COUNT 100';
  expect(redisPreview(stream, stream, [["10-2", ["id", "5"]]])?.rows).toEqual([["10-2", "id", "5"]]);
});

test("Redis preview and key actions keep the SQL workspace intact", async ({ page }) => {
  const url = process.env.CRABLITE_TEST_REDIS_URL;
  test.skip(!url, "Requires a disposable Redis instance");
  await login(page);
  await createFile(page, "local");
  await page.getByLabel("SQL editor").fill("SELECT 17");
  await page.getByRole("link", { name: "New connection" }).click();
  await page.getByRole("button", { name: /Redis Key/ }).click();
  await page.getByLabel("Redis URL").fill(url!);
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(page.getByRole("link", { name: "Schema" })).toHaveCount(0);
  const name = `crablite-${randomUUID()}`;
  const editor = page.getByLabel("Redis command");
  await editor.fill(`SET "${name}" demo EX 60`);
  const run = page.getByRole("button", { name: "Run", exact: true });
  await run.click();
  await page.getByLabel("Redis key pattern").fill(name);
  await page.getByLabel("Scan keys", { exact: true }).click();
  await page.getByText(name, { exact: true }).click();
  await expect(page.getByLabel("Redis reply").locator("pre")).toHaveText("demo");
  await page.getByRole("tab", { selected: true }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Duplicate tab" }).click();
  await expect(page.getByRole("menu")).toBeHidden();
  await expect(editor).toHaveText(`GET "${name}"`);
  await expect(page.getByText("Run a Redis command")).toBeVisible();
  await page.getByLabel(`Actions for ${name}`).selectOption({ label: "Delete…" });
  await expect(editor).toHaveText(`DEL "${name}"`);
  await expect(page.getByLabel(`Actions for ${name}`)).toBeVisible();
  await run.click();
  await expect(page.getByLabel(`Actions for ${name}`)).toHaveCount(0);
  await page.getByTitle("local.db", { exact: true }).click();
  await expect(page.getByLabel("SQL editor")).toHaveText("SELECT 17");
  await expect(page.getByRole("link", { name: "Schema" })).toBeVisible();
});

test("tab menu targets background tabs and duplicates text without running it", async ({ page }) => {
  const errors: Error[] = [];
  page.on("pageerror", error => errors.push(error));
  await login(page);
  await createFile(page, "tab-actions");
  const editor = page.getByLabel("SQL editor");
  const tabs = page.getByRole("tab");
  const menu = page.getByRole("menu");
  const item = (name: string) => menu.getByRole("menuitem", { name, exact: true });
  await editor.fill("SELECT 42");
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await expect(page.getByRole("cell", { name: "42" })).toBeVisible();
  await tabs.first().click({ button: "right" });
  await expect(item("Close other tabs")).toBeDisabled();
  await expect(item("Close tabs to the left")).toBeDisabled();
  await expect(item("Close tabs to the right")).toBeDisabled();
  await item("New tab").click();
  await editor.fill("SELECT 17");
  await tabs.first().click({ button: "right" });
  await expect(editor).toHaveText("SELECT 17");
  page.once("dialog", dialog => dialog.accept("Answer"));
  await item("Rename tab").click();
  await expect(tabs).toHaveText(["Answer", "Query 2"]);
  await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "true");
  await tabs.first().click({ button: "right" });
  await item("Duplicate tab").click();
  await expect(tabs.last()).toHaveText("Answer (copy)");
  await expect(editor).toHaveText("SELECT 42");
  await expect(page.getByText("No results yet")).toBeVisible();
  await tabs.nth(1).click({ button: "right" });
  await item("Close tab").click();
  await expect(tabs).toHaveText(["Answer", "Answer (copy)"]);
  await expect(tabs.last()).toHaveAttribute("aria-selected", "true");
  expect(errors).toEqual([]);
});

test("tab menu closes groups relative to the target and protects drafts", async ({ page }) => {
  await login(page);
  await createFile(page, "tab-groups");
  const tabs = page.getByRole("tab");
  const editor = page.getByLabel("SQL editor");
  const action = async (index: number, name: string) => {
    await tabs.nth(index).click({ button: "right" });
    await page.getByRole("menuitem", { name, exact: true }).click();
  };
  for (let i = 0; i < 4; i++) await page.getByLabel("New query tab").click();
  await editor.fill("SELECT 5");
  await action(1, "Close tabs to the left");
  await expect(tabs).toHaveText(["Query 2", "Query 3", "Query 4", "Query 5"]);
  await expect(editor).toHaveText("SELECT 5");
  page.once("dialog", dialog => dialog.dismiss());
  await action(1, "Close tabs to the right");
  await expect(tabs).toHaveCount(4);
  page.once("dialog", dialog => dialog.accept());
  await action(1, "Close tabs to the right");
  await expect(tabs).toHaveText(["Query 2", "Query 3"]);
  await expect(tabs.last()).toHaveAttribute("aria-selected", "true");
  await action(0, "Close other tabs");
  await expect(tabs).toHaveText(["Query 2"]);
  await action(0, "Close all tabs");
  await expect(tabs).toHaveText(["Query 1"]);
  await expect(editor).toBeEditable();
});

test("tab menu supports keyboard navigation and outside dismissal", async ({ page }) => {
  await login(page);
  await createFile(page, "tab-keyboard");
  const button = page.getByRole("button", { name: "Query 1", exact: true });
  const menu = page.getByRole("menu");
  await page.getByLabel("History", { exact: true }).click();
  await button.press("Shift+F10");
  await expect(menu).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(menu.getByRole("menuitem", { name: "New tab" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(button).toBeFocused();
  await expect(page.getByLabel("Close panel")).toBeVisible();
  await button.click({ button: "right" });
  await expect(menu).toBeVisible();
  await page.getByLabel("SQL editor").click();
  await expect(menu).toBeHidden();
});
