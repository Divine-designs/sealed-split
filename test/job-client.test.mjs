import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeFunctionData, encodeAbiParameters, encodeEventTopics, erc20Abi, getAddress, zeroAddress, zeroHash } from 'viem';
import { normalizeDeployment, assertDeploymentSession } from '../src/deployment.mjs';
import { deploymentSnapshot, tokenMetadata, tokenAmount, loadJob, createJobSession, prepareCreateJob, prepareBudget, prepareFunding, prepareProviderClaim, prepareRevocation, jobCreatedFromReceipt } from '../src/job-client.mjs';
import { jobABI } from '../src/job-abi.mjs';
import { fixture, rpcFor, NOW, BLOCK, addr, digest } from './fixtures/session.mjs';
const s=fixture();
const raw={version:1,chainId:'196',rpcUrl:'https://example.invalid/rpc',escrow:s.escrow,adapter:s.adapter,processor:s.processor,circuitId:'7'};
const config=normalizeDeployment(raw);
function rpc(status=0,overrides={}) {
  const base=rpcFor(s), block=base.getBlock;
  const oldRead=base.readContract;
  return {...base,getBytecode:async()=> '0x6000',getBlock:async({blockNumber=BLOCK})=>block({blockNumber}),
    async readContract(args) {
      if(Object.hasOwn(overrides,args.functionName))return overrides[args.functionName];
      if(args.functionName==='getJob')return {...await oldRead(args),status,description:'test job'};
      const values={decimals:6,symbol:'TEST',paused:false,allowedPaymentTokens:true,balanceOf:1000000n,allowance:0n,pendingClaimHash:zeroHash};
      if(Object.hasOwn(values,args.functionName))return values[args.functionName];return oldRead(args);
    },call:async()=>({data:'0x'})};
}

test('deployment is independently pinned and rejects unsupported URLs, chains and substitutions',()=>{
  assert.equal(config.chainId,196n);assertDeploymentSession(config,{...s,escrow:getAddress(s.escrow)});
  for(const change of [{rpcUrl:'http://example.com'},{rpcUrl:'https://user:pass@example.com'},{chainId:'1'},{adapter:s.escrow},{circuitId:'-1'},{extra:1}])assert.throws(()=>normalizeDeployment({...raw,...change}));
  assert.doesNotThrow(()=>normalizeDeployment({...raw,chainId:'31337',rpcUrl:'http://127.0.0.1:8545'}));
  assert.throws(()=>assertDeploymentSession(config,{...s,escrow:getAddress(s.escrow),adapter:addr(80)}),/configured/);
});
test('token amounts never silently round or accept scientific/negative/overflow notation',()=>{
  assert.equal(tokenAmount('0.5',6),500000n);assert.equal(tokenAmount('1',0),1n);
  for(const text of ['1.0000001','1e6','-1',' 1','01','1.'])assert.throws(()=>tokenAmount(text,6));
  assert.throws(()=>tokenAmount((1n<<256n).toString(),0));
});
test('deployment and job reads reject missing code, paused core, wrong circuit and unrelated job',async()=>{
  const good=rpc();await deploymentSnapshot(config,good,NOW);
  await assert.rejects(()=>deploymentSnapshot(config,{...good,getBytecode:async()=> '0x'},NOW),/not deployed/);
  await assert.rejects(()=>deploymentSnapshot(config,rpc(0,{paused:true}),NOW),/paused/);
  await assert.rejects(()=>deploymentSnapshot(config,rpc(0,{core:addr(99)}),NOW),/incompatible/);
  await assert.rejects(()=>deploymentSnapshot(config,rpc(0,{netlist:'0x00'}),NOW),/circuit/);
  const job=(await loadJob(config,good,1n,NOW)).job;
  await assert.rejects(()=>loadJob(config,rpc(0,{getJob:{...job,evaluator:addr(90)}}),1n,NOW),/configured/);
});
test('new job uses chosen provider, configured adapter, no hook, and an independent fallback',async()=>{
  const args={provider:s.provider,expiresAt:NOW+3600n,description:'Delivered artwork'};
  const tx=await prepareCreateJob(config,rpc(),s.client,args,NOW), decoded=decodeFunctionData({abi:jobABI,data:tx.data});
  assert.equal(decoded.functionName,'createJob');assert.equal(decoded.args[0],s.provider);assert.equal(decoded.args[1],config.adapter);assert.equal(decoded.args[4],zeroAddress);assert.equal(tx.value,0n);
  await assert.rejects(()=>prepareCreateJob(config,rpc(),s.client,{...args,provider:s.client},NOW),/distinct/);
  await assert.rejects(()=>prepareCreateJob(config,rpc(),s.client,{...args,expiresAt:NOW+100n},NOW),/expiry/);
  await assert.rejects(()=>prepareCreateJob(config,rpc(0,{fallbackAuthority:s.client}),s.client,args,NOW),/independent/);
});
test('only provider can set an open job budget using an allowed token',async()=>{
  const args={jobId:1n,token:s.token,amount:500000n};
  const tx=await prepareBudget(config,rpc(),s.provider,args,NOW);
  const data=decodeFunctionData({abi:jobABI,data:tx.data});assert.equal(data.functionName,'setBudget');assert.equal(data.args[2],500000n);
  await assert.rejects(()=>prepareBudget(config,rpc(),s.client,args,NOW),/provider/);
  await assert.rejects(()=>prepareBudget(config,rpc(1),s.provider,args,NOW),/state/);
  await assert.rejects(()=>prepareBudget(config,rpc(0,{allowedPaymentTokens:false}),s.provider,args,NOW),/allow/);
});
test('funding separately resets allowance, approves only budget and funds exact reviewed token/amount',async()=>{
  const args={jobId:1n,token:s.token,budget:s.budget};
  for(const [allowance,expected] of [[0n,s.budget],[1n,0n]]) {
    const tx=await prepareFunding(config,rpc(0,{allowance}),s.client,args,NOW), decoded=decodeFunctionData({abi:erc20Abi,data:tx.data});
    assert.equal(decoded.functionName,'approve');assert.equal(decoded.args[0],config.escrow);assert.equal(decoded.args[1],expected);
  }
  const funded=await prepareFunding(config,rpc(0,{allowance:s.budget}),s.client,args,NOW), data=decodeFunctionData({abi:jobABI,data:funded.data});
  assert.equal(data.functionName,'fund');assert.equal(data.args[1],getAddress(s.token));assert.equal(data.args[2],s.budget);
  await assert.rejects(()=>prepareFunding(config,rpc(),s.client,{...args,budget:s.budget+1n},NOW),/changed/);
  await assert.rejects(()=>prepareFunding(config,rpc(),s.provider,args,NOW),/client/);
  await assert.rejects(()=>prepareFunding(config,rpc(0,{balanceOf:0n}),s.client,args,NOW),/balance/);
  await assert.rejects(()=>prepareFunding(config,{...rpc(),call:async()=>{throw new Error('simulation reverted');}},s.client,args,NOW),/simulation/);
});
test('funded session is derived from the actual job and current nonce, not a peer-supplied snapshot',async()=>{
  const session=await createJobSession(config,rpc(1),1n,s.options,NOW);
  assert.equal(session.client,s.client);assert.equal(session.budget,s.budget);assert.equal(session.escrow,config.escrow);
  assert.equal(session.expiresAt,NOW+1800n);assert.ok(Object.isFrozen(session.options));
  await assert.rejects(()=>createJobSession(config,rpc(0),1n,s.options,NOW),/eligible/);
  await assert.rejects(()=>createJobSession(config,rpc(1),1n,[0n,0n,1n,2n],NOW),/menu/);
});
test('provider claim and participant revocation are role-bound and fail on stale/pending state',async()=>{
  const c={session:s,output:[1,0,0,1,0],deadline:NOW+300n,deliverable:digest(900)};
  const claim=await prepareProviderClaim(c,rpc(1),s.provider,NOW), decoded=decodeFunctionData({abi:jobABI,data:claim.data});
  assert.equal(decoded.functionName,'submitClaim');assert.equal(decoded.args[1],600000n);
  await assert.rejects(()=>prepareProviderClaim(c,rpc(1),s.client,NOW),/provider/);
  await assert.rejects(()=>prepareProviderClaim(c,rpc(1,{pendingClaimHash:digest(44)}),s.provider,NOW),/different/);
  await assert.rejects(()=>prepareProviderClaim({...c,output:[1,1,0,0,0]},rpc(1),s.provider,NOW),/no claim/);
  await prepareRevocation(config,rpc(1),s.client,1n,NOW);
  await assert.rejects(()=>prepareRevocation(config,rpc(1),addr(88),1n,NOW),/participant/);
});
test('new job ID comes only from one matching confirmed event at the configured escrow',()=>{
  const topics=encodeEventTopics({abi:jobABI,eventName:'JobCreated',args:{jobId:7n,client:s.client,provider:s.provider}});
  const data=encodeAbiParameters([{type:'address'},{type:'uint48'},{type:'address'}],[config.adapter,Number(NOW+3600n),zeroAddress]);
  const log={address:config.escrow,topics,data}, receipt={status:'success',logs:[log]};
  assert.equal(jobCreatedFromReceipt(receipt,config,s.client,s.provider),7n);
  for(const r of [{...receipt,status:'reverted'},{...receipt,logs:[{...log,address:addr(90)}]},{...receipt,logs:[log,log]}])assert.throws(()=>jobCreatedFromReceipt(r,config,s.client,s.provider));
});

test('checksummed provider can revoke and cannot serve as its own fallback evaluator',async()=>{
  assert.notEqual([s.client,s.provider].map(getAddress)[1],getAddress(s.provider),'fixture must expose the index-as-chain-ID bug');
  const tx=await prepareRevocation(config,rpc(1),s.provider,1n,NOW);assert.equal(tx.account,s.provider);
  await assert.rejects(()=>loadJob(config,rpc(1,{fallbackAuthority:s.provider}),1n,NOW),/independent/);
});


test('USD tugrik symbols display clearly without accepting invisible controls or lookalikes',async()=>{
  for(const [raw,expected] of [['USD₮0','USDT0'],['USDT0','USDT0'],['TEST','TEST'],['USD\u202eT0','TOKEN'],['ＵＳＤＴ0','TOKEN'],['USDT0\n','TOKEN'],['<b>USDT</b>','TOKEN'],['x'.repeat(21),'TOKEN']]){
    const meta=await tokenMetadata(rpc(1,{symbol:raw}),s.token,BLOCK);
    assert.equal(meta.symbol,expected);assert.equal(meta.address,getAddress(s.token));assert.equal(meta.decimals,6);
  }
  const base=rpc();
  const meta=await tokenMetadata({...base,readContract:args=>args.functionName==='symbol'?Promise.reject(new Error('unavailable')):base.readContract(args)},s.token,BLOCK);
  assert.equal(meta.symbol,'TOKEN');assert.equal(meta.address,getAddress(s.token));
});
