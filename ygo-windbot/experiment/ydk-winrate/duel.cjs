'use strict';

const P=require('ygopro-msg-encode');
const {createHash}=require('node:crypto');
const coreApi=require('koishipro-core.js');
const {nameOf}=require('../../tests/engine-search-protocol.cjs');
const {openDuel}=require('./runtime.cjs');
const {Policy,observe,visible}=require('./policy.cjs');

function snapshots(v){
    return {field:v.monsters.map(c=>c.code),back:v.spells.map(c=>c.code)};
}

async function play(engine,input,seat,makePolicy,maxTurns=60,hooks){
    const {id,own,amazon}=input, decks=seat?[amazon,own]:[own,amazon];
    const errors=new Set();
    engine.core.setMessageHandler((_,message,type)=>{
        if(type===coreApi.OcgcoreMessageType.ScriptError) errors.add(message);
    },true);
    const duel=openDuel(engine.core,decks,id,hooks?.setup);
    const state={seat,turn:0,phase:0,active:-1,life:[...(hooks?.setup?.lp??[8000,8000])],chains:new Map()};
    const opening=[[],[]], first={summons:0,searches:0,damage:0,removed:0,denials:0,engineActions:0,activated:[],summoned:[]};
    const optionalTypes=new Set(['SelectIdleCmd','SelectChain','SelectEffectYn','SelectBattleCmd']);
    let firstPlayer, board, opponent, policy, winner, error, cap, opponentResponses=0, ownResponses=0, last;
    const wire=hooks?createHash('sha256'):null;
    try{
        opponent=await (hooks?.opponent?.(duel,1-seat)??engine.release.open(1-seat,decks));
        policy=await makePolicy(duel,decks);
        game:for(let i=0;i<12000;i++){
            const messages=duel.process().messages||[];
            for(const raw of messages){
                const n=nameOf(raw);
                last=n;
                hooks?.event?.(raw,state);
                if(n==='Retry')throw Error('Engine rejected response');
                if(n==='NewTurn'){
                    if(!state.turn)firstPlayer=raw.player;
                    if(state.turn===seat+1)board=snapshots(visible(duel,seat));
                    if(state.turn>=maxTurns){cap='turn-cap';break game;}
                }
                if(n==='Draw'&&!state.turn)opening[raw.player].push(...raw.cards.map(c=>c&0x7fffffff));
                if(state.turn===seat+1){
                    if(['Summoning','SpSummoning'].includes(n)&&raw.controller===seat){
                        first.summons++;
                        first.summoned.push(raw.code);
                    }
                    if(n==='Chaining'&&raw.controller===seat)first.activated.push(raw.code);
                    if(n==='Damage'&&raw.player!==seat)first.damage+=raw.value;
                    if(n==='Move'){
                        const {previous:a,current:b}=raw;
                        if(a.controller===seat&&b.controller===seat&&a.location===1&&b.location===2)first.searches++;
                        if(a.controller!==seat&&(a.location===4||a.location===8)&&
                            (b.controller===seat||![4,8].includes(b.location)) &&
                            (state.solving?.player===seat||state.phase===8))first.removed++;
                    }
                    if(['ChainDisabled','ChainNegated'].includes(n)&&state.chains.get(raw.chainCount)?.player!==seat&&
                        state.chains.get(raw.chainCount)?.player!==undefined)first.denials++;
                }
                observe(state,raw);
                if(n==='Win'){winner=raw.player;break game;}
                if(!(raw instanceof P.YGOProMsgResponseBase)){
                    if(n!=='Start')opponent.onMessage(raw);
                    await policy.observe?.(raw);
                    continue;
                }
                const who=raw.responsePlayer(), msg=raw.playerView?.(who)??raw;
                let response;
                if(who===seat){
                    let choice=await policy.choose(duel,msg,state,raw);
                    if(hooks?.action) {
                        choice=hooks.action({duel,msg,state,policy,choice,offset:ownResponses,
                            prefix:wire.copy().digest('hex')})||choice;
                        if(n==='SelectBattleCmd')policy.battleTarget=choice.target;
                    }
                    ownResponses++;
                    response=choice.response;
                    if(state.turn===seat+1&&optionalTypes.has(n)&&!['end','pass','main2'].includes(choice.key))
                        first.engineActions++;
                }else{
                    for(const p of hooks?.opponent?[]:[0,1])for(const loc of [4,8,...(p===who?[2,16]:[])]){
                        const cards=duel.queryFieldCard({location:loc,player:p,queryFlag:0xfbdfff,useCache:0}).cards
                            .map(c=>p===who||c.empty||c.position&5?c:{empty:false,position:c.position,code:0});
                        opponent.onMessage(new P.YGOProMsgUpdateData().fromPartial({player:p,location:loc,cards}));
                    }
                    opponentResponses++;
                    response=await opponent.choose(raw,state);
                }
                if(!response)throw Error('Missing response to '+n);
                if(wire)wire.update(JSON.stringify([who,n,Buffer.from(response).toString('base64')])+'\n');
                duel.setResponse(response);
            }
        }
        if(winner===undefined&&!cap)cap='prompt-cap';
        if(firstPlayer!==0||opening.some((hand,i)=>hand.join(',')!==decks[i].main.slice(0,5).join(',')))
            throw Error('Opening or first seat mismatch');
    }catch(e){error=e.message;}
    finally{opponent?.close();policy?.close?.();duel.endDuel();}
    if(errors.size)error=[...errors].join('; ');
    return {seed:id,seat,opening,firstPlayer,turn:state.turn,winner,first,board,
        score:state.life[seat]-state.life[1-seat],policy:policy?.metrics,
        opponentResponses,ownResponses,error,cap,last};
}

function automatic(engine,seat,own,profile){
    return ()=>new Policy(engine,seat,own,profile);
}

module.exports={play,automatic};
