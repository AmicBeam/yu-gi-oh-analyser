'use strict';

const assert=require('node:assert/strict');
const test=require('node:test');
const P=require('ygopro-msg-encode');
const {Policy,profiles,visible}=require('./policy.cjs');

test('a facedown rival card stays hidden and keeps its original zone',()=>{
    const duel={queryFieldCard({player,location}){
        if(location!==4)return {cards:[]};
        return {cards:[{empty:true},{code:player?12345678:23456789,position:8}]};
    }};
    const v=visible(duel,0);
    assert.equal(v.enemy[0].code,0);
    assert.equal(v.enemy[0].sequence,1);
    assert.equal(v.monsters[0].code,23456789);
});

test('a mandatory battle can attack without trying an unavailable phase transition',()=>{
    class YGOProMsgSelectBattleCmd {
        constructor(){
            this.canBp=false;
            this.canM2=false;
            this.canEp=false;
            this.attackableCards=[{sequence:2,directAttack:false}];
            this.activatableCards=[];
        }
        prepareResponse(type){return Uint8Array.of(type);}
    }
    const engine={scriptReader:()=>null,cardReader:()=>null};
    const policy=new Policy(engine,0,{main:[]},profiles.develop);
    const v={monsters:[{sequence:2,position:1,attack:500}],enemy:[{sequence:0,position:1,attack:3000}]};
    const choices=policy.options(new YGOProMsgSelectBattleCmd(),{life:[8000,8000]},v);
    assert.deepEqual(choices[0].response,Uint8Array.of(P.BattleCmdType.ATTACK));
});
