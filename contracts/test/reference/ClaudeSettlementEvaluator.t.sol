// REVIEW COPY: original artifact unchanged; only imports adapted to pinned local dependencies.
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;
import {Test} from "forge-std/Test.sol";
import {ERC1967Proxy} from "@openzeppelin/contracts/proxy/ERC1967/ERC1967Proxy.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {SignatureChecker} from "@openzeppelin/contracts/utils/cryptography/SignatureChecker.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ERC8183} from "okx-base/ERC8183.sol";
import {MockUSDC} from "okx-base/mocks/MockUSDC.sol";

/// Evaluator for ERC-8183 jobs that offers ONE extra exit: a split both parties signed.
/// It holds no user funds and has no discretion over a split. With no agreement, a fixed arbiter decides all-or-nothing.
/// SPIKE: unaudited, written to test the consent-to-payment binding only.
contract SettlementEvaluator is EIP712 {
    using SafeERC20 for IERC20;
    struct Settlement {
        uint256 jobId;
        address client;
        address provider;
        address token;
        uint256 budget;
        uint256 providerAmount;   // cumulative gross amount released to the provider side; the rest is refunded
        bytes32 deliverable;
        bytes32 termsHash;        // binds the off-chain session: circuit digest, tick list and order, session nonce
        uint256 platformFeeBP;    // the escrow's fees as both parties saw them when they signed
        uint256 evaluatorFeeBP;
        uint256 deadline;
    }
    bytes32 public constant SETTLEMENT_TYPEHASH = keccak256(
        "Settlement(uint256 jobId,address client,address provider,address token,uint256 budget,uint256 providerAmount,bytes32 deliverable,bytes32 termsHash,uint256 platformFeeBP,uint256 evaluatorFeeBP,uint256 deadline)"
    );
    ERC8183 public immutable core;
    address public immutable arbiter;
    address public immutable feeRecipient;
    error Expired(); error BadSignature(); error FeesChanged(); error TermsMismatch(); error NotArbiter();
    event SplitSettled(uint256 indexed jobId, uint256 providerAmount, uint256 refunded, bytes32 termsHash);

    constructor(ERC8183 core_, address arbiter_, address feeRecipient_) EIP712("SettlementEvaluator", "1") {
        core = core_; arbiter = arbiter_; feeRecipient = feeRecipient_;
    }
    function digest(Settlement calldata s) public view returns (bytes32) {
        return _hashTypedDataV4(keccak256(abi.encode(SETTLEMENT_TYPEHASH, s))); // all members are static: same bytes as field-by-field
    }
    /// Anyone may send it. One transaction: pay the provider side `providerAmount`, refund the rest, close the job.
    function settle(Settlement calldata s, bytes calldata clientSig, bytes calldata providerSig) external {
        if (block.timestamp > s.deadline) revert Expired();
        ERC8183.Job memory j = core.getJob(s.jobId);
        if (j.client != s.client || j.provider != s.provider || j.paymentToken != s.token || j.budget != s.budget) revert TermsMismatch();
        if (core.platformFeeBP() != s.platformFeeBP || core.evaluatorFeeBP() != s.evaluatorFeeBP) revert FeesChanged();
        bytes32 h = digest(s);
        if (!SignatureChecker.isValidSignatureNow(j.client, h, clientSig)) revert BadSignature();
        if (!SignatureChecker.isValidSignatureNow(j.provider, h, providerSig)) revert BadSignature();
        if (s.providerAmount > j.settledAmount) core.approveClaim(s.jobId, s.providerAmount, s.deliverable, ""); // needs the provider's pending claim for exactly this
        core.reject(s.jobId, s.termsHash, "");                                                                    // refunds budget - settled
        emit SplitSettled(s.jobId, s.providerAmount, j.budget - s.providerAmount, s.termsHash);
    }
    function arbiterComplete(uint256 jobId, bytes32 reason) external { if (msg.sender != arbiter) revert NotArbiter(); core.complete(jobId, reason, ""); }
    function arbiterReject(uint256 jobId, bytes32 reason) external { if (msg.sender != arbiter) revert NotArbiter(); core.reject(jobId, reason, ""); }
    /// The escrow pays its evaluator fee to this contract; forward it. This contract never holds anything else.
    function sweepFees(IERC20 token) external { token.safeTransfer(feeRecipient, token.balanceOf(address(this))); }
}

contract SettlementEvaluatorTest is Test {
    ERC8183 core; MockUSDC usdc; SettlementEvaluator ev;
    address deployer = makeAddr("deployer"); address arbiter = makeAddr("arbiter"); address feeRecipient = makeAddr("feeRecipient"); address treasury = makeAddr("treasury");
    address client; uint256 clientKey; address provider; uint256 providerKey;
    uint256 constant BUDGET = 100_000_000; bytes32 constant WORK = keccak256("work"); bytes32 constant TERMS = keccak256("session:circuit b9d48075|ticks 25,50,75,100|nonce 1");

    function setUp() public {
        (client, clientKey) = makeAddrAndKey("client"); (provider, providerKey) = makeAddrAndKey("provider");
        vm.startPrank(deployer);
        usdc = new MockUSDC();
        core = ERC8183(address(new ERC1967Proxy(address(new ERC8183()), abi.encodeCall(ERC8183.initialize, (treasury, deployer)))));
        core.setPaymentTokenAllowed(address(usdc), true);
        vm.stopPrank();
        ev = new SettlementEvaluator(core, arbiter, feeRecipient);
        usdc.mint(client, 2 * BUDGET);
        vm.prank(client); usdc.approve(address(core), 2 * BUDGET);
    }
    function _job(address evaluator) internal returns (uint256 id) {
        vm.prank(client); id = core.createJob(provider, evaluator, uint48(block.timestamp + 7 days), "job", address(0), 0);
        vm.prank(provider); core.setBudget(id, address(usdc), BUDGET, "");
        vm.prank(client); core.fund(id, address(usdc), BUDGET, "");
    }
    function _terms(uint256 id, uint256 amount) internal view returns (SettlementEvaluator.Settlement memory s) {
        s = SettlementEvaluator.Settlement(id, client, provider, address(usdc), BUDGET, amount, WORK, TERMS, core.platformFeeBP(), core.evaluatorFeeBP(), block.timestamp + 1 days);
    }
    function _sign(uint256 key, SettlementEvaluator.Settlement memory s) internal view returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 t) = vm.sign(key, ev.digest(s)); return abi.encodePacked(r, t, v);
    }
    function _claim(uint256 id, uint256 amount) internal { vm.prank(provider); core.submitClaim(id, amount, WORK, ""); }

    // ---- settlement
    function test_signed_60_40_split_pays_both_and_closes_the_job() public {
        uint256 id = _job(address(ev)); _claim(id, 60_000_000);
        SettlementEvaluator.Settlement memory s = _terms(id, 60_000_000);
        uint256 before = usdc.balanceOf(client);
        vm.prank(makeAddr("anyone")); ev.settle(s, _sign(clientKey, s), _sign(providerKey, s));
        assertEq(usdc.balanceOf(provider), 60_000_000); assertEq(usdc.balanceOf(client) - before, 40_000_000);
        assertEq(usdc.balanceOf(address(core)), 0); assertEq(uint8(core.getJob(id).status), uint8(ERC8183.JobStatus.Rejected));
    }
    function test_with_fees_the_refund_is_exact_and_fees_come_out_of_the_provider_side() public {
        vm.startPrank(deployer); core.setPlatformFee(100, treasury); core.setEvaluatorFee(200); vm.stopPrank(); // 1% + 2%
        uint256 id = _job(address(ev)); _claim(id, 60_000_000);
        SettlementEvaluator.Settlement memory s = _terms(id, 60_000_000);
        uint256 before = usdc.balanceOf(client);
        ev.settle(s, _sign(clientKey, s), _sign(providerKey, s));
        assertEq(usdc.balanceOf(client) - before, 40_000_000, "refund exact");
        assertEq(usdc.balanceOf(provider), 58_200_000, "60 minus 3%");
        assertEq(usdc.balanceOf(treasury), 600_000);
        ev.sweepFees(usdc); assertEq(usdc.balanceOf(feeRecipient), 1_200_000); assertEq(usdc.balanceOf(address(ev)), 0);
    }
    function test_full_refund_and_full_payment_are_valid_splits() public {
        uint256 a = _job(address(ev)); SettlementEvaluator.Settlement memory s0 = _terms(a, 0);
        ev.settle(s0, _sign(clientKey, s0), _sign(providerKey, s0)); assertEq(usdc.balanceOf(provider), 0);
        uint256 b = _job(address(ev)); _claim(b, BUDGET); SettlementEvaluator.Settlement memory s1 = _terms(b, BUDGET);
        ev.settle(s1, _sign(clientKey, s1), _sign(providerKey, s1)); assertEq(usdc.balanceOf(provider), BUDGET);
    }
    // ---- refusal and tampering: nothing moves
    function test_one_signature_is_not_enough() public {
        uint256 id = _job(address(ev)); _claim(id, 60_000_000); SettlementEvaluator.Settlement memory s = _terms(id, 60_000_000);
        bytes memory p = _sign(providerKey, s); bytes memory c = _sign(clientKey, s); bytes memory stranger = _sign(0xBEEF, s);
        vm.expectRevert(SettlementEvaluator.BadSignature.selector); ev.settle(s, p, p);        // provider signs twice
        vm.expectRevert(SettlementEvaluator.BadSignature.selector); ev.settle(s, c, "");       // provider refuses after learning the result
        vm.expectRevert(SettlementEvaluator.BadSignature.selector); ev.settle(s, "", p);       // client refuses
        vm.expectRevert(SettlementEvaluator.BadSignature.selector); ev.settle(s, c, stranger); // someone else signs for the provider
        assertEq(usdc.balanceOf(address(core)), BUDGET); assertEq(uint8(core.getJob(id).status), uint8(ERC8183.JobStatus.Funded));
    }
    function test_changing_the_amount_after_signing_fails() public {
        uint256 id = _job(address(ev)); _claim(id, 75_000_000); SettlementEvaluator.Settlement memory s = _terms(id, 60_000_000);
        bytes memory c = _sign(clientKey, s); bytes memory p = _sign(providerKey, s);
        s.providerAmount = 75_000_000;
        vm.expectRevert(SettlementEvaluator.BadSignature.selector); ev.settle(s, c, p);
    }
    function test_the_claim_on_chain_must_match_the_signed_amount() public {
        uint256 id = _job(address(ev)); _claim(id, 75_000_000); SettlementEvaluator.Settlement memory s = _terms(id, 60_000_000);
        bytes memory c = _sign(clientKey, s); bytes memory p = _sign(providerKey, s);
        vm.expectRevert(ERC8183.NoPendingClaim.selector); ev.settle(s, c, p);
    }
    function test_expired_consent_fails() public {
        uint256 id = _job(address(ev)); _claim(id, 60_000_000); SettlementEvaluator.Settlement memory s = _terms(id, 60_000_000);
        bytes memory c = _sign(clientKey, s); bytes memory p = _sign(providerKey, s);
        vm.warp(s.deadline + 1); vm.expectRevert(SettlementEvaluator.Expired.selector); ev.settle(s, c, p);
    }
    function test_consent_cannot_be_replayed_on_another_job_or_another_evaluator() public {
        uint256 id = _job(address(ev)); _claim(id, 60_000_000); SettlementEvaluator.Settlement memory s = _terms(id, 60_000_000);
        bytes memory c = _sign(clientKey, s); bytes memory p = _sign(providerKey, s);
        uint256 id2 = _job(address(ev)); _claim(id2, 60_000_000); s.jobId = id2;
        vm.expectRevert(SettlementEvaluator.BadSignature.selector); ev.settle(s, c, p);                     // other job
        SettlementEvaluator ev2 = new SettlementEvaluator(core, arbiter, feeRecipient); s.jobId = id;
        vm.expectRevert(SettlementEvaluator.BadSignature.selector); ev2.settle(s, c, p);                    // other evaluator contract
        s.jobId = id; ev.settle(s, c, p);                                                                   // the real one works once
        vm.expectRevert(ERC8183.WrongStatus.selector); ev.settle(s, c, p);                                  // and never twice
    }
    function test_a_fee_change_after_signing_blocks_settlement() public {
        uint256 id = _job(address(ev)); _claim(id, 60_000_000); SettlementEvaluator.Settlement memory s = _terms(id, 60_000_000);
        bytes memory c = _sign(clientKey, s); bytes memory p = _sign(providerKey, s);
        vm.prank(deployer); core.setEvaluatorFee(5000);
        vm.expectRevert(SettlementEvaluator.FeesChanged.selector); ev.settle(s, c, p);
    }
    function test_no_split_after_final_submission() public {
        uint256 id = _job(address(ev)); SettlementEvaluator.Settlement memory s = _terms(id, 60_000_000);
        bytes memory c = _sign(clientKey, s); bytes memory p = _sign(providerKey, s);
        vm.prank(provider); core.submit(id, WORK, "");
        vm.expectRevert(ERC8183.WrongStatus.selector); ev.settle(s, c, p);
    }
    // ---- fallback when there is no agreement
    function test_without_agreement_the_arbiter_decides_all_or_nothing() public {
        uint256 a = _job(address(ev)); vm.prank(provider); core.submit(a, WORK, "");
        vm.prank(arbiter); ev.arbiterComplete(a, "ok"); assertEq(usdc.balanceOf(provider), BUDGET);
        uint256 b = _job(address(ev)); vm.prank(provider); core.submit(b, WORK, ""); uint256 before = usdc.balanceOf(client);
        vm.prank(arbiter); ev.arbiterReject(b, "bad"); assertEq(usdc.balanceOf(client) - before, BUDGET);
    }
    function test_only_the_arbiter_can_use_the_fallback() public {
        uint256 id = _job(address(ev)); vm.prank(provider); core.submit(id, WORK, "");
        vm.prank(client); vm.expectRevert(SettlementEvaluator.NotArbiter.selector); ev.arbiterReject(id, "x");
        vm.prank(provider); vm.expectRevert(SettlementEvaluator.NotArbiter.selector); ev.arbiterComplete(id, "x");
    }
}
