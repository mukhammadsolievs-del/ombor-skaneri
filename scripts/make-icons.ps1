# Ilova ikonkalarini chizadi (PNG): Sotuv (yashil, savat) va Skaner (to'q, shtrix-kod).
# Ishga tushirish: powershell -ExecutionPolicy Bypass -File scripts\make-icons.ps1
Add-Type -AssemblyName System.Drawing
$out = Join-Path $PSScriptRoot "..\public\icons"
New-Item -ItemType Directory -Force $out | Out-Null

function New-Icon([string]$name, [int]$size, [string]$bg, [scriptblock]$draw) {
  $bmp = New-Object System.Drawing.Bitmap $size, $size
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.Clear([System.Drawing.ColorTranslator]::FromHtml($bg))
  # 24 birlikli to'r (SVG ikonkalaridagi kabi), chetlarda "maskable" uchun bo'sh joy qoladi
  $s = $size / 24.0
  & $draw $g $s
  $g.Dispose()
  $bmp.Save((Join-Path $out "$name-$size.png"), [System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose()
}
function Pen([string]$c, [double]$w) {
  $p = New-Object System.Drawing.Pen ([System.Drawing.ColorTranslator]::FromHtml($c)), ([single]$w)
  $p.StartCap = [System.Drawing.Drawing2D.LineCap]::Round; $p.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
  $p.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
  return $p
}
function L($g, $p, $s, $pts) { $arr = for ($i = 0; $i -lt $pts.Count; $i += 2) { New-Object System.Drawing.PointF ([single]($pts[$i] * $s)), ([single]($pts[$i + 1] * $s)) }; $g.DrawLines($p, [System.Drawing.PointF[]]$arr) }

$sotuv = {
  param($g, $s)
  $p = Pen "#ffffff" (1.5 * $s)
  L $g $p $s @(5, 6.5, 7, 6.5, 8.8, 14.5, 17, 14.5, 19, 9, 7.6, 9)
  $b = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::White)
  foreach ($cx in 10, 16) { $g.FillEllipse($b, [single](($cx - 1.3) * $s), [single]((17.6 - 1.3) * $s), [single](2.6 * $s), [single](2.6 * $s)) }
}
$skaner = {
  param($g, $s)
  $p = Pen "#ffffff" (1.4 * $s)
  L $g $p $s @(5, 8.5, 5, 5, 8.5, 5);   L $g $p $s @(19, 8.5, 19, 5, 15.5, 5)
  L $g $p $s @(5, 15.5, 5, 19, 8.5, 19); L $g $p $s @(19, 15.5, 19, 19, 15.5, 19)
  $bar = Pen "#ffffff" (1.1 * $s)
  foreach ($x in 8.5, 10.5, 12.2, 14, 15.5) { L $g $bar $s @($x, 8.5, $x, 15.5) }
  $laser = Pen "#ff3b30" (0.9 * $s)
  L $g $laser $s @(6.5, 12, 17.5, 12)
}
foreach ($sz in 180, 192, 512) {
  New-Icon "sotuv" $sz "#1d7a46" $sotuv
  New-Icon "skaner" $sz "#1d2a33" $skaner
}
Get-ChildItem $out | Select-Object Name, Length
