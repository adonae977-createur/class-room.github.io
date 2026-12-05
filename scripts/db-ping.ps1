$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
$envFile = '.env.local'
$h = (Select-String -Path $envFile -Pattern '^SUPABASE_DB_HOST=(.+)$').Matches[0].Groups[1].Value.Trim()
$m = Select-String -Path $envFile -Pattern '^VITE_SUPABASE_URL=https://([a-z0-9]+)\.supabase\.co'
$u = 'postgres.' + $m.Matches[0].Groups[1].Value
$s = Read-Host "Mot de passe de la base (masque)" -AsSecureString
$b = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($s)
try { $p = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($b) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($b) }
Write-Host "Hote envoye          : $h"
Write-Host "Utilisateur envoye   : $u"
Write-Host "Longueur mot de passe: $($p.Length)"
Write-Host "Espace/retour au bord: $($p -ne $p.Trim())"
Write-Host "Contient des crochets: $($p.StartsWith('[') -or $p.EndsWith(']'))"
$env:DBH = $h; $env:DBU = $u; $env:DBP = $p
try { node scripts/db-ping.mjs } finally { Remove-Item Env:DBH, Env:DBU, Env:DBP -ErrorAction SilentlyContinue; $p = $null }