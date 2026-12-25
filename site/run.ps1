# Starts TokenCostLens on Windows: https://tokencostlens.com
#   irm https://tokencostlens.com/run.ps1 | iex
# It writes only to .tokencostlens in your user folder and needs no administrator.
# 1. Uses the Node on this computer if it is new enough, or downloads the official one.
# 2. Downloads the app if there is a newer one. Offline, it uses the copy from last time.
# 3. Starts the app at 127.0.0.1, which only this computer can reach, and opens the browser.
# Remove everything:  Remove-Item -Recurse -Force ~\.tokencostlens
# Only plain ASCII here: Windows PowerShell 5.1 can misread anything else.
& {
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue'
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
  function Pick($set, $default) { if ($set) { $set } else { $default } }

  $site = Pick $env:TOKENCOSTLENS_SITE 'https://tokencostlens.com'
  $folder = Pick $env:TOKENCOSTLENS_HOME (Join-Path $env:USERPROFILE '.tokencostlens')
  $nodeSite = Pick $env:TOKENCOSTLENS_NODE_SITE 'https://nodejs.org/dist'
  $firstPort = [int](Pick $env:TOKENCOSTLENS_PORT 4317)
  $nodeVersion = 'v22.23.2'
  # From https://nodejs.org/dist/v22.23.2/SHASUMS256.txt
  $nodeSums = @{
    x64 = '1177b4137ba5adaa56354ae40f1080c7450e8ae09cecb47da459d1c52ac99f97'
    arm64 = 'fec025a6da31757e3b6af84c5a1628e9d38442ca99a2161091d78f2fcfa35ef3'
  }
  $tar = Join-Path $env:SystemRoot 'System32\tar.exe'
  $work = $null
  $server = $null
  $dataBefore = $env:TOKENCOSTLENS_DATA

  function Get-File($url, $file) { Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $file -TimeoutSec 600 }
  function Get-Sum($file) {
    $stream = [IO.File]::OpenRead($file)
    try { -join ([Security.Cryptography.SHA256]::Create().ComputeHash($stream) | ForEach-Object { $_.ToString('x2') }) } finally { $stream.Dispose() }
  }
  function Test-Node($file) {
    try { $version = & $file -p process.versions.node 2>$null } catch { return $false }
    if ("$version" -notmatch '^(\d+)\.(\d+)\.') { return $false }
    return ([int]$Matches[1] -gt 22) -or ([int]$Matches[1] -eq 22 -and [int]$Matches[2] -ge 23)
  }
  function Expand-Files($file, $to, $only) {
    New-Item -ItemType Directory -Force $to | Out-Null
    if ($only) { & $tar -xf $file -C $to $only } else { & $tar -xf $file -C $to }
    if ($LASTEXITCODE -ne 0) { throw 'A download could not be unpacked. Run this command again.' }
  }
  # A virus scanner can hold new files for a moment.
  function Move-Folder($from, $to) {
    for ($try = 1; ; $try++) {
      try {
        if (Test-Path -LiteralPath $to) { Remove-Item -LiteralPath $to -Recurse -Force }
        Move-Item -LiteralPath $from -Destination $to
        return
      } catch { if ($try -eq 20) { throw } ; Start-Sleep -Milliseconds 250 }
    }
  }
  # free, running (TokenCostLens already runs there) or taken.
  function Get-PortState($port) {
    # The list of used ports, because Windows takes two seconds to refuse a connection.
    $used = [Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners() | Where-Object { $_.Port -eq $port }
    if (-not $used) { return 'free' }
    try {
      $request = [Net.WebRequest]::Create("http://127.0.0.1:$port/")
      $request.Proxy = $null
      $request.Timeout = 3000
      $response = $request.GetResponse()
      try { $page = (New-Object IO.StreamReader $response.GetResponseStream()).ReadToEnd() } finally { $response.Close() }
      if ($page.Contains('<title>TokenCostLens')) { return 'running' }
    } catch { }
    return 'taken'
  }
  function Open-Page($url) { try { Start-Process $url } catch { } }

  try {
    if (-not (Test-Path -LiteralPath $tar)) { throw 'This needs Windows 10 (version 1803) or later.' }
    for ($port = $firstPort; ; $port++) {
      if ($port -gt $firstPort + 9) { throw "Other programs use the ports up to $($port - 1). Choose another one: `$env:TOKENCOSTLENS_PORT = 5000" }
      $state = Get-PortState $port
      if ($state -eq 'running') { Write-Host "TokenCostLens is already running: http://127.0.0.1:$port"; Open-Page "http://127.0.0.1:$port"; return }
      if ($state -eq 'free') { break }
    }
    $data = Join-Path $folder 'data'
    New-Item -ItemType Directory -Force $data | Out-Null
    $work = Join-Path $folder ('work.' + [Guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory $work | Out-Null

    # Node
    # Not Get-Command: without Node it searches every PowerShell module, which can take a minute.
    $node = $env:PATH -split ';' | Where-Object { $_ } | ForEach-Object { try { [IO.Path]::Combine($_.Trim('"'), 'node.exe') } catch { } } | Where-Object { [IO.File]::Exists($_) } | Select-Object -First 1
    if (-not ($node -and (Test-Node $node))) {
      $own = Join-Path $folder "node-$nodeVersion"
      $node = Join-Path $own 'node.exe'
      if (-not ((Test-Path -LiteralPath $node) -and (Test-Node $node))) {
        $cpu = switch (Pick $env:PROCESSOR_ARCHITEW6432 $env:PROCESSOR_ARCHITECTURE) { 'AMD64' { 'x64' } 'ARM64' { 'arm64' } }
        if (-not $cpu) { throw 'There is no ready-made Node for this processor. Install Node 22.23 or later, then run this command again.' }
        $name = "node-$nodeVersion-win-$cpu"
        $zip = Join-Path $work 'node.zip'
        Write-Host 'Downloading Node (about 35 MB, only once)...'
        try { Get-File "$nodeSite/$nodeVersion/$name.zip" $zip } catch { throw "Node could not be downloaded ($($_.Exception.Message)). Check the internet connection, then run this command again." }
        if ((Get-Sum $zip) -ne $nodeSums[$cpu]) { throw 'The downloaded Node is not the official file (its SHA-256 differs). Nothing was installed.' }
        Expand-Files $zip (Join-Path $work 'node') "$name/node.exe"
        Move-Folder (Join-Path $work "node\$name") $own
        if (-not (Test-Node $node)) { throw 'The official Node does not run on this system. Install Node 22.23 or later, then run this command again.' }
      }
    }

    # The app
    $app = Join-Path $folder 'app'
    $sumFile = Join-Path $app '.sum'
    $have = if (Test-Path -LiteralPath $sumFile) { [IO.File]::ReadAllText($sumFile).Trim() }
    $want = $null
    $packed = Join-Path $work 'app.tar.gz'
    try {
      Get-File "$site/tokencostlens.tar.gz.sha256" (Join-Path $work 'want')
      $want = [IO.File]::ReadAllText((Join-Path $work 'want')).Split(' ')[0].Trim()
      if ($want -ne $have) { Get-File "$site/tokencostlens.tar.gz" $packed }
    } catch {
      if (-not $have) { throw "TokenCostLens could not be downloaded ($($_.Exception.Message)). Check the internet connection, then run this command again." }
      Write-Host "No connection to $site. Starting the copy from last time."
      $want = $have
    }
    if ($want -ne $have) {
      if ((Get-Sum $packed) -ne $want) { throw 'The downloaded app is damaged or was changed (its SHA-256 differs). Nothing was installed. Try again in a few minutes.' }
      $new = Join-Path $work 'app'
      Expand-Files $packed $new
      [IO.File]::WriteAllText((Join-Path $new '.sum'), $want)
      Move-Folder $new $app
    }
    Remove-Item -LiteralPath $work -Recurse -Force
    $work = $null

    Write-Host "`n  Stop:    Ctrl+C`n  Remove:  Remove-Item -Recurse -Force '$folder'`n"
    $env:TOKENCOSTLENS_DATA = $data
    $server = Start-Process -FilePath $node -ArgumentList "`"$(Join-Path $app 'server.mjs')`" $port" -NoNewWindow -PassThru
    # Reading the handle now keeps the exit code readable later.
    $null = $server.Handle
    # Opens the browser once the app answers.
    for ($try = 0; $try -lt 150 -and -not $server.HasExited; $try++) {
      if ((Get-PortState $port) -eq 'running') { Open-Page "http://127.0.0.1:$port"; break }
      Start-Sleep -Milliseconds 200
    }
    while (-not $server.WaitForExit(500)) { }
  } catch {
    # No "exit" here: it would close the window of the person who pasted the command.
    Write-Host $_.Exception.Message -ForegroundColor Red
  } finally {
    if ($server -and -not $server.HasExited) { $server.Kill() }
    if ($work -and (Test-Path -LiteralPath $work)) { Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue }
    $env:TOKENCOSTLENS_DATA = $dataBefore
  }
}
