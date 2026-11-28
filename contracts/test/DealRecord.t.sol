// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.28;
import {Test} from "forge-std/Test.sol";
import {DealRecord} from "../src/DealRecord.sol";

// A contract wallet that accepts signatures made by its owner's key (ERC-1271).
contract OwnedWallet {
    address immutable owner;
    constructor(address owner_) { owner = owner_; }
    function isValidSignature(bytes32 hash, bytes calldata signature) external view returns (bytes4) {
        (bytes32 r, bytes32 s) = abi.decode(signature[:64], (bytes32, bytes32));
        return ecrecover(hash, uint8(signature[64]), r, s) == owner ? bytes4(0x1626ba7e) : bytes4(0xffffffff);
    }
}

contract DealRecordTest is Test {
    DealRecord rec;
    uint256 constant KA = 0xA11CE; uint256 constant KB = 0xB0B; uint256 constant KC = 0xC0FFEE; uint256 constant KD = 0xD00D;
    address a; address b; address c; address d;
    bytes32 constant R = keccak256("a fingerprint");
    uint64 constant NOW = 1_800_000_000; uint64 constant UNTIL = NOW + 3600;
    event Recorded(bytes32 indexed receipt, address indexed first, address indexed second, uint64 at);

    function setUp() public { rec = new DealRecord(); a = vm.addr(KA); b = vm.addr(KB); c = vm.addr(KC); d = vm.addr(KD); vm.warp(NOW); }
    function sig(uint256 key, bytes32 receipt, address first, address second, uint64 deadline) internal view returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, rec.digest(receipt, first, second, deadline)); return abi.encodePacked(r, s, v);
    }

    function test_records_once_with_both_signatures_and_anyone_may_submit() public {
        bytes memory sa = sig(KA, R, a, b, UNTIL); bytes memory sb = sig(KB, R, a, b, UNTIL);
        vm.expectEmit(true, true, true, true); emit Recorded(R, a, b, NOW);
        vm.prank(c); rec.record(R, a, b, UNTIL, sa, sb);
        assertEq(rec.recordedAt(R, a, b), NOW);
        assertEq(rec.recordedAt(R, b, a), 0); assertEq(rec.recordedAt(R, a, c), 0);
        vm.expectRevert(DealRecord.AlreadyRecorded.selector); rec.record(R, a, b, UNTIL, sa, sb);
    }
    function test_another_pair_recording_the_same_fingerprint_cannot_block_or_replace_the_real_pair() public {
        bytes memory sc = sig(KC, R, c, d, UNTIL); bytes memory sd = sig(KD, R, c, d, UNTIL);
        rec.record(R, c, d, UNTIL, sc, sd);                       // someone who learned the fingerprint records it first
        assertEq(rec.recordedAt(R, a, b), 0);                     // the real pair is not shown as recorded
        bytes memory sa = sig(KA, R, a, b, UNTIL); bytes memory sb = sig(KB, R, a, b, UNTIL);
        vm.warp(NOW + 60); rec.record(R, a, b, UNTIL, sa, sb);    // and can still record
        assertEq(rec.recordedAt(R, a, b), NOW + 60); assertEq(rec.recordedAt(R, c, d), NOW);
    }
    function test_signatures_expire_at_the_deadline_both_signed() public {
        bytes memory sa = sig(KA, R, a, b, UNTIL); bytes memory sb = sig(KB, R, a, b, UNTIL);
        vm.warp(UNTIL + 1); vm.expectRevert(DealRecord.Expired.selector); rec.record(R, a, b, UNTIL, sa, sb);
        vm.expectRevert(abi.encodeWithSelector(DealRecord.SignatureRejected.selector, a)); rec.record(R, a, b, UNTIL + 7 days, sa, sb);   // a later deadline was never signed
        vm.warp(UNTIL); rec.record(R, a, b, UNTIL, sa, sb); assertEq(rec.recordedAt(R, a, b), UNTIL);
    }
    function test_rejects_a_missing_swapped_or_foreign_signature() public {
        bytes memory sa = sig(KA, R, a, b, UNTIL); bytes memory sb = sig(KB, R, a, b, UNTIL); bytes memory sc = sig(KC, R, a, b, UNTIL);
        vm.expectRevert(abi.encodeWithSelector(DealRecord.SignatureRejected.selector, b)); rec.record(R, a, b, UNTIL, sa, sa);
        vm.expectRevert(abi.encodeWithSelector(DealRecord.SignatureRejected.selector, a)); rec.record(R, a, b, UNTIL, sb, sb);
        vm.expectRevert(abi.encodeWithSelector(DealRecord.SignatureRejected.selector, b)); rec.record(R, a, b, UNTIL, sa, sc);
        vm.expectRevert(abi.encodeWithSelector(DealRecord.SignatureRejected.selector, a)); rec.record(R, a, b, UNTIL, hex"", sb);
        assertEq(rec.recordedAt(R, a, b), 0);
    }
    function test_a_signature_is_bound_to_the_fingerprint_the_pair_and_their_order() public {
        bytes32 other = keccak256("another fingerprint");
        bytes memory sa = sig(KA, R, a, b, UNTIL); bytes memory sb = sig(KB, R, a, b, UNTIL); bytes memory scForPairAC = sig(KC, R, a, c, UNTIL);
        vm.expectRevert(abi.encodeWithSelector(DealRecord.SignatureRejected.selector, a)); rec.record(other, a, b, UNTIL, sa, sb);
        vm.expectRevert(abi.encodeWithSelector(DealRecord.SignatureRejected.selector, b)); rec.record(R, b, a, UNTIL, sb, sa);
        vm.expectRevert(abi.encodeWithSelector(DealRecord.SignatureRejected.selector, a)); rec.record(R, a, c, UNTIL, sa, scForPairAC);
    }
    function test_rejects_empty_fingerprint_missing_or_identical_parties() public {
        bytes memory sa = sig(KA, R, a, a, UNTIL);
        vm.expectRevert(DealRecord.InvalidParties.selector); rec.record(R, a, a, UNTIL, sa, sa);
        vm.expectRevert(DealRecord.InvalidParties.selector); rec.record(R, address(0), b, UNTIL, sa, sa);
        vm.expectRevert(DealRecord.InvalidParties.selector); rec.record(R, a, address(0), UNTIL, sa, sa);
        vm.expectRevert(DealRecord.InvalidParties.selector); rec.record(bytes32(0), a, b, UNTIL, sa, sa);
    }
    function test_a_signature_for_another_deployment_or_chain_is_rejected() public {
        DealRecord elsewhere = new DealRecord();
        bytes memory sa = sig(KA, R, a, b, UNTIL); bytes memory sb = sig(KB, R, a, b, UNTIL);
        vm.expectRevert(abi.encodeWithSelector(DealRecord.SignatureRejected.selector, a)); elsewhere.record(R, a, b, UNTIL, sa, sb);
        vm.chainId(196);
        vm.expectRevert(abi.encodeWithSelector(DealRecord.SignatureRejected.selector, a)); rec.record(R, a, b, UNTIL, sa, sb);
    }
    function test_a_contract_wallet_signs_through_its_owner_key() public {
        OwnedWallet w = new OwnedWallet(a);
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(KA, rec.digest(R, address(w), b, UNTIL)); bytes memory sw = abi.encodePacked(r, s, v);
        bytes memory sb = sig(KB, R, address(w), b, UNTIL); bytes memory wrong = sig(KC, R, address(w), b, UNTIL);
        vm.expectRevert(abi.encodeWithSelector(DealRecord.SignatureRejected.selector, address(w))); rec.record(R, address(w), b, UNTIL, wrong, sb);
        rec.record(R, address(w), b, UNTIL, sw, sb); assertEq(rec.recordedAt(R, address(w), b), NOW);
    }
    function test_an_account_that_has_been_given_code_still_signs_with_its_own_key() public {
        vm.etch(a, hex"ef01000000000000000000000000000000000000000001");
        bytes memory sa = sig(KA, R, a, b, UNTIL); bytes memory sb = sig(KB, R, a, b, UNTIL);
        rec.record(R, a, b, UNTIL, sa, sb); assertEq(rec.recordedAt(R, a, b), NOW);
    }
    function testFuzz_only_the_two_named_keys_can_complete_a_record(bytes32 receipt, uint256 ka, uint256 kb, uint256 kx) public {
        ka = bound(ka, 1, type(uint128).max); kb = bound(kb, 1, type(uint128).max); kx = bound(kx, 1, type(uint128).max);
        address pa = vm.addr(ka); address pb = vm.addr(kb); vm.assume(pa != pb && receipt != bytes32(0) && kx != ka && kx != kb);
        bytes memory good = sig(ka, receipt, pa, pb, UNTIL); bytes memory forged = sig(kx, receipt, pa, pb, UNTIL); bytes memory second = sig(kb, receipt, pa, pb, UNTIL);
        vm.expectRevert(abi.encodeWithSelector(DealRecord.SignatureRejected.selector, pb)); rec.record(receipt, pa, pb, UNTIL, good, forged);
        rec.record(receipt, pa, pb, UNTIL, good, second); assertEq(rec.recordedAt(receipt, pa, pb), NOW);
    }
}
