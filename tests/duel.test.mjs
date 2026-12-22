import test from 'node:test'
import assert from 'node:assert/strict'
import {exchange} from '../combat.mjs'
const combo={growl:400,left:32,dodge:420,taps:[0,600],press:0,release:300}
test('exact edges',()=>assert.deepEqual(exchange(combo),{taken:0,dealt:4,charged:false}))
for(const [key,value,expected] of [['growl',399,2],['left',31,0],['dodge',421,0],['dodge',-1,0],['taps',[1,1],1],['taps',[1,601],1],['release',299,2],['release',650,4],['release',651,2],['press',1000,2],['rush',true,2]])
 test(key+String(value),()=>assert.equal(exchange({...combo,[key]:value}).dealt,expected))
test('rush replaces the held finisher',()=>assert.equal(exchange({...combo,rush:true,special:200}).dealt,4))
test('whiff spends charge',()=>assert.equal(exchange({...combo,release:900}).charged,false))
test('dodge failure',()=>assert.equal(exchange().taken,1))
