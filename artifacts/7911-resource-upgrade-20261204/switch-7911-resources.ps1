param([switch]$Apply)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$utf8 = [Text.UTF8Encoding]::new($false)
$r = 'C:\srvpro2-trial'
$d = "$r\resource-update-20261204"
$prior = "$r\sea-amazon-20261129-5JeYo7"
$launcher = "$r\run.cmd"
$amazonConfig = "$prior\amazon-runtime.json"
$seaConfig = "$prior\sea-runtime.json"
$windbotDb = "$r\windbot\cards.cdb"
$rock = "$d\before-cutover"
$ports = @(7911,2399,2402,2404)
$node = 'C:\Program Files\nodejs\node.exe'

function Owners {
    $result = [ordered]@{}
    foreach ($port in $ports) {
        $listeners = @(Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue)
        $ids = @($listeners.OwningProcess | Select-Object -Unique)
        if ($ids.Count -gt 1) { throw "Multiple owners on port $port" }
        $result[[string]$port] = if ($ids.Count) { [int]$ids[0] } else { 0 }
    }
    return $result
}
function Idle {
    return @(Get-NetTCPConnection -State Established -LocalPort 7911 -ErrorAction SilentlyContinue).Count -eq 0
}
function Proc([int]$id) {
    Get-CimInstance Win32_Process -Filter "ProcessId=$id"
}
function StopSuite($owners) {
    if ($owners['7911']) {
        $room = Proc $owners['7911']
        $wrapper = Proc $room.ParentProcessId
        if ($wrapper -and $wrapper.Name -eq 'cmd.exe' -and $wrapper.CommandLine -like '*srvpro2-trial*run.cmd*') {
            Stop-Process -Id $wrapper.ProcessId -Force -ErrorAction SilentlyContinue
        }
    }
    foreach ($key in '7911','2402','2404','2399') {
        if ($owners[$key]) { Stop-Process -Id $owners[$key] -Force -ErrorAction SilentlyContinue }
    }
    $until = (Get-Date).AddSeconds(12)
    do {
        if (!(@((Owners).Values | Where-Object { $_ }).Count)) { return }
        Start-Sleep -Milliseconds 300
    } while ((Get-Date) -lt $until)
    throw 'Production listeners did not stop'
}
function StartSuite {
    $result = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{
        CommandLine = ('{0} /d /c "{1}"' -f $env:ComSpec,$launcher)
        CurrentDirectory = $r
    }
    if ($result.ReturnValue -ne 0) { throw "Production start error: $($result.ReturnValue)" }
}
function Ready {
    $deadline = (Get-Date).AddSeconds(60)
    do {
        $state = Owners
        if (@($state.Values | Where-Object { $_ }).Count -eq 4) {
            try {
                $a = Invoke-WebRequest 'http://127.0.0.1:2402/healthz' -UseBasicParsing -TimeoutSec 2
                $s = Invoke-WebRequest 'http://127.0.0.1:2404/healthz' -UseBasicParsing -TimeoutSec 2
                if ($a.Headers['Amazoness-Policy'] -eq 'rescue-mirror-embedded' -and
                    $s.Headers['SeaSeaSea-Policy'] -eq 'model-search-v1' -and
                    $s.Headers['SeaSeaSea-Zero-Net'] -eq 'stop' -and
                    $s.Headers['SeaSeaSea-Chain-Protection'] -eq 'v1') { return $state }
            } catch {}
        }
        Start-Sleep -Milliseconds 350
    } while ((Get-Date) -lt $deadline)
    throw 'Room server or bot health check failed'
}
function Smoke([string]$script, [string]$mode, [string]$name) {
    for ($attempt = 1; $attempt -le 6; $attempt++) {
        $out = "$d\production-$name.json"
        $err = "$d\production-$name.err"
        $child = Start-Process $node -ArgumentList @($script,'7911',$mode,'127.0.0.1','NC') -WorkingDirectory $d -PassThru -NoNewWindow -RedirectStandardOutput $out -RedirectStandardError $err
        if (!$child.WaitForExit(35000)) {
            Stop-Process -Id $child.Id -Force
            throw "Production smoke timed out: $name"
        }
        if ((Get-Item $out).Length) {
            $p = Get-Content $out -Raw -Encoding UTF8 | ConvertFrom-Json
            if ($p.ended -or ($mode -eq 'pool' -and $p.joined)) { return $true }
        }
        if ((Get-Content $err -Raw -Encoding UTF8) -notmatch 'RETRY_SEAT') { throw "Production smoke failed: $name" }
    }
    throw "Production smoke failed to seat: $name"
}

$amazonProofPath = "$d\amazon-isolate-verified.json"
$seaProofPath = "$d\sea-isolation\isolate-metrics.json"
$amazonProof = if (Test-Path $amazonProofPath) { Get-Content $amazonProofPath -Raw -Encoding UTF8 | ConvertFrom-Json }
$seaProof = if (Test-Path $seaProofPath) { Get-Content $seaProofPath -Raw -Encoding UTF8 | ConvertFrom-Json }
$before = Ready
$oldLauncher = [IO.File]::ReadAllText($launcher,$utf8)
$oldSeaHook = "$prior\bundle\ygo-windbot\sea\srvpro-hook.cjs"
$newSeaHook = "$d\sea-bundle\ygo-windbot\sea\srvpro-hook.cjs"
if ([regex]::Matches($oldLauncher,[regex]::Escape($oldSeaHook),'IgnoreCase').Count -ne 1) { throw 'Unexpected production Sea hook' }
if ((Get-FileHash "$r\ygopro\expansions\ygopro-super-pre.ypk").Hash -ne 'C520E1AA2741166AA3A4BDB395CF4DF3672350C59E601DCA9A16CCBD9C61DE32') { throw 'Production preview pack changed during staging' }
if ((Get-FileHash "$d\release-ygopro\expansions\ygopro-super-pre.ypk").Hash -ne '649C69B6C31C786F645AE67F7E460C8FAADC02C519D583155885798E852DB30D') { throw 'Candidate preview pack hash mismatch' }
if ((Get-FileHash "$d\release-ygopro\cards.cdb").Hash -ne '549E2BA224B0E30CB177181D1F4DA9AA84C874D21096352402A1E84D2FFDCE19') { throw 'Candidate base DB hash mismatch' }
$readyForRelease = ($amazonProof.passed -and @($amazonProof.cases).Count -eq 9 -and $seaProof.passes -eq 8 -and $seaProof.fresh -eq 4)
if (!$Apply) {
    [ordered]@{candidateValid=$readyForRelease;amazon=$amazonProof.passed;seaFixed=$seaProof.passes;seaFresh=$seaProof.fresh;idle=(Idle);listeners=$before} | ConvertTo-Json -Compress
    exit 0
}
if (!$readyForRelease) { throw 'Required isolated fixed and fresh duel verification is incomplete' }
if (Test-Path $rock) { throw 'A previous cutover backup already exists' }
if (!(Idle)) { throw '7911 has connected players' }
Start-Sleep -Seconds 2
if (!(Idle)) { throw '7911 has connected players' }
New-Item -Path $rock -ItemType Directory | Out-Null
Copy-Item $launcher,$amazonConfig,$seaConfig,$windbotDb $rock
$amazon = Get-Content $amazonConfig -Raw -Encoding UTF8 | ConvertFrom-Json
$amazon.embeddedRuntime = "$d\amazon-runtime"
$sea = Get-Content $seaConfig -Raw -Encoding UTF8 | ConvertFrom-Json
$sea.data = @("$r\ygopro")
$sea.continuation = "$d\sea-bundle\ygo-windbot\sea\continuation-v1.json"
$changed = $false
try {
    if (!(Idle)) { throw '7911 has connected players' }
    $changed = $true
    StopSuite $before
    Move-Item "$r\ygopro" "$rock\ygopro"
    Move-Item "$d\release-ygopro" "$r\ygopro"
    Copy-Item "$d\amazon-runtime\cards.cdb" $windbotDb -Force
    [IO.File]::WriteAllText($amazonConfig, ($amazon | ConvertTo-Json -Depth 12), $utf8)
    [IO.File]::WriteAllText($seaConfig, ($sea | ConvertTo-Json -Depth 12), $utf8)
    [IO.File]::WriteAllText($launcher, $oldLauncher.Replace($oldSeaHook,$newSeaHook), $utf8)
    StartSuite
    $after = Ready
    $env:NODE_PATH = "$r\node_modules"
    Remove-Item Env:\AMAZON_SMOKE_CASE -ErrorAction SilentlyContinue
    $env:MAGISTUS_SMOKE_DECK = "$d\amazon-host.json"
    $twinsOk = Smoke "$d\twins-production-smoke.cjs" 'pool' 'twins'
    $amazonOk = Smoke "$d\amazon-smoke.cjs" 'named' 'amazon'
    $env:MAGISTUS_SMOKE_DECK = "$d\sea-isolation\host-deck.json"
    $seaOk = Smoke "$d\sea-isolation\fresh-smoke.cjs" 'named' 'sea'
    $report = [ordered]@{passed=$true;previewVersion='30.2';before=$before;after=$after;twins=$twinsOk;amazon=$amazonOk;sea=$seaOk;backup=$rock}
    $encoded = $report | ConvertTo-Json -Depth 6 -Compress
    [IO.File]::WriteAllText("$d\production-cutover.json",$encoded,$utf8)
    $encoded
} catch {
    if ($changed) {
        StopSuite (Owners)
        if (Test-Path "$rock\ygopro") {
            if (Test-Path "$r\ygopro") { Move-Item "$r\ygopro" "$d\release-ygopro" }
            Move-Item "$rock\ygopro" "$r\ygopro"
        }
        Copy-Item "$rock\run.cmd" $launcher -Force
        Copy-Item "$rock\amazon-runtime.json" $amazonConfig -Force
        Copy-Item "$rock\sea-runtime.json" $seaConfig -Force
        Copy-Item "$rock\cards.cdb" $windbotDb -Force
        StartSuite
        $rollback = Ready
        [IO.File]::WriteAllText("$d\production-rollback.json",($rollback | ConvertTo-Json -Compress),$utf8)
    }
    throw
}
