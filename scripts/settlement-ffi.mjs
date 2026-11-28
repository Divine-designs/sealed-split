// Local Foundry test bridge. PUBLIC synthetic keys only; no RPC or transactions.
import { readFile } from 'node:fs/promises';
import { decodeAbiParameters, encodeAbiParameters, encodeFunctionData, keccak256, stringToHex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { NodeWebWorker } from './node-webworker-shim.mjs';
import { startParty } from '../browser/engine.mjs';
import { toBristol } from '../src/bristol.mjs';
import { CIRCUIT_DIGEST, PROGRAM_DIGEST, BACKEND_DIGEST, RULE_ID } from '../src/session.mjs';
import { buildSettlementReview } from '../src/settlement.mjs';
import { settlementABI } from '../src/payment-abi.mjs';
const [core,adapter,token,treasury,fees,fallback,jobId,budget,prior,now] = decodeAbiParameters(
  [...Array(6).fill({type:'address'}),...Array(4).fill({type:'uint256'})],process.argv[2]);
const accounts=[0xA11CE,0xB0B].map(key=>privateKeyToAccount('0x'+key.toString(16).padStart(64,'0')));
const session={ chainId:196n,adapter,escrow:core,client:accounts[0].address,provider:accounts[1].address,
  token,payoutReceiver:accounts[1].address,platformTreasury:treasury,feeRecipient:fees,fallbackAuthority:fallback,
  // Synthetic registry reference: computation -> consent -> EVM, not chain RPC.
  processor:'0x0000000000000000000000000000000000000017',circuitId:7n,
  jobId,budget,priorSettled:prior,adapterNonce:0n,jobExpiresAt:now+3600n,
  platformFeeBP:125n,evaluatorFeeBP:75n,issuedAt:now,expiresAt:now+600n,
  circuitDigest:CIRCUIT_DIGEST,programDigest:PROGRAM_DIGEST,backendDigest:BACKEND_DIGEST,ruleId:RULE_ID,
  sessionNonce:keccak256(process.argv[2]),options:[prior,budget*3n/10n,budget*6n/10n,budget] };
const hex=(await readFile(new URL('../artifacts/claude-posted-price-4.tapnet.hex',import.meta.url),'utf8')).trim();
const compiled=toBristol({nIn:12,nOut:5,netlist:Uint8Array.from(Buffer.from(hex.slice(2),'hex'))});
globalThis.Worker=NodeWebWorker;
// Fixed test coin shares select option 2. Each worker receives its own bits only.
const inputs=[[1,1,1,1,0,1],[1,1,1,1,0,0]], parties=[];
for(let party=0;party<2;party++) parties.push(startParty({party,compiled,ownBits:Uint8Array.from(inputs[party]),timeoutMs:30000,
  send(channel,data){queueMicrotask(()=>parties[1-party].receive(channel,data));}}));
try {
  const results=await Promise.all(parties.map(p=>p.result));
  if(results.some(r=>JSON.stringify(r.output)!=='[1,0,0,1,0]')) throw new Error('Private results disagree');
  const review=buildSettlementReview({session,output:results[0].output,deadline:now+300n,deliverable:keccak256(stringToHex('synthetic delivered work'))},now);
  const signatures=await Promise.all(accounts.map(a=>a.signTypedData(review.typed)));
  const fn=settlementABI.find(f=>f.name==='settle');
  const calldata=encodeFunctionData({abi:settlementABI,functionName:'settle',args:[review.typed.message,...signatures]});
  process.stdout.write(encodeAbiParameters([fn.inputs[0],{type:'bytes'},{type:'bytes'},{type:'bytes32'},{type:'bytes'},{type:'bytes'}],
    [review.typed.message,...signatures,review.digest,calldata,review.claimRequest.data]));
} finally {parties.forEach(p=>p.cancel());}
