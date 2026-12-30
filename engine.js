// Finora: pure calculations, shared in Apps Script and browser.
const FIN = (() => {
  const money = n => Math.round((Number(n)||0)*100)/100;
  const day = s => new Date(s+'T12:00:00Z');
  const iso = d => d.toISOString().slice(0,10);
  const add = (s,n) => {let d=day(s);d.setUTCDate(d.getUTCDate()+n);return iso(d)};
  const monthDate = (y,m,d) => iso(new Date(Date.UTC(y,m,Math.min(d,new Date(Date.UTC(y,m+1,0)).getUTCDate()),12)));
  const days = (a,b) => Math.round((day(b)-day(a))/86400000);
  const workday = s => ![0,6].includes(day(s).getUTCDay());
  const active = x => x.active!==false;
  const allowanceDay=(s,d)=>(!s.settings.workdaysOnly||workday(d))&&!String(s.settings.skipDates||'').split(',').map(x=>x.trim()).includes(d);
  function balances(s,asOf){
    let b=Object.fromEntries(s.accounts.map(a=>[a.id,money(a.opening)]));
    for(const t of s.transactions){
      if(t.status!=='posted'||t.historical||t.date>asOf)continue;
      if(t.type==='income'||t.type==='refund')b[t.account]=money((b[t.account]||0)+Number(t.amount));
      if(['expense','debt','transfer'].includes(t.type))b[t.account]=money((b[t.account]||0)-Number(t.amount)-Number(t.fee||0));
      if(t.type==='voucher'){
        b[t.account]=money((b[t.account]||0)-Number(t.amount));
        if(Number(t.cashAmount)>0)b[t.cashAccount]=money((b[t.cashAccount]||0)-Number(t.cashAmount));
      }
      if(t.type==='transfer')b[t.toAccount]=money((b[t.toAccount]||0)+Number(t.amount));
    }
    return b;
  }
  function occurrences(s,start,end,asOf){
    let out=[];
    for(const b of s.bills.filter(active)){
      let dates=[];
      if(b.frequency==='once'){if(b.start<=end)dates=[b.start]}
      else {
        let d=day(b.start), n=day(end), m=d.getUTCMonth(),y=d.getUTCFullYear(),limit=0;
        while(limit++<240){
          let p=monthDate(y,m,Number(b.day||d.getUTCDate()));
          if(p>end)break;
          if(p>=b.start&&(!b.end||p<=b.end))dates.push(p);
          if(++m===12){m=0;y++}
        }
      }
      for(const date of dates){
        if(b.end&&date>b.end)continue;
        const key=b.id+'@'+date;
        const paid=s.transactions.some(t=>t.billKey===key&&t.status==='posted'&&!t.historical&&t.date<=asOf);
        if(!paid)out.push({...b,date,key,overdue:date<start});
      }
    }
    return out.sort((a,b)=>a.date.localeCompare(b.date));
  }
  function debtRemaining(s,d,asOf){
    return money(Math.max(0,Number(d.principal)-s.transactions.filter(t=>t.debtId===d.id&&t.type==='debt'&&t.status==='posted'&&!t.historical&&t.date<=asOf).reduce((v,t)=>v+Number(t.principal||0),0)));
  }
  function debtInterest(s,d,asOf,through){
    const remaining=debtRemaining(s,d,asOf);
    if(!d.nextDue||d.nextDue>through||!remaining||!active(d))return 0;
    let due=d.nextDue,total=0,i=0;const anchor=day(due).getUTCDate();
    while(due<=through&&i++<240){
      const paid=s.transactions.some(t=>t.debtId===d.id&&t.type==='debt'&&t.status==='posted'&&t.date<=asOf&&t.interestPeriod===due);
      if(!paid)total+=money(remaining*Number(d.monthlyRate||0)/100);
      let q=day(due);due=monthDate(q.getUTCFullYear(),q.getUTCMonth()+1,anchor);
    }
    return money(total);
  }
  function pendingCost(s,t){
    if(t.type==='transfer'&&s.accounts.some(a=>a.id===t.account&&a.liquid&&active(a))&&s.accounts.some(a=>a.id===t.toAccount&&a.liquid&&active(a)))return Number(t.fee||0);
    return Number(t.amount)+Number(t.fee||0);
  }
  function summary(s,asOf){
    const b=balances(s,asOf),eligible=s.accounts.filter(a=>active(a)&&a.liquid&&a.kind!=='credit');
    const cash=money(eligible.reduce((n,a)=>n+(b[a.id]||0),0));
    const booked=s.transactions.filter(t=>t.status==='pending'&&!t.historical&&['expense','debt','transfer'].includes(t.type));
    const until=s.settings.horizon>=asOf?s.settings.horizon:asOf;
    const bills=occurrences(s,asOf,until,asOf);
    const billTotal=money(bills.filter(v=>!booked.some(t=>t.billKey===v.key)).reduce((n,v)=>n+Number(v.amount),0));
    const pending=money(booked.reduce((n,t)=>n+pendingCost(s,t),0));
    const interest=money(s.debts.reduce((n,d)=>n+debtInterest(s,d,asOf,until),0));
    const reserves=money(s.goals.filter(active).reduce((n,g)=>n+Number(g.allocated||0),0));
    let count=0;for(let d=asOf;d<=until&&count<740;d=add(d,1)){if(allowanceDay(s,d))count++;}
    
    const ganapSpent=money(s.transactions.filter(t=>t.status==='posted'&&!t.historical&&['expense','voucher'].includes(t.type)&&t.category==='Ganap'&&t.date>=s.settings.ganapStart&&t.date<=asOf).reduce((n,t)=>n+Number(t.type==='voucher'?t.cashAmount:t.amount),0));
    const pendingGanap=booked.filter(t=>t.category==='Ganap'&&t.date>=s.settings.ganapStart).reduce((n,t)=>n+Number(t.amount),0);
    const ganap=Math.max(0,money(Number(s.settings.ganapBudget||0)-ganapSpent-pendingGanap));
    const todaySpent=money(s.transactions.filter(t=>t.status==='posted'&&!t.historical&&['expense','voucher'].includes(t.type)&&t.date===asOf&&t.daily).reduce((n,t)=>n+Number(t.type==='voucher'?t.cashAmount:t.amount),0));
    const base=money(Math.max(0,Number(s.settings.dailyTarget||0)*count-Math.min(todaySpent,allowanceDay(s,asOf)?Number(s.settings.dailyTarget||0):0)));
    const available=money(cash-pending-billTotal-interest-reserves-ganap);
    // Today's spend has already left cash: add it back only when determining today's allowance.
    const daily=count&&allowanceDay(s,asOf)?money(Math.max(0,Math.min(Number(s.settings.dailyTarget||0),(available+todaySpent)/count)-todaySpent)):0;
    return {balances:b,cash,pending,billTotal,interest,reserves,ganap,ganapSpent,base,todaySpent,available,daily,count,until,free:money(available-base),bills,unpaid:booked};
  }
  function forecast(s,asOf,through,includeIncome){
    const a=summary(s,asOf),bills=occurrences(s,asOf,through,asOf),pending=s.transactions.filter(t=>t.status==='pending'&&!t.historical);
    const events=[];
    for(const b of bills)if(!pending.some(t=>t.billKey===b.key))events.push({date:b.date<asOf?asOf:b.date,label:b.name,amount:-Number(b.amount)});
    for(const t of pending)if(['expense','debt','transfer'].includes(t.type))events.push({date:t.date<asOf?asOf:t.date,label:t.name+' (reserved)',amount:-pendingCost(s,t)});
    for(const d of s.debts.filter(active)){
      if(!d.nextDue||!d.monthlyRate)continue;
      let due=d.nextDue, i=0;const remaining=debtRemaining(s,d,asOf),dt=day(due), anchor=dt.getUTCDate();
      while(due<=through&&i++<240){
        const paid=s.transactions.some(t=>t.debtId===d.id&&t.status==='posted'&&t.interestPeriod===due&&t.date<=asOf);
        if(!paid&&remaining)events.push({date:due<asOf?asOf:due,label:d.name+' (deferral interest)',amount:-money(remaining*Number(d.monthlyRate)/100)});
        let q=day(due);due=monthDate(q.getUTCFullYear(),q.getUTCMonth()+1,anchor);
      }
    }
    for(let d=asOf;d<=through;d=add(d,1))if(allowanceDay(s,d))events.push({date:d,label:'Daily allowance',amount:-Math.max(0,Number(s.settings.dailyTarget||0)-(d===asOf?a.todaySpent:0))});
    if(includeIncome)for(const t of s.income.filter(active))if(t.date>=asOf&&t.date<=through&&t.status==='expected'&&!s.transactions.some(x=>x.incomeId===t.id&&x.status==='posted'&&x.date<=asOf))events.push({date:t.date,label:t.name+' (expected)',amount:Number(t.amount)});
    events.sort((x,y)=>x.date.localeCompare(y.date)||y.amount-x.amount);
    let cum=money(a.cash-a.reserves-a.ganap),first=null;
    const daily=[];
    for(let d=asOf;d<=through;d=add(d,1)){
      let today=events.filter(e=>e.date===d),net=money(today.reduce((v,e)=>v+e.amount,0));cum=money(cum+net);
      if(cum<0&&!first)first=d;
      daily.push({date:d,net,balance:cum,events:today});
    }
    return {first,closing:cum,daily};
  }
  function yields(s,asOf){
    const b=balances(s,asOf);return s.accounts.filter(a=>active(a)&&a.liquid&&a.kind!=='credit'&&a.rate!==''&&a.rate!=null).map(a=>{
      const eligible=Math.max(0,Math.min(b[a.id]||0,Number(a.cap)>0?Number(a.cap):Infinity));
      const annual=eligible*Number(a.rate)/100*(1-Number(a.tax||0)/100);
      return {id:a.id,name:a.name,eligible,rate:Number(a.rate),netRate:Number(a.rate)*(1-Number(a.tax||0)/100),annual:money(annual),daily:annual/365,updated:a.rateDate||'Not recorded'};
    }).sort((a,b)=>b.netRate-a.netRate);
  }
  return {money,add,days,workday,balances,occurrences,debtRemaining,debtInterest,summary,forecast,yields};
})();

function validateRecord_(k,r,s){
 const finite=(x)=>x!==''&&x!==null&&x!==undefined&&Number.isFinite(Number(x));
 const nonneg=(x)=>finite(x)&&Number(x)>=0;
 const date=x=>/^\d{4}-\d{2}-\d{2}$/.test(x||'')&&!isNaN(Date.parse(x));
 const account=x=>s.accounts.some(a=>a.id===x);
 if(k!=='settings'&&!String(r.name||'').trim())throw new Error('Name/description is required.');
 if(k==='accounts'){
 if(!finite(r.opening)||!date(r.openDate))throw new Error('Enter opening balance and date.');
 for(const f of ['rate','cap','fee','tax'])if(r[f]!==''&&r[f]!=null&&!nonneg(r[f]))throw new Error('Invalid account rate, cap, fee or tax');
 if(r.kind==='voucher'&&(!nonneg(r.denomination)||Number(r.denomination)<=0||Number(r.opening)<0||Math.abs(Number(r.opening)/Number(r.denomination)-Math.round(Number(r.opening)/Number(r.denomination)))>1e-8||r.liquid))throw new Error('Physical vouchers must be non-liquid, with a positive denomination and whole certificate count.');
 if(Number(r.tax)>100)throw new Error('Tax cannot exceed 100%.');
 }
 if(k==='transactions'){
 if(!['income','refund','expense','debt','transfer','voucher'].includes(r.type)||!['posted','pending','void'].includes(r.status)||!nonneg(r.amount)||Number(r.amount)<=0||!date(r.date)||!account(r.account))throw new Error('Invalid transaction.');
 if(r.date<s.accounts.find(a=>a.id===r.account).openDate)throw new Error('Transaction precedes account opening date.');
 if(r.type==='voucher'){
 const v=s.accounts.find(a=>a.id===r.account), q=Number(r.quantity);
 if(v.kind!=='voucher'||r.status==='pending'||!Number.isInteger(q)||q<=0||Math.abs(Number(r.amount)-q*Number(v.denomination))>0.01||!nonneg(r.cashAmount)||!nonneg(r.purchaseValue))throw new Error('Invalid certificate redemption.');
 if(Number(r.cashAmount)>0&&(!account(r.cashAccount)||!s.accounts.find(a=>a.id===r.cashAccount).liquid||r.cashAccount===r.account))throw new Error('Choose a liquid cash account for the co-payment.');
 if(Number(r.purchaseValue)<=0||Number(r.purchaseValue)>Number(r.amount)+Number(r.cashAmount)+0.01||Number(r.cashAmount)>Number(r.purchaseValue))throw new Error('Purchase value must be covered by voucher face value and any cash co-payment.');
 if(r.status==='posted'){const balance=FIN.balances({...s,transactions:s.transactions.filter(t=>t.id!==r.id)},'9999-12-31')[v.id];if(Number(r.amount)>balance+0.01)throw new Error('Not enough physical certificates remaining.');}
 }
 if(r.type!=='voucher'&&s.accounts.find(a=>a.id===r.account).kind==='voucher')throw new Error('Use the Vouchers redemption form for physical certificates.');
 if(r.type==='transfer'&&s.accounts.find(a=>a.id===r.toAccount)?.kind==='voucher')throw new Error('Create or adjust a voucher batch instead of transferring cash into it.');
 if(r.type==='transfer'&&(!account(r.toAccount)||r.account===r.toAccount))throw new Error('Choose a different destination account.');
 if(r.type==='debt'&&(!s.debts.some(d=>d.id===r.debtId)||!nonneg(r.principal)||!nonneg(r.interest)||Math.abs(Number(r.principal)+Number(r.interest)-Number(r.amount))>0.011))throw new Error('Debt payment must equal principal + interest.');
 if(r.type==='debt'&&r.status==='posted'){
 const d=s.debts.find(x=>x.id===r.debtId), paid=s.transactions.filter(t=>t.id!==r.id&&t.type==='debt'&&t.debtId===d.id&&t.status==='posted'&&!t.historical).reduce((n,t)=>n+Number(t.principal||0),0);
 if(Number(r.principal)>Number(d.principal)-paid+0.01)throw new Error('Principal payment exceeds remaining debt.');
 }
 if(r.billKey&&r.status==='posted'&&s.transactions.some(t=>t.id!==r.id&&t.billKey===r.billKey&&t.status==='posted'))throw new Error('This bill was already paid.');
 if(r.incomeId&&r.status==='posted'&&s.transactions.some(t=>t.id!==r.id&&t.incomeId===r.incomeId&&t.status==='posted'))throw new Error('This salary was already recorded.');
 }
 if(k==='bills'&&(!nonneg(r.amount)||!date(r.start)||!['once','monthly'].includes(r.frequency)||Number(r.day)<1||Number(r.day)>31))throw new Error('Invalid bill amount or schedule.');
 if(k==='debts'&&(!nonneg(r.principal)||!nonneg(r.monthlyRate)||r.nextDue&&!date(r.nextDue)))throw new Error('Invalid debt.');
 if(k==='goals'&&(!nonneg(r.target)||!nonneg(r.allocated)))throw new Error('Invalid savings goal.');
 if(k==='income'&&(!nonneg(r.amount)||!date(r.date)))throw new Error('Invalid expected income.');
 if(k==='settings'&&(!date(r.horizon)||!date(r.ganapStart)||!nonneg(r.dailyTarget)||!nonneg(r.ganapBudget)))throw new Error('Invalid budget settings.');
}

