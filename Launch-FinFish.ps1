# FinFish Launcher
# Starts MiroFish + FinFish backend + FinFish frontend + Browser
# Shuts everything down when the browser window closes

$Host.UI.RawUI.WindowTitle = "FinFish Launcher"
$ErrorActionPreference = "SilentlyContinue"

$FINFISH_DIR   = $PSScriptRoot
$FRONTEND_DIR  = Join-Path $FINFISH_DIR "frontend"
$BACKEND_DIR   = Join-Path $FINFISH_DIR "backend"
$FINFISH_URL   = "http://localhost:3001"
$BACKEND_PORT  = 8765
$FRONTEND_PORT = 3001
$MIROFISH_PORT = 5001

$script:launchedPids = @()

function Write-Header {
    Clear-Host
    Write-Host ""
    Write-Host "  =====================================" -ForegroundColor Cyan
    Write-Host "         FINFISH LAUNCHER" -ForegroundColor Cyan
    Write-Host "   Swarm Intelligence Market Engine" -ForegroundColor DarkCyan
    Write-Host "  =====================================" -ForegroundColor Cyan
    Write-Host ""
}

function Write-Step($msg, $status) {
    $color = "DarkGray"
    if ($status -eq "OK")   { $color = "Green" }
    if ($status -eq "FAIL") { $color = "Red" }
    if ($status -eq "WARN") { $color = "Yellow" }
    Write-Host "  [$status] $msg" -ForegroundColor $color
}

function Get-Browser {
    $browsers = @(
        @{ Name="Chrome"; Path="C:\Program Files\Google\Chrome\Application\chrome.exe" },
        @{ Name="Chrome"; Path="C:\Program Files (x86)\Google\Chrome\Application\chrome.exe" },
        @{ Name="Edge";   Path="C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" },
        @{ Name="Edge";   Path="C:\Program Files\Microsoft\Edge\Application\msedge.exe" }
    )
    foreach ($b in $browsers) {
        if (Test-Path $b.Path) { return $b }
    }
    return $null
}

function Find-MiroFish {
    $envFile = Join-Path $FINFISH_DIR ".env"
    if (Test-Path $envFile) {
        $lines = Get-Content $envFile
        foreach ($line in $lines) {
            if ($line -match "^MIROFISH_DIR=") {
                $dir = $line.Split("=",2)[1].Trim()
                if (Test-Path $dir) { return $dir }
            }
        }
    }
    $candidates = @(
        (Join-Path $FINFISH_DIR "..\MiroFish"),
        (Join-Path $FINFISH_DIR "..\..\MiroFish"),
        "$env:USERPROFILE\MiroFish",
        "$env:USERPROFILE\Projects\MiroFish",
        "$env:USERPROFILE\Desktop\MiroFish",
        "C:\MiroFish"
    )
    foreach ($c in $candidates) {
        $resolved = [System.IO.Path]::GetFullPath($c)
        if (Test-Path (Join-Path $resolved "package.json")) { return $resolved }
    }
    return $null
}

function Stop-Port($port) {
    $lines = netstat -ano 2>$null
    foreach ($line in $lines) {
        if ($line -match ":$port\s") {
            $parts = $line.Trim() -split "\s+"
            $pid2 = $parts[-1]
            if ($pid2 -match "^\d+$" -and $pid2 -ne "0") {
                Stop-Process -Id ([int]$pid2) -Force -ErrorAction SilentlyContinue
            }
        }
    }
}

function Wait-ForPort($port, $timeoutSec) {
    $start = Get-Date
    $elapsed = 0
    while ($elapsed -lt $timeoutSec) {
        try {
            $tcp = New-Object System.Net.Sockets.TcpClient
            $tcp.Connect("127.0.0.1", $port)
            $tcp.Close()
            return $true
        } catch {
            Start-Sleep -Milliseconds 500
        }
        $elapsed = ((Get-Date) - $start).TotalSeconds
    }
    return $false
}

function Start-Server($workDir, $args2) {
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = "cmd.exe"
    $psi.Arguments = "/c $args2"
    $psi.WorkingDirectory = $workDir
    $psi.WindowStyle = [System.Diagnostics.ProcessWindowStyle]::Minimized
    $proc = [System.Diagnostics.Process]::Start($psi)
    if ($proc) {
        $script:launchedPids += $proc.Id
    }
    return $proc
}

function Stop-AllServers {
    Write-Host ""
    Write-Host "  Shutting down all servers..." -ForegroundColor Yellow
    foreach ($p in $script:launchedPids) {
        Stop-Process -Id $p -Force -ErrorAction SilentlyContinue
    }
    Stop-Port $BACKEND_PORT
    Stop-Port $FRONTEND_PORT
    Stop-Port $MIROFISH_PORT
    Write-Host "  All servers stopped. Goodbye!" -ForegroundColor Green
    Start-Sleep -Seconds 2
}

# === MAIN ===

Write-Header

Write-Host "  [1/4] Cleaning up old processes..." -ForegroundColor DarkCyan
Stop-Port $BACKEND_PORT
Stop-Port $FRONTEND_PORT
Start-Sleep -Seconds 1
Write-Step "Ports cleared" "OK"

Write-Host ""
Write-Host "  [2/4] Locating MiroFish..." -ForegroundColor DarkCyan
$miroDir = Find-MiroFish

if (-not $miroDir) {
    Write-Step "MiroFish not found automatically" "WARN"
    Write-Host ""
    Write-Host "  Where is your MiroFish folder?" -ForegroundColor White
    $miroDir = Read-Host "  Paste full path (e.g. C:\Users\you\MiroFish)"
    if (-not (Test-Path $miroDir)) {
        Write-Step "Path not found - launching without MiroFish" "WARN"
        $miroDir = $null
    } else {
        $envFile = Join-Path $FINFISH_DIR ".env"
        if (Test-Path $envFile) {
            $lines = Get-Content $envFile | Where-Object { $_ -notmatch "^MIROFISH_DIR=" }
            $lines += "MIROFISH_DIR=$miroDir"
            $lines | Set-Content $envFile
        }
        Write-Step "MiroFish path saved" "OK"
    }
} else {
    Write-Step "MiroFish found: $miroDir" "OK"
}

if ($miroDir) {
    Write-Host ""
    Write-Host "  [3/4] Starting MiroFish..." -ForegroundColor DarkCyan
    $alreadyUp = $false
    try {
        $tcp = New-Object System.Net.Sockets.TcpClient
        $tcp.Connect("127.0.0.1", $MIROFISH_PORT)
        $tcp.Close()
        $alreadyUp = $true
    } catch {}

    if ($alreadyUp) {
        Write-Step "MiroFish already running on port $MIROFISH_PORT" "OK"
    } else {
        Start-Server $miroDir "npm run dev" | Out-Null
        Write-Step "MiroFish starting..." "..."
        $ok = Wait-ForPort $MIROFISH_PORT 60
        if ($ok) {
            Write-Step "MiroFish live on port $MIROFISH_PORT" "OK"
        } else {
            Write-Step "MiroFish slow to start - continuing anyway" "WARN"
        }
    }
}

Write-Host ""
Write-Host "  [4/4] Starting FinFish..." -ForegroundColor DarkCyan

Start-Server $FINFISH_DIR "venv\Scripts\python.exe backend\server.py" | Out-Null
Write-Step "Backend starting..." "..."
$backOk = Wait-ForPort $BACKEND_PORT 45
if ($backOk) {
    Write-Step "Backend live on port $BACKEND_PORT" "OK"
} else {
    Write-Step "Backend failed to start - check Python is installed" "FAIL"
    Read-Host "Press Enter to exit"
    exit 1
}

Write-Step "Frontend dir: $FRONTEND_DIR" "..."
$nodeModules = Join-Path $FRONTEND_DIR "node_modules"
Write-Step "node_modules exists: $(Test-Path $nodeModules)" "..."

if (-not (Test-Path $nodeModules)) {
    Write-Step "Installing frontend dependencies (first run ~1 min)..." "..."
    $install = Start-Process "cmd.exe" -ArgumentList "/c npm install" -WorkingDirectory $FRONTEND_DIR -Wait -PassThru -NoNewWindow
    Write-Step "npm install exit code: $($install.ExitCode)" "..."
    if ($install.ExitCode -ne 0) {
        Write-Step "npm install failed" "FAIL"
        Read-Host "Press Enter to exit"
        exit 1
    }
    Write-Step "Dependencies installed" "OK"
} else {
    Write-Step "node_modules found - skipping install" "OK"
}

Write-Step "Launching: npm run dev in $FRONTEND_DIR" "..."
Start-Server $FRONTEND_DIR "npm run dev" | Out-Null
Write-Step "Waiting for port $FRONTEND_PORT..." "..."
$frontOk = Wait-ForPort $FRONTEND_PORT 90
if ($frontOk) {
    Write-Step "Frontend live on port $FRONTEND_PORT" "OK"
} else {
    Write-Step "Frontend failed - trying manual start for diagnostics" "FAIL"
    Write-Host ""
    Write-Host "  Running npm run dev manually to see error:" -ForegroundColor Yellow
    Set-Location $FRONTEND_DIR
    cmd.exe /c "npm run dev"
    Read-Host "Press Enter to exit"
    exit 1
}

Write-Host ""
Write-Host "  Opening browser..." -ForegroundColor DarkCyan
$browser = Get-Browser
$browserProc = $null

if ($browser) {
    Write-Step "Using $($browser.Name)" "OK"
    $appArgs = "--app=$FINFISH_URL --window-size=1400,900"
    $browserProc = [System.Diagnostics.Process]::Start($browser.Path, $appArgs)
    if ($browserProc) {
        $script:launchedPids += $browserProc.Id
    }
} else {
    Write-Step "Opening default browser" "WARN"
    Start-Process $FINFISH_URL
}

Write-Host ""
Write-Host "  =====================================" -ForegroundColor DarkGray
Write-Host "  FinFish is running!" -ForegroundColor Green
Write-Host "  Dashboard : $FINFISH_URL" -ForegroundColor Cyan
Write-Host "  Close the browser to shut down." -ForegroundColor DarkGray
Write-Host "  =====================================" -ForegroundColor DarkGray
Write-Host ""

if ($browserProc -ne $null) {
    try {
        $browserProc.WaitForExit()
    } catch {}
    Write-Host "  Browser closed - shutting down..." -ForegroundColor Yellow
    Stop-AllServers
} else {
    Write-Host "  Press Ctrl+C to stop all servers." -ForegroundColor DarkGray
    try {
        while ($true) { Start-Sleep -Seconds 5 }
    } finally {
        Stop-AllServers
    }
}
