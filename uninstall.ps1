#Requires -Version 5.1
[CmdletBinding(SupportsShouldProcess = $true)][OutputType()]
param(
  [switch]$KeepLogs
)

$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}

$Root = $PSScriptRoot
$env:NODE_OPTIONS = if ($env:NODE_OPTIONS) { $env:NODE_OPTIONS + ' --use-system-ca' } else { '--use-system-ca' }

$Local = $env:LOCALAPPDATA
$Roaming = $env:APPDATA
$Tmp = $env:TEMP
$DataDir = Join-Path $Local 'express-watch'
$State = Join-Path $DataDir 'state.json'
$Store = Join-Path $Roaming 'express-cli-nodejs'
$CliDist = Join-Path $Root 'tools\express-cli\dist\index.js'
$Conf = Join-Path $Root 'opencode.json'
$ConfBak = $Conf + '.bak'
$Total = 6
$script:N = 0

function Step([string]$m) { $script:N++; Write-Host ("[{0}/{1}] {2}" -f $script:N, $Total, $m) }
function Ok([string]$m) { Write-Host ("      {0} OK" -f $m) }
function Note([string]$m) { Write-Host ("      {0}" -f $m) }
function Warn([string]$m) { Write-Host ("      ВНИМАНИЕ: {0}" -f $m) -ForegroundColor Yellow }
function Fail([string]$m) { Write-Host ("ОШИБКА: {0}" -f $m) -ForegroundColor Red; exit 1 }

function Invoke-Soft([string]$exe, [string[]]$arguments) {
  $prev = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try { $out = & $exe @arguments 2>&1 } catch { $out = [string]$_ }
  $code = $LASTEXITCODE
  $ErrorActionPreference = $prev
  return @{ code = $code; text = (($out | ForEach-Object { [string]$_ }) -join "`n") }
}

# Удаляем только то, что лежит внутри разрешённого корня: кривые APPDATA/TEMP
# не должны превратиться в Remove-Item по текущему каталогу.
function Remove-Target([string]$path, [string]$label, [string]$under) {
  if (-not (Test-Path $path)) { Note "$label — не найдено, пропускаем"; return }
  if (-not [IO.Path]::IsPathRooted($path) -or -not [IO.Path]::IsPathRooted($under) -or
      -not $path.StartsWith($under, [StringComparison]::OrdinalIgnoreCase)) {
    Warn "$label — путь $path вне $under, не удаляем"
    return
  }
  if ($PSCmdlet.ShouldProcess($path, 'удалить')) {
    Remove-Item -Recurse -Force $path
    Ok "$label удалено: $path"
  }
}

Write-Host "Удаление eXpressBot (часовой OpenCode)"
Write-Host "Трогаем только файлы этого проекта: Node, OpenCode и ~/.config/opencode не трогаем."
if ($WhatIfPreference) { Write-Host "Режим -WhatIf: только показываем, ничего не меняем." }
if (-not $Local -or -not [IO.Path]::IsPathRooted($Local)) { Fail "LOCALAPPDATA пуста или не абсолютный путь — не знаю, где каталог данных" }
if (-not $Roaming -or -not [IO.Path]::IsPathRooted($Roaming)) { Fail "APPDATA пуста или не абсолютный путь — не знаю, где настройки клиента" }
if (-not $Tmp -or -not [IO.Path]::IsPathRooted($Tmp)) { Fail "TEMP пуста или не абсолютный путь — не знаю, где искать QR-страницы" }

Step "Снимаем часового с дежурства"
if (-not (Test-Path $State)) { Note "состояния нет ($State) — нечего снимать" }
elseif ($PSCmdlet.ShouldProcess($State, 'снять с дежурства')) {
  $r = Invoke-Soft 'node' @((Join-Path $Root 'scripts\pause-watch.mjs'), $State)
  if ($r.code -ne 0) { Warn "не удалось: $($r.text)" } else { Ok "файл состояния помечен паузой ($($r.text))" }
  Note "пометка действует до следующей перезагрузки плагина: работающий в памяти часовой продолжит отвечать"
}

Step "Отзываем локальную сессию eXpress"
if (-not (Test-Path $CliDist)) { Note "клиент не собран — нечего отзывать" }
elseif ($PSCmdlet.ShouldProcess($CliDist, 'отзывать сессию (auth logout)')) {
  $r = Invoke-Soft 'node' @($CliDist, 'auth', 'logout')
  if ($r.code -eq 0) { Ok "сессия отозвана" } else { Warn "auth logout не прошёл (не критично): $($r.text)" }
}

Step "Удаляем каталог данных часового"
if ($KeepLogs) {
  Remove-Target (Join-Path $DataDir 'state.json') 'состояние' $DataDir
  Remove-Target (Join-Path $DataDir 'watch.lock') 'замок' $DataDir
  Note "журнал оставлен (-KeepLogs): $DataDir"
}
else {
  Remove-Target $DataDir 'каталог данных' $Local
}

Step "Удаляем конфигурацию и токен клиента eXpress"
Remove-Target $Store 'стор клиента' $Roaming
$qr = @(Get-ChildItem $Tmp -Filter 'express-qr-*.html' -ErrorAction SilentlyContinue)
if ($qr.Count -eq 0) { Note "временных QR-страниц нет" }
elseif ($PSCmdlet.ShouldProcess("$($qr.Count) файл(ов) express-qr-*.html в $Tmp", 'удалить')) {
  $qr | Remove-Item -Force -ErrorAction SilentlyContinue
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
if ((Test-Path $DataDir) -and -not $KeepLogs -and -not $WhatIfPreference) {
  Warn "часовой работает в памяти сервиса OpenCode и уже пересоздал $DataDir. Перезапусти сервис (opencode service restart) и удали каталог, если он останется."
}
Note "папка проекта не удалена (в ней твои изменения): $Root"
Note "удали её, когда закончишь: Remove-Item -Recurse -Force '$Root'"
if (Get-Command opencode -ErrorAction SilentlyContinue) {
  $svc = Invoke-Soft 'opencode' @('service', 'status')
  if ($svc.text -match 'http://') {
    Warn "часовой ещё может сидеть в памяти сервиса OpenCode: напиши в канал /stop или перезапусти сервис (opencode service restart), когда закончишь работу в OpenCode."
  }
}
Write-Host ""
Note "не тронуто: Node.js, npm-глобально, OpenCode, ~/.config/opencode, ~/.cache/opencode, реестр, другие репозитории."
Write-Host "Удаление завершено: шагов пройдено $script:N из $Total."
exit 0
