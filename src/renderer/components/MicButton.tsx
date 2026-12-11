// Dictée vocale : enregistre le micro, convertit en WAV 16 kHz mono et le fait transcrire par whisper.cpp en local.
import React, { useEffect, useRef, useState } from 'react';
import { kron } from '../api';
import { cleanError } from '../errors';
import { encodeWav, WHISPER_RATE } from '../../shared/wav';
import type { WhisperStatus } from '../../shared/types';

const MAX_SECONDS = 600;

/** Décode l'enregistrement du navigateur (webm/ogg) et le rééchantillonne à 16 kHz mono. */
async function toWav(blob: Blob): Promise<Uint8Array> {
  const ctx = new AudioContext();
  try {
    const audio = await ctx.decodeAudioData(await blob.arrayBuffer());
    const off = new OfflineAudioContext(1, Math.ceil(audio.duration * WHISPER_RATE), WHISPER_RATE);
    const src = off.createBufferSource();
    src.buffer = audio;
    src.connect(off.destination);
    src.start();
    return encodeWav((await off.startRendering()).getChannelData(0));
  } finally {
    ctx.close();
  }
}

interface Props {
  onText: (text: string) => void;
  toast: (msg: string, err?: boolean) => void;
  disabled?: boolean;
}

export function MicButton({ onText, toast, disabled }: Props) {
  const [state, setState] = useState<'idle' | 'recording' | 'busy'>('idle');
  const [secs, setSecs] = useState(0);
  const rec = useRef<MediaRecorder | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => () => { if (timer.current) clearInterval(timer.current); rec.current?.stream.getTracks().forEach((t) => t.stop()); }, []);

  async function start() {
    const st: WhisperStatus = await kron.whisper.status();
    if (!st.found) return toast(`Dictée indisponible : ${st.error} Voir Paramètres → Dictée vocale.`, true);
    let stream: MediaStream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { return toast('Micro inaccessible : vérifiez qu’un micro est branché et que Kron a le droit de l’utiliser (réglages de confidentialité du système).', true); }
    const chunks: Blob[] = [];
    const r = new MediaRecorder(stream);
    r.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    r.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      if (timer.current) { clearInterval(timer.current); timer.current = null; }
      setState('busy');
      try {
        const text: string = await kron.whisper.transcribe(await toWav(new Blob(chunks, { type: r.mimeType })));
        if (text) onText(text); else toast('Rien n’a été entendu.', true);
      } catch (e: any) { toast(cleanError(e), true); }
      setState('idle');
    };
    rec.current = r;
    r.start();
    setSecs(0);
    setState('recording');
    timer.current = setInterval(() => setSecs((s) => { if (s + 1 >= MAX_SECONDS) r.stop(); return s + 1; }), 1000);
  }

  if (state === 'recording') {
    return <button className="btn danger sm" onClick={() => rec.current?.stop()} title="Arrêter et transcrire">● {Math.floor(secs / 60)}:{String(secs % 60).padStart(2, '0')} Arrêter</button>;
  }
  return (
    <button className="btn ghost sm" disabled={disabled || state === 'busy'} onClick={start}
      title="Dictée vocale : parlez, le texte est transcrit sur votre ordinateur par whisper.cpp (rien n’est envoyé sur Internet)">
      🎤 {state === 'busy' ? 'Transcription…' : 'Dicter'}
    </button>
  );
}
