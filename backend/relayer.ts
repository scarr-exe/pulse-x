// relayer.ts
// Permissioned relayer for StrategyVault on XLayer.
// Polls signal processor, evaluates thresholds, submits executeStrategy txs.

import { ethers } from "ethers";
import * as dotenv from "dotenv";
import {
  evaluateSignals,
  fetchSignals,
  buildTradePayload,
} from "./signalProcessor";

dotenv.config();

// ─── Config ───────────────────────────────────────────────────────────────

const RPC_URL         = process.env.XLAYER_TESTNET_RPC ?? "https://testrpc.xlayer.tech";
const PRIVATE_KEY     = process.env.RELAYER_PRIVATE_KEY!;
const VAULT_ADDRESS   = process.env.STRATEGY_VAULT_ADDRESS!;
const MARKET_ADDRESS  = process.env.MOCK_PREDICTION_MARKET_ADDRESS!;

const GAS_THRESHOLD = ethers.parseEther(
  process.env.RELAYER_GAS_THRESHOLD_ETH ?? "0.05"
);
const POLL_INTERVAL_MS = parseInt(process.env.POLL_INTERVAL_MS ?? "5000");
const TRADE_AMOUNT_USDC = process.env.TRADE_AMOUNT_USDC ?? "100"; // per execution

// Live match IDs to monitor — extend this list for the demo
const MATCH_IDS = ["match_001", "match_002", "match_003"];

// ─── ABI (minimal — only what the relayer calls) ──────────────────────────

const VAULT_ABI = [
  "function executeStrategy(address market, bytes calldata payload, uint256 amount) external",
  "function totalAssets() view returns (uint256)",
  "function paused() view returns (bool)",
  "function maxAllocationBps() view returns (uint256)",
];

// ─── RPC Retry ────────────────────────────────────────────────────────────

async function withRetry<T>(
  fn: () => Promise<T>,
  label: string,
  retries = 4,
  baseDelayMs = 500
): Promise<T> {
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fn();
    } catch (err: any) {
      const isRateLimit =
        err?.code === 429 ||
        err?.status === 429 ||
        err?.message?.toLowerCase().includes("rate limit") ||
        err?.message?.toLowerCase().includes("too many requests");

      if (isRateLimit && attempt < retries) {
        const delay = baseDelayMs * 2 ** attempt;
        console.warn(
          `[RPC][${label}] Rate limit hit. Retry ${attempt + 1}/${retries} in ${delay}ms`
        );
        await sleep(delay);
        continue;
      }

      if (attempt < retries) {
        const delay = baseDelayMs * 2 ** attempt;
        console.warn(
          `[RPC][${label}] Error: ${err?.message}. Retry ${attempt + 1}/${retries} in ${delay}ms`
        );
        await sleep(delay);
        continue;
      }

      throw err;
    }
  }
  throw new Error(`[${label}] Max retries exceeded`);
}

// ─── Gas Check ────────────────────────────────────────────────────────────

async function checkRelayerBalance(
  provider: ethers.Provider,
  address: string
): Promise<bigint> {
  const balance = await withRetry(
    () => provider.getBalance(address),
    "getBalance"
  );

  if (balance < GAS_THRESHOLD) {
    console.warn(
      `\n⚠ [RELAYER WARNING] Gas balance critical: ${ethers.formatEther(balance)} OKB` +
        `\n  Wallet: ${address}` +
        `\n  Threshold: ${ethers.formatEther(GAS_THRESHOLD)} OKB` +
        `\n  Fund this wallet before the next execution cycle.\n`
    );
  } else {
    console.log(
      `[RELAYER] Gas balance OK: ${ethers.formatEther(balance)} OKB`
    );
  }

  return balance;
}

// ─── Gas Estimation ───────────────────────────────────────────────────────

async function estimateGasWithBuffer(
  vault: ethers.Contract,
  marketAddress: string,
  payload: Uint8Array,
  amount: bigint
): Promise<bigint> {
  const estimate = await withRetry(
    () => vault.executeStrategy.estimateGas(marketAddress, payload, amount),
    "estimateGas"
  );
  // 20% buffer for XLayer gas fluctuations
  return (estimate * 120n) / 100n;
}

// ─── Strategy Executor ────────────────────────────────────────────────────

async function executeForMatch(
  vault: ethers.Contract,
  matchId: string,
  tradeAmount: bigint
): Promise<void> {
  console.log(`\n[SIGNAL] Fetching signals for ${matchId}...`);

  const signals = await fetchSignals(matchId);
  const result = evaluateSignals(signals);

  console.log(
    `[SIGNAL] ${matchId} | Score: ${result.score} | Action: ${result.action}` +
      ` | Triggered: [${result.triggeredRules.join(", ")}]`
  );

  if (result.action !== "BUY") {
    console.log(`[RELAYER] HOLD — no trade submitted for ${matchId}`);
    return;
  }

  // Check vault is live and has room for this allocation
  const [isPaused, totalAssets, maxBps] = await Promise.all([
    withRetry(() => vault.paused(), "paused"),
    withRetry(() => vault.totalAssets(), "totalAssets"),
    withRetry(() => vault.maxAllocationBps(), "maxAllocationBps"),
  ]);

  if (isPaused) {
    console.warn("[RELAYER] Vault is paused — skipping execution");
    return;
  }

  const maxAllowed = (BigInt(totalAssets) * BigInt(maxBps)) / 10000n;
  if (tradeAmount > maxAllowed) {
    console.warn(
      `[RELAYER] Trade amount ${ethers.formatUnits(tradeAmount, 6)} USDC exceeds` +
        ` max allocation ${ethers.formatUnits(maxAllowed, 6)} USDC — skipping`
    );
    return;
  }

  const payload = buildTradePayload(matchId, result);

  try {
    const gasLimit = await estimateGasWithBuffer(
      vault,
      MARKET_ADDRESS,
      payload,
      tradeAmount
    );

    const tx = await withRetry(
      () =>
        vault.executeStrategy(MARKET_ADDRESS, payload, tradeAmount, {
          gasLimit,
        }),
      "executeStrategy"
    );

    console.log(`[RELAYER] Tx submitted: ${tx.hash}`);
    const receipt = await tx.wait();
    console.log(
      `[RELAYER] Confirmed in block ${receipt?.blockNumber} — gas used: ${receipt?.gasUsed}`
    );
  } catch (err: any) {
    console.error(`[RELAYER] Execution failed for ${matchId}: ${err.message}`);
  }
}

// ─── Main Polling Loop ────────────────────────────────────────────────────

async function startRelayer(): Promise<void> {
  if (!PRIVATE_KEY) throw new Error("RELAYER_PRIVATE_KEY not set in .env");
  if (!VAULT_ADDRESS) throw new Error("STRATEGY_VAULT_ADDRESS not set in .env");
  if (!MARKET_ADDRESS)
    throw new Error("MOCK_PREDICTION_MARKET_ADDRESS not set in .env");

  const provider = new ethers.JsonRpcProvider(RPC_URL);
  const wallet = new ethers.Wallet(PRIVATE_KEY, provider);
  const vault = new ethers.Contract(VAULT_ADDRESS, VAULT_ABI, wallet);

  console.log(`\n[RELAYER] Starting on ${RPC_URL}`);
  console.log(`[RELAYER] Wallet: ${wallet.address}`);
  console.log(`[RELAYER] Vault:  ${VAULT_ADDRESS}`);
  console.log(`[RELAYER] Market: ${MARKET_ADDRESS}`);
  console.log(`[RELAYER] Poll interval: ${POLL_INTERVAL_MS}ms\n`);

  const tradeAmount = ethers.parseUnits(TRADE_AMOUNT_USDC, 6);

  const tick = async () => {
    console.log(`\n─── Tick @ ${new Date().toISOString()} ───────────────────`);

    // Gas check at top of every cycle
    const gasBalance = await checkRelayerBalance(provider, wallet.address);
    if (gasBalance === 0n) {
      console.error("[RELAYER] Zero gas balance — skipping this tick");
      return;
    }

    // Single O(n) evaluation pass across all match IDs
    for (const matchId of MATCH_IDS) {
      await executeForMatch(vault, matchId, tradeAmount);
    }
  };

  // Run immediately, then on interval
  await tick();
  setInterval(tick, POLL_INTERVAL_MS);
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

startRelayer().catch((err) => {
  console.error("[RELAYER] Fatal:", err);
  process.exit(1);
});
