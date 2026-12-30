/* Browser-only OAuth adapter. The Google API is the authenticated data service. */
const Sync=(()=>{
 'use strict';
 const keys=['accounts','transactions','bills','debts','goals','income','settings','history'];
 const apiBase='https://sheets.googleapis.com/v4/spreadsheets/';
 const configKey='finora2-connection-v1';
 let token='',expires=0,sheetId='',clientId='',busy=false;
 const cleanId=s=>{s=String(s||'').trim();let match=s.match(/\/spreadsheets\/d\/([A-Za-z0-9_-]+)/);s=match?match[1]:s;if(!/^[A-Za-z0-9_-]{20,200}$/.test(s))throw Error('Enter a valid Google Sheets URL or spreadsheet ID.');return s;};
 function config(){try{return JSON.parse(localStorage.getItem(configKey)||'{}');}catch{return {};}}
 function disconnect(){token='';expires=0;sheetId='';clientId='';}
 function connect(cid,url){
  if(!globalThis.google?.accounts?.oauth2)throw Error('Google sign-in could not load. Open Finora in Safari or Chrome, check your connection and try again.');
  clientId=String(cid||'').trim();if(!/^[A-Za-z0-9._-]+\.apps\.googleusercontent\.com$/.test(clientId))throw Error('Enter a valid Google OAuth web client ID.');
  sheetId=cleanId(url);
  return new Promise((resolve,reject)=>{
   const client=google.accounts.oauth2.initTokenClient({client_id:clientId,scope:'https://www.googleapis.com/auth/spreadsheets',callback:r=>{
    if(r.error||!r.access_token){reject(Error(r.error_description||r.error||'Google authorization was not completed.'));return;}
    token=r.access_token;expires=Date.now()+Number(r.expires_in||3600)*1000;
    try{localStorage.setItem(configKey,JSON.stringify({clientId,sheetId}));}catch{}
    resolve();
   },error_callback:e=>reject(Error(e.message||e.type||'Google sign-in was closed.'))});
   client.requestAccessToken({prompt:'consent'});
  });
 }
 async function request(path,options={}){
  if(!token||Date.now()>=expires-1000)throw Error('Your Google session expired. Sign out and connect again.');
  const r=await fetch(apiBase+encodeURIComponent(sheetId)+path,{...options,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json',...(options.headers||{})},cache:'no-store',credentials:'omit'});
  if(!r.ok){if(r.status===401){token='';throw Error('Google authorization expired. Sign out and connect again.');}const e=await r.json().catch(()=>({}));throw Error(e.error?.message||'Google Sheets API error '+r.status);}
  return await r.json();
 }
 const range=k=>'Finora_'+k+'!A:B';
 function decodeTables(raw){
  const state={},positions={};
  if(!Array.isArray(raw.valueRanges)||raw.valueRanges.length!==keys.length)throw Error('Unexpected spreadsheet format.');
  for(let i=0;i<keys.length;i++){
   const k=keys[i],rows=raw.valueRanges[i].values||[];
   if(rows[0]?.[0]!=='ID'||rows[0]?.[1]!=='Record JSON')throw Error('Missing Finora table header: '+k);
   const seen=new Set(),records=[];positions[k]=new Map();
   for(let j=1;j<rows.length;j++){const [id,body]=rows[j];if(!id&&!body)continue;if(!id||!body)throw Error('Incomplete '+k+' record at row '+(j+1));if(seen.has(id))throw Error('Duplicate ID in '+k+': '+id);seen.add(id);const rec=JSON.parse(body);if(rec.id!==id)throw Error('Mismatched '+k+' record ID.');records.push(rec);positions[k].set(id,j+1);}
   if(k==='settings'){if(records.length!==1||records[0].id!=='main')throw Error('Missing or duplicated Finora settings.');state[k]=records[0];}else state[k]=records;
  }
  return {state,positions};
 }
 function canonical(x){if(Array.isArray(x))return '['+x.map(canonical).join(',')+']';if(x&&typeof x==='object')return '{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k])).join(',')+'}';return JSON.stringify(x);}
 function fingerprint(s){return canonical(Object.fromEntries(keys.map(k=>[k,s[k]])));}
 async function read(){
  const query=new URLSearchParams();for(const k of keys)query.append('ranges',range(k));query.set('valueRenderOption','UNFORMATTED_VALUE');return decodeTables(await request('/values:batchGet?'+query));
 }
 async function load(){return (await read()).state;}
 async function save(k,record,old){
  if(busy)throw Error('A save is already in progress.');if(!keys.includes(k)||k==='history'||!record?.id||typeof record.id!=='string')throw Error('Invalid record.');
  busy=true;try{
   const fresh=await read();const rows=fresh.positions[k],saved=k==='settings'?fresh.state.settings:fresh.state[k].find(x=>x.id===record.id);
   // Idempotent retry of the same record after an uncertain network response.
   if(saved&&canonical(saved)===canonical(record))return {collection:k,record:saved,data:fresh.state};
   if(fingerprint(fresh.state)!==fingerprint(old))throw Error('Your sheet changed since this device loaded. Close the form and Refresh before saving.');
   validateRecord_(k,record,fresh.state);
   const body=JSON.stringify(record);if(body.length>45000)throw Error('Record too large.');
   const values={majorDimension:'ROWS',values:[[record.id,body]]};
   const row=rows.get(record.id);
   if(row){await request('/values/'+encodeURIComponent('Finora_'+k+'!A'+row+':B'+row)+'?valueInputOption=RAW',{method:'PUT',body:JSON.stringify(values)});}
   else{await request('/values/'+encodeURIComponent(range(k))+':append?valueInputOption=RAW&insertDataOption=INSERT_ROWS',{method:'POST',body:JSON.stringify(values)});}
   const verify=await read();const stored=k==='settings'?verify.state.settings:verify.state[k].find(x=>x.id===record.id);
   if(!stored||canonical(stored)!==canonical(record))throw Error('Save could not be verified. Refresh and check the ledger before retrying.');
   return {collection:k,record:stored,data:verify.state};
  }finally{busy=false;}
 }
 return {config,connect,disconnect,load,save};
})();
