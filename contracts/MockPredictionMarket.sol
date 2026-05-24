// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";

/**
 * @title MockPredictionMarket
 * @notice Simulates an external prediction market for test and demo use.
 *         Supports forced reverts to test vault error recovery.
 */
contract MockPredictionMarket {
    // ─── State ────────────────────────────────────────────────────────────────

    IERC20 public immutable usdc;
    bool private _forceRevert;
    string private _revertReason;

    // Track trades for assertions in tests
    uint256 public tradeCount;
    bytes public lastPayload;
    uint256 public lastAmount;

    // Simulated return multiplier in basis points (10000 = 1x, 11000 = 1.1x)
    uint256 public returnBps = 10800; // default: 8% profit

    // ─── Events ───────────────────────────────────────────────────────────────

    event TradeExecuted(address indexed caller, bytes payload, uint256 amount);

    // ─── Constructor ──────────────────────────────────────────────────────────

    constructor(address _usdc) {
        usdc = IERC20(_usdc);
    }

    // ─── Core ─────────────────────────────────────────────────────────────────

    /**
     * @notice Execute a trade with a given payload and USDC amount.
     *         The vault must have approved this contract before calling.
     */
    function executeTrade(bytes calldata payload, uint256 amount) external {
        if (_forceRevert) revert(_revertReason);

        require(amount > 0, "MockMarket: zero amount");
        require(payload.length > 0, "MockMarket: empty payload");

        // Pull USDC from caller (the vault)
        usdc.transferFrom(msg.sender, address(this), amount);

        // Simulate a return — send back amount * returnBps / 10000
        uint256 returnAmount = (amount * returnBps) / 10000;

        // If contract doesn't have enough, just send back what it has
        uint256 available = usdc.balanceOf(address(this));
        uint256 payout = returnAmount > available ? available : returnAmount;

        usdc.transfer(msg.sender, payout);

        tradeCount++;
        lastPayload = payload;
        lastAmount = amount;

        emit TradeExecuted(msg.sender, payload, amount);
    }

    // ─── Test Helpers ─────────────────────────────────────────────────────────

    /**
     * @notice Toggle forced revert — simulates a bad market response.
     */
    function setForceRevert(bool state, string calldata reason) external {
        _forceRevert = state;
        _revertReason = reason;
    }

    /**
     * @notice Change the simulated return multiplier.
     * @param bps Basis points. 10000 = break even, 11000 = +10%, 9000 = -10%
     */
    function setReturnBps(uint256 bps) external {
        returnBps = bps;
    }

    /**
     * @notice Fund the mock market with USDC so it can pay out returns.
     */
    function fund(uint256 amount) external {
        usdc.transferFrom(msg.sender, address(this), amount);
    }
}
