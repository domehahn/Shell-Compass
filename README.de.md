# Shell Compass für Orca (Windows und macOS)

[English](README.md)

Ein Datei-Explorer für die rechte Sidebar von [Orca](https://www.onorca.dev), der dem aktiven Terminal folgt.

- `cd` im Terminal: Der Baum wechselt in den neuen Ordner.
- Anderer Terminal-Tab oder andere Pane: Der Baum zeigt deren Ordner.
- Claude Code im Terminal: Der Baum folgt dem Ordner der Sitzung.
- Git: Geänderte, neue und konfliktbehaftete Dateien sind farbig, ebenso die Ordner darum. <kbd>b</kbd> zeigt die
  Branches eines Repositorys und wechselt sie. `main ↑2 ↓1` heißt: zwei Commits zum Pushen, einer zum Pullen.
- Neuer Tab: <kbd>n</kbd> öffnet den gewählten Ordner in einem neuen Terminal-Tab.
- Ordnerliste für `cd`: Beim Tippen wählst du Ordner mit den Pfeiltasten, Ebene für Ebene. Optional, siehe unten.
- Dazwischen kannst du frei blättern. Der Baum springt erst, wenn sich Tab oder Ordner ändern.

Ein Klick klappt einen Ordner auf, ein Doppelklick geht hinein oder öffnet die Datei in Orca. In die Adresszeile kannst
du einen Pfad einfügen und mit Enter hinspringen.

Orcas eingebauter Explorer bleibt unverändert; dies ist ein eigenes Panel daneben.

**Stand der Tests:** Windows ist mit echten Orca-Terminals getestet. Unter macOS prüfen automatische Tests die Teile, die
das System benutzen; das ganze Plugin lief dort noch nicht in Orca.

## Installieren

Voraussetzung: Orca 1.4.308 oder neuer, Plugins eingeschaltet (Settings → Plugins).

```sh
orca plugin install domehahn/Shell-Compass
```

Orca listet die verlangten Rechte auf und nennt den Befehl zur Freigabe. Danach steht **Shell Compass** in der rechten
Sidebar. Aus einem lokalen Ordner geht es mit `orca plugin dev load <Pfad>`.

## Aktualisieren

```sh
orca plugin update domehahn.shell-compass
```

Braucht eine neue Version mehr Rechte, nennt Orca erst einen Befehl zur Freigabe. Bis du ihn ausführst, läuft die alte
Version weiter. Hast du das Plugin mit `orca plugin dev load` aus einem lokalen Ordner geladen, hält das Panel
stattdessen an und folgt deinem Terminal erst wieder nach der Freigabe.

Die verwalteten Ordnervorschläge werden beim nächsten Öffnen des Panels nach einem freigegebenen Plugin-Update aktualisiert. Manuell eingebundene Skripte musst du selbst aktualisieren.

## Das Panel bedienen

| Taste oder Klick | Wirkung |
| --- | --- |
| Klick | Zeile wählen; ein Ordner klappt auf oder zu |
| Doppelklick, <kbd>Enter</kbd> | in den Ordner hinein, Datei öffnen |
| <kbd>↓</kbd> <kbd>↑</kbd> <kbd>→</kbd> <kbd>←</kbd> | durch den Baum laufen |
| <kbd>b</kbd> | auf einem Git-Repository: die anderen Branches anzeigen |
| <kbd>n</kbd> | den gewählten Ordner in einem neuen Terminal-Tab öffnen |

Git-Repositorys zeigen ihren aktuellen Branch. Dahinter zählt ↑ die Commits, die noch nicht in seinem
Upstream sind, und ↓ die im Upstream, die du noch nicht geholt hast. Die Zahlen gelten seit deinem letzten
Fetch: Das Panel holt nie selbst etwas vom Server. Fährst du mit der Maus darüber, steht es ausführlich da, auch wenn
der Upstream nicht mehr existiert.

In der Branch-Liste wählen <kbd>↓</kbd> und <kbd>↑</kbd>, <kbd>Enter</kbd>
wechselt. Nochmal <kbd>b</kbd> oder <kbd>Esc</kbd> schließt die Liste, und der Branch bleibt, wie er war. Würde der
Wechsel deine Änderungen überschreiben, lehnt Git ihn ab, und das Panel zeigt die Meldung.

| Zeichen | Bedeutung |
| --- | --- |
| `M` | geändert |
| `A` `R` | hinzugefügt, umbenannt |
| `U` | neu, Git noch unbekannt |
| `!` | Konflikt |
| `•` | der Ordner enthält Änderungen |

Ordner, deren Name mit einem Punkt beginnt, sind grau. Das Panel sucht alle paar Sekunden nach Änderungen.

## Ordnervorschläge bei `cd` einschalten

**Ohne Git Clone:** Öffne im Shell-Compass-Panel **Shell suggestions**, prüfe den angezeigten Profilpfad und wähle **Enable in profile**. Ein neues Terminal lädt die Vorschläge. Die Skripte sind Bestandteil des freigegebenen Plugins; es gibt keinen zusätzlichen Download. Bei einem Plugin-Update wird die bestehende, unveränderte Integration beim nächsten Öffnen des Panels aktualisiert. Vor dem Entfernen des Plugins bitte die betroffenen Terminals schließen und **Remove from profile** wählen. Orcas Deinstallation entfernt externe Profileinträge nicht automatisch. Bei Konflikten werden bearbeitete Profile oder Dateien nicht überschrieben. Unterstützt werden UTF-8-Profile, keine symbolisch verlinkten Profildateien. Ein abweichendes ZDOTDIR muss Orca bekannt sein; PowerShell wird an den Standardinstallationspfaden erkannt. Die nachfolgenden manuellen Schritte sind nur eine Alternative.

Die Vorschläge gelten in jedem neuen Terminal, nicht nur in Orca. Für Entwickler mit lokaler Kopie bleiben die folgenden manuellen Schritte optional. Entferne eine frühere manuelle Einbindung zuerst, um doppelte Hooks zu vermeiden.

**PowerShell ab 7.2**: einmal mit deinem Pfad ausführen, dann ein neues Terminal öffnen:

```powershell
$null = New-Item -ItemType Directory -Force (Split-Path $PROFILE.CurrentUserAllHosts)
Add-Content $PROFILE.CurrentUserAllHosts "`n. 'C:\Pfad\zu\Shell-Compass\shell\shell-compass.ps1'"
```

**zsh**: in `~/.zshrc` ergänzen:

```sh
source ~/Pfad/zu/Shell-Compass/shell/shell-compass.zsh
```

Tippe `cd` und ein Leerzeichen, dann:

| Taste | Wirkung |
| --- | --- |
| <kbd>↓</kbd> <kbd>↑</kbd> | Ordner wählen |
| <kbd>→</kbd> | in den gewählten Ordner hinein, sein Inhalt erscheint |
| <kbd>←</kbd> | wieder hinaus, auch über den Startordner hinaus |
| <kbd>b</kbd> | bei einem gewählten Git-Repository: die anderen Branches anzeigen; nochmal: zurück zu den Ordnern |
| <kbd>n</kbd> | bei einem gewählten Ordner, in Orca: ihn in einem neuen Tab öffnen; die Zeile bleibt stehen |
| <kbd>Enter</kbd> | die Zeile ausführen, wie sie dasteht |

Wählst du einen Branch, steht der ganze Befehl in der Zeile, etwa `cd app && git switch fix`. Ohne Auswahl wechselt
<kbd>Enter</kbd> nur den Ordner, und der Branch bleibt, wie er ist.

Du kannst jederzeit weitertippen, um die Liste einzugrenzen. Solange du nichts ausgewählt hast, bewegen <kbd>←</kbd> und
<kbd>→</kbd> wie immer den Cursor, und deine Eingabe bleibt unverändert.

- In PowerShell ersetzt die Liste die grauen Vorschläge aus dem Verlauf. Mit `-WithHistory` am Ende der Zeile siehst du
  beides, dann aber bei jedem Befehl.
- Der erste Start kompiliert die Vorschläge und dauert einige Sekunden. Das Ergebnis liegt in
  `%LOCALAPPDATA%\shell-compass`.
- Windows PowerShell 5.1 kann beim Tippen keine Liste zeigen. Dort öffnet <kbd>Tab</kbd> ein Menü.

## Funktionsweise

| Frage | Windows | macOS |
| --- | --- | --- |
| Welcher Tab ist aktiv? | `orca terminal list --include-visual-layouts` | ebenso |
| Welcher Ordner? | neuester Prompt in der Terminalausgabe | Arbeitsverzeichnis der Shell (`ps`, `lsof`) |
| Welcher Prozess? | – | `orca diagnostics memory`, einmal je Terminal |
| Claude Code | Transkript unter `~/.claude` | ebenso |

PowerShell ändert bei `cd` nicht das Arbeitsverzeichnis seines Prozesses. Deshalb wird unter Windows der Prompt gelesen.
Das Panel braucht keine Änderung an Shell-Profilen; nur die Ordnervorschläge brauchen eine Zeile.

Der Ordner wird alle 0,5 s geprüft, der aktive Tab etwa alle 1,5 s. Die Tab-Abfrage kostet jeweils rund 0,5 s
Rechenzeit auf einem Kern (unter Windows gemessen). Sie läuft nur, wenn der Workspace mehrere Terminals hat, und alles
pausiert, wenn das Panel nicht sichtbar ist.

## Sicherheit

Das Plugin läuft als `trusted-worker`, also mit allen Rechten deines Benutzerkontos. Läuft Orca als Administrator,
gilt das auch für das Plugin.

- Es baut selbst keine Netzwerkverbindungen auf, hat keine npm-Abhängigkeiten und lädt keinen fremden Code nach. Es
  fetcht nie, ↑ und ↓ gelten also seit deinem letzten Fetch.
- Es startet nur Orcas CLI, Git und Systemprogramme über den vollen Pfad: unter Windows `explorer.exe` und
  `powershell.exe` (zum Kopieren), unter macOS `ps`, `lsof`, `pbcopy` und `open -R`.
- Für <kbd>n</kbd> darf es Terminals öffnen. Es tippt dort nur `cd` und den Ordner, sicher in Anführungszeichen.
- Bei der Suche nach Änderungen schaltet es Monitore, Hooks und Filter ab, die ein Repository in seinen eigenen
  Einstellungen nennt. Anschauen startet also keine fremden Programme. Ein Branch-Wechsel führt sie aus, genau wie
  `git switch` im Terminal.
- Unter macOS kompiliert es nichts, braucht keine Bedienungshilfen und liest keine Umgebungsvariablen anderer Prozesse.
- Dateien außerhalb eines Workspace zeigt es im Explorer oder Finder, statt sie zu öffnen. Ein Doppelklick startet also
  nie eine `.exe`, `.ps1` oder `.command`.
- Unter Windows übernimmt es aus der Terminalausgabe nur Laufwerkspfade. Ein eingeschleuster Prompt wie
  `PS \\server\freigabe>` löst keine Verbindung (und keine Windows-Anmeldung) zu diesem Server aus.
- Es liest Terminalausgaben (Windows) und Claude-Transkripte, speichert oder versendet davon aber nichts. Gespeichert
  werden pro Workspace der zuletzt gezeigte Ordner mit den aufgeklappten Ordnern und die Anzeige-Einstellung.

## Grenzen

- Unter Windows öffnet <kbd>n</kbd> immer PowerShell, egal welche Shell du als Standard eingestellt hast.
- **Windows:** Der Prompt muss wie im Standard mit dem Pfad beginnen (`PS C:\dev>` oder `C:\dev>`). Mit Oh My Posh,
  Starship oder eigener `prompt`-Funktion folgt der Baum nicht. Git Bash, WSL und Netzwerkpfade werden nicht verfolgt.
- **macOS:** zsh, bash, fish und andere Shells gehen mit jedem Prompt. PowerShell auf dem Mac folgt `cd` nicht. Eine
  zweite Shell, die du in der ersten startest, wird nicht verfolgt.
- SSH-Terminals werden nicht verfolgt.
- Unter Windows springt der Baum bei `cd x; langer-befehl` erst, wenn der nächste Prompt erscheint.
- Ist ein Editor- oder Browser-Tab vorn, meldet Orca das erste Terminal der Gruppe als aktiv. Für Dateien, die du aus
  diesem Panel öffnest, ist das abgefangen. Bei anders geöffneten Tabs kann der Baum zum ersten Terminal springen.
- Bei geteilter Ansicht folgt der Baum dem Terminal, dessen Ordner sich zuletzt geändert hat.
- „Versteckte Dateien“ meint Namen mit Punkt am Anfang, nicht das Windows-Attribut.
- Pro Ordner werden höchstens 500 Einträge gezeigt.

## Entwickeln

```sh
orca plugin validate .
orca plugin test .
pwsh -NoProfile -File tests/cd-predictor.ps1
python3 tests/cd_zsh.py    # braucht zsh
node tests/macos.mjs       # nur macOS
```

| Datei | Aufgabe |
| --- | --- |
| `src/follow.ts` | entscheidet, welchem Terminal gefolgt wird |
| `src/folders.ts` | Ordner unter Windows |
| `src/claude.ts` | Ordner einer Claude-Sitzung |
| `src/mac.ts` | Ordner unter macOS |
| `src/layout.ts`, `src/cli.ts` | aktiver Tab, Aufruf der Orca-CLI |
| `shell/` | Ordnervorschläge für PowerShell und zsh |
| `tests/` | Tests gegen echte Shells |
| `src/system.ts` | Zwischenablage, Explorer und Finder |
| `src/browse.ts` | Ordner lesen, Pfadregeln des Systems |
| `src/git.ts` | Änderungen und Branches |
| `src/tab.ts` | neuer Terminal-Tab |
| `src/tree.ts`, `src/panel.ts` | Logik und Darstellung des Panels |
| `src/worker.ts`, `src/protocol.ts` | Worker und die Nachrichten zum Panel |

Beiträge sind willkommen, siehe [CONTRIBUTING.md](CONTRIBUTING.md) (englisch).

## Lizenz und Herkunft

MIT, siehe [LICENSE](LICENSE).

Die Idee stammt vom Plugin [Folder Tree](https://github.com/BohdanChuprynka/orca-folder-tree) von Bohdan Chuprynka.
Frühere Fassungen enthielten Code daraus; inzwischen ist er neu geschrieben, in Kenntnis des Originals. Dessen
Lizenztext liegt deshalb in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) bei und muss dort bleiben.

Shell Compass ist ein unabhängiges Projekt und weder mit Orca noch mit Folder Tree verbunden.
