// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.28;

import {ERC8183} from "okx-base/ERC8183.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {SignatureChecker} from "@openzeppelin/contracts/utils/cryptography/SignatureChecker.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {IDisburser} from "okx-base/IDisburser.sol";
import {IERC165} from "@openzeppelin/contracts/utils/introspection/IERC165.sol";

/// @notice Experimental evaluator for newly configured, hook-free ERC8183 jobs.
/// @dev Signatures authorize a visible payout, NOT a private-computation proof.
///      The immutable fallback authority retains all-or-nothing decision power.
///      Tested against one pinned reference implementation, not live OKX escrow.
contract ConsentSettlement is EIP712, ReentrancyGuard, IDisburser {
    using SafeERC20 for IERC20;

    struct Settlement {
        address escrow;
        uint256 jobId;
        address client;
        address provider;
        address token;
        address payoutReceiver;
        uint256 budget;
        uint256 priorSettled;
        uint256 cumulativeGross;
        uint256 platformFeeBP;
        uint256 evaluatorFeeBP;
        address platformTreasury;
        uint256 deadline;
        uint256 nonce;
        bytes32 sessionHash;
        bytes32 termsHash;
        bytes32 deliverable;
    }

    bytes32 public constant SETTLEMENT_TYPEHASH = keccak256(
        "Settlement(address escrow,uint256 jobId,address client,address provider,address token,address payoutReceiver,uint256 budget,uint256 priorSettled,uint256 cumulativeGross,uint256 platformFeeBP,uint256 evaluatorFeeBP,address platformTreasury,uint256 deadline,uint256 nonce,bytes32 sessionHash,bytes32 termsHash,bytes32 deliverable)"
    );
    ERC8183 public immutable core;
    address public immutable fallbackAuthority;
    address public immutable feeRecipient;
    mapping(uint256 => uint256) public nonces;

    error InvalidConfiguration();
    error Unauthorized();
    error UnsupportedJob();
    error StaleTerms();
    error Expired();
    error InvalidAmount();
    error InvalidSignature();
    error PrincipalNotAccepted();

    event ApprovalInvalidated(uint256 indexed jobId, uint256 nonce, address indexed party);
    event ConsensualSettlement(uint256 indexed jobId, bytes32 indexed digest, bytes32 indexed sessionHash,
        uint256 providerNet, uint256 clientRefund, uint256 platformFee, uint256 evaluatorFee);
    event FallbackDecision(uint256 indexed jobId, bool providerPaid, bytes32 reason);
    event FeesForwarded(address indexed token, address indexed recipient, uint256 amount);

    constructor(ERC8183 core_, address fallback_, address fees_)
        EIP712("Private TapeOut Settlement", "1")
    {
        if (address(core_).code.length == 0 || fallback_ == address(0) || fees_ == address(0)
            || fallback_ == address(this) || fees_ == address(this)) revert InvalidConfiguration();
        core = core_;
        fallbackAuthority = fallback_;
        feeRecipient = fees_;
    }

    function settlementDigest(Settlement calldata s) public view returns (bytes32) {
        // Every field is static: the tuple encodes exactly the EIP-712 field words.
        return _hashTypedDataV4(keccak256(abi.encode(SETTLEMENT_TYPEHASH, s)));
    }

    /// @dev The core also exposes direct client payment paths. Reject using this
    ///      adapter as their principal payout destination before it can be swept
    ///      as a fee. ERC20 fee transfers do not invoke this core payout hook.
    function supportsInterface(bytes4 id) external pure returns (bool) {
        return id == type(IDisburser).interfaceId || id == type(IERC165).interfaceId;
    }

    function onDisbursement(uint256, bytes4, address, uint256, bytes calldata) external pure {
        revert PrincipalNotAccepted();
    }

    /// @notice Either party can revoke all outstanding approvals for this job.
    /// @dev Revocation takes effect when mined; it cannot undo a mined settlement.
    function invalidate(uint256 jobId) external nonReentrant {
        ERC8183.Job memory j = core.getJob(jobId);
        if (j.evaluator != address(this)) revert UnsupportedJob();
        if (msg.sender != j.client && msg.sender != j.provider) revert Unauthorized();
        emit ApprovalInvalidated(jobId, ++nonces[jobId], msg.sender);
    }

    /// @notice Recover fees arriving from direct core payments as well as this adapter.
    /// @dev This adapter never escrows principal. Funds can only go to its fixed
    ///      fee recipient; callers cannot select a destination or retain a reward.
    function sweepFees(IERC20 token) external nonReentrant returns (uint256) {
        return _sweepFees(token);
    }

    function _sweepFees(IERC20 token) private returns (uint256 amount) {
        amount = token.balanceOf(address(this));
        if (amount != 0) {
            token.safeTransfer(feeRecipient, amount);
            emit FeesForwarded(address(token), feeRecipient, amount);
        }
    }

    function settle(Settlement calldata s, bytes calldata clientSignature, bytes calldata providerSignature)
        external nonReentrant
    {
        if (s.escrow != address(core) || s.nonce != nonces[s.jobId]
            || s.sessionHash == bytes32(0) || s.termsHash == bytes32(0)) revert StaleTerms();
        ERC8183.Job memory j = _supportedJob(s.jobId);
        if (j.status != ERC8183.JobStatus.Funded) revert UnsupportedJob();
        if (block.timestamp >= s.deadline || s.deadline > j.expiredAt) revert Expired();
        address recipient = j.payoutReceiver == address(0) ? j.provider : j.payoutReceiver;
        if (s.client != j.client || s.provider != j.provider || s.token != j.paymentToken
            || s.payoutReceiver != recipient || s.budget != j.budget || s.priorSettled != j.settledAmount
            || s.platformFeeBP != core.platformFeeBP() || s.evaluatorFeeBP != core.evaluatorFeeBP()
            || s.platformTreasury != core.platformTreasury()) revert StaleTerms();
        if (s.cumulativeGross < j.settledAmount || s.cumulativeGross > j.budget) revert InvalidAmount();

        bytes32 digest = settlementDigest(s);
        if (!SignatureChecker.isValidSignatureNow(j.client, digest, clientSignature)
            || !SignatureChecker.isValidSignatureNow(j.provider, digest, providerSignature)) {
            revert InvalidSignature();
        }
        ++nonces[s.jobId];
        uint256 delta = s.cumulativeGross - j.settledAmount;
        uint256 platformFee = delta * s.platformFeeBP / 10000;
        uint256 evaluatorFee = delta * s.evaluatorFeeBP / 10000;
        // Positive release requires the provider's matching pending claim.
        // Zero additional release is a mutually authorized refund of the remainder.
        if (delta != 0) core.approveClaim(s.jobId, s.cumulativeGross, s.deliverable, "");
        core.reject(s.jobId, digest, "");
        // Fee collection is a separate pull operation. A frozen fee recipient
        // or unsolicited dust must never block principal settlement.
        emit ConsensualSettlement(s.jobId, digest, s.sessionHash, delta - platformFee - evaluatorFee,
            j.budget - s.cumulativeGross, platformFee, evaluatorFee);
    }

    /// @notice Existing all-or-nothing evaluator authority stays available.
    /// @dev This is an explicit trusted fallback, not an arbitration implementation.
    function decideFallback(uint256 jobId, bool payProvider, bytes32 reason) external nonReentrant {
        if (msg.sender != fallbackAuthority) revert Unauthorized();
        _supportedJob(jobId);
        ++nonces[jobId];
        if (payProvider) {
            core.complete(jobId, reason, "");
        } else {
            core.reject(jobId, reason, "");
        }
        emit FallbackDecision(jobId, payProvider, reason);
    }

    function _supportedJob(uint256 jobId) private view returns (ERC8183.Job memory j) {
        j = core.getJob(jobId);
        address recipient = j.payoutReceiver == address(0) ? j.provider : j.payoutReceiver;
        // Smart-wallet code is not a reason to deny payment. Core payout callbacks
        // execute inside both core and adapter reentrancy guards; callback failure
        // rolls back payment. Never allow principal to enter this fee-only adapter.
        if (j.evaluator != address(this) || j.hook != address(0)
            || recipient == address(this) || j.client == j.provider) revert UnsupportedJob();
    }
}
