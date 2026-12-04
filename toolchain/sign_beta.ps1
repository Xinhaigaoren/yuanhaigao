param(
    [Parameter(Mandatory=$true)][string]$SigningDirectory,
    [Parameter(Mandatory=$true)][string]$OutputApk,
    [switch]$Initialize
)
$ErrorActionPreference = "Stop"
$source = Join-Path (Split-Path -Parent $PSScriptRoot) "android/app/src/main"
$keyDirectory = [System.IO.Path]::GetFullPath($SigningDirectory)
$keyFile = Join-Path $keyDirectory "campus-beta.p12"
$secretFile = Join-Path $keyDirectory "campus-beta.dpapi"
$alias = "yhg-campus-beta"
$envName = "YHG_CAMPUS_SIGN_PASSWORD"
try {
    if (-not (Test-Path -LiteralPath $keyFile)) {
        if (-not $Initialize -or (Test-Path -LiteralPath $secretFile)) {
            throw "Supply the existing signing folder, or use -Initialize with an unused folder for the first release."
        }
        [IO.Directory]::CreateDirectory($keyDirectory) | Out-Null
        $bytes = New-Object byte[] 42
        $random = [Security.Cryptography.RandomNumberGenerator]::Create()
        try { $random.GetBytes($bytes) } finally { $random.Dispose() }
        $pass = [Convert]::ToBase64String($bytes)
        [Array]::Clear($bytes,0,$bytes.Length)
        $secure = ConvertTo-SecureString -String $pass -AsPlainText -Force
        [Environment]::SetEnvironmentVariable($envName, $pass, "Process")
        $pass = $null
        # The password is recoverable only for this Windows user. Store it before generating the key.
        [IO.File]::WriteAllText($secretFile, (ConvertFrom-SecureString $secure))
        & keytool -genkeypair -storetype PKCS12 -keystore $keyFile -storepass:env $envName -keypass:env $envName -alias $alias -keyalg RSA -keysize 3072 -validity 12000 -dname "CN=YuanHaiGao Campus Beta"
        if ($LASTEXITCODE -ne 0) { throw "keytool failed to create the signing key." }
    } else {
        $secure = ConvertTo-SecureString -String ([IO.File]::ReadAllText($secretFile))
        $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
        try {
            [Environment]::SetEnvironmentVariable($envName,[Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr),"Process")
        } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }
    }
    & py -3.12 (Join-Path $PSScriptRoot "build_apk.py") --android $source --out $OutputApk --keystore $keyFile --alias $alias --password-env $envName --min-api 23
    if ($LASTEXITCODE -ne 0) { throw "APK build or verification failed." }
} finally {
    [Environment]::SetEnvironmentVariable($envName,$null,"Process")
    if ($secure) { $secure.Dispose() }
}
