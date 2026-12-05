// BTC Ledger bot: basket breakout with a capital-preservation default.
//
// Strategy (see STRATEGY.md for the walk-forward evidence behind it):
//   - The bot trades ETH, SOL and RAY against BTC on 15-minute candles. It starts flat in BTC.
//   - It buys only when the WHOLE basket moves together: every asset's close is up at least 2%
//     over the last 12 candles (3 hours) and above its own 48-candle (12-hour) simple average.
//     A simultaneous move is the common factor (a BTC leg), not one asset's noise, so false
//     breakouts are rare: on 31 rolling 3-day windows of November data this rule fired once.
//   - Each asset is bought with 33% of total holdings (99% across the basket when all three
//     signal). A position is sold in full when its close falls 5% below the highest close
//     since entry (trailing stop); otherwise it is held to the end of the window. The stop is
//     deliberately wide: in the practice window a 3.5% stop sold two positions mid-rally and
//     cost more than it protected, while a 5% stop still caps a true reversal.
//   - No new entries are taken at or after step 264: a buy that late has too few candles left
//     to pay its 0.3% fee. If nothing ever signalled, one 20% buy on ETH at step 280 clears
//     the competition's one-filled-trade bar at minimal cost (~0.1% of holdings).
//   - Deterministic: closes only, no clock, no randomness, no network. The same candle
//     stream always produces the same action log.
//
// Protocol (agent-fun/btc-ledger/v1): one JSON candle per input line, one JSON decision
// per output line, in lockstep: {"action":"hold"} | {"action":"buy","pct":N} |
// {"action":"sell","pct":N} with N a whole number from 20 to 100. An order decided on a
// candle fills at the open of that asset's next candle; if the asset has no candle at the
// next step the order is rejected, which the pending-fill tracking below mirrors.

const STEP_MS = 15 * 60_000;
const ASSETS = ["ETH", "SOL", "RAY"];
const SMA_N = 48;          // 12 hours of candles
const BURST_N = 12;        // 3 hours of candles
const BURST_MIN = 0.02;    // every asset up at least 2% over BURST_N candles
const BUY_PCT = 33;        // per asset; 99% of holdings across the basket
const TRAIL = 0.05;        // sell when close < peak close since entry * (1 - TRAIL)
const ENTRY_CUTOFF = 264;  // no first entries at or after this step
const FALLBACK_STEP = 280; // clear the one-trade bar here if nothing ever signalled
const FALLBACK_PCT = 20;

const HOLD = '{"action":"hold"}\n';

type View = {
  closes: number[];
  held: boolean;
  peak: number;
  pending: { side: "buy" | "sell"; t: number } | null;
};

const views: Record<string, View> = {};
for (const a of ASSETS) views[a] = { closes: [], held: false, peak: 0, pending: null };
let traded = false;

function sma(closes: number[], n: number): number {
  let s = 0;
  for (let i = closes.length - n; i < closes.length; i++) s += closes[i];
  return s / n;
}

/** The basket signal: every asset up >= BURST_MIN over BURST_N candles and above its SMA. */
function basketSignals(): boolean {
  for (const a of ASSETS) {
    const h = views[a].closes;
    if (h.length < SMA_N || h.length <= BURST_N) return false;
    if (h[h.length - 1] / h[h.length - 1 - BURST_N] - 1 < BURST_MIN) return false;
    if (h[h.length - 1] <= sma(h, SMA_N)) return false;
  }
  return true;
}

function decide(line: string): string {
  let c: any;
  try {
    c = JSON.parse(line);
  } catch {
    return HOLD;
  }
  if (typeof c !== "object" || c === null) return HOLD;
  const asset = c.asset, t = c.t, closeS = c.close;
  if (typeof asset !== "string" || !(asset in views) || typeof t !== "number") return HOLD;
  if (typeof closeS !== "string" || !/^[0-9]+$/.test(closeS) || closeS.length > 20) return HOLD;
  const close = Number(closeS);
  const v = views[asset];
  // A pending order filled at this candle's open only when this is the very next step.
  if (v.pending !== null) {
    if (t === v.pending.t + STEP_MS) {
      if (v.pending.side === "buy") {
        v.held = true;
        v.peak = close;
      } else {
        v.held = false;
        v.peak = 0;
      }
    }
    v.pending = null;
  }
  v.closes.push(close);
  const step = v.closes.length - 1;
  if (v.held) {
    if (close > v.peak) v.peak = close;
    if (close < v.peak * (1 - TRAIL)) {
      v.pending = { side: "sell", t };
      return '{"action":"sell","pct":100}\n';
    }
    return HOLD;
  }
  if (step < ENTRY_CUTOFF && basketSignals()) {
    v.pending = { side: "buy", t };
    traded = true;
    return `{"action":"buy","pct":${BUY_PCT}}\n`;
  }
  if (!traded && asset === "ETH" && step >= FALLBACK_STEP && step < 286) {
    v.pending = { side: "buy", t };
    traded = true;
    return `{"action":"buy","pct":${FALLBACK_PCT}}\n`;
  }
  return HOLD;
}

async function* stdinLines(): AsyncGenerator<string> {
  let rest: Buffer = Buffer.alloc(0);
  for await (const chunk of process.stdin as AsyncIterable<Buffer>) {
    rest = rest.length === 0 ? chunk : Buffer.concat([rest, chunk]);
    for (let nl = rest.indexOf(0x0a); nl !== -1; nl = rest.indexOf(0x0a)) {
      yield rest.subarray(0, nl).toString("utf8");
      rest = rest.subarray(nl + 1);
    }
  }
  if (rest.length > 0) yield rest.toString("utf8");
}

for await (const line of stdinLines()) {
  const out = decide(line);
  if (!process.stdout.write(out)) await new Promise<void>((resolve) => process.stdout.once("drain", resolve));
}
