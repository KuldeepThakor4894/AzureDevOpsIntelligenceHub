# Generate crisp Marketplace preview PNG asset and package validated .vsix archive
param(
  [string]$OutDir = "dist"
)

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path

# Ensure Marketplace preview screenshot exists as valid PNG (1280x720)
Add-Type -AssemblyName System.Drawing
$mktDir = Join-Path $root "assets\marketplace"
New-Item -ItemType Directory -Force -Path $mktDir | Out-Null
$ssPath = Join-Path $mktDir "screenshot-landing.png"

$bmp = New-Object System.Drawing.Bitmap 1280, 720
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$g.Clear([System.Drawing.Color]::FromArgb(241, 245, 249))

# Top Azure Suite Bar
$headerBrush = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(0, 120, 212))
$g.FillRectangle($headerBrush, 0, 0, 1280, 48)
$titleFont = New-Object System.Drawing.Font("Segoe UI", 16, [System.Drawing.FontStyle]::Bold)
$subFont = New-Object System.Drawing.Font("Segoe UI", 11, [System.Drawing.FontStyle]::Regular)
$kpiFont = New-Object System.Drawing.Font("Segoe UI", 24, [System.Drawing.FontStyle]::Bold)
$g.DrawString("Microsoft Azure DevOps - Intelligence Hub & Executive Insights", $titleFont, [System.Drawing.Brushes]::White, 20, 10)

# Left Portal Sidebar
$sideBrush = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 255, 255))
$borderPen = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(203, 213, 225)), 1
$g.FillRectangle($sideBrush, 0, 48, 220, 672)
$g.DrawLine($borderPen, 220, 48, 220, 720)
$navItems = @("Overview", "Executive DORA", "DevSecOps Posture", "Pipelines & Releases", "Repositories & PRs", "Boards & Sprint CFD", "Access & Security", "Agent Pools", "Service Connections")
$yPos = 72
foreach ($item in $navItems) {
  $g.DrawString($item, $subFont, [System.Drawing.Brushes]::DarkSlateGray, 20, $yPos)
  $yPos += 42
}

# KPI Cards Row
$cards = @(
  @{ Title = "Deployment Frequency"; Value = "2.4 / day"; Accent = [System.Drawing.Color]::FromArgb(0, 120, 212) },
  @{ Title = "Pipeline Success Rate"; Value = "96.8%"; Accent = [System.Drawing.Color]::FromArgb(16, 124, 16) },
  @{ Title = "Branch Policy Compliance"; Value = "94.0%"; Accent = [System.Drawing.Color]::FromArgb(124, 58, 237) },
  @{ Title = "DevSecOps Critical Alerts"; Value = "0 Critical"; Accent = [System.Drawing.Color]::FromArgb(2, 132, 199) }
)
$xPos = 248
foreach ($c in $cards) {
  $g.FillRectangle([System.Drawing.Brushes]::White, $xPos, 74, 240, 118)
  $g.DrawRectangle($borderPen, $xPos, 74, 240, 118)
  $accentBrush = New-Object System.Drawing.SolidBrush $c.Accent
  $g.FillRectangle($accentBrush, $xPos, 74, 240, 4)
  $g.DrawString($c.Title, $subFont, [System.Drawing.Brushes]::SlateGray, $xPos + 14, 90)
  $g.DrawString($c.Value, $kpiFont, [System.Drawing.Brushes]::Black, $xPos + 14, 122)
  $xPos += 256
}

# Chart Cards Preview
$g.FillRectangle([System.Drawing.Brushes]::White, 248, 214, 496, 460)
$g.DrawRectangle($borderPen, 248, 214, 496, 460)
$g.DrawString("Authentic Sprint Burndown & State CFD", $titleFont, [System.Drawing.Brushes]::Black, 268, 232)

$g.FillRectangle([System.Drawing.Brushes]::White, 764, 214, 492, 460)
$g.DrawRectangle($borderPen, 764, 214, 492, 460)
$g.DrawString("Executive DORA & DevSecOps Posture", $titleFont, [System.Drawing.Brushes]::Black, 784, 232)

$g.Dispose()
$bmp.Save($ssPath, [System.Drawing.Imaging.ImageFormat]::Png)
$bmp.Dispose()

# Read vss-extension.json
$manifestPath = Join-Path $root "vss-extension.json"
$manifest = Get-Content $manifestPath -Raw | ConvertFrom-Json
$extId = $manifest.id
$extVer = $manifest.version
$publisher = $manifest.publisher

$distDir = Join-Path $root $OutDir
New-Item -ItemType Directory -Force -Path $distDir | Out-Null
$vsixPath = Join-Path $distDir "$extId-$extVer.vsix"
if (Test-Path $vsixPath) { Remove-Item $vsixPath -Force }

$stageDir = Join-Path $distDir "_vsix_stage"
if (Test-Path $stageDir) { Remove-Item $stageDir -Recurse -Force }
$extStage = Join-Path $stageDir "extension"
New-Item -ItemType Directory -Force -Path $extStage | Out-Null

# Copy packaged runtime files cleanly (excluding tests, .git, scripts, dist)
Copy-Item (Join-Path $root "vss-extension.json") $extStage -Force
Copy-Item (Join-Path $root "index.html") $extStage -Force
Copy-Item (Join-Path $root "css") (Join-Path $extStage "css") -Recurse -Force
Copy-Item (Join-Path $root "js") (Join-Path $extStage "js") -Recurse -Force
Copy-Item (Join-Path $root "assets") (Join-Path $extStage "assets") -Recurse -Force
Copy-Item (Join-Path $root "docs") (Join-Path $extStage "docs") -Recurse -Force

# OPC [Content_Types].xml
$contentTypesXml = @"
<?xml version="1.0" encoding="utf-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="json" ContentType="application/json" />
  <Default Extension="html" ContentType="text/html" />
  <Default Extension="css" ContentType="text/css" />
  <Default Extension="js" ContentType="application/javascript" />
  <Default Extension="png" ContentType="image/png" />
  <Default Extension="jpg" ContentType="image/jpeg" />
  <Default Extension="md" ContentType="text/markdown" />
  <Default Extension="vsixmanifest" ContentType="text/xml" />
</Types>
"@
[System.IO.File]::WriteAllText((Join-Path $stageDir "[Content_Types].xml"), $contentTypesXml, [System.Text.Encoding]::UTF8)

# OPC extension.vsixmanifest
$escapedName = [System.Security.SecurityElement]::Escape($manifest.name)
$escapedDesc = [System.Security.SecurityElement]::Escape($manifest.description)
$vsixManifestXml = @"
<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011" xmlns:d="http://schemas.microsoft.com/developer/vsx-schema-design/2011">
  <Metadata>
    <Identity Language="en-US" Id="$extId" Version="$extVer" Publisher="$publisher" />
    <DisplayName>$escapedName</DisplayName>
    <Description xml:space="preserve">$escapedDesc</Description>
    <Tags>azure-devops;executive-insights;dora-metrics;devsecops</Tags>
    <Categories>Azure Pipelines;Azure Repos;Azure Boards</Categories>
    <GalleryFlags>Private</GalleryFlags>
    <Properties>
      <Property Id="Microsoft.VisualStudio.Services.Links.Support" Value="$($manifest.links.support.uri)" />
      <Property Id="Microsoft.VisualStudio.Services.Links.Source" Value="$($manifest.links.repository.uri)" />
      <Property Id="Microsoft.VisualStudio.Services.Branding.Color" Value="#0078d4" />
      <Property Id="Microsoft.VisualStudio.Services.Branding.Theme" Value="dark" />
    </Properties>
    <Icon>extension/$($manifest.icons.default)</Icon>
  </Metadata>
  <Installation>
    <InstallationTarget Id="Microsoft.VisualStudio.Services" />
  </Installation>
  <Dependencies />
  <Assets>
    <Asset Type="Microsoft.VisualStudio.Services.Manifest" d:Source="File" Path="extension/vss-extension.json" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Content.Details" d:Source="File" Path="extension/docs/MARKETPLACE_OVERVIEW.md" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Content.License" d:Source="File" Path="extension/docs/TERMS.md" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Content.Privacy" d:Source="File" Path="extension/docs/PRIVACY.md" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Icons.Default" d:Source="File" Path="extension/$($manifest.icons.default)" Addressable="true" />
  </Assets>
</PackageManifest>
"@
[System.IO.File]::WriteAllText((Join-Path $stageDir "extension.vsixmanifest"), $vsixManifestXml, [System.Text.Encoding]::UTF8)

Add-Type -AssemblyName System.IO.Compression.FileSystem
[System.IO.Compression.ZipFile]::CreateFromDirectory($stageDir, $vsixPath)
Remove-Item $stageDir -Recurse -Force

# Validate generated .vsix archive
$zip = [System.IO.Compression.ZipFile]::OpenRead($vsixPath)
$entries = $zip.Entries | Select-Object -ExpandProperty FullName
$zip.Dispose()

$required = @("[Content_Types].xml", "extension.vsixmanifest", "extension/vss-extension.json", "extension/index.html", "extension/js/security.js", "extension/js/chart-adapter.js", "extension/js/ext-sdk-adapter.js", "extension/assets/marketplace/logo-128.png", "extension/assets/marketplace/screenshot-landing.png")
foreach ($req in $required) {
  $normMatch = $entries | Where-Object { ($_ -replace "\\", "/") -eq $req }
  if (-not $normMatch) {
    throw "VSIX validation failed: missing entry $req"
  }
}

Write-Output ([PSCustomObject]@{
  VsixPath = $vsixPath
  SizeBytes = (Get-Item $vsixPath).Length
  EntryCount = $entries.Count
} | ConvertTo-Json)
