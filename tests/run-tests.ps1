param(
  [string]$RunnerFile = "test-runner.html"
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$edgePath = "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
if (-not (Test-Path $edgePath)) {
  $edgePath = "C:\Program Files\Google\Chrome\Application\chrome.exe"
}
if (-not (Test-Path $edgePath)) {
  throw "Neither Microsoft Edge nor Google Chrome found."
}

$runnerPath = Join-Path $PSScriptRoot $RunnerFile
if (-not (Test-Path $runnerPath)) {
  throw "Test runner not found: $runnerPath"
}

$fileUri = ([System.Uri]$runnerPath).AbsoluteUri
$outFile = Join-Path $env:TEMP "azdo_test_dom.html"
$errFile = Join-Path $env:TEMP "azdo_test_err.txt"
$userData = Join-Path $env:TEMP "azdo_edge_profile"

$proc = Start-Process -FilePath $edgePath -ArgumentList @(
  "--headless=new",
  "--disable-gpu",
  "--no-sandbox",
  "--allow-file-access-from-files",
  "--user-data-dir=`"$userData`"",
  "--virtual-time-budget=4000",
  "--dump-dom",
  "`"$fileUri`""
) -Wait -PassThru -RedirectStandardOutput $outFile -RedirectStandardError $errFile

$dom = Get-Content $outFile -Raw
if ($dom -match '<pre id="test-results">([\s\S]*?)</pre>') {
  $jsonText = [System.Net.WebUtility]::HtmlDecode($Matches[1])
  Write-Output $jsonText
  $parsed = $jsonText | ConvertFrom-Json
  if ($parsed.failed -gt 0 -or $parsed.total -eq 0) {
    exit 1
  }
} else {
  Write-Error "Test output element not found. Exit=$($proc.ExitCode), DOM length=$($dom.Length)"
  if (Test-Path $errFile) { Get-Content $errFile | Select-Object -First 20 }
  exit 1
}
