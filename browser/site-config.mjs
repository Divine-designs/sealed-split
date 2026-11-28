import { normalizeDeployment } from '../src/deployment.mjs';

export async function boundedText(response,limit) {
  const reader=response.body?.getReader();if(!reader)throw new Error('Empty service response');
  const decoder=new TextDecoder();let text='',bytes=0;
  try {
    while(true){const {value,done}=await reader.read();if(done)break;bytes+=value.length;if(bytes>limit)throw new Error('Service response is too large');text+=decoder.decode(value,{stream:true});}
    return text+decoder.decode();
  } catch(error){await reader.cancel().catch(()=>{});throw error;}
}
export function siteURL(pageUrl,path) {
  const page=new URL(pageUrl);
  if(page.protocol!=='https:' && !(page.protocol==='http:' && ['localhost','127.0.0.1','[::1]'].includes(page.hostname)))throw new Error('Use HTTPS or the local preview server');
  return new URL(path,page.origin+'/');
}
// Always operator-controlled, same-origin configuration. Invitations cannot pick it.
export async function loadSiteDeployment(pageUrl,fetcher=globalThis.fetch) {
  const response=await fetcher(siteURL(pageUrl,'deployment.json'),{cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw new Error('This site has no configured deployment yet. The operator must configure the preview server, or use advanced setup.');
  return normalizeDeployment(JSON.parse(await boundedText(response,10000)));
}
