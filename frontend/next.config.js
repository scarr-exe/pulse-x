/** @type {import('next').NextConfig} */
const nextConfig = {
  env: {
    // Only expose what the browser actually needs
    // NEVER put RELAYER_PRIVATE_KEY or sensitive keys here
    NEXT_PUBLIC_VAULT_ADDRESS: process.env.NEXT_PUBLIC_VAULT_ADDRESS,
    NEXT_PUBLIC_MARKET_ADDRESS: process.env.NEXT_PUBLIC_MARKET_ADDRESS,
    NEXT_PUBLIC_XLAYER_RPC: process.env.NEXT_PUBLIC_XLAYER_RPC,
    NEXT_PUBLIC_CHAIN_ID: process.env.NEXT_PUBLIC_CHAIN_ID,
  },
  // Reduces bundle size — only import what's used from ethers
  experimental: {
    optimizePackageImports: ["ethers"],
  },
};

module.exports = nextConfig;
