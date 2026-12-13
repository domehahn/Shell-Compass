# Shows the folders you can go to as a list while you type `cd `. Load it from your PowerShell profile:
#   . 'C:\path\to\Shell-Compass\shell\shell-compass.ps1'
# Down and Up choose, then Right goes into the chosen folder and Left out of it. Enter goes there,
# Escape drops the choice. With a Git repository chosen, b lists its branches and goes back again.
# In Orca, n opens the chosen folder in a new tab. F2 switches between list and inline view.
# -WithHistory also lists earlier commands, for every command you type.
param([switch]$WithHistory)

# Windows PowerShell 5.1 cannot show suggestions while typing; there, Tab opens a menu.
if ($PSVersionTable.PSVersion -lt [version]'7.2') {
    if (Get-Module PSReadLine) { Set-PSReadLineKeyHandler -Key Tab -Function MenuComplete }
    return
}
# No list without a person typing, for example in scripts.
if (-not (Get-Module PSReadLine) -or [Console]::IsInputRedirected -or [Console]::IsOutputRedirected) { return }

& {
    param($WithHistory)
    try {
        if (-not ('ShellCompass.CdPredictor' -as [type])) {
            # Compiling takes over a second, so the result is kept. A changed source or PowerShell gets its own file.
            $source = [IO.File]::ReadAllText("$PSScriptRoot/CdPredictor.cs")
            $bytes = [Security.Cryptography.SHA256]::HashData([Text.Encoding]::UTF8.GetBytes("$($PSVersionTable.PSVersion)`n$source"))
            $folder = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'shell-compass'
            $library = Join-Path $folder "cd-$([Convert]::ToHexString($bytes).Substring(0, 16)).dll"
            if (-not [IO.File]::Exists($library)) {
                $null = [IO.Directory]::CreateDirectory($folder)
                # Two terminals may start at once: compile aside, then move into place.
                $draft = Join-Path $folder "$([guid]::NewGuid()).dll"
                Add-Type -TypeDefinition $source -OutputAssembly $draft -ErrorAction Stop
                try { [IO.File]::Move($draft, $library) } catch { if (-not [IO.File]::Exists($library)) { throw } }
            }
            Add-Type -LiteralPath $library -ErrorAction Stop
            $predictor = [ShellCompass.CdPredictor]::new()
            [Management.Automation.Subsystem.SubsystemManager]::RegisterSubsystem([Management.Automation.Subsystem.SubsystemKind]::CommandPredictor, $predictor)

            $follow = [EventHandler[Management.Automation.LocationChangedEventArgs]] {
                param($from, $change)
                [ShellCompass.CdPredictor]::Folder = if ($change.NewPath.Provider.Name -eq 'FileSystem') { $change.NewPath.ProviderPath }
            }
            # Only keys that still do what they do by default are taken over.
            foreach ($key in @{ Key = 'RightArrow'; Default = 'ForwardChar' }, @{ Key = 'LeftArrow'; Default = 'BackwardChar' }) {
                $bound = Get-PSReadLineKeyHandler -Chord $key.Key | Select-Object -First 1
                if ($bound -and $bound.Function -ne $key.Default) { continue }
                Set-PSReadLineKeyHandler -Chord $key.Key -BriefDescription "ShellCompass$($key.Key)" -Description 'Walks through folders after choosing one for cd; otherwise moves the cursor.' -ScriptBlock {
                    param($pressed, $count)
                    $right = $pressed.Key -eq 'RightArrow'
                    $line = $null; $cursor = 0
                    [Microsoft.PowerShell.PSConsoleReadLine]::GetBufferState([ref]$line, [ref]$cursor)
                    $next = [ShellCompass.CdPredictor]::Step($line, $cursor, $right)
                    if ($null -eq $next) {
                        if ($right) { [Microsoft.PowerShell.PSConsoleReadLine]::ForwardChar($pressed, $count) }
                        else { [Microsoft.PowerShell.PSConsoleReadLine]::BackwardChar($pressed, $count) }
                    } elseif ($next -cne $line) {
                        [Microsoft.PowerShell.PSConsoleReadLine]::Replace(0, $line.Length, $next)
                        # Typing on should continue the path, not follow its closing quote.
                        if ($next.EndsWith("'")) { [Microsoft.PowerShell.PSConsoleReadLine]::SetCursorPosition($next.Length - 1) }
                        if (-not $right) {
                            # Mark the folder just left, so Right goes back in.
                            for ($i = [ShellCompass.CdPredictor]::Position($line, $next); $i -gt 0; $i--) { [Microsoft.PowerShell.PSConsoleReadLine]::NextSuggestion() }
                        }
                    }
                }
            }
            $bound = Get-PSReadLineKeyHandler -Chord b | Select-Object -First 1
            if (-not $bound -or $bound.Function -eq 'SelfInsert') {
                Set-PSReadLineKeyHandler -Chord b -BriefDescription ShellCompassBranches -Description 'Lists the branches of the Git repository chosen for cd; otherwise types a b.' -ScriptBlock {
                    param($pressed, $count)
                    $line = $null; $cursor = 0
                    [Microsoft.PowerShell.PSConsoleReadLine]::GetBufferState([ref]$line, [ref]$cursor)
                    $next = $null
                    if ($line -match '^\s*(cd|chdir|sl|pushd|Set-Location|Push-Location)\s') {
                        $git = Get-Command git -CommandType Application -TotalCount 1 -ErrorAction Ignore
                        $next = [ShellCompass.CdPredictor]::ToggleBranches($line, $cursor, $git.Source)
                    }
                    if ($null -eq $next) { [Microsoft.PowerShell.PSConsoleReadLine]::SelfInsert($pressed, $count) }
                    else {
                        [Microsoft.PowerShell.PSConsoleReadLine]::Replace(0, $line.Length, $next)
                        for ($i = [ShellCompass.CdPredictor]::Mark; $i -gt 0; $i--) { [Microsoft.PowerShell.PSConsoleReadLine]::NextSuggestion() }
                    }
                }
            }
            $bound = Get-PSReadLineKeyHandler -Chord n | Select-Object -First 1
            if ($env:TERM_PROGRAM -eq 'Orca' -and (-not $bound -or $bound.Function -eq 'SelfInsert')) {
                Set-PSReadLineKeyHandler -Chord n -BriefDescription ShellCompassTab -Description 'Opens the folder chosen for cd in a new tab of Orca; otherwise types an n.' -ScriptBlock {
                    param($pressed, $count)
                    $line = $null; $cursor = 0
                    [Microsoft.PowerShell.PSConsoleReadLine]::GetBufferState([ref]$line, [ref]$cursor)
                    $place = [ShellCompass.CdPredictor]::ChosenFolder($line, $cursor)
                    if ($null -eq $place) { return [Microsoft.PowerShell.PSConsoleReadLine]::SelfInsert($pressed, $count) }
                    # Not the .cmd of the same name: it would take the folder's name apart.
                    $orca = Get-Command orca -All -CommandType Application -ErrorAction Ignore | Where-Object { -not $IsWindows -or $_.Extension -eq '.exe' } | Select-Object -First 1
                    $tool = if ($orca) { $orca.Source } elseif ($IsMacOS) { '/Applications/Orca.app/Contents/Resources/bin/orca' }
                    if (-not $tool -or -not [ShellCompass.CdPredictor]::OpenTab($tool, $place, $env:ORCA_WORKTREE_ID)) { [Microsoft.PowerShell.PSConsoleReadLine]::Ding() }
                }
            }
            $commands = $ExecutionContext.SessionState.InvokeCommand
            $commands.LocationChangedAction = [Delegate]::Combine($commands.LocationChangedAction, $follow)
        }
        [ShellCompass.CdPredictor]::Folder = if ($PWD.Provider.Name -eq 'FileSystem') { $PWD.ProviderPath }
        Set-PSReadLineOption -PredictionSource $(if ($WithHistory) { 'HistoryAndPlugin' } else { 'Plugin' }) -PredictionViewStyle ListView -ErrorAction Stop
    } catch {
        Write-Warning "Shell Compass cannot suggest folders: $_"
    }
} $WithHistory
