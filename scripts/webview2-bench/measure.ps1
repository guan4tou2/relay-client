param([Parameter(Mandatory=$true)][string]$Sdk)
# Use a locally extracted Microsoft.Web.WebView2 NuGet package.
$Sdk = (Resolve-Path -LiteralPath $Sdk).Path
$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path "$PSScriptRoot\..\..").Path
$root = Join-Path $env:TEMP ('rc-ui-' + [guid]::NewGuid())
$bin = Join-Path $root 'host'
New-Item -ItemType Directory -Path $bin | Out-Null
Write-Output "Test folder $root"
Copy-Item "$Sdk\lib\net462\Microsoft.Web.WebView2.Core.dll","$Sdk\lib\net462\Microsoft.Web.WebView2.WinForms.dll","$Sdk\runtimes\win-x64\native\WebView2Loader.dll" -Destination $bin
Copy-Item -LiteralPath "$repo\renderer" -Destination "$bin\ui" -Recurse
Copy-Item -LiteralPath "$PSScriptRoot\sample.js" -Destination "$bin\ui"
$html = "$bin\ui\index.html"
[IO.File]::WriteAllText($html,[IO.File]::ReadAllText($html).Replace('</head>','<script src="sample.js"></script></head>'))
Copy-Item -LiteralPath "$PSScriptRoot\electron.cjs" -Destination $bin
& "$env:windir\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:winexe /platform:x64 "/out:$bin\Host.exe" "/reference:$bin\Microsoft.Web.WebView2.Core.dll" "/reference:$bin\Microsoft.Web.WebView2.WinForms.dll" "$PSScriptRoot\Host.cs"
if ($LASTEXITCODE) { throw 'WebView2 build failed' }
$bytes = (Get-ChildItem $bin -File -Recurse -Exclude 'electron.cjs' | Measure-Object Length -Sum).Sum
Write-Output "UI host bytes $bytes"
$results = foreach ($kind in @('WebView2','Electron','Electron','WebView2')) {
    $env:RC_PROFILE = Join-Path $root ([guid]::NewGuid().ToString())
    $exe = "$bin\Host.exe"
    $opts = @{}
    if ($kind -eq 'Electron') {
        $exe = "$repo\node_modules\electron\dist\electron.exe"
        $opts.ArgumentList = '"' + $bin + '\electron.cjs"'
    }
    $p = Start-Process -FilePath $exe @opts -WindowStyle Hidden -PassThru -RedirectStandardError "$env:RC_PROFILE.err"
    if (!$p.WaitForExit(50000) -or $p.ExitCode) {
        Get-Content "$env:RC_PROFILE.err" -Tail 5
        throw "$kind did not finish ($($p.ExitCode))"
    }
    $samples = @(Import-Csv "$env:RC_PROFILE.csv" -Header t,cpu,private,count)
    if ($samples.Count -ne 8) { throw "$kind missing measurements" }
    $a = $samples[0]
    $b = $samples[-1]
    [pscustomobject]@{
        Host = $kind
        Processes = $b.count
        PrivateMiB = [math]::Round(($samples | Measure-Object private -Average).Average/1MB,2)
        CPUpercent = [math]::Round(0.01*([double]$b.cpu-[double]$a.cpu)/([double]$b.t-[double]$a.t)/[Environment]::ProcessorCount,3)
    }
}
$results | Export-Csv "$root\results.csv" -NoTypeInformation
$results
