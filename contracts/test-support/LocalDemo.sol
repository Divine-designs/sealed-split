// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.28;
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

// LOCAL DEVELOPMENT ONLY. Not a TapeOut deployment or a valuable token.
contract LocalDemoToken is ERC20 {
    constructor(address buyer) ERC20("Local demo token", "DEMO") {_mint(buyer,1_000_000);}
    function decimals() public pure override returns(uint8) {return 6;}
}
contract LocalCircuitRegistry {
    bytes private circuit;
    constructor(bytes memory netlist_) {require(netlist_.length==273,"expected 39 gates");circuit=netlist_;}
    function circuitInfo(uint256 id) external pure returns(uint32,uint32,uint32,uint32) {
        require(id==0,"unknown fixture circuit");return(12,5,0,39);
    }
    function netlist(uint256 id) external view returns(bytes memory) {require(id==0,"unknown fixture circuit");return circuit;}
}
