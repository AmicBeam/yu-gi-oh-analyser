'use strict';

const {createHash}=require('node:crypto');
const P=require('ygopro-msg-encode');
const {nameOf}=require('../../../tests/engine-search-protocol.cjs');
const {Policy,profiles,visible,knownTraps}=require('../policy.cjs');
const I=P.IdleCmdType, H=P.OcgcoreScriptConstants;
const C=Object.freeze({
    red:36326160, blue:73810864, sweet:82699999, treat:81078880, frost:54257392,
    year:25150, scout:25152, heist:25153, night:25154, trap:25156, trouble:37582948,
    password:61976639, deal:6636319, bigRed:9205574, bigBlue:36609519, sunny:93672138,
    requiem:2463794, smith:60764609, sequence:49867899, aerial:28143384,
    caesar:79559912, abao:4731783, destroyer:59400890, curtain:41350417,
    kuri:97462632, switch:24749710, skull:24088928, ritual:33599853,
    soldier:70405001, wizard:44001993, super:98684220,
    ash:14558128, veiler:97268402, imperm:10045474, nib:27204311,
});
const aliases=new Map([[14558127,C.ash],[36609518,C.bigBlue],[9205573,C.bigRed],[97268401,C.veiler],
    [44618916,101307006],[70612015,101307007],[17101624,101307008],[90139089,101307032],
    [22011594,101307050],[21899906,101307053],[57283005,101307054],[5059914,101307074],[42443968,101307075]]);
const norm=id=>aliases.get(id)??id;
const hash='45c69b51df42352719179ce60a1ba0a11f5ba2b15272baf1cfc80a3a4a08fea9';
const originalDeck=deck=>createHash('sha256').update(JSON.stringify([deck.main,deck.extra]
    .map(cards=>cards.slice().sort((a,b)=>a-b)))).digest('hex')===hash;
const codeList=cards=>cards.map(c=>norm(c.code));
const eq=(a,b)=>norm(a)===norm(b);
const step=(type,code,targets=[],effect)=>({type,code,targets,effect});
const act=(code,targets=[],effect)=>step(I.ACTIVATE,code,targets,effect);
const sp=(code,targets=[])=>step(I.SPSUMMON,code,targets);
const ns=code=>step(I.SUMMON,code);
const pools={[I.ACTIVATE]:'activatableCards',[I.SPSUMMON]:'spSummonableCards',[I.SUMMON]:'summonableCards'};
const has=(cards,id)=>cards.some(c=>eq(c.code,id));

const mainTails=[
    act(C.scout,[C.year]),act(C.password,[C.trouble]),act(C.trouble,[C.treat]),sp(C.treat),
    act(C.smith,[C.requiem],2),sp(C.sequence,[C.smith,C.scout]),act(C.sequence,[C.aerial,C.scout,C.bigBlue],0),
    act(C.skull,[C.ritual,C.deal,C.red],0),sp(C.caesar,[C.aerial,C.skull]),
    sp(C.bigRed,[C.year,C.treat]),act(C.bigRed,[C.treat],1),
    sp(C.abao,[C.sequence,C.bigRed]),act(C.abao,[C.wizard,C.bigRed],0),
    sp(C.bigBlue,[C.bigRed,C.treat]),act(C.bigBlue,[C.bigRed],1),sp(C.night,[C.bigBlue,C.bigRed]),
];

function twinLead(starter){
    const scoutMaterial=starter===C.red?C.sweet:C.blue;
    return [ns(starter),sp(C.deal,[C.red]),act(C.deal,[C.bigBlue]),sp(C.requiem,[C.deal]),
        act(C.requiem,[C.smith],0),sp(C.scout,[scoutMaterial]),...mainTails];
}

const ritualStart=starter=>[act(starter,[C.switch]),act(C.switch,[C.skull])];
const ritualFinish=target=>[act(C.ritual,[C.kuri],1),act(C.ritual,[target,C.kuri],0)];
const wizardBridge=[
    ...ritualStart(C.kuri),...ritualFinish(C.wizard),sp(C.destroyer,[C.wizard]),act(C.curtain,[C.sweet]),
    sp(C.scout,[C.sweet]),act(C.scout,[C.red]),sp(C.bigBlue,[C.destroyer,C.scout]),
    act(C.bigBlue,[C.red],1),sp(C.bigRed,[C.bigBlue,C.red]),act(C.bigRed,[C.bigBlue],1),
    sp(C.night,[C.bigRed,C.bigBlue]),
];
const curtainBridge=[
    act(C.curtain,[C.sweet]),sp(C.scout,[C.sweet]),act(C.scout,[C.year]),act(C.password,[C.trouble]),
    act(C.trouble,[C.treat]),sp(C.treat),sp(C.bigRed,[C.year,C.treat]),act(C.bigRed,[C.scout],1),
    sp(C.bigBlue,[C.scout,C.bigRed]),act(C.bigBlue,[C.bigRed],1),sp(C.night,[C.bigBlue,C.bigRed]),
];

const relevant=new Set([C.ash,C.veiler,C.imperm,C.nib,101307074,101307054,101307075,101307032,101307007,
    57312333,50486289,23965033,101307008,65302903,97045737,84815190,101307050,101307053]);
const switchesAgainst=new Set([101307074,101307054,C.imperm,C.veiler,84815190]);
const pressure=new Set([23434538,23434539,42141493,84192580,47605577]);
const response=(key,bytes)=>({key,response:bytes});

class LightDarkTwins extends Policy {
    constructor(engine,seat,deck) {
        super(engine,seat,deck,profiles.pressure);
        this.plan=[];
        this.attempted=new Set();
        this.used=new Map();
        this.links=new Map();
        this.metrics.plans={};
        this.metrics.defense={};
    }

    note(area,key){this.metrics[area][key]=(this.metrics[area][key]||0)+1;}

    observe(raw){
        const name=nameOf(raw);
        if(name==='NewTurn'){
            this.plan=[];
            this.attempted.clear();
            this.used.clear();
            this.links.clear();
            this.current=this.route=this.lastLink=null;
            this.ownSummons=0;
            this.normalUsed=this.exposed=this.interrupted=false;
        }
        if(['Summoning','SpSummoning'].includes(name)&&raw.controller===this.seat)this.ownSummons++;
        if(name==='Summoning'&&raw.controller===this.seat)this.normalUsed=true;
        const link=this.links.get(raw.chainCount);
        if(link&&['ChainDisabled','ChainNegated'].includes(name))link.disabled=true;
        if(name==='ChainSolved'&&link&&link.player!==this.seat&&!link.disabled){
            if(pressure.has(link.code))this.exposed=true;
            if([C.ash,C.veiler,C.imperm,C.nib,94145021,94145022,97045737].some(id=>eq(id,link.code)))this.interrupted=true;
        }
        if(name==='Chaining'){
            this.lastLink={code:norm(raw.code),player:raw.controller,desc:raw.desc};
            this.links.set(raw.chainCount,this.lastLink);
            if(raw.controller===this.seat){
                const key=this.lastLink.code+':'+(raw.desc%16);
                this.used.set(key,(this.used.get(key)??0)+1);
            }
        }
        if(name==='ChainEnd'){this.lastLink=null;this.links.clear();}
    }

    take(msg,item){
        const list=msg[pools[item.type]];
        const i=list.findIndex(c=>eq(c.code,item.code)&&(item.effect===undefined||c.desc%16===item.effect));
        if(i<0)return;
        this.current=item;
        return response('light-dark/'+item.type+'/'+item.code,msg.prepareResponse(item.type,P.IndexResponse(i)));
    }

    next(msg){
        if(!this.plan.length)return;
        const call=this.take(msg,this.plan[0]);
        if(call){this.plan.shift();return call;}
        this.note('plans','interrupted:'+this.route);
        this.plan=[];
    }

    start(msg,label,plan){
        if(this.attempted.has(label))return;
        const action=this.take(msg,plan[0]);
        if(!action)return;
        this.plan=plan.slice(1);
        this.route=label;
        this.attempted.add(label);
        this.note('plans','start:'+label);
        return action;
    }

    idle(msg,v,duel,state){
        const open=!(v.enemy.length||v.back.length);
        if(msg.canBp&&!v.enemy.length&&v.monsters.reduce((sum,card)=>sum+
            (card.position&1?Math.max(0,card.attack||0):0),0)>=state.life[1-this.seat]){
            this.plan=[];
            return response('battle',msg.prepareResponse(I.TO_BP));
        }
        const hand=id=>has(v.hand,id);
        const hasSwitch=has(v.spells,C.switch);
        const extra=duel.queryFieldCard({player:this.seat,location:64,queryFlag:1,useCache:0}).cards;
        const extraReady=[C.deal,C.scout,C.requiem,C.sequence,C.caesar,C.aerial,C.bigRed,C.bigBlue,C.abao,C.night]
            .every(id=>has(extra,id));
        const endboard=[C.caesar,C.abao,C.night].every(id=>has(v.monsters,id))&&has(v.spells,C.trap);
        if(endboard&&open&&!msg.canBp&&msg.canEp){
            this.plan=[];
            return response('end',msg.prepareResponse(I.TO_EP));
        }
        if(this.interrupted&&this.plan.length&&this.plan[0].type===I.SPSUMMON&&
            this.plan[0].code===C.deal&&!has(v.monsters,C.sweet)&&!has(v.monsters,C.blue)){
            this.note('plans','interrupted:'+this.route);
            this.plan=[];
        }
        if(this.exposed&&this.ownSummons>=3&&msg.canEp&&!msg.canBp&&v.monsters.length){
            this.plan=[];
            const trap=msg.ssetableCards.findIndex(card=>[C.trap,C.imperm].includes(norm(card.code)));
            if(trap>=0)return response('light-dark/set-under-draw',msg.prepareResponse(I.SSET,P.IndexResponse(trap)));
            return response('end',msg.prepareResponse(I.TO_EP));
        }
        let c=this.next(msg);
        if(c)return c;
        this.current=null;
        if(!open&&v.enemy.length+v.back.length>=2){
            c=this.take(msg,act(C.super,[],1))||this.take(msg,act(C.wizard,[],1));
            if(c)return c;
        }
        if(!hasSwitch&&hand(C.kuri)&&hand(C.super)&&v.enemy.length+v.back.length>=2){
            c=this.start(msg,'protected-super',[...ritualStart(C.kuri),sp(C.super,[C.wizard,C.soldier])]);
            if(c)return c;
        }
        if(!this.normalUsed&&!v.monsters.length&&(open||v.enemy.length<=1)&&extraReady){
            for(const starter of [C.red,C.blue]){
                c=this.start(msg,starter===C.red?'red':'blue',twinLead(starter));
                if(c)return c;
            }
            if(!hand(C.red)&&!hand(C.blue)&&!this.interrupted){
                c=this.start(msg,'find-red',[act(C.trouble,[C.red,C.blue])])||
                    this.start(msg,'find-trouble',[act(C.password,[C.trouble])]);
                if(c)return c;
            }
        }
        if(!hasSwitch&&hand(C.kuri)){
            if(open&&!this.interrupted&&has(extra,C.destroyer)&&has(extra,C.night)){
                c=this.start(msg,'wizard-bridge',wizardBridge);
                if(c)return c;
            }
            c=this.start(msg,'soldier',[...ritualStart(C.kuri),...ritualFinish(C.soldier)]);
            if(c)return c;
        }
        if(!hasSwitch&&hand(C.super)){
            c=this.start(msg,'recycle-super',[...ritualStart(C.super),act(C.ritual,[C.super],1),sp(C.super,[C.wizard,C.soldier])]);
            if(c)return c;
        }
        if(open&&!this.normalUsed&&hand(C.curtain)&&!v.monsters.length&&has(extra,C.night)){
            c=this.start(msg,'curtain-bridge',curtainBridge);
            if(c)return c;
        }
        if(!open){
            c=this.take(msg,act(C.super,[],1))||this.take(msg,act(C.wizard,[],1));
            if(c)return c;
        }
    }

    chain(msg,state,v){
        if(msg.chains.some(c=>c.forced))return;
        const enemy=state.last?.player===1-this.seat;
        const enemyCode=norm(state.last?.code);
        const theirTurn=state.active!==this.seat;
        const available=(id,effect)=>msg.chains.findIndex(c=>eq(c.code,id)&&(effect===undefined||c.desc%16===effect));
        const take=(id,effect)=>{
            const i=available(id,effect);
            if(i<0)return;
            if(theirTurn)this.note('defense',id);
            return response('light-dark/chain/'+id,msg.prepareResponse(P.IndexResponse(i)));
        };
        if(enemy){
            const caesar=take(C.caesar,0);
            if(caesar)return caesar;
            if(relevant.has(enemyCode)){
                const deny=take(C.trap,0);
                if(deny)return deny;
                if(available(C.switch,1)>=0&&switchesAgainst.has(enemyCode)&&!this.used.get(C.switch+':1')&&
                    has(v.hand,C.soldier))
                    return take(C.switch,1);
            }
            if(this.plan.length&&[C.curtain,C.kuri].some(id=>available(id)>=0)){
                const protect=msg.chains.findIndex(c=>eq(c.code,C.sweet)||knownTraps.has(norm(c.code)));
                if(protect>=0)return response('light-dark/protect',msg.prepareResponse(P.IndexResponse(protect)));
            }
        }
        if(!theirTurn&&this.current?.code===C.scout&&this.route!=='wizard-bridge'){
            const rebound=take(C.year,0);
            if(rebound)return rebound;
        }
        for(const id of [C.aerial,C.skull,C.destroyer]){
            const trigger=take(id,id===C.skull?1:0);
            if(trigger)return trigger;
        }
        if(theirTurn&&v.enemy.some(c=>c.code&&relevant.has(norm(c.code)))){
            const answer=take(C.abao,0)||(enemy&&take(C.night,1));
            if(answer)return answer;
        }
        if(!theirTurn&&this.plan.length)return response('pass',msg.prepareResponse());
        const allowed=this.options(msg,state,v).filter(c=>{
            const [code,desc]=c.key.split(':').map(Number);
            const id=norm(code);
            if(!enemy&&[C.trap,C.caesar,C.imperm,C.ash,C.veiler].includes(id))return false;
            return ![C.kuri,C.curtain,C.switch].includes(id)&&(id!==C.night||desc%16===0);
        });
        return allowed[0]||response('pass',msg.prepareResponse());
    }

    select(msg,state,v){
        const n=nameOf(msg),source=norm(state.solving?.code||state.last?.code),item=this.current;
        if(n==='SelectUnselectCard'&&msg.finishable)return response('done',msg.prepareResponse(null));
        let prefer=item && (!source||item.code===source)?item.targets:[];
        if(source===C.red)prefer=[C.sweet,C.blue];
        if(source===C.blue)prefer=[C.red];
        if(source===C.aerial)prefer=[C.skull];
        if(source===C.skull&&item?.code!==C.skull)
            prefer=[C.ritual,this.route==='soldier'?C.soldier:C.wizard,C.soldier];
        if(source===C.destroyer)prefer=[C.curtain];
        if(source===C.curtain)prefer=[C.sweet];
        if(source===C.switch&&item?.code!==C.switch)prefer=[C.soldier,C.super,C.wizard];
        if(source===C.year)prefer=state.hint===H.HINTMSG_ATOHAND?[C.password]:
            [this.route==='curtain-bridge'?C.scout:C.smith];
        if(source===C.night)prefer=[C.trap,C.heist,C.bigBlue];
        if(n==='SelectOption'&&[C.kuri,C.abao].includes(item?.code||source)){
            const last=item?.code===C.kuri||item?.code===C.abao;
            return response('light-dark/option',msg.prepareResponse(P.IndexResponse(last?msg.options.length-1:0)));
        }
        if((n==='SelectEffectYn'||n==='SelectYesNo')&&eq(msg.code,C.bigBlue)&&!v.enemy.length&&!v.back.length)
            return response('no',msg.prepareResponse(false));
        if(n==='SelectYesNo'&&(source===C.curtain||source===C.kuri))return response('yes',msg.prepareResponse(true));
        if(!['SelectCard','SelectUnselectCard','SelectSum','SelectPlace'].includes(n))return;
        if(!prefer.length&&!item&&![C.heist,C.abao,C.trap,C.super,C.wizard,C.soldier].includes(source))return;
        const options=this.options(msg,state,v);
        const score=choice=>{
            if(choice.key==='done'&&msg.finishable)return 9;
            if(choice.key==='cancel')return -100;
            if(n==='SelectPlace'){
                if(item?.code===C.destroyer)return choice.key===this.seat+':4:1'?20:0;
                if(item)return choice.key===this.seat+':4:5'?20:0;
            }
            const cards=choice.selectedCards??choice.key.split(',').filter(x=>/^\d+$/.test(x)).map(code=>({code:Number(code)}));
            return cards.reduce((sum,card)=>{
                const i=prefer.indexOf(norm(card.code));
                if(i>=0)return sum+15-i;
                if(card.controller===1-this.seat&&[C.heist,C.abao,C.trap,C.super,C.wizard,C.soldier].includes(source))
                    return sum+(relevant.has(norm(card.code))?18:10);
                return sum-1;
            },0);
        };
        return options.slice().sort((a,b)=>score(b)-score(a))[0];
    }

    async choose(duel,msg,state){
        const n=nameOf(msg),v=visible(duel,this.seat);
        if(n==='SelectIdleCmd'&&state.phase===4){
            const action=this.idle(msg,v,duel,state);
            if(action)return action;
        }
        if(n==='SelectChain'&&msg.chains.length){
            const action=this.chain(msg,state,v);
            if(action)return action;
        }
        const chosen=this.select(msg,state,v);
        if(chosen)return chosen;
        return super.choose(duel,msg,state);
    }
}

module.exports={C,LightDarkTwins,originalDeck};
