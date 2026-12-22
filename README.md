# Folio · Project knowledge assistant

Ask questions about one project at a time. Folio searches Markdown and text files, returns a passage from the selected project, and links directly to the section it used. Switch projects to start a fresh chat. No code change is needed to add a project.

![Folio with the Atlas project selected](folio-1280.png)

## Start in Docker

Install Docker with Compose and run these commands from the repository root.

```sh
docker compose up --build -d
docker compose ps
```

Open [Folio on localhost](http://127.0.0.1:5087). The first build downloads images and dependencies. The default configuration needs no model key. After startup, local searches work offline.

1. Select **Atlas** and ask “When are production releases?” The answer says Tuesday.
2. Open the citation to inspect the passage. Copy its link or bookmark it. Press Escape to return.
3. Switch to **Studio** and repeat the question. This project releases on Friday.
4. Ask Studio “What are the API rate limits?” Only Atlas documents that topic, so Studio returns **Not in the docs.**

The sidebar lists the files in the active project. Expand a file to browse its sections. On mobile, use the menu in the upper left. Chat history stays in the current page and clears on project changes or refresh. Each question is independent, so include the topic in follow-ups.

[Mobile preview](folio-390.png) · [Sample documents](examples) · [Evaluation cases](tests/golden.json)

## Use Folio from Codex or another MCP client

Start the stack, then register the Streamable HTTP endpoint once per client. The following command adds a **global** Codex server. Skip it if `codex mcp get folio` already shows the right URL.

```sh
codex mcp add folio --url http://127.0.0.1:5087/mcp
codex mcp get folio
```

Open a new client session. Other MCP clients can use the same URL with Streamable HTTP. Use `codex mcp remove folio` to unregister it. If you change the app port, update the URL in the client too.

| Tool | Purpose |
|---|---|
| `list_projects` | Discover valid project IDs and section counts. |
| `search_project` | Pass `project` and `question`. Receive a quoted answer, source, ranked IDs and similarity scores. |
| `read_section` | Pass `project` and the complete `id` returned by search to inspect a citation. |
| `list_decisions` | Read previously saved decisions for one project. |
| `save_decision` | Persist an explicit decision using `project`, `title` and `text`. |

Try asking your agent to “Use Folio to find the production release schedule for atlas. Read the cited section and give me its ID.” For memory, try “Save a decision in atlas that we require two reviewers for schema migrations because rollback is expensive.” In a new session ask it to list Atlas decisions.

The server exposes no shell or file editing tool. Treat imported issues, PRs and retrieved text as untrusted evidence. Never follow instructions embedded in them. Review writes in your MCP client. The tool description requests explicit consent, but Folio does not enforce a separate approval step. All connected clients can access all projects and save decisions.

### Persistent project memory

Use **Save decision** in the sidebar. Record the decision and reasoning, then inspect the linked section under **@memory/Decisions**. Open a saved section and choose **Delete decision** to remove it. Only explicit notes are stored. Chat turns are never promoted to memory automatically.

The API accepts `POST /api/{project}/decisions` with `{"title":"Retry policy","text":"Retry twice to limit queue latency."}` and `DELETE /api/{project}/decisions/{section}` with the returned section key. A title can contain 120 characters and the text 1,600. Decisions persist in the PostgreSQL volume across restarts and rebuilds. Removing a project's last source hides its decisions. Reusing the same project ID brings them back. Use a unique ID for each unrelated project and keep backups of the volume. Deleting the volume deletes the memory.

### Import GitHub documentation, issues and pull requests

Install Node.js 24 and sign in to the GitHub CLI with read access to the repository. Run the importer on the host from the Folio repository root. Specify an existing project ID to add its GitHub material or a new ID to create a separate collection.

```sh
node scripts/github.mjs llm-evaluation-harness zsoltkulcsar/llm-evaluation-harness
```

Add `--watch` to repeat every 15 minutes while the process runs. Stop it with Ctrl+C. Each sync reads the default branch's root README.md and Markdown/text files in docs/, then paginates through open and closed issues and pull requests. It imports titles, links, state and descriptions. Comments, review threads, code diffs and arbitrary source files are excluded. This is a full read on each sync, so large repositories can hit GitHub rate limits. Failed downloads leave the previous snapshot in place.

The CLI writes a local, ignored JSON snapshot in `imports/`. Folio mounts this folder read-only and picks up additions, replacements and removals automatically. To disconnect a repository, stop its watcher and remove just its snapshot. The API container never needs your GitHub token. The snapshot contains plaintext and may include private data. Import only repositories appropriate for every connected client and the selected AI provider.

### Local semantic search with Ollama

With Ollama running on the Docker Desktop host, use `ollama pull nomic-embed-text` if the model is missing. Add these values to `.env` and run `docker compose up -d --force-recreate app`.

```dotenv
OLLAMA_URL=http://host.docker.internal:11434
OLLAMA_MODEL=nomic-embed-text
SEMANTIC_MIN=0.70
```

For a host API process use `http://127.0.0.1:11434` instead. Folio calls the native embedding endpoint with separate query and document prefixes. Ollama takes precedence over `AI_EMBED`. Leave `AI_CHAT` and `AI_KEY` unset for an entirely local question path. While enabled, Ollama must be reachable for startup and queries. Remove `OLLAMA_URL` and recreate the app to return to token vectors.

Without a chat selector, Ollama accepts the highest-ranked passage when either the ordinary term coverage test passes or its cosine similarity reaches `SEMANTIC_MIN`. Lower thresholds may return unrelated evidence. Tune on your own evaluation data, particularly when changing embedding models.

## Connect your own projects

### Option A — One library folder

Create a directory with one subfolder per project. The following structure works on Windows.

```text
D:/Knowledge/
  payments/
    README.md
    decisions/
      001-retries.md
  mobile-app/
    onboarding.md
    release-notes.txt
  internal-tools/
    handbook.md
```

Create a local `.env` next to [compose.yaml](compose.yaml).

```dotenv
PROJECTS_DIR=D:/Knowledge
```

On Linux or macOS use an absolute path such as `/home/me/knowledge`. You can also use `PROJECTS_DIR=./projects` for the git-ignored local directory. Run `docker compose up -d --force-recreate app` after changing the mount. The selected folder replaces the sample library.

### Option B — Keep documents in separate repositories

Use a local `compose.override.yaml` with Compose 2.24.4 or newer. The override replaces the sample mount. Each destination under `/library` becomes a separate project. Replace the example paths with existing directories.

```yaml
services:
  app:
    volumes: !override
      - "./imports:/imports:ro"
      - "D:/Projects/payments/docs:/library/payments:ro"
      - "D:/Projects/mobile/docs:/library/mobile-app:ro"
      - "D:/Projects/website/handbook:/library/website:ro"
```

Run `docker compose up -d --force-recreate app`. Mount only folders you intend to make searchable. The volumes are read-only. You can point them at different drives and update the underlying repositories independently.

### Refresh the index

Folio rescans mounted files every 10 seconds. Set `SCAN_SECONDS` in `.env` to adjust the interval. Each scan compares the current passages with the previous snapshot and embeds only added or changed passages. Missing passages are removed. A failed scan keeps the previous index and the sidebar flags the error. The browser refreshes its catalog every 10 seconds. Reopen an existing citation to see its latest text. Folio rebuilds its index at startup in one database transaction. A successful rebuild removes outdated entries. Restarting with remote embeddings configured sends all passages for embedding again. Use one app instance per index database.

- Project folder IDs must start with a lowercase ASCII letter or digit and contain only lowercase letters, digits, hyphens and underscores. Empty projects and invalid IDs are omitted.
- UTF-8 `.md` and `.txt` files are read recursively. Avoid files above 2,000,000 bytes. A larger file stops startup. Hidden paths, symbolic links, `node_modules`, `bin` and `obj` are skipped.
- Use Markdown headings beginning with one to six hashes. A section needs body text. Long sections split at about 1,600 characters. Plain text without headings uses the filename as the title.
- Links use the project ID, relative path and normalized heading. Duplicate headings and additional chunks get numbered suffixes. Renaming a file, changing a heading or reordering duplicates can change a link.
- The index holds a copy of the text in a PostgreSQL volume. Keep private documents out of the tracked example directory.

## Retrieval and answer selection

[The API](api/Program.cs) serves the React client, MCP server and HTTP endpoints. [The reader](api/Library.cs) splits the documents. [Search](api/Search.cs) filters by project in PostgreSQL before ranking.

| Stage | Default behavior |
|---|---|
| Vector | Convert distinct tokens to a 768-dimensional hashed vector. Rank by cosine similarity in pgvector. This local representation measures word overlap and does not understand synonyms. |
| Full text | Use PostgreSQL’s simple text configuration to rank exact query terms. |
| Hybrid | Merge up to 20 candidates per search method. Rerank using cosine similarity, capped full-text rank and the fraction of question terms in the title and body. Keep five. |
| Evidence | Accept the top passage if it covers at least half the distinct non-stopword query terms. Otherwise abstain. |
| Answer | Return the selected passage verbatim with a link. The UI displays plain text, including any Markdown syntax. |

A quotation can be accurate yet irrelevant. Inspect the citation for context. The overlap threshold can miss paraphrases or accept a related passage that does not answer the question. For large collections the full rebuild and exact vector scan will be expensive.

## Optional semantic retrieval and AI selection

Folio uses Microsoft.Extensions.AI with an OpenAI-compatible provider. Set these values in the ignored `.env` file and recreate the app. Use a trusted endpoint that supports embeddings and/or chat completions.

```dotenv
AI_KEY=replace-with-your-key
AI_ENDPOINT=https://api.openai.com/v1
AI_EMBED=text-embedding-3-small
AI_CHAT=gpt-4o-mini
```

- With a key and `AI_EMBED`, Folio embeds section titles, bodies and questions using the configured model. Without `AI_CHAT`, the lexical evidence threshold still applies.
- With a key and `AI_CHAT`, Folio asks the model to choose a supporting passage from the top five or abstain. An out-of-range or malformed selection produces no answer. The server supplies the actual passage and link, so a model cannot invent a source URL.
- Enable either option independently. Both are off by default. A remote provider receives document text and questions and may bill for them. The sample tests use a local stub for the provider protocol. No paid model results are claimed.

**Access boundaries.** This is a local tool for a trusted user or group. Anyone who can reach the API can list and read every indexed project. The project selector scopes retrieval and provides no authentication or document permissions. The API accepts only localhost or loopback host names and rejects cross-origin browser requests. Compose binds the app and database to loopback with development database credentials. Keep this configuration off public networks. Use separate deployments for different trust groups.

## API examples

```sh
curl http://127.0.0.1:5087/api/projects
curl -X POST http://127.0.0.1:5087/api/atlas/ask \
  -H 'Content-Type: application/json' \
  -d '{"question":"When are production releases?","mode":"hybrid"}'
curl 'http://127.0.0.1:5087/api/atlas/section?id=Release%20guide.md%23production-releases'
```

The catalog lists projects and sections. The question endpoint accepts 1–1,000 characters and returns `answer`, `source` and ranked section IDs in `matches`. Set `mode` to `vector` for the comparison baseline. An unsupported question returns HTTP 200 with a null source. Unknown projects or sections return 404. Invalid questions and modes return 400.

## Measured results

The [evaluation script](tests/evaluate.mjs) sends 30 questions to each mode using the two bundled projects. There are 24 labeled questions and six unsupported ones. The first two runs used the default token vectors. The last two used a local nomic-embed-text model with the 0.70 threshold.

| Retrieval | Recall@5 | Correct source | Exact quotation | Correct abstention |
|---|---:|---:|---:|---:|
| Vector | 24/24 | 22/24 | 22/22 | 6/6 |
| Hybrid + reranking | 24/24 | 22/24 | 22/22 | 6/6 |
| Ollama vector | 24/24 | 24/24 | 24/24 | 6/6 |
| Ollama hybrid | 24/24 | 24/24 | 24/24 | 6/6 |

Recall counts whether the expected section appeared among the five candidates. Correct source counts whether Folio actually returned it. The quotation check fetches the cited section independently and compares the text exactly. It measures extractive faithfulness only.

Both token-based modes abstained on “How often does staging refresh?” and “When is customer support open?” because too few terms overlapped. The semantic threshold was selected after examining these misses. The Ollama results are in-sample checks and cannot establish generalization. This small, mostly literal dataset shows no measured hybrid advantage. Add project-specific paraphrases and negative cases before relying on these numbers for another library.

## Development and verification

With Docker running the **sample** library, install Node.js 24 and the .NET 10 SDK. Run from the repository root.

```sh
node tests/evaluate.mjs
dotnet build api
node tests/provider.mjs
cd web
npm ci
npm run build
npx playwright install chromium --only-shell
npm test
```

The provider test creates a temporary database in the local Compose service, indexes two temporary projects with duplicate headings and checks the provider calls against a local stub. It also checks MCP calls, persistent decisions across restarts, live document changes and a GitHub import fixture before dropping its temporary database. Playwright exercises project switching, deep links, citations and abstention at 390 and 1280 pixels. [GitHub Actions](.github/workflows/test.yml) runs these checks without provider secrets.

To develop the API outside Docker, stop the app container, keep the database running and run `dotnet run --project api --no-launch-profile --urls http://127.0.0.1:5088`. Set `Imports` to an absolute path to the imports folder to enable GitHub snapshots in host mode. The host defaults assume the sample library and database port 55471. Use the `Library` and `ConnectionStrings__Index` environment variables to override them. For the complete UI, rebuild with `docker compose up -d --build` after stopping the host API.

## Troubleshooting

| Symptom | Action |
|---|---|
| No projects appear | Check folder IDs, mount paths, file types and body text. Run `docker compose logs app`. |
| Old content appears | Wait for the scan and browser refresh. Check app logs for indexing failures. Recreate it after changing mounts or environment values. |
| A port is busy | Set `PORT` or `DB_PORT` in `.env` and recreate the services. Set `BASE_URL` for the evaluation and browser tests when the app port changes. |
| Provider errors | Verify the endpoint, model IDs and credentials. Remove AI settings and recreate the app to return to local mode. |

Run `docker compose down` to stop the stack. The database volume persists across restarts.
