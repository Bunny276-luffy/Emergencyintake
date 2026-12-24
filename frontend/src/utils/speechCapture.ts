export type SpeechLang = 'en-IN' | 'te-IN' | 'hi-IN';

export type VoiceCaptureStatus =
  | 'idle'
  | 'requesting-mic'
  | 'listening'
  | 'fallback-recording'
  | 'stopped'
  | 'error';

export interface SpeechCaptureCallbacks {
  onStatus?: (status: VoiceCaptureStatus, message?: string) => void;
  onLevel?: (level0to100: number) => void;
  onInterim?: (text: string) => void;
  onFinal?: (text: string) => void;
  onAudioReady?: (audioUrl: string, blob: Blob) => void;
  onError?: (code: string, message: string) => void;
}

export interface SpeechCaptureOptions {
  lang: SpeechLang;
  onResult: (transcript: string, isFinal: boolean) => void;
  onError?: (err: string) => void;
  onEnd?: () => void;
}

export function isSpeechSupported(): boolean {
  if (typeof window === 'undefined') return false;
  return 'SpeechRecognition' in window || 'webkitSpeechRecognition' in window;
}

export function formatSpeechError(code: string): string {
  switch (code) {
    case 'not-allowed':
    case 'permission-denied':
      return 'Microphone permission denied. Allow mic access in Chrome site settings (address bar lock icon) and retry.';
    case 'audio-capture':
      return 'No microphone detected. Check your input device or tap quick-symptom chips below.';
    case 'network':
      return 'Browser speech-to-text service unreachable (network/offline). Mic audio is recording locally — use quick chips or type to parse with local EN/TE/HI regex NLP.';
    case 'service-not-allowed':
      return 'Speech service blocked by browser policy (common on Brave/Firefox). Mic audio is recording locally — use quick chips or type below.';
    case 'no-speech':
      return 'No speech detected yet — speak closer to the mic or tap a symptom chip.';
    case 'aborted':
      return 'Listening stopped.';
    default:
      return `Voice input issue (${code}). Use quick symptom chips or type notes.`;
  }
}

/**
 * Reliable Voice-to-Text + Local Mic Fallback manager:
 * 1. Requests explicit microphone permission via getUserMedia({ audio: true })
 *    so Chrome/Edge prompts immediately on http://localhost or http://127.0.0.1.
 * 2. Drives a real Web Audio RMS decibel meter (0..100).
 * 3. Runs SpeechRecognition/webkitSpeechRecognition with continuous + interim results.
 * 4. Gracefully falls back to MediaRecorder local audio capture if SpeechRecognition
 *    is unsupported or fails with network/service-not-allowed.
 */
export class VoiceCaptureManager {
  private rec: any = null;
  private stream: MediaStream | null = null;
  private mediaRecorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private audioCtx: AudioContext | null = null;
  private rafId: number | null = null;
  private active = false;
  private fallbackMode = false;

  public get isActive(): boolean {
    return this.active;
  }

  public async start(lang: SpeechLang, cb: SpeechCaptureCallbacks): Promise<void> {
    this.stop();
    this.active = true;
    this.fallbackMode = false;
    cb.onStatus?.('requesting-mic', 'Requesting microphone permission...');

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      this.active = false;
      const msg = 'Microphone API unavailable in this context. Open on http://localhost:5173 or tap symptom chips.';
      cb.onError?.('unsupported-context', msg);
      cb.onStatus?.('error', msg);
      return;
    }

    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err: any) {
      this.active = false;
      const code = err?.name === 'NotFoundError' ? 'audio-capture' : 'not-allowed';
      const msg = formatSpeechError(code);
      cb.onError?.(code, msg);
      cb.onStatus?.('error', msg);
      return;
    }

    // Start live RMS audio level meter
    this.startMeter(this.stream, cb.onLevel);

    // Start local MediaRecorder in parallel so audio is always captured even if cloud STT fails
    try {
      if (typeof MediaRecorder !== 'undefined') {
        this.chunks = [];
        this.mediaRecorder = new MediaRecorder(this.stream);
        this.mediaRecorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) this.chunks.push(ev.data);
        };
        this.mediaRecorder.onstop = () => {
          if (this.chunks.length > 0) {
            const blob = new Blob(this.chunks, { type: 'audio/webm' });
            const url = URL.createObjectURL(blob);
            cb.onAudioReady?.(url, blob);
          }
          this.chunks = [];
        };
        this.mediaRecorder.start();
      }
    } catch {
      // MediaRecorder optional if browser restricts mime type
    }

    // Start Web Speech API if available
    if (isSpeechSupported()) {
      const Ctor = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      const rec = new Ctor();
      rec.lang = lang;
      rec.continuous = true;
      rec.interimResults = true;
      rec.maxAlternatives = 1;

      rec.onstart = () => {
        if (!this.active) return;
        cb.onStatus?.('listening', `Listening (${lang}) — click Stop when finished`);
      };

      rec.onresult = (event: any) => {
        let interim = '';
        let finalChunk = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const text = event.results[i][0]?.transcript || '';
          if (event.results[i].isFinal) {
            finalChunk += (finalChunk ? ' ' : '') + text.trim();
          } else {
            interim += text;
          }
        }
        cb.onInterim?.(interim.trim());
        if (finalChunk) cb.onFinal?.(finalChunk);
      };

      rec.onerror = (event: any) => {
        const code = event?.error || 'unknown';
        if (code === 'aborted' && !this.active) return;
        const msg = formatSpeechError(code);
        if (code === 'network' || code === 'service-not-allowed') {
          this.fallbackMode = true;
          cb.onStatus?.('fallback-recording', msg);
          cb.onError?.(code, msg);
        } else if (code === 'no-speech') {
          cb.onStatus?.('listening', msg);
        } else {
          cb.onError?.(code, msg);
          cb.onStatus?.('error', msg);
        }
      };

      rec.onend = () => {
        cb.onInterim?.('');
        if (this.active && this.fallbackMode) {
          // Keep MediaRecorder + level meter running smoothly
          return;
        }
        if (this.active) {
          this.cleanupResources();
          this.active = false;
          cb.onStatus?.('stopped');
        }
      };

      this.rec = rec;
      try {
        rec.start();
        cb.onStatus?.('listening', `Listening (${lang}) — click Stop when finished`);
      } catch {
        this.fallbackMode = true;
        cb.onStatus?.('fallback-recording', formatSpeechError('service-not-allowed'));
      }
    } else {
      this.fallbackMode = true;
      cb.onStatus?.('fallback-recording', formatSpeechError('service-not-allowed'));
      cb.onError?.('unsupported', formatSpeechError('service-not-allowed'));
    }
  }

  public stop(): void {
    this.active = false;
    this.fallbackMode = false;
    this.cleanupResources();
  }

  private startMeter(stream: MediaStream, onLevel?: (lvl: number) => void): void {
    if (!onLevel) return;
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      this.audioCtx = ctx;

      const tick = () => {
        if (!this.active) {
          onLevel(0);
          return;
        }
        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) sum += data[i];
        const avg = sum / data.length;
        onLevel(Math.min(100, Math.round((avg / 120) * 100)));
        this.rafId = requestAnimationFrame(tick);
      };
      this.rafId = requestAnimationFrame(tick);
    } catch {
      // Optional meter
    }
  }

  private cleanupResources(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.rec) {
      try {
        this.rec.onend = null;
        this.rec.onerror = null;
        this.rec.stop();
      } catch {}
      this.rec = null;
    }
    if (this.mediaRecorder) {
      try {
        if (this.mediaRecorder.state !== 'inactive') this.mediaRecorder.stop();
      } catch {}
      this.mediaRecorder = null;
    }
    if (this.stream) {
      try {
        this.stream.getTracks().forEach((t) => t.stop());
      } catch {}
      this.stream = null;
    }
    if (this.audioCtx) {
      try {
        this.audioCtx.close();
      } catch {}
      this.audioCtx = null;
    }
  }
}

/** Back-compat simple wrapper */
export class SpeechCapture {
  private rec: any = null;
  private opts: SpeechCaptureOptions;

  constructor(opts: SpeechCaptureOptions) {
    this.opts = opts;
    if (isSpeechSupported()) {
      const Ctor = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      this.rec = new Ctor();
      this.rec.lang = opts.lang;
      this.rec.continuous = true;
      this.rec.interimResults = true;
      this.rec.onresult = (e: any) => {
        let transcript = '';
        let isFinal = false;
        for (let i = e.resultIndex; i < e.results.length; i++) {
          transcript += e.results[i][0].transcript;
          if (e.results[i].isFinal) isFinal = true;
        }
        this.opts.onResult(transcript, isFinal);
      };
      this.rec.onerror = (e: any) => this.opts.onError?.(e.error || 'speech-error');
      this.rec.onend = () => this.opts.onEnd?.();
    }
  }

  start() {
    if (this.rec) {
      try {
        this.rec.start();
      } catch {}
    }
  }

  stop() {
    if (this.rec) {
      try {
        this.rec.stop();
      } catch {}
    }
  }

  get supported() {
    return !!this.rec;
  }
}

export const SPEECH_TEMPLATES: Record<SpeechLang, string[]> = {
  'en-IN': ['Chest pain', 'Difficulty breathing', 'Road accident', 'Unconscious'],
  'te-IN': ['ఛాతీ నొప్పి', 'శ్వాస ఇబ్బంది', 'రోడ్ ప్రమాదం', 'స్పృహ లేదు'],
  'hi-IN': ['सीने में दर्द', 'सांस लेने में दिक्कत', 'सड़क दुर्घटना', 'बेहोश'],
};
