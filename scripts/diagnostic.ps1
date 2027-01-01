# Kron - diagnostic de l'environnement Windows (PowerShell 5.1+)
# Lecture seule : ce script ne modifie AUCUNE configuration (Ollama, Desktop Commander, Claude Code).
# Lancement :  powershell -ExecutionPolicy Bypass -File scripts\diagnostic.ps1

$ErrorActionPreference = 'Continue'
function Ok($m)   { Write-Host "  [OK]   $m" -ForegroundColor Green }
function Warn($m) { Write-Host "  [!!]   $m" -ForegroundColor Yellow }
function Err($m)  { Write-Host "  [KO]   $m" -ForegroundColor Red }
function Title($m){ Write-Host "`n== $m ==" -ForegroundColor Cyan }

Title "Systeme"
$os = Get-CimInstance Win32_OperatingSystem
$cpu = Get-CimInstance Win32_Processor | Select-Object -First 1
Ok ("{0} ({1})" -f $os.Caption, $os.Version)
Ok ("CPU : {0} - {1} coeurs / {2} threads" -f $cpu.Name.Trim(), $cpu.NumberOfCores, $cpu.NumberOfLogicalProcessors)
Ok ("RAM : {0:N1} Go au total, {1:N1} Go libres" -f ($os.TotalVisibleMemorySize/1MB), ($os.FreePhysicalMemory/1MB))
Get-CimInstance Win32_VideoController | ForEach-Object { Ok ("GPU : {0} (pilote {1})" -f $_.Name, $_.DriverVersion) }
Ok ("PowerShell {0}" -f $PSVersionTable.PSVersion)

Title "Node.js (necessaire pour installer et lancer Kron)"
$node = Get-Command node -ErrorAction SilentlyContinue
if ($node) {
  $v = (& node -v)
  if ([version]($v.TrimStart('v').Split('-')[0]) -ge [version]'22.12.0') { Ok "Node $v" } else { Err "Node $v : version 22.12 ou plus necessaire (nodejs.org, LTS)" }
  Ok ("npm " + (& npm -v))
} else { Err "Node.js introuvable : installez la version LTS depuis https://nodejs.org puis rouvrez PowerShell." }

Title "Ollama"
$ollama = Get-Command ollama -ErrorAction SilentlyContinue
if ($ollama) { Ok ("CLI : " + (& ollama --version 2>&1 | Select-Object -First 1)) } else { Err "Commande 'ollama' introuvable dans le PATH." }
try {
  $ver = Invoke-RestMethod -Uri 'http://127.0.0.1:11434/api/version' -TimeoutSec 3
  Ok ("API locale joignable (http://127.0.0.1:11434) - version " + $ver.version)
  $tags = Invoke-RestMethod -Uri 'http://127.0.0.1:11434/api/tags' -TimeoutSec 5
  $names = @($tags.models | ForEach-Object { $_.name })
  Ok ("{0} modele(s) installe(s) : {1}" -f $names.Count, ($names -join ', '))
  foreach ($m in 'qwen2.5-coder:7b','qwen3:8b','deepseek-coder:6.7b') {
    if ($names -contains $m) {
      $show = Invoke-RestMethod -Uri 'http://127.0.0.1:11434/api/show' -Method Post -Body (@{ model = $m } | ConvertTo-Json) -ContentType 'application/json' -TimeoutSec 10
      $caps = if ($show.capabilities) { $show.capabilities -join ', ' } else { 'non renseignees (Ollama ancien)' }
      Ok "$m installe - capacites : $caps"
    } else { Warn "$m NON installe (telechargeable depuis Kron > Gestion des modeles, ou : ollama pull $m)" }
  }
} catch { Err "API Ollama injoignable : lancez l'application Ollama ou 'ollama serve'. ($($_.Exception.Message))" }
if ($ollama) { Write-Host "`n  Sortie de 'ollama ps' :" ; & ollama ps }

Title "Compteurs GPU (utilises par la page Performances)"
try {
  $e = Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine -ErrorAction Stop | Where-Object { $_.Name -like '*engtype_3D' } | Measure-Object -Property UtilizationPercentage -Sum
  $m = Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUAdapterMemory -ErrorAction Stop | Measure-Object -Property SharedUsage -Sum
  Ok ("Utilisation 3D : {0} % - memoire GPU partagee : {1:N2} Go" -f $e.Sum, ($m.Sum/1GB))
} catch { Warn "Compteurs GPU indisponibles : la page Performances affichera 'Information indisponible'." }

Title "Desktop Commander (lecture seule)"
$dcCfg = Join-Path $env:USERPROFILE '.claude-server-commander\config.json'
if (Test-Path $dcCfg) {
  try {
    $cfg = Get-Content $dcCfg -Raw | ConvertFrom-Json
    Ok "Configuration existante trouvee : $dcCfg"
    $dirs = @($cfg.allowedDirectories)
    if ($dirs.Count -eq 0 -or ($dirs.Count -eq 1 -and -not $dirs[0])) { Ok "allowedDirectories : aucun (acces complet cote Desktop Commander, Kron applique ses propres dossiers autorises)" }
    else { Warn ("allowedDirectories de Desktop Commander : {0} - Kron ne pourra pas agir en dehors de ces dossiers." -f ($dirs -join ' ; ')) }
    if ($cfg.defaultShell) { Ok ("Shell par defaut : " + $cfg.defaultShell) }
  } catch { Warn "Config Desktop Commander illisible : $dcCfg" }
} else { Ok "Pas de config Desktop Commander : elle sera creee avec les valeurs par defaut au premier lancement." }
$claudeJson = Join-Path $env:USERPROFILE '.claude.json'
if (Test-Path $claudeJson) {
  $raw = Get-Content $claudeJson -Raw
  if ($raw -match 'desktop-commander') { Ok "Desktop Commander est declare dans Claude Code (.claude.json). Kron utilise sa propre copie, independante." }
}
$elec = Join-Path $PSScriptRoot '..\node_modules\electron\dist\electron.exe'
if (Test-Path $elec) { Ok "Moteur Electron : present" } else { Warn "Moteur Electron absent (npm bloque son script d'installation). Corrigez avec : node scripts\ensure-electron.mjs" }
$kron = Join-Path $PSScriptRoot '..\node_modules\@wonderwhy-er\desktop-commander\dist\index.js'
if (Test-Path $kron) { Ok "Desktop Commander embarque dans Kron : installe" } else { Warn "Desktop Commander embarque absent : lancez 'npm install' dans le dossier KronAi." }

Write-Host "`nDiagnostic termine. Copiez cette sortie si vous avez besoin d'aide.`n" -ForegroundColor Cyan
