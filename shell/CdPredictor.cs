// Suggests folders while `cd` is being typed. PowerShell asks for suggestions on every key press and
// draws them; this only answers. It never changes the line and never runs anything.
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Management.Automation;
using System.Management.Automation.Language;
using System.Management.Automation.Subsystem.Prediction;
using System.Text.RegularExpressions;
using System.Threading;

namespace ShellCompass
{
    public sealed class CdPredictor : ICommandPredictor
    {
        const int MostSuggestions = 50;
        const int MostScanned = 5000;

        static readonly Regex Command = new Regex(@"^(\s*(?:cd|chdir|sl|pushd|Set-Location|Push-Location)\s+)(.*)$", RegexOptions.IgnoreCase | RegexOptions.Singleline);
        static readonly Regex Plain = new Regex(@"^[\w.\\/:~+][\w.\\/:~+\-]*$");

        /// <summary>The shell's folder; null outside the file system. The profile script keeps it current.</summary>
        public static volatile string Folder;

        public Guid Id { get; } = new Guid("5d0b7c1e-3f0a-4a55-9c35-0f6f2a1f7c11");
        public string Name => "Compass";
        public string Description => "Suggests folders for cd.";

        public SuggestionPackage GetSuggestion(PredictionClient client, PredictionContext context, CancellationToken cancel)
        {
            var found = Suggest(context.InputAst.Extent.Text, Folder);
            // An empty package is an error for PowerShell; `default` means no suggestion.
            return found.Count == 0 ? default : new SuggestionPackage(found.Select(s => new PredictiveSuggestion(s)).ToList());
        }

        public static List<string> Suggest(string line, string folder)
        {
            var none = new List<string>();
            var m = Command.Match(line);
            if (!m.Success) return none;
            var typed = Unquote(m.Groups[2].Value);
            if (typed == null) return none;

            var cut = typed.LastIndexOfAny(new[] { '\\', '/' }) + 1;
            var parent = typed.Substring(0, cut);
            var start = typed.Substring(cut);
            if (start == "~" || start == "." || start == "..") return none;
            var place = Resolve(parent, folder);
            if (place == null) return none;

            var names = Children(place).Where(n => start.StartsWith(".") || !n.StartsWith(".")).ToList();
            var first = names.Where(n => n.StartsWith(start, StringComparison.OrdinalIgnoreCase));
            var rest = start == "" ? Enumerable.Empty<string>() : names.Where(n => n.IndexOf(start, StringComparison.OrdinalIgnoreCase) > 0);
            return first.Concat(rest)
                .Select(n => m.Groups[1].Value + Quote(parent + n))
                .Where(s => s != line)
                .Take(MostSuggestions)
                .ToList();
        }

        /// <summary>The path as meant, or null when the argument is more than a simple path.</summary>
        static string Unquote(string text)
        {
            if (text == "") return "";
            if (text[0] == '\'' || text[0] == '"')
            {
                var body = text.Substring(1);
                return body.IndexOf(text[0]) >= 0 || (text[0] == '"' && body.IndexOfAny(new[] { '$', '`' }) >= 0) ? null : body;
            }
            return text[0] == '-' || text.IndexOfAny(" \t\r\n$;|&(){}<>@#,`'\"*?[]".ToCharArray()) >= 0 ? null : text;
        }

        static string Resolve(string parent, string folder)
        {
            // PowerShell accepts both slashes everywhere; only Windows itself does.
            if (!OperatingSystem.IsWindows()) parent = parent.Replace('\\', '/');
            // Network paths could stall typing and would contact the server named in them.
            if (parent.Length > 1 && (parent[0] == '\\' || parent[0] == '/') && (parent[1] == '\\' || parent[1] == '/')) return null;
            if (parent.StartsWith("~")) return parent.Length > 1 && (parent[1] == '\\' || parent[1] == '/') ? Environment.GetFolderPath(Environment.SpecialFolder.UserProfile) + parent.Substring(1) : null;
            if (folder == null && !Path.IsPathFullyQualified(parent)) return null;
            try { return folder == null ? parent : Path.GetFullPath(parent, folder); }
            catch (ArgumentException) { return null; }
        }

        /// <summary>One argument for cd, whatever the folder is called. A name may hold `$(...)` or quotes.</summary>
        public static string Quote(string path)
        {
            if (Plain.IsMatch(path)) return path;
            return "'" + CodeGeneration.EscapeSingleQuotedStringContent(WildcardPattern.Escape(path)) + "'";
        }

        sealed class Listing { public string Place; public long At; public List<string> Names; }
        static Listing last;

        static List<string> Children(string place)
        {
            var known = last;
            if (known != null && known.Place == place && Environment.TickCount64 - known.At < 2000) return known.Names;
            var names = new List<string>();
            try
            {
                // Outside Windows, hidden only means a leading dot, and those are sorted out later.
                var skip = OperatingSystem.IsWindows() ? FileAttributes.Hidden | FileAttributes.System : 0;
                var options = new EnumerationOptions { IgnoreInaccessible = true, AttributesToSkip = skip };
                names.AddRange(new DirectoryInfo(place).EnumerateDirectories("*", options).Take(MostScanned).Select(d => d.Name).Where(n => !n.Any(char.IsControl)));
            }
            catch (Exception e) when (e is IOException || e is UnauthorizedAccessException || e is ArgumentException) { }
            names.Sort(StringComparer.CurrentCultureIgnoreCase);
            last = new Listing { Place = place, At = Environment.TickCount64, Names = names };
            return names;
        }
    }
}
