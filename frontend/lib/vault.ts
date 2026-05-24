// lib/vault.ts
// Read-only vault data for the dashboard.
// All calls use the public RPC — no private keys in the frontend.

import { ethers } from "ethers";

const VAULT_ABI = [
  "function totalAssets() view returns (uint256)",
  "function totalSupply() view returns (uint256)",
  "function cumulativeRoi() view returns (int256)",
  "function executionCount() view returns (uint256)",
  "function maxAllocationBps() view returns (uint256)",
  "function paused() view returns (bool)",
  "function relayer() view returns (address)",
];

export type VaultStats = {
  tvl: string;           // formatted USDC
  totalShares: string;
  cumulativeRoi: string; // formatted USDC (can be negative)
  roiSign: "positive" | "negative" | "neutral";
  executionCount: number;
  maxAllocationPct: number;
  paused: boolean;
  relayer: string;
  lastUpdated: number;
};

export type SimSignal = {
  id: string;
  label: string;
  value: number;
  unit: string;
  threshold: number;
  triggered: boolean;
};

function getProvider(): ethers.JsonRpcProvider {
  return new ethers.JsonRpcProvider(
    process.env.NEXT_PUBLIC_XLAYER_RPC ?? "https://testrpc.xlayer.tech"
  );
}

export async function fetchVaultStats(): Promise<VaultStats | null> {
  const address = process.env.NEXT_PUBLIC_VAULT_ADDRESS;
  if (!address) return null;

  try {
    const provider = getProvider();
    const vault = new ethers.Contract(address, VAULT_ABI, provider);

    const [tvlRaw, sharesRaw, roiRaw, execCount, maxBps, isPaused, relayerAddr] =
      await Promise.all([
        vault.totalAssets(),
        vault.totalSupply(),
        vault.cumulativeRoi(),
        vault.executionCount(),
        vault.maxAllocationBps(),
        vault.paused(),
        vault.relayer(),
      ]);

    const tvlNum = Number(ethers.formatUnits(tvlRaw, 6));
    const zero = BigInt(0);
    const roiNum = Number(ethers.formatUnits(roiRaw < zero ? -roiRaw : roiRaw, 6));
    const roiSigned = roiRaw < zero ? -roiNum : roiNum;

    return {
      tvl: tvlNum.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
      totalShares: ethers.formatUnits(sharesRaw, 6),
      cumulativeRoi: (roiSigned >= 0 ? "+" : "") + roiSigned.toFixed(2),
      roiSign: roiSigned > 0 ? "positive" : roiSigned < 0 ? "negative" : "neutral",
      executionCount: Number(execCount),
      maxAllocationPct: Number(maxBps) / 100,
      paused: isPaused,
      relayer: relayerAddr,
      lastUpdated: Date.now(),
    };
  } catch {
    return null;
  }
}

// ─── Simulation Mode — deterministic mock data ─────────────────────────────

export function getSimSignals(tick: number): SimSignal[] {
  const t = tick * 0.15;
  return [
    {
      id: "win_probability",
      label: "WIN PROBABILITY",
      value: parseFloat((0.55 + Math.sin(t) * 0.2).toFixed(3)),
      unit: "",
      threshold: 0.65,
      triggered: 0.55 + Math.sin(t) * 0.2 >= 0.65,
    },
    {
      id: "draw_probability",
      label: "DRAW PROBABILITY",
      value: parseFloat((0.1 + Math.cos(t) * 0.08).toFixed(3)),
      unit: "",
      threshold: 0.15,
      triggered: 0.1 + Math.cos(t) * 0.08 <= 0.15,
    },
    {
      id: "market_liquidity",
      label: "MARKET LIQUIDITY",
      value: parseFloat((5000 + Math.sin(t * 0.7) * 3000).toFixed(0)),
      unit: "$",
      threshold: 5000,
      triggered: 5000 + Math.sin(t * 0.7) * 3000 >= 5000,
    },
    {
      id: "odds_movement",
      label: "ODDS MOVEMENT",
      value: parseFloat((Math.sin(t * 1.3) * 0.15).toFixed(4)),
      unit: "",
      threshold: 0.05,
      triggered: Math.sin(t * 1.3) * 0.15 >= 0.05,
    },
    {
      id: "volume_spike",
      label: "VOLUME SPIKE",
      value: parseFloat((1 + Math.abs(Math.cos(t * 0.9)) * 2).toFixed(2)),
      unit: "x",
      threshold: 1.5,
      triggered: 1 + Math.abs(Math.cos(t * 0.9)) * 2 >= 1.5,
    },
  ];
}

export function getSimScore(signals: SimSignal[]): number {
  const weights: Record<string, number> = {
    win_probability: 40,
    draw_probability: 20,
    market_liquidity: 25,
    odds_movement: 10,
    volume_spike: 5,
  };
  return signals
    .filter((s) => s.triggered)
    .reduce((acc, s) => acc + (weights[s.id] ?? 0), 0);
}
