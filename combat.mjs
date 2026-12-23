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
// Beginner duel (V2 default, CatBeef-V2/PLAY.md): two verbs that fire on press, BAP and DUCK. One exchange, times in
// ms after Cash starts chewing (the lab's clock, CatBeef-V2/lab/rules.js). The warning (paw pulled back, jaw frozen)
// starts at `chew` and runs [chew, chew + warning); the reply after a perfect duck at `open` runs [open, open + reply].
export const beginner=Object.freeze({nerve:6,roundMs:25000,warning:850,reply:950,replyDouble:1250,quick:1,double:2,big:3,bigAfter:2,swat:2,shield:1100,early:1000,extend:1300,whiffLock:300,stagger:350})
// One press. jabbed: a quick slap already landed this exchange (his shield stays up for the rest of the chew).
// guard: his forward shield is up (Cash's guard choice). exposed false: Cash is between swipes or recovering, so a
// bap before the warning meets air. off: Mango is off balance (an early duck's wobble, a whiff, a bounce off the
// shield): DUCK is not accepted and a bap falls short; any press then keeps him off balance at least `extend` after
// it. dodged/open: a perfect duck at `open` opened the reply; big: the counter is the big slap. Returns 'quick slap' |
// 'blocked' | 'whiff' | 'early' | 'wobble' | 'perfect duck' | 'hit' | 'double slap' | 'big slap' | 'down' (a duck in
// the reply: Mango stays down and the opening is gone) | 'reset' (the reply ran out).
export function beginnerMove(t,action,{chew=1400,warning=beginner.warning,jabbed=false,guard=false,exposed=true,off=false,dodged=false,open=0,reply=beginner.reply,big=false}={}){
 if(dodged)return t>open+reply?'reset':action==='bap'?(big?'big slap':'double slap'):'down'
 if(t>=chew+warning)return 'hit'
 const warned=t>=chew&&!guard
 if(action==='duck')return off?'wobble':warned?'perfect duck':'early'
 if(warned)return 'whiff'
 if(guard||jabbed)return 'blocked'
 return off||!exposed?'whiff':'quick slap'
}
