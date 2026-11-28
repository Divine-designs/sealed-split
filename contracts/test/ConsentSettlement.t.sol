// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {ERC1967Proxy} from "@openzeppelin/contracts/proxy/ERC1967/ERC1967Proxy.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {ERC8183} from "okx-base/ERC8183.sol";
import {ConsentSettlement} from "../src/ConsentSettlement.sol";
import {IDisburser} from "okx-base/IDisburser.sol";
import {IERC165} from "@openzeppelin/contracts/utils/introspection/IERC165.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

contract TestToken is ERC20 {
    address public blockedRecipient;
    constructor() ERC20("Synthetic test token", "TEST") {}
    function mint(address who, uint256 amount) external { _mint(who, amount); }
    function blockRecipient(address who) external { blockedRecipient = who; }
    function _update(address from, address to, uint256 amount) internal override {
        require(to != blockedRecipient || to == address(0), "test transfer failure");
        super._update(from, to, amount);
    }
}

contract Test1271Wallet {
    address immutable owner;
    constructor(address owner_) { owner = owner_; }
    function isValidSignature(bytes32 digest, bytes calldata signature) external view returns (bytes4) {
        return ECDSA.recover(digest, signature) == owner ? bytes4(0x1626ba7e) : bytes4(0xffffffff);
    }
}

contract CallbackWallet is IDisburser {
    address immutable owner;
    ConsentSettlement public adapter;
    bool public failCallback;
    bool public reentryBlocked;
    bool public sweepBlocked;
    uint256 public calls;
    constructor(address owner_) { owner = owner_; }
    function configure(ConsentSettlement target, bool fail) external { adapter = target; failCallback = fail; }
    function isValidSignature(bytes32 digest, bytes calldata signature) external view returns (bytes4) {
        return ECDSA.recover(digest, signature) == owner ? bytes4(0x1626ba7e) : bytes4(0xffffffff);
    }
    function supportsInterface(bytes4 id) external pure returns (bool) {
        return id == type(IDisburser).interfaceId || id == type(IERC165).interfaceId;
    }
    function onDisbursement(uint256 jobId, bytes4, address token, uint256, bytes calldata) external {
        require(msg.sender == address(adapter.core()), "not core");
        require(!failCallback, "recipient rejected callback");
        ++calls;
        try adapter.invalidate(jobId) { revert("reentry unexpectedly succeeded"); }
        catch (bytes memory reason) {
            reentryBlocked = bytes4(reason) == bytes4(keccak256("ReentrancyGuardReentrantCall()"));
        }
        try adapter.sweepFees(IERC20(token)) { revert("sweep reentry unexpectedly succeeded"); }
        catch (bytes memory reason) {
            sweepBlocked = bytes4(reason) == bytes4(keccak256("ReentrancyGuardReentrantCall()"));
        }
    }
}

contract ConsentSettlementTest is Test {
    uint256 constant CLIENT_KEY = 0xA11CE;
    uint256 constant PROVIDER_KEY = 0xB0B;
    uint256 constant BUDGET = 100_000_000;
    address client;
    address provider;
    address treasury = address(0xFEE1);
    address fees = address(0xFEE2);
    address fallbackAuthority = address(0xA8B);
    ERC8183 core;
    TestToken token;
    ConsentSettlement adapter;

    function setUp() public {
        vm.warp(1000);
        vm.chainId(196);
        client = vm.addr(CLIENT_KEY);
        provider = vm.addr(PROVIDER_KEY);
        token = new TestToken();
        core = ERC8183(address(new ERC1967Proxy(address(new ERC8183()),
            abi.encodeCall(ERC8183.initialize, (address(this), address(this))))));
        core.setPaymentTokenAllowed(address(token), true);
        core.setPlatformFee(0, treasury);
        adapter = new ConsentSettlement(core, fallbackAuthority, fees);
    }

    function _job(address buyer, address evaluator) internal returns (uint256 id) {
        token.mint(buyer, BUDGET);
        vm.prank(buyer);
        id = core.createJob(provider, evaluator, uint48(block.timestamp + 3600), "synthetic job", address(0), 0);
        vm.prank(provider); core.setBudget(id, address(token), BUDGET, "");
        vm.startPrank(buyer);
        token.approve(address(core), BUDGET);
        core.fund(id, address(token), BUDGET, "");
        vm.stopPrank();
    }

    function _terms(uint256 id, uint256 amount) internal view returns (ConsentSettlement.Settlement memory s) {
        ERC8183.Job memory j = core.getJob(id);
        s = ConsentSettlement.Settlement({escrow: address(core), jobId: id, client: j.client, provider: provider,
            token: address(token), payoutReceiver: provider, budget: BUDGET, priorSettled: j.settledAmount,
            cumulativeGross: amount, platformFeeBP: core.platformFeeBP(), evaluatorFeeBP: core.evaluatorFeeBP(),
            platformTreasury: treasury, deadline: block.timestamp + 600, nonce: adapter.nonces(id),
            sessionHash: keccak256(abi.encode("session", id)), termsHash: keccak256("public packages and circuit"),
            deliverable: keccak256("work")});
    }

    function _claim(uint256 id, uint256 amount) internal {
        vm.prank(provider); core.submitClaim(id, amount, keccak256("work"), "");
    }

    function _signature(uint256 key, bytes32 digest) internal pure returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, digest);
        return abi.encodePacked(r, s, v);
    }

    function _sign(ConsentSettlement.Settlement memory s) internal view returns (bytes memory a, bytes memory b) {
        bytes32 digest = adapter.settlementDigest(s);
        a = _signature(CLIENT_KEY, digest);
        b = _signature(PROVIDER_KEY, digest);
    }

    function _settle(ConsentSettlement.Settlement memory s) internal {
        (bytes memory a, bytes memory b) = _sign(s);
        adapter.settle(s, a, b);
    }

    function test_relayer_can_execute_exact_split_once() public {
        uint256 id = _job(client, address(adapter));
        _claim(id, 60_000_000);
        ConsentSettlement.Settlement memory s = _terms(id, 60_000_000);
        (bytes memory a, bytes memory b) = _sign(s);
        vm.prank(address(0x123)); adapter.settle(s, a, b);
        assertEq(token.balanceOf(provider), 60_000_000);
        assertEq(token.balanceOf(client), 40_000_000);
        assertEq(token.balanceOf(address(core)), 0);
        assertEq(adapter.nonces(id), 1);
        assertEq(uint256(core.getJob(id).status), uint256(ERC8183.JobStatus.Rejected));
        vm.expectRevert(ConsentSettlement.StaleTerms.selector); adapter.settle(s, a, b);
    }

    function test_nonzero_fees_forwarded_and_refund_is_gross_remainder() public {
        core.setPlatformFee(200, treasury); core.setEvaluatorFee(100);
        uint256 id = _job(client, address(adapter)); _claim(id, 60_000_000);
        _settle(_terms(id, 60_000_000));
        assertEq(token.balanceOf(provider), 58_200_000);
        assertEq(token.balanceOf(client), 40_000_000);
        assertEq(token.balanceOf(treasury), 1_200_000);
        assertEq(token.balanceOf(address(adapter)), 600_000);
        adapter.sweepFees(IERC20(address(token)));
        assertEq(token.balanceOf(fees), 600_000);
        assertEq(token.balanceOf(address(adapter)), 0);
    }

    function test_every_signed_field_is_binding() public {
        uint256 id = _job(client, address(adapter)); _claim(id, 60_000_000);
        ConsentSettlement.Settlement memory s = _terms(id, 60_000_000);
        (bytes memory a, bytes memory b) = _sign(s);
        // Flip one low-order bit in each of 17 static ABI words, including
        // session/rule identifiers and deliverable; never mutate both signatures.
        for (uint256 i; i < 17; ++i) {
            bytes memory encoded = abi.encode(s);
            encoded[i * 32 + 31] = bytes1(uint8(encoded[i * 32 + 31]) ^ 1);
            ConsentSettlement.Settlement memory changed = abi.decode(encoded, (ConsentSettlement.Settlement));
            vm.expectRevert(); adapter.settle(changed, a, b);
            assertEq(adapter.nonces(id), 0);
            assertEq(token.balanceOf(address(core)), BUDGET);
        }
    }

    function test_either_party_can_invalidate_but_outsider_cannot() public {
        uint256 id = _job(client, address(adapter)); _claim(id, 60_000_000);
        ConsentSettlement.Settlement memory s = _terms(id, 60_000_000);
        (bytes memory a, bytes memory b) = _sign(s);
        vm.expectRevert(ConsentSettlement.Unauthorized.selector); adapter.invalidate(id);
        vm.prank(client); adapter.invalidate(id);
        vm.expectRevert(ConsentSettlement.StaleTerms.selector); adapter.settle(s, a, b);
        vm.prank(provider); adapter.invalidate(id);
        assertEq(adapter.nonces(id), 2);
        _settle(_terms(id, 60_000_000));
    }

    function test_no_signature_no_payment_and_wrong_signer_rejected() public {
        uint256 id = _job(client, address(adapter)); _claim(id, 60_000_000);
        ConsentSettlement.Settlement memory s = _terms(id, 60_000_000);
        (bytes memory a, bytes memory b) = _sign(s);
        vm.expectRevert(ConsentSettlement.InvalidSignature.selector); adapter.settle(s, a, "");
        vm.expectRevert(ConsentSettlement.InvalidSignature.selector); adapter.settle(s, b, a);
        assertEq(token.balanceOf(address(core)), BUDGET);
    }

    function test_chain_and_verifying_contract_domain_separation() public {
        uint256 id = _job(client, address(adapter)); _claim(id, 60_000_000);
        ConsentSettlement.Settlement memory s = _terms(id, 60_000_000);
        (bytes memory a, bytes memory b) = _sign(s);
        vm.chainId(197);
        vm.expectRevert(ConsentSettlement.InvalidSignature.selector); adapter.settle(s, a, b);
        vm.chainId(196);
        ConsentSettlement other = new ConsentSettlement(core, fallbackAuthority, fees);
        bytes32 otherDigest = other.settlementDigest(s);
        bytes memory wrong = _signature(CLIENT_KEY, otherDigest);
        vm.expectRevert(ConsentSettlement.InvalidSignature.selector); adapter.settle(s, wrong, b);
        assertNotEq(adapter.settlementDigest(s), otherDigest);
    }

    function test_digest_matches_independent_eip712_encoding() public {
        uint256 id = _job(client, address(adapter));
        ConsentSettlement.Settlement memory s = _terms(id, 60_000_000);
        bytes32 domain = keccak256(abi.encode(
            keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
            keccak256("Private TapeOut Settlement"), keccak256("1"), uint256(196), address(adapter)));
        bytes32 fields = keccak256(abi.encode(adapter.SETTLEMENT_TYPEHASH(), s.escrow, s.jobId, s.client,
            s.provider, s.token, s.payoutReceiver, s.budget, s.priorSettled, s.cumulativeGross,
            s.platformFeeBP, s.evaluatorFeeBP, s.platformTreasury, s.deadline, s.nonce,
            s.sessionHash, s.termsHash, s.deliverable));
        assertEq(adapter.settlementDigest(s), keccak256(abi.encodePacked(hex"1901", domain, fields)));
    }

    function test_fee_change_and_treasury_change_require_fresh_approval() public {
        uint256 id = _job(client, address(adapter)); _claim(id, 60_000_000);
        ConsentSettlement.Settlement memory s = _terms(id, 60_000_000);
        (bytes memory a, bytes memory b) = _sign(s);
        core.setPlatformFee(100, treasury);
        vm.expectRevert(ConsentSettlement.StaleTerms.selector); adapter.settle(s, a, b);
        core.setPlatformFee(0, address(0x999));
        vm.expectRevert(ConsentSettlement.StaleTerms.selector); adapter.settle(s, a, b);
        core.setPlatformFee(0, treasury); core.setEvaluatorFee(100);
        vm.expectRevert(ConsentSettlement.StaleTerms.selector); adapter.settle(s, a, b);
    }

    function test_expiry_and_deadline_beyond_job_expiry_rejected() public {
        uint256 id = _job(client, address(adapter)); _claim(id, 60_000_000);
        ConsentSettlement.Settlement memory s = _terms(id, 60_000_000);
        (bytes memory a, bytes memory b) = _sign(s);
        vm.warp(s.deadline);
        vm.expectRevert(ConsentSettlement.Expired.selector); adapter.settle(s, a, b);
        s.deadline = core.getJob(id).expiredAt + 1;
        (a, b) = _sign(s);
        vm.expectRevert(ConsentSettlement.Expired.selector); adapter.settle(s, a, b);
    }

    function test_changed_claim_missing_claim_and_final_delivery_rejected() public {
        uint256 id = _job(client, address(adapter));
        ConsentSettlement.Settlement memory s = _terms(id, 60_000_000);
        (bytes memory a, bytes memory b) = _sign(s);
        vm.expectRevert(ERC8183.NoPendingClaim.selector); adapter.settle(s, a, b);
        _claim(id, 50_000_000);
        vm.expectRevert(ERC8183.NoPendingClaim.selector); adapter.settle(s, a, b);
        vm.prank(provider); core.rejectClaim(id, 50_000_000, keccak256("work"), "cancel", "");
        vm.prank(provider); core.submit(id, keccak256("final"), "");
        vm.expectRevert(ConsentSettlement.UnsupportedJob.selector); adapter.settle(s, a, b);
    }

    function test_earlier_partial_payment_invalidates_snapshot() public {
        uint256 id = _job(client, address(adapter)); _claim(id, 60_000_000);
        ConsentSettlement.Settlement memory s = _terms(id, 60_000_000);
        (bytes memory a, bytes memory b) = _sign(s);
        vm.prank(client); core.settleClaim(id, 10_000_000, "earlier", "");
        vm.expectRevert(ConsentSettlement.StaleTerms.selector); adapter.settle(s, a, b);
        _settle(_terms(id, 60_000_000));
        assertEq(token.balanceOf(provider), 60_000_000);
        assertEq(token.balanceOf(client), 40_000_000);
    }

    function test_failed_refund_rolls_back_provider_payment_nonce_and_claim() public {
        uint256 id = _job(client, address(adapter)); _claim(id, 60_000_000);
        ConsentSettlement.Settlement memory s = _terms(id, 60_000_000);
        bytes32 pending = core.pendingClaimHash(id);
        (bytes memory a, bytes memory b) = _sign(s);
        token.blockRecipient(client);
        vm.expectRevert(bytes("test transfer failure")); adapter.settle(s, a, b);
        assertEq(token.balanceOf(provider), 0);
        assertEq(token.balanceOf(address(core)), BUDGET);
        assertEq(core.getJob(id).settledAmount, 0);
        assertEq(core.pendingClaimHash(id), pending);
        assertEq(adapter.nonces(id), 0);
    }

    function test_refund_only_needs_both_signatures_but_no_positive_claim() public {
        uint256 id = _job(client, address(adapter));
        _settle(_terms(id, 0));
        assertEq(token.balanceOf(client), BUDGET);
        assertEq(token.balanceOf(provider), 0);
    }

    function test_full_release_is_supported_with_matching_claim() public {
        uint256 id = _job(client, address(adapter)); _claim(id, BUDGET);
        _settle(_terms(id, BUDGET));
        assertEq(token.balanceOf(provider), BUDGET);
        assertEq(token.balanceOf(client), 0);
    }

    function test_fallback_remains_available_if_negotiation_aborts() public {
        uint256 id = _job(client, address(adapter));
        vm.expectRevert(ConsentSettlement.Unauthorized.selector);
        adapter.decideFallback(id, false, "decision");
        vm.prank(fallbackAuthority); adapter.decideFallback(id, false, "decision");
        assertEq(token.balanceOf(client), BUDGET);
        assertEq(adapter.nonces(id), 1);
    }

    function test_fallback_can_pay_final_delivery_and_forward_fees() public {
        core.setEvaluatorFee(100);
        uint256 id = _job(client, address(adapter));
        vm.prank(provider); core.submit(id, keccak256("final"), "");
        vm.prank(fallbackAuthority); adapter.decideFallback(id, true, "decision");
        assertEq(token.balanceOf(provider), 99_000_000);
        adapter.sweepFees(IERC20(address(token)));
        assertEq(token.balanceOf(fees), 1_000_000);
    }

    function test_cannot_control_an_unrelated_evaluators_job() public {
        uint256 id = _job(client, address(0x999)); _claim(id, 60_000_000);
        ConsentSettlement.Settlement memory s = _terms(id, 60_000_000);
        (bytes memory a, bytes memory b) = _sign(s);
        vm.expectRevert(ConsentSettlement.UnsupportedJob.selector); adapter.settle(s, a, b);
        vm.prank(fallbackAuthority); vm.expectRevert(ConsentSettlement.UnsupportedJob.selector);
        adapter.decideFallback(id, false, "decision");
    }

    function test_contract_wallet_client_signature() public {
        Test1271Wallet wallet = new Test1271Wallet(client);
        uint256 id = _job(address(wallet), address(adapter)); _claim(id, 60_000_000);
        _settle(_terms(id, 60_000_000));
        assertEq(token.balanceOf(address(wallet)), 40_000_000);
    }

    function test_direct_core_fees_can_be_swept_by_anyone_only_to_fixed_recipient() public {
        core.setEvaluatorFee(200);
        uint256 id = _job(client, address(adapter));
        vm.prank(client); core.settleClaim(id, 30_000_000, "direct", "");
        assertEq(token.balanceOf(address(adapter)), 600_000);
        address stranger = address(0xBAD);
        vm.prank(stranger); uint256 swept = adapter.sweepFees(IERC20(address(token)));
        assertEq(swept, 600_000);
        assertEq(token.balanceOf(fees), 600_000);
        assertEq(token.balanceOf(stranger), 0);
        assertEq(token.balanceOf(address(core)), 70_000_000);
        assertEq(adapter.sweepFees(IERC20(address(token))), 0);
    }

    function test_failed_fee_sweep_preserves_fee_balance() public {
        core.setEvaluatorFee(200);
        uint256 id = _job(client, address(adapter));
        vm.prank(client); core.settleClaim(id, 30_000_000, "direct", "");
        token.blockRecipient(fees);
        vm.expectRevert(bytes("test transfer failure")); adapter.sweepFees(IERC20(address(token)));
        assertEq(token.balanceOf(address(adapter)), 600_000);
        assertEq(token.balanceOf(fees), 0);
    }

    function test_contract_provider_with_callback_settles_and_reentry_is_blocked() public {
        CallbackWallet wallet = new CallbackWallet(provider);
        wallet.configure(adapter, false);
        provider = address(wallet);
        uint256 id = _job(client, address(adapter)); _claim(id, 60_000_000);
        _settle(_terms(id, 60_000_000));
        assertEq(token.balanceOf(provider), 60_000_000);
        assertEq(token.balanceOf(client), 40_000_000);
        assertEq(wallet.calls(), 1);
        assertTrue(wallet.reentryBlocked());
        assertTrue(wallet.sweepBlocked());
        assertEq(adapter.nonces(id), 1);
    }

    function test_callback_failure_rolls_back_but_fallback_refund_remains_available() public {
        CallbackWallet wallet = new CallbackWallet(provider);
        wallet.configure(adapter, true);
        provider = address(wallet);
        uint256 id = _job(client, address(adapter)); _claim(id, 60_000_000);
        ConsentSettlement.Settlement memory s = _terms(id, 60_000_000);
        (bytes memory a, bytes memory b) = _sign(s);
        bytes32 claim = core.pendingClaimHash(id);
        vm.expectRevert(bytes("recipient rejected callback")); adapter.settle(s, a, b);
        assertEq(token.balanceOf(provider), 0);
        assertEq(token.balanceOf(address(core)), BUDGET);
        assertEq(adapter.nonces(id), 0);
        assertEq(core.pendingClaimHash(id), claim);
        vm.prank(fallbackAuthority); adapter.decideFallback(id, false, "recipient refuses");
        assertEq(token.balanceOf(client), BUDGET);
    }

    function test_callback_provider_can_receive_fallback_payment() public {
        CallbackWallet wallet = new CallbackWallet(provider);
        wallet.configure(adapter, false);
        provider = address(wallet);
        uint256 id = _job(client, address(adapter));
        vm.prank(provider); core.submit(id, "delivered", "");
        vm.prank(fallbackAuthority); adapter.decideFallback(id, true, "accepted");
        assertEq(token.balanceOf(provider), BUDGET);
        assertTrue(wallet.reentryBlocked());
        assertTrue(wallet.sweepBlocked());
    }

    function test_code_without_valid_1271_does_not_bypass_provider_signature() public {
        uint256 id = _job(client, address(adapter)); _claim(id, 60_000_000);
        ConsentSettlement.Settlement memory s = _terms(id, 60_000_000);
        (bytes memory a, bytes memory b) = _sign(s);
        vm.etch(provider, hex"00");
        vm.expectRevert(ConsentSettlement.InvalidSignature.selector); adapter.settle(s, a, b);
        assertEq(token.balanceOf(address(core)), BUDGET);
    }

    function test_principal_cannot_be_directed_to_adapter_and_swept_as_fees() public {
        vm.prank(client);
        uint256 id = core.createJob(provider, address(adapter), uint48(block.timestamp + 3600), "job", address(0), 0);
        vm.prank(provider); core.setPayoutReceiver(id, address(adapter));
        vm.prank(provider); core.setBudget(id, address(token), BUDGET, "");
        token.mint(client, BUDGET);
        vm.startPrank(client);
        token.approve(address(core), BUDGET); core.fund(id, address(token), BUDGET, "");
        vm.stopPrank();
        _claim(id, 60_000_000);
        ConsentSettlement.Settlement memory s = _terms(id, 60_000_000);
        s.payoutReceiver = address(adapter);
        (bytes memory a, bytes memory b) = _sign(s);
        vm.expectRevert(ConsentSettlement.UnsupportedJob.selector); adapter.settle(s, a, b);
        assertEq(token.balanceOf(address(adapter)), 0);
        vm.prank(client); vm.expectRevert(ConsentSettlement.PrincipalNotAccepted.selector);
        core.settleClaim(id, 60_000_000, "direct attempt", "");
        assertEq(token.balanceOf(address(adapter)), 0);
        assertEq(token.balanceOf(address(core)), BUDGET);
        assertEq(core.getJob(id).settledAmount, 0);
    }

    function testFuzz_conservation_with_fees(uint256 gross, uint256 platformBP, uint256 evaluatorBP) public {
        gross = bound(gross, 0, BUDGET);
        platformBP = bound(platformBP, 0, 5000);
        evaluatorBP = bound(evaluatorBP, 0, 10000 - platformBP);
        core.setPlatformFee(platformBP, treasury); core.setEvaluatorFee(evaluatorBP);
        uint256 id = _job(client, address(adapter));
        if (gross != 0) _claim(id, gross);
        _settle(_terms(id, gross));
        adapter.sweepFees(IERC20(address(token)));
        assertEq(token.balanceOf(provider) + token.balanceOf(client) + token.balanceOf(treasury)
            + token.balanceOf(fees), BUDGET);
        assertEq(token.balanceOf(client), BUDGET - gross);
        assertEq(token.balanceOf(address(core)), 0);
        assertEq(token.balanceOf(address(adapter)), 0);
    }
}
