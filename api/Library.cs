using System.Text.RegularExpressions;

record Passage(string Project, string Path, string Section, string Title, string Text)
{
    public string Id => Path + "#" + Section;
}

static class Library
{
    public static IEnumerable<Passage> Read(string root)
    {
        var options = new EnumerationOptions
        {
            RecurseSubdirectories = true,
            AttributesToSkip = FileAttributes.ReparsePoint | FileAttributes.Hidden,
            IgnoreInaccessible = false
        };
        foreach (var dir in Directory.EnumerateDirectories(root).Order())
        {
            var project = Path.GetFileName(dir);
            if (!Regex.IsMatch(project, "^[a-z0-9][a-z0-9_-]*$") ||
                File.GetAttributes(dir).HasFlag(FileAttributes.ReparsePoint)) continue;
            foreach (var file in Directory.EnumerateFiles(dir, "*", options).Order())
            {
                if (Path.GetExtension(file).ToLowerInvariant() is not (".md" or ".txt")) continue;
                var path = Path.GetRelativePath(dir, file).Replace('\\', '/');
                if (path.Split('/').Any(s => s.StartsWith('.') || s is "node_modules" or "bin" or "obj")) continue;
                if (new FileInfo(file).Length > 2_000_000) throw new Exception($"Split large file: {path}");
                var title = Path.GetFileNameWithoutExtension(path);
                var used = new HashSet<string>();
                var lines = new List<string>();
                string? fence = null;
                IEnumerable<Passage> Flush()
                {
                    var text = string.Join("\n", lines).Trim();
                    lines.Clear();
                    var slug = Regex.Replace(title.ToLowerInvariant(), @"[^\p{L}\p{N}]+", "-").Trim('-');
                    if (slug == "") slug = "section";
                    while (text.Length > 0)
                    {
                        var key = slug;
                        for (var i = 2; !used.Add(key); i++) key = $"{slug}-{i}";
                        var n = Math.Min(1600, text.Length);
                        if (n < text.Length)
                        {
                            var cut = text.LastIndexOfAny([' ', '\n'], n);
                            if (cut > 800) n = cut;
                            if (char.IsHighSurrogate(text[n - 1])) n--;
                        }
                        yield return new(project, path, key, title, text[..n].Trim());
                        text = text[n..].Trim();
                    }
                }
                foreach (var line in File.ReadLines(file))
                {
                    var marker = Regex.Match(line, @"^ {0,3}(\x60{3,}|~{3,})");
                    if (marker.Success)
                    {
                        if (fence == null) fence = marker.Groups[1].Value;
                        else if (line.Trim().StartsWith(fence)) fence = null;
                    }
                    var heading = Regex.Match(line, @"^#{1,6}\s+(.+)$");
                    if (fence == null && heading.Success)
                    {
                        foreach (var part in Flush()) yield return part;
                        title = heading.Groups[1].Value.Trim();
                    }
                    else lines.Add(line);
                }
                foreach (var part in Flush()) yield return part;
            }
        }
    }
}
