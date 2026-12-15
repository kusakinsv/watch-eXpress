#Requires -Version 5.1
[CmdletBinding()][OutputType()]
param(
  [switch]$Check,
  [switch]$SkipQr
)

$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}

$Root = $PSScriptRoot
$Total = 8
$script:N = 0

$PluginDir = Join-Path $Root '.opencode\plugins\express-watch'
$DataDir = Join-Path $env:LOCALAPPDATA 'express-watch'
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
Ok "PowerShell $($PSVersionTable.PSVersion)"

Step "Проверяем Node.js"
try { $nodeVer = ((& node -v) 2>&1 | Select-Object -First 1) } catch { $nodeVer = $null }
if (-not $nodeVer -or "$nodeVer" -notmatch '^v\d+') {
  Fail "Node.js не найден. Скачайте LTS с https://nodejs.org/ru , установите, затем снова запустите install.cmd"
}
if ([int](("$nodeVer" -replace '^v', '') -split '\.')[0] -lt 22) {
  Fail "Node.js $nodeVer слишком старый — нужен 22 или новее: https://nodejs.org/ru"
}
Ok "Node.js $nodeVer"

Step "Проверяем OpenCode"
try { $ocVer = ((& opencode --version) 2>&1 | Select-Object -First 1) } catch { $ocVer = $null }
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
$storeOk = $false; $storeBroken = $false
if (Test-Path $store) {
  try {
    $cfg = Get-Content $store -Raw | ConvertFrom-Json
    if ($cfg.config.ets_host) { $storeOk = $true }
  } catch { $storeBroken = $true }
}
if ($storeOk) { Ok "уже есть: $store" }
elseif ($Check) { Warn "нет готовой конфигурации ($store) — обычный запуск install.cmd создаст её" }
else {
  if ($storeBroken) {
    Move-Item $store "$store.broken" -Force
    Warn "старый файл был испорчен — сохранён как $store.broken"
  }
  New-Item -ItemType Directory -Force -Path (Split-Path $store) | Out-Null
  $body = [ordered]@{ config = [ordered]@{
      host = 'express.ibs.ru'; ets_host = 'ru.public.express'
      web_origin = 'https://express.ibs.ru'; qr_register_ets = $true } }
  [IO.File]::WriteAllText($store, ($body | ConvertTo-Json), (New-Object System.Text.UTF8Encoding($false)))
  Ok "создана: $store"
}

Step "Проверяем путь к клиенту в opencode.json"
$patch = Invoke-ToolText 'node' (@((Join-Path $Root 'scripts\set-mcp-path.mjs'), $Root) + $(if ($Check) { @('--check') } else { @() }))
if ($patch.code -ne 0) { Fail "opencode.json: $($patch.text)" }
if ($Check) {
  if ($patch.text -match '"needChange":\s*true') { Warn "путь MCP указывает не сюда — обычный запуск исправит: $($patch.text)" }
  else { Ok "путь верный" }
}
else { Ok $patch.text }

Step "Переносим состояние часового в каталог данных"
if ($Check) {
  if (Test-Path (Join-Path $DataDir 'state.json')) { Ok "каталог данных: $DataDir" }
  else { Warn "состояние ещё в каталоге плагина — обычный запуск перенесёт его в $DataDir" }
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

if ($SkipQr) { Note "вход по QR и подъём сервиса пропущены (-SkipQr)" }
else { Warn "вход по QR и подъём сервиса подключаются следующей задачей — сейчас установка проверочная" }
Write-Host "Готово: проверок пройдено $script:N из $Total."
exit 0
