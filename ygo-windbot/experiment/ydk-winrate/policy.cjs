'use strict';

const P = require('ygopro-msg-encode');
const {createOcgcoreDuelFromSnapshot} = require('koishipro-core.js');
const {engineOptions, nameOf, UnsupportedPrompt} = require('../../tests/engine-search-protocol.cjs');
const {optionsFor} = require('../../../skills/ygo-deck-analyze/scripts/search-hand.cjs');
const {publicBattle} = require('../../turn-battle.cjs');
const H = P.OcgcoreScriptConstants, I = P.IdleCmdType, B = P.BattleCmdType;
const knownTraps = new Set([14558127,14558128,23434538,23434539,42141493,10045474,27204311,
    97268401,97268402,59438930,73642296,94145021,94145022,24508238,65302903,97045737,40366667]);
const index = P.IndexResponse;
const pick = (key,response,weight) => ({key,response,weight});
const bestFirst = (a,b) => b.weight-a.weight || a.key.localeCompare(b.key);
const field = (duel,seat,location) => duel.queryFieldCard({
    player:seat,location,queryFlag:0xfbdfff,useCache:0,
}).cards.flatMap((card,i)=>card.empty||!(card.code||card.position)?[]:[{
    ...card,sequence:card.sequence??i,location,controller:seat,
}]);

function visible(duel,seat) {
    const own = location => field(duel,seat,location);
    const enemy = location => field(duel,1-seat,location).map(card=>card.position&5 ? card :
        {code:0,position:card.position,location,sequence:card.sequence,controller:card.controller});
    return {hand:own(2),monsters:own(4),spells:own(8),grave:own(16),
        enemy:enemy(4),back:enemy(8)};
}

function cardData(engine) {
    const weights=new Map();
    return card=>{
        if(!card?.code) return 0;
        const id=card.code;
        if(weights.has(id)) return weights.get(id);
        const code=engine.scriptReader('c'+id+'.lua');
        const data=engine.cardReader(id);
        const text=code?.toString()||'';
        const negate=/Duel\.Negate(Effect|Activation|RelatedChain)|EFFECT_DISABLE/.test(text);
        const remove=/Duel\.(Destroy|Remove|SendtoGrave|SendtoHand)\(/.test(text);
        const quick=/EFFECT_TYPE_QUICK_[OF]|EFFECT_TYPE_ACTIVATE/.test(text);
        const fetch=/CATEGORY_(SEARCH|TOHAND|DECKDES)|LOCATION_DECK/.test(text);
        const summon=/CATEGORY_SPECIAL_SUMMON|Duel\.SpecialSummon/.test(text);
        const val=(negate&&quick?2.4:0)+(remove&&quick?1:0)+(fetch?1.2:0)+(summon?1.1:0)+
            ((data?.type??0)&0x1000000?0.5:0);
        weights.set(id,val);
        return val;
    };
}

function positionScore(v,life,seat,features,profile) {
    const material=cards=>cards.reduce((s,c)=>s+(knownTraps.has(c.code)?0.15:1)+
        Math.max(0,c.attack||0,c.defense||0)/3200,0);
    const opponentCount=v.enemy.length+v.back.length;
    return material(v.monsters)*1.05+v.spells.length*0.60+v.hand.length*0.91+
        v.monsters.reduce((s,c)=>s+0.18*features(c),0)+v.grave.length*0.08-
        (material(v.enemy)+v.back.length*0.7)*profile.pressure+
        (life[seat]-life[1-seat])/1800-(v.monsters.length===0&&opponentCount>1?0.7:0);
}

const profiles = Object.freeze({
    develop: {pressure:0.8,search:4,depth:13,develop:1.6},
    pressure: {pressure:1.5,search:4,depth:12,develop:0.8},
    conserve: {pressure:1.05,search:3,depth:9,develop:1.0},
    deeper: {pressure:1.15,search:5,depth:18,develop:1.2},
});

function selectLarge(msg,state) {
    const variants=[];
    const ranked=msg.cards.map((c,i)=>({c,i,weight:state.searchPolicy.choicePriority(c,state)}))
        .sort((a,b)=>b.weight-a.weight||a.i-b.i);
    for(let skip=0;skip<Math.min(4,ranked.length);skip++){
        const take=ranked.slice(skip,skip+msg.min);
        if(take.length<msg.min) break;
        variants.push({...pick(take.map(x=>x.i).join(','),msg.prepareResponse(take.map(x=>index(x.i))),
            take.reduce((n,x)=>n+x.weight,0)),selectedCards:take.map(x=>x.c)});
    }
    if(msg.cancelable) variants.push(pick('cancel',msg.prepareResponse(null),0));
    return variants;
}

function battleChoice(msg, v, life, seat) {
    const route=publicBattle(v.monsters,v.enemy,life[1-seat],survivors=>survivors.length,
        {attackable:msg.attackableCards});
    if(route?.attacker!==undefined) {
        const i=msg.attackableCards.findIndex(c=>c.sequence===route.attacker);
        return {...pick('attack:'+i,msg.prepareResponse(B.ATTACK,index(i)),25),target:route.target,battleCard:msg.attackableCards[i]};
    }
    const safe=msg.attackableCards.findIndex(card=>card.directAttack);
    if(safe>=0) return {...pick('direct:'+safe,msg.prepareResponse(B.ATTACK,index(safe)),25),battleCard:msg.attackableCards[safe]};
    const hidden=msg.attackableCards.map((card,i)=>({i,power:v.monsters.find(c=>c.sequence===card.sequence)?.attack||0}))
        .sort((a,b)=>b.power-a.power)[0];
    if(v.enemy.some(card=>!card.code)&&hidden?.power>=2200) return {...pick('probe:'+hidden.i,msg.prepareResponse(B.ATTACK,index(hidden.i)),12),battleCard:msg.attackableCards[hidden.i]};
    if(msg.canM2) return pick('main2',msg.prepareResponse(B.TO_M2),8);
    if(msg.canEp) return pick('end',msg.prepareResponse(B.TO_EP),8);
    if(msg.attackableCards.length)return {...pick('required-attack',msg.prepareResponse(B.ATTACK,index(hidden?.i??0)),8),battleCard:msg.attackableCards[hidden?.i??0]};
    if(msg.activatableCards.length)return {...pick('required-effect',msg.prepareResponse(B.ACTIVATE,index(0)),8),battleEffect:msg.activatableCards[0]};
    throw new UnsupportedPrompt('SelectBattleCmd without legal action');
}

class Policy {
    constructor(engine,seat,deck,profile) {
        this.engine=engine;
        this.seat=seat;
        this.deck=deck;
        this.profile=profile;
        this.features=cardData(engine);
        this.hashes=new Map();
        this.metrics={searched:0,branches:0,repeatPasses:0,opportunities:0};
    }

    options(msg,state,v) {
        const n=nameOf(msg),{seat,profile}=this;
        const source=state.solving?.code||state.last?.code;
        const hint=state.hint;
        const opponent=state.active!==seat;
        const enemyLink=state.last?.player===1-seat;
        const hasBoss=v.monsters.some(c=>(c.attack||0)>=2400);
        const searchPolicy={
            includeSequence:true, normalize:id=>id, handTraps:knownTraps,
            idleWeight:(type,c)=>{
                const bonus = this.features(c);
                if(type===I.SUMMON) return (knownTraps.has(c.code)?1:18)+bonus*3+(!v.monsters.length?7:0)+profile.develop;
                if(type===I.SPSUMMON) return 17+bonus*2+((this.engine.cardReader(c.code)?.attack||0)/800);
                if(type===I.ACTIVATE) return knownTraps.has(c.code) ? 1 :
                    16+bonus*2+([2,16].includes(c.location)?2:0);
                if(type===I.SSET) return knownTraps.has(c.code)&&!(c.code===10045474&&v.monsters.length)?2:
                    (this.engine.cardReader(c.code)?.type&4?9:2);
                if(type===I.MSET) return !v.monsters.length?5:0;
                return 0;
            },
            choicePriority:c=>{
                const bonus=this.features(c);
                if(hint===H.HINTMSG_ATTACKTARGET) return c.sequence===this.battleTarget?100:
                    (10000-((v.enemy.find(card=>card.sequence===c.sequence)?.attack)||0))/3000;
                if(c.controller!==seat) return 12+((v.enemy.find(card=>card.sequence===c.sequence)?.attack)||0)/450;
                if([H.HINTMSG_DISCARD,H.HINTMSG_RELEASE,H.HINTMSG_TOGRAVE,H.HINTMSG_LMATERIAL,
                    H.HINTMSG_XMATERIAL,H.HINTMSG_SMATERIAL,H.HINTMSG_FMATERIAL].includes(hint) && c.location!==1)
                    return 7-bonus*0.5-(this.engine.cardReader(c.code)?.attack||0)/1200;
                return 5+bonus*2;
            },
        };
        const ctx={searchPolicy,cardReader:this.engine.cardReader,events:[],chains:state.chains,
            declarations:[],trace:[]};
        if(n==='SelectBattleCmd'){
            const preferred=battleChoice(msg,v,state.life,seat);
            const alternatives=engineOptions(msg,ctx,searchPolicy);
            msg.attackableCards.forEach((card,i)=>alternatives.push(
                {...pick('attack:'+i,msg.prepareResponse(B.ATTACK,index(i)),6),battleCard:card}));
            msg.activatableCards.forEach((card,i)=>alternatives.push(
                {...pick('effect:'+i,msg.prepareResponse(B.ACTIVATE,index(i)),5),battleEffect:card}));
            return [preferred,...alternatives.filter(c=>!Buffer.from(c.response).equals(Buffer.from(preferred.response)))];
        }
        if(n==='AnnounceCard'){
            ctx.declarations=[...new Set(this.deck.main.concat([state.last?.code].filter(Boolean)))].filter(id=>{
                const data=this.engine.cardReader(id);
                return data&&new P.CardData().fromPartial(data).isDeclarable(msg.opcodes);
            });
            if(!ctx.declarations.length) throw new UnsupportedPrompt(n);
        }
        let choices=n==='SelectCard'&&msg.cards.length>15&&msg.max>1 ?
            selectLarge(msg,ctx) : optionsFor(msg,ctx);
        if(n==='SelectIdleCmd'){
            const canAttack=msg.canBp&&v.monsters.some(c=>c.position&1&&(c.attack||0)>0);
            const route=canAttack&&publicBattle(v.monsters,v.enemy,state.life[1-seat],a=>a.length);
            choices=choices.map(c=>({...c,weight:c.key==='battle'?(route?.lethal?100:canAttack?24:0):
                c.key==='end'?(hasBoss?15:v.monsters.length?11:6):c.weight}));
        }
        if(n==='SelectChain') {
            const forced=msg.chains.some(c=>c.forced);
            choices=choices.map(c=>{
                if(c.key==='pass') return {...c,weight:opponent?16:13};
                const id=Number(c.key.split(':')[0]);
                let w=forced?100:13+this.features({code:id})*2.4;
                if(knownTraps.has(id)) w=enemyLink||opponent?27:0;
                if(id===27204311 && v.monsters.length>=v.enemy.length) w=3;
                if(opponent&&!enemyLink&&!knownTraps.has(id)&&c.chainLocation===4)w-=4;
                return {...c,weight:w};
            });
        }
        if(n==='SelectPosition') {
            const up=this.engine.cardReader(msg.code);
            const defend=state.turn===1 && (!up?.attack || up.attack<1000 || up.defense>up.attack+600);
            choices=choices.map(c=>({...c,weight:Number(c.key)===(defend?4:1)?8:1}));
        }
        if(n==='SelectEffectYn' && !msg.forced && source && state.last?.player===seat)
            choices=choices.map(c=>({...c,weight:c.key.endsWith(':true')?9:3}));
        if(!choices.length) throw new UnsupportedPrompt(n);
        return choices.sort(bestFirst);
    }

    async choose(duel,msg,state) {
        const n=nameOf(msg), v=visible(duel,this.seat);
        const choices=this.options(msg,state,v);
        if (n==='SelectIdleCmd' && choices.some(c=>c.weight>=16&&c.key!=='battle')) this.metrics.opportunities++;
        const signature=[state.turn,state.phase,n,state.life,v.hand.map(c=>c.code),
            [...v.monsters,...v.spells,...v.grave,...v.enemy,...v.back].map(c=>[c.code,c.position,c.sequence]),
            choices.map(c=>c.key).sort(),state.last?.code].join('|');
        const repetition=(this.hashes.get(signature)||0)+1;
        if(this.turn!==state.turn){ this.turn=state.turn;this.hashes.clear();this.searches=0; }
        this.hashes.set(signature,repetition);
        let action=choices[0];
        if(repetition>=3&&choices.length>1) {
            const pass=choices.find(c=>c.key==='pass'||c.key==='end'||c.key==='done'||
                (n==='SelectEffectYn'||n==='SelectYesNo')&&c.key.endsWith(':false'));
            if(pass){action=pass;this.metrics.repeatPasses++;}
            else if(repetition>7) throw Error('Unresolved repeated decision: '+n);
        } else if(this.searches<7 && ['SelectIdleCmd','SelectOption','SelectUnselectCard','SelectCard'].includes(n)&&choices.length>1) {
            const distinct=new Map();
            for(const candidate of choices.filter(c=>c.weight>2)){
                const key=n==='SelectIdleCmd' ? candidate.key.replace(/:(\d+)\//,'/'):candidate.key;
                if(!distinct.has(key))distinct.set(key,candidate);
            }
            const contenders=[...distinct.values()].slice(0,this.profile.search);
            if(contenders.length>1){
                const results=await this.lookAhead(duel,state,v,contenders);
                if(results.length){
                    this.searches++;
                    this.metrics.searched++;
                    action=results.reduce((a,b)=>b.value>a.value?b:a).action;
                }
            }
        }
        if(n==='SelectBattleCmd')this.battleTarget=action.target;
        return action;
    }

    async restore(duel) {
        const real=this.engine.core, heap=real.ocgcoreModule.HEAPU8;
        if(!this.sandbox || this.sandbox.ocgcoreWrapper.ocgcoreModule.HEAPU8.length<heap.length){
            this.sandbox?.ocgcoreWrapper.finalize();
            this.sandbox=await createOcgcoreDuelFromSnapshot(duel.snapshot());
            this.sandbox.ocgcoreWrapper.setCardReader(this.engine.cardReader).setScriptReader(this.engine.scriptReader)
                .setMessageHandler((_,message)=>{this.probeError=message;});
        }
        const copy=this.sandbox.ocgcoreWrapper;
        assertPointer(this.sandbox.duelPtr,duel.duelPtr);
        copy.ocgcoreModule.HEAPU8.set(heap,0);
        copy.restoreSnapshotState(real.getSnapshotState());
        this.probeError=null;
        return this.sandbox;
    }

    async lookAhead(duel,state,present,choices) {
        const results=[];
        for(const action of choices) {
            const probe=await this.restore(duel);
            let value=positionScore(present,state.life,this.seat,this.features,this.profile);
            let revealed=0, invalid=false;
            const step={...state,life:[...state.life],chains:new Map(state.chains)};
            let selected=action, selectedDeck=new Set();
            const updateDeckSelection=entry=>{
                selectedDeck=new Set((entry.selectedCards||[]).filter(c=>c.location===1&&c.controller===this.seat).map(c=>c.code));
            };
            updateDeckSelection(action);
            probe.setResponse(action.response);
            probeLoop: for(let i=0,prompts=0;i<90&&prompts<this.profile.depth;i++){
                const messages=probe.process().messages||[];
                if(this.probeError) break;
                for(const msg of messages){
                    const n=nameOf(msg);
                    if(n==='Retry'){invalid=true;break probeLoop;}
                    if(n==='Win'){
                        value+=msg.player===this.seat?500:msg.player===1-this.seat?-500:0;
                        break probeLoop;
                    }
                    if(n==='NewTurn') break probeLoop;
                    if(['Draw','ConfirmDecktop','ConfirmExtratop','TossCoin','TossDice'].includes(n)){
                        if(n==='Draw') revealed+=msg.player===this.seat?msg.cards.length*0.65:-msg.cards.length*0.65;
                        break probeLoop;
                    }
                    if(n==='Move'){
                        const from=msg.previous;
                        if((from.location===1 && (from.controller!==this.seat||!selectedDeck.has(msg.code)))||
                            (from.controller!==this.seat && from.location===2))break probeLoop;
                    }
                    observe(step,msg);
                    if(!(msg instanceof P.YGOProMsgResponseBase))continue;
                    if(msg.responsePlayer()!==this.seat){
                        if(n!=='SelectChain'||msg.chains.some(c=>c.forced)) break probeLoop;
                        probe.setResponse(msg.prepareResponse());
                        continue;
                    }
                    const v=visible(probe,this.seat);
                    value=positionScore(v,step.life,this.seat,this.features,this.profile);
                    if(n==='SelectBattleCmd'||(n==='SelectIdleCmd'&&step.phase===512)) break probeLoop;
                    let next;
                    try { next=this.options(msg.playerView?.(this.seat)??msg,step,v)[0]; }
                    catch(error){ if(!(error instanceof UnsupportedPrompt))throw error;break probeLoop; }
                    if(selected?.key===next.key && n==='SelectIdleCmd') break probeLoop;
                    selected=next;
                    if(next.selectedCards?.length) updateDeckSelection(next);
                    probe.setResponse(next.response);
                    prompts++;
                }
            }
            if(!this.probeError&&!invalid) results.push({action,value:value+revealed+Math.min(0.26,action.weight/140)});
            this.metrics.branches++;
        }
        return results;
    }

    close(){ this.sandbox?.ocgcoreWrapper.finalize(); }
}

function assertPointer(expected,actual) {
    if(expected!==actual) throw Error('Snapshot duel pointer changed');
}

function observe(state,msg) {
    const n=nameOf(msg);
    if(n==='NewTurn'){state.turn++;state.active=msg.player;}
    if(n==='NewPhase')state.phase=msg.phase;
    if(n==='Hint'&&msg.player===state.seat&&msg.type===3)state.hint=msg.desc;
    if(n==='Chaining'){
        state.last={code:msg.code,desc:msg.desc,player:msg.controller};
        state.chains.set(msg.chainCount,state.last);
    }
    if(n==='ChainSolving')state.solving=state.chains.get(msg.chainCount);
    if(n==='ChainEnd'){state.chains.clear();state.last=state.solving=null;}
    if(n==='Damage')state.life[msg.player]-=msg.value;
    if(n==='PayLpCost')state.life[msg.player]-=msg.cost;
    if(n==='Recover')state.life[msg.player]+=msg.value;
}

module.exports={Policy,profiles,observe,visible,knownTraps};
