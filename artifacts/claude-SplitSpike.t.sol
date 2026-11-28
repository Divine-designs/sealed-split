// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;
import {Test} from "forge-std/Test.sol";
import {ERC1967Proxy} from "@openzeppelin/contracts/proxy/ERC1967/ERC1967Proxy.sol";
import {ERC8183} from "../contracts/ERC8183.sol";
import {MockUSDC} from "../contracts/mocks/MockUSDC.sol";

/// A settlement-aware evaluator: it can only finish a job as the split BOTH parties signed off on.
/// (Signatures are replaced by two on-chain approvals to keep the spike short.)
contract SplitEvaluator {
    ERC8183 immutable core;
    mapping(uint256 => mapping(address => uint256)) public agreed; // jobId => party => provider amount + 1
    constructor(ERC8183 c) { core = c; }
    function agree(uint256 jobId, uint256 providerAmount) external { agreed[jobId][msg.sender] = providerAmount + 1; }
    /// One transaction: release `providerAmount` to the provider, refund the rest to the client.
    function settle(uint256 jobId, bytes32 deliverable) external {
        ERC8183.Job memory j = core.getJob(jobId);
        uint256 a = agreed[jobId][j.client];
        require(a != 0 && a == agreed[jobId][j.provider], "both parties must agree on the same split");
        core.approveClaim(jobId, a - 1, deliverable, "");   // pays the provider (needs the provider's pending claim for exactly this amount)
        core.reject(jobId, "settled", "");                  // refunds budget - settled to the client
    }
}

contract SplitSpike is Test {
    ERC8183 core; MockUSDC usdc; SplitEvaluator ev;
    address deployer = makeAddr("deployer"); address client = makeAddr("client"); address provider = makeAddr("provider");
    uint256 constant BUDGET = 100_000_000; // 100 USDC

    function setUp() public {
        vm.startPrank(deployer);
        usdc = new MockUSDC();
        ERC8183 impl = new ERC8183();
        core = ERC8183(address(new ERC1967Proxy(address(impl), abi.encodeCall(ERC8183.initialize, (deployer, deployer)))));
        core.setPaymentTokenAllowed(address(usdc), true);
        vm.stopPrank();
        ev = new SplitEvaluator(core);
        usdc.mint(client, BUDGET);
        vm.prank(client); usdc.approve(address(core), BUDGET);
    }
    function _funded() internal returns (uint256 id) {
        vm.prank(client); id = core.createJob(provider, address(ev), uint48(block.timestamp + 3600), "job", address(0), 0);
        vm.prank(provider); core.setBudget(id, address(usdc), BUDGET, "");
        vm.prank(client); core.fund(id, address(usdc), BUDGET, "");
    }

    function test_split_60_40_in_one_transaction_before_final_submission() public {
        uint256 id = _funded();
        vm.prank(provider); core.submitClaim(id, 60_000_000, keccak256("work"), "");
        vm.prank(client); ev.agree(id, 60_000_000);
        vm.prank(provider); ev.agree(id, 60_000_000);
        ev.settle(id, keccak256("work"));                       // anyone can send it
        assertEq(usdc.balanceOf(provider), 60_000_000, "provider gets 60");
        assertEq(usdc.balanceOf(client), 40_000_000, "client gets 40 back");
        assertEq(usdc.balanceOf(address(core)), 0, "escrow empty");
    }
    function test_no_settlement_unless_both_agree_on_the_same_number() public {
        uint256 id = _funded();
        vm.prank(provider); core.submitClaim(id, 60_000_000, keccak256("work"), "");
        vm.prank(client); ev.agree(id, 50_000_000);
        vm.prank(provider); ev.agree(id, 60_000_000);
        vm.expectRevert(bytes("both parties must agree on the same split"));
        ev.settle(id, keccak256("work"));
    }
    function test_after_final_submission_no_split_is_possible() public {
        uint256 id = _funded();
        vm.prank(provider); core.submit(id, keccak256("work"), "");      // the normal "deliver" step
        vm.prank(provider); vm.expectRevert(ERC8183.WrongStatus.selector); core.submitClaim(id, 60_000_000, keccak256("work"), "");
        vm.prank(client);   vm.expectRevert(ERC8183.WrongStatus.selector); core.settleClaim(id, 60_000_000, keccak256("work"), "");
        // only all-or-nothing is left: complete (everything to the provider) or reject (everything back)
        vm.prank(address(ev)); core.reject(id, "r", "");
        assertEq(usdc.balanceOf(client), BUDGET); assertEq(usdc.balanceOf(provider), 0);
    }
    function test_a_side_contract_that_is_not_the_evaluator_cannot_split() public {
        vm.prank(client); uint256 id = core.createJob(provider, makeAddr("someone else's evaluator"), uint48(block.timestamp + 3600), "job", address(0), 0);
        vm.prank(provider); core.setBudget(id, address(usdc), BUDGET, "");
        vm.prank(client); core.fund(id, address(usdc), BUDGET, "");
        vm.prank(provider); core.submitClaim(id, 60_000_000, keccak256("work"), "");
        vm.prank(client); ev.agree(id, 60_000_000); vm.prank(provider); ev.agree(id, 60_000_000);
        vm.expectRevert(ERC8183.Unauthorized.selector);
        ev.settle(id, keccak256("work"));
    }
}
