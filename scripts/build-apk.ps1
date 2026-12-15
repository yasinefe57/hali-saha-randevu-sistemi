param(
  [ValidateSet("debug", "release")]
  [string]$BuildType = "debug",
  [string]$AppUrl = ""
)

$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent $PSScriptRoot
$androidDir = Join-Path $repoRoot "apps\android"

if (-not $env:JAVA_HOME) {
  $jdkCandidates = @(
    "$env:LOCALAPPDATA\Android\jdk17\jdk-17.0.21.1+2",
    "C:\Program Files (x86)\Android\openjdk\jdk-17.0.14",
    "C:\Program Files\Android\Android Studio\jbr"
  )
  foreach ($candidate in $jdkCandidates) {
    if (Test-Path (Join-Path $candidate "bin\java.exe")) {
      $env:JAVA_HOME = $candidate
      break
    }
  }
}

if (-not $env:ANDROID_HOME) {
  $sdkCandidate = "$env:LOCALAPPDATA\Android\Sdk"
  if (Test-Path $sdkCandidate) {
    $env:ANDROID_HOME = $sdkCandidate
  }
}

$gradleCmd = $null
$gradlewBat = Join-Path $androidDir "gradlew.bat"
$localGradleBat = "$env:LOCALAPPDATA\Android\gradle-8.9\bin\gradle.bat"

if (Test-Path $gradlewBat) {
  $gradleCmd = $gradlewBat
} elseif (Test-Path $localGradleBat) {
  $gradleCmd = $localGradleBat
} else {
  $gradleInPath = Get-Command gradle -ErrorAction SilentlyContinue
  if ($gradleInPath) {
    $gradleCmd = $gradleInPath.Source
  }
}

if (-not $gradleCmd) {
  throw "Gradle bulunamadi. apps/android/gradlew.bat veya Gradle 8.9 kurulu olmalidir."
}

$task = if ($BuildType -eq "release") { "assembleRelease" } else { "assembleDebug" }
$argsList = @($task, "--no-daemon")
if ($AppUrl -ne "") {
  $argsList += "-PappUrl=$AppUrl"
}

Push-Location $androidDir
try {
  & $gradleCmd @argsList
  if ($LASTEXITCODE -ne 0) {
    exit $LASTEXITCODE
  }
} finally {
  Pop-Location
}

$apkPath = if ($BuildType -eq "release") {
  Join-Path $androidDir "app\build\outputs\apk\release\app-release-unsigned.apk"
} else {
  Join-Path $androidDir "app\build\outputs\apk\debug\app-debug.apk"
}

if (Test-Path $apkPath) {
  Write-Host "APK hazir: $apkPath"
} else {
  Write-Host "Derleme tamamlandi. Cikti klasoru: $(Join-Path $androidDir 'app\build\outputs\apk')"
}
