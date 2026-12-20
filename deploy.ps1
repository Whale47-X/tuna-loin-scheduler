# Run from this project directory: .\deploy.ps1 "commit message"
Set-Location $PSScriptRoot
$env:GIT_CONFIG_COUNT = "1"
$env:GIT_CONFIG_KEY_0 = "safe.directory"
$env:GIT_CONFIG_VALUE_0 = (Resolve-Path $PSScriptRoot).Path.Replace("\", "/")

node --test schedule.test.js
if ($LASTEXITCODE -ne 0) { exit 1 }

git add -A
if ($LASTEXITCODE -ne 0) { exit 1 }
git diff --cached --quiet
if ($LASTEXITCODE -ne 0) {
    if ($args.Count -gt 0) { $msg = $args -join ' ' }
    else { $msg = 'update: ' + (Get-Date -Format 'yyyy-MM-dd HH:mm') }
    git commit -m $msg
    if ($LASTEXITCODE -ne 0) { exit 1 }
} else {
    Write-Host 'No changes to commit.'
}

git push origin main
if ($LASTEXITCODE -ne 0) { exit 1 }
Write-Host 'Published: https://whale47-x.github.io/tuna-loin-scheduler/'
