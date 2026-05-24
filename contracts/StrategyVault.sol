// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC20/extensions/ERC4626.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/Pausable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

interface IPredictionMarket {
    function executeTrade(bytes calldata payload, uint256 amount) external;
}

/**
 * @title StrategyVault
 * @notice ERC4626-compliant vault that accepts MockUSDC deposits and routes
 *         capital to a prediction market via a permissioned relayer.
 *
 * Security model:
 * - Only the designated relayer can call executeStrategy
 * - Max allocation per strategy call is capped as a % of totalAssets
 * - Emergency pause halts deposits, withdrawals, and strategy execution
 * - CEI pattern and ReentrancyGuard on all state-mutating functions
 * - External market calls are wrapped in try/catch — vault state never
 *   locks on a downstream revert
 */
contract StrategyVault is ERC4626, Ownable, Pausable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    // ─── State ────────────────────────────────────────────────────────────────

    address public relayer;

    /// @notice Max % of totalAssets that can be sent in one strategy call (basis points)
    uint256 public maxAllocationBps = 2000; // 20% default

    /// @notice Tracks total USDC deployed to active strategies
    uint256 public activeDeployment;

    /// @notice ROI tracking — cumulative profit/loss in USDC (signed)
    int256 public cumulativeRoi;

    /// @notice Strategy execution count
    uint256 public executionCount;

    // ─── Events ───────────────────────────────────────────────────────────────

    event RelayerUpdated(address indexed prev, address indexed next);
    event MaxAllocationUpdated(uint256 prevBps, uint256 newBps);
    event StrategyExecuted(
        address indexed market,
        bytes payload,
        uint256 amountIn,
        uint256 amountOut,
        int256 pnl
    );
    event StrategyFailed(address indexed market, bytes payload, string reason);

    // ─── Errors ───────────────────────────────────────────────────────────────

    error NotRelayer();
    error ZeroAddress();
    error AllocationExceedsMax(uint256 requested, uint256 maxAllowed);
    error InvalidAllocationBps();
    error NoAssetsInVault();

    // ─── Constructor ──────────────────────────────────────────────────────────

    constructor(
        IERC20 _asset,
        address _relayer,
        address _owner
    )
        ERC4626(_asset)
        ERC20("Strategy Vault Shares", "svUSDC")
        Ownable(_owner)
    {
        if (_relayer == address(0)) revert ZeroAddress();
        relayer = _relayer;
    }

    // ─── Modifiers ────────────────────────────────────────────────────────────

    modifier onlyRelayer() {
        if (msg.sender != relayer) revert NotRelayer();
        _;
    }

    // ─── Core Strategy ────────────────────────────────────────────────────────

    /**
     * @notice Deploy capital to a prediction market.
     *         Called exclusively by the relayer after signal evaluation.
     *
     * @param market   Address of the IPredictionMarket contract
     * @param payload  Encoded trade parameters
     * @param amount   USDC amount to deploy (must be <= maxAllocation)
     *
     * NOTE: External market call is wrapped in try/catch.
     *       A revert from the market DOES NOT pause or lock the vault.
     *       Vault state is only mutated after a successful return.
     */
    function executeStrategy(
        address market,
        bytes calldata payload,
        uint256 amount
    ) external onlyRelayer whenNotPaused nonReentrant {
        if (market == address(0)) revert ZeroAddress();
        if (totalAssets() == 0) revert NoAssetsInVault();

        uint256 maxAllowed = (totalAssets() * maxAllocationBps) / 10000;
        if (amount > maxAllowed) revert AllocationExceedsMax(amount, maxAllowed);

        // Record pre-trade balance
        uint256 balanceBefore = IERC20(asset()).balanceOf(address(this));

        // Approve market to pull funds
        IERC20(asset()).forceApprove(market, amount);

        // ── External call — isolated in try/catch ──────────────────────────
        try IPredictionMarket(market).executeTrade(payload, amount) {
            // Revoke any leftover approval
            IERC20(asset()).forceApprove(market, 0);

            uint256 balanceAfter = IERC20(asset()).balanceOf(address(this));
            int256 pnl = int256(balanceAfter) - int256(balanceBefore);

            cumulativeRoi += pnl;
            executionCount++;

            emit StrategyExecuted(market, payload, amount, balanceAfter, pnl);
        } catch Error(string memory reason) {
            // Revoke approval on failure — no state mutation
            IERC20(asset()).forceApprove(market, 0);
            emit StrategyFailed(market, payload, reason);
            // Vault remains unpaused, funds untouched, users can withdraw
        } catch {
            IERC20(asset()).forceApprove(market, 0);
            emit StrategyFailed(market, payload, "unknown error");
        }
    }

    // ─── ERC4626 Overrides ────────────────────────────────────────────────────

    function deposit(
        uint256 assets,
        address receiver
    ) public override whenNotPaused nonReentrant returns (uint256) {
        return super.deposit(assets, receiver);
    }

    function withdraw(
        uint256 assets,
        address receiver,
        address owner_
    ) public override whenNotPaused nonReentrant returns (uint256) {
        return super.withdraw(assets, receiver, owner_);
    }

    function redeem(
        uint256 shares,
        address receiver,
        address owner_
    ) public override whenNotPaused nonReentrant returns (uint256) {
        return super.redeem(shares, receiver, owner_);
    }

    // ─── Owner Functions ──────────────────────────────────────────────────────

    function setRelayer(address newRelayer) external onlyOwner {
        if (newRelayer == address(0)) revert ZeroAddress();
        emit RelayerUpdated(relayer, newRelayer);
        relayer = newRelayer;
    }

    function setMaxAllocationBps(uint256 bps) external onlyOwner {
        if (bps == 0 || bps > 10000) revert InvalidAllocationBps();
        emit MaxAllocationUpdated(maxAllocationBps, bps);
        maxAllocationBps = bps;
    }

    function pause() external onlyOwner {
        _pause();
    }

    function unpause() external onlyOwner {
        _unpause();
    }

    // ─── Views ────────────────────────────────────────────────────────────────

    function maxAllocation() external view returns (uint256) {
        return (totalAssets() * maxAllocationBps) / 10000;
    }

    function roiPercent() external view returns (int256) {
        if (totalAssets() == 0) return 0;
        return (cumulativeRoi * 10000) / int256(totalAssets());
    }
}
