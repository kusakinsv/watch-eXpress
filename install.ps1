#Requires -Version 5.1
[CmdletBinding()][OutputType()]
param(
  [switch]$Check
)

$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}

$Root = $PSScriptRoot
$Total = 10
$script:N = 0

$PluginDir = Join-Path $Root '.opencode\plugins\express-watch'
$DataDir = Join-Path $env:LOCALAPPDATA 'express-watch'
$WatchLog = Join-Path $DataDir 'watch.log'
$StateFile = Join-Path $DataDir 'state.json'
$CliDist = Join-Path $Root 'tools\express-cli\dist\index.js'

function Step([string]$m) { $script:N++; Write-Host ("[{0}/{1}] {2}" -f $script:N, $Total, $m) }
function Ok([string]$m) { Write-Host ("      {0} OK" -f $m) }
function Note([string]$m) { Write-Host ("      {0}" -f $m) }
function Warn([string]$m) { Write-Host ("      ВНИМАНИЕ: {0}" -f $m) -ForegroundColor Yellow }
function Fail([string]$m) { Write-Host ("ОШИБКА: {0}" -f $m) -ForegroundColor Red; exit 1 }

function Invoke-Tool([string]$exe, [string[]]$arguments, [string]$log) {
  $prev = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    if ($log) { & $exe @arguments 2>&1 | Out-File -FilePath $log -Encoding utf8 }
    else { & $exe @arguments 2>&1 | Out-Null }
  } catch {
    $ErrorActionPreference = $prev
    return -1
  }
  $code = $LASTEXITCODE
  $ErrorActionPreference = $prev
  if ($null -eq $code) { return 0 }
  return $code
}

function Invoke-ToolText([string]$exe, [string[]]$arguments) {
  $prev = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try { $out = & $exe @arguments 2>&1 } catch { $out = [string]$_ }
  $code = $LASTEXITCODE
  $ErrorActionPreference = $prev
  return @{ code = $code; text = (($out | ForEach-Object { [string]$_ }) -join "`n") }
}

Write-Host "Установка eXpressBot (часовой OpenCode)"
if ($Check) { Write-Host "Режим диагностики: ничего не меняем." }

Step "Проверяем систему"
if ($env:OS -ne 'Windows_NT') { Fail "нужен Windows (Linux/macOS пока не поддерживаются)" }
if ($PSVersionTable.PSVersion.Major -lt 5) { Fail "нужен Windows PowerShell 5.1 — запустите install.cmd двойным кликом" }
if (-not $env:LOCALAPPDATA -or -not [IO.Path]::IsPathRooted($env:LOCALAPPDATA)) { Fail "переменная LOCALAPPDATA пуста или не абсолютная — установщик не может определить каталог данных" }
if (-not $env:APPDATA -or -not [IO.Path]::IsPathRooted($env:APPDATA)) { Fail "переменная APPDATA пуста или не абсолютная — установщик не может определить каталог настроек" }
Ok "PowerShell $($PSVersionTable.PSVersion)"

Step "Проверяем Node.js"
$prev = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
$nodeVer = (& node -v) 2>&1 | Select-Object -First 1
$ErrorActionPreference = $prev
if (-not $nodeVer -or "$nodeVer" -notmatch '^v\d+') {
  Fail "Node.js не найден. Скачайте LTS с https://nodejs.org/ru , установите, затем снова запустите install.cmd"
}
if ([int](("$nodeVer" -replace '^v', '') -split '\.')[0] -lt 22) {
  Fail "Node.js $nodeVer слишком старый — нужен 22 или новее: https://nodejs.org/ru"
}
$env:NODE_OPTIONS = if ($env:NODE_OPTIONS) { $env:NODE_OPTIONS + ' --use-system-ca' } else { '--use-system-ca' }
$prev = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
$probe = & node -e "void 0" 2>&1
$probeCode = $LASTEXITCODE
$ErrorActionPreference = $prev
if ($probeCode -ne 0) {
  Fail "Node.js $nodeVer не принимает --use-system-ca (без него корпоративный сертификат не доверенный) — нужен Node 22.24+ или 23.8+, лучше LTS: https://nodejs.org/ru"
}
Ok "Node.js $nodeVer (--use-system-ca поддерживается)"

Step "Проверяем OpenCode"
$prev = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
$ocVer = (& opencode --version) 2>&1 | Select-Object -First 1
$ErrorActionPreference = $prev
if (-not $ocVer) {
  Fail "OpenCode не найден. Установите его по https://opencode.ai/ и настройте провайдера модели, затем снова запустите install.cmd"
}
Ok "$ocVer"

Step "Собираем клиент eXpress (tools\express-cli)"
$npmLog = Join-Path $env:TEMP 'ew-install-npm.log'
if ($Check) {
  if (Test-Path $CliDist) { Ok "клиент собран ($CliDist)" }
  else { Warn "клиент не собран — обычный запуск install.cmd соберёт его" }
}
else {
  Push-Location (Join-Path $Root 'tools\express-cli')
  try {
    $c = Invoke-Tool 'npm' @('install') $npmLog
    if ($c -ne 0) { Fail "npm install не прошёл (часто — корпоративный прокси). Журнал: $npmLog" }
    $c = Invoke-Tool 'npm' @('run', 'build') $npmLog
    if ($c -ne 0) { Fail "npm run build не прошёл. Журнал: $npmLog" }
  }
  finally { Pop-Location }
  if (-not (Test-Path $CliDist)) {
    Fail "сборка не создала tools\express-cli\dist\index.js. Последние строки журнала: $((Get-Content $npmLog -Tail 3 -ErrorAction SilentlyContinue) -join ' | ')"
  }
  Ok "готов (журнал: $npmLog)"
}

Step "Проверяем конфигурацию клиента eXpress"
$store = Join-Path $env:APPDATA 'express-cli-nodejs\Config\config.json'
$storeOk = $false; $storeBroken = $false; $storeIncomplete = $false; $cfg = $null
if (Test-Path $store) {
  try {
    $cfg = Get-Content $store -Raw | ConvertFrom-Json
    if ($cfg.config.ets_host) { $storeOk = $true } else { $storeIncomplete = $true }
  } catch { $storeBroken = $true }
}
if ($storeOk) { Ok "уже есть: $store" }
elseif ($Check) { Warn "нет готовой конфигурации ($store) — обычный запуск install.cmd создаст её" }
else {
  New-Item -ItemType Directory -Force -Path (Split-Path $store) | Out-Null
  if ($storeBroken) {
    Move-Item $store "$store.broken" -Force
    Warn "старый файл был нечитаем — сохранён как $store.broken"
  }
  $body = [ordered]@{ config = [ordered]@{
      host = 'express.ibs.ru'; ets_host = 'ru.public.express'
      web_origin = 'https://express.ibs.ru'; qr_register_ets = $true } }
  if ($storeIncomplete) {
    Copy-Item $store "$store.bak" -Force
    Warn "в конфиге не было ets_host — дописали нужные поля, оригинал сохранён: $store.bak"
    if ($cfg.config) {
      foreach ($p in $cfg.config.PSObject.Properties) {
        if (-not $body.config.Contains($p.Name)) { $body.config[$p.Name] = $p.Value }
      }
    }
    foreach ($p in $cfg.PSObject.Properties) {
      if ($p.Name -ne 'config' -and -not $body.Contains($p.Name)) { $body[$p.Name] = $p.Value }
    }
  }
  [IO.File]::WriteAllText($store, ($body | ConvertTo-Json -Depth 10), (New-Object System.Text.UTF8Encoding($false)))
  if ($storeIncomplete) { Ok "дополнена: $store" } else { Ok "создана: $store" }
}

Step "Проверяем путь к клиенту в opencode.json"
$patch = Invoke-ToolText 'node' (@((Join-Path $Root 'scripts\set-mcp-path.mjs'), $Root) + $(if ($Check) { @('--check') } else { @() }))
if ($patch.code -ne 0) { Fail "opencode.json: $($patch.text)" }
if ($Check) {
  if ($patch.text -match '"needChange":\s*true') { Warn "путь MCP указывает не сюда — обычный запуск исправит: $($patch.text)" }
  else { Ok "путь верный" }
}
else { Ok $patch.text }

Step "Проверяем файлы часового"
$entry = Join-Path $PluginDir 'index.ts'
$off = Join-Path $PluginDir 'index.ts.disabled'
if (-not (Test-Path $entry) -and (Test-Path $off)) {
  if ($Check) { Warn "файл плагина переименован в index.ts.disabled — обычный запуск install.cmd вернёт его" }
  else { Rename-Item $off 'index.ts'; Warn "вернули index.ts.disabled в index.ts (плагин часового был отключён)" }
}
if (Test-Path $entry) { Ok "плагин express-watch на месте" }
elseif ($Check) { Warn "нет файла .opencode\plugins\express-watch\index.ts — фоновый часовой не сможет работать" }
else { Fail "нет файла плагина часового: .opencode\plugins\express-watch\index.ts — склонируйте репозиторий заново" }

Step "Переносим состояние часового в каталог данных"
if ($Check) {
  if (Test-Path $StateFile) { Ok "каталог данных: $DataDir" }
  else { Warn "состояния в каталоге данных ещё нет — это нормально до первого /watch-express" }
}
else {
  $mv = Invoke-ToolText 'node' (@((Join-Path $Root 'scripts\move-watch-state.mjs'), $PluginDir, $DataDir))
  if ($mv.code -ne 0) { Fail "не удалось перенести состояние: $($mv.text)" }
  Ok "каталог данных: $DataDir ($($mv.text))"
}

Step "Прогоняем тесты плагина"
if (-not (Test-Path (Join-Path $Root 'tests\express-watch'))) {
  if ($Check) { Warn "нет каталога tests — прогон пропускаем" } else { Fail "в каталоге нет tests\express-watch — репозиторий склонирован не полностью" }
}
$tlog = Join-Path $env:TEMP 'ew-install-tests.log'
Push-Location $Root
try { $tc = Invoke-Tool 'node' @('--test', 'tests/express-watch/*.test.mjs') $tlog }
finally { Pop-Location }
if ($tc -ne 0) {
  $msg = "тесты плагина не прошли — установка остановлена. Журнал: $tlog"
  if ($Check) { Warn $msg } else { Fail $msg }
}
else { Ok "тесты прошли (журнал: $tlog)" }

Step "Готово"
if (Test-Path $StateFile) {
  try {
    $st = Get-Content $StateFile -Raw | ConvertFrom-Json
    if ($st.watchChatId) { Note "канал часового записан (id $($st.watchChatId)) — /watch-express проверит его живость и заведёт новый, если канал удалён или из него вышли" }
    if ($st.paused -eq $true) { Warn "часовой на паузе — /watch-express в сессии снимет её" }
  } catch {}
}
else { Note "канал появится на первом /watch-express" }
Note "ДЕЖУРСТВО: откройте OpenCode в этой папке и выполните команду /watch-express"
Note "  QR попросит только если сессия eXpress истекла; канал проверит и создаст сам"
Note "журнал часового: $WatchLog"
Note "диагностика: powershell -File install.ps1 -Check   и   node scripts\watch-smoke.mjs"
Note "управление с телефона: /stop — пауза, /start — возобновить"
Write-Host "Установка завершена: шагов пройдено $script:N из $Total."
exit 0
