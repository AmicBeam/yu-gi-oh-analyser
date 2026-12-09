'use strict';

const {createHash}=require('node:crypto');
const P=require('ygopro-msg-encode');
const {nameOf}=require('../../../tests/engine-search-protocol.cjs');
const {C,LightDarkTwins}=require('./light-dark-twins.cjs');
const {visible}=require('../policy.cjs');
const I=P.IdleCmdType, H=P.OcgcoreScriptConstants;
const PHOTO=25151, GRYPHON=65330383;
const gryphonDeck=deck=>createHash('sha256').update(JSON.stringify([deck.main,deck.extra]
    .map(cards=>cards.slice().sort((a,b)=>a-b)))).digest('hex')===
    '1d651be22443cb7af2fabc7dc58b05c937f4a7ef0ddc25537a6dc9a463b79bc1';
const s=(code,targets=[])=>({type:I.SPSUMMON,code,targets});
const n=code=>({type:I.SUMMON,code,targets:[]});
const a=(code,targets=[],effect)=>({type:I.ACTIVATE,code,targets,effect});
const simple=(key,response)=>({key,response});
const has=(cards,id)=>cards.some(c=>c.code===id);

const route=starter=>[
 n(starter),s(C.scout,[C.blue]),a(C.scout,[C.year],0),s(C.deal,[C.red]),a(C.deal,[C.sweet],0),a(C.sweet),
 s(C.requiem,[C.deal]),a(C.requiem,[C.smith],0),
 s(C.sequence,[C.sweet,C.smith]),
 a(C.password,[C.trouble]),a(C.trouble,[PHOTO]),
 a(C.sequence,[C.aerial,C.requiem,C.deal],0),
 a(C.ritual,[C.skull],1),a(C.ritual,[C.wizard,C.skull,C.blue,C.red,C.sweet],0),
 s(C.destroyer,[C.wizard]),
 a(C.skull,[C.wizard,C.blue,C.sweet],0),s(C.caesar,[C.aerial,C.skull]),
 a(C.curtain,[C.sweet]),
 s(C.bigBlue,[C.year,C.sweet]),a(C.bigBlue,[C.red],1),
 s(C.bigRed,[C.red,C.destroyer]),
 s(C.abao,[C.sequence,C.bigBlue]),
 a(C.bigRed,[C.bigBlue],1),
 s(C.night,[C.bigBlue,C.bigRed]),
 a(C.abao,[C.veiler,C.bigRed],0),
 a(PHOTO,[C.sweet,C.frost,C.red,C.blue],0),
 a(PHOTO,[C.trouble,C.password,C.bigBlue],1),
 s(GRYPHON,[C.bigBlue,C.bigRed]),
 ];


class GryphonTwins extends LightDarkTwins {
    observe(raw) {
        super.observe(raw);
        if(nameOf(raw)==='NewTurn')this.specialRoute=false;
        if(nameOf(raw)==='SpSummoned'&&this.summoning?.code===GRYPHON&&this.summoning.controller===this.seat){
            this.note('plans','summoned:gryphon');
            this.summoning=null;
        }
        if(nameOf(raw)==='SpSummoning')this.summoning=raw;
    }

    idle(msg,v,duel,state) {
        if(this.specialRoute){
            if(this.plan.length&&(!this.exposed||this.ownSummons<3)){
                const action=this.next(msg);
                if(action)return action;
            }
            if(!this.plan.length&&this.current?.code===GRYPHON&&has(v.monsters,GRYPHON)&&
                msg.canEp&&!msg.canBp)return simple('end',msg.prepareResponse(I.TO_EP));
            this.plan=[];
            this.specialRoute=false;
        }
        if(!this.normalUsed&&!v.monsters.length&&!v.enemy.length&&!v.back.length){
            const extra=duel.queryFieldCard({player:this.seat,location:64,queryFlag:1,useCache:0}).cards;
            if([C.scout,C.deal,C.requiem,C.sequence,C.aerial,C.caesar,C.destroyer,C.bigRed,C.bigBlue,C.abao,C.night,GRYPHON]
                .every(id=>has(extra,id))){
                for(const starter of [C.red,C.blue]){
                    const action=this.start(msg,'gryphon-'+starter,route(starter));
                    if(action){this.specialRoute=true;this.starter=starter;return action;}
                }
            }
        }
        return super.idle(msg,v,duel,state);
    }

    chain(msg,state,v) {
        if(this.specialRoute&&state.active===this.seat){
            const enemy=state.last?.player===1-this.seat;
            if(enemy){
                const protect=msg.chains.findIndex(c=>c.code===C.caesar||c.code===C.sweet||c.code===C.ash);
                if(protect>=0)return simple('gryphon/protect',msg.prepareResponse(P.IndexResponse(protect)));
            }
            return this.selectRoute(msg,state,v);
        }
        if(state.active!==this.seat&&!state.last&&!msg.chains.some(c=>c.forced)&&state.phase!==1){
            const nightAllowed=has(v.grave,C.scout)&&[C.bigBlue,C.bigRed].every(id=>has(v.grave,id))&&
                (!has(v.monsters,C.caesar)||Boolean(this.metrics.defense[C.caesar]));
            const ix=msg.chains.findIndex(c=>c.code===C.sunny||nightAllowed&&c.code===C.night);
            if(ix>=0)return simple('gryphon/offturn/'+msg.chains[ix].code,msg.prepareResponse(P.IndexResponse(ix)));
        }
        return super.chain(msg,state,v);
    }

    select(msg,state,v) {
        const type=nameOf(msg), source=state.solving?.code||state.last?.code;
        if(state.active!==this.seat&&type==='SelectYesNo'&&source===C.trap&&!v.enemy.length&&!v.back.length)
            return simple('gryphon/no-target',msg.prepareResponse(false));
        if(this.specialRoute||[C.night,C.sunny].includes(source)||
            state.active!==this.seat&&type==='SelectEffectYn'&&[C.bigRed,C.bigBlue].includes(msg.code))
            return this.selectRoute(msg,state,v)||super.select(msg,state,v);
        return super.select(msg,state,v);
    }

 selectRoute(msg,state,v){
  const type=nameOf(msg), item=this.current,source=state.solving?.code||state.last?.code;
  if(type==='SelectEffectYn'||type==='SelectYesNo'){
   if(state.active!==this.seat&&[C.bigRed,C.bigBlue].includes(msg.code))return simple('yes',msg.prepareResponse(true));
   if(type==='SelectYesNo'&&source===C.curtain)return simple('yes',msg.prepareResponse(true));
   const id=msg.code;
   if([C.red,C.blue,C.year,C.bigRed,C.night,C.aerial,C.skull,C.destroyer].includes(id))return simple('yes',msg.prepareResponse(true));
   if(id===C.bigBlue)return simple(item?.code===C.bigRed?'yes':'no',msg.prepareResponse(item?.code===C.bigRed));
   if(id===GRYPHON)return simple('no',msg.prepareResponse(false));
  }
  if(type==='SelectChain'&&this.specialRoute&&state.active===this.seat){
   const selectable=[C.red,C.blue,C.year,C.bigRed,C.night,C.aerial,C.skull,C.destroyer,...(item?.code===C.bigRed?[C.bigBlue]:[])];
   const ix=msg.chains.findIndex(c=>c.forced||selectable.includes(c.code)&&(!this.used.get(c.code+':'+(c.desc%16)))&&
    (c.code!==C.bigRed||c.desc%16===0)&&(c.code!==C.skull||c.desc%16===1));
   return simple(ix<0?'pass':'chain/'+msg.chains[ix].code,msg.prepareResponse(ix<0?undefined:P.IndexResponse(ix)));
  }
  if(state.active!==this.seat&&source===C.night&&type==='SelectCard'){
   const pref=state.hint===H.HINTMSG_REMOVE?C.scout:C.sunny;
   const ix=msg.cards.findIndex(c=>c.code===pref);
   if(ix>=0)return simple('night/'+pref,msg.prepareResponse([P.IndexResponse(ix)]));
  }
  if(state.active!==this.seat&&source===C.sunny&&type==='SelectUnselectCard'){
   const ix=msg.selectableCards.findIndex(c=>[C.bigRed,C.bigBlue].includes(c.code));
   return simple('sunny/revive',msg.prepareResponse(ix>=0?P.IndexResponse(ix):null));
  }
  if(type==='SelectPlace'&&(this.specialRoute||[C.night,C.sunny].includes(source))){
   const places=msg.getSelectablePlaces();
   const forCode=msg.code||item?.code;
   let order=[3,4,2,0,1,5,6];
   if([C.scout,C.deal,C.requiem,C.abao,C.sequence,GRYPHON].includes(forCode))order=[5,6,0,2,4,1,3];
   if(forCode===C.sequence&&!source)order=[5,6,4,0,3,2,1];
   if(forCode===C.sequence&&source===C.sequence)order=[3,1,4,2,0,5,6];
   if(forCode===C.ritual&&source===C.ritual)order=[1,3,2,4,0,5,6];
   if(forCode===C.destroyer)order=[3,1,2,0,4,5,6];
   if(forCode===C.curtain)order=[2,1,3,0,4,5,6];
   if(forCode===C.skull)order=[2,3,1,0,4,5,6];

   if(source===C.bigRed&&item?.type===I.ACTIVATE)order=[3,4,2,1,0,5,6];
   if(forCode===C.caesar)order=[3,4,2,0,1,5,6];
   if(forCode===GRYPHON)order=[2,1,0,3,4,5,6];
   if(forCode===C.abao&&!source)order=[2,1,0,4,3,5,6];
   if(forCode===C.abao&&source===C.abao)order=[0,4,1,2,3,5,6];
   if(forCode===PHOTO)order=[2,0,4,1,3,5,6];
   if(source===PHOTO&&item?.effect===1)order=[4,0,1,3,2,5,6];
   if(forCode===C.night)order=[1,2,0,4,3,5,6];
   if(state.active!==this.seat&&source===C.night)order=[0,1,3,2,4,5,6];
   if(state.active!==this.seat&&source===C.sunny)order=[0,1,3,2,4,5,6];
   if(forCode===C.bigBlue)order=source===C.bigBlue?[0,3,1,2,4,5,6]:[2,0,4,1,3,5,6];
   if(forCode===C.bigRed&&!source)order=[1,0,3,2,4,5,6];
   if(item?.code===C.sunny&&source===C.sunny)order=[4,2,3,0,1,5,6];
   if(state.active===this.seat&&state.phase===512)order=[4,3,0,2,1,5,6];
   const pos=x=>Number(x.sequence??x.seq??x[2]);
   const sorted=places.slice().sort((x,y)=>order.indexOf(pos(x))-order.indexOf(pos(y)));
   return simple('place',msg.prepareResponse(sorted.slice(0,msg.count||1)));
  }
  if(['SelectCard','SelectUnselectCard','SelectSum'].includes(type)&&this.specialRoute&&state.active===this.seat){
   if(type==='SelectUnselectCard'&&msg.finishable&&!(source===C.night&&msg.selectableCards.some(c=>c.code===C.trap)&&!msg.unselectableCards.some(c=>c.code===C.trap))&&!(item?.code===C.sunny&&source===C.sunny&&msg.selectableCards.some(c=>[C.bigRed,C.bigBlue].includes(c.code)&&!msg.unselectableCards.some(d=>d.code===c.code))))return simple('done',msg.prepareResponse(null));
   let pref=item?.targets??[];
   if(source===C.red)pref=this.starter===C.red?[C.blue,C.sweet]:[C.sweet,C.blue];
   if(source===C.blue)pref=[this.starter===C.red?C.frost:C.red,C.red];
   if(source===C.year)pref=state.hint===H.HINTMSG_ATOHAND?[C.password]:[C.scout];
   if(source===C.bigBlue&&item?.code===C.bigRed)pref=[C.trouble];
   if(source===C.abao&&item?.code===C.abao)pref=[item.targets[1],item.targets[0]];
   if(source===C.aerial)pref=[C.skull];
   if(source===C.smith)pref=[C.sequence];
   if(source===C.destroyer)pref=[C.curtain];
   if(source===C.curtain)pref=[C.sweet];
   if(source===C.skull&&item?.code!==C.skull)pref=[C.ritual,C.wizard,C.soldier];
   if(source===C.night)pref=[C.trap];
   if(source===PHOTO&&item?.effect===1)pref=state.hint===H.HINTMSG_REMOVE?[C.trouble,C.password]:[C.bigBlue,C.trouble,C.password];
   if(source===C.bigRed&&item?.code!==C.bigRed)pref=[];
   const options=this.options(msg,state,v);
   const score=option=>{
    if(option.key==='cancel')return -100;
    const cards=option.selectedCards??option.key.split(',').filter(x=>/^\d+$/.test(x)).map(code=>({code:Number(code)}));
    return cards.reduce((acc,c)=>acc+(pref.includes(c.code)?25-pref.indexOf(c.code):-2),0);
   };
   return options.slice().sort((x,y)=>score(y)-score(x))[0];
  }
  return undefined;
 }

}

module.exports={GryphonTwins,gryphonDeck,GRYPHON};
