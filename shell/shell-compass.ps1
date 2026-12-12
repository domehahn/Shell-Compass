# Shows the folders you can go to as a list while you type `cd `. Load it from your PowerShell profile:
#   . 'C:\path\to\Shell-Compass\shell\shell-compass.ps1'
# Down and Up choose, Enter goes there, Escape clears the line. F2 switches between list and inline view.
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
            $commands = $ExecutionContext.SessionState.InvokeCommand
            $commands.LocationChangedAction = [Delegate]::Combine($commands.LocationChangedAction, $follow)
        }
        [ShellCompass.CdPredictor]::Folder = if ($PWD.Provider.Name -eq 'FileSystem') { $PWD.ProviderPath }
        Set-PSReadLineOption -PredictionSource $(if ($WithHistory) { 'HistoryAndPlugin' } else { 'Plugin' }) -PredictionViewStyle ListView -ErrorAction Stop
    } catch {
        Write-Warning "Shell Compass cannot suggest folders: $_"
    }
} $WithHistory
