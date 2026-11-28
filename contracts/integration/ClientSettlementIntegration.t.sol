// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.28;
import {Test} from "forge-std/Test.sol";
import {ERC1967Proxy} from "@openzeppelin/contracts/proxy/ERC1967/ERC1967Proxy.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC8183} from "okx-base/ERC8183.sol";
import {ConsentSettlement} from "../src/ConsentSettlement.sol";

contract IntegrationToken is ERC20 {
    constructor() ERC20("Synthetic integration token", "TEST") {}
    function mint(address who, uint256 amount) external { _mint(who, amount); }
}

// Real WASM workers + viem EIP712 signatures + local EVM execution.
// This does not exercise browser/WebRTC, chain RPC or a real TapeOut processor.
contract ClientSettlementIntegrationTest is Test {
    ERC8183 core;
    ConsentSettlement adapter;
    IntegrationToken token;
    address client;
    address provider;
    address constant TREASURY = address(0xFEE1);
    address constant FEES = address(0xFEE2);
    address constant FALLBACK = address(0xA8B);
    uint256 constant BUDGET = 100_000_000;

    function setUp() public {
        vm.warp(1000); vm.chainId(196);
        client=vm.addr(0xA11CE); provider=vm.addr(0xB0B);
        token=new IntegrationToken();
        core=ERC8183(address(new ERC1967Proxy(address(new ERC8183()),abi.encodeCall(ERC8183.initialize,(address(this),address(this))))));
        core.setPaymentTokenAllowed(address(token),true);
        core.setPlatformFee(125,TREASURY); core.setEvaluatorFee(75);
        adapter=new ConsentSettlement(core,FALLBACK,FEES);
    }
    function runFlow(uint256 prior) internal {
        vm.prank(client);
        uint256 id=core.createJob(provider,address(adapter),uint48(block.timestamp+3600),"integration",address(0),0);
        vm.prank(provider); core.setBudget(id,address(token),BUDGET,"");
        token.mint(client,BUDGET);
        vm.startPrank(client); token.approve(address(core),BUDGET); core.fund(id,address(token),BUDGET,""); vm.stopPrank();
        if(prior>0) {
            bytes32 early=keccak256("earlier partial work");
            vm.prank(provider); core.submitClaim(id,prior,early,"");
            vm.prank(address(adapter)); core.approveClaim(id,prior,early,"");
        }
        settleJob(id,prior);
    }
    function settleJob(uint256 id,uint256 prior) internal {
        string[] memory cmd=new string[](3);
        cmd[0]="node"; cmd[1]=string.concat(vm.projectRoot(),"/../scripts/settlement-ffi.mjs");
        cmd[2]=vm.toString(abi.encode(address(core),address(adapter),address(token),TREASURY,FEES,FALLBACK,id,BUDGET,prior,block.timestamp));
        (ConsentSettlement.Settlement memory s,bytes memory a,bytes memory b,bytes32 digest,bytes memory data,bytes memory claim)=
            abi.decode(vm.ffi(cmd),(ConsentSettlement.Settlement,bytes,bytes,bytes32,bytes,bytes));
        assertEq(digest,adapter.settlementDigest(s),"JavaScript/Solidity digest mismatch");
        assertEq(s.cumulativeGross,60_000_000); assertEq(s.priorSettled,prior);
        assertEq(data,abi.encodeCall(ConsentSettlement.settle,(s,a,b)));
        vm.prank(provider); (bool claimOK,)=address(core).call(claim); assertTrue(claimOK,"JS claim calldata rejected");
        // Changing a JS-approved result must fail before any fund movement.
        ConsentSettlement.Settlement memory altered=abi.decode(abi.encode(s),(ConsentSettlement.Settlement));
        altered.cumulativeGross+=1;
        vm.expectRevert(); adapter.settle(altered,a,b);
        assertEq(token.balanceOf(address(core)),BUDGET-prior);
        (bool paid,bytes memory reason)=address(adapter).call(data);
        if(!paid) assembly {revert(add(reason,32),mload(reason))}
        assertEq(token.balanceOf(provider),58_800_000);
        assertEq(token.balanceOf(client),40_000_000);
        assertEq(token.balanceOf(TREASURY),750_000);
        assertEq(token.balanceOf(address(adapter)),450_000);
        assertEq(token.balanceOf(address(core)),0);
        assertEq(adapter.nonces(id),1);
        (bool replay,)=address(adapter).call(data); assertFalse(replay,"replayed settlement");
    }
    function clientAction(string memory mode,address actor,uint256 id) internal {
        uint256 budget;uint256 prior;uint256 state;uint256 expiry=block.timestamp+3600;
        if(id!=0) {ERC8183.Job memory j=core.getJob(id);budget=j.budget;prior=j.settledAmount;state=uint256(j.status);expiry=j.expiredAt;}
        string[] memory cmd=new string[](4);cmd[0]="node";cmd[1]=string.concat(vm.projectRoot(),"/../scripts/job-flow-ffi.mjs");cmd[2]=mode;
        cmd[3]=vm.toString(abi.encode(address(core),address(adapter),address(token),address(0x17),TREASURY,FEES,FALLBACK,
            client,provider,block.timestamp,id,budget,prior,state,expiry,token.allowance(client,address(core)),core.pendingClaimHash(id)));
        (address target,bytes memory data)=abi.decode(vm.ffi(cmd),(address,bytes));
        require(target==address(core)||target==address(token),"unexpected transaction target");
        vm.prank(actor);(bool ok,bytes memory reason)=target.call(data);
        if(!ok) assembly {revert(add(reason,32),mload(reason))}
    }
    function test_javascript_job_setup_funding_and_private_settlement_journey() public {
        token.mint(client,BUDGET);
        clientAction("create",client,0);uint256 id=core.jobCounter();assertEq(id,1);
        assertEq(core.getJob(id).provider,provider);assertEq(core.getJob(id).evaluator,address(adapter));
        clientAction("budget",provider,id);assertEq(core.getJob(id).budget,BUDGET);
        clientAction("fund",client,id);assertEq(token.allowance(client,address(core)),BUDGET);
        assertEq(uint256(core.getJob(id).status),0); // Approval alone must not fund.
        clientAction("fund",client,id);assertEq(uint256(core.getJob(id).status),1);
        assertEq(token.balanceOf(address(core)),BUDGET);assertEq(token.allowance(client,address(core)),0);
        settleJob(id,0);
    }
    function test_wasm_result_and_javascript_signatures_settle_real_local_escrow() public {runFlow(0);}
    function test_javascript_expired_claim_recovery_requires_two_separate_steps() public {
        token.mint(client,BUDGET);
        clientAction("create",client,0); uint256 id=core.jobCounter();
        clientAction("budget",provider,id); clientAction("fund",client,id); clientAction("fund",client,id);
        vm.prank(provider); core.submitClaim(id,60_000_000,keccak256("recovery"),"");
        vm.warp(core.getJob(id).expiredAt);
        vm.expectRevert(); core.claimRefund(id);
        clientAction("recover",client,id);
        assertEq(core.pendingClaimHash(id),bytes32(0));
        assertEq(token.balanceOf(client),0,"claim rejection must not move funds");
        assertEq(token.balanceOf(address(core)),BUDGET);
        clientAction("recover",client,id);
        assertEq(token.balanceOf(client),BUDGET);
        assertEq(token.balanceOf(address(core)),0);
        assertEq(token.balanceOf(provider),0);
        assertEq(uint256(core.getJob(id).status),5);
    }
    function test_prior_payment_is_preserved_and_only_increment_is_charged() public {runFlow(20_000_000);}
}
