param([string]$File, [string]$Out)
$ErrorActionPreference = "Stop"
New-Item -ItemType Directory -Force -Path $Out | Out-Null
$app = New-Object -ComObject PowerPoint.Application
$pres = $app.Presentations.Open($File, $true, $false, $false)
$i = 1
foreach ($slide in $pres.Slides) {
  $p = Join-Path $Out ("slide-{0:d2}.png" -f $i)
  $slide.Export($p, "PNG", 1600, 900)
  $i++
}
$pres.Close()
$app.Quit()
[System.Runtime.InteropServices.Marshal]::ReleaseComObject($app) | Out-Null
Write-Output "exported $($i-1)"
