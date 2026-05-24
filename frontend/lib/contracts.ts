import { ethers } from "ethers";

// ─── ABIs ────────────────────────────────────────────────────────────────────

export const VAULT_ABI = [
  // ERC4626 reads
  "function totalAssets() view returns (uint256)",
  "function totalSupply() view returns (uint256)",
  "function balanceOf(address) view returns (uint256)",
  "function convertToAssets(uint256 shares) view returns (uint256)",
  "function convertToShares(uint256 assets) view returns (uint256)",
  "function maxDeposit(address) view returns (uint256)",
  "function maxWithdraw(address) view returns (uint256)",
  "function previewDeposit(uint256 assets) view returns (uint256)",
  "function previewWithdraw(uint256 assets) view returns (uint256)",
  // Vault state
  "function cumulativeRoi() view returns (int256)",
  "function executionCount() view returns (uint256)",
  "function maxAllocationBps() view returns (uint256)",
  "function paused() view returns (bool)",
  "function relayer() view returns (address)",
  "function asset() view returns (address)",
  // ERC4626 writes
  "function deposit(uint256 assets, address receiver) returns (uint256)",
  "function withdraw(uint256 assets, address receiver, address owner) returns (uint256)",
  "function redeem(uint256 shares, address receiver, address owner) returns (uint256)",
  // Events
  "event Deposit(address indexed sender, address indexed owner, uint256 assets, uint256 shares)",
  "event Withdraw(address indexed sender, address indexed receiver, address indexed owner, uint256 assets, uint256 shares)",
  "event StrategyExecuted(address indexed market, bytes payload, uint256 amountIn, uint256 amountOut, int256 pnl)",
  "event StrategyFailed(address indexed market, bytes payload, string reason)",
];

export const ERC20_ABI = [
  "function balanceOf(address) view returns (uint256)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 amount) returns (bool)",
  "function decimals() view returns (uint8)",
];

// ─── Contract Factories ──────────────────────────────────────────────────────

export function getVaultContract(
  signerOrProvider: ethers.Signer | ethers.Provider
) {
  const address = process.env.NEXT_PUBLIC_VAULT_ADDRESS;
  if (!address) throw new Error("NEXT_PUBLIC_VAULT_ADDRESS not set");
  return new ethers.Contract(address, VAULT_ABI, signerOrProvider);
}

export function getUsdcContract(
  address: string,
  signerOrProvider: ethers.Signer | ethers.Provider
) {
  return new ethers.Contract(address, ERC20_ABI, signerOrProvider);
}

// ─── Types ───────────────────────────────────────────────────────────────────

export type UserPosition = {
  shares: bigint;
  sharesFormatted: string;
  usdcValue: bigint;
  usdcValueFormatted: string;
  usdcBalance: bigint;
  usdcBalanceFormatted: string;
  allowance: bigint;
};

export type TradeEvent = {
  type: "executed" | "failed";
  market: string;
  amountIn?: string;
  amountOut?: string;
  pnl?: string;
  pnlSign?: "positive" | "negative" | "neutral";
  reason?: string;
  blockNumber: number;
  txHash: string;
  timestamp?: number;
};

export type VaultStats = {
  tvl: string;
  tvlRaw: bigint;
  totalShares: string;
  cumulativeRoi: string;
  roiSign: "positive" | "negative" | "neutral";
  executionCount: number;
  maxAllocationPct: number;
  paused: boolean;
  relayer: string;
  assetAddress: string;
};

// ─── Reads ───────────────────────────────────────────────────────────────────

export async function fetchVaultStats(
  provider: ethers.Provider
): Promise<VaultStats | null> {
  try {
    const vault = getVaultContract(provider);
    const [tvlRaw, sharesRaw, roiRaw, execCount, maxBps, isPaused, relayerAddr, assetAddr] =
      await Promise.all([
        vault.totalAssets(),
        vault.totalSupply(),
        vault.cumulativeRoi(),
        vault.executionCount(),
        vault.maxAllocationBps(),
        vault.paused(),
        vault.relayer(),
        vault.asset(),
      ]);

    const zero = BigInt(0);
    const tvlNum = Number(ethers.formatUnits(tvlRaw, 6));
    const roiAbs = Number(ethers.formatUnits(roiRaw < zero ? -roiRaw : roiRaw, 6));
    const roiSigned = roiRaw < zero ? -roiAbs : roiAbs;

    return {
      tvl: tvlNum.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
      tvlRaw,
      totalShares: Number(ethers.formatUnits(sharesRaw, 6)).toLocaleString("en-US", { minimumFractionDigits: 2 }),
      cumulativeRoi: (roiSigned >= 0 ? "+" : "") + roiSigned.toFixed(2),
      roiSign: roiSigned > 0 ? "positive" : roiSigned < 0 ? "negative" : "neutral",
      executionCount: Number(execCount),
      maxAllocationPct: Number(maxBps) / 100,
      paused: isPaused,
      relayer: relayerAddr,
      assetAddress: assetAddr,
    };
  } catch {
    return null;
  }
}

export async function fetchUserPosition(
  provider: ethers.Provider,
  userAddress: string,
  assetAddress: string
): Promise<UserPosition | null> {
  try {
    const vault = getVaultContract(provider);
    const usdc = getUsdcContract(assetAddress, provider);
    const vaultAddress = process.env.NEXT_PUBLIC_VAULT_ADDRESS!;

    const [shares, usdcBal, allowanceRaw] = await Promise.all([
      vault.balanceOf(userAddress),
      usdc.balanceOf(userAddress),
      usdc.allowance(userAddress, vaultAddress),
    ]);

    const usdcValue = shares > BigInt(0)
      ? await vault.convertToAssets(shares)
      : BigInt(0);

    return {
      shares,
      sharesFormatted: Number(ethers.formatUnits(shares, 6)).toLocaleString("en-US", { minimumFractionDigits: 4 }),
      usdcValue,
      usdcValueFormatted: Number(ethers.formatUnits(usdcValue, 6)).toLocaleString("en-US", { minimumFractionDigits: 2 }),
      usdcBalance: usdcBal,
      usdcBalanceFormatted: Number(ethers.formatUnits(usdcBal, 6)).toLocaleString("en-US", { minimumFractionDigits: 2 }),
      allowance: allowanceRaw,
    };
  } catch {
    return null;
  }
}

// ─── Writes ──────────────────────────────────────────────────────────────────

export async function approveUsdc(
  signer: ethers.Signer,
  assetAddress: string,
  amount: bigint
): Promise<ethers.TransactionReceipt | null> {
  const usdc = getUsdcContract(assetAddress, signer);
  const vaultAddress = process.env.NEXT_PUBLIC_VAULT_ADDRESS!;
  const tx = await usdc.approve(vaultAddress, amount);
  return tx.wait();
}

export async function depositUsdc(
  signer: ethers.Signer,
  assets: bigint,
  receiver: string
): Promise<ethers.TransactionReceipt | null> {
  const vault = getVaultContract(signer);
  const tx = await vault.deposit(assets, receiver);
  return tx.wait();
}

export async function withdrawUsdc(
  signer: ethers.Signer,
  assets: bigint,
  receiver: string,
  owner: string
): Promise<ethers.TransactionReceipt | null> {
  const vault = getVaultContract(signer);
  const tx = await vault.withdraw(assets, receiver, owner);
  return tx.wait();
}

export async function redeemShares(
  signer: ethers.Signer,
  shares: bigint,
  receiver: string,
  owner: string
): Promise<ethers.TransactionReceipt | null> {
  const vault = getVaultContract(signer);
  const tx = await vault.redeem(shares, receiver, owner);
  return tx.wait();
}

// ─── Event History ───────────────────────────────────────────────────────────

export async function fetchTradeHistory(
  provider: ethers.Provider,
  fromBlock: number = 0
): Promise<TradeEvent[]> {
  try {
    const vault = getVaultContract(provider);
    const currentBlock = await provider.getBlockNumber();
    const lookback = Math.max(fromBlock, currentBlock - 2000);

    const [executed, failed] = await Promise.all([
      vault.queryFilter(vault.filters.StrategyExecuted(), lookback),
      vault.queryFilter(vault.filters.StrategyFailed(), lookback),
    ]);

    const zero = BigInt(0);

    const executedEvents: TradeEvent[] = executed.map((e: any) => {
      const pnlRaw: bigint = e.args.pnl;
      const pnlNum = Number(ethers.formatUnits(
        pnlRaw < zero ? -pnlRaw : pnlRaw, 6
      ));
      const pnlSigned = pnlRaw < zero ? -pnlNum : pnlNum;
      return {
        type: "executed",
        market: e.args.market,
        amountIn: Number(ethers.formatUnits(e.args.amountIn, 6)).toFixed(2),
        amountOut: Number(ethers.formatUnits(e.args.amountOut, 6)).toFixed(2),
        pnl: (pnlSigned >= 0 ? "+" : "") + pnlSigned.toFixed(2),
        pnlSign: pnlSigned > 0 ? "positive" : pnlSigned < 0 ? "negative" : "neutral",
        blockNumber: e.blockNumber,
        txHash: e.transactionHash,
      };
    });

    const failedEvents: TradeEvent[] = failed.map((e: any) => ({
      type: "failed",
      market: e.args.market,
      reason: e.args.reason,
      blockNumber: e.blockNumber,
      txHash: e.transactionHash,
    }));

    return [...executedEvents, ...failedEvents].sort(
      (a, b) => b.blockNumber - a.blockNumber
    );
  } catch {
    return [];
  }
}
