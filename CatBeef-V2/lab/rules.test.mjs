import test from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
const move=createRequire(import.meta.url)('./rules.js')
for(const [args,out] of [
[[0,'bap'],'quick slap'],[[200,'bap',true],'blocked'],[[1399,'duck'],'early'],[[1400,'duck'],'perfect duck'],[[2249,'duck'],'perfect duck'],[[2250,'duck'],'hit'],[[1500,'bap'],'duck now'],[[2450,'bap',false,true,1500],'double slap'],[[2451,'bap',false,true,1500],'reset']])
test(args.join(' '),()=>assert.equal(move(...args),out))
