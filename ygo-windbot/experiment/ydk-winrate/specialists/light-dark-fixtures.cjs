'use strict';

const assert=require('node:assert/strict');
const P=require('ygopro-msg-encode');
const {nameOf}=require('../../../tests/engine-search-protocol.cjs');
const {play}=require('../duel.cjs');
const {C,LightDarkTwins}=require('./light-dark-twins.cjs');
const I=P.IdleCmdType;
const passive=[C.veiler,C.ash,94145022,C.imperm];
const warrior=50486289, call=57312333, curse=101307007;

function stacked(deck,hand){
    const rest=[...deck.main];
    for(const card of hand){
        const i=rest.indexOf(card);
        assert(i!==-1,'Fixture card absent: '+card);
        rest.splice(i,1);
    }
    return {...deck,main:[...hand,...rest]};
}

function fixtureOpponent(fixture,seat){
    const used=new Set();
    return {onMessage(){},close(){},choose(raw,state){
        const msg=raw.playerView?.(seat)??raw, name=nameOf(msg);
        if(name==='SelectChain'){
            const source=state.last;
            const i=msg.chains.findIndex(c=>c.forced||!used.has(c.code)&&(
                fixture.ash&&c.code===C.ash&&source?.code===C.red&&source.player!==seat||
                fixture.nib&&c.code===C.nib&&state.active!==seat));
            if(i<0)return msg.prepareResponse();
            used.add(msg.chains[i].code);
            return msg.prepareResponse(P.IndexResponse(i));
        }
        if(name==='SelectIdleCmd'){
            if(fixture.defend&&state.turn===2)for(const id of [warrior,call]){
                const i=msg.activatableCards.findIndex(c=>c.code===id&&!used.has(id));
                if(i>=0){
                    used.add(id);
                    return msg.prepareResponse(I.ACTIVATE,P.IndexResponse(i));
                }
            }
            return msg.prepareResponse(I.TO_EP);
        }
        if(name==='SelectEffectYn'||name==='SelectYesNo')return msg.prepareResponse(Boolean(fixture.defend));
        if(name==='SelectPlace'||name==='SelectDisField')return msg.prepareResponse(msg.getSelectablePlaces().slice(0,msg.count||1));
        if(name==='SelectPosition')return msg.prepareResponse(msg.positions&-msg.positions);
        if(name==='SelectCard')return msg.prepareResponse(msg.cards.slice(0,msg.min).map((_,i)=>P.IndexResponse(i)));
        if(name==='SelectOption')return msg.prepareResponse(P.IndexResponse(0));
        return msg.defaultResponse();
    }};
}

const boardHas=(row,...ids)=>ids.every(id=>row.board?.field.includes(id));
const setTrap=row=>row.board?.back.includes(C.trap);
const normalBoard=row=>boardHas(row,C.caesar,C.abao,C.night)&&setTrap(row);
const cases=[
    {id:'red-full-board',hand:[C.red,...passive],goal:'单小红做怒涛、阿宝、夜幕并盖断线', pass:normalBoard},
    {id:'blue-full-board',hand:[C.blue,...passive],goal:'单小蓝做怒涛、阿宝、夜幕并盖断线',pass:normalBoard},
    {id:'kuri-bridge',hand:[C.kuri,...passive],goal:'单咕里佛走混元、毁灭、幕帘，做夜幕并盖断线',
        pass:r=>r.first.summoned.includes(C.wizard)&&r.first.summoned.includes(C.destroyer)&&boardHas(r,C.night)&&setTrap(r)},
    {id:'curtain-bridge',hand:[C.curtain,...passive],goal:'单幕帘拉甜蜜，做夜幕并盖断线',
        pass:r=>r.first.summoned.includes(C.sweet)&&boardHas(r,C.night)&&setTrap(r)},
    {id:'ash-recovery',hand:[C.red,C.kuri,...passive.slice(0,3)],ash:true,goal:'对手灰流丽拦小红后完成仪式续展',
        pass:(r,t)=>t.some(x=>x.type==='disabled'&&x.code===C.red)&&boardHas(r,C.soldier)},
    {id:'nib-recovery',hand:[C.red,C.kuri,...passive.slice(0,3)],nib:true,goal:'对手陨石结算后完成仪式续展',
        pass:(r,t)=>t.some(x=>x.type==='resolved'&&x.code===C.nib)&&boardHas(r,C.soldier)},
    {id:'opp-turn-defense',hand:[C.red,...passive],defend:true,turns:2,
        goal:'对手回合怒涛确实无效战士长，断线确实无效呼声',
        pass:(r,t)=>normalBoard(r)&&[warrior,call].every(id=>t.some(x=>x.type==='disabled'&&x.code===id))},
    {id:'second-clear-and-finish',hand:[C.kuri,C.super,...passive.slice(0,3)],seat:1,turns:2,
        setup:{lp:[3000,8000],field:[{player:0,location:4,sequence:0,position:1,code:warrior},
            {player:0,location:4,sequence:1,position:1,code:curse}]},
        goal:'后攻在对方预置两只怪的局面，用超魔剑士清场后打出 3000 斩杀',
        pass:r=>r.winner===1&&r.turn===2&&r.first.summoned.includes(C.super)&&r.first.removed>=2&&r.first.damage>=3000},
];

async function verify(engine,deck,Executor=LightDarkTwins,gryphon=false) {
    const gryphonBoard=(r,t)=>normalBoard(r)&&boardHas(r,65330383)&&
        r.first.summoned.indexOf(C.caesar)===13&&r.first.summoned.indexOf(C.night)<r.first.summoned.indexOf(65330383)&&
        r.first.summoned.filter(id=>id===C.sequence).length===1&&!r.first.summoned.includes(C.heist)&&
        [C.night,65330383,C.caesar,C.abao].every((code,i)=>t.filter(x=>x.type==='place'&&x.turn===1&&x.code===code).at(-1)?.sequence===i+1);
    const fixtures=gryphon?cases.map((fixture,index)=>index<2?{...fixture,pass:gryphonBoard}:fixture):cases;
    const results=[];
    const curseId=engine.amazon.main.includes(curse)?curse:70612015;
    const wall=engine.amazon.main.includes(101307075)?101307075:42443968;
    for(const [i,fixture] of fixtures.entries()){
        const seat=fixture.seat??0, trace=[], disabled=new Set();
        const hand=fixture.defend?[warrior,call,C.imperm,wall,14558128]:
            fixture.nib?[C.nib,call,warrior,wall,14558128]:
            [C.ash,call,warrior,wall,C.imperm];
        const input={id:202612040+i,own:stacked(deck,fixture.hand),amazon:stacked(engine.amazon,hand)};
        const row=await play(engine,input,seat,()=>new Executor(engine,seat,deck),fixture.turns??1,{
            setup:fixture.setup&&{...fixture.setup,field:fixture.setup.field.map(card=>
                card.code===curse?{...card,code:curseId}:card)},
            opponent:(_,opSeat)=>fixtureOpponent(fixture,opSeat),
            event(raw,state){
                const name=nameOf(raw);
                if(name==='ChainEnd')disabled.clear();
                if(name==='Move'&&raw.current.controller===seat&&raw.current.location===4)
                    trace.push({type:'place',turn:state.turn,code:raw.code,sequence:raw.current.sequence});
                if(name==='Chaining')trace.push({type:'activation',turn:state.turn,code:raw.code,seat:raw.controller});
                const source=state.chains.get(raw.chainCount);
                if(source&&['ChainDisabled','ChainNegated'].includes(name)){
                    disabled.add(raw.chainCount);
                    trace.push({type:'disabled',turn:state.turn,code:source.code,seat:source.player});
                }
                if(source&&name==='ChainSolved'&&!disabled.has(raw.chainCount))
                    trace.push({type:'resolved',turn:state.turn,code:source.code,seat:source.player});
            },
        });
        results.push({id:fixture.id,goal:fixture.goal,passed:!row.error&&fixture.pass(row,trace),input,row,trace});
    }
    return {passed:results.every(r=>r.passed),cases:results};
}

module.exports={verify,stacked};
