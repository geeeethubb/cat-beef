// Standalone single-exchange design experiment. Time starts when Cash begins chewing.
function resolveMove(t,action,jabbed=false,dodged=false,open=0){
 if(dodged)return t>open+950?'reset':action==='bap'?'double slap':'bap now'
 if(t>=2250)return 'hit'
 if(t>=1400)return action==='duck'?'perfect duck':'duck now'
 if(action==='duck')return 'early'
 return jabbed?'blocked':'quick slap'
}
if(typeof module!=='undefined')module.exports=resolveMove
