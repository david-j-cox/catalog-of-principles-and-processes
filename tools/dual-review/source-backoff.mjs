// Operational HTTP pacing only; no evidence, identity, or scientific changes.
export function retryAfter429(raw,observedAt,{defaultSeconds=60}={}){
 if(!Number.isInteger(defaultSeconds)||defaultSeconds<1||defaultSeconds>3600)throw Error('Bounded default cooldown required');
 const observed=Date.parse(observedAt);if(!Number.isFinite(observed))throw Error('Valid observed time required');
 if(raw!==null&&typeof raw!=='string')throw Error('Raw Retry-After header must be string or null');
 let until,kind='missing_or_invalid_default';
 if(raw!==null&&/^\d+$/.test(raw.trim())){
  const seconds=Number(raw.trim());if(Number.isSafeInteger(seconds)&&Number.isFinite(observed+seconds*1000)&&observed+seconds*1000<=8640000000000000){until=observed+seconds*1000;kind='delay_seconds';}
 }else if(raw!==null&&/[A-Za-z]/.test(raw)){
  const date=Date.parse(raw);if(Number.isFinite(date)&&date>=observed){until=date;kind='http_date';}
 }
 until??=observed+defaultSeconds*1000;
 return{http_status:429,scope:'ncbi_eutils',observed_at:observedAt,retry_after_raw:raw,retry_after_kind:kind,default_seconds:defaultSeconds,defer_until:new Date(until).toISOString(),action:'stop_current_run_and_defer_new_requests'};
}
