# Private memory and CPU of running programs, child processes included.
# Example: pwsh native/measure.ps1 -Name mogugiheadless,mogugi-native -Seconds 60
param([Parameter(Mandatory)][string[]]$Name, [int]$Seconds = 30)
$ErrorActionPreference = 'Stop'

function Get-Usage {
    $parents = Get-CimInstance Win32_Process
    # Working set shared with other programs is left out; Task Manager does the same.
    $perf = Get-CimInstance Win32_PerfRawData_PerfProc_Process
    foreach ($n in $Name) {
        $root = @($parents | Where-Object Name -eq "$n.exe" | ForEach-Object ProcessId)
        if (!$root) { throw "$n is not running" }
        $ids = [Collections.Generic.HashSet[uint32]]::new([uint32[]]$root)
        do {
            $before = $ids.Count
            $parents | Where-Object { $ids.Contains($_.ParentProcessId) } | ForEach-Object { [void]$ids.Add($_.ProcessId) }
        } while ($ids.Count -ne $before)
        $own = $perf | Where-Object { $ids.Contains($_.IDProcess) }
        [pscustomobject]@{
            Name      = $n
            Processes = $ids.Count
            Private   = ($own | Measure-Object WorkingSetPrivate -Sum).Sum / 1MB
            Commit    = ($own | Measure-Object PrivateBytes -Sum).Sum / 1MB
            Cpu       = ($own | Measure-Object PercentProcessorTime -Sum).Sum / 1e7
            Time      = [datetime]::UtcNow
        }
    }
}

$first = @(Get-Usage)
Start-Sleep $Seconds
$last = @(Get-Usage)
for ($i = 0; $i -lt $last.Count; $i++) {
    $a = $first[$i]; $b = $last[$i]
    [pscustomobject]@{
        Name            = $b.Name
        Processes       = $b.Processes
        'Private MB'    = [math]::Round($b.Private, 1)
        'Commit MB'     = [math]::Round($b.Commit, 1)
        'CPU % of core' = [math]::Round(($b.Cpu - $a.Cpu) / ($b.Time - $a.Time).TotalSeconds * 100, 1)
    }
}
