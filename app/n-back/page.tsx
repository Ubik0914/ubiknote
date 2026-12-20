"use client";

import Link from "next/link";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { BRAND } from "@/lib/branding";

/**
 * デュアル N-back — ワーキングメモリのトレーニング課題。
 *
 * 研究（Jaeggi et al., 2008）で用いられる二重 n-back を再現したもの。
 * 各試行で「マスの位置」と「音声（アルファベット）」が同時に提示され、
 * プレイヤーは n 個前の刺激と一致したかどうかをモダリティごとに判断する。
 *
 * - 位置の一致 … キー [A] もしくは「位置」ボタン
 * - 音声の一致 … キー [L] もしくは「音」ボタン
 *
 * ブロック終了時の正答率に応じて n を自動で上下させる（適応的難易度）。
 * すべてブラウザ内で完結し、サーバー通信や外部アセットは不要。音声は
 * Web Speech API（speechSynthesis）で合成し、画面にも文字を表示する。
 */

// 音韻的に紛れにくい 8 文字（Jaeggi らが用いたセットに準拠）。
const LETTERS = ["C", "H", "K", "L", "Q", "R", "S", "T"] as const;
const GRID = 9; // 3 × 3。中央(4)も含めた 9 マスを使う。

type Modality = "position" | "audio";

type Stimulus = { pos: number; letter: number };

type Settings = {
  n: number;
  trials: number; // n を除いた採点対象に planted match を加えた総提示数
  trialMs: number; // 1 試行あたりの間隔
  adaptive: boolean;
  audio: boolean; // 音声合成を鳴らすか（画面の文字表示は常に出す）
};

type Tally = { hit: number; miss: number; falseAlarm: number; correctReject: number };

type BlockResult = {
  n: number;
  position: Tally;
  audio: Tally;
  finishedAt: number;
};

const DEFAULT_SETTINGS: Settings = {
  n: 2,
  trials: 20,
  trialMs: 2500,
  adaptive: true,
  audio: true,
};

const SETTINGS_KEY = "nback:settings";
const HISTORY_KEY = "nback:history";

/* ----------------------------- シーケンス生成 ----------------------------- */

function randInt(max: number): number {
  return Math.floor(Math.random() * max);
}

/**
 * n-back 用の刺激列を生成する。各モダリティで独立に、約 30% の試行が
 * 「n 個前と一致」になるよう match を植え込む。偶然の一致も実判定で
 * そのまま一致として扱われる（採点は i と i-n の実値比較で行う）。
 */
function buildSequence(n: number, length: number): Stimulus[] {
  const seq: Stimulus[] = [];
  const matchRate = 0.3;
  for (let i = 0; i < length; i++) {
    let pos: number;
    let letter: number;

    if (i >= n && Math.random() < matchRate) {
      pos = seq[i - n].pos;
    } else {
      pos = randInt(GRID);
    }
    if (i >= n && Math.random() < matchRate) {
      letter = seq[i - n].letter;
    } else {
      letter = randInt(LETTERS.length);
    }
    seq.push({ pos, letter });
  }
  return seq;
}

/* --------------------------------- 採点 ---------------------------------- */

function emptyTally(): Tally {
  return { hit: 0, miss: 0, falseAlarm: 0, correctReject: 0 };
}

function accuracy(t: Tally): number {
  const total = t.hit + t.miss + t.falseAlarm + t.correctReject;
  if (total === 0) return 0;
  return (t.hit + t.correctReject) / total;
}

/* ------------------------------- 永続化 (localStorage) -------------------- */

function loadSettings(): Settings {
  if (typeof window === "undefined") return DEFAULT_SETTINGS;
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<Settings>) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function loadHistory(): BlockResult[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(HISTORY_KEY);
    return raw ? (JSON.parse(raw) as BlockResult[]) : [];
  } catch {
    return [];
  }
}

/**
 * SSR では false、ハイドレーション後のクライアントでのみ true を返す。
 * useSyncExternalStore を使うことで、effect 内 setState を起こさずに
 * 「クライアントだけで localStorage 由来の値を表示する」ゲートを作れる。
 */
const subscribeNoop = () => () => {};
function useMounted(): boolean {
  return useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false,
  );
}

/* ================================ Page =================================== */

type Phase = "idle" | "playing" | "result";

export default function NBackPage() {
  const mounted = useMounted();
  // localStorage は lazy 初期化で読む。SSR では既定値、クライアントでは保存値。
  // 表示は `mounted` で出し分けるためハイドレーション不一致は起きない。
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [history, setHistory] = useState<BlockResult[]>(loadHistory);
  const [phase, setPhase] = useState<Phase>("idle");

  // 進行中ブロックの表示用 state
  const [active, setActive] = useState<number | null>(null); // 点灯中のマス
  const [shownLetter, setShownLetter] = useState<string | null>(null);
  const [index, setIndex] = useState(-1); // 現在の試行番号（0 始まり）
  const [lastResult, setLastResult] = useState<BlockResult | null>(null);
  // 現在の試行でユーザーが押した反応（ボタンの点灯フィードバック用）
  const [pressed, setPressed] = useState<{ position: boolean; audio: boolean }>({
    position: false,
    audio: false,
  });

  // タイマーやクロージャ越しの最新値を保持する ref 群
  const seqRef = useRef<Stimulus[]>([]);
  const idxRef = useRef(-1);
  const respondedRef = useRef<{ position: boolean; audio: boolean }>({
    position: false,
    audio: false,
  });
  const posTally = useRef<Tally>(emptyTally());
  const audTally = useRef<Tally>(emptyTally());
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const midTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const settingsRef = useRef(settings);

  // タイマー越しのクロージャが常に最新の設定を読めるよう ref に同期しつつ、
  // 設定変更を localStorage に保存する。
  useEffect(() => {
    settingsRef.current = settings;
    try {
      window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      /* localStorage 不可でも無視 */
    }
  }, [settings]);

  const speak = useCallback((letter: string) => {
    if (!settingsRef.current.audio) return;
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(letter);
      u.lang = "en-US";
      u.rate = 0.9;
      window.speechSynthesis.speak(u);
    } catch {
      /* 合成不可でも画面表示で代替 */
    }
  }, []);

  // 1 試行ぶんの採点を ref のタリーに反映する
  const scoreTrial = useCallback((i: number) => {
    const { n } = settingsRef.current;
    if (i < n) return; // 最初の n 試行は判定対象外
    const seq = seqRef.current;
    const posMatch = seq[i].pos === seq[i - n].pos;
    const audMatch = seq[i].letter === seq[i - n].letter;
    const r = respondedRef.current;

    const apply = (tally: Tally, isMatch: boolean, responded: boolean) => {
      if (isMatch && responded) tally.hit++;
      else if (isMatch && !responded) tally.miss++;
      else if (!isMatch && responded) tally.falseAlarm++;
      else tally.correctReject++;
    };
    apply(posTally.current, posMatch, r.position);
    apply(audTally.current, audMatch, r.audio);
  }, []);

  const stopTimer = () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (midTimerRef.current) {
      clearTimeout(midTimerRef.current);
      midTimerRef.current = null;
    }
  };

  const finishBlock = useCallback(() => {
    stopTimer();
    const result: BlockResult = {
      n: settingsRef.current.n,
      position: posTally.current,
      audio: audTally.current,
      finishedAt: Date.now(),
    };
    setLastResult(result);
    setHistory((prev) => {
      const next = [result, ...prev].slice(0, 30);
      try {
        window.localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });

    // 適応的難易度: 両モダリティの正答率で n を増減
    if (settingsRef.current.adaptive) {
      const acc = Math.min(accuracy(result.position), accuracy(result.audio));
      setSettings((s) => {
        let n = s.n;
        if (acc >= 0.85) n = Math.min(9, s.n + 1);
        else if (acc < 0.6) n = Math.max(1, s.n - 1);
        return n === s.n ? s : { ...s, n };
      });
    }

    setActive(null);
    setShownLetter(null);
    setPhase("result");
  }, []);

  // 次の試行をスケジュールするための間接参照。再帰（次の試行の予約）は
  // この ref 経由で行い、useCallback が自分自身を参照しないようにする。
  const advanceRef = useRef<() => void>(() => {});

  // 次の試行へ進める（間隔の最後に自分を再スケジュールする）
  const advance = useCallback(() => {
    const i = idxRef.current + 1;
    const seq = seqRef.current;

    if (i >= seq.length) {
      finishBlock();
      return;
    }

    idxRef.current = i;
    respondedRef.current = { position: false, audio: false };
    setPressed({ position: false, audio: false });
    setIndex(i);

    const stim = seq[i];
    setActive(stim.pos);
    const letter = LETTERS[stim.letter];
    setShownLetter(letter);
    speak(letter);

    const { trialMs } = settingsRef.current;
    // 試行の前半でマスを点灯、後半は消灯して反応の区切りを作る
    midTimerRef.current = setTimeout(() => {
      setActive(null);
    }, Math.max(400, trialMs * 0.5));

    // 次の試行までの間隔の最後に、この試行を採点してから前進
    timerRef.current = setTimeout(() => {
      scoreTrial(i);
      advanceRef.current();
    }, trialMs);
  }, [finishBlock, scoreTrial, speak]);

  // 最新の advance を ref に同期しておく
  useEffect(() => {
    advanceRef.current = advance;
  }, [advance]);

  const start = useCallback(() => {
    stopTimer();
    const { n, trials } = settingsRef.current;
    seqRef.current = buildSequence(n, trials + n);
    idxRef.current = -1;
    posTally.current = emptyTally();
    audTally.current = emptyTally();
    respondedRef.current = { position: false, audio: false };
    setLastResult(null);
    setPhase("playing");
    advance();
  }, [advance]);

  const abort = useCallback(() => {
    stopTimer();
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    setActive(null);
    setShownLetter(null);
    setIndex(-1);
    setPhase("idle");
  }, []);

  const respond = useCallback((m: Modality) => {
    if (idxRef.current < 0) return;
    if (respondedRef.current[m]) return; // 二重カウント防止
    respondedRef.current[m] = true;
    setPressed((p) => ({ ...p, [m]: true }));
  }, []);

  // クリーンアップ
  useEffect(() => stopTimer, []);

  // キーボード操作
  useEffect(() => {
    if (phase !== "playing") return;
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === "a") {
        e.preventDefault();
        respond("position");
      } else if (k === "l") {
        e.preventDefault();
        respond("audio");
      } else if (k === "escape") {
        abort();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase, respond, abort]);

  const bestN = useMemo(
    () => history.reduce((m, h) => Math.max(m, h.n), 0),
    [history],
  );

  // ハイドレーション完了までは localStorage 由来の値を出さない（SSR と一致）。
  if (!mounted) {
    return (
      <div className="flex flex-1 flex-col bg-zinc-50 text-ink-strong dark:bg-black">
        <Header bestN={0} />
        <main className="mx-auto w-full max-w-3xl flex-1 px-6 py-10" />
      </div>
    );
  }

  // この端末で音声合成が使えるか（ここはマウント後のみ実行される）。
  const ttsSupported =
    typeof window !== "undefined" && "speechSynthesis" in window;
  // 実際に音を鳴らすのは「設定 ON かつ端末対応」のときだけ。
  // それ以外でも文字は常に画面表示されるので、無音でもプレイできる。
  const soundOn = settings.audio && ttsSupported;

  return (
    <div className="flex flex-1 flex-col bg-zinc-50 text-ink-strong dark:bg-black">
      <Header bestN={bestN} />
      <main className="mx-auto w-full max-w-3xl flex-1 px-6 py-10">
        {phase === "idle" && (
          <IdleView
            settings={settings}
            setSettings={setSettings}
            history={history}
            ttsSupported={ttsSupported}
            onStart={start}
          />
        )}

        {phase === "playing" && (
          <PlayView
            n={settings.n}
            index={index}
            total={settings.trials + settings.n}
            active={active}
            letter={shownLetter}
            pressed={pressed}
            soundOn={soundOn}
            onRespond={respond}
            onAbort={abort}
          />
        )}

        {phase === "result" && lastResult && (
          <ResultView
            result={lastResult}
            nextN={settings.n}
            adaptive={settings.adaptive}
            onAgain={start}
            onHome={() => setPhase("idle")}
          />
        )}
      </main>
    </div>
  );
}

/* ------------------------------- 画面: 待機 ------------------------------- */

function IdleView({
  settings,
  setSettings,
  history,
  ttsSupported,
  onStart,
}: {
  settings: Settings;
  setSettings: React.Dispatch<React.SetStateAction<Settings>>;
  history: BlockResult[];
  ttsSupported: boolean;
  onStart: () => void;
}) {
  return (
    <div className="space-y-8">
      <section className="text-center">
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
          デュアル N-back
        </h1>
        <p className="mx-auto mt-4 max-w-xl text-sm leading-relaxed text-ink-secondary">
          「{settings.n} 個前」と同じ刺激が出たら反応するワーキングメモリ課題。
          マスの<strong>位置</strong>と提示される<strong>文字</strong>を
          別々に追いかけます。文字は画面に大きく表示され（音声はおまけ）、
          位置の一致は <Kbd>A</Kbd>、文字の一致は <Kbd>L</Kbd>、
          スマホはボタンのタップで答えます。
        </p>
      </section>

      {/* 設定 */}
      <section className="rounded-2xl border border-line-subtle bg-surface-deep p-6">
        <h2 className="text-sm font-semibold tracking-wide text-ink-dim uppercase">
          設定
        </h2>
        <div className="mt-5 space-y-6">
          <Stepper
            label="N（何個前か）"
            value={settings.n}
            min={1}
            max={9}
            onChange={(n) => setSettings((s) => ({ ...s, n }))}
            hint="大きいほど難しい。研究では 2〜3 から始めるのが定番。"
          />
          <Stepper
            label="試行数"
            value={settings.trials}
            min={10}
            max={60}
            step={5}
            onChange={(trials) => setSettings((s) => ({ ...s, trials }))}
            hint="1 ブロックの提示回数。実際には先頭に N 回が加わる。"
          />
          <Stepper
            label="提示間隔 (ms)"
            value={settings.trialMs}
            min={1500}
            max={4000}
            step={250}
            onChange={(trialMs) => setSettings((s) => ({ ...s, trialMs }))}
            hint="1 つの刺激にかける時間。短いほど忙しい。"
          />
          <Toggle
            label="適応的に N を調整"
            checked={settings.adaptive}
            onChange={(adaptive) => setSettings((s) => ({ ...s, adaptive }))}
            hint="正答率が高ければ次回 N+1、低ければ N−1。"
          />
          <Toggle
            label="音声で読み上げる"
            checked={settings.audio && ttsSupported}
            disabled={!ttsSupported}
            onChange={(audio) => setSettings((s) => ({ ...s, audio }))}
            hint={
              ttsSupported
                ? "オフでも文字は画面に出るので、無音のまま遊べます。"
                : "この端末は音声合成に非対応。文字表示だけで問題なく遊べます。"
            }
          />
        </div>

        <button
          onClick={onStart}
          className="mt-7 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-b from-zinc-800 to-zinc-950 px-6 py-3.5 text-base font-semibold text-on-inverse shadow-lg shadow-zinc-900/20 ring-1 ring-zinc-900/10 transition hover:-translate-y-0.5 hover:shadow-xl dark:from-white dark:to-zinc-200"
        >
          スタート（{settings.n}-back）
        </button>
      </section>

      <HowToPlay />

      {history.length > 0 && <HistoryList history={history} />}
    </div>
  );
}

function HowToPlay() {
  return (
    <section className="rounded-2xl border border-line-subtle bg-surface-deep p-6 text-sm leading-relaxed text-ink-secondary">
      <h2 className="text-sm font-semibold tracking-wide text-ink-dim uppercase">
        遊び方
      </h2>
      <ol className="mt-4 space-y-2">
        <li>
          1. 3×3 のマスのどこかが光り、同時に 1 文字が読み上げられます。
        </li>
        <li>
          2. それが <strong>N 個前</strong> と同じ位置なら <Kbd>A</Kbd>、同じ文字なら{" "}
          <Kbd>L</Kbd> を押します（両方一致なら両方）。
        </li>
        <li>3. 一致していなければ何も押しません。</li>
        <li>
          4. ブロック終了後、位置・音声それぞれの正答率が表示されます。
        </li>
      </ol>
      <p className="mt-4 text-xs text-ink-dim">
        ヒント: 「位置の列」と「文字の列」を頭の中で別々のテープのように
        ずらして保持するのがコツ。<Kbd>Esc</Kbd> で中断できます。
      </p>
    </section>
  );
}

/* ------------------------------- 画面: プレイ ----------------------------- */

function PlayView({
  n,
  index,
  total,
  active,
  letter,
  pressed,
  soundOn,
  onRespond,
  onAbort,
}: {
  n: number;
  index: number;
  total: number;
  active: number | null;
  letter: string | null;
  pressed: { position: boolean; audio: boolean };
  soundOn: boolean;
  onRespond: (m: Modality) => void;
  onAbort: () => void;
}) {
  const progress = total > 0 ? Math.max(0, (index + 1) / total) : 0;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between text-sm text-ink-dim">
        <span className="flex items-center gap-2 font-mono font-semibold text-ink-soft">
          {n}-back
          <span
            title={soundOn ? "音声オン" : "無音（文字表示のみ）"}
            className="text-ink-quiet"
          >
            <SpeakerIcon muted={!soundOn} />
          </span>
        </span>
        <span>
          {Math.max(0, index + 1)} / {total}
        </span>
        <button
          onClick={onAbort}
          className="rounded-md px-2 py-1 text-ink-dim transition hover:bg-fill-strong hover:text-ink"
        >
          中断 (Esc)
        </button>
      </div>

      <div className="h-1.5 w-full overflow-hidden rounded-full bg-fill-strong">
        <div
          className="h-full rounded-full bg-gradient-to-r from-blue-600 to-violet-600 transition-[width] duration-300"
          style={{ width: `${progress * 100}%` }}
        />
      </div>

      {/* 3×3 グリッド */}
      <div className="mx-auto grid aspect-square w-full max-w-sm grid-cols-3 gap-3">
        {Array.from({ length: GRID }).map((_, i) => {
          const lit = i === active;
          return (
            <div
              key={i}
              className={`flex items-center justify-center rounded-2xl border transition-all duration-150 ${
                lit
                  ? "scale-105 border-blue-500 bg-gradient-to-br from-blue-500 to-violet-600 shadow-lg shadow-blue-500/40"
                  : "border-line-subtle bg-surface"
              }`}
            >
              {lit && letter && (
                <span className="font-mono text-4xl font-bold text-white">
                  {letter}
                </span>
              )}
            </div>
          );
        })}
      </div>

      {/* 反応ボタン */}
      <div className="grid grid-cols-2 gap-4">
        <ResponseButton
          label="位置が一致"
          kbd="A"
          active={pressed.position}
          onClick={() => onRespond("position")}
        />
        <ResponseButton
          label="音が一致"
          kbd="L"
          active={pressed.audio}
          onClick={() => onRespond("audio")}
        />
      </div>
      <p className="text-center text-xs text-ink-dim">
        {n} 個前と同じなら押す。違うなら押さない。
      </p>
    </div>
  );
}

function ResponseButton({
  label,
  kbd,
  active,
  onClick,
}: {
  label: string;
  kbd: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className={`flex flex-col items-center gap-1 rounded-2xl border px-4 py-5 text-base font-semibold transition active:scale-95 ${
        active
          ? "border-emerald-500 bg-emerald-500 text-white shadow-lg shadow-emerald-500/30"
          : "border-line-control bg-surface text-zinc-800 hover:border-blue-400 hover:bg-blue-50 dark:text-zinc-100 dark:hover:border-blue-700 dark:hover:bg-zinc-800"
      }`}
    >
      <span>{label}</span>
      <Kbd>{kbd}</Kbd>
    </button>
  );
}

/* ------------------------------- 画面: 結果 ------------------------------- */

function ResultView({
  result,
  nextN,
  adaptive,
  onAgain,
  onHome,
}: {
  result: BlockResult;
  nextN: number;
  adaptive: boolean;
  onAgain: () => void;
  onHome: () => void;
}) {
  const changed = adaptive && nextN !== result.n;
  return (
    <div className="space-y-8">
      <section className="text-center">
        <p className="text-sm font-semibold tracking-wide text-blue-600 uppercase dark:text-blue-400">
          ブロック終了
        </p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight">
          {result.n}-back の結果
        </h1>
      </section>

      <div className="grid gap-4 sm:grid-cols-2">
        <ScoreCard title="位置" tally={result.position} />
        <ScoreCard title="音声" tally={result.audio} />
      </div>

      {adaptive && (
        <p className="text-center text-sm text-ink-secondary">
          {changed ? (
            <>
              次回は{" "}
              <strong className="text-ink">
                {nextN}-back
              </strong>{" "}
              に{nextN > result.n ? "アップ" : "ダウン"}
              <TrendArrow up={nextN > result.n} />
            </>
          ) : (
            <>
              難易度は <strong>{nextN}-back</strong> のまま継続
            </>
          )}
        </p>
      )}

      <div className="flex flex-col gap-3 sm:flex-row sm:justify-center">
        <button
          onClick={onAgain}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-b from-zinc-800 to-zinc-950 px-6 py-3 font-semibold text-on-inverse shadow-lg ring-1 ring-zinc-900/10 transition hover:-translate-y-0.5 dark:from-white dark:to-zinc-200"
        >
          もう一度（{nextN}-back）
        </button>
        <button
          onClick={onHome}
          className="inline-flex items-center justify-center gap-2 rounded-xl border border-line-control bg-surface px-6 py-3 font-semibold text-ink-label transition hover:bg-fill-soft"
        >
          設定に戻る
        </button>
      </div>
    </div>
  );
}

function ScoreCard({ title, tally }: { title: string; tally: Tally }) {
  const acc = Math.round(accuracy(tally) * 100);
  const tone =
    acc >= 85 ? "text-emerald-500" : acc >= 60 ? "text-amber-500" : "text-rose-500";
  return (
    <div className="rounded-2xl border border-line-subtle bg-surface-deep p-6">
      <div className="flex items-baseline justify-between">
        <h3 className="text-lg font-semibold">{title}</h3>
        <span className={`font-mono text-3xl font-bold ${tone}`}>{acc}%</span>
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
        <Stat label="正解（反応）" value={tally.hit} good />
        <Stat label="正解（無反応）" value={tally.correctReject} good />
        <Stat label="見逃し" value={tally.miss} />
        <Stat label="お手つき" value={tally.falseAlarm} />
      </dl>
    </div>
  );
}

function Stat({ label, value, good }: { label: string; value: number; good?: boolean }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-ink-muted">{label}</span>
      <span
        className={`font-mono font-semibold ${
          good
            ? "text-zinc-800 dark:text-zinc-200"
            : value > 0
              ? "text-rose-500"
              : "text-zinc-400"
        }`}
      >
        {value}
      </span>
    </div>
  );
}

/* ------------------------------- 履歴リスト ------------------------------ */

function HistoryList({ history }: { history: BlockResult[] }) {
  return (
    <section className="rounded-2xl border border-line-subtle bg-surface-deep p-6">
      <h2 className="text-sm font-semibold tracking-wide text-ink-dim uppercase">
        最近の記録
      </h2>
      <ul className="mt-4 divide-y divide-zinc-100 dark:divide-zinc-800/70">
        {history.slice(0, 8).map((h, i) => {
          const pos = Math.round(accuracy(h.position) * 100);
          const aud = Math.round(accuracy(h.audio) * 100);
          return (
            <li
              key={`${h.finishedAt}-${i}`}
              className="flex items-center justify-between py-2.5 text-sm"
            >
              <span className="font-mono font-semibold text-ink-soft">
                {h.n}-back
              </span>
              <span className="flex gap-4 text-ink-muted">
                <span>位置 {pos}%</span>
                <span>音 {aud}%</span>
              </span>
              <span className="text-xs text-ink-quiet">
                {new Date(h.finishedAt).toLocaleDateString("ja-JP", {
                  month: "numeric",
                  day: "numeric",
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/* ------------------------------ 共通 UI 部品 ----------------------------- */

function Header({ bestN }: { bestN: number }) {
  return (
    <header className="sticky top-0 z-20 pt-[var(--wsd-top-edge)] border-b border-line-subtle/70 bg-zinc-50/70 backdrop-blur-xl dark:bg-black/70">
      <div className="mx-auto flex w-full max-w-3xl items-center justify-between px-6 py-4">
        <Link
          href="/docs"
          className="flex items-center gap-1.5 text-sm font-medium text-ink-dim transition hover:text-ink"
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M19 12H5" />
            <path d="m12 19-7-7 7-7" />
          </svg>
          {BRAND.name}
        </Link>
        <span className="font-bold tracking-tight">N-back</span>
        <span className="text-xs text-ink-dim">
          {bestN > 0 ? `自己ベスト ${bestN}-back` : "ワーキングメモリ訓練"}
        </span>
      </div>
    </header>
  );
}

function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="inline-flex min-w-[1.6rem] items-center justify-center rounded-md border border-line-control bg-fill px-1.5 py-0.5 font-mono text-xs font-semibold text-ink-label shadow-sm">
      {children}
    </kbd>
  );
}

function SpeakerIcon({ muted }: { muted: boolean }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="inline-block align-text-bottom"
      aria-hidden="true"
    >
      <path d="M11 5 6 9H2v6h4l5 4z" />
      {muted ? (
        <path d="m23 9-6 6M17 9l6 6" />
      ) : (
        <path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a9 9 0 0 1 0 14" />
      )}
    </svg>
  );
}

function TrendArrow({ up }: { up: boolean }) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="ml-1 inline-block align-text-bottom text-ink"
      aria-hidden="true"
    >
      {up ? (
        <>
          <path d="M12 19V5" />
          <path d="m6 11 6-6 6 6" />
        </>
      ) : (
        <>
          <path d="M12 5v14" />
          <path d="m6 13 6 6 6-6" />
        </>
      )}
    </svg>
  );
}

function Stepper({
  label,
  value,
  min,
  max,
  step = 1,
  onChange,
  hint,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
  hint?: string;
}) {
  const clamp = (v: number) => Math.max(min, Math.min(max, v));
  return (
    <div>
      <div className="flex items-center justify-between gap-4">
        <div>
          <p className="font-medium">{label}</p>
          {hint && (
            <p className="mt-0.5 text-xs text-ink-dim">{hint}</p>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            onClick={() => onChange(clamp(value - step))}
            disabled={value <= min}
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-line-control text-lg font-semibold text-ink-label transition hover:bg-fill disabled:opacity-30"
          >
            −
          </button>
          <span className="w-14 text-center font-mono text-lg font-bold tabular-nums">
            {value}
          </span>
          <button
            onClick={() => onChange(clamp(value + step))}
            disabled={value >= max}
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-line-control text-lg font-semibold text-ink-label transition hover:bg-fill disabled:opacity-30"
          >
            +
          </button>
        </div>
      </div>
    </div>
  );
}

function Toggle({
  label,
  checked,
  onChange,
  hint,
  disabled = false,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  hint?: string;
  disabled?: boolean;
}) {
  return (
    <div
      className={`flex items-center justify-between gap-4 ${
        disabled ? "opacity-60" : ""
      }`}
    >
      <div>
        <p className="font-medium">{label}</p>
        {hint && (
          <p className="mt-0.5 text-xs text-ink-dim">{hint}</p>
        )}
      </div>
      <button
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative h-6 w-11 shrink-0 rounded-full transition disabled:cursor-not-allowed ${
          checked ? "bg-blue-600" : "bg-zinc-300 dark:bg-zinc-700"
        }`}
      >
        <span
          className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${
            checked ? "left-[1.375rem]" : "left-0.5"
          }`}
        />
      </button>
    </div>
  );
}
