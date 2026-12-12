# Compiles the predictor and checks what it suggests in a folder made for the test.
$ErrorActionPreference='Stop'; Add-Type -TypeDefinition ([IO.File]::ReadAllText("$PSScriptRoot/../shell/CdPredictor.cs"))
$t=Join-Path ([IO.Path]::GetTempPath()) ([guid]::NewGuid()); $bad=0
function eq($n,$got,$want){ if(($got -join '|') -cne ($want -join '|')){ $script:bad++; "FAIL $n`n  got  $($got -join '|')`n  want $($want -join '|')" } else {"ok $n"} }
$names='src','Scripts','my app','.git','a[b]','it''s','$(calc)','-x','über'
foreach($n in $names){ $null=[IO.Directory]::CreateDirectory("$t/$n") }; $null=[IO.Directory]::CreateDirectory("$t/src/deep er"); [IO.File]::WriteAllText("$t/sfile","")
function s($l){ [ShellCompass.CdPredictor]::Suggest($l,$t) }
eq 'prefix' (s 'cd s') @('cd Scripts','cd src',"cd 'it''s'")
eq 'nested' (s 'cd src\') @("cd 'src\deep er'")
eq 'quoted' (s "cd 'my") @("cd 'my app'")
eq 'contains' (s 'cd pp') @("cd 'my app'")
eq 'dot' (s 'cd .g') @('cd .git')
eq 'same' (s 'cd src') @()
foreach($l in 'ls s','cd','cd $x','cd a; b','cd \\srv\x\','cd ..','cd -','cdx s'){ eq "none: $l" (s $l) @() }
eq 'up' ((s 'cd ..\') -contains "cd ..\$(Split-Path $t -Leaf)") $true
eq 'slash' (s 'sl ./src/') @("sl './src/deep er'")
# every suggestion really goes to its folder
$seen=@(); foreach($l in (s 'cd ')){ Set-Location $t; Invoke-Expression $l; $seen += Split-Path $PWD -Leaf }
eq 'go' ($seen | Sort-Object) ($names | ? {$_ -ne '.git'} | Sort-Object)
Set-Location $PSScriptRoot; [IO.Directory]::Delete($t, $true); if ($bad) { throw "$bad checks failed" }
