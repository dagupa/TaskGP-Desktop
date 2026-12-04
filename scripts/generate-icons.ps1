param(
  [string]$Source = (Join-Path $PSScriptRoot "..\..\icono\icono.jpg"),
  [string]$OutDir = (Join-Path $PSScriptRoot "..\src\icons")
)

Add-Type -AssemblyName System.Drawing
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null

$srcImg = [System.Drawing.Image]::FromFile((Resolve-Path $Source))
$cropSize = [Math]::Min($srcImg.Width, $srcImg.Height)
$cropX = [int](($srcImg.Width - $cropSize) / 2)
$cropY = [int](($srcImg.Height - $cropSize) / 2)
$srcRect = New-Object System.Drawing.Rectangle($cropX, $cropY, $cropSize, $cropSize)

function Save-Icon {
  param([int]$Size, [string]$FileName, [bool]$Maskable)
  $bmp = New-Object System.Drawing.Bitmap($Size, $Size)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
  if ($Maskable) {
    $bg = [System.Drawing.ColorTranslator]::FromHtml("#265396")
    $g.Clear($bg)
    $pad = [int]($Size * 0.12)
    $destRect = New-Object System.Drawing.Rectangle($pad, $pad, ($Size - 2 * $pad), ($Size - 2 * $pad))
  } else {
    $g.Clear([System.Drawing.Color]::Transparent)
    $destRect = New-Object System.Drawing.Rectangle(0, 0, $Size, $Size)
  }
  $g.DrawImage($srcImg, $destRect, $srcRect, [System.Drawing.GraphicsUnit]::Pixel)
  $outPath = Join-Path $OutDir $FileName
  $bmp.Save($outPath, [System.Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose()
  $bmp.Dispose()
  Write-Output "Generated $outPath"
}

Save-Icon -Size 192 -FileName "icon-192.png" -Maskable $false
Save-Icon -Size 512 -FileName "icon-512.png" -Maskable $false
Save-Icon -Size 192 -FileName "icon-192-maskable.png" -Maskable $true
Save-Icon -Size 512 -FileName "icon-512-maskable.png" -Maskable $true

$srcImg.Dispose()
