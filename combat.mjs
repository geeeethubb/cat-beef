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
