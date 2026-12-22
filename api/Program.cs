using Npgsql;

var builder = WebApplication.CreateBuilder(args);
var db = NpgsqlDataSource.Create(builder.Configuration.GetConnectionString("Index")
    ?? "Host=127.0.0.1;Port=55471;Database=folio;Username=postgres;Password=local-folio");
await using var database = db;
var search = new Search(builder.Configuration, db);
await search.Initialize();
builder.Services.AddSingleton(search);
builder.Services.AddHostedService<Watcher>();
builder.Services.AddMcpServer().WithHttpTransport(o => o.SessionMode = ModelContextProtocol.AspNetCore.HttpServerSessionMode.Stateless).WithTools<FolioTools>();
var app = builder.Build();
app.Use(async (context, next) =>
{
    var request = context.Request;
    if (request.Host.Host is not ("127.0.0.1" or "localhost" or "[::1]") ||
       (request.Headers.Origin.Count > 0 && request.Headers.Origin.ToString() != $"{request.Scheme}://{request.Host}"))
    {
        context.Response.StatusCode = 403;
        return;
    }
    await next();
});
app.MapMcp("/mcp");
app.MapPost("/api/{project}/decisions", async Task<IResult> (string project, Decision note, CancellationToken ct) =>
{
    try { return await search.Refresh(ct, project: project, note: note) is { } p ? Results.Ok(p) : Results.NotFound(); }
    catch (ArgumentException) { return Results.BadRequest(); }
});
app.MapDelete("/api/{project}/decisions/{id}", async Task<IResult> (string project, string id, CancellationToken ct) =>
    await search.Refresh(ct, project: project, remove: id) is null ? Results.NotFound() : Results.NoContent());
app.UseDefaultFiles();
app.UseStaticFiles();
app.MapGet("/api/projects", () => new
{
    mode = search.Mode,
    stale = search.Stale,
    projects = search.Pages.GroupBy(p => p.Project).Select(g => new
    {
        id = g.Key,
        sections = g.Select(p => new { p.Id, p.Title, p.Path })
    })
});
app.MapGet("/api/{project}/section", (string project, string id) =>
    search.Pages.FirstOrDefault(p => p.Project == project && p.Id == id) is { } p
        ? Results.Ok(p) : Results.NotFound());
app.MapPost("/api/{project}/ask", search.Ask);
await app.RunAsync();
