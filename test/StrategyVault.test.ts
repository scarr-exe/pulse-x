import { expect } from "chai";
import { ethers } from "hardhat";
import { loadFixture } from "@nomicfoundation/hardhat-toolbox/network-helpers";

describe("StrategyVault", function () {
  // ─── Fixture ────────────────────────────────────────────────────────────────

  async function deployFixture() {
    const [owner, relayer, alice, bob, attacker] = await ethers.getSigners();

    // Deploy MockUSDC
    const MockUSDC = await ethers.getContractFactory("MockUSDC");
    const usdc = (await MockUSDC.deploy()) as any;

    // Deploy MockPredictionMarket
    const MockMarket = await ethers.getContractFactory("MockPredictionMarket");
    const market = (await MockMarket.deploy(await usdc.getAddress())) as any;

    // Deploy StrategyVault
    const Vault = await ethers.getContractFactory("StrategyVault");
    const vault = (await Vault.deploy(
      await usdc.getAddress(),
      relayer.address,
      owner.address
    )) as any;

    // Mint USDC to test accounts
    const MINT = ethers.parseUnits("10000", 6);
    await usdc.mint(alice.address, MINT);
    await usdc.mint(bob.address, MINT);
    await usdc.mint(owner.address, MINT * 2n);

    // Fund market with USDC so it can pay returns
    await usdc.approve(await market.getAddress(), MINT);
    await market.fund(MINT);

    return { vault, usdc, market, owner, relayer, alice, bob, attacker };
  }

  // ─── Deployment ─────────────────────────────────────────────────────────────

  describe("Deployment", function () {
    it("sets owner, relayer, and asset correctly", async function () {
      const { vault, usdc, owner, relayer } = await loadFixture(deployFixture);
      expect(await vault.owner()).to.equal(owner.address);
      expect(await vault.relayer()).to.equal(relayer.address);
      expect(await vault.asset()).to.equal(await usdc.getAddress());
    });

    it("starts unpaused with 0 TVL", async function () {
      const { vault } = await loadFixture(deployFixture);
      expect(await vault.paused()).to.equal(false);
      expect(await vault.totalAssets()).to.equal(0n);
    });

    it("default maxAllocationBps is 2000 (20%)", async function () {
      const { vault } = await loadFixture(deployFixture);
      expect(await vault.maxAllocationBps()).to.equal(2000n);
    });
  });

  // ─── Deposits & Shares ──────────────────────────────────────────────────────

  describe("Deposit and share issuance", function () {
    it("issues correct ERC4626 shares on deposit", async function () {
      const { vault, usdc, alice } = await loadFixture(deployFixture);
      const amount = ethers.parseUnits("1000", 6);
      await usdc.connect(alice).approve(await vault.getAddress(), amount);
      await vault.connect(alice).deposit(amount, alice.address);

      // First deposit: shares == assets (1:1)
      expect(await vault.balanceOf(alice.address)).to.equal(amount);
      expect(await vault.totalAssets()).to.equal(amount);
    });

    it("second depositor gets shares proportional to existing TVL", async function () {
      const { vault, usdc, alice, bob } = await loadFixture(deployFixture);
      const a1 = ethers.parseUnits("1000", 6);
      const a2 = ethers.parseUnits("500", 6);

      await usdc.connect(alice).approve(await vault.getAddress(), a1);
      await vault.connect(alice).deposit(a1, alice.address);

      await usdc.connect(bob).approve(await vault.getAddress(), a2);
      await vault.connect(bob).deposit(a2, bob.address);

      // Both should have correct share balances
      const totalShares = await vault.totalSupply();
      expect(totalShares).to.equal(a1 + a2);
    });

    it("reverts deposit when paused", async function () {
      const { vault, usdc, alice, owner } = await loadFixture(deployFixture);
      await vault.connect(owner).pause();
      const amount = ethers.parseUnits("500", 6);
      await usdc.connect(alice).approve(await vault.getAddress(), amount);
      await expect(
        vault.connect(alice).deposit(amount, alice.address)
      ).to.be.revertedWithCustomError(vault, "EnforcedPause");
    });
  });

  // ─── Withdrawals ────────────────────────────────────────────────────────────

  describe("Withdrawals and redemptions", function () {
    it("full redeem returns correct USDC amount", async function () {
      const { vault, usdc, alice } = await loadFixture(deployFixture);
      const amount = ethers.parseUnits("1000", 6);
      await usdc.connect(alice).approve(await vault.getAddress(), amount);
      await vault.connect(alice).deposit(amount, alice.address);

      const shares = await vault.balanceOf(alice.address);
      await vault.connect(alice).redeem(shares, alice.address, alice.address);

      expect(await vault.balanceOf(alice.address)).to.equal(0n);
      expect(await usdc.balanceOf(alice.address)).to.equal(
        ethers.parseUnits("10000", 6) // back to original mint
      );
    });

    it("reverts withdraw when paused", async function () {
      const { vault, usdc, alice, owner } = await loadFixture(deployFixture);
      const amount = ethers.parseUnits("500", 6);
      await usdc.connect(alice).approve(await vault.getAddress(), amount);
      await vault.connect(alice).deposit(amount, alice.address);

      await vault.connect(owner).pause();
      const shares = await vault.balanceOf(alice.address);
      await expect(
        vault.connect(alice).redeem(shares, alice.address, alice.address)
      ).to.be.revertedWithCustomError(vault, "EnforcedPause");
    });
  });

  // ─── Access Control ─────────────────────────────────────────────────────────

  describe("Access control on executeStrategy", function () {
    it("non-relayer cannot call executeStrategy", async function () {
      const { vault, market, attacker } = await loadFixture(deployFixture);
      await expect(
        vault
          .connect(attacker)
          .executeStrategy(
            await market.getAddress(),
            ethers.toUtf8Bytes("payload"),
            ethers.parseUnits("100", 6)
          )
      ).to.be.revertedWithCustomError(vault, "NotRelayer");
    });

    it("owner cannot call executeStrategy (relayer-only)", async function () {
      const { vault, market, owner } = await loadFixture(deployFixture);
      await expect(
        vault
          .connect(owner)
          .executeStrategy(
            await market.getAddress(),
            ethers.toUtf8Bytes("payload"),
            ethers.parseUnits("100", 6)
          )
      ).to.be.revertedWithCustomError(vault, "NotRelayer");
    });

    it("non-owner cannot set relayer", async function () {
      const { vault, attacker } = await loadFixture(deployFixture);
      await expect(
        vault.connect(attacker).setRelayer(attacker.address)
      ).to.be.revertedWithCustomError(vault, "OwnableUnauthorizedAccount");
    });

    it("owner can update relayer address", async function () {
      const { vault, owner, bob } = await loadFixture(deployFixture);
      await vault.connect(owner).setRelayer(bob.address);
      expect(await vault.relayer()).to.equal(bob.address);
    });
  });

  // ─── Max Allocation Cap ─────────────────────────────────────────────────────

  describe("Max allocation cap", function () {
    it("reverts when amount exceeds maxAllocationBps", async function () {
      const { vault, usdc, market, alice, relayer } = await loadFixture(
        deployFixture
      );
      const deposit = ethers.parseUnits("1000", 6);
      await usdc.connect(alice).approve(await vault.getAddress(), deposit);
      await vault.connect(alice).deposit(deposit, alice.address);

      // maxAllocation = 20% of 1000 = 200 USDC
      // Try to send 500 — should revert
      const overAlloc = ethers.parseUnits("500", 6);
      await expect(
        vault
          .connect(relayer)
          .executeStrategy(
            await market.getAddress(),
            ethers.toUtf8Bytes("payload"),
            overAlloc
          )
      ).to.be.revertedWithCustomError(vault, "AllocationExceedsMax");
    });

    it("allows strategy call within max allocation", async function () {
      const { vault, usdc, market, alice, relayer } = await loadFixture(
        deployFixture
      );
      const deposit = ethers.parseUnits("1000", 6);
      await usdc.connect(alice).approve(await vault.getAddress(), deposit);
      await vault.connect(alice).deposit(deposit, alice.address);

      const withinAlloc = ethers.parseUnits("200", 6); // exactly 20%
      await expect(
        vault
          .connect(relayer)
          .executeStrategy(
            await market.getAddress(),
            ethers.toUtf8Bytes("payload"),
            withinAlloc
          )
      ).to.not.be.reverted;
    });

    it("owner can update maxAllocationBps", async function () {
      const { vault, owner } = await loadFixture(deployFixture);
      await vault.connect(owner).setMaxAllocationBps(3000);
      expect(await vault.maxAllocationBps()).to.equal(3000n);
    });

    it("rejects invalid bps (0 or >10000)", async function () {
      const { vault, owner } = await loadFixture(deployFixture);
      await expect(
        vault.connect(owner).setMaxAllocationBps(0)
      ).to.be.revertedWithCustomError(vault, "InvalidAllocationBps");
      await expect(
        vault.connect(owner).setMaxAllocationBps(10001)
      ).to.be.revertedWithCustomError(vault, "InvalidAllocationBps");
    });
  });

  // ─── ROI Math ───────────────────────────────────────────────────────────────

  describe("ROI calculation accuracy", function () {
    it("tracks positive PnL after a profitable trade", async function () {
      const { vault, usdc, market, alice, relayer } = await loadFixture(
        deployFixture
      );
      const deposit = ethers.parseUnits("1000", 6);
      await usdc.connect(alice).approve(await vault.getAddress(), deposit);
      await vault.connect(alice).deposit(deposit, alice.address);

      // Market returns 8% profit (default returnBps = 10800)
      const tradeAmount = ethers.parseUnits("200", 6);
      await vault
        .connect(relayer)
        .executeStrategy(
          await market.getAddress(),
          ethers.toUtf8Bytes("match_123"),
          tradeAmount
        );

      // cumulativeRoi should be positive
      expect(await vault.cumulativeRoi()).to.be.gt(0n);
      expect(await vault.executionCount()).to.equal(1n);
    });

    it("tracks negative PnL after a loss", async function () {
      const { vault, usdc, market, alice, relayer } = await loadFixture(
        deployFixture
      );
      // Set market to return 90% (10% loss)
      await market.setReturnBps(9000);

      const deposit = ethers.parseUnits("1000", 6);
      await usdc.connect(alice).approve(await vault.getAddress(), deposit);
      await vault.connect(alice).deposit(deposit, alice.address);

      const tradeAmount = ethers.parseUnits("200", 6);
      await vault
        .connect(relayer)
        .executeStrategy(
          await market.getAddress(),
          ethers.toUtf8Bytes("match_456"),
          tradeAmount
        );

      expect(await vault.cumulativeRoi()).to.be.lt(0n);
    });
  });

  // ─── Market Revert Recovery ─────────────────────────────────────────────────

  describe("Error handling — market revert recovery", function () {
    it("vault state remains unlocked after MockPredictionMarket forcibly reverts", async function () {
      const { vault, usdc, market, alice, relayer } = await loadFixture(
        deployFixture
      );
      const deposit = ethers.parseUnits("1000", 6);
      await usdc.connect(alice).approve(await vault.getAddress(), deposit);
      await vault.connect(alice).deposit(deposit, alice.address);

      // Force market to revert on next call
      await market.setForceRevert(true, "BAD_PAYLOAD: invalid market id");

      // Relayer calls — vault catches the revert internally, does NOT throw
      await expect(
        vault
          .connect(relayer)
          .executeStrategy(
            await market.getAddress(),
            ethers.toUtf8Bytes("bad_payload"),
            ethers.parseUnits("100", 6)
          )
      ).to.not.be.reverted;

      // Vault must not be paused after the failed strategy call
      expect(await vault.paused()).to.equal(false);

      // Depositor must still be able to redeem their full balance
      const shares = await vault.balanceOf(alice.address);
      await expect(
        vault.connect(alice).redeem(shares, alice.address, alice.address)
      ).to.not.be.reverted;

      // No funds trapped — TVL returns to zero
      expect(await vault.totalAssets()).to.equal(0n);
    });

    it("emits StrategyFailed event on market revert", async function () {
      const { vault, usdc, market, alice, relayer } = await loadFixture(
        deployFixture
      );
      const deposit = ethers.parseUnits("1000", 6);
      await usdc.connect(alice).approve(await vault.getAddress(), deposit);
      await vault.connect(alice).deposit(deposit, alice.address);

      await market.setForceRevert(true, "BAD_PAYLOAD: invalid market id");

      await expect(
        vault
          .connect(relayer)
          .executeStrategy(
            await market.getAddress(),
            ethers.toUtf8Bytes("bad_payload"),
            ethers.parseUnits("100", 6)
          )
      ).to.emit(vault, "StrategyFailed");
    });

    it("cumulativeRoi does not change on failed strategy", async function () {
      const { vault, usdc, market, alice, relayer } = await loadFixture(
        deployFixture
      );
      const deposit = ethers.parseUnits("1000", 6);
      await usdc.connect(alice).approve(await vault.getAddress(), deposit);
      await vault.connect(alice).deposit(deposit, alice.address);

      const roiBefore = await vault.cumulativeRoi();
      await market.setForceRevert(true, "REVERT");

      await vault
        .connect(relayer)
        .executeStrategy(
          await market.getAddress(),
          ethers.toUtf8Bytes("payload"),
          ethers.parseUnits("100", 6)
        );

      expect(await vault.cumulativeRoi()).to.equal(roiBefore);
      expect(await vault.executionCount()).to.equal(0n);
    });
  });

  // ─── Pause / Unpause ────────────────────────────────────────────────────────

  describe("Pause controls", function () {
    it("owner can pause and unpause", async function () {
      const { vault, owner } = await loadFixture(deployFixture);
      await vault.connect(owner).pause();
      expect(await vault.paused()).to.equal(true);
      await vault.connect(owner).unpause();
      expect(await vault.paused()).to.equal(false);
    });

    it("non-owner cannot pause", async function () {
      const { vault, attacker } = await loadFixture(deployFixture);
      await expect(
        vault.connect(attacker).pause()
      ).to.be.revertedWithCustomError(vault, "OwnableUnauthorizedAccount");
    });

    it("relayer cannot execute strategy when paused", async function () {
      const { vault, usdc, market, alice, relayer, owner } = await loadFixture(
        deployFixture
      );
      const deposit = ethers.parseUnits("1000", 6);
      await usdc.connect(alice).approve(await vault.getAddress(), deposit);
      await vault.connect(alice).deposit(deposit, alice.address);
      await vault.connect(owner).pause();

      await expect(
        vault
          .connect(relayer)
          .executeStrategy(
            await market.getAddress(),
            ethers.toUtf8Bytes("payload"),
            ethers.parseUnits("100", 6)
          )
      ).to.be.revertedWithCustomError(vault, "EnforcedPause");
    });
  });
});
