// Surveillance CPU / RAM / GPU. Aucune valeur n'est inventée : null = « Information indisponible ».
import os from 'node:os';
import { execFile } from 'node:child_process';
import si from 'systeminformation';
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

export async function stats(): Promise<SystemStats> {
  const [load, mem, cpu] = await Promise.all([si.currentLoad().catch(() => null), si.mem(), si.cpu().catch(() => null)]);
  if (!gpuNames) {
    try { gpuNames = (await si.graphics()).controllers.map((c) => c.model).filter(Boolean); } catch { gpuNames = []; }
  }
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
    cpu: { load: load ? Math.round(load.currentLoad * 10) / 10 : null, model: cpu ? `${cpu.manufacturer} ${cpu.brand}` : os.cpus()[0]?.model ?? '?', cores: cpu?.physicalCores ?? 0, threads: cpu?.cores ?? os.cpus().length },
    mem: { total: mem.total, available: mem.available, used: mem.total - mem.available },
    gpu: names.map((name, i) => ({
      name,
      // Les compteurs Windows sont agrégés : on les attribue au premier adaptateur seulement.
      utilization: i === 0 ? lastGpu.utilization : null,
      sharedUsed: i === 0 ? lastGpu.shared : null,
      dedicatedUsed: i === 0 ? lastGpu.dedicated : null,
      source: GPU_SOURCE[process.platform] ?? 'Non disponible sur ce système',
    })),
    ollama: { connected, running },
    ts: Date.now(),
  };
}
