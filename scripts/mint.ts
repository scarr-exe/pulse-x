import { ethers } from "ethers";
import * as dotenv from "dotenv";
dotenv.config();

const ERC20_MINT_ABI = [
  "function mint(address to, uint256 amount) external",
];

async function main() {
  const provider = new ethers.JsonRpcProvider("https://testrpc.xlayer.tech/terigon");
  const wallet   = new ethers.Wallet(process.env.PRIVATE_KEY!, provider);

  const USDC_ADDRESS = ethers.getAddress("0x5B3c9CC27442ABedD114b9fEf8D823d25a2272dA");
  const RECIPIENT    = ethers.getAddress("0xC743fD6a6746d63dd10F552c4C5EFA64ed2DDE9F");
  const AMOUNT       = ethers.parseUnits("10000", 6);

  const usdc = new ethers.Contract(USDC_ADDRESS, ERC20_MINT_ABI, wallet);
  const tx   = await usdc.mint(RECIPIENT, AMOUNT);
  await tx.wait();

  console.log(`Minted 10,000 mUSDC to ${RECIPIENT}`);
}

main().catch(console.error);