import { createWalletClient, custom, getAddress, toHex } from 'viem';

// No stored/generated private keys. The injected wallet owns every signature
// and transaction confirmation. Nothing here runs on page load except through
// restoreWallet in app.mjs, which first checks silently that the wallet the
// person used before is already authorised for this site and on the right network.
export function createWalletGateway(provider,config,onInvalidated=()=>{}) {
  if(!provider?.request || !provider.on || !provider.removeListener) throw new Error('An injected wallet with account-change events is required');
  let account,invalid=false,pending=false,epoch=0,disposed=false;
  const changed=()=>{epoch++;invalid=true;onInvalidated();};
  provider.on('accountsChanged',changed);provider.on('chainChanged',changed);provider.on('disconnect',changed);
  const wallet=createWalletClient({transport:custom(provider,{retryCount:0})});
  async function assertCurrent() {
    if(disposed || invalid || !account) throw new Error('Reconnect the wallet after an account or network change');
    const current=epoch;
    const [accounts,chain]=await Promise.all([provider.request({method:'eth_accounts'}),provider.request({method:'eth_chainId'})]);
    if(disposed || invalid || epoch!==current || !accounts?.length || getAddress(accounts[0])!==account || BigInt(chain)!==config.chainId) {
      if(!invalid) changed();throw new Error('Wallet account or chain changed');
    }
    return account;
  }
  async function exclusive(fn) {
    if(pending) throw new Error('Another wallet request is pending');pending=true;
    try{return await fn();} finally{pending=false;}
  }
  return Object.freeze({
    get account(){return account;},
    get active(){return !!account && !invalid && !disposed;},
    async connect(){return exclusive(async()=>{
      if(disposed) throw new Error('Wallet connection closed');
      const accounts=await provider.request({method:'eth_requestAccounts'});
      if(!accounts?.length) throw new Error('No wallet account selected');
      let chain=await provider.request({method:'eth_chainId'});
      if(BigInt(chain)!==config.chainId) {
        // Asked for by the Connect click: offer the switch, and add X Layer if the wallet lacks it.
        const chainId=toHex(config.chainId);
        try {await provider.request({method:'wallet_switchEthereumChain',params:[{chainId}]});}
        catch(error) {
          if(error?.code===4902 && config.chainId===196n) await provider.request({method:'wallet_addEthereumChain',params:[{chainId,chainName:'X Layer Mainnet',
            nativeCurrency:{name:'OKB',symbol:'OKB',decimals:18},rpcUrls:['https://rpc.xlayer.tech'],blockExplorerUrls:['https://www.oklink.com/xlayer']}]}).catch(()=>{});
        }
        chain=await provider.request({method:'eth_chainId'});
      }
      if(BigInt(chain)!==config.chainId) throw new Error('Select the configured chain in your wallet, then reconnect');
      account=getAddress(accounts[0]);invalid=false;await assertCurrent();return account;
    });},
    assertCurrent,
    async signTypedData(source){
      // Clone before any await so UI/transport cannot change the approved terms.
      const typed=structuredClone(source);
      return exclusive(async()=>{
        const signer=await assertCurrent(), start=epoch;
        if(BigInt(typed.domain.chainId)!==config.chainId || getAddress(typed.domain.verifyingContract)!==config.adapter ||
          !((typed.primaryType==='Endpoint' && typed.domain.name==='Private TapeOut Session' && getAddress(typed.message.participant)===signer) ||
            (typed.primaryType==='Settlement' && typed.domain.name==='Private TapeOut Settlement' && [typed.message.client,typed.message.provider].map(address => getAddress(address)).includes(signer)))) throw new Error('Unsupported wallet signature context');
        const signature=await wallet.signTypedData({...typed,account:signer});
        await assertCurrent();if(epoch!==start) throw new Error('Wallet changed while signing');return signature;
      });
    },
    async sendPrepared(source){
      const tx={chainId:source.chainId,account:getAddress(source.account),to:getAddress(source.to),data:source.data,value:source.value};
      return exclusive(async()=>{
        if(tx.chainId!==config.chainId || tx.value!==0n || typeof tx.data!=='string' || !/^0x(?:[0-9a-fA-F]{2}){4,}$/.test(tx.data)) throw new Error('Unsupported transaction');
        if(await assertCurrent()!==tx.account) throw new Error('Transaction belongs to another wallet');
        // Return the hash even if the user changes accounts while the wallet
        // broadcasts: that transaction cannot be undone or silently forgotten.
        const hash=await provider.request({method:'eth_sendTransaction',params:[{from:tx.account,to:tx.to,data:tx.data,value:'0x0',chainId:toHex(config.chainId)}]});
        if(typeof hash!=='string' || !/^0x[0-9a-fA-F]{64}$/.test(hash)) throw new Error('Wallet returned an invalid transaction hash');
        return hash;
      });
    },
    close(){disposed=true;epoch++;for(const e of ['accountsChanged','chainChanged','disconnect']) provider.removeListener(e,changed);},
  });
}
