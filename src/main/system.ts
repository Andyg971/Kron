// Surveillance CPU / RAM / GPU. Aucune valeur n'est inventée : null = « Information indisponible ».
import fs from 'node:fs';
import os from 'node:os';
import { execFile } from 'node:child_process';
import * as ollama from './ollama';
import type { SystemStats } from '../shared/types';

let gpuNames: string[] | null = null;

function ps(command: string, timeout = 6000): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], { timeout, windowsHide: true }, (err, out) => (err ? reject(err) : resolve(out)));
  });
}

/**
 * Sous Windows 10/11, les compteurs de performance « GPU Engine » et « GPU Adapter Memory »
 * fonctionnent pour toutes les cartes WDDM 2.x, y compris les Radeon intégrées.
 */
async function windowsGpuCounters(): Promise<{ utilization: number | null; shared: number | null; dedicated: number | null }> {
  // Classes WMI (noms indépendants de la langue de Windows, contrairement à Get-Counter).
  const cmd = [
    "$ErrorActionPreference='Stop';",
    "$e=Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine | Where-Object { $_.Name -like '*engtype_3D' } | Measure-Object -Property UtilizationPercentage -Sum;",
    "$m=Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUAdapterMemory;",
    "$sh=($m | Measure-Object -Property SharedUsage -Sum).Sum;",
    "$de=($m | Measure-Object -Property DedicatedUsage -Sum).Sum;",
    "[pscustomobject]@{u=$e.Sum;s=$sh;d=$de} | ConvertTo-Json -Compress",
  ].join(' ');
  try {
    const o = JSON.parse((await ps(cmd)).trim());
    const num = (v: any) => (typeof v === 'number' && isFinite(v) ? v : null);
    const u = num(o.u);
    return { utilization: u === null ? null : Math.min(100, Math.round(u * 10) / 10), shared: num(o.s), dedicated: num(o.d) };
  } catch {
    return { utilization: null, shared: null, dedicated: null };
  }
}

/**
 * macOS : les compteurs du GPU Apple Silicon sont lisibles sans privilèges via ioreg
 * (PerformanceStatistics de la classe AGXAccelerator). Sur Mac Intel, la classe diffère.
 */
function macGpuCounters(): Promise<{ utilization: number | null; shared: number | null; dedicated: number | null }> {
  const read = (cls: string) => new Promise<string>((resolve) => {
    execFile('ioreg', ['-r', '-d', '1', '-w', '0', '-c', cls], { timeout: 6000 }, (err, out) => resolve(err ? '' : out));
  });
  return (async () => {
    for (const cls of ['AGXAccelerator', 'IntelAccelerator', 'AMDRadeonAccelerator']) {
      const out = await read(cls);
      if (!out) continue;
      const util = /"Device Utilization %"\s*=\s*(\d+)/.exec(out);
      const inUse = /"In use system memory"\s*=\s*(\d+)/.exec(out);
      const alloc = /"Alloc system memory"\s*=\s*(\d+)/.exec(out);
      if (util || inUse) {
        return {
          utilization: util ? Math.min(100, Number(util[1])) : null,
          shared: inUse ? Number(inUse[1]) : alloc ? Number(alloc[1]) : null,
          dedicated: null,
        };
      }
    }
    return { utilization: null, shared: null, dedicated: null };
  })();
}

const GPU_SOURCE: Record<string, string> = {
  win32: 'Compteurs de performance Windows (WMI GPUEngine 3D)',
  darwin: 'Compteurs macOS (ioreg, PerformanceStatistics)',
};

let lastGpu = { utilization: null as number | null, shared: null as number | null, dedicated: null as number | null, ts: 0 };
let gpuBusy = false;

function run(cmd: string, args: string[], timeout = 6000): Promise<string> {
  return new Promise((resolve) => execFile(cmd, args, { timeout, windowsHide: true }, (err, out) => resolve(err ? '' : String(out))));
}

/** Charge CPU instantanée : écart de temps entre deux relevés de os.cpus(). */
let prevCpu: { idle: number; total: number } | null = null;
function cpuLoad(): number | null {
  let idle = 0, total = 0;
  for (const c of os.cpus()) { const t = c.times; idle += t.idle; total += t.user + t.nice + t.sys + t.idle + t.irq; }
  const prev = prevCpu;
  prevCpu = { idle, total };
  if (!prev || total <= prev.total) return null;
  return Math.max(0, Math.min(100, (1 - (idle - prev.idle) / (total - prev.total)) * 100));
}

/** Mémoire disponible : os.freemem() suffit sous Windows ; macOS et Linux comptent le cache comme libérable. */
async function availableMemory(): Promise<number> {
  try {
    if (process.platform === 'linux') {
      const m = /MemAvailable:\s+(\d+) kB/.exec(fs.readFileSync('/proc/meminfo', 'utf8'));
      if (m) return Number(m[1]) * 1024;
    } else if (process.platform === 'darwin') {
      const out = await run('vm_stat', []);
      const page = Number(/page size of (\d+) bytes/.exec(out)?.[1] || 16384);
      const n = (k: string) => Number(new RegExp(`${k}:\\s+(\\d+)`).exec(out)?.[1] || 0);
      const pages = n('Pages free') + n('Pages inactive') + n('Pages speculative') + n('Pages purgeable');
      if (pages) return Math.min(os.totalmem(), pages * page);
    }
  } catch { /* repli ci-dessous */ }
  return os.freemem();
}

async function detectGpuNames(): Promise<string[]> {
  if (process.platform === 'win32') {
    const o = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "(Get-CimInstance Win32_VideoController | ForEach-Object { $_.Name }) -join \"`n\""]);
    return o.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
  }
  if (process.platform === 'darwin') {
    const o = await run('system_profiler', ['SPDisplaysDataType'], 10000);
    return Array.from(o.matchAll(/Chipset Model:\s*(.+)/g)).map((m) => m[1].trim());
  }
  return [];
}

/** Mémoire vidéo des cartes NVIDIA, par nom (octets). nvidia-smi est installé avec le pilote. */
let vramByName: Map<string, number> | null = null;
async function detectVram(): Promise<Map<string, number>> {
  const out = await run('nvidia-smi', ['--query-gpu=name,memory.total', '--format=csv,noheader,nounits']);
  const map = new Map<string, number>();
  for (const line of out.split(/\r?\n/)) {
    const m = /^(.+),\s*(\d+)\s*$/.exec(line.trim());
    if (m) map.set(m[1].trim(), Number(m[2]) * 1024 * 1024);
  }
  return map;
}

let physicalCores = 0;
async function detectPhysicalCores(): Promise<number> {
  if (process.platform === 'darwin') return Number((await run('sysctl', ['-n', 'hw.physicalcpu'])).trim()) || 0;
  if (process.platform === 'win32') {
    const o = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '(Get-CimInstance Win32_Processor | Measure-Object -Property NumberOfCores -Sum).Sum']);
    return Number(o.trim()) || 0;
  }
  return 0;
}

export async function stats(): Promise<SystemStats> {
  const load = cpuLoad();
  const total = os.totalmem();
  const available = await availableMemory();
  if (!gpuNames) gpuNames = await detectGpuNames().catch(() => []);
  if (!physicalCores) physicalCores = await detectPhysicalCores().catch(() => 0);
  if (!vramByName) vramByName = await detectVram().catch(() => new Map());
  const cpus = os.cpus();
  // Les compteurs GPU prennent ~1 s : on les rafraîchit en arrière-plan.
  const counters = process.platform === 'win32' ? windowsGpuCounters : process.platform === 'darwin' ? macGpuCounters : null;
  if (counters && !gpuBusy && Date.now() - lastGpu.ts > 2500) {
    gpuBusy = true;
    counters().then((g) => { lastGpu = { ...g, ts: Date.now() }; }).finally(() => { gpuBusy = false; });
  }
  let running: SystemStats['ollama']['running'] = [];
  let connected = false;
  try { running = await ollama.running(); connected = true; } catch { /* hors ligne */ }

  const names = gpuNames.length ? gpuNames : ['GPU'];
  return {
    cpu: { load: load === null ? null : Math.round(load * 10) / 10, model: cpus[0]?.model?.replace(/\s+/g, ' ').trim() || '?', cores: physicalCores || cpus.length, threads: cpus.length },
    mem: { total, available, used: total - available },
    gpu: names.map((name, i) => ({
      name,
      // Les compteurs Windows sont agrégés : on les attribue au premier adaptateur seulement.
      utilization: i === 0 ? lastGpu.utilization : null,
      sharedUsed: i === 0 ? lastGpu.shared : null,
      dedicatedUsed: i === 0 ? lastGpu.dedicated : null,
      vramTotal: vramByName!.get(name) ?? null,
      source: GPU_SOURCE[process.platform] ?? 'Non disponible sur ce système',
    })),
    ollama: { connected, running },
    ts: Date.now(),
  };
}
