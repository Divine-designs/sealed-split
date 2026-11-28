// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.28;

import {SettlementEvaluatorTest, SettlementEvaluator, ERC8183} from "./reference/ClaudeSettlementEvaluator.t.sol";

/// Regression demonstrations against Claude's unchanged spike logic.
/// A passing REVIEW test confirms the limitation, not safe settlement behavior.
contract ClaudeSettlementReviewTest is SettlementEvaluatorTest {
    function test_REVIEW_stale_60_approval_closes_after_80_already_paid() public {
        uint256 id = _job(address(ev));
        SettlementEvaluator.Settlement memory s = _terms(id, 60_000_000);
        bytes memory c = _sign(clientKey, s);
        bytes memory p = _sign(providerKey, s);
        vm.prank(client); core.settleClaim(id, 80_000_000, WORK, "");
        uint256 before = usdc.balanceOf(client);
        ev.settle(s, c, p); // Should reject stale state; currently closes it.
        assertEq(usdc.balanceOf(provider), 80_000_000);
        assertEq(usdc.balanceOf(client) - before, 20_000_000);
        assertEq(uint8(core.getJob(id).status), uint8(ERC8183.JobStatus.Rejected));
        // Emitted SplitSettled would describe 60 paid and 40 refunded instead.
    }

    function test_REVIEW_zero_approval_still_closes_after_final_submission() public {
        uint256 id = _job(address(ev));
        SettlementEvaluator.Settlement memory s = _terms(id, 0);
        bytes memory c = _sign(clientKey, s);
        bytes memory p = _sign(providerKey, s);
        vm.prank(provider); core.submit(id, WORK, "");
        ev.settle(s, c, p); // Refutes an unconditional claim of post-submit rejection.
        assertEq(uint8(core.getJob(id).status), uint8(ERC8183.JobStatus.Rejected));
    }

    function test_REVIEW_future_deadline_allows_claim_payment_after_job_expiry() public {
        uint256 id = _job(address(ev)); _claim(id, 60_000_000);
        SettlementEvaluator.Settlement memory s = _terms(id, 60_000_000);
        s.deadline = uint256(core.getJob(id).expiredAt) + 1 days;
        bytes memory c = _sign(clientKey, s);
        bytes memory p = _sign(providerKey, s);
        vm.warp(uint256(core.getJob(id).expiredAt) + 1);
        ev.settle(s, c, p); // Deadline is signed but not bounded by job expiry.
        assertEq(usdc.balanceOf(provider), 60_000_000);
    }
}
