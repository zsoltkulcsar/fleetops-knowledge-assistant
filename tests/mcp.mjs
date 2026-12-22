import assert from "node:assert/strict";
import { snapshot } from "../scripts/github.mjs";

let id = 0;
export async function connect(url) {
  async function rpc(method, params) {
    const res = await fetch(url + "/mcp", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        "MCP-Protocol-Version": "2025-06-18",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }),
    });
    const raw = await res.text();
    assert.equal(res.status, 200, raw);
    const json = JSON.parse(raw.match(/^data: *(\{.*\})/m)?.[1] ?? raw);
    assert.ok(!json.error, JSON.stringify(json.error));
    return json.result;
  }
  await rpc("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "folio-test", version: "1" },
  });
  const { tools } = await rpc("tools/list", {});
  assert.deepEqual(tools.map((t) => t.name).sort(), [
    "list_decisions",
    "list_projects",
    "read_section",
    "save_decision",
    "search_project",
  ]);
  return async (name, args = {}) => {
    const result = await rpc("tools/call", { name, arguments: args });
    assert.ok(!result.isError, JSON.stringify(result));
    return result.content.map((c) => c.text).join("\n");
  };
}

export function importFixture() {
  const result = snapshot("one", "demo/repo", (path) => {
    if (path.includes("trees"))
      return {
        tree: [
          { type: "blob", path: "docs/guide.md", sha: "123" },
          { type: "blob", path: ".env" },
        ],
      };
    if (path.includes("blobs"))
      return {
        encoding: "base64",
        content: Buffer.from("# Deploy\nShip on Monday").toString("base64"),
      };
    return [
      {
        number: 1,
        title: "Delivery issue",
        body: "Fix the queue",
        state: "open",
        html_url: "https://github.com/demo/repo/issues/1",
      },
      {
        number: 2,
        title: "Review",
        body: "Change approved",
        state: "closed",
        pull_request: {},
        html_url: "https://github.com/demo/repo/pull/2",
      },
    ];
  });
  assert.deepEqual(
    result.files.map((f) => f.path),
    ["docs/guide.md", "Issue-1.md", "PR-2.md"],
  );
  return result;
}
