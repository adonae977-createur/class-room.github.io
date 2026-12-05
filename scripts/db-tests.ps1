param(
  [string]$File = 'supabase/tests/security_tests.sql',
  [switch]$Detail
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
$envFile = Join-Path $root '.env.local'
if (-not (Test-Path $envFile)) { throw ".env.local introuvable dans $root" }

function Get-EnvValue([string]$name) {
  $m = Select-String -Path $envFile -Pattern "^$name=(.+)$" | Select-Object -First 1
  if ($m) { return $m.Matches[0].Groups[1].Value.Trim() }
  return $null
}

# Hote du Session pooler : demande une seule fois puis memorise dans .env.local (fichier ignore par git, ne contient pas de secret)
$dbHost = Get-EnvValue 'SUPABASE_DB_HOST'
if (-not $dbHost) {
  Write-Host "Supabase > Connect > Session pooler : copie la partie entre @ et :5432 (ex: aws-0-eu-west-3.pooler.supabase.com)"
  $dbHost = (Read-Host "Hote du Session pooler").Trim()
  if ($dbHost -notmatch '^[a-z0-9.\-]+\.pooler\.supabase\.com$') { throw "Hote invalide. Il doit finir par .pooler.supabase.com" }
  Add-Content -Path $envFile -Value "SUPABASE_DB_HOST=$dbHost"
}

# Utilisateur : postgres.<ref-du-projet>, deduit de l'URL du projet
$dbUser = Get-EnvValue 'SUPABASE_DB_USER'
if (-not $dbUser) {
  $projectUrl = Get-EnvValue 'VITE_SUPABASE_URL'
  if ($projectUrl -notmatch '^https://([a-z0-9]+)\.supabase\.co$') { throw "VITE_SUPABASE_URL invalide dans .env.local" }
  $dbUser = "postgres." + $Matches[1]
}

# Mot de passe : saisi masque, garde en memoire le temps de la commande, jamais ecrit sur le disque
$secure = Read-Host "Mot de passe de la base (saisie masquee)" -AsSecureString
$bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
try { $plain = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr) }
finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }
if ([string]::IsNullOrEmpty($plain)) { throw "Mot de passe vide." }

$env:SUPABASE_DB_HOST = $dbHost
$env:SUPABASE_DB_USER = $dbUser
$env:SUPABASE_DB_PASSWORD = $plain
$code = 1
try {
  if ($Detail) { node scripts/run-sql-tests.mjs $File --detail } else { node scripts/run-sql-tests.mjs $File }
  $code = $LASTEXITCODE
}
finally {
  Remove-Item Env:SUPABASE_DB_PASSWORD -ErrorAction SilentlyContinue
  Remove-Item Env:SUPABASE_DB_HOST -ErrorAction SilentlyContinue
  Remove-Item Env:SUPABASE_DB_USER -ErrorAction SilentlyContinue
  $plain = $null
}
exit $code