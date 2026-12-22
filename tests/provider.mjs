// Exercise the real .NET provider adapters with a local stub and a separate database.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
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
const app = spawn(
  "dotnet",
  ["api/bin/Debug/net10.0/api.dll", "--urls", "http://127.0.0.1:0"],
  {
    env: {
      ...process.env,
      Library: library,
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
  console.log("Provider checks passed");
} finally {
  if (app.exitCode === null) {
    app.kill();
    await once(app, "exit");
  }
  server.close();
  sql("DROP DATABASE " + databaseName + " WITH (FORCE)");
}
