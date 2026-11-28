// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.28;

// Claude's review of the fixes for the locked-fee and code-wallet findings (2026-11-17).
// Converted by Codex to positive regressions. Original reproduction preserved at
// artifacts/claude-fee-freeze-review-before-fix.t.sol.

import {Test} from "forge-std/Test.sol";
import {ERC1967Proxy} from "@openzeppelin/contracts/proxy/ERC1967/ERC1967Proxy.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC8183} from "okx-base/ERC8183.sol";
import {ConsentSettlement} from "../src/ConsentSettlement.sol";

contract FreezableToken is ERC20 {
    address public frozen;
    constructor() ERC20("Synthetic test token", "TEST") {}
    function mint(address who, uint256 amount) external { _mint(who, amount); }
    function freeze(address who) external { frozen = who; }
    function _update(address from, address to, uint256 amount) internal override {
        require(to != frozen || to == address(0), "recipient frozen");
        super._update(from, to, amount);
    }
}

contract ClaudeReviewOfFixesTest is Test {
    uint256 constant CLIENT_KEY = 0xA11CE; uint256 constant PROVIDER_KEY = 0xB0B; uint256 constant BUDGET = 100_000_000;
    address client; address provider; address treasury = address(0xFEE1); address fees = address(0xFEE2); address fallbackAuthority = address(0xA8B);
    ERC8183 core; FreezableToken token; ConsentSettlement adapter; bytes32 constant WORK = keccak256("work");

    function setUp() public {
        vm.warp(1000); vm.chainId(196);
        client = vm.addr(CLIENT_KEY); provider = vm.addr(PROVIDER_KEY);
        token = new FreezableToken();
        core = ERC8183(address(new ERC1967Proxy(address(new ERC8183()), abi.encodeCall(ERC8183.initialize, (address(this), address(this))))));
        core.setPaymentTokenAllowed(address(token), true);
        core.setPlatformFee(0, treasury);                       // both fees are ZERO in this test
        adapter = new ConsentSettlement(core, fallbackAuthority, fees);
    }
    function _job() internal returns (uint256 id) {
        token.mint(client, BUDGET);
        vm.prank(client); id = core.createJob(provider, address(adapter), uint48(block.timestamp + 3600), "synthetic job", address(0), 0);
        vm.prank(provider); core.setBudget(id, address(token), BUDGET, "");
        vm.startPrank(client); token.approve(address(core), BUDGET); core.fund(id, address(token), BUDGET, ""); vm.stopPrank();
    }

    /// The sweep now also runs INSIDE settle and decideFallback. If the token refuses transfers to the fee recipient
    /// (USDT-style freeze), any non-zero adapter balance makes that inner sweep revert, and with it the whole decision.
    /// Fees do not have to be switched on: one unit of the token sent to the adapter by anyone is enough.
    function test_frozen_fee_recipient_and_dust_do_not_block_fallback_payment() public {
        uint256 id = _job();
        vm.prank(provider); core.submit(id, WORK, "");          // provider delivers
        token.freeze(fees);                                     // the issuer freezes the fee recipient

        uint256 snap = vm.snapshotState();
        vm.prank(fallbackAuthority); adapter.decideFallback(id, true, "work accepted");   // with an empty adapter it still works
        assertEq(token.balanceOf(provider), BUDGET);
        vm.revertToState(snap);

        token.mint(address(adapter), 1);                        // anyone sends one unit of dust to the adapter
        vm.prank(fallbackAuthority); adapter.decideFallback(id, true, "work accepted");
        assertEq(token.balanceOf(provider), BUDGET, "principal payment succeeds independently");
        assertEq(token.balanceOf(address(adapter)), 1, "dust stays for later collection");
        vm.expectRevert(bytes("recipient frozen")); adapter.sweepFees(token);             // the dust cannot be cleared either
        assertEq(token.balanceOf(provider), BUDGET, "failed fee collection cannot undo payment");
        token.freeze(address(0)); adapter.sweepFees(token);
        assertEq(token.balanceOf(fees), 1);
    }

    function test_frozen_fee_recipient_and_dust_do_not_block_fallback_refund() public {
        uint256 id = _job();
        token.freeze(fees); token.mint(address(adapter), 1);
        vm.prank(fallbackAuthority); adapter.decideFallback(id, false, "refused");
        assertEq(token.balanceOf(client), BUDGET);
        assertEq(token.balanceOf(address(adapter)), 1);
    }

    function test_frozen_fee_recipient_does_not_block_signed_settlement_with_fees() public {
        core.setEvaluatorFee(200);
        uint256 id = _job();
        vm.prank(provider); core.submitClaim(id, 60_000_000, WORK, "");
        ConsentSettlement.Settlement memory s = ConsentSettlement.Settlement({
            escrow: address(core), jobId: id, client: client, provider: provider, token: address(token),
            payoutReceiver: provider, budget: BUDGET, priorSettled: 0, cumulativeGross: 60_000_000,
            platformFeeBP: 0, evaluatorFeeBP: 200, platformTreasury: treasury,
            deadline: block.timestamp + 600, nonce: 0, sessionHash: keccak256("session"),
            termsHash: keccak256("terms"), deliverable: WORK});
        bytes32 digest = adapter.settlementDigest(s);
        (uint8 cv, bytes32 cr, bytes32 cs) = vm.sign(CLIENT_KEY, digest);
        (uint8 pv, bytes32 pr, bytes32 ps) = vm.sign(PROVIDER_KEY, digest);
        token.freeze(fees); token.mint(address(adapter), 1);
        adapter.settle(s, abi.encodePacked(cr, cs, cv), abi.encodePacked(pr, ps, pv));
        assertEq(token.balanceOf(provider), 58_800_000);
        assertEq(token.balanceOf(client), 40_000_000);
        assertEq(token.balanceOf(address(adapter)), 1_200_001);
        assertEq(adapter.nonces(id), 1);
    }
}
