// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.28;
import {Test} from "forge-std/Test.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {SealedSwap} from "../src/SealedSwap.sol";

contract Coin is ERC20 {
    constructor(string memory n) ERC20(n, n) {}
    function mint(address to, uint256 amount) external { _mint(to, amount); }
}
// A contract wallet that accepts signatures made by its owner's key (ERC-1271).
contract OwnedWallet {
    address immutable owner;
    constructor(address owner_) { owner = owner_; }
    function isValidSignature(bytes32 hash, bytes calldata signature) external view returns (bytes4) {
        (bytes32 r, bytes32 s) = abi.decode(signature[:64], (bytes32, bytes32));
        return ecrecover(hash, uint8(signature[64]), r, s) == owner ? bytes4(0x1626ba7e) : bytes4(0xffffffff);
    }
}
// Takes 1% of every transfer.
contract TaxedCoin is ERC20 {
    constructor() ERC20("TAX", "TAX") {}
    function mint(address to, uint256 amount) external { _mint(to, amount); }
    function _update(address from, address to, uint256 value) internal override {
        if (from != address(0) && to != address(0)) { super._update(from, address(0xdead), value / 100); super._update(from, to, value - value / 100); }
        else super._update(from, to, value);
    }
}
// Tries to run a second trade from inside a transfer.
contract ReentrantCoin is ERC20 {
    SealedSwap swap; SealedSwap.Trade other; bytes s1; bytes s2; bool armed;
    constructor() ERC20("RE", "RE") {}
    function mint(address to, uint256 amount) external { _mint(to, amount); }
    function arm(SealedSwap swap_, SealedSwap.Trade memory other_, bytes memory s1_, bytes memory s2_) external { swap = swap_; other = other_; s1 = s1_; s2 = s2_; armed = true; }
    function _update(address from, address to, uint256 value) internal override {
        super._update(from, to, value);
        if (armed) { armed = false; swap.execute(other, s1, s2); }
    }
}

contract SealedSwapTest is Test {
    SealedSwap swap; Coin wokb; Coin usdt;
    uint256 constant KS = 0x5E11E4; uint256 constant KB = 0xB0B; uint256 constant KX = 0xBAD;
    address seller; address buyer; address stranger;
    uint64 constant NOW = 1_800_000_000;
    bytes32 constant DIGEST = 0x2f24e35e340b2d9e920ee8140f2724ce25204adbaf19926211c3efd892ae397a;
    event Swapped(bytes32 indexed digest, address indexed seller, address indexed buyer, address sellToken, uint256 sellAmount, address payToken, uint256 payAmount);

    function setUp() public {
        swap = new SealedSwap(); wokb = new Coin("WOKB"); usdt = new Coin("USDT");
        seller = vm.addr(KS); buyer = vm.addr(KB); stranger = vm.addr(KX); vm.warp(NOW);
        wokb.mint(seller, 10 ether); usdt.mint(buyer, 1_000e6);
        vm.prank(seller); wokb.approve(address(swap), type(uint256).max);
        vm.prank(buyer); usdt.approve(address(swap), type(uint256).max);
    }
    function trade() internal view returns (SealedSwap.Trade memory) {
        return SealedSwap.Trade(seller, buyer, address(wokb), 1 ether, address(usdt), 82e6, NOW + 3600, keccak256("one"));
    }
    function sig(uint256 key, SealedSwap.Trade memory t) internal view returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, swap.digest(t)); return abi.encodePacked(r, s, v);
    }

    function test_both_sides_move_in_one_call_and_anyone_may_submit() public {
        SealedSwap.Trade memory t = trade(); bytes memory a = sig(KS, t); bytes memory b = sig(KB, t); bytes32 d = swap.digest(t);
        vm.expectEmit(true, true, true, true); emit Swapped(d, seller, buyer, address(wokb), 1 ether, address(usdt), 82e6);
        vm.prank(stranger); swap.execute(t, a, b);
        assertEq(wokb.balanceOf(seller), 9 ether); assertEq(wokb.balanceOf(buyer), 1 ether);
        assertEq(usdt.balanceOf(buyer), 918e6); assertEq(usdt.balanceOf(seller), 82e6);
        assertEq(wokb.balanceOf(address(swap)), 0); assertEq(usdt.balanceOf(address(swap)), 0); assertEq(wokb.balanceOf(stranger), 0);
        assertEq(swap.state(d), 1);
        vm.expectRevert(SealedSwap.NotOpen.selector); swap.execute(t, a, b);
    }
    function test_any_change_to_the_terms_invalidates_the_signatures() public {
        SealedSwap.Trade memory t = trade(); bytes memory a = sig(KS, t); bytes memory b = sig(KB, t);
        SealedSwap.Trade memory x = trade(); x.payAmount = 1e6;
        vm.expectRevert(abi.encodeWithSelector(SealedSwap.SignatureRejected.selector, seller)); swap.execute(x, a, b);
        x = trade(); x.sellAmount = 10 ether;
        vm.expectRevert(abi.encodeWithSelector(SealedSwap.SignatureRejected.selector, seller)); swap.execute(x, a, b);
        x = trade(); x.buyer = stranger; bytes memory c = sig(KX, x);
        vm.expectRevert(abi.encodeWithSelector(SealedSwap.SignatureRejected.selector, seller)); swap.execute(x, a, c);
        x = trade(); x.deadline = NOW + 30 days;
        vm.expectRevert(abi.encodeWithSelector(SealedSwap.SignatureRejected.selector, seller)); swap.execute(x, a, b);
        x = trade(); x.salt = keccak256("two");
        vm.expectRevert(abi.encodeWithSelector(SealedSwap.SignatureRejected.selector, seller)); swap.execute(x, a, b);
        x = trade(); (x.seller, x.buyer) = (x.buyer, x.seller);
        vm.expectRevert(abi.encodeWithSelector(SealedSwap.SignatureRejected.selector, buyer)); swap.execute(x, a, b);
        assertEq(wokb.balanceOf(seller), 10 ether); assertEq(usdt.balanceOf(buyer), 1_000e6);
    }
    function test_one_signature_is_never_enough() public {
        SealedSwap.Trade memory t = trade(); bytes memory a = sig(KS, t); bytes memory forged = sig(KX, t);
        vm.expectRevert(abi.encodeWithSelector(SealedSwap.SignatureRejected.selector, buyer)); swap.execute(t, a, forged);
        vm.expectRevert(abi.encodeWithSelector(SealedSwap.SignatureRejected.selector, buyer)); swap.execute(t, a, a);
        vm.expectRevert(abi.encodeWithSelector(SealedSwap.SignatureRejected.selector, buyer)); swap.execute(t, a, hex"");
    }
    function test_expires_and_either_person_can_cancel_but_nobody_else() public {
        SealedSwap.Trade memory t = trade(); bytes memory a = sig(KS, t); bytes memory b = sig(KB, t);
        vm.prank(stranger); vm.expectRevert(SealedSwap.NotAParty.selector); swap.cancel(t);
        vm.prank(buyer); swap.cancel(t); assertEq(swap.state(swap.digest(t)), 2);
        vm.expectRevert(SealedSwap.NotOpen.selector); swap.execute(t, a, b);
        vm.prank(seller); vm.expectRevert(SealedSwap.NotOpen.selector); swap.cancel(t);
        SealedSwap.Trade memory u = trade(); u.salt = keccak256("later"); bytes memory ua = sig(KS, u); bytes memory ub = sig(KB, u);
        vm.warp(u.deadline + 1); vm.expectRevert(SealedSwap.Expired.selector); swap.execute(u, ua, ub);
        vm.warp(u.deadline); swap.execute(u, ua, ub); assertEq(usdt.balanceOf(seller), 82e6);
    }
    function test_if_either_side_cannot_pay_nothing_moves() public {
        SealedSwap.Trade memory t = trade(); t.payAmount = 5_000e6; bytes memory a = sig(KS, t); bytes memory b = sig(KB, t);
        vm.expectRevert(); swap.execute(t, a, b);
        assertEq(wokb.balanceOf(seller), 10 ether); assertEq(wokb.balanceOf(buyer), 0); assertEq(swap.state(swap.digest(t)), 0);
        SealedSwap.Trade memory u = trade(); u.salt = keccak256("no allowance"); bytes memory ua = sig(KS, u); bytes memory ub = sig(KB, u);
        vm.prank(buyer); usdt.approve(address(swap), 0);
        vm.expectRevert(); swap.execute(u, ua, ub);
        assertEq(wokb.balanceOf(seller), 10 ether); assertEq(usdt.balanceOf(buyer), 1_000e6);
    }
    function test_rejects_malformed_trades() public {
        bytes memory e = hex"";
        SealedSwap.Trade memory t = trade(); t.buyer = seller; vm.expectRevert(SealedSwap.InvalidTrade.selector); swap.execute(t, e, e);
        t = trade(); t.sellAmount = 0; vm.expectRevert(SealedSwap.InvalidTrade.selector); swap.execute(t, e, e);
        t = trade(); t.payAmount = 0; vm.expectRevert(SealedSwap.InvalidTrade.selector); swap.execute(t, e, e);
        t = trade(); t.payToken = address(wokb); vm.expectRevert(SealedSwap.InvalidTrade.selector); swap.execute(t, e, e);
        t = trade(); t.seller = address(0); vm.expectRevert(SealedSwap.InvalidTrade.selector); swap.execute(t, e, e);
        t = trade(); t.sellToken = address(0); vm.expectRevert(SealedSwap.InvalidTrade.selector); swap.execute(t, e, e);
        t = trade(); t.payToken = address(0); vm.expectRevert(SealedSwap.InvalidTrade.selector); swap.execute(t, e, e);
    }
    function test_a_token_that_takes_a_fee_on_transfer_is_refused() public {
        TaxedCoin tax = new TaxedCoin(); tax.mint(seller, 100 ether); vm.prank(seller); tax.approve(address(swap), type(uint256).max);
        SealedSwap.Trade memory t = trade(); t.sellToken = address(tax); bytes memory a = sig(KS, t); bytes memory b = sig(KB, t);
        vm.expectRevert(abi.encodeWithSelector(SealedSwap.ShortTransfer.selector, address(tax))); swap.execute(t, a, b);
        assertEq(tax.balanceOf(seller), 100 ether); assertEq(usdt.balanceOf(buyer), 1_000e6);
    }
    function test_a_token_cannot_run_a_second_trade_from_inside_a_transfer() public {
        ReentrantCoin re = new ReentrantCoin(); re.mint(seller, 100 ether); vm.prank(seller); re.approve(address(swap), type(uint256).max);
        SealedSwap.Trade memory inner = trade(); bytes memory ia = sig(KS, inner); bytes memory ib = sig(KB, inner);
        SealedSwap.Trade memory outer = trade(); outer.sellToken = address(re); outer.salt = keccak256("outer"); bytes memory oa = sig(KS, outer); bytes memory ob = sig(KB, outer);
        re.arm(swap, inner, ia, ib);
        vm.expectRevert(); swap.execute(outer, oa, ob);
        assertEq(wokb.balanceOf(seller), 10 ether); assertEq(usdt.balanceOf(buyer), 1_000e6);
    }
    function test_a_signature_for_another_deployment_or_chain_is_rejected() public {
        SealedSwap elsewhere = new SealedSwap(); SealedSwap.Trade memory t = trade(); bytes memory a = sig(KS, t); bytes memory b = sig(KB, t);
        vm.expectRevert(abi.encodeWithSelector(SealedSwap.SignatureRejected.selector, seller)); elsewhere.execute(t, a, b);
        vm.chainId(196); vm.expectRevert(abi.encodeWithSelector(SealedSwap.SignatureRejected.selector, seller)); swap.execute(t, a, b);
    }
    function test_an_account_that_has_been_given_code_still_signs_with_its_own_key() public {
        // EIP-7702: an ordinary account can carry code. Its own key must keep working.
        vm.etch(seller, hex"ef01000000000000000000000000000000000000000001");
        SealedSwap.Trade memory t = trade(); bytes memory a = sig(KS, t); bytes memory b = sig(KB, t);
        swap.execute(t, a, b); assertEq(usdt.balanceOf(seller), 82e6); assertEq(wokb.balanceOf(buyer), 1 ether);
    }
    function test_a_contract_wallet_signs_through_its_owner_and_nobody_else_can() public {
        OwnedWallet w = new OwnedWallet(seller); wokb.mint(address(w), 1 ether); vm.prank(address(w)); wokb.approve(address(swap), type(uint256).max);
        SealedSwap.Trade memory t = trade(); t.seller = address(w); bytes memory ok = sig(KS, t); bytes memory b = sig(KB, t); bytes memory forged = sig(KX, t);
        vm.expectRevert(abi.encodeWithSelector(SealedSwap.SignatureRejected.selector, address(w))); swap.execute(t, forged, b);
        swap.execute(t, ok, b); assertEq(usdt.balanceOf(address(w)), 82e6);
    }
    function test_an_old_signature_can_be_cancelled_before_a_second_attempt() public {
        // Signed at 80, the other side stalls, a second draw gives 86. Without a cancel the first stays live.
        SealedSwap.Trade memory first = trade(); first.payAmount = 80e6; bytes memory fa = sig(KS, first); bytes memory fb = sig(KB, first);
        vm.prank(seller); swap.cancel(first);
        vm.expectRevert(SealedSwap.NotOpen.selector); swap.execute(first, fa, fb);
        SealedSwap.Trade memory second = trade(); second.payAmount = 86e6; second.salt = keccak256("second"); bytes memory sa = sig(KS, second); bytes memory sb = sig(KB, second);
        swap.execute(second, sa, sb); assertEq(usdt.balanceOf(seller), 86e6);
    }
    function test_the_digest_is_the_one_the_browser_signs() public {
        // The same fixed trade, contract address and chain are hashed in test/trade.test.mjs.
        deployCodeTo("SealedSwap.sol:SealedSwap", address(0x00000000000000000000000000000000005Ea1ed)); vm.chainId(196);
        SealedSwap.Trade memory t = SealedSwap.Trade(address(0x1111111111111111111111111111111111111111), address(0x2222222222222222222222222222222222222222),
            address(0xe538905cf8410324e03A5A23C1c177a474D59b2b), 10000000000000000, address(0x779Ded0c9e1022225f8E0630b35a9b54bE713736), 820000, 1800001800, bytes32(uint256(0xabcd)));
        assertEq(SealedSwap(address(0x00000000000000000000000000000000005Ea1ed)).digest(t), DIGEST);
    }
    function testFuzz_totals_are_conserved_and_only_the_two_people_are_touched(uint96 sellAmount, uint96 payAmount, bytes32 salt) public {
        sellAmount = uint96(bound(sellAmount, 1, 10 ether)); payAmount = uint96(bound(payAmount, 1, 1_000e6));
        SealedSwap.Trade memory t = SealedSwap.Trade(seller, buyer, address(wokb), sellAmount, address(usdt), payAmount, NOW + 60, salt);
        bytes memory a = sig(KS, t); bytes memory b = sig(KB, t);
        vm.prank(stranger); swap.execute(t, a, b);
        assertEq(wokb.balanceOf(seller) + wokb.balanceOf(buyer), 10 ether); assertEq(usdt.balanceOf(seller) + usdt.balanceOf(buyer), 1_000e6);
        assertEq(wokb.balanceOf(buyer), sellAmount); assertEq(usdt.balanceOf(seller), payAmount);
        assertEq(wokb.balanceOf(stranger) + usdt.balanceOf(stranger) + wokb.balanceOf(address(swap)) + usdt.balanceOf(address(swap)), 0);
    }
}
