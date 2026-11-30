param(
  [Parameter(Mandatory)]
  [string] $PortableDir,
  [Parameter(Mandatory)]
  [string] $Target
)

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath $PortableDir).Path
$edgeClient = '{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}'
$edgeRegistrations = @(
  "HKLM:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\$edgeClient",
  "HKLM:\SOFTWARE\Microsoft\EdgeUpdate\Clients\$edgeClient",
  "HKCU:\SOFTWARE\Microsoft\EdgeUpdate\Clients\$edgeClient"
)
$hasWebView2 = $edgeRegistrations | Where-Object {
  $version = Get-ItemPropertyValue -LiteralPath $_ -Name pv -ErrorAction SilentlyContinue
  $version -and $version -ne '0.0.0.0'
} | Select-Object -First 1
if (-not $hasWebView2) {
  Write-Host '::warning::WebView2 Runtime is unavailable on this runner. Portable startup requires Windows acceptance testing.'
  return
}

$exe = Join-Path $root 'NetMount.exe'
$childPaths = @(
  (Join-Path $root "binaries\rclone-$Target.exe"),
  (Join-Path $root "binaries\openlist-$Target.exe")
)
$config = Join-Path $root 'data\config.json'
$netmount = Start-Process -FilePath $exe -WorkingDirectory $root -ArgumentList '--service' -WindowStyle Hidden -PassThru
try {
  $deadline = [DateTime]::UtcNow.AddSeconds(90)

  do {
    $netmount.Refresh()
    if ($netmount.HasExited) {
      throw "Portable NetMount quit before starting both sidecars (exit: $($netmount.ExitCode))"
    }
    $children = Get-CimInstance Win32_Process -Filter "ParentProcessId = $($netmount.Id)"
    $ready = 0
    foreach ($path in $childPaths) {
      $child = $children | Where-Object ExecutablePath -EQ $path | Select-Object -First 1
      if ($child -and (Get-NetTCPConnection -OwningProcess $child.ProcessId -State Listen -ErrorAction SilentlyContinue)) {
        $ready++
      }
    }
    if ($ready -eq $childPaths.Count -and (Test-Path -LiteralPath $config -PathType Leaf)) {
      Write-Host 'Portable configuration created and both bundled sidecars are listening.'
      return
    }
    Start-Sleep -Seconds 2
  } while ([DateTime]::UtcNow -lt $deadline)

  throw 'Portable NetMount did not create its configuration and start both sidecars within 90 seconds'
} finally {
  $netmount.Refresh()
  if (-not $netmount.HasExited) {
    $netmount.Kill($true)
    if (-not $netmount.WaitForExit(5000)) {
      throw 'Portable NetMount smoke test process did not exit'
    }
  }
  $netmount.Dispose()
}
