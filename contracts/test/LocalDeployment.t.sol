// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.28;
import {Test} from "forge-std/Test.sol";
import {DeployLocal} from "../script/DeployLocal.s.sol";
contract LocalDeploymentTest is Test {
    function test_local_fixture_has_configured_roles_token_and_exact_circuit() public {
        vm.chainId(31337);vm.setEnv("LOCAL_DEPLOYER_KEY","1");
        vm.setEnv("LOCAL_BUYER",vm.toString(vm.addr(0xA11CE)));vm.setEnv("LOCAL_PROVIDER",vm.toString(vm.addr(0xB0B)));
        vm.setEnv("WRITE_LOCAL_MANIFEST","false");
        DeployLocal.Deployment memory d=(new DeployLocal()).run();
        assertEq(address(d.adapter.core()),address(d.core));assertEq(d.adapter.fallbackAuthority(),vm.addr(1));
        assertEq(d.token.balanceOf(vm.addr(0xA11CE)),1_000_000);assertEq(d.token.decimals(),6);
        assertTrue(d.core.allowedPaymentTokens(address(d.token)));assertEq(d.core.platformFeeBP(),100);assertEq(d.core.evaluatorFeeBP(),100);
        (uint32 nIn,uint32 nOut,uint32 nState,uint32 gates)=d.processor.circuitInfo(0);
        assertEq(nIn,12);assertEq(nOut,5);assertEq(nState,0);assertEq(gates,39);
        assertEq(d.processor.netlist(0),vm.parseBytes(vm.readLine(string.concat(vm.projectRoot(),"/../artifacts/claude-posted-price-4.tapnet.hex"))));
    }
    function test_deployment_script_rejects_xlayer_chain() public {
        vm.chainId(196);DeployLocal script=new DeployLocal();vm.expectRevert("LOCAL CHAIN 31337 ONLY");script.run();
    }
}
