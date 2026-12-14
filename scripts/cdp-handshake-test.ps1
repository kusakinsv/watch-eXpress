$ErrorActionPreference = 'Stop'
$targets = (Invoke-WebRequest -Uri 'http://127.0.0.1:9222/json' -UseBasicParsing).Content | ConvertFrom-Json
$page = $targets | Where-Object { $_.type -eq 'page' } | Select-Object -First 1
$path = ($page.webSocketDebuggerUrl -replace '^ws://127.0.0.1:9222','')
$rand = 1..16 | ForEach-Object { [byte](Get-Random -Maximum 256) }
$key = [Convert]::ToBase64String([byte[]]$rand)
$tcp = New-Object Net.Sockets.TcpClient('127.0.0.1', 9222)
$ns = $tcp.GetStream()
$req = "GET $path HTTP/1.1`r`nHost: 127.0.0.1:9222`r`nUpgrade: websocket`r`nConnection: Upgrade`r`nSec-WebSocket-Key: $key`r`nSec-WebSocket-Version: 13`r`nOrigin: http://127.0.0.1:9222`r`n`r`n"
$bytes = [Text.Encoding]::ASCII.GetBytes($req)
$ns.Write($bytes, 0, $bytes.Length)
$ns.ReadTimeout = 5000
$buf = New-Object byte[] 4096
try { $n = $ns.Read($buf, 0, 4096); [Text.Encoding]::ASCII.GetString($buf, 0, $n) } catch { "READ TIMEOUT: no response" }
$tcp.Close()
