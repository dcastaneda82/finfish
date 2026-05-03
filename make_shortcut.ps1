# make_shortcut.ps1 - Creates a FinFish shortcut on the Desktop

$finfishDir   = $PSScriptRoot
$batFile      = Join-Path $finfishDir "START FINFISH.bat"
$icoFile      = Join-Path $finfishDir "finfish.ico"
$desktop      = [Environment]::GetFolderPath("Desktop")
$shortcutPath = Join-Path $desktop "FinFish.lnk"

# Generate icon first if missing
if (-not (Test-Path $icoFile)) {
    Write-Host "  Generating icon..." -ForegroundColor Cyan
    python "$finfishDir\make_icon.py" 2>$null
}

# Create the shortcut
$shell    = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($shortcutPath)
$shortcut.TargetPath       = $batFile
$shortcut.WorkingDirectory = $finfishDir
$shortcut.WindowStyle      = 1
$shortcut.Description      = "Launch FinFish Market Prediction Engine"

if (Test-Path $icoFile) {
    $shortcut.IconLocation = $icoFile
} else {
    $shortcut.IconLocation = "C:\Windows\System32\shell32.dll,14"
}

$shortcut.Save()

Write-Host ""
Write-Host "  FinFish shortcut created on your Desktop!" -ForegroundColor Green
Write-Host "  Double-click FinFish on your Desktop to launch." -ForegroundColor Cyan
Write-Host ""
