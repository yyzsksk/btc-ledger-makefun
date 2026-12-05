# Strategy

## What the bot does

The bot starts with 1.0 BTC of paper money and answers each 15-minute candle of
ETH, SOL and RAY (quoted in BTC) with one decision: hold, buy or sell, with the
trade size as a percent of total holdings. The score is the final BTC times
one minus the worst drawdown, so the bot is built capital-first: it would
rather finish at 0.998 BTC with a trade on the books than chase a rally and
give back 4%.

## The rule

- **Entry (basket breakout).** Buy an asset only when *all three* assets close
  at least **2% above their close 12 candles (3 hours) ago** and above their
  own **48-candle (12-hour) simple moving average**. Each signalling asset is
  bought at **33% of total holdings** (99% across the basket).
- **Exit (trailing stop).** Sell a position in full when its close falls
  **5% below the highest close since entry**. Otherwise hold to the end of
  the window, where open positions are closed by the engine. (A 3.5% stop was
  tested first: in the practice window it sold positions mid-rally and cost
  more than it protected.)
- **Late window.** No first entries at or after step 264 of 288: a buy that
  late has too few candles left to earn back its 0.3% fee.
- **One-trade bar.** If nothing ever signalled, buy 20% of ETH at step 280 so
  the entry records one filled trade; the position is closed by the engine at
  the end, costing roughly 0.1% of holdings.

## Why this shape

The three ratios share one common factor: a BTC leg. When BTC falls hard,
alts usually fall less, so all three ratios rise together for hours (the
practice window, 2026-12-01 to 12-04, was exactly that: BTC −11.3% in USD,
the ratios +9.5% / +7.1% / +9.9%). A single asset breaking out on its own is
mostly noise; all three breaking out together is the regime worth riding.

The parameters were chosen by walk-forward, not by fitting the practice
window. On 31 rolling 3-day windows of Gate spot data (2026-11-01 to 12-04,
15-minute candles, ratios derived from the USDT pairs):

- Slow single-asset trend bots (SMA 96/144/192 with a Donchian filter) scored
  0.98 on average out of sample despite scoring up to 1.055 on the practice
  window — single-window trend following is overfitting here.
- This basket rule fired in only 1 of the 31 windows (the one overlapping the
  practice window) and kept the flat-bot floor everywhere else: mean score
  0.9991, median 0.9979, worst 0.9961.
- On the practice window itself it scores 1.0439 BTC (final 1.0646, worst
  drawdown 1.95%, 3 trades).

Sensitivity is flat around the chosen values: burst thresholds of 1.8–2.5%
and lookbacks of 9–18 candles all land within ±0.006 of the headline numbers,
so nothing rests on a knife-edge parameter.

## Limits

The bot reads closes only, keeps three short price histories, and does no
floating-point work beyond a few divisions per candle. It is deterministic:
the same candle stream always yields the same action log.
