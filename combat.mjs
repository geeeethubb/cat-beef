// One exchange. Caller supplies phase-relative timestamps, resets, and round clock.
export const rules=Object.freeze({charge:400,dodge:420,swipe:32,counter:600,open:1200,min:300,max:650})
const within=(t,end)=>Number.isFinite(t)&&t>=0&&t<=end
export function exchange({charged=false,growl=0,left=0,dodge,taps=[],press,release,rush=false,special}={}){
 const bank=charged||growl>=rules.charge
 if(left<rules.swipe||!within(dodge,rules.dodge))return {taken:1,dealt:0,charged:bank}
 const hits=Math.min(2,new Set(taps.filter(t=>within(t,rules.counter))).size)
 const offer=bank&&hits===2
 const used=offer&&(rush?within(special,rules.open):within(press,rules.open))
 const perfect=used&&(rush||(within(release,rules.open)&&release-press>=rules.min&&release-press<=rules.max))
 return {taken:0,dealt:hits+(perfect?2:0),charged:bank&&!used}
}
// One bap: hold past the charge, then let go in the gold zone. release = ms after the bar opened (the hold's charge
// mark); missing, not finite or past the bar = held until the bar ran out. guard = Cash's paw is up.
export const bapRules=Object.freeze({bar:700,zone:280,end:460,spend:false})
export function bap({charged=true,release,guard=false,spend=bapRules.spend}={}){
 const t=Number.isFinite(release)&&release<bapRules.bar?release:Infinity
 if(t<bapRules.zone)return {taken:0,dealt:0,charged,landed:false}
 const landed=!guard&&t<=bapRules.end
 return {taken:landed?0:1,dealt:landed?1:0,charged:charged&&!(landed&&spend),landed}
}
