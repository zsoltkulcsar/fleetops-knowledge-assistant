using Npgsql;

var builder = WebApplication.CreateBuilder(args);
var db = NpgsqlDataSource.Create(builder.Configuration.GetConnectionString("Index")
    ?? "Host=127.0.0.1;Port=55471;Database=folio;Username=postgres;Password=local-folio");
await using var database = db;
var search = new Search(builder.Configuration, db);
await search.Index();
var app = builder.Build();
app.UseDefaultFiles();
app.UseStaticFiles();
app.MapGet("/api/projects", () => new
{
    mode = search.Mode,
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
