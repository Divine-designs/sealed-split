// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.28;
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {SignatureChecker} from "@openzeppelin/contracts/utils/cryptography/SignatureChecker.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @title Swaps two tokens between two people, only on terms both of them signed.
/// @notice The contract never holds tokens. Each person allows it to move their side, then signs the
/// same trade. One call moves both sides or neither. Nobody else can be the recipient, change an
/// amount, or run a trade twice. How the two people arrived at the price is not checked here: a
/// signature is that person's consent to exactly these terms.
/// @dev No owner, no fee, no upgrade path. Tokens that take a fee on transfer are refused, because
/// the person receiving would get less than they signed for.
contract SealedSwap is EIP712, ReentrancyGuard {
    using SafeERC20 for IERC20;
    struct Trade {
        address seller;        // gives sellToken, receives payToken
        address buyer;         // gives payToken, receives sellToken
        address sellToken;
        uint256 sellAmount;
        address payToken;
        uint256 payAmount;
        uint64 deadline;       // last second at which the trade may run
        bytes32 salt;          // makes otherwise identical trades distinct
    }
    bytes32 public constant TRADE_TYPEHASH = keccak256(
        "Trade(address seller,address buyer,address sellToken,uint256 sellAmount,address payToken,uint256 payAmount,uint64 deadline,bytes32 salt)");
    /// 0 = open, 1 = done, 2 = cancelled by one of the two
    mapping(bytes32 digest => uint8) public state;
    event Swapped(bytes32 indexed digest, address indexed seller, address indexed buyer, address sellToken, uint256 sellAmount, address payToken, uint256 payAmount);
    event Cancelled(bytes32 indexed digest, address indexed by);
    error InvalidTrade();
    error Expired();
    error NotOpen();
    error NotAParty();
    error SignatureRejected(address signer);
    error ShortTransfer(address token);

    constructor() EIP712("Sealed Split Swap", "1") {}

    /// @notice The exact digest each person signs for a trade.
    function digest(Trade calldata t) public view returns (bytes32) {
        return _hashTypedDataV4(keccak256(abi.encode(TRADE_TYPEHASH, t.seller, t.buyer, t.sellToken, t.sellAmount, t.payToken, t.payAmount, t.deadline, t.salt)));
    }

    /// @notice Anyone may submit a trade that both people signed. Both sides move, or nothing does.
    function execute(Trade calldata t, bytes calldata sellerSignature, bytes calldata buyerSignature) external nonReentrant {
        if (t.seller == address(0) || t.buyer == address(0) || t.seller == t.buyer || t.sellToken == address(0) || t.payToken == address(0) ||
            t.sellToken == t.payToken || t.sellAmount == 0 || t.payAmount == 0) revert InvalidTrade();
        if (block.timestamp > t.deadline) revert Expired();
        bytes32 d = digest(t);
        if (state[d] != 0) revert NotOpen();
        if (!_signed(t.seller, d, sellerSignature)) revert SignatureRejected(t.seller);
        if (!_signed(t.buyer, d, buyerSignature)) revert SignatureRejected(t.buyer);
        state[d] = 1;
        _move(IERC20(t.sellToken), t.seller, t.buyer, t.sellAmount);
        _move(IERC20(t.payToken), t.buyer, t.seller, t.payAmount);
        emit Swapped(d, t.seller, t.buyer, t.sellToken, t.sellAmount, t.payToken, t.payAmount);
    }

    /// @notice Either person can withdraw their consent before the trade runs.
    function cancel(Trade calldata t) external {
        if (msg.sender != t.seller && msg.sender != t.buyer) revert NotAParty();
        bytes32 d = digest(t);
        if (state[d] != 0) revert NotOpen();
        state[d] = 2;
        emit Cancelled(d, msg.sender);
    }

    // A person's own key always counts, including for an account that has been given code
    // (EIP-7702). A contract wallet is asked through ERC-1271.
    function _signed(address signer, bytes32 hash, bytes calldata signature) private view returns (bool) {
        (address recovered, ECDSA.RecoverError problem, ) = ECDSA.tryRecover(hash, signature);
        if (problem == ECDSA.RecoverError.NoError && recovered == signer) return true;
        return signer.code.length != 0 && SignatureChecker.isValidERC1271SignatureNow(signer, hash, signature);
    }

    // The recipient must end up with exactly the signed amount.
    function _move(IERC20 token, address from, address to, uint256 amount) private {
        uint256 before = token.balanceOf(to);
        token.safeTransferFrom(from, to, amount);
        if (token.balanceOf(to) - before != amount) revert ShortTransfer(address(token));
    }
}
