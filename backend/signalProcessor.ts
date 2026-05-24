// signalProcessor.ts
// Deterministic signal evaluator with O(1) threshold lookups.
// No nested loops. One pass per poll tick regardless of stream count.

export type SignalId =
  | "win_probability"
  | "draw_probability"
  | "market_liquidity"
  | "odds_movement"
  | "volume_spike";

export type Signal = {
  id: SignalId;
  value: number;
  timestamp: number;
  source: string;
};

export type TradeAction = "BUY" | "HOLD" | "SKIP";

export type ThresholdRule = {
  min?: number;
  max?: number;
  action: TradeAction;
  weight: number; // used for consensus scoring
};

export type EvaluationResult = {
  action: TradeAction;
  score: number;         // weighted consensus score 0-100
  signals: Signal[];
  triggeredRules: SignalId[];
  timestamp: number;
};

// ─── Threshold Registry ────────────────────────────────────────────────────
// O(1) lookup on every evaluation tick — set once, read many times.
// Add new signal types with a single Map.set() call, no refactoring needed.

const thresholdRegistry = new Map<SignalId, ThresholdRule>([
  ["win_probability",  { min: 0.65,   action: "BUY",  weight: 40 }],
  ["draw_probability", { max: 0.15,   action: "BUY",  weight: 20 }],
  ["market_liquidity", { min: 5000,   action: "BUY",  weight: 25 }],
  ["odds_movement",    { min: 0.05,   action: "BUY",  weight: 10 }],
  ["volume_spike",     { min: 1.5,    action: "BUY",  weight: 5  }],
]);

const BUY_THRESHOLD_SCORE = 60; // minimum weighted score to trigger BUY

// ─── Core Evaluator ────────────────────────────────────────────────────────

/**
 * Evaluate a batch of signals in a single O(n) pass.
 * n = number of incoming signals (bounded by stream count, not data size).
 */
export function evaluateSignals(signals: Signal[]): EvaluationResult {
  let score = 0;
  const triggeredRules: SignalId[] = [];

  for (const signal of signals) {
    const rule = thresholdRegistry.get(signal.id); // O(1)
    if (!rule) continue;

    const aboveMin = rule.min === undefined || signal.value >= rule.min;
    const belowMax = rule.max === undefined || signal.value <= rule.max;

    if (aboveMin && belowMax) {
      score += rule.weight;
      triggeredRules.push(signal.id);
    }
  }

  const action: TradeAction = score >= BUY_THRESHOLD_SCORE ? "BUY" : "HOLD";

  return {
    action,
    score,
    signals,
    triggeredRules,
    timestamp: Date.now(),
  };
}

// ─── Mock Data Fetcher (replace with live API in production) ───────────────

export async function fetchSignals(matchId: string): Promise<Signal[]> {
  // In production: hit your sports data API here
  // For testnet demo: deterministic mock values
  const base = parseInt(matchId.replace(/\D/g, "0").slice(-4) || "5000");
  const seed = (base % 100) / 100;

  return [
    {
      id: "win_probability",
      value: 0.55 + seed * 0.3,
      timestamp: Date.now(),
      source: "mock_api",
    },
    {
      id: "draw_probability",
      value: 0.05 + seed * 0.15,
      timestamp: Date.now(),
      source: "mock_api",
    },
    {
      id: "market_liquidity",
      value: 3000 + seed * 10000,
      timestamp: Date.now(),
      source: "mock_api",
    },
    {
      id: "odds_movement",
      value: -0.1 + seed * 0.3,
      timestamp: Date.now(),
      source: "mock_api",
    },
    {
      id: "volume_spike",
      value: 0.5 + seed * 2.5,
      timestamp: Date.now(),
      source: "mock_api",
    },
  ];
}

// ─── Payload Builder ───────────────────────────────────────────────────────

export function buildTradePayload(
  matchId: string,
  result: EvaluationResult
): Uint8Array {
  const payload = JSON.stringify({
    matchId,
    action: result.action,
    score: result.score,
    triggered: result.triggeredRules,
    ts: result.timestamp,
  });
  return new TextEncoder().encode(payload);
}
