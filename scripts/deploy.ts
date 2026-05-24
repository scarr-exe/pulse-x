import { ethers, network } from "hardhat";

async function main() {
  const [deployer] = await ethers.getSigners();
  const relayerAddress = process.env.RELAYER_ADDRESS ?? deployer.address;

  console.log("Network   :", network.name);
  console.log("Deployer  :", deployer.address);
  console.log("Relayer   :", relayerAddress);
  console.log(
    "Balance   :",
    ethers.formatEther(await ethers.provider.getBalance(deployer.address)),
    "OKB\n"
  );

  // 1. MockUSDC
  const MockUSDC = await ethers.getContractFactory("MockUSDC");
  const mockUSDC = await MockUSDC.deploy();
  await mockUSDC.waitForDeployment();
  console.log("MockUSDC              :", await mockUSDC.getAddress());

  // 2. MockPredictionMarket
  const MockMarket = await ethers.getContractFactory("MockPredictionMarket");
  const mockMarket = await MockMarket.deploy(await mockUSDC.getAddress());
  await mockMarket.waitForDeployment();
  console.log("MockPredictionMarket  :", await mockMarket.getAddress());

  // 3. StrategyVault
  const Vault = await ethers.getContractFactory("StrategyVault");
  const vault = await Vault.deploy(
    await mockUSDC.getAddress(),
    relayerAddress,
    deployer.address
  );
  await vault.waitForDeployment();
  console.log("StrategyVault         :", await vault.getAddress());

  // 4. Seed mock market with USDC so it can pay returns
  const seedAmount = ethers.parseUnits("10000", 6);
  await mockUSDC.mint(deployer.address, seedAmount * 2n);
  await mockUSDC.approve(await mockMarket.getAddress(), seedAmount);
  await mockMarket.fund(seedAmount);
  console.log("\nMock market funded with 10,000 mUSDC");

  console.log(`
Verify contracts:
  npx hardhat verify --network ${network.name} ${await mockUSDC.getAddress()}
  npx hardhat verify --network ${network.name} ${await mockMarket.getAddress()} "${await mockUSDC.getAddress()}"
  npx hardhat verify --network ${network.name} ${await vault.getAddress()} "${await mockUSDC.getAddress()}" "${relayerAddress}" "${deployer.address}"
  `);
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
