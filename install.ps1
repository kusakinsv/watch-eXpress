#Requires -Version 5.1
[CmdletBinding()][OutputType()]
param(
  [switch]$Check,
  [switch]$SkipQr
)

$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}

$Root = $PSScriptRoot
$Total = 13
$script:N = 0

$PluginDir = Join-Path $Root '.opencode\plugins\express-watch'
$DataDir = Join-Path $env:LOCALAPPDATA 'express-watch'
$WatchLog = Join-Path $DataDir 'watch.log'
$StateFile = Join-Path $DataDir 'state.json'
$CliDist = Join-Path $Root 'tools\express-cli\dist\index.js'

function Clear-QrPages {
  @(Get-ChildItem $env:TEMP -Filter 'express-qr-*.html' -ErrorAction SilentlyContinue) | ForEach-Object {
    try { Remove-Item $_.FullName -Force } catch {}
  }
}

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
elseif ($Check) { Warn "нет файла .opencode\plugins\express-watch\index.ts — часовой не сможет работать" }
else { Fail "нет файла плагина часового: .opencode\plugins\express-watch\index.ts — склонируйте репозиторий заново" }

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

Step "Входим в eXpress по QR"
# 'Not authenticated' тоже содержит 'Authenticated' — сравнение чувствительное к регистру и с начала строки.
$auth = Invoke-ToolText 'node' @($CliDist, 'auth', 'status')
$haveToken = ($auth.code -eq 0 -and $auth.text -cmatch '(?m)^Authenticated')
if ($Check) {
  if ($haveToken) { Ok "сессия eXpress активна" } else { Warn "нет активной сессии — обычный запуск install.cmd предложит отсканировать QR" }
}
elseif ($SkipQr) { Note "пропущено (-SkipQr)" }
elseif ($haveToken) { Ok "сессия eXpress активна" }
elseif (-not (Test-Path $CliDist)) { Fail "нет собранного клиента ($CliDist) — нечем выполнять вход" }
else {
  $qrLog = Join-Path $env:TEMP 'ew-install-qr.log'
  $qrErr = Join-Path $env:TEMP 'ew-install-qr-err.log'
  $qr = Start-Process node -ArgumentList "`"$CliDist`" auth qr" -NoNewWindow -PassThru `
        -RedirectStandardOutput $qrLog -RedirectStandardError $qrErr
  Note "ждём ссылку со страницей QR…"
  $page = $null
  for ($i = 0; $i -lt 30 -and -not $page; $i++) {
    Start-Sleep -Seconds 2
    if (Test-Path $qrLog) {
      $m = [regex]::Match((Get-Content $qrLog -Raw -ErrorAction SilentlyContinue), 'file:///\S+\.html')
      if ($m.Success) { $page = $m.Value }
    }
    if ($qr.HasExited -and -not $page) { break }
  }
  if (-not $page) {
    try { if (-not $qr.HasExited) { $qr.Kill() } } catch {}
    Clear-QrPages
    Fail "страница с QR не появилась (возможно, антивирус/прокси). Журнал: $qrLog"
  }
  Note "открываем $page — отсканируйте QR приложением eXpress на телефоне"
  try { Start-Process $page } catch { Warn "не удалось открыть браузер сами: $page" }
  $ok = $false
  for ($i = 0; $i -lt 60; $i++) {
    Start-Sleep -Seconds 5
    $chk = Invoke-ToolText 'node' @($CliDist, 'auth', 'status')
    if ($chk.code -eq 0 -and $chk.text -cmatch '(?m)^Authenticated') { $ok = $true; break }
  }
  try { if (-not $qr.HasExited) { $qr.Kill() } } catch {}
  if (-not $ok) {
    Clear-QrPages   # убитый процесс не дойдёт до closeQrPage — страница с токеном осталась бы в TEMP
    Fail "скан не получен за 5 минут — запусти install.cmd ещё раз (токен не потерян)"
  }
  Ok "сессия eXpress получена"
}

Step "Создаём канал часового"
if ($SkipQr) {
  Note "пропущено (-SkipQr) — канал создастся обычным запуском или сам часовой после входа"
}
elseif ($Check) {
  $chId = $null
  if (Test-Path $StateFile) { try { $chId = (Get-Content $StateFile -Raw | ConvertFrom-Json).watchChatId } catch {} }
  if ($chId) { Ok "канал есть (id $chId)" } else { Warn "канала ещё нет — обычный запуск создаст его сразу после QR" }
}
else {
  $res = Invoke-ToolText 'node' @((Join-Path $Root 'scripts\ensure-watch-channel.mjs'), 'ensure')
  $jsonLine = (($res.text -split "`r?`n") | Where-Object { $_ -match '^\s*\{' } | Select-Object -Last 1)
  $chan = $null
  if ($jsonLine) { try { $chan = $jsonLine | ConvertFrom-Json } catch {} }
  if ($res.code -ne 0 -or -not $chan -or -not $chan.id) { Fail "не удалось создать канал часового: $($res.text)" }
  $script:ChanCreated = ($chan.created -eq $true)
  $script:ChanName = "$($chan.name)"
  if ($script:ChanCreated) { Ok "создан канал: $($chan.name) (id $($chan.id))" } else { Ok "канал уже был (id $($chan.id))" }
}

Step "Проверяем мост и поднимаем сервис OpenCode"
if ($SkipQr) {
  Note "пропущено (-SkipQr)"
}
else {
  $mcp = Invoke-Tool 'node' @((Join-Path $Root 'scripts\mcp-smoke.mjs')) $null
  $wsm = Invoke-Tool 'node' @((Join-Path $Root 'scripts\watch-smoke.mjs')) $null
  if ($mcp -ne 0 -and $Check) { Warn "mcp-smoke не прошёл" }
  elseif ($mcp -ne 0) { Fail "mcp-smoke не прошёл — нет токена или профиля. Запусти install.cmd без -SkipQr" }
  elseif ($wsm -ne 0 -and $Check) { Warn "watch-smoke не прошёл" }
  elseif ($wsm -ne 0) { Fail "watch-smoke не прошёл — канал часового недоступен (токен/права?)" }
  else { Ok "mcp-smoke и watch-smoke прошли" }

  $svc = Invoke-ToolText 'opencode' @('service', 'status')
  if ($svc.code -ne 0 -or $svc.text -notmatch 'http://') {
    if ($Check) { Warn "сервис OpenCode не поднят" }
    else {
      $c = Invoke-Tool 'opencode' @('service', 'start') $null
      if ($c -ne 0) { Fail "не удалось поднять сервис OpenCode: $($svc.text)" }
      Ok "сервис OpenCode поднят"
    }
  }
  else { Ok "сервис OpenCode уже работает" }

  if (-not $Check) {
    $watchLog = Join-Path $DataDir 'watch.log'
    $lockFile = Join-Path $DataDir 'watch.lock'
    $before = 0
    if (Test-Path $watchLog) { $before = (Get-Item $watchLog).Length }
    Note "регистрируем проект в сервисе (одна короткая архивная сессия, ждём до 3 минут)…"
    $job = Start-Job -WorkingLocation $Root -ArgumentList $Root -ScriptBlock {
      param($root)
      Set-Location $root
      & opencode run --archived --auto 'ok' 2>&1 | Out-Null
    }
    if (-not (Wait-Job $job -Timeout 180)) {
      Warn "архивная сессия не завершилась за 3 минуты — проверь, что в OpenCode настроен провайдер модели; продолжаем без неё"
      try { Stop-Job $job } catch {}
    }
    try { Receive-Job $job -ErrorAction SilentlyContinue | Out-Null } catch {}
    try { Remove-Job $job -Force -ErrorAction SilentlyContinue } catch {}
    $attached = $false
    for ($i = 0; $i -lt 36 -and -not $attached; $i++) {
      Start-Sleep -Seconds 5
      if (Test-Path $StateFile) {
        try {
          $stj = Get-Content $StateFile -Raw | ConvertFrom-Json
          if ($stj.watchChatId -and (Test-Path $lockFile) -and ((Get-Date) - (Get-Item $lockFile).LastWriteTime).TotalSeconds -lt 150) { $attached = $true }
        } catch {}
      }
      if ((Test-Path $watchLog) -and (Get-Item $watchLog).Length -gt $before) {
        $tail = (Get-Content $watchLog -Tail 20 -ErrorAction SilentlyContinue) -join "`n"
        if ($tail -match 'lock acquired|baseline recorded|часовой активен|часовой вернулся') { $attached = $true }
      }
    }
    if ($attached) {
      Ok "часовой подключился к каналу — можно слать команды"
      if ($script:ChanCreated) {
        $g = Invoke-Tool 'node' @((Join-Path $Root 'scripts\ensure-watch-channel.mjs'), 'greet') $null
        if ($g -eq 0) { Ok "в канале приветствие" } else { Warn "приветствие не ушло, не критично — повтор: node scripts\ensure-watch-channel.mjs greet" }
      }
    }
    else {
      Warn "канал готов, но часовой к нему не подключился за 3 минуты — выполните «opencode service restart»; канал уже в списке, команды до подключения накопятся"
    }
  }
}

Step "Готово"
if (Test-Path $StateFile) {
  try {
    $st = Get-Content $StateFile -Raw | ConvertFrom-Json
    if ($st.watchChatId) {
      $name = if ($script:ChanName) { $script:ChanName } else { "OpenCode Watch $([System.Net.Dns]::GetHostName())" }
      Note "канал: $name (id $($st.watchChatId)) — пиши команды в него"
    }
    if ($st.paused -eq $true) { Warn "часовой на паузе — напиши в канал /start" }
  } catch {}
}
Note "журнал часового: $watchLog"
Note "диагностика: powershell -File install.ps1 -Check   и   node scripts\watch-smoke.mjs"
Note "управление с телефона: /stop — пауза, /start — возобновить"
Note "если вход пропадёт (смена пароля, отзыв сессий): powershell -File install.ps1 — он предложит отсканировать QR"
Write-Host "Установка завершена: шагов пройдено $script:N из $Total."
exit 0
