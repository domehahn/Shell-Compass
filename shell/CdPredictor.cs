// Suggests folders while `cd` is being typed. PowerShell asks for suggestions on every key press and
// draws them; this only answers. Step() works out the line for the Left and Right keys, ToggleBranches()
// the one for `b`. Nothing here changes the line itself. It starts Git to list branches, and Orca to open a tab.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Management.Automation;
using System.Management.Automation.Language;
using System.Management.Automation.Subsystem.Prediction;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;

namespace ShellCompass
{
    public sealed class CdPredictor : ICommandPredictor
    {
        static readonly char[] Slashes = { '\\', '/' };
        const int MostSuggestions = 50;
        const int MostScanned = 5000;

        static readonly Regex Command = new Regex(@"^(\s*(?:cd|chdir|sl|pushd|Set-Location|Push-Location)\s+)(.*)$", RegexOptions.IgnoreCase | RegexOptions.Singleline);
        static readonly Regex Plain = new Regex(@"^[\w.\\/:~+][\w.\\/:~+\-]*$");

        static readonly Regex PlainBranch = new Regex(@"^\w[\w./+\-]*$");

        /// <summary>The shell's folder; null outside the file system. The profile script keeps it current.</summary>
        public static volatile string Folder;

        public Guid Id { get; } = new Guid("5d0b7c1e-3f0a-4a55-9c35-0f6f2a1f7c11");
        public string Name => "Compass";
        public string Description => "Suggests folders for cd.";

        public SuggestionPackage GetSuggestion(PredictionClient client, PredictionContext context, CancellationToken cancel)
        {
            var line = context.InputAst.Extent.Text;
            var found = BranchLines(line) ?? Suggest(line, Folder);
            shown = new Shown { Line = line, Found = found };
            // An empty package is an error for PowerShell; `default` means no suggestion.
            return found.Count == 0 ? default : new SuggestionPackage(found.Select(s => new PredictiveSuggestion(s)).ToList());
        }

        sealed class Shown { public string Line; public List<string> Found; }
        /// <summary>The line last asked about and its answer. Choosing from the list does not ask again.</summary>
        static volatile Shown shown;
        static string walked;

        /// <summary>
        /// The line after Right (into the chosen folder) or Left (out to the folder above). Null while the
        /// person is typing rather than choosing: then the keys move the cursor as always.
        /// </summary>
        public static string Step(string line, int cursor, bool into)
        {
            if (!AtEnd(line, cursor) || !(Chosen(line) || line == walked)) return null;
            return walked = Walk(line, Folder, into);
        }

        static bool Chosen(string line)
        {
            var list = shown;
            return list != null && line != list.Line && list.Found.Contains(line);
        }

        /// <summary>After a step into a quoted path, the cursor stands before the closing quote.</summary>
        static bool AtEnd(string line, int cursor) => cursor == line.Length || (cursor == line.Length - 1 && line.EndsWith("'"));

        /// <summary>`Line` is the cd command, `Asked` the line that stands for its branch list, and `Typed` the one whose folder list it was chosen from.</summary>
        sealed class Branches { public string Line, Asked, Typed; public List<string> Lines; }
        static volatile Branches branches;

        /// <summary>Where the repository stands in the folder list ToggleBranches() went back to, from 1; otherwise 0.</summary>
        public static int Mark { get; private set; }

        /// <summary>
        /// The line after `b`: with a Git repository chosen, one that lists its branches; from there, the
        /// folder list again, with the repository to be marked in it. Null when `b` is just a letter. `git` is the full path of Git, or null.
        /// </summary>
        public static string ToggleBranches(string line, int cursor, string git)
        {
            Mark = 0;
            var open = branches;
            if (open != null && cursor == line.Length && (line == open.Asked || open.Lines.Contains(line)))
            {
                branches = null;
                Mark = Find(Target(open.Line, false), open.Typed);
                walked = open.Line;
                return Mark > 0 ? open.Typed : open.Line;
            }
            var m = Command.Match(line);
            if (!m.Success || !AtEnd(line, cursor)) return null;
            var path = Unquote(m.Groups[2].Value);
            // After a slash, letters narrow down what is in the folder.
            if (string.IsNullOrEmpty(path) || path.IndexOfAny(Slashes, path.Length - 1) >= 0) return null;
            var place = Target(line, false);
            if (place == null || !(Directory.Exists(Path.Combine(place, ".git")) || File.Exists(Path.Combine(place, ".git")))) return null;
            // A typed path may go on with a b; a chosen one is complete.
            if (!Chosen(line) && line != walked && Path.GetDirectoryName(place) is string above
                && Children(above).Any(n => n.StartsWith(Path.GetFileName(place) + "b", StringComparison.OrdinalIgnoreCase))) return null;

            var names = git == null ? null : ReadBranches(git, place);
            var lines = names == null ? new List<string> { line + "  # Git cannot list the branches" }
                : names.Count == 0 ? new List<string> { line + "  # no other branches" }
                : names.Select(n => line + " && git switch " + n).ToList();
            // Typed in full or reached with Left: go back to the list of the folder around it.
            var typed = Chosen(line) ? shown.Line : m.Groups[1].Value + Around(path);
            // The space makes PowerShell ask again, and Enter still only goes to the folder.
            branches = new Branches { Line = line, Asked = line + " ", Typed = typed, Lines = lines };
            return branches.Asked;
        }

        /// <summary>What to offer while the branch list is open; null when it is not. Other lines close it.</summary>
        public static List<string> BranchLines(string line)
        {
            var open = branches;
            if (open == null) return null;
            if (!line.StartsWith(open.Asked, StringComparison.Ordinal))
            {
                branches = null;
                return null;
            }
            var typed = line.Substring(open.Asked.Length);
            return open.Lines.Where(l => l != line && l.IndexOf(typed, open.Line.Length, StringComparison.OrdinalIgnoreCase) >= 0).Take(MostSuggestions).ToList();
        }

        /// <summary>The folder `n` is about: the one chosen from the list. Null when `n` is just a letter.</summary>
        public static string ChosenFolder(string line, int cursor)
        {
            if (!AtEnd(line, cursor) || !(Chosen(line) || line == walked)) return null;
            var m = Command.Match(line);
            var path = m.Success ? Unquote(m.Groups[2].Value) : null;
            // After a slash, letters narrow down what is in the folder.
            if (string.IsNullOrEmpty(path) || path.IndexOfAny(Slashes, path.Length - 1) >= 0) return null;
            var place = Target(line, false);
            return place != null && Directory.Exists(place) ? place : null;
        }

        /// <summary>What the new terminal is told. The folder is only text, whatever it is called.</summary>
        public static string GoTo(string place, bool windows) => windows
            ? "cd -LiteralPath '" + CodeGeneration.EscapeSingleQuotedStringContent(place) + "'"
            : "cd '" + place.Replace("'", "'\\''") + "'";

        /// <summary>Opens a folder in a new terminal tab of Orca. `orca` is the full path of its command line tool.</summary>
        public static bool OpenTab(string orca, string place, string workspace)
        {
            var args = new List<string> { "terminal", "create", "--json", "--focus", "--command", GoTo(place, OperatingSystem.IsWindows()) };
            if (OperatingSystem.IsWindows()) args.AddRange(new[] { "--shell", "pwsh.exe" });
            if (!string.IsNullOrEmpty(workspace)) args.AddRange(new[] { "--worktree", "id:" + workspace });
            return Run(orca, args, 10000) != null;
        }

        /// <summary>What follows `git switch` for every branch but the current one, the newest first. Null if Git fails.</summary>
        static List<string> ReadBranches(string git, string place)
        {
            var output = Run(git, new[] { "-C", place, "for-each-ref", "--sort=-committerdate", "--format=%(HEAD)%(refname) %(symref)", "refs/heads", "refs/remotes" }, 3000);
            return output == null ? null : ParseBranches(output);
        }

        /// <summary>What a program prints, or null if it fails or takes too long.</summary>
        static string Run(string program, IEnumerable<string> args, int wait)
        {
            var start = new ProcessStartInfo(program) { UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true, RedirectStandardInput = true, StandardOutputEncoding = Encoding.UTF8, WorkingDirectory = Path.GetDirectoryName(program) };
            foreach (var a in args) start.ArgumentList.Add(a);
            foreach (var name in start.Environment.Keys.Where(k => k.StartsWith("GIT_", StringComparison.OrdinalIgnoreCase)).ToList()) start.Environment.Remove(name);
            start.Environment["GIT_NO_LAZY_FETCH"] = "1";
            try
            {
                using var process = Process.Start(start);
                process.StandardInput.Close();
                var output = process.StandardOutput.ReadToEndAsync();
                var errors = process.StandardError.ReadToEndAsync();
                if (!Task.WaitAll(new Task[] { output, errors }, wait) || !process.WaitForExit(1000))
                {
                    process.Kill();
                    return null;
                }
                return process.ExitCode == 0 ? output.Result : null;
            }
            catch (Exception e) when (e is System.ComponentModel.Win32Exception || e is InvalidOperationException || e is IOException || e is AggregateException) { return null; }
        }

        public static List<string> ParseBranches(string output)
        {
            const string Local = "refs/heads/", Remote = "refs/remotes/";
            // Each line: `*` or a space, the full name, a space, and for `origin/HEAD` the branch it points at.
            var refs = output.Split('\n').Select(l => l.TrimEnd('\r')).Where(l => l.Length > 1).Select(l => (Current: l[0] == '*', Parts: l.Substring(1).Split(' '))).ToList();
            var here = refs.Select(r => r.Parts[0]).Where(n => n.StartsWith(Local)).Select(n => n.Substring(Local.Length)).ToHashSet();
            var found = new List<string>();
            foreach (var (current, parts) in refs)
            {
                if (current || (parts.Length > 1 && parts[1] != "")) continue;
                var remote = parts[0].StartsWith(Remote);
                var name = parts[0].Substring(remote ? Remote.Length : Local.Length);
                if (name.StartsWith("-") || name.Any(char.IsControl) || (remote && here.Contains(name.Substring(name.IndexOf('/') + 1)))) continue;
                found.Add((remote ? "--track " : "") + (PlainBranch.IsMatch(name) ? name : "'" + CodeGeneration.EscapeSingleQuotedStringContent(name) + "'"));
            }
            return found;
        }

        /// <summary>The line one level further in or out; the same line when there is no such level.</summary>
        public static string Walk(string line, string folder, bool into)
        {
            var m = Command.Match(line);
            var path = m.Success ? Unquote(m.Groups[2].Value) : null;
            if (path == null) return line;
            var cut = path.LastIndexOfAny(Slashes) + 1;
            var slash = cut > 0 ? path[cut - 1] : Path.DirectorySeparatorChar;
            if (into) return cut == path.Length ? line : m.Groups[1].Value + Quote(path + slash);

            // The list shows what is in `level`; Left shows what is in the folder above it.
            var level = path.Substring(0, cut);
            var place = level == "" ? folder : Resolve(level, folder);
            if (place == null || Path.GetDirectoryName(Path.TrimEndingDirectorySeparator(place)) is not string above) return line;
            var inner = level.TrimEnd(Slashes);
            var name = inner.Substring(inner.LastIndexOfAny(Slashes) + 1);
            if (name == "" || name == ".") level = ".." + slash;
            else if (name == "..") level += ".." + slash;
            else if (name == "~") level = Path.EndsInDirectorySeparator(above) ? above : above + slash;
            else level = inner.Substring(0, inner.Length - name.Length);
            return m.Groups[1].Value + (level == "" ? "" : Quote(level));
        }

        /// <summary>Where the folder that Left came out of stands in the new list, from 1; 0 if it is not there.</summary>
        public static int Position(string before, string after)
        {
            string from = Target(before, true), to = Target(after, true);
            if (from == null || to == null) return 0;
            return Find(from, after);
        }

        static int Find(string place, string list) => Suggest(list, Folder).FindIndex(s => string.Equals(Target(s, false), place, StringComparison.OrdinalIgnoreCase)) + 1;

        static string Around(string path)
        {
            var cut = path.LastIndexOfAny(Slashes) + 1;
            return cut == 0 ? "" : Quote(path.Substring(0, cut));
        }

        static string Target(string line, bool level)
        {
            var m = Command.Match(line);
            var path = m.Success ? Unquote(m.Groups[2].Value) : null;
            if (path == null) return null;
            if (level) path = path.Substring(0, path.LastIndexOfAny(Slashes) + 1);
            var place = path == "" ? Folder : Resolve(path, Folder);
            return place == null ? null : Path.TrimEndingDirectorySeparator(Path.GetFullPath(place));
        }

        public static List<string> Suggest(string line, string folder)
        {
            var none = new List<string>();
            var m = Command.Match(line);
            if (!m.Success) return none;
            var typed = Unquote(m.Groups[2].Value);
            if (typed == null) return none;

            var cut = typed.LastIndexOfAny(Slashes) + 1;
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
                var quote = text[0];
                var body = text.Substring(1);
                if (body.Length > 1 && body[body.Length - 1] == quote) body = body.Substring(0, body.Length - 1);
                if (quote == '"') return body.IndexOfAny(new[] { '"', '$', '`' }) >= 0 ? null : body;
                body = body.Replace("''", "\0");
                return body.IndexOf('\'') >= 0 ? null : WildcardPattern.Unescape(body.Replace('\0', '\''));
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
