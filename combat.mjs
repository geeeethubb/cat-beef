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
// warnings: the warning's length by round index (rematches; the last entry repeats): round one keeps the 850 ms a
// beginner learns on (warning), later rounds are a little quicker (V3 tempo, decided for Zuyu: "U can make the other
// cat fight faster and more aggressively too"). No press ever lengthens a recovery: spamming is allowed ("its fine for
// spamming to win cuz cats spam during a real fight anyways"), so there is no anti-mash extension.
export const beginner=Object.freeze({nerve:6,roundMs:25000,warning:850,warnings:Object.freeze([850,800,750]),reply:950,replyDouble:1250,quick:1,double:2,big:3,bigAfter:2,swat:2,shield:900,early:600,whiffLock:300,stagger:350})
// The warning (ms) of a round index (0 = the first round): beginner.warnings, the last entry repeating.
export function beginnerWarning(rematches=0){const w=beginner.warnings,k=Number.isFinite(rematches)?Math.max(0,Math.floor(rematches)):0;return w[Math.min(k,w.length-1)]}
// One press. jabbed: a quick slap already landed this exchange (his shield stays up for the rest of the chew).
// guard: his forward shield is up (Cash's guard choice). exposed false: Cash is between swipes or recovering, so a
// bap before the warning meets air. off: Mango is off balance (an early duck's pancake, a whiff, a bounce off the
// shield): DUCK stays responsive (every fresh duck in a warning dodges); only a bap falls short. dodged/open: a
// perfect duck at `open` opened the reply; big: the counter is the big slap. Returns 'quick slap' | 'blocked' |
// 'whiff' | 'early' | 'perfect duck' | 'hit' | 'double slap' | 'big slap' | 'down' (a duck in the reply: Mango is
// already down; the reply keeps its counter and its expiry) | 'reset' (the reply ran out).
export function beginnerMove(t,action,{chew=1400,warning=beginner.warning,jabbed=false,guard=false,exposed=true,off=false,dodged=false,open=0,reply=beginner.reply,big=false}={}){
 if(dodged)return t>open+reply?'reset':action==='bap'?(big?'big slap':'double slap'):'down'
 if(t>=chew+warning)return 'hit'
 const warned=t>=chew&&!guard
 if(action==='duck')return warned?'perfect duck':'early'
 if(warned)return 'whiff'
 if(guard||jabbed)return 'blocked'
 return off||!exposed?'whiff':'quick slap'
}
