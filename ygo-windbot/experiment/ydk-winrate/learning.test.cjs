'use strict';
const assert=require('node:assert/strict');
const test=require('node:test');
const {family,pairedGate,targetedInputs}=require('./learning.cjs');

test('a learned opening decision can transfer between hand traps without matching deck order',()=>{
    assert.equal(family('SelectIdleCmd',{key:'0/73642296:0:2:2/0'},true),'0/handtrap:2/0');
    assert.equal(family('SelectIdleCmd',{key:'0/36326160:1:2:4/0'},true),'0/36326160:2/0');
    assert.equal(family('SelectIdleCmd',{key:'5/73642296:0:2:2/0'},true),'5/73642296:2/0');
});

test('an unexercised correction and a regression cannot pass paired validation',()=>{
    const outcome=(seat,winner,active=false)=>({seed:1,seat,winner,opponentResponses:3,
        first:{summons:2,searches:1,denials:0,removed:0,damage:0},learnedActions:active?[{}]:[]});
    const base=[outcome(0,1),outcome(1,1)];
    assert.equal(pairedGate(base,base).passed,false);
    assert.equal(pairedGate(base,[outcome(0,1),outcome(1,0,true)]).passed,false);
    const passed=pairedGate(base,[outcome(0,0,true),outcome(1,1)]);
    assert.equal(passed.passed,true);
    assert.equal(passed.becameWin,1);
    assert.throws(()=>pairedGate(base,[{...base[0],seed:2},base[1]]),/Unpaired/);
});

test('a battle correction follows its attacker rather than an engine menu index',()=>{
    const action=(index,code)=>({key:'attack:'+index,battleCard:{code}});
    assert.equal(family('SelectBattleCmd',action(1,36326160)),family('SelectBattleCmd',action(0,36326160)));
    assert.notEqual(family('SelectBattleCmd',action(0,36326160)),family('SelectBattleCmd',action(0,73642296)));
});

test('targeted validation selects independent eligible hands without inspecting outcomes',()=>{
    const rule={from:'0/handtrap:2/0',to:'0/36326160:2/0'};
    const make=()=>[
        {id:1,own:{main:[36326160,73642296]}},
        {id:2,own:{main:[36326160,82699999]}},
        {id:3,own:{main:[36326160,14558128]}},
        {id:4,own:{main:[36326160,73642296,25150]}},
    ];
    assert.deepEqual(targetedInputs(make,[rule],20261204,2,new Set([1])).map(row=>row.id),[3,4]);
});
