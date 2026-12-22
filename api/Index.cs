using Npgsql;
using System.Text.Json;
using System.Text.RegularExpressions;

record Decision(string Title, string Text);
record Import(string Project, string Repo, ImportedFile[] Files);
record ImportedFile(string Path, string Text);

partial class Search
{
    readonly IConfiguration config;
    readonly SemaphoreSlim writer = new(1);
    readonly HttpClient ollama = new();
    bool UseOllama => !string.IsNullOrWhiteSpace(config["OLLAMA_URL"]);
    public bool Stale { get; set; }
    public const string MemoryPath = "@memory/Decisions";

    async Task<string> Ollama(string text, bool query, CancellationToken ct)
    {
        var prefix = query ? "search_query: " : "search_document: ";
        using var response = await ollama.PostAsJsonAsync(config["OLLAMA_URL"]!.TrimEnd('/') + "/api/embed",
            new { model = config["OLLAMA_MODEL"] ?? "nomic-embed-text", input = prefix + text }, ct);
        response.EnsureSuccessStatusCode();
        var result = await response.Content.ReadFromJsonAsync<JsonElement>(ct);
        return result.GetProperty("embeddings")[0].GetRawText();
    }

    IEnumerable<Passage> Documents()
    {
        foreach (var page in Library.Read(config["Library"] ?? "../examples"))
        {
            if (page.Path.StartsWith('@')) throw new InvalidDataException("Paths beginning with @ are reserved");
            yield return page;
        }
        if (config["Imports"] is not { Length: > 0 } folder) yield break;
        foreach (var file in Directory.EnumerateFiles(folder, "*.json").Order())
        {
            var snapshot = JsonSerializer.Deserialize<Import>(File.ReadAllText(file), JsonSerializerOptions.Web)!;
            if (!Regex.IsMatch(snapshot.Project, "^[a-z0-9][a-z0-9_-]*$")) throw new InvalidDataException("Invalid import project");
            foreach (var item in snapshot.Files)
                foreach (var p in Library.Split(snapshot.Project, "@github/" + snapshot.Repo + "/" + item.Path, item.Text.Split('\n')))
                    yield return p;
        }
    }

    public async Task Initialize()
    {
        await using var cmd = db.CreateCommand("""
            CREATE EXTENSION IF NOT EXISTS vector;
            CREATE TABLE IF NOT EXISTS decisions (
              project text, id text, title text, body text, created timestamptz DEFAULT now(),
              PRIMARY KEY(project,id));
            CREATE TABLE IF NOT EXISTS passages (
              project text, path text, section text, title text, body text, embedding vector,
              words tsvector GENERATED ALWAYS AS (to_tsvector('simple',title || ' ' || body)) STORED,
              PRIMARY KEY(project,path,section));
            CREATE INDEX IF NOT EXISTS passages_words ON passages USING gin(words);
            """);
        await cmd.ExecuteNonQueryAsync();
        await Refresh(default, initial: true);
    }

    public async Task<Passage?> Refresh(CancellationToken ct, bool initial = false, string? project = null, Decision? note = null, string? remove = null)
    {
        await writer.WaitAsync(ct);
        try
        {
            var pages = Documents().ToList();
            var active = pages.Select(p => p.Project).ToHashSet();
            if (project != null && !active.Contains(project)) return null;
            await using var conn = await db.OpenConnectionAsync(ct);
            await using var tx = await conn.BeginTransactionAsync(ct);
            Passage? changed = null;
            if (note != null && project != null)
            {
                if (note.Title?.Trim() is not { Length: > 0 and <= 120 } title ||
                   note.Text?.Trim() is not { Length: > 0 and <= 1600 } text || (title + text).Contains('\0'))
                    throw new ArgumentException("Supply a title (1–120 characters) and decision (1–1600 characters).");
                await using var cmd = new NpgsqlCommand("""
                  INSERT INTO decisions(project,id,title,body) VALUES($1,$2,$3,$4)
                  ON CONFLICT DO NOTHING
                  """, conn, tx);
                changed = new(project, MemoryPath, Guid.NewGuid().ToString("N"), title, text);
                foreach (var value in new[] { project, changed.Section, title, text }) cmd.Parameters.AddWithValue(value);
                await cmd.ExecuteNonQueryAsync(ct);
            }
            if (remove != null && project != null)
            {
                changed = Pages.FirstOrDefault(p => p.Project == project && p.Path == MemoryPath && p.Section == remove);
                if (changed == null) return null;
                await using var cmd = new NpgsqlCommand("DELETE FROM decisions WHERE project=$1 AND id=$2", conn, tx);
                cmd.Parameters.AddWithValue(project);
                cmd.Parameters.AddWithValue(remove);
                await cmd.ExecuteNonQueryAsync(ct);
            }
            await using (var cmd = new NpgsqlCommand("SELECT project,id,title,body FROM decisions ORDER BY created,id", conn, tx))
            await using (var reader = await cmd.ExecuteReaderAsync(ct))
            {
                while (await reader.ReadAsync(ct))
                    if (active.Contains(reader.GetString(0))) pages.Add(new(reader.GetString(0), MemoryPath, reader.GetString(1), reader.GetString(2), reader.GetString(3)));
            }
            if (!initial && Pages.SequenceEqual(pages)) return changed;
            var old = Pages.ToHashSet();
            if (initial)
            {
                await using var clear = new NpgsqlCommand("DELETE FROM passages", conn, tx);
                await clear.ExecuteNonQueryAsync(ct);
            }
            foreach (var p in old.Except(pages))
            {
                await using var del = new NpgsqlCommand("DELETE FROM passages WHERE project=$1 AND path=$2 AND section=$3", conn, tx);
                foreach (var value in new[] { p.Project, p.Path, p.Section }) del.Parameters.AddWithValue(value);
                await del.ExecuteNonQueryAsync(ct);
            }
            foreach (var p in pages.Where(p => !old.Contains(p)))
            {
                await using var insert = new NpgsqlCommand("INSERT INTO passages(project,path,section,title,body,embedding) VALUES ($1,$2,$3,$4,$5,$6::vector)", conn, tx);
                foreach (var value in new[] { p.Project, p.Path, p.Section, p.Title, p.Text, await Vector(p.Title + " " + p.Text, ct) })
                    insert.Parameters.AddWithValue(value);
                await insert.ExecuteNonQueryAsync(ct);
            }
            await tx.CommitAsync(ct);
            Pages = pages.ToArray();
            return changed;
        }
        finally { writer.Release(); }
    }
}

class Watcher(Search search, IConfiguration config, ILogger<Watcher> log) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(Math.Max(1, config.GetValue("SCAN_SECONDS", 10))));
        while (await timer.WaitForNextTickAsync(ct))
        {
            try { await search.Refresh(ct); search.Stale = false; }
            catch (Exception e) when (!ct.IsCancellationRequested)
            {
                search.Stale = true;
                log.LogError(e, "Index update failed. Retaining last successful snapshot.");
            }
        }
    }
}
