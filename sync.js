/* Finora passcode gateway. Only endpoint and an optional revocable session token are stored. */
const Sync=(()=>{
 const configKey='finora21-gateway-v1', sessionKey='finora21-session-v1';
 let endpoint='',token='',expires=0,busy=false;
 function get(k){try{return JSON.parse(localStorage.getItem(k)||'null');}catch{return null;}}
 function set(k,v){try{v===null?localStorage.removeItem(k):localStorage.setItem(k,JSON.stringify(v));}catch{}}
 function config(){return get(configKey)||{};}
 function validateURL(v){const url=new URL(String(v||'').trim());if(url.origin!=='https://script.google.com'||!/^\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(url.pathname)||url.search||url.hash)throw Error('Enter the deployed Apps Script web app /exec URL.');return url.href;}
 function clear(){token='';expires=0;set(sessionKey,null);}
 async function request(action,fields={}){
  if(!endpoint)throw Error('Configure your Finora gateway first.');
  if(action!=='login'&&(!token||expires<=Date.now())){clear();const e=Error('Unlock Finora again.');e.code='AUTH';throw e;}
  const response=await fetch(endpoint,{method:'POST',body:JSON.stringify({action,...fields,...(action==='login'?{}:{token})}),headers:{'Content-Type':'text/plain;charset=UTF-8'},credentials:'omit',redirect:'follow',cache:'no-store',referrerPolicy:'no-referrer'});
  let reply;try{reply=await response.json();}catch{throw Error('Gateway did not return JSON. Check that the new deployment allows Anyone access.');}
  if(!response.ok||!reply.ok){const e=Error(reply.message||'Gateway request failed.');e.code=reply.code;if(e.code==='AUTH'&&action!=='login')clear();throw e;}return reply;
 }
 async function connect(url,passcode,remember){
  endpoint=validateURL(url);clear();const r=await request('login',{passcode,remember});token=r.token;expires=r.expires;
  set(configKey,{endpoint});if(remember)set(sessionKey,{endpoint,token,expires});
 }
 function restore(){const s=get(sessionKey);if(!s||s.expires<=Date.now()){clear();return false;}try{endpoint=validateURL(s.endpoint);token=s.token;expires=s.expires;return !!token;}catch{clear();return false;}}
 async function disconnect(){try{if(token)await request('logout');}finally{clear();}}
 async function load(){return (await request('load')).data;}
 async function save(k,r,old){if(busy)throw Error('A save is already in progress.');busy=true;try{return (await request('save',{collection:k,record:r,rev:old.rev})).result;}finally{busy=false;}}
 return {config,connect,restore,disconnect,load,save};
})();
