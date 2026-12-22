import { execFileSync } from "node:child_process";
import { writeFileSync, renameSync, mkdirSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { join } from "node:path";

function github(path) {
  return JSON.parse(
    execFileSync("gh", ["api", "--hostname", "github.com", path], {
      encoding: "utf8",
      maxBuffer: 32 * 1024 * 1024,
      timeout: 60000,
    }),
  );
}

export function snapshot(project, repo, api = github) {
  if (
    !/^[a-z0-9][a-z0-9_-]*$/.test(project) ||
    !/^[\w-]+\/[\w-][\w.-]*$/.test(repo)
  )
    throw Error("Expected project-id and owner/repository");
  const base = "repos/" + repo;
  const tree = api(base + "/git/trees/HEAD?recursive=1");
  if (tree.truncated)
    throw Error("GitHub truncated the tree. Mount the docs folder directly.");
  const files = [];
  for (const entry of tree.tree) {
    if (
      entry.type !== "blob" ||
      entry.mode === "120000" ||
      !/^(readme\.md|docs\/.*\.(md|txt))$/i.test(entry.path)
    )
      continue;
    if (entry.size > 2000000) throw Error("Oversized document: " + entry.path);
    const blob = api(base + "/git/blobs/" + entry.sha);
    if (blob.encoding !== "base64") throw Error("Unexpected encoding");
    files.push({
      path: entry.path,
      text: Buffer.from(blob.content, "base64").toString("utf8"),
    });
  }
  // GitHub's issues endpoint returns both issue and pull request records.
  for (let page = 1; ; page++) {
    const items = api(base + "/issues?state=all&per_page=100&page=" + page);
    for (const item of items) {
      const type = item.pull_request ? "PR" : "Issue";
      files.push({
        path: type + "-" + item.number + ".md",
        text:
          "# " +
          type +
          " " +
          item.number +
          " " +
          item.title +
          "\n" +
          item.html_url +
          " (" +
          item.state +
          ")\n" +
          (item.body || ""),
      });
    }
    if (items.length < 100) break;
  }
  return { project, repo, tree: tree.sha, files };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const [project, repo, flag] = process.argv.slice(2);
  if (!project || !repo || (flag && flag !== "--watch"))
    throw Error(
      "Usage: node scripts/github.mjs project-id owner/repo [--watch]",
    );
  const folder = fileURLToPath(new URL("../imports/", import.meta.url));
  const sync = () => {
    const result = snapshot(project, repo);
    mkdirSync(folder, { recursive: true });
    const dest = join(
      folder,
      project + "--" + repo.replace("/", "--") + ".json",
    );
    const temp = dest + "." + process.pid + ".tmp";
    writeFileSync(temp, JSON.stringify(result), { mode: 0o600 });
    renameSync(temp, dest);
    console.log(
      new Date().toISOString(),
      project,
      result.files.length,
      "sources",
      dest,
    );
  };
  sync();
  if (flag)
    setInterval(
      () => {
        try {
          sync();
        } catch (e) {
          console.error(e.message);
        }
      },
      15 * 60 * 1000,
    );
}
