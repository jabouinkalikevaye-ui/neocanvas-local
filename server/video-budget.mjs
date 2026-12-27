import {webPlan} from './media-tools.mjs';
import {pendingWebReview,hasWebSendEvidence,providerRejectedWebJob} from '../shared/web-reliability.mjs';
export const budgetDay=(date=new Date())=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(date);
export function budgetSummary(store,accountId,day=budgetDay()){
 const limit=store.data.videoBudgetLimits?.[accountId]??30;
 const entries=Object.values(store.data.videoBudgetReservations||{}).filter(x=>x.accountId===accountId&&x.day===day&&x.state!=='released');
 const used=entries.filter(x=>x.state==='consumed').reduce((n,x)=>n+x.seconds,0);
 const held=entries.filter(x=>x.state!=='consumed').reduce((n,x)=>n+x.seconds,0);
 const providerExhausted=store.data.videoProviderExhausted?.[accountId]===day;
 return {day,limit,used,held,remaining:providerExhausted?0:Math.max(0,limit-used-held),providerExhausted,source:'local'};
}
export function reserveVideoBudget(store,hub,job,preferred){
 const seconds=webPlan({...job.parameters,kind:'video'}).duration||15;
 const snapshot=hub.snapshot(), ordered=[...snapshot.accounts].sort((a,b)=>Number(b.id===preferred)-Number(a.id===preferred));
 const candidates=ordered.filter(a=>a.state==='ready'||a.everReady&&['saved','closed'].includes(a.state));
 const selected=candidates.find(a=>budgetSummary(store,a.id).remaining>=seconds);
 if(!selected)throw Error(`所有已登录豆包账号的本机视频预算不足 ${seconds} 秒；请等待次日或调整预算`);
 store.data.videoBudgetReservations||={};store.data.videoBudgetReservations[job.id]={accountId:selected.id,day:budgetDay(),seconds,state:'reserved'};
 return hub.reserveTask(job.id,selected.id);
}
export function rebaseVideoBudget(store,job){
 const entry=store.data.videoBudgetReservations?.[job.id];if(!entry||entry.day===budgetDay())return;
 if(budgetSummary(store,entry.accountId).remaining<entry.seconds)throw Error('今日视频预算不足，跨日排队任务尚未发送');
 entry.day=budgetDay();
}
export function settleVideoBudget(store,job){
 const entry=store.data.videoBudgetReservations?.[job.id];if(!entry)return;
 if(job.status==='success')entry.state='consumed';
 else if(pendingWebReview(job)||hasWebSendEvidence(job)&&!providerRejectedWebJob(job))entry.state='uncertain';
 else entry.state='released';
}
export function reconcileVideoBudgets(store){for(const j of store.data.jobs||[])if(store.data.videoBudgetReservations?.[j.id]&&!['queued','running'].includes(j.status))settleVideoBudget(store,j);}
