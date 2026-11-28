// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.28;
import {Script} from "forge-std/Script.sol";
import {console2} from "forge-std/console2.sol";
import {ERC1967Proxy} from "@openzeppelin/contracts/proxy/ERC1967/ERC1967Proxy.sol";
import {ERC8183} from "okx-base/ERC8183.sol";
import {ConsentSettlement} from "../src/ConsentSettlement.sol";
import {DealRecord} from "../src/DealRecord.sol";
import {SealedSwap} from "../src/SealedSwap.sol";
import {LocalDemoToken,LocalCircuitRegistry} from "../test-support/LocalDemo.sol";

// Explicitly rejects X Layer/mainnet. Broadcast only to a disposable local node.
contract DeployLocal is Script {
    struct Deployment {ERC8183 core;ConsentSettlement adapter;LocalDemoToken token;LocalCircuitRegistry processor;DealRecord record;SealedSwap swap;LocalDemoToken second;}
    function run() public returns(Deployment memory d) {
        require(block.chainid==31337,"LOCAL CHAIN 31337 ONLY");
        uint256 key=vm.envUint("LOCAL_DEPLOYER_KEY");address deployer=vm.addr(key);
        address buyer=vm.envAddress("LOCAL_BUYER");address provider=vm.envAddress("LOCAL_PROVIDER");
        require(buyer!=address(0) && provider!=address(0) && buyer!=provider && deployer!=buyer && deployer!=provider,"three separate local identities required");
        string memory circuitPath=string.concat(vm.projectRoot(),"/../artifacts/claude-posted-price-4.tapnet.hex");
        bytes memory netlist_=vm.parseBytes(vm.readLine(circuitPath));vm.closeFile(circuitPath);
        vm.startBroadcast(key);
        d.token=new LocalDemoToken(buyer);
        d.processor=new LocalCircuitRegistry(netlist_);
        d.core=ERC8183(address(new ERC1967Proxy(address(new ERC8183()),abi.encodeCall(ERC8183.initialize,(deployer,deployer)))));
        d.core.setPaymentTokenAllowed(address(d.token),true);
        d.core.setPlatformFee(100,deployer);d.core.setEvaluatorFee(100);
        d.adapter=new ConsentSettlement(d.core,deployer,deployer);
        d.record=new DealRecord();
        d.swap=new SealedSwap();d.second=new LocalDemoToken(provider);   // a second local token, held by the provider, for trade tests
        vm.stopBroadcast();
        string memory obj="local-deployment";
        vm.serializeUint(obj,"version",1);vm.serializeString(obj,"chainId","31337");
        vm.serializeString(obj,"rpcUrl","http://127.0.0.1:8545");
        vm.serializeAddress(obj,"escrow",address(d.core));vm.serializeAddress(obj,"adapter",address(d.adapter));
        vm.serializeAddress(obj,"processor",address(d.processor));vm.serializeAddress(obj,"record",address(d.record));vm.serializeAddress(obj,"swap",address(d.swap));
        string memory manifest=vm.serializeString(obj,"circuitId","0");
        console2.log("Candidate local manifest; addresses are usable only after local broadcast succeeds:");
        console2.log(manifest);console2.log("Local DEMO token:",address(d.token));console2.log("Second local token:",address(d.second));
        if(vm.envOr("WRITE_LOCAL_MANIFEST",false)) vm.writeJson(manifest,string.concat(vm.projectRoot(),"/../build/local-deployment.json"));
    }
}
