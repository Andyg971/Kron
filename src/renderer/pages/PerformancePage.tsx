import React, { useEffect, useRef, useState } from 'react';
import { kron, fmtBytes } from '../api';
import type { SystemStats } from '../../shared/types';

function Spark({ data, max = 100 }: { data: number[]; max?: number }) {
  if (data.length < 2) return <svg className="spark" />;
  const w = 300, h = 46;
  const pts = data.map((v, i) => `${(i / (data.length - 1)) * w},${h - (Math.min(v, max) / max) * (h - 4) - 2}`).join(' ');
  return (
    <svg className="spark" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none">
      <polyline points={`0,${h} ${pts} ${w},${h}`} fill="var(--accent)" fillOpacity=".14" stroke="none" />
      <polyline points={pts} fill="none" stroke="var(--accent)" strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

const NA = <span className="na">Information indisponible</span>;

export function PerformancePage() {
  const [s, setS] = useState<SystemStats | null>(null);
  const hist = useRef<{ cpu: number[]; gpu: number[]; ram: number[] }>({ cpu: [], gpu: [], ram: [] });
  const [ps, setPs] = useState<{ ok: boolean; output: string } | null>(null);
  const [psBusy, setPsBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    const tick = async () => {
      try {
        const st: SystemStats = await kron.system.stats();
        if (!alive) return;
        const push = (k: 'cpu' | 'gpu' | 'ram', v: number | null) => { if (v !== null) { hist.current[k] = [...hist.current[k], v].slice(-60); } };
        push('cpu', st.cpu.load);
        push('gpu', st.gpu[0]?.utilization ?? null);
        push('ram', (st.mem.used / st.mem.total) * 100);
        setS(st);
      } catch { /* ignore */ }
    };
    tick();
    const t = setInterval(tick, 2000);
    return () => { alive = false; clearInterval(t); };
  }, []);

  async function checkGpu() {
    setPsBusy(true);
    setPs(await kron.ollama.psCli());
    setPsBusy(false);
  }

  const gpu = s?.gpu[0];
  return (
    <div className="page">
      <h2>Performances système</h2>
      <p className="lead">Mesures réelles, rafraîchies toutes les 2 secondes. Une valeur non mesurable est indiquée comme telle, jamais estimée.</p>

      <div className="grid g4" style={{ marginBottom: 14 }}>
        <div className="card metric">
          <span className="l">Processeur</span>
          <span className="v">{s?.cpu.load != null ? `${s.cpu.load.toFixed(0)} %` : NA}</span>
          <Spark data={hist.current.cpu} />
          <span className="small muted">{s ? `${s.cpu.model} · ${s.cpu.cores} cœurs / ${s.cpu.threads} threads` : '…'}</span>
        </div>
        <div className="card metric">
          <span className="l">Mémoire vive</span>
          <span className="v">{s ? `${fmtBytes(s.mem.available)}` : '…'}<span className="small muted" style={{ fontWeight: 400 }}> libres</span></span>
          <Spark data={hist.current.ram} />
          <span className="small muted">{s ? `${fmtBytes(s.mem.used)} utilisés sur ${fmtBytes(s.mem.total)}` : ''}</span>
        </div>
        <div className="card metric">
          <span className="l">GPU — utilisation 3D</span>
          <span className="v">{gpu?.utilization != null ? `${gpu.utilization.toFixed(0)} %` : NA}</span>
          <Spark data={hist.current.gpu} />
          <span className="small muted">{gpu?.name ?? '…'}</span>
        </div>
        <div className="card metric">
          <span className="l">Mémoire GPU partagée</span>
          <span className="v">{gpu?.sharedUsed != null ? fmtBytes(gpu.sharedUsed) : NA}</span>
          <span className="small muted">Dédiée : {gpu?.dedicatedUsed != null ? fmtBytes(gpu.dedicatedUsed) : 'indisponible'}</span>
          <span className="small muted">Source : {gpu?.source ?? '—'}</span>
        </div>
      </div>

      <div className="grid g2" style={{ marginBottom: 14 }}>
        <div className="card">
          <h3>Ollama <span className={`tag ${s?.ollama.connected ? 'ok' : 'err'}`}>{s?.ollama.connected ? 'serveur actif' : 'hors ligne'}</span></h3>
          {s?.ollama.running.length ? (
            <table className="table">
              <thead><tr><th>Modèle chargé</th><th>Mémoire</th><th>Processeur</th></tr></thead>
              <tbody>{s.ollama.running.map((r) => <tr key={r.name}><td className="mono">{r.name}</td><td>{fmtBytes(r.size)}</td><td><span className="tag info">{r.processor}</span></td></tr>)}</tbody>
            </table>
          ) : <div className="empty">{s?.ollama.connected ? 'Aucun modèle chargé en mémoire.' : 'Serveur Ollama injoignable.'}</div>}
          <p className="small muted" style={{ marginBottom: 0 }}>La répartition CPU/GPU est calculée par Ollama à partir de <code>size_vram</code> (API <code>/api/ps</code>), comme la colonne PROCESSOR de <code>ollama ps</code>.</p>
        </div>

        <div className="card">
          <h3>Vérifier l’utilisation GPU</h3>
          <p className="small muted" style={{ marginTop: 0 }}>Exécute réellement la commande suivante sur votre ordinateur et affiche sa sortie :</p>
          <pre className="out" style={{ marginBottom: 10 }}>$ ollama ps</pre>
          <button className="btn primary" onClick={checkGpu} disabled={psBusy}>{psBusy ? 'Exécution…' : '▶ Vérifier l’utilisation GPU'}</button>
          {ps && <pre className="out" style={{ marginTop: 10, borderColor: ps.ok ? 'var(--line)' : 'rgba(255,93,108,.5)' }}>{ps.output}</pre>}
        </div>
      </div>

      <div className="notice">
        <strong>Comment savoir si ma Radeon est utilisée ?</strong> Regardez la colonne <b>PROCESSOR</b> de <code>ollama ps</code> :
        <ul style={{ margin: '8px 0' }}>
          <li><b>100% CPU</b> : le modèle fonctionne principalement avec le processeur.</li>
          <li><b>100% GPU</b> : le modèle utilise le processeur graphique.</li>
          <li><b>48%/52% CPU/GPU</b> : le calcul est réparti entre les deux.</li>
        </ul>
        ⚠️ <b>Attention :</b> la Radeon intégrée n’a pas de mémoire dédiée, elle partage la RAM avec le système. Une utilisation GPU ne signifie donc pas forcément de meilleures performances : la bande passante mémoire reste la même que pour le CPU, et l’accélération dépend du support de votre iGPU par Ollama (Vulkan/ROCm). Comparez le débit en <b>tokens/s</b> affiché sous chaque réponse du chat pour juger de façon objective.
      </div>
    </div>
  );
}
