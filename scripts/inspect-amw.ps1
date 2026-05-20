# Inspect an AMOS .amw file - dump all sections and tally object types.
# Usage: powershell -NoProfile -File .\inspect-amw.ps1 -Path 'C:\...\模型.amw'

param(
    [Parameter(Mandatory = $true)]
    [string]$Path
)

$ErrorActionPreference = 'Stop'

$bytes = [System.IO.File]::ReadAllBytes($Path)
$text = [System.Text.Encoding]::Unicode.GetString($bytes)
if ($text.StartsWith([char]0xFEFF)) {
    $text = $text.Substring(1)
}
$lines = $text -split "`r`n"

Write-Host ("Lines: {0}" -f $lines.Length)

# Tag every line that starts with !@!
Write-Host "Section markers:"
for ($i = 0; $i -lt $lines.Length; $i++) {
    if ($lines[$i].StartsWith('!@!')) {
        Write-Host ("  L{0,5}: {1}" -f ($i + 1), $lines[$i])
    } elseif ($lines[$i] -eq 'endpr' -or $lines[$i] -eq 'EndDollar') {
        Write-Host ("  L{0,5}: {1}" -f ($i + 1), $lines[$i])
    }
}

# Find !@!at schema
$schema = @()
$atIdx = -1
for ($i = 0; $i -lt $lines.Length; $i++) {
    if ($lines[$i] -eq '!@!at') {
        $atIdx = $i
        break
    }
}
if ($atIdx -ge 0) {
    $count = [int]$lines[$atIdx + 1]
    Write-Host ("`nSchema fields ({0}):" -f $count)
    for ($i = 0; $i -lt $count; $i++) {
        $row = $lines[$atIdx + 2 + $i]
        $schema += $row
        Write-Host ("  {0,2}: {1}" -f $i, $row)
    }
}

# Find !@!ob and parse
$obIdx = -1
for ($i = 0; $i -lt $lines.Length; $i++) {
    if ($lines[$i] -eq '!@!ob') {
        $obIdx = $i
        break
    }
}
if ($obIdx -ge 0 -and $schema.Count -gt 0) {
    $objCount = [int]$lines[$obIdx + 1]
    $fieldCount = $schema.Count
    Write-Host ("`nObject count: {0}; fields per object: {1}" -f $objCount, $fieldCount)
    Write-Host ("Object block starts at L{0}, ends near L{1}" -f ($obIdx + 2 + 1), ($obIdx + 1 + $objCount * $fieldCount))

    # Tally o_type values
    $tally = @{}
    $stylesTally = @{}
    $labelSamples = @{}
    for ($n = 0; $n -lt $objCount; $n++) {
        $base = $obIdx + 2 + ($n * $fieldCount)
        if ($base + $fieldCount - 1 -ge $lines.Length) {
            Write-Host ("Truncated at object {0}" -f $n)
            break
        }
        $oType = $lines[$base + 0]
        $styles = $lines[$base + 22]   # styles field is at schema index 22
        $label = $lines[$base + 21]   # label field is at schema index 21
        if (-not $tally.ContainsKey($oType)) { $tally[$oType] = 0 }
        $tally[$oType] = $tally[$oType] + 1
        $key = "$oType|$styles"
        if (-not $stylesTally.ContainsKey($key)) { $stylesTally[$key] = 0 }
        $stylesTally[$key] = $stylesTally[$key] + 1
        if (-not $labelSamples.ContainsKey($oType)) { $labelSamples[$oType] = @() }
        if ($labelSamples[$oType].Count -lt 6 -and $label -ne '') {
            $labelSamples[$oType] += $label
        }
    }
    Write-Host "`no_type tally:"
    foreach ($k in ($tally.Keys | Sort-Object)) {
        $samples = if ($labelSamples[$k]) { ' samples: ' + ($labelSamples[$k] -join ', ') } else { '' }
        Write-Host ("  o_type={0,-3} count={1,-4}{2}" -f $k, $tally[$k], $samples)
    }
    Write-Host "`no_type|styles tally:"
    foreach ($k in ($stylesTally.Keys | Sort-Object)) {
        Write-Host ("  {0,-12} count={1}" -f $k, $stylesTally[$k])
    }

    # Dump first 3 objects of each type for closer inspection
    Write-Host "`n--- Per-type detailed samples ---"
    $perTypeCount = @{}
    for ($n = 0; $n -lt $objCount; $n++) {
        $base = $obIdx + 2 + ($n * $fieldCount)
        $oType = $lines[$base + 0]
        if (-not $perTypeCount.ContainsKey($oType)) { $perTypeCount[$oType] = 0 }
        if ($perTypeCount[$oType] -ge 3) { continue }
        $perTypeCount[$oType] = $perTypeCount[$oType] + 1
        Write-Host ("`n>>> Object #{0} (o_type={1}) at L{2}:" -f $n, $oType, ($base + 1))
        for ($f = 0; $f -lt $fieldCount; $f++) {
            $name = ($schema[$f] -split ',')[0]
            $val = $lines[$base + $f]
            Write-Host ("    {0,-22} = {1}" -f $name, $val)
        }
    }
}
