// Exercise the real .NET provider adapters with a local stub and a separate database.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import { connect, importFixture } from "./mcp.mjs";
import { unlinkSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const library = mkdtempSync(join(tmpdir(), "folio-"));
for (const id of ["one", "two"]) {
  const dir = join(library, id, "decisions");
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, "notes.md"),
    "# Owner\nTeam " + id + "\n# Owner\nBackup " + id + "\n",
  );
}
const imports = mkdtempSync(join(tmpdir(), "imports-"));
const databaseName = "stub_" + process.pid + "_" + Date.now();
const sql = (statement) =>
  execFileSync("docker", [
    "compose",
    "exec",
    "-T",
    "db",
    "psql",
    "-U",
    "postgres",
    "-d",
    "folio",
    "-v",
    "ON_ERROR_STOP=1",
    "-c",
    statement,
  ]);
const chats = [];
let vectors = 0;
const server = createServer(async (req, res) => {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  const body = JSON.parse(raw);
  const isEmbedding = req.url.endsWith("/embeddings");
  if (isEmbedding) vectors++;
  else chats.push(body.messages);
  res.setHeader("content-type", "application/json");
  res.end(
    JSON.stringify(
      isEmbedding
        ? {
            object: "list",
            model: "test",
            data: [
              {
                object: "embedding",
                index: 0,
                embedding: Buffer.from(
                  new Float32Array([1, 0, 0]).buffer,
                ).toString("base64"),
              },
            ],
            usage: { prompt_tokens: 2, total_tokens: 2 },
          }
        : {
            id: "test",
            object: "chat.completion",
            created: 1,
            model: "test",
            choices: [
              {
                index: 0,
                finish_reason: "stop",
                message: {
                  role: "assistant",
                  content: chats.length === 1 ? "1" : "999",
                },
              },
            ],
          },
    ),
  );
});
sql("CREATE DATABASE " + databaseName);
server.listen(0, "127.0.0.1");
await once(server, "listening");
const start = () =>
  spawn(
    "dotnet",
    ["api/bin/Debug/net10.0/api.dll", "--urls", "http://127.0.0.1:0"],
    {
      env: {
        ...process.env,
        Library: library,
        SCAN_SECONDS: "1",
        Imports: imports,
        OLLAMA_URL: "",
        AI_ENDPOINT: "http://127.0.0.1:" + server.address().port + "/v1",
        AI_KEY: "stub",
        AI_CHAT: "test",
        AI_EMBED: "test",
        ConnectionStrings__Index:
          "Host=127.0.0.1;Port=" +
          (process.env.DB_PORT || 55471) +
          ";Database=" +
          databaseName +
          ";Username=postgres;Password=local-folio",
      },
    },
  );
let app = start();
let logs = "";
app.stdout.on("data", (d) => (logs += d));
app.stderr.on("data", (d) => (logs += d));
try {
  for (
    let n = 0;
    n < 200 && !logs.includes("Now listening") && app.exitCode === null;
    n++
  )
    await delay(100);
  const url = logs.match(/Now listening on: (http:\/\/127\.0\.0\.1:\d+)/)?.[1];
  assert.ok(url, logs);
  const ask = async () =>
    await (
      await fetch(url + "/api/one/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: '{"question":"Owner"}',
      })
    ).json();
  const first = await ask();
  assert.equal(first.answer, "Team one");
  assert.deepEqual(first.matches, [
    "decisions/notes.md#owner",
    "decisions/notes.md#owner-2",
  ]);
  assert.equal((await ask()).source, null);
  assert.equal(vectors, 6);
  assert.equal(chats.length, 2);
  assert.ok(!JSON.stringify(chats).includes("Team two"));
  assert.equal(
    (
      await fetch(url + "/mcp", {
        method: "POST",
        headers: { Origin: "https://other.invalid" },
      })
    ).status,
    403,
  );
  const call = await connect(url);
  assert.match(await call("list_projects"), /one/);
  assert.match(
    await call("read_section", { project: "one", id: first.matches[0] }),
    /Team one/,
  );
  const note = JSON.parse(
    await call("save_decision", {
      project: "one",
      title: "Retry policy",
      text: "Use two attempts.",
    }),
  );
  assert.match(
    await call("list_decisions", { project: "one" }),
    /two attempts/,
  );
  assert.doesNotMatch(
    await call("list_decisions", { project: "two" }),
    /two attempts/,
  );
  const file = join(library, "one", "update.md");
  const snapshot = join(imports, "example.json");
  writeFileSync(file, "# Release\nVersion A");
  writeFileSync(snapshot, JSON.stringify(importFixture()));
  const until = async (fn) => {
    for (let i = 0; i < 50; i++) {
      if (await fn()) return;
      await delay(100);
    }
    assert.fail("Index did not converge");
  };
  const section = async (id) =>
    await fetch(url + "/api/one/section?id=" + encodeURIComponent(id));
  await until(
    async () =>
      (await section("update.md#release")).ok &&
      (await section("@github/demo/repo/PR-2.md#pr-2-review")).ok,
  );
  writeFileSync(file, "# Release\nVersion B");
  await until(
    async () =>
      (await (await section("update.md#release")).json()).text === "Version B",
  );
  unlinkSync(file);
  unlinkSync(snapshot);
  await until(
    async () =>
      (await section("update.md#release")).status === 404 &&
      (await section("@github/demo/repo/PR-2.md#pr-2-review")).status === 404,
  );
  app.kill();
  await once(app, "exit");
  app = start();
  logs = "";
  app.stdout.on("data", (d) => (logs += d));
  app.stderr.on("data", (d) => (logs += d));
  await until(() => logs.includes("Now listening"));
  const restarted = logs.match(
    /Now listening on: (http:\/\/127\.0\.0\.1:\d+)/,
  )?.[1];
  const again = await connect(restarted);
  assert.match(
    await again("list_decisions", { project: "one" }),
    /two attempts/,
  );
  const remove = (project) =>
    fetch(restarted + "/api/" + project + "/decisions/" + note.section, {
      method: "DELETE",
    });
  assert.equal((await remove("two")).status, 404);
  assert.equal((await remove("one")).status, 204);
  assert.doesNotMatch(
    await again("list_decisions", { project: "one" }),
    /two attempts/,
  );
  console.log(
    "Provider, MCP, refresh, GitHub fixture and persistent memory checks passed",
  );
} finally {
  if (app.exitCode === null) {
    app.kill();
    await once(app, "exit");
  }
  server.close();
  sql("DROP DATABASE " + databaseName + " WITH (FORCE)");
}
