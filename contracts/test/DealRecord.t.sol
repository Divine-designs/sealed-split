// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.28;
import {Test} from "forge-std/Test.sol";
import {DealRecord} from "../src/DealRecord.sol";

contract DealRecordTest is Test {
    DealRecord rec;
    uint256 constant KA = 0xA11CE; uint256 constant KB = 0xB0B; uint256 constant KC = 0xC0FFEE;
    address a; address b; address c;
    bytes32 constant R = keccak256("a fingerprint");
    event Recorded(bytes32 indexed receipt, address indexed first, address indexed second, uint64 at);

    function setUp() public { rec = new DealRecord(); a = vm.addr(KA); b = vm.addr(KB); c = vm.addr(KC); vm.warp(1_800_000_000); }
    function sig(uint256 key, bytes32 receipt, address first, address second) internal view returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, rec.digest(receipt, first, second)); return abi.encodePacked(r, s, v);
    }

    function test_records_once_with_both_signatures_and_anyone_may_submit() public {
        bytes memory sa = sig(KA, R, a, b); bytes memory sb = sig(KB, R, a, b);
        vm.expectEmit(true, true, true, true); emit Recorded(R, a, b, 1_800_000_000);
        vm.prank(c); rec.record(R, a, b, sa, sb);
        (address first, address second, uint64 at) = rec.records(R);
        assertEq(first, a); assertEq(second, b); assertEq(at, 1_800_000_000);
        vm.expectRevert(DealRecord.AlreadyRecorded.selector); rec.record(R, a, b, sa, sb);
    }
    function test_rejects_a_missing_swapped_or_foreign_signature() public {
        bytes memory sa = sig(KA, R, a, b); bytes memory sb = sig(KB, R, a, b); bytes memory sc = sig(KC, R, a, b);
        vm.expectRevert(abi.encodeWithSelector(DealRecord.SignatureRejected.selector, b)); rec.record(R, a, b, sa, sa);
        vm.expectRevert(abi.encodeWithSelector(DealRecord.SignatureRejected.selector, a)); rec.record(R, a, b, sb, sb);
        vm.expectRevert(abi.encodeWithSelector(DealRecord.SignatureRejected.selector, b)); rec.record(R, a, b, sa, sc);
        vm.expectRevert(abi.encodeWithSelector(DealRecord.SignatureRejected.selector, a)); rec.record(R, a, b, hex"", sb);
        (, , uint64 at) = rec.records(R); assertEq(at, 0);
    }
    function test_a_signature_is_bound_to_the_fingerprint_the_pair_and_their_order() public {
        bytes32 other = keccak256("another fingerprint");
        bytes memory sa = sig(KA, R, a, b); bytes memory sb = sig(KB, R, a, b);
        vm.expectRevert(abi.encodeWithSelector(DealRecord.SignatureRejected.selector, a)); rec.record(other, a, b, sa, sb);
        vm.expectRevert(abi.encodeWithSelector(DealRecord.SignatureRejected.selector, b)); rec.record(R, b, a, sb, sa);
        bytes memory scForPairAC = sig(KC, R, a, c);   // computed first: expectRevert applies to the very next call
        vm.expectRevert(abi.encodeWithSelector(DealRecord.SignatureRejected.selector, a)); rec.record(R, a, c, sa, scForPairAC);
    }
    function test_rejects_empty_fingerprint_missing_or_identical_parties() public {
        bytes memory sa = sig(KA, R, a, a);
        vm.expectRevert(DealRecord.InvalidParties.selector); rec.record(R, a, a, sa, sa);
        vm.expectRevert(DealRecord.InvalidParties.selector); rec.record(R, address(0), b, sa, sa);
        vm.expectRevert(DealRecord.InvalidParties.selector); rec.record(R, a, address(0), sa, sa);
        vm.expectRevert(DealRecord.InvalidParties.selector); rec.record(bytes32(0), a, b, sa, sa);
    }
    function test_a_signature_for_another_deployment_or_chain_is_rejected() public {
        DealRecord elsewhere = new DealRecord();
        bytes memory sa = sig(KA, R, a, b); bytes memory sb = sig(KB, R, a, b);
        vm.expectRevert(abi.encodeWithSelector(DealRecord.SignatureRejected.selector, a)); elsewhere.record(R, a, b, sa, sb);
        vm.chainId(196);
        vm.expectRevert(abi.encodeWithSelector(DealRecord.SignatureRejected.selector, a)); rec.record(R, a, b, sa, sb);
    }
    function testFuzz_only_the_two_named_keys_can_complete_a_record(bytes32 receipt, uint256 ka, uint256 kb, uint256 kx) public {
        ka = bound(ka, 1, type(uint128).max); kb = bound(kb, 1, type(uint128).max); kx = bound(kx, 1, type(uint128).max);
        address pa = vm.addr(ka); address pb = vm.addr(kb); vm.assume(pa != pb && receipt != bytes32(0) && kx != ka && kx != kb);
        bytes memory good = sig(ka, receipt, pa, pb); bytes memory forged = sig(kx, receipt, pa, pb);
        vm.expectRevert(abi.encodeWithSelector(DealRecord.SignatureRejected.selector, pb)); rec.record(receipt, pa, pb, good, forged);
        bytes memory second = sig(kb, receipt, pa, pb); rec.record(receipt, pa, pb, good, second);
        (address first, , uint64 at) = rec.records(receipt); assertEq(first, pa); assertGt(at, 0);
    }
}
