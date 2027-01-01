#Requires -Version 5.1
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

$NodeVersion = '26.13.0'
$PnpmVersion = '10.24.0'
$UvVersion = '0.12.3'
$Source = if ($env:BLUEBOX_SOURCE) { $env:BLUEBOX_SOURCE } else { 'https://codeload.github.com/NubsCarson/bluebox/tar.gz/refs/heads/main' }
$HomeDir = if ($env:BLUEBOX_HOME) { $env:BLUEBOX_HOME } else { Join-Path $env:LOCALAPPDATA 'bluebox' }
$BinDir = Join-Path $HomeDir 'bin'
$DataDir = if ($env:BLUEBOX_DATA_DIR) { $env:BLUEBOX_DATA_DIR } else { Join-Path $env:USERPROFILE '.bluebox' }
$Voices = if ($env:BLUEBOX_VOICES) { $env:BLUEBOX_VOICES } else { 'yes' }
$Shell = (Get-Process -Id $PID).Path
$Log = Join-Path $HomeDir 'install.log'

$script:Work = $null
$script:App = $null
$script:NodeDir = $null
$script:Start = 'serve --spawn-voice'

function Say([string]$Line) { Write-Host $Line }

function Stop-Install([string]$Message) {
  [Console]::Error.WriteLine("Bluebox was not installed: $Message")
  throw 'bluebox-install-stopped'
}

function Remove-Tree([string]$Path) {
  if (-not (Test-Path -LiteralPath $Path)) { return }
  & cmd.exe /d /c "rd /s /q `"$Path`"" | Out-Null
}

function Get-NodeChecksum([string]$Kind) {
  switch ($Kind) {
    'win-arm64' { 'a9427139595156ef484e1fb08957676e09d4232368dd1743a2a9f93f3d241b14' }
    'win-x64' { 'dcc60d59a0746999f99064a01c020445d54d84228c691cdbf25b49ac3b59150a' }
    default { Stop-Install "there is no ready-made Node for $Kind" }
  }
}

function Get-Computer {
  $chip = if ($env:PROCESSOR_ARCHITEW6432) { $env:PROCESSOR_ARCHITEW6432 } else { $env:PROCESSOR_ARCHITECTURE }
  switch ($chip) {
    'ARM64' { 'win-arm64' }
    'AMD64' { 'win-x64' }
    default { Stop-Install 'this script works on 64-bit Arm and Intel chips' }
  }
}

function Get-Checksum([string]$Path) {
  (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant()
}

function Get-File([string]$Url, [string]$Target, [string]$What) {
  try {
    Invoke-WebRequest -UseBasicParsing -Uri $Url -OutFile $Target
  } catch {
    Stop-Install "$What could not be downloaded from $Url ($($_.Exception.Message))"
  }
}

function Get-Node {
  $found = Get-Command node.exe -ErrorAction SilentlyContinue
  if ($found) {
    $recent = & $found.Source -p "Number(process.versions.node.split('.')[0]) >= 26"
    if ($LASTEXITCODE -eq 0 -and "$recent".Trim() -eq 'true') {
      $script:NodeDir = Split-Path -Parent $found.Source
      return
    }
  }
  $kind = Get-Computer
  $script:NodeDir = Join-Path $HomeDir "node-v$NodeVersion"
  if (Test-Path -LiteralPath (Join-Path $script:NodeDir 'node.exe') -PathType Leaf) { return }
  $wanted = Get-NodeChecksum $kind
  Say "Getting Node $NodeVersion from nodejs.org"
  $zip = Join-Path $script:Work 'node.zip'
  Get-File "https://nodejs.org/dist/v$NodeVersion/node-v$NodeVersion-$kind.zip" $zip 'Node'
  if ((Get-Checksum $zip) -ne $wanted) { Stop-Install 'the Node download does not match its checksum' }
  $unpacked = Join-Path $script:Work 'node'
  Expand-Archive -LiteralPath $zip -DestinationPath $unpacked -Force
  $inner = Join-Path $unpacked "node-v$NodeVersion-$kind"
  & (Join-Path $inner 'node.exe') --version | Out-Null
  if ($LASTEXITCODE -ne 0) { Stop-Install 'Node does not start here' }
  Remove-Tree $script:NodeDir
  Move-Item -LiteralPath $inner -Destination $script:NodeDir
}

function Get-Voices {
  if ($Voices -eq 'no') {
    Say 'Leaving out the voices. Run this script again without BLUEBOX_VOICES=no to add them.'
    $script:Start = 'serve'
    return
  }
  if (-not (Get-Command uv -ErrorAction SilentlyContinue)) {
    Say "Getting uv $UvVersion from astral.sh"
    $installer = Join-Path $script:Work 'uv.ps1'
    Get-File "https://astral.sh/uv/$UvVersion/install.ps1" $installer 'uv'
    $env:UV_UNMANAGED_INSTALL = Join-Path (Join-Path $HomeDir 'tools') 'bin'
    & $Shell -NoProfile -ExecutionPolicy Bypass -File $installer | Out-Null
    if ($LASTEXITCODE -ne 0) { Stop-Install 'uv could not be installed' }
  }
  Say "Setting up the voices in $DataDir"
  $env:BLUEBOX_COMMAND = 'bluebox'
  & $Shell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $script:App 'packages\voice\native\setup-voice-env.ps1')
  if ($LASTEXITCODE -ne 0) { Stop-Install 'setting up the voices failed. What went wrong is printed above' }
}

function Test-DotnetSdk {
  $dotnet = Get-Command dotnet.exe -ErrorAction SilentlyContinue
  if (-not $dotnet) { return $false }
  $sdks = & $dotnet.Source --list-sdks
  if ($LASTEXITCODE -ne 0) { return $false }
  foreach ($sdk in @($sdks)) {
    if ("$sdk" -match '^(\d+)\.' -and [int]$Matches[1] -ge 8) { return $true }
  }
  return $false
}

function Get-ApprovalFolder {
  Join-Path ([IO.Path]::GetPathRoot([Environment]::SystemDirectory)) 'Program Files\Bluebox'
}

function Install-ApprovalHelper([string]$Built) {
  $folder = Get-ApprovalFolder
  $target = Join-Path $folder 'bluebox-approve.exe'
  $wanted = (Get-FileHash -LiteralPath $Built -Algorithm SHA256).Hash
  if ((Test-Path -LiteralPath $target -PathType Leaf) -and (Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash -eq $wanted) { return $true }
  Say ''
  Say 'Windows will now ask for an administrator''s permission, once.'
  Say "Bluebox is putting the small program that asks for your yes before every real call into $folder."
  Say 'Only an administrator can change files there, so no other program can swap it and answer yes for you.'
  $steps = @(
    "`$ErrorActionPreference='Stop'"
    "`$d='$($folder.Replace("'", "''"))'"
    "`$f=Join-Path `$d 'bluebox-approve.exe'"
    "New-Item -ItemType Directory -Force -Path `$d|Out-Null"
    "Copy-Item -LiteralPath '$($Built.Replace("'", "''"))' -Destination `$f -Force"
    "if((Get-FileHash -LiteralPath `$f -Algorithm SHA256).Hash -ne '$wanted'){Remove-Item -LiteralPath `$f -Force;exit 3}"
    "& `"`$env:SystemRoot\System32\icacls.exe`" `$d /reset /T /C /Q|Out-Null"
    'exit $LASTEXITCODE'
  ) -join ';'
  $encoded = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($steps))
  $powershell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
  try {
    $elevated = Start-Process -FilePath $powershell -Verb RunAs -Wait -PassThru -WindowStyle Hidden -ArgumentList @('-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', $encoded)
  } catch {
    Say "The administrator's permission was not given ($($_.Exception.Message)), so the program that asks for your yes was not installed."
    return $false
  }
  if ($elevated.ExitCode -ne 0 -or -not (Test-Path -LiteralPath $target -PathType Leaf) -or (Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash -ne $wanted) {
    Say "The program that asks for your yes could not be put into $folder (exit code $($elevated.ExitCode))."
    return $false
  }
  Say "The program that asks for your yes is at $target."
  return $true
}

function Publish-PhoneHelper([string]$Project, [string]$Runtime, [string]$Target) {
  $path = Join-Path $script:App "packages\voice\native\windows\$Project"
  & cmd.exe /d /c "dotnet publish `"$path`" -c Release -r $Runtime -o `"$Target`" --nologo >> `"$Log`" 2>&1"
  if ($LASTEXITCODE -eq 0) { return $true }
  Say "Building $Project failed, so calls through your phone will not work yet. The whole story is at the end of $Log."
  Say 'If Bluebox is running, stop it and run this script again.'
  return $false
}

function Test-ApprovalHelper {
  Test-Path -LiteralPath (Join-Path (Get-ApprovalFolder) 'bluebox-approve.exe') -PathType Leaf
}

function Write-NoApproval([string]$Then) {
  if (Test-ApprovalHelper) { return }
  Say "Until the program that asks for your yes is installed, Bluebox refuses every real call from this computer. $Then"
}

function Write-PhoneNotes {
  if ([Environment]::OSVersion.Version.Build -lt 22000) {
    Say 'Placing calls through a phone over Bluetooth needs Windows 11. With an Android phone you can use adb control on this computer instead, which does not.'
    return
  }
  $allowed = 0
  try {
    $allowed = (Get-ItemProperty -LiteralPath 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\AppModelUnlock' -Name AllowDevelopmentWithoutDevLicense -ErrorAction Stop).AllowDevelopmentWithoutDevLicense
  } catch {
    $allowed = 0
  }
  if ($allowed -ne 1) {
    Say 'Placing calls through a phone over Bluetooth needs Developer Mode: switch it on under Settings, System, For developers. With an Android phone you can use adb control instead, which needs neither.'
  }
}

function Get-PhoneHelpers {
  if (-not (Test-DotnetSdk)) {
    Say 'The two helpers for calls through your phone (Bluetooth hands-free, and asking you for your yes) were not built: they need the .NET 8 SDK.'
    Say 'Install it from https://dotnet.microsoft.com/download/dotnet/8.0 (or run: winget install Microsoft.DotNet.SDK.8), then run this script again.'
    Write-NoApproval 'Install the .NET 8 SDK and run this script again.'
    return
  }
  $runtime = Get-Computer
  $staged = Join-Path $script:Work 'approve'
  Say 'Building the program that asks for your yes'
  if (Publish-PhoneHelper 'BlueboxApprove\BlueboxApprove.csproj' $runtime $staged) {
    if (-not (Install-ApprovalHelper (Join-Path $staged 'bluebox-approve.exe'))) {
      Write-NoApproval 'Run this script again and answer yes when Windows asks.'
    }
  } else {
    Write-NoApproval "Look at the end of $Log, then run this script again."
  }
  $target = Join-Path $DataDir 'bin'
  New-Item -ItemType Directory -Force -Path $target | Out-Null
  Say "Building the Bluetooth hands-free helper into $target"
  if (Publish-PhoneHelper 'BlueboxHandsfree\BlueboxHandsfree.csproj' $runtime $target) { Write-PhoneNotes }
}

function Set-Current([string]$Target) {
  $current = Join-Path $HomeDir 'current'
  if (Test-Path -LiteralPath $current) { [IO.Directory]::Delete($current, $false) }
  New-Item -ItemType Junction -Path $current -Target $Target | Out-Null
}

function Get-Current {
  $current = Join-Path $HomeDir 'current'
  if (-not (Test-Path -LiteralPath $current)) { return '' }
  $item = Get-Item -LiteralPath $current -Force
  if ($item.LinkType -ne 'Junction') { return '' }
  return "$(@($item.Target)[0])"
}

function Write-Wrapper {
  $node = Join-Path $script:NodeDir 'node.exe'
  $main = Join-Path $HomeDir 'current\packages\cli\src\main.ts'
  $text = "@echo off`r`nsetlocal`r`nset `"BLUEBOX_COMMAND=bluebox`"`r`nset `"BLUEBOX_MCP_NODE=$node`"`r`nset `"BLUEBOX_MCP_MAIN=$main`"`r`n`"$node`" `"$main`" %*`r`n"
  $oem = [Text.Encoding]::GetEncoding([Globalization.CultureInfo]::CurrentCulture.TextInfo.OEMCodePage)
  [IO.File]::WriteAllText((Join-Path $BinDir 'bluebox.cmd'), $text, $oem)
}

function Add-ToPath {
  $own = [Environment]::GetEnvironmentVariable('Path', 'User')
  $parts = @("$own" -split ';' | Where-Object { $_ })
  if ($parts | Where-Object { $_.TrimEnd('\') -ieq $BinDir.TrimEnd('\') }) { return $false }
  [Environment]::SetEnvironmentVariable('Path', (@($parts) + $BinDir) -join ';', 'User')
  return $true
}

function Install-Bluebox {
  if (-not (Get-Command tar.exe -ErrorAction SilentlyContinue)) { Stop-Install 'it needs tar.exe, which comes with Windows 10 version 1803 and later' }
  New-Item -ItemType Directory -Force -Path $HomeDir, $BinDir | Out-Null
  $script:Work = Join-Path $HomeDir ("work." + [IO.Path]::GetRandomFileName())
  New-Item -ItemType Directory -Path $script:Work | Out-Null

  Say "Bluebox goes into $HomeDir and the command into $BinDir\bluebox.cmd."
  Get-Node
  $tools = Join-Path $HomeDir 'tools'
  $env:Path = "$(Join-Path $tools 'node_modules\.bin');$(Join-Path $tools 'bin');$script:NodeDir;$env:Path"

  Say 'Getting Bluebox'
  $archive = Join-Path $script:Work 'bluebox.tar.gz'
  Get-File $Source $archive 'Bluebox'
  $script:App = Join-Path $HomeDir ("app-" + (Get-Date -Format 'yyyyMMddHHmmss'))
  New-Item -ItemType Directory -Path $script:App | Out-Null
  & tar.exe -xzf $archive -C $script:App --strip-components 1
  if ($LASTEXITCODE -ne 0) { Stop-Install 'the Bluebox download could not be unpacked' }
  $before = Get-Current
  $oldEnv = Join-Path $HomeDir 'current\.env'
  if (Test-Path -LiteralPath $oldEnv -PathType Leaf) { Copy-Item -LiteralPath $oldEnv -Destination (Join-Path $script:App '.env') }
  & (Join-Path $script:NodeDir 'npm.cmd') install --silent --no-fund --no-audit --prefix $tools "pnpm@$PnpmVersion"
  if ($LASTEXITCODE -ne 0) { Stop-Install 'pnpm could not be installed' }

  Say 'Building it. This takes a few minutes.'
  $store = Join-Path $HomeDir 'packages'
  Push-Location -LiteralPath $script:App
  try {
    & cmd.exe /d /c "pnpm install --frozen-lockfile --store-dir `"$store`" > `"$Log`" 2>&1 && pnpm build >> `"$Log`" 2>&1"
    $built = $LASTEXITCODE -eq 0
  } finally {
    Pop-Location
  }
  if (-not $built) {
    Get-Content -LiteralPath $Log -Tail 20 | ForEach-Object { [Console]::Error.WriteLine($_) }
    Stop-Install "building it failed. The whole story is in $Log"
  }
  Get-Voices
  Get-PhoneHelpers

  Set-Current $script:App
  Write-Wrapper
  $kept = $script:App
  $script:App = $null
  foreach ($old in Get-ChildItem -LiteralPath $HomeDir -Directory -Filter 'app-*') {
    if ($old.FullName -ine $kept -and $old.FullName -ine $before) { Remove-Tree $old.FullName }
  }
  $addedToPath = Add-ToPath

  Say ''
  Say 'Bluebox is installed. Start it with:'
  Say "  bluebox $script:Start"
  Say 'Then open the Control Panel with:'
  Say '  bluebox console'
  if ($before) { Say 'This was an update. If Bluebox is running, stop it and start it again.' }
  if ($addedToPath) { Say "The folder $BinDir was added to your PATH. Open a new terminal window so that bluebox is found." }
}

$failed = $false
try {
  Install-Bluebox
} catch {
  $failed = $true
  if ("$($_.Exception.Message)" -ne 'bluebox-install-stopped') {
    [Console]::Error.WriteLine("Bluebox was not installed: $($_.Exception.Message)")
  }
} finally {
  if ($script:Work) { Remove-Tree $script:Work }
  if ($script:App) { Remove-Tree $script:App }
}
if ($failed) { exit 1 }
