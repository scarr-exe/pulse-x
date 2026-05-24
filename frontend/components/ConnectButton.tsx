"use client";

import { useWallet } from "../lib/wallet-context";

export function ConnectButton() {
  const {
    address,
    shortAddress,
    isConnecting,
    isCorrectChain,
    chainId,
    error,
    connect,
    disconnect,
    switchChain,
  } = useWallet();

  if (!address) {
    return (
      <button
        className="connect-btn"
        onClick={connect}
        disabled={isConnecting}
      >
        {isConnecting ? "Connecting..." : "Connect Wallet"}
      </button>
    );
  }

  if (!isCorrectChain) {
    return (
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <span style={{ fontSize: 10, color: "var(--danger)", letterSpacing: "0.08em" }}>
          Wrong network (chain {chainId})
        </span>
        <button className="connect-btn danger" onClick={switchChain}>
          Switch to XLayer
        </button>
      </div>
    );
  }

  return (
    <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
      <span
        style={{
          fontSize: 10,
          letterSpacing: "0.08em",
          color: "var(--ink-mid)",
          fontFamily: "var(--font-mono)",
        }}
      >
        {shortAddress}
      </span>
      <button
        className="connect-btn ghost"
        onClick={disconnect}
      >
        Disconnect
      </button>
    </div>
  );
}
