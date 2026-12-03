import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import './LegacyTimerPage.css';

export type TimerMode = 'switch' | 'countdown' | 'stopwatch';
export type TimerLanguage = 'en' | 'nl';

export interface TimerPageProps {
  mode: TimerMode;
  initialSeconds: number;
  language: TimerLanguage;
  onUseTime?: (seconds: number) => void;
}

const MAX_TIMER_MS = (99 * 60 * 60 + 59 * 60 + 59) * 1000 + 990;
const TICK_MS = 25;

const text = {
  en: {
    title: { switch: 'Switch timer', countdown: 'Countdown', stopwatch: 'Stopwatch' },
    instruction: {
      switch: 'Tap the dial to start, pause, or resume.',
      countdown: 'Tap the dial to start or pause the countdown.',
      stopwatch: 'Tap the dial to start, stop, or continue.',
    },
    start: 'Start timer',
    pause: 'Pause timer',
    resume: 'Resume timer',
    reset: 'Reset timer',
    startLabel: 'Start',
    pauseLabel: 'Pause',
    resumeLabel: 'Resume',
    resetLabel: 'Reset',
    switches: 'Switches',
    useTime: 'Use time',
    timeReady: 'Time ready to use',
    countdownDone: 'Countdown finished',
    capped: 'Maximum time reached',
    unlocked: 'Sound enabled',
    timeLabel: 'Elapsed time',
    remainingLabel: 'Time remaining',
    timeUsed: (seconds: number) => `Using ${seconds} seconds.`,
  },
  nl: {
    title: { switch: 'Schakeltimer', countdown: 'Afteltimer', stopwatch: 'Stopwatch' },
    instruction: {
      switch: 'Tik op de wijzerplaat om te starten, pauzeren of hervatten.',
      countdown: 'Tik op de wijzerplaat om af te tellen of te pauzeren.',
      stopwatch: 'Tik op de wijzerplaat om te starten, stoppen of verder te gaan.',
    },
    start: 'Timer starten',
    pause: 'Timer pauzeren',
    resume: 'Timer hervatten',
    reset: 'Timer resetten',
    startLabel: 'Start',
    pauseLabel: 'Pauze',
    resumeLabel: 'Hervat',
    resetLabel: 'Reset',
    switches: 'Schakels',
    useTime: 'Tijd gebruiken',
    timeReady: 'Tijd kan worden gebruikt',
    countdownDone: 'Aftellen voltooid',
    capped: 'Maximale tijd bereikt',
    unlocked: 'Geluid ingeschakeld',
    timeLabel: 'Verstreken tijd',
    remainingLabel: 'Resterende tijd',
    timeUsed: (seconds: number) => `${seconds} seconden gebruikt.`,
  },
} as const;

function formatTime(milliseconds: number, hundredths: boolean): string {
  const safeMs = Math.max(0, milliseconds);
  const totalSeconds = Math.floor(safeMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor(totalSeconds / 60) % 60;
  const seconds = totalSeconds % 60;
  const prefix = hours > 0 ? `${String(hours).padStart(2, '0')}:` : '';
  const base = `${prefix}${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  if (!hundredths) return base;
  return `${base}.${String(Math.floor((safeMs % 1000) / 10)).padStart(2, '0')}`;
}

export function TimerPage({ mode, initialSeconds, language, onUseTime }: TimerPageProps) {
  const copy = text[language];
  const durationMs = useMemo(
    () => Math.min(MAX_TIMER_MS, Math.max(0, Number.isFinite(initialSeconds) ? initialSeconds * 1000 : 0)),
    [initialSeconds],
  );
  const [elapsedMs, setElapsedMs] = useState(0);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => performance.now());
  const [switchCount, setSwitchCount] = useState(0);
  const [finished, setFinished] = useState(false);
  const [status, setStatus] = useState('');
  const audioContextRef = useRef<AudioContext | null>(null);
  const audioUnlockedRef = useRef(false);
  const lastSpokenSecondRef = useRef<number | null>(null);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);

  const running = startedAt !== null;
  const liveElapsed = Math.min(MAX_TIMER_MS, elapsedMs + (running ? Math.max(0, now - startedAt) : 0));
  const clampedElapsed = mode === 'countdown' ? Math.min(durationMs, liveElapsed) : liveElapsed;
  const remainingMs = Math.max(0, durationMs - liveElapsed);
  const shownMs = mode === 'countdown' ? remainingMs : clampedElapsed;
  const remainingWholeSeconds = Math.ceil(remainingMs / 1000);
  const canUseTime = mode === 'stopwatch' && liveElapsed >= 1000;

  const playBeeps = useCallback((count: number, gapSeconds = 0.22) => {
    const audio = audioContextRef.current;
    if (!audio || audio.state !== 'running') return;
    const start = audio.currentTime;
    for (let index = 0; index < count; index += 1) {
      const oscillator = audio.createOscillator();
      const gain = audio.createGain();
      const begin = start + index * gapSeconds;
      oscillator.type = 'sine';
      oscillator.frequency.value = 880;
      gain.gain.setValueAtTime(0.0001, begin);
      gain.gain.exponentialRampToValueAtTime(0.16, begin + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, begin + 0.14);
      oscillator.connect(gain);
      gain.connect(audio.destination);
      oscillator.start(begin);
      oscillator.stop(begin + 0.15);
    }
  }, []);

  const unlockAudio = useCallback(() => {
    if (audioUnlockedRef.current || typeof window === 'undefined') return;
    audioUnlockedRef.current = true;
    const AudioContextConstructor = window.AudioContext;
    if (AudioContextConstructor) {
      const audio = new AudioContextConstructor();
      audioContextRef.current = audio;
      void audio.resume().then(() => {
        if (audioContextRef.current === audio) playBeeps(1);
      }).catch(() => undefined);
    }
    setStatus(copy.unlocked);
  }, [copy.unlocked, playBeeps]);

  useEffect(() => {
    if (!running || startedAt === null) return undefined;
    const intervalId = window.setInterval(() => {
      const currentNow = performance.now();
      const currentElapsed = Math.min(MAX_TIMER_MS, elapsedMs + Math.max(0, currentNow - startedAt));
      setNow(currentNow);
      if (mode === 'countdown' && durationMs - currentElapsed <= 0) {
        setElapsedMs(durationMs);
        setStartedAt(null);
        setFinished(true);
        setStatus(copy.countdownDone);
        playBeeps(3, 0.25);
      } else if (mode !== 'countdown' && currentElapsed >= MAX_TIMER_MS) {
        setElapsedMs(MAX_TIMER_MS);
        setStartedAt(null);
        setStatus(copy.capped);
        playBeeps(3, 0.25);
      }
    }, TICK_MS);
    return () => window.clearInterval(intervalId);
  }, [copy.capped, copy.countdownDone, durationMs, elapsedMs, mode, playBeeps, running, startedAt]);

  useEffect(() => {
    if (mode !== 'countdown' || !running || remainingWholeSeconds > 10 || remainingWholeSeconds < 1) {
      if (remainingWholeSeconds > 10) lastSpokenSecondRef.current = null;
      return;
    }
    if (lastSpokenSecondRef.current === remainingWholeSeconds) return;
    lastSpokenSecondRef.current = remainingWholeSeconds;
    if ('speechSynthesis' in window && 'SpeechSynthesisUtterance' in window) {
      const utterance = new SpeechSynthesisUtterance(String(remainingWholeSeconds));
      utterance.lang = language === 'nl' ? 'nl-NL' : 'en-US';
      window.speechSynthesis.speak(utterance);
    }
  }, [language, mode, remainingWholeSeconds, running]);

  useEffect(() => {
    if (!running || !('wakeLock' in navigator)) return undefined;
    let active = true;
    const acquire = async () => {
      try {
        const lock = await navigator.wakeLock.request('screen');
        if (!lock) return;
        if (!active) {
          await lock.release();
          return;
        }
        wakeLockRef.current = lock;
        lock.addEventListener('release', () => {
          if (wakeLockRef.current === lock) wakeLockRef.current = null;
        });
      } catch {
        // Wake Lock is an optional browser capability.
      }
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && !wakeLockRef.current) void acquire();
    };
    void acquire();
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', handleVisibility);
      const lock = wakeLockRef.current;
      wakeLockRef.current = null;
      if (lock) void lock.release().catch(() => undefined);
    };
  }, [running]);

  useEffect(() => () => {
    if (audioContextRef.current) void audioContextRef.current.close();
  }, []);

  const start = () => {
    if (mode === 'countdown' && durationMs === 0) {
      setFinished(true);
      setStatus(copy.countdownDone);
      playBeeps(3, 0.25);
      return;
    }
    if (mode === 'countdown' && (finished || elapsedMs >= durationMs)) setElapsedMs(0);
    setFinished(false);
    setStatus('');
    const startTime = performance.now();
    setStartedAt(startTime);
    setNow(startTime);
    if (mode !== 'countdown') playBeeps(1);
  };

  const pause = () => {
    const currentElapsed = Math.min(MAX_TIMER_MS, elapsedMs + Math.max(0, performance.now() - (startedAt ?? performance.now())));
    setStartedAt(null);
    setNow(performance.now());
    if (mode === 'countdown' && currentElapsed >= durationMs) {
      setElapsedMs(durationMs);
      setFinished(true);
      setStatus(copy.countdownDone);
      playBeeps(3, 0.25);
      return;
    }
    if (mode !== 'countdown' && currentElapsed >= MAX_TIMER_MS) {
      setElapsedMs(MAX_TIMER_MS);
      setStatus(copy.capped);
      playBeeps(3, 0.25);
      return;
    }
    setElapsedMs(mode === 'countdown' ? Math.min(durationMs, currentElapsed) : currentElapsed);
    setStatus('');
    if (mode !== 'countdown') playBeeps(1);
    if (mode === 'switch') setSwitchCount((count) => count + 1);
  };

  const reset = () => {
    setElapsedMs(0);
    setStartedAt(null);
    setNow(performance.now());
    setFinished(false);
    setSwitchCount(0);
    lastSpokenSecondRef.current = null;
    setStatus('');
    if (mode === 'countdown') window.speechSynthesis?.cancel();
  };

  const toggle = () => {
    unlockAudio();
    if (running) pause();
    else start();
  };

  const controlLabel = running ? copy.pauseLabel : elapsedMs > 0 ? copy.resumeLabel : copy.startLabel;
  const controlAriaLabel = running ? copy.pause : elapsedMs > 0 ? copy.resume : copy.start;
  const progress = mode === 'countdown'
    ? (durationMs > 0 ? (remainingMs / durationMs) * 100 : 0)
    : (liveElapsed % 60_000) / 60_000 * 100;
  const countdownTone = mode === 'countdown'
    ? remainingWholeSeconds <= 5 ? 'danger' : remainingWholeSeconds <= 10 ? 'warning' : 'normal'
    : 'normal';
  const displayTime = formatTime(shownMs, mode === 'switch');

  return (
    <section className="timer-page" data-mode={mode}>
      <header className="timer-header">
        <h1>{copy.title[mode]}</h1>
        <p>{copy.instruction[mode]}</p>
      </header>

      <section className="timer-content" aria-label={copy.title[mode]}>
        <button
          type="button"
          className={`timer-dial timer-dial--${countdownTone}`}
          onClick={toggle}
          aria-label={running ? copy.pause : elapsedMs > 0 ? copy.resume : copy.start}
          aria-pressed={running}
        >
          <svg className="timer-dial__ring" viewBox="0 0 240 240" aria-hidden="true">
            <circle className="timer-dial__track" cx="120" cy="120" r="108" />
            <circle
              className="timer-dial__progress"
              cx="120"
              cy="120"
              r="108"
              pathLength="100"
              strokeDasharray={`${Math.max(0, Math.min(100, progress))} 100`}
            />
          </svg>
          <span className="timer-dial__inner">
            <span className="timer-dial__time" role="timer" aria-label={mode === 'countdown' ? copy.remainingLabel : copy.timeLabel}>
              {displayTime}
            </span>
            <span className="timer-dial__hint">{running ? copy.pauseLabel : controlLabel}</span>
          </span>
        </button>

        <div className="timer-controls" aria-label={copy.title[mode]}>
          <button type="button" className="timer-control timer-control--primary" onClick={() => {
            unlockAudio();
            if (running) pause();
            else start();
          }} aria-label={controlAriaLabel}>
            {controlLabel}
          </button>
          <button type="button" className="timer-control" onClick={reset} aria-label={copy.reset}>
            {copy.resetLabel}
          </button>
        </div>

        {mode === 'switch' && (
          <p className="timer-counter" aria-live="polite">
            {copy.switches}: <strong>{switchCount}</strong>
          </p>
        )}

        {mode === 'stopwatch' && onUseTime && (
          <button
            type="button"
            className="timer-use-time"
            disabled={!canUseTime}
            onClick={() => {
              const seconds = Math.floor(liveElapsed / 1000);
              if (seconds >= 1) {
                onUseTime(seconds);
                setStatus(copy.timeUsed(seconds));
              }
            }}
          >
            {copy.useTime}
          </button>
        )}
        <p className="timer-status" role="status" aria-live="polite">
          {status || (finished ? copy.countdownDone : '')}
        </p>
      </section>
    </section>
  );
}

export default TimerPage;
