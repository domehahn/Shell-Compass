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
function w($l,$into){ [ShellCompass.CdPredictor]::Walk($l,$t,$into) }
$d=[IO.Path]::DirectorySeparatorChar
eq 'into' (w 'cd src' $true) "cd src$d"
eq 'into quoted' (w "cd 'my app'" $true) "cd 'my app$d'"
eq 'into odd' (w "cd 'it''s'" $true) "cd 'it''s$d'"
eq 'into brackets' (w (s "cd 'a[") $true) (w "cd 'a``[b``]'" $true)
eq 'into twice' (w 'cd src\' $true) 'cd src\'
eq 'inside quotes' (s "cd 'src\'") @("cd 'src\deep er'")
eq 'typing inside quotes' (s "cd 'src\de'") @("cd 'src\deep er'")
eq 'out of a level' (w "cd 'src\deep er'" $false) 'cd '
eq 'out again' (w 'cd src\' $false) 'cd '
eq 'out deep' (w 'cd a/b/c' $false) 'cd a/'
eq 'above start' (w 'cd ' $false) "cd ..$d"
eq 'above that' (w "cd ../" $false) 'cd ../../'
$root=[IO.Path]::GetPathRoot($t)
eq 'top' (w "cd $root" $false) "cd $root"
[ShellCompass.CdPredictor]::Folder=$t
eq 'typing keeps keys' ([string][ShellCompass.CdPredictor]::Step('cd src',6,$false)) ''
eq 'finds the way back' ((s 'cd ')[[ShellCompass.CdPredictor]::Position('cd src\','cd ')-1]) 'cd src'
# branches
$p=[ShellCompass.CdPredictor]; $git=(Get-Command git -CommandType Application -TotalCount 1).Source
function b($l){ $p::ToggleBranches($l,$l.Length,$git) }
$out="*refs/heads/main `n refs/heads/fix/a-b `n refs/heads/`$(calc);x `n refs/heads/it's `n refs/remotes/o/HEAD refs/remotes/o/main`n refs/remotes/o/main `n refs/remotes/o/far `n refs/heads/-x `n"
eq 'reads branches' $p::ParseBranches($out) @('fix/a-b',"'`$(calc);x'","'it''s'",'--track o/far')
$r="$t/my app"; foreach($a in @('init','-q','-b','main'),@('-c','user.name=t','-c','user.email=t@example.com','commit','-q','--allow-empty','-m','x'),@('branch','über'),@('branch','two')){ & $git -C $r $a }
eq 'b types in a plain folder' ([string](b 'cd src')) ''
eq 'b narrows after a slash' ([string](b "cd 'my app/'")) ''
eq 'b lists branches' (b "cd 'my app'") "cd 'my app' "
eq 'b again goes back to the folders' (b "cd 'my app' ") 'cd '
eq 'and marks the repository' (s 'cd ')[$p::Mark-1] "cd 'my app'"
$null=[IO.Directory]::CreateDirectory("$t/my appb"); Set-Location $t; $p.GetField('last','NonPublic,Static').SetValue($null,$null); $p.GetField('walked','NonPublic,Static').SetValue($null,$null)
eq 'a typed path may go on' ([string](b "cd 'my app'")) ''
[IO.Directory]::Delete("$t/my appb"); $p.GetField('last','NonPublic,Static').SetValue($null,$null)
$null=b "cd 'my app'"
$lines=$p::BranchLines("cd 'my app' ")
eq 'branch lines' ($lines | Sort-Object) (@("cd 'my app' && git switch two","cd 'my app' && git switch über") | Sort-Object)
Invoke-Expression "$(@($lines) -like '*über') 2>&1" | Out-Null
eq 'switches' (Get-Content "$r/.git/HEAD") 'ref: refs/heads/über'
Set-Location $t
# new tab
eq 'n is a letter while typing' ([string]$p::ChosenFolder('cd src',6)) ''
eq 'tab on Windows' $p::GoTo('C:\it''s $(x)',$true) 'cd -LiteralPath ''C:\it''''s $(x)'''
eq 'tab elsewhere' $p::GoTo('/it''s $(x)',$false) 'cd ''/it''\''''s $(x)'''
# every suggestion really goes to its folder
$seen=@(); foreach($l in (s 'cd ')){ Set-Location $t; Invoke-Expression $l; $seen += Split-Path $PWD -Leaf }
eq 'go' ($seen | Sort-Object) ($names | ? {$_ -ne '.git'} | Sort-Object)
Set-Location $PSScriptRoot; Remove-Item -Recurse -Force -LiteralPath $t; if ($bad) { throw "$bad checks failed" }
