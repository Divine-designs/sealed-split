// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.28;

// Claude's review scenarios converted by Codex to positive regressions after the fixes.
// Original demonstrations preserved in artifacts/claude-consent-review-before-fixes.t.sol.

import {Test} from "forge-std/Test.sol";
import {ERC1967Proxy} from "@openzeppelin/contracts/proxy/ERC1967/ERC1967Proxy.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {ERC8183} from "okx-base/ERC8183.sol";
import {ConsentSettlement} from "../src/ConsentSettlement.sol";

contract ReviewToken is ERC20 {
    constructor() ERC20("Synthetic test token", "TEST") {}
    function mint(address who, uint256 amount) external { _mint(who, amount); }
}

contract Review1271Wallet {
    address immutable signer;
    constructor(address signer_) { signer = signer_; }
    function isValidSignature(bytes32 digest, bytes calldata signature) external view returns (bytes4) {
        return ECDSA.recover(digest, signature) == signer ? bytes4(0x1626ba7e) : bytes4(0xffffffff);
    }
}

contract ClaudeReviewOfConsentSettlementTest is Test {
    uint256 constant CLIENT_KEY = 0xA11CE; uint256 constant PROVIDER_KEY = 0xB0B; uint256 constant BUDGET = 100_000_000;
    address client; address provider; address treasury = address(0xFEE1); address fees = address(0xFEE2); address fallbackAuthority = address(0xA8B);
    ERC8183 core; ReviewToken token; ConsentSettlement adapter;
    bytes32 constant WORK = keccak256("work");

    function setUp() public {
        vm.warp(1000); vm.chainId(196);
        client = vm.addr(CLIENT_KEY); provider = vm.addr(PROVIDER_KEY);
        token = new ReviewToken();
        core = ERC8183(address(new ERC1967Proxy(address(new ERC8183()), abi.encodeCall(ERC8183.initialize, (address(this), address(this))))));
        core.setPaymentTokenAllowed(address(token), true);
        core.setPlatformFee(0, treasury);
        adapter = new ConsentSettlement(core, fallbackAuthority, fees);
    }
    function _job() internal returns (uint256 id) {
        token.mint(client, BUDGET);
        vm.prank(client); id = core.createJob(provider, address(adapter), uint48(block.timestamp + 3600), "synthetic job", address(0), 0);
        vm.prank(provider); core.setBudget(id, address(token), BUDGET, "");
        vm.startPrank(client); token.approve(address(core), BUDGET); core.fund(id, address(token), BUDGET, ""); vm.stopPrank();
    }
    function _terms(uint256 id, uint256 amount) internal view returns (ConsentSettlement.Settlement memory s) {
        ERC8183.Job memory j = core.getJob(id);
        s = ConsentSettlement.Settlement({escrow: address(core), jobId: id, client: client, provider: provider, token: address(token),
            payoutReceiver: provider, budget: BUDGET, priorSettled: j.settledAmount, cumulativeGross: amount,
            platformFeeBP: core.platformFeeBP(), evaluatorFeeBP: core.evaluatorFeeBP(), platformTreasury: treasury,
            deadline: block.timestamp + 600, nonce: adapter.nonces(id), sessionHash: keccak256("session"), termsHash: keccak256("terms"), deliverable: WORK});
    }
    function _sig(uint256 key, bytes32 d) internal pure returns (bytes memory) { (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, d); return abi.encodePacked(r, s, v); }

    /// FINDING A. The escrow pays its evaluator fee to the job's evaluator, which is the adapter. The adapter forwards
    /// only the fee of amounts released THROUGH the adapter. A client may also release money directly on the escrow
    /// (`settleClaim`, a documented streaming path). The evaluator fee of that direct release lands in the adapter and
    /// no function can ever move it.
    function test_A_direct_payment_fees_can_be_claimed_after_the_job_settles() public {
        core.setEvaluatorFee(200); // 2%
        uint256 id = _job();
        vm.prank(client); core.settleClaim(id, 30_000_000, WORK, "");                     // client pays 30 directly on the escrow
        assertEq(token.balanceOf(address(adapter)), 600_000, "2% of 30 sits in the adapter");
        assertEq(token.balanceOf(fees), 0, "nothing reached the fee recipient");

        vm.prank(provider); core.submitClaim(id, 60_000_000, WORK, "");                   // then both settle the rest through the adapter
        ConsentSettlement.Settlement memory s = _terms(id, 60_000_000);
        bytes32 d = adapter.settlementDigest(s);
        adapter.settle(s, _sig(CLIENT_KEY, d), _sig(PROVIDER_KEY, d));

        assertEq(uint8(core.getJob(id).status), uint8(ERC8183.JobStatus.Rejected), "job closed");
        assertEq(token.balanceOf(address(adapter)), 1_200_000, "fees remain claimable independently");
        adapter.sweepFees(token);
        assertEq(token.balanceOf(fees), 1_200_000, "both direct and adapter fees were forwarded");
        assertEq(token.balanceOf(address(adapter)), 0, "no fee is stranded");
    }

    /// FINDING B. `_supportedJob` refuses any job whose payout recipient has code, and BOTH `settle` and `decideFallback`
    /// go through it. A provider paid to a smart-contract wallet, or an EOA carrying an EIP-7702 delegation (23 bytes of
    /// code), can therefore never be paid by this evaluator: not by agreement, not by the fallback. The only exit left is
    /// the escrow's refund to the client after expiry. A provider that delivered loses the whole payment.
    function test_B_provider_gaining_code_after_delivery_can_be_paid_by_fallback() public {
        uint256 id = _job();
        vm.prank(provider); core.submit(id, WORK, "");                                    // provider delivers
        vm.etch(provider, hex"00");                                                       // the provider address now has code

        vm.prank(fallbackAuthority); adapter.decideFallback(id, true, "work accepted");
        assertEq(token.balanceOf(provider), BUDGET, "provider received full payment");
        assertEq(token.balanceOf(client), 0);
    }

    /// Same cause, earlier in the job: with a code-carrying provider even a signed split is refused.
    function test_B2_signed_split_accepts_a_provider_with_valid_1271_wallet_code() public {
        uint256 id = _job();
        vm.prank(provider); core.submitClaim(id, 60_000_000, WORK, "");
        ConsentSettlement.Settlement memory s = _terms(id, 60_000_000);
        bytes32 d = adapter.settlementDigest(s);
        bytes memory c = _sig(CLIENT_KEY, d); bytes memory p = _sig(PROVIDER_KEY, d);
        // Actual ERC-1271 validation, not an EOA signature on code that cannot validate it.
        vm.etch(provider, address(new Review1271Wallet(provider)).code);
        adapter.settle(s, c, p);
        assertEq(token.balanceOf(provider), 60_000_000);
        assertEq(token.balanceOf(client), 40_000_000);
    }
}
