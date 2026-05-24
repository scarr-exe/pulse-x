"use client";

import { useState, useEffect } from "react";
import { ethers } from "ethers";
import { useWallet } from "../lib/wallet-context";
import {
  approveUsdc,
  depositUsdc,
  redeemShares,
  fetchUserPosition,
  UserPosition,
} from "../lib/contracts";

type Tab = "deposit" | "withdraw";
type TxState = "idle" | "approving" | "depositing" | "withdrawing" | "success" | "error";

export function DepositWithdrawPanel({
  assetAddress,
  onSuccess,
}: {
  assetAddress: string | null;
  onSuccess: () => void;
}) {
  const { signer, provider, address, isCorrectChain } = useWallet();
  const [tab, setTab] = useState<Tab>("deposit");
  const [input, setInput] = useState("");
  const [position, setPosition] = useState<UserPosition | null>(null);
  const [txState, setTxState] = useState<TxState>("idle");
  const [txHash, setTxHash] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  // Load user position
  useEffect(() => {
    if (!provider || !address || !assetAddress) return;
    fetchUserPosition(provider, address, assetAddress).then(setPosition);
    const id = setInterval(
      () => fetchUserPosition(provider, address, assetAddress).then(setPosition),
      6000
    );
    return () => clearInterval(id);
  }, [provider, address, assetAddress]);

  const inputAmount = parseFloat(input || "0");
  const isValidInput = inputAmount > 0 && !isNaN(inputAmount);

  const needsApproval =
    tab === "deposit" &&
    isValidInput &&
    position !== null &&
    position.allowance < ethers.parseUnits(input || "0", 6);

  async function handleDeposit() {
    if (!signer || !address || !assetAddress || !isValidInput) return;
    setErrMsg(null);
    setTxHash(null);

    try {
      const amount = ethers.parseUnits(input, 6);

      if (needsApproval) {
        setTxState("approving");
        await approveUsdc(signer, assetAddress, amount);
      }

      setTxState("depositing");
      const receipt = await depositUsdc(signer, amount, address);
      setTxHash(receipt?.hash ?? null);
      setTxState("success");
      setInput("");
      onSuccess();
    } catch (err: any) {
      setErrMsg(err?.reason ?? err?.message ?? "Transaction failed");
      setTxState("error");
    }
  }

  async function handleWithdraw() {
    if (!signer || !address || !position) return;
    setErrMsg(null);
    setTxHash(null);

    try {
      setTxState("withdrawing");
      // Redeem all shares
      const receipt = await redeemShares(
        signer,
        position.shares,
        address,
        address
      );
      setTxHash(receipt?.hash ?? null);
      setTxState("success");
      setInput("");
      onSuccess();
    } catch (err: any) {
      setErrMsg(err?.reason ?? err?.message ?? "Transaction failed");
      setTxState("error");
    }
  }

  const isLoading =
    txState === "approving" ||
    txState === "depositing" ||
    txState === "withdrawing";

  const btnLabel = () => {
    if (tab === "deposit") {
      if (txState === "approving") return "Approving mUSDC..."
      if (txState === "depositing") return "Depositing..."
      if (needsApproval) return "Approve + Deposit"
      return "Deposit"
    }
    if (txState === "withdrawing") return "Withdrawing..."
    return "Withdraw All"
  };

  if (!address) {
    return (
      <div className="panel">
        <div className="section-header">Deposit / Withdraw</div>
        <p style={{ color: "var(--ink-dim)", fontSize: 11, paddingTop: 8 }}>
          Connect your wallet to deposit or withdraw.
        </p>
      </div>
    );
  }

  if (!isCorrectChain) {
    return (
      <div className="panel">
        <div className="section-header">Deposit / Withdraw</div>
        <p style={{ color: "var(--danger)", fontSize: 11, paddingTop: 8 }}>
          Switch to XLayer Testnet to continue.
        </p>
      </div>
    );
  }

  if (!assetAddress) {
    return (
      <div className="panel">
        <div className="section-header">Deposit / Withdraw</div>
        <p style={{ color: "var(--ink-dim)", fontSize: 11, paddingTop: 8 }}>
          Set NEXT_PUBLIC_VAULT_ADDRESS in .env.local
        </p>
      </div>
    );
  }

  return (
    <div className="panel">
      <div className="section-header">Deposit / Withdraw</div>

      {/* Tab */}
      <div className="mode-toggle" style={{ marginBottom: 20 }}>
        <button
          className={`mode-btn ${tab === "deposit" ? "active" : ""}`}
          onClick={() => { setTab("deposit"); setTxState("idle"); setErrMsg(null); }}
        >
          Deposit
        </button>
        <button
          className={`mode-btn ${tab === "withdraw" ? "active" : ""}`}
          onClick={() => { setTab("withdraw"); setTxState("idle"); setErrMsg(null); }}
        >
          Withdraw
        </button>
      </div>

      {/* Position summary */}
      {position && (
        <div style={{ marginBottom: 20 }}>
          <div className="data-row">
            <span className="data-label">Wallet mUSDC</span>
            <span className="data-dots" />
            <span className="data-value">{position.usdcBalanceFormatted}</span>
          </div>
          <div className="data-row">
            <span className="data-label">Your Shares</span>
            <span className="data-dots" />
            <span className="data-value signal">{position.sharesFormatted}</span>
          </div>
          <div className="data-row">
            <span className="data-label">Share Value</span>
            <span className="data-dots" />
            <span className="data-value positive">{position.usdcValueFormatted} mUSDC</span>
          </div>
        </div>
      )}

      {/* Input */}
      {tab === "deposit" && (
        <div style={{ marginBottom: 16 }}>
          <div style={{
            fontSize: 9,
            letterSpacing: "0.14em",
            textTransform: "uppercase",
            color: "var(--ink-dim)",
            marginBottom: 8,
          }}>
            Amount (mUSDC)
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <input
              type="number"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="0.00"
              className="vault-input"
              disabled={isLoading}
            />
            <button
              className="mode-btn"
              style={{ border: "1px solid var(--border-hi)", flexShrink: 0 }}
              onClick={() =>
                position &&
                setInput(ethers.formatUnits(position.usdcBalance, 6))
              }
            >
              Max
            </button>
          </div>
        </div>
      )}

      {tab === "withdraw" && position && (
        <div style={{ marginBottom: 16 }}>
          <div style={{
            padding: "12px",
            border: "1px solid var(--border-hi)",
            fontSize: 11,
            color: "var(--ink-mid)",
            lineHeight: 1.8,
          }}>
            Redeem all <span style={{ color: "var(--signal)" }}>{position.sharesFormatted}</span> shares
            <br />
            Receive ≈ <span style={{ color: "var(--positive)" }}>{position.usdcValueFormatted} mUSDC</span>
          </div>
        </div>
      )}

      {/* Action button */}
      <button
        className={`action-btn ${isLoading ? "loading" : ""}`}
        onClick={tab === "deposit" ? handleDeposit : handleWithdraw}
        disabled={isLoading || (tab === "deposit" && !isValidInput) || (tab === "withdraw" && (!position || position.shares === BigInt(0)))}
      >
        {btnLabel()}
      </button>

      {/* Status */}
      {txState === "success" && txHash && (
        <div style={{ marginTop: 12, fontSize: 10, color: "var(--positive)", letterSpacing: "0.06em" }}>
          ▪ Confirmed —{" "}
          <a
            href={`https://www.oklink.com/xlayer-test/tx/${txHash}`}
            target="_blank"
            rel="noreferrer"
            style={{ color: "var(--signal)", textDecoration: "none" }}
          >
            {txHash.slice(0, 10)}...{txHash.slice(-6)}
          </a>
        </div>
      )}

      {txState === "error" && errMsg && (
        <div style={{ marginTop: 12, fontSize: 10, color: "var(--danger)", letterSpacing: "0.06em" }}>
          ▪ {errMsg}
        </div>
      )}
    </div>
  );
}
