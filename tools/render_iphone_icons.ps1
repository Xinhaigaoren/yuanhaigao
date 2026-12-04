param([Parameter(Mandatory=$true)][string]$Source, [Parameter(Mandatory=$true)][string]$Destination)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName PresentationCore
Add-Type -AssemblyName WindowsBase
[xml]$vector = Get-Content -LiteralPath $Source -Raw -Encoding utf8
$ns = 'http://schemas.android.com/apk/res/android'
New-Item -ItemType Directory -Path $Destination -Force | Out-Null
foreach ($size in @(180,192,512)) {
    $visual = New-Object Windows.Media.DrawingVisual
    $drawing = $visual.RenderOpen()
    $drawing.PushTransform((New-Object Windows.Media.ScaleTransform ($size/108.0),($size/108.0)))
    $background = [Windows.Media.BrushConverter]::new().ConvertFromString('#B02930')
    $drawing.DrawRectangle($background,$null,[Windows.Rect]::new(0,0,108,108))
    foreach ($node in $vector.vector.path) {
        $brush = [Windows.Media.BrushConverter]::new().ConvertFromString($node.GetAttribute('fillColor',$ns))
        $geometry = [Windows.Media.Geometry]::Parse($node.GetAttribute('pathData',$ns))
        $drawing.DrawGeometry($brush,$null,$geometry)
    }
    $drawing.Pop()
    $drawing.Close()
    $bitmap = [Windows.Media.Imaging.RenderTargetBitmap]::new($size,$size,96,96,[Windows.Media.PixelFormats]::Pbgra32)
    $bitmap.Render($visual)
    $encoder = [Windows.Media.Imaging.PngBitmapEncoder]::new()
    $encoder.Frames.Add([Windows.Media.Imaging.BitmapFrame]::Create($bitmap))
    $stream = [IO.File]::Create((Join-Path $Destination "icon-$size.png"))
    try { $encoder.Save($stream) } finally { $stream.Dispose() }
}
