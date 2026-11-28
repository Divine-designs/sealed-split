// Local EVM integration bridge. Snapshot/RPC are test doubles; calldata is
// executed by Foundry against actual reference contracts. No network or wallet.
import { readFile } from 'node:fs/promises';
import { decodeAbiParameters, encodeAbiParameters, keccak256, stringToHex, zeroAddress } from 'viem';
import { normalizeDeployment } from '../src/deployment.mjs';
import { prepareCreateJob, prepareBudget, prepareFunding } from '../src/job-client.mjs';
import { prepareExpiredRecovery } from '../src/refund-recovery.mjs';
const mode=process.argv[2];
const [escrow,adapter,token,processor,treasury,fees,fallback,buyer,provider,now,jobId,budget,prior,status,expiry,allowance,pending] = decodeAbiParameters(
  [...Array(9).fill({type:'address'}),...Array(7).fill({type:'uint256'}),{type:'bytes32'}],process.argv[3]);
const netlist=(await readFile(new URL('../artifacts/claude-posted-price-4.tapnet.hex',import.meta.url),'utf8')).trim();
const config=normalizeDeployment({version:1,chainId:'196',rpcUrl:'https://example.invalid',escrow,adapter,processor,circuitId:'0'});
const snapshot={client:buyer,provider,paymentToken:budget===0n?zeroAddress:token,payoutReceiver:zeroAddress,status:Number(status),expiredAt:Number(expiry),
  evaluator:adapter,hook:zeroAddress,budget,settledAmount:prior,description:'integration job'};
const rpc={getChainId:async()=>196,getBlock:async()=>({number:1n,timestamp:now,hash:'0x'+'12'.repeat(32)}),getBytecode:async()=> '0x6000',
  readContract:async({functionName,blockNumber})=>{
    if(blockNumber!==1n)throw new Error('Unpinned read');
    const values={core:escrow,fallbackAuthority:fallback,feeRecipient:fees,platformTreasury:treasury,platformFeeBP:125n,evaluatorFeeBP:75n,
      paused:false,circuitInfo:[12,5,0,39],netlist,getJob:snapshot,decimals:6,symbol:'TEST',allowedPaymentTokens:true,balanceOf:100000000n,allowance,pendingClaimHash:pending,EVALUATION_GRACE_PERIOD:3600n};
    if(!Object.hasOwn(values,functionName))throw new Error('Unexpected read '+functionName);return values[functionName];
  },call:async()=>({data:'0x'})};
let tx;
if(mode==='create')tx=await prepareCreateJob(config,rpc,buyer,{provider,expiresAt:expiry,description:'integration job'},now);
else if(mode==='budget')tx=await prepareBudget(config,rpc,provider,{jobId,token,amount:100000000n},now);
else if(mode==='fund')tx=await prepareFunding(config,rpc,buyer,{jobId,token,budget},now);
else if(mode==='recover')tx=await prepareExpiredRecovery(config,rpc,buyer,{jobId,expected:snapshot,claim:{cumulativeAmount:60000000n,deliverable:keccak256(stringToHex('recovery')),optParams:'0x'}},now);
else throw new Error('Unsupported integration action');
process.stdout.write(encodeAbiParameters([{type:'address'},{type:'bytes'}],[tx.to,tx.data]));
