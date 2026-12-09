'use strict';

const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {nameOf}=require('../../tests/engine-search-protocol.cjs');
const {automatic,play}=require('./duel.cjs');
const {visible,knownTraps}=require('./policy.cjs');

const decisionNames=new Set(['SelectIdleCmd','SelectChain','SelectEffectYn','SelectYesNo',
    'SelectCard','SelectUnselectCard','SelectOption','SelectBattleCmd']);
const settled=row=>[0,1,2].includes(row.winner)&&!row.error&&!row.cap&&row.opponentResponses>0;
const won=row=>settled(row)&&row.winner===row.seat;
const encode=value=>JSON.stringify(value);
const digest=value=>createHash('sha256').update(encode(value)).digest('hex');
const bag=cards=>cards.slice().sort((a,b)=>a-b).join(',');
const wire=choice=>Buffer.from(choice.response).toString('base64');

function family(name,choice,groupTrap=false) {
    if(name==='SelectIdleCmd'){
        const card=/^(\d+)\/(\d+):\d+:(\d+):\d+\/(\d+)$/.exec(choice.key);
        if(card){
            const [,type,code,loc,desc]=card;
            const key=groupTrap&&type==='0'&&knownTraps.has(Number(code))?'handtrap':code;
            return type+'/'+key+':'+loc+'/'+desc;
        }
    }
    if(name==='SelectBattleCmd'){
        if(choice.battleCard)return 'attack/'+choice.battleCard.code;
        if(choice.battleEffect)return 'effect/'+choice.battleEffect.code+':'+choice.battleEffect.desc;
    }
    if(choice.selectedCards?.length)
        return choice.selectedCards.map(c=>[c.code,c.controller,c.location].join(':')).sort().join(',');
    return choice.key;
}

function opportunity({duel,msg,state,policy,choice,offset,prefix}) {
    const name=nameOf(msg);
    if(!decisionNames.has(name)||state.turn>state.seat+3)return;
    const v=visible(duel,state.seat), options=policy.options(msg,state,v), code=state.solving?.code||state.last?.code||0;
    const from=family(name,choice,true), actual=family(name,choice);
    const context=encode([name,state.phase,state.active===state.seat,state.turn===state.seat+1,
        Math.min(2,v.monsters.length),Math.min(2,v.enemy.length),Math.min(2,v.back.length),code,state.solving?.desc||state.last?.desc||0]);
    const publicKey=digest([context,state.life,v.hand.map(c=>c.code),v.grave.map(c=>c.code),
        [v.monsters,v.spells,v.enemy,v.back].map(area=>area.map(c=>[c.code,c.position,c.sequence,c.attack,c.defense])),
        options.map(x=>[x.key,wire(x)])]);
    const seen=new Set([actual]);
    const alternatives=[];
    for(const option of options){
        const action=family(name,option);
        if(seen.has(action)||wire(option)===wire(choice))continue;
        seen.add(action);
        alternatives.push({action,key:option.key,wire:wire(option),weight:option.weight});
    }
    if(!alternatives.length)return;
    const priority=(name==='SelectIdleCmd'&&!v.monsters.length&&from.startsWith('0/handtrap:')?100:0)+
        (state.turn===state.seat+1?20:0)+
        (choice.key==='end'&&alternatives.some(x=>x.weight>12)?12:0)+
        (name==='SelectIdleCmd'?10:0)+(name==='SelectChain'?7:0);
    return {name,from,actual,context,publicKey,prefix,offset,alternatives,priority};
}

function results(row) {
    const first=row.first;
    return {winner:row.winner,error:row.error||row.cap,score:row.score,summons:first.summons,
        searches:first.searches,removed:first.removed,denials:first.denials,damage:first.damage};
}

function contribution(row) {
    const f=row.first;
    return Math.min(8,f.summons)*2+f.searches*3+f.denials*6+f.removed*4+f.damage/500;
}

function compare(candidate,base) {
    return Number(won(candidate))-Number(won(base)) ||
        Number(candidate.winner===2)-Number(base.winner===2) ||
        (contribution(candidate)>contribution(base)+5?1:0);
}

function readWitness(deck,amazon) {
    const directory=path.resolve(__dirname,'../../tests/fixtures/ydk-winrate');
    return fs.readdirSync(directory).filter(file=>file.endsWith('.json')).map(file=>{
        return JSON.parse(fs.readFileSync(path.join(directory,file),'utf8'));
    }).filter(w=>['main','extra'].every(section=>bag(deck[section])===bag(w.input.own[section])&&
        bag(amazon[section])===bag(w.input.amazon[section])));
}

async function collect(engine,input,seat,deck,profile) {
    const points=[];
    const row=await play(engine,input,seat,automatic(engine,seat,deck,profile),60,{action(at){
        const point=opportunity(at);
        if(point)points.push(point);
    }});
    return {row,points};
}

async function replay(engine,input,seat,deck,profile,point,alternative){
    let applied=false;
    const row=await play(engine,input,seat,automatic(engine,seat,deck,profile),60,{action(at){
        if(at.offset!==point.offset)return;
        const current=opportunity(at);
        if(!current||at.prefix!==point.prefix||current.publicKey!==point.publicKey||current.actual!==point.actual)return;
        const options=at.policy.options(at.msg,at.state,visible(at.duel,seat));
        const choice=options.find(c=>c.key===alternative.key&&wire(c)===alternative.wire);
        if(choice){applied=true;return choice;}
    }});
    return {applied,row};
}

function rankPoints(points,limit) {
    return points.filter(p=>p.priority>=20)
        .sort((a,b)=>b.priority-a.priority||a.offset-b.offset).slice(0,limit);
}

async function repair(engine,deck,profile,discovery,cases,branches) {
    const witnesses=readWitness(deck,engine.amazon);
    const work=[];
    const evidence=[];
    for(const witness of witnesses){
        const {row,points}=await collect(engine,witness.input,witness.seat,deck,profile);
        const first=points.find(p=>p.name===witness.expected.prompt&&
            (p.actual===witness.expected.action||p.alternatives.some(a=>a.action===witness.expected.action)));
        if(!settled(row)||!first) {
            evidence.push({witness:witness.id,seed:witness.input.id,seat:witness.seat,baseline:results(row),error:'Missing witness decision'});
            continue;
        }
        if(first.actual===witness.expected.action){
            evidence.push({witness:witness.id,seed:witness.input.id,seat:witness.seat,baseline:results(row),alreadyChosen:true});
        }else{
            const focus=first.alternatives.filter(a=>a.action===witness.expected.action);
            work.push({input:witness.input,seat:witness.seat,row,points:[{...first,alternatives:focus}],witness});
        }
    }
    for(const input of discovery){
        if(work.filter(row=>!row.witness).length>=cases)break;
        for(const seat of [0,1]){
            if(work.filter(row=>!row.witness).length>=cases)break;
            const {row,points}=await collect(engine,input,seat,deck,profile);
            if(settled(row)&&row.winner===1-seat&&points.length)work.push({input,seat,row,points:rankPoints(points,2)});
        }
    }
    const candidates=new Map();
    for(const {input,seat,row,points,witness} of work){
        const found=[];
        for(const point of points)for(const alternate of point.alternatives.slice(0,branches)){
            const run=await replay(engine,input,seat,deck,profile,point,alternate);
            const gain=run.applied&&settled(run.row) ? compare(run.row,row) : 0;
            const fallback=Number(won(run.row))-Number(won(row));
            evidence.push({seed:input.id,seat,witness:witness?.id,point,alternate,applied:run.applied,
                baseline:results(row),replayed:results(run.row),gain});
            if(gain>0&&fallback>=0)found.push({point,alternate,won:Number(won(run.row)),quality:contribution(run.row)});
        }
        const chosen=found.sort((a,b)=>b.won-a.won||b.quality-a.quality)[0];
        if(!chosen)continue;
        const {point,alternate}=chosen;
        const key=encode([point.context,point.from,alternate.action]);
        const entry=candidates.get(key)||{context:point.context,from:point.from,to:alternate.action,
            examples:[],witness:undefined,winFlips:0};
        entry.examples.push({seed:input.id,seat});
        entry.winFlips+=Number(chosen.won&&!won(row));
        if(witness)entry.witness=witness.id;
        candidates.set(key,entry);
    }
    const rules=[...candidates.values()].sort((a,b)=>Number(!!b.witness)-Number(!!a.witness)||
        b.winFlips-a.winFlips||b.examples.length-a.examples.length).slice(0,12)
        .map((entry,i)=>({...entry,id:'learned-'+(i+1)}));
    return {rules,evidence,witnesses,discovery};
}

function withRules(rules){
    const hits=[], used=new Set();
    return {get hits(){return hits;},action(at){
        if(!rules.length)return;
        const p=opportunity(at);
        if(!p||used.has(p.publicKey))return;
        for(const rule of rules){
            if(p.context!==rule.context||p.from!==rule.from)continue;
            const alt=p.alternatives.find(a=>a.action===rule.to);
            if(!alt)continue;
            const choice=at.policy.options(at.msg,at.state,visible(at.duel,at.state.seat)).find(c=>
                c.key===alt.key&&wire(c)===alt.wire);
            if(choice){
                used.add(p.publicKey);
                hits.push({rule:rule.id,turn:at.state.turn,from:p.actual,to:alt.action});
                return choice;
            }
        }
    }};
}

async function regression(engine,deck,profile,witnesses,rules){
    const checks=[];
    for(const witness of witnesses){
        const hook=withRules(rules);
        const row=await play(engine,witness.input,witness.seat,automatic(engine,witness.seat,deck,profile),60,hook);
        const passed=settled(row)&&row.first.summoned[0]===witness.expected.firstSummon&&
            row.first.summons>=witness.expected.minSummons;
        checks.push({id:witness.id,seed:witness.input.id,passed,result:results(row),hits:hook.hits});
    }
    return {passed:checks.every(c=>c.passed),checks};
}

function targetedInputs(makeInputs, rules, seed, samples, excluded) {
    const constraints=rules.flatMap(rule=>{
        const match=/^0\/(\d+):2\//.exec(rule.to);
        if(!match)return [];
        return [{card:Number(match[1]),trap:rule.from.startsWith("0/handtrap:")}];
    });
    if(!constraints.length)return [];
    return makeInputs(seed,samples*40).filter(row=>!excluded.has(row.id)&&constraints.some(goal=>{
        const opening=row.own.main.slice(0,5);
        return opening.includes(goal.card)&&(!goal.trap||opening.some(card=>knownTraps.has(card)));
    })).slice(0,samples);
}

function pairedGate(base,adjusted){
    const paired=base.map((row,i)=>[row,adjusted[i]]);
    if(paired.some(([a,b])=>a.seed!==b.seed||a.seat!==b.seat))throw Error('Unpaired strategy validation');
    const active=paired.filter(([,b])=>b.learnedActions?.length);
    const becameWin=paired.filter(([a,b])=>!won(a)&&won(b)).length;
    const lostWin=paired.filter(([a,b])=>won(a)&&!won(b)).length;
    const progress=active.reduce((sum,[a,b])=>sum+contribution(b)-contribution(a),0);
    const resolved=adjusted.filter(settled).length;
    return {paired:paired.length,applied:active.length,becameWin,lostWin,progress,resolved,
        passed:resolved===paired.length&&active.length>0&&
            (becameWin>lostWin||(becameWin===lostWin&&progress>0))};
}

module.exports={repair,regression,withRules,pairedGate,targetedInputs,family,opportunity};
