# Run from this project directory: .\deploy.ps1 "commit message"
Set-Location $PSScriptRoot

node --test schedule.test.js
if ($LASTEXITCODE -ne 0) { exit 1 }

git add -A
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
