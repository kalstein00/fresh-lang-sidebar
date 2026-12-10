#requires -Version 7.3
# Fresh for Herdr launcher
$ErrorActionPreference = 'Stop'
$PSNativeCommandArgumentPassing = 'Standard'
$PSNativeCommandUseErrorActionPreference = $false

$fresh = Get-Command -Name fresh -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $fresh) {
    throw 'Fresh is not on PATH. Install the Fresh terminal editor on the host running this terminal.'
}

$freshArguments = $args
if ($freshArguments.Count -eq 0) {
    $freshArguments = @('.')
}

$reportStatus = -not [Console]::IsOutputRedirected
$escape = [char]27
if ($reportStatus) {
    [Console]::Write("$escape]7501;state=idle:app=fresh$escape\")
}

try {
    & $fresh.Source @freshArguments
    $freshExitCode = $LASTEXITCODE
} finally {
    if ($reportStatus) {
        [Console]::Write("$escape]7501;state=clear$escape\")
    }
}

exit $freshExitCode
