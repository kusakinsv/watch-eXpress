#Requires -Version 5.1
[CmdletBinding(SupportsShouldProcess = $true)][OutputType()]
param(
  [switch]$KeepLogs
)

$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}

$Root = $PSScriptRoot
$env:NODE_OPTIONS = if ($env:NODE_OPTIONS) { $env:NODE_OPTIONS + ' --use-system-ca' } else { '--use-system-ca' }

$DataDir = Join-Path $env:LOCALAPPDATA 'express-watch'
$State = Join-Path $DataDir 'state.json'
$Store = Join-Path $env:APPDATA 'express-cli-nodejs'
$CliDist = Join-Path $Root 'tools\express-cli\dist\index.js'
$Conf = Join-Path $Root 'opencode.json'
$ConfBak = $Conf + '.bak'
$Total = 6
$script:N = 0

function Step([string]$m) { $script:N++; Write-Host ("[{0}/{1}] {2}" -f $script:N, $Total, $m) }
function Ok([string]$m) { Write-Host ("      {0} OK" -f $m) }
function Note([string]$m) { Write-Host ("      {0}" -f $m) }
function Warn([string]$m) { Write-Host ("      ВНИМАНИЕ: {0}" -f $m) -ForegroundColor Yellow }
function Remove-Target([string]$path, [string]$label) {
  if (-not (Test-Path $path)) { Note "$label — не найдено, пропускаем"; return }
  if ($PSCmdlet.ShouldProcess($path, 'удалить')) {
    Remove-Item -Recurse -Force $path
    Ok "$label удалено: $path"
  }
}

Write-Host "Удаление eXpressBot (часовой OpenCode)"
Write-Host "Трогаем только файлы этого проекта: Node, OpenCode и ~/.config/opencode не трогаем."
if ($WhatIfPreference) { Write-Host "Режим -WhatIf: только показываем, ничего не меняем." }

Step "Снимаем часового с дежурства"
if (-not (Test-Path $State)) { Note "состояния нет ($State) — нечего снимать" }
elseif ($PSCmdlet.ShouldProcess($State, 'снять с дежурства')) {
  $r = & node (Join-Path $Root 'scripts\pause-watch.mjs') $State 2>&1
  if ($LASTEXITCODE -ne 0) { Warn "не удалось: $($r -join ' ')" } else { Ok "часовой снят ($($r | Select-Object -Last 1))" }
}

Step "Отзываем локальную сессию eXpress"
if (-not (Test-Path $CliDist)) { Note "клиент не собран — нечего отзывать" }
elseif ($PSCmdlet.ShouldProcess($CliDist, 'отозвать сессию (auth logout)')) {
  $prev = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
  $r = & node $CliDist auth logout 2>&1
  $ErrorActionPreference = $prev
  if ($LASTEXITCODE -eq 0) { Ok "сессия отозвана" } else { Warn "auth logout не прошёл (не критично): $($r -join ' ')" }
}

Step "Удаляем каталог данных часового"
if ($KeepLogs) {
  Remove-Target (Join-Path $DataDir 'state.json') 'состояние'
  Remove-Target (Join-Path $DataDir 'watch.lock') 'замок'
  Note "журнал оставлен (-KeepLogs): $DataDir"
}
else {
  Remove-Target $DataDir 'каталог данных'
}

Step "Удаляем конфигурацию и токен клиента eXpress"
Remove-Target $Store 'стор клиента'
$qr = @(Get-ChildItem $env:TEMP -Filter 'express-qr-*.html' -ErrorAction SilentlyContinue)
if ($qr.Count -eq 0) { Note "временных QR-страниц нет" }
elseif ($PSCmdlet.ShouldProcess("$($qr.Count) файл(ов) express-qr-*.html в $env:TEMP", 'удалить')) {
  $qr | Remove-Item -Force
  Ok "удалено QR-страниц с временными токенами: $($qr.Count)"
}

Step "Возвращаем opencode.json"
if (-not (Test-Path $ConfBak)) { Note "резервной копии нет ($ConfBak) — файл как есть" }
elseif ($PSCmdlet.ShouldProcess($Conf, 'восстановить из opencode.json.bak')) {
  Copy-Item $ConfBak $Conf -Force
  Ok "opencode.json восстановлен из .bak (копию оставили)"
}

Step "Что осталось сделать вручную"
Write-Host ""
Note "папка проекта не удалена (в ней твои изменения): $Root"
Note "удали её, когда закончишь: Remove-Item -Recurse -Force '$Root'"
if (Get-Command opencode -ErrorAction SilentlyContinue) {
  $svc = & opencode service status 2>&1
  if ("$svc" -match 'http://') {
    Warn "часовой ещё может сидеть в памяти сервиса OpenCode: напиши в канал /stop или перезапусти сервис (opencode service restart), когда закончишь работу в OpenCode."
  }
}
Write-Host ""
Note "не тронуто: Node.js, npm-глобально, OpenCode, ~/.config/opencode, ~/.cache/opencode, реестр, другие репозитории."
Write-Host "Удаление завершено: шагов пройдено $script:N из $Total."
exit 0
