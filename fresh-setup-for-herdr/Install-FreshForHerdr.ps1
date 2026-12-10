#requires -Version 7.3
[CmdletBinding(SupportsShouldProcess)]
param(
    [string] $HerdrAppHome
)

$ErrorActionPreference = 'Stop'

if (-not $HerdrAppHome) {
    $HerdrAppHome = if ($env:HERDR_APP_HOME) {
        $env:HERDR_APP_HOME
    } elseif ($env:XDG_CONFIG_HOME) {
        Join-Path $env:XDG_CONFIG_HOME 'herdr-app'
    } else {
        Join-Path $HOME '.config/herdr-app'
    }
}

$HerdrAppHome = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($HerdrAppHome)
$programsPath = Join-Path $HerdrAppHome 'programs.json'
$assetSubdirectory = 'custom/fresh'
$assetDirectory = Join-Path $HerdrAppHome $assetSubdirectory
$iconPath = "$assetSubdirectory/fresh.svg"

if (-not $PSCmdlet.ShouldProcess($HerdrAppHome, 'Install the Fresh SVG and launcher and register Fresh in programs.json')) {
    return
}

$hasProgramsFile = [IO.File]::Exists($programsPath)
$settings = [System.Text.Json.Nodes.JsonObject]::new()

if ($hasProgramsFile) {
    $originalJson = [IO.File]::ReadAllText($programsPath)
    $documentOptions = [System.Text.Json.JsonDocumentOptions]@{ MaxDepth = 100 }
    $settings = [System.Text.Json.Nodes.JsonNode]::Parse($originalJson, $null, $documentOptions)
    if ($settings -isnot [System.Text.Json.Nodes.JsonObject]) {
        throw "'$programsPath' must contain a JSON object."
    }
}

if (-not $settings.ContainsKey('programs')) {
    $settings['programs'] = [System.Text.Json.Nodes.JsonObject]::new()
}
$programs = $settings['programs']
if ($programs -isnot [System.Text.Json.Nodes.JsonObject]) {
    throw "The 'programs' field in '$programsPath' must be an object."
}

# Herdr uses the first case-insensitive match in its sorted program table.
$freshKey = $null
foreach ($entry in $programs.GetEnumerator()) {
    if ([string]::Equals($entry.Key, 'fresh', [StringComparison]::OrdinalIgnoreCase) -and
        ($null -eq $freshKey -or [string]::CompareOrdinal($entry.Key, $freshKey) -lt 0)) {
        $freshKey = $entry.Key
    }
}
$settingsChanged = $null -eq $freshKey
if ($settingsChanged) {
    $freshKey = 'fresh'
    $programs[$freshKey] = [System.Text.Json.Nodes.JsonObject]::new()
}

$fresh = $programs[$freshKey]
if ($fresh -isnot [System.Text.Json.Nodes.JsonObject]) {
    throw "The 'programs.$freshKey' field in '$programsPath' must be an object."
}

$name = $fresh['name']
if ($null -eq $name -or $name.ToJsonString() -ceq '""') {
    $fresh['name'] = [System.Text.Json.Nodes.JsonValue]::Create[string]('Fresh')
    $settingsChanged = $true
}
$icon = [System.Text.Json.Nodes.JsonValue]::Create[string]($iconPath)
if ($fresh['icon']?.ToJsonString() -cne $icon.ToJsonString() -or $fresh['tint']?.ToJsonString() -cne 'false') {
    $fresh['icon'] = $icon
    $fresh['tint'] = [System.Text.Json.Nodes.JsonValue]::Create[bool]($false)
    $settingsChanged = $true
}

[IO.Directory]::CreateDirectory($assetDirectory) | Out-Null
foreach ($asset in 'fresh.svg', 'Start-Fresh.ps1') {
    [IO.File]::Copy((Join-Path $PSScriptRoot $asset), (Join-Path $assetDirectory $asset), $true)
}

if ($settingsChanged) {
    $serializerOptions = [System.Text.Json.JsonSerializerOptions]@{ WriteIndented = $true; MaxDepth = 100 }
    $json = $settings.ToJsonString($serializerOptions)
    $installId = [guid]::NewGuid()
    $temporaryPath = Join-Path $HerdrAppHome ".programs-${installId}.tmp"
    try {
        [IO.File]::WriteAllText($temporaryPath, $json + [Environment]::NewLine)
        if ($hasProgramsFile) {
            $backupPath = "$programsPath.${installId}.bak"
            if (-not [string]::Equals([IO.File]::ReadAllText($programsPath), $originalJson, [StringComparison]::Ordinal)) {
                throw "'$programsPath' changed during installation. Run the installer again to merge the latest settings."
            }
            [IO.File]::Replace($temporaryPath, $programsPath, $backupPath)
            # Replace backs up the file it actually displaced, including any last-minute edit.
            if (-not [string]::Equals([IO.File]::ReadAllText($backupPath), $originalJson, [StringComparison]::Ordinal)) {
                throw "'$programsPath' changed during replacement. The latest pre-install settings are in '$backupPath'."
            }
            Write-Output "Backup: $backupPath"
        } else {
            [IO.File]::Move($temporaryPath, $programsPath)
        }
    } finally {
        [IO.File]::Delete($temporaryPath)
    }
}

Write-Output "Fresh for Herdr launcher: $(Join-Path $assetDirectory 'Start-Fresh.ps1')"
