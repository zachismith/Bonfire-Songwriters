// Voice memo recorder built on MediaRecorder, capped at 5 minutes.

export const MAX_SECONDS = 5 * 60;

const CANDIDATE_TYPES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/aac'];

export function recordingSupported() {
  return !!(navigator.mediaDevices?.getUserMedia && window.MediaRecorder);
}

function pickMimeType() {
  for (const t of CANDIDATE_TYPES) {
    if (MediaRecorder.isTypeSupported?.(t)) return t;
  }
  return '';
}

export function extensionFor(type) {
  if (type.includes('webm')) return 'webm';
  if (type.includes('mp4') || type.includes('aac') || type.includes('m4a')) return 'm4a';
  if (type.includes('ogg')) return 'ogg';
  if (type.includes('mpeg') || type.includes('mp3')) return 'mp3';
  if (type.includes('wav')) return 'wav';
  return 'audio';
}

/**
 * Create a recorder session.
 * callbacks: onTick(seconds), onLevel(0..1), onStop({ blob, duration }), onError(err)
 */
export async function startRecording({ onTick, onLevel, onStop, onError } = {}) {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: true },
  });
  const mimeType = pickMimeType();
  const recorder = new MediaRecorder(stream, mimeType ? { mimeType, audioBitsPerSecond: 128000 } : undefined);
  const chunks = [];

  // Level meter
  let audioCtx;
  let raf;
  try {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const source = audioCtx.createMediaStreamSource(stream);
    const analyser = audioCtx.createAnalyser();
    analyser.fftSize = 1024;
    source.connect(analyser);
    const data = new Uint8Array(analyser.fftSize);
    const loop = () => {
      analyser.getByteTimeDomainData(data);
      let peak = 0;
      for (const v of data) peak = Math.max(peak, Math.abs(v - 128));
      onLevel?.(Math.min(1, peak / 100));
      raf = requestAnimationFrame(loop);
    };
    loop();
  } catch {
    /* metering is optional */
  }

  let elapsed = 0;
  let startedAt = performance.now();
  let paused = false;
  let timer;
  const tick = () => {
    const secs = elapsed + (paused ? 0 : (performance.now() - startedAt) / 1000);
    onTick?.(secs);
    if (secs >= MAX_SECONDS) stop();
  };

  const cleanup = () => {
    clearInterval(timer);
    cancelAnimationFrame(raf);
    stream.getTracks().forEach((t) => t.stop());
    audioCtx?.close().catch(() => {});
  };

  recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  recorder.onerror = (e) => {
    cleanup();
    onError?.(e.error || e);
  };
  recorder.onstop = () => {
    cleanup();
    const duration = Math.min(MAX_SECONDS, elapsed + (paused ? 0 : (performance.now() - startedAt) / 1000));
    const blob = new Blob(chunks, { type: recorder.mimeType || mimeType || 'audio/webm' });
    onStop?.({ blob, duration });
  };

  recorder.start(1000);
  timer = setInterval(tick, 200);

  function stop() {
    if (recorder.state !== 'inactive') recorder.stop();
  }

  return {
    stop,
    cancel() {
      recorder.onstop = () => cleanup();
      stop();
    },
    pause() {
      if (recorder.state !== 'recording') return;
      recorder.pause();
      elapsed += (performance.now() - startedAt) / 1000;
      paused = true;
    },
    resume() {
      if (recorder.state !== 'paused') return;
      recorder.resume();
      startedAt = performance.now();
      paused = false;
    },
    get state() {
      return recorder.state;
    },
  };
}
