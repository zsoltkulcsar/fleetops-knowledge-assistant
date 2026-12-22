import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const url = process.env.BASE_URL || "http://127.0.0.1:5087";
const cases = JSON.parse(readFileSync(new URL("golden.json", import.meta.url)));
const ask = (project, question, mode) =>
  fetch(url + "/api/" + project + "/ask", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question, mode }),
  });
assert.equal((await ask("absent", "Support hours")).status, 404);
assert.equal((await ask("atlas", "  ")).status, 400);
assert.equal((await ask("atlas", "x".repeat(1001))).status, 400);
assert.equal(
  (await fetch(url + "/api/atlas/section?id=Publishing.md%23podcast-duration"))
    .status,
  404,
);
for (const mode of ["vector", "hybrid"]) {
  let recalled = 0,
    correct = 0,
    faithful = 0,
    cited = 0,
    abstained = 0;
  for (const { project, question, expected } of cases) {
    const res = await ask(project, question, mode);
    assert.equal(res.status, 200, await res.clone().text());
    const { source, answer, matches } = await res.json();
    if (expected && matches.includes(expected)) recalled++;
    if (source) {
      cited++;
      assert.equal(source.project, project);
      assert.ok(matches.includes(source.id));
      const passage = await fetch(
        url +
          "/api/" +
          project +
          "/section?id=" +
          encodeURIComponent(source.id),
      );
      assert.equal(passage.status, 200);
      if ((await passage.json()).text === answer) faithful++;
      if (source.id === expected) correct++;
    } else {
      assert.equal(answer, "Not in the docs.");
      if (!expected) abstained++;
    }
    if ((source?.id ?? null) !== expected)
      console.log(mode, question, source?.id);
  }
  const total = cases.filter((c) => c.expected).length;
  console.log(mode, {
    recallAt5: recalled + "/" + total,
    correctSource: correct + "/" + total,
    exactQuote: faithful + "/" + cited,
    abstention: abstained + "/" + (cases.length - total),
  });
  assert.equal(faithful, cited);
  if (mode === "hybrid") {
    assert.equal(abstained, cases.length - total);
    assert.ok(
      correct >= 22 && correct === cited,
      "Expected at least 22 correct answers and no incorrect citations",
    );
  }
}
