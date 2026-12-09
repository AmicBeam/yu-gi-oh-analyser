'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {parseArgs}=require('node:util');
const Module=require('node:module');
const explicitFixture=process.argv.slice(2).findIndex(x=>x==='--fixture');
const inlineFixture=process.argv.slice(2).find(x=>x.startsWith('--fixture='));
const localFixture=(explicitFixture>=0?process.argv[explicitFixture+3]:inlineFixture?.slice(10)) ||
    process.env.YGO_EVAL_FIXTURE ||
    (fs.existsSync('/tmp/raven-seat-audit-path')&&fs.readFileSync('/tmp/raven-seat-audit-path','utf8').trim());
if(localFixture){
    process.env.NODE_PATH=[process.env.NODE_PATH,path.resolve(localFixture,'node_modules')].filter(Boolean).join(path.delimiter);
    Module._initPaths();
}
const {root,sha,readDeck,boot,inputs}=require('./runtime.cjs');
const {play,automatic}=require('./duel.cjs');
const {profiles}=require('./policy.cjs');
const {nativeMatch,nativeProvider}=require('./native.cjs');
const {originalDeck,LightDarkTwins}=require('./specialists/light-dark-twins.cjs');
const {GryphonTwins,gryphonDeck}=require('./specialists/gryphon-twins.cjs');
const {verify:verifyLightDark}=require('./specialists/light-dark-fixtures.cjs');
const {repair,regression,withRules,pairedGate,targetedInputs}=require('./learning.cjs');
const seats=[0,1];

function save(dir,file,data){
    fs.writeFileSync(path.join(dir,file),JSON.stringify(data,null,2)+'\n');
}

const settled=row=>[0,1,2].includes(row.winner)&&!row.error&&!row.cap&&row.opponentResponses>0;
const useful=row=>row.first.summons>1||row.first.searches>0||row.first.removed>0||
    row.first.denials>0||row.first.damage>0;

function qualification(rows,perSeat,native,specialist=false){
    const bySeat=seats.map(seat=>{
        const group=rows.filter(row=>row.seat===seat);
        const valid=group.filter(settled);
        const evidence=valid.filter(useful);
        const min=Math.ceil(perSeat/3);
        const support=native ? valid.every(row=>row.policy?.modelLoads?.length) :
            valid.some(row=>row.policy?.searched>0||specialist&&Object.keys(row.policy?.plans||{}).some(key=>key.startsWith('start:')));
        return {seat,planned:perSeat,resolved:valid.length,productive:evidence.length,minimumProductive:min,
            searched:valid.reduce((s,row)=>s+(row.policy?.searched||0),0),
            missing:group.filter(row=>!settled(row)).map(row=>({seed:row.seed,error:row.error||row.cap||'no-result'})),
            passed:valid.length===perSeat&&evidence.length>=min&&support};
    });
    return {passed:bySeat.every(seat=>seat.passed),bySeat};
}

function metric(rows,seat){
    const selected=rows.filter(row=>seat===undefined||row.seat===seat);
    const n=selected.length, complete=selected.filter(settled), wins=complete.filter(row=>row.winner===row.seat).length;
    const draws=complete.filter(row=>row.winner===2).length;
    const losses=complete.length-wins-draws;
    if(!n)return {n,wins,losses,draws,unresolved:0};
    const p=wins/n,z=1.95996398454, denom=1+z*z/n, center=(p+z*z/(2*n))/denom;
    const half=z*Math.sqrt(p*(1-p)/n+z*z/(4*n*n))/denom;
    return {n,wins,losses,draws,unresolved:n-complete.length,r:100*p,
        ci:seat===undefined?clusterInterval(selected):[100*Math.max(0,center-half),100*Math.min(1,center+half)]};
}

function clusterInterval(rows){
    const bySeed=new Map();
    for(const row of rows){
        bySeed.set(row.seed,(bySeed.get(row.seed)||0)+Number(settled(row)&&row.winner===row.seat));
    }
    const counters=[...bySeed.values()];
    const draws=[];
    let seed=123489;
    for(let i=0;i<5000;i++){
        let wins=0;
        for(let j=0;j<counters.length;j++){
            seed=(Math.imul(seed,1664525)+1013904223)>>>0;
            wins+=counters[Math.floor(seed/2**32*counters.length)];
        }
        draws.push(100*wins/rows.length);
    }
    draws.sort((a,b)=>a-b);
    return [draws[125],draws[4874]];
}

function writeReport(dir,info,summary){
    const rows=summary.results;
    const text=['# YDK 自动对拍报告','',`- 牌表 ${info.file}`,
        '- 对手 发布版亚马逊 rescue-mirror-embedded','- 模式 BO1，无换备',
        `- 己方策略 ${summary.policy||'尚未选定'}`,''];
    if(summary.status==='qualified'){
        if(summary.fixed)text.push(`- 构筑专项固定回归 ${summary.fixed.passed}/${summary.fixed.total}`,'');
        const gate=summary.validations.find(check=>check.id===summary.policy);
        if(gate?.paired){
            const a=gate.paired;
            text.push(`- 配对验收 ${a.applied}/${a.paired} 局实际应用学习修正，${a.becameWin} 局改为胜利，${a.lostWin} 局丢失原胜局`,'');
        }
        text.push('| 位置 | 胜 | 负 | 平 | 未决或异常 | 胜率 | 95% 区间 |','|---|---:|---:|---:|---:|---:|---:|');
        for(const [index,row] of rows.entries()){
            text.push(`| ${['先攻','后攻','合计'][index]} | ${row.wins}/${row.n} | ${row.losses} | ${row.draws} | ${row.unresolved} | ${row.r.toFixed(1)}% | ${row.ci.map(x=>x.toFixed(1)+'%').join('–')} |`);
        }
        text.push('','先后攻单组使用 Wilson 区间，合计按牌序种子做配对自举。',
            '结果对应已验收的出牌策略与固定发布对手。');
    }else{
        text.push('策略验收未通过，正式胜率表未生成。','',summary.reason||'详见 validation.json。');
    }
    fs.writeFileSync(path.join(dir,'report.md'),text.join('\n')+'\n');
}

async function evaluate(engine,serial,make,dir,name,rules=[]){
    save(dir,name+'.inputs.json',serial);
    const rows=[];
    const dst=path.join(dir,name+'.jsonl');
    process.stderr.write(name+': '+serial.length+' pairs\n');
    for(const item of serial)for(const seat of seats){
        async function run(){
            const hooks=rules.length?withRules(rules):undefined;
            const result=await play(engine,item,seat,make(item,seat),60,hooks);
            return hooks?{...result,learnedActions:hooks.hits}:result;
        }
        let row=await run();
        if((row.error||row.cap)&&!row.policy?.native){
            const retry=await run();
            if(settled(retry))row={...retry,retryFrom:row.error||row.cap};
        }
        rows.push(row);
        fs.appendFileSync(dst,JSON.stringify(row)+'\n');
        if(rows.length%50===0)process.stderr.write(name+': '+rows.length+'/'+(2*serial.length)+' complete\n');
    }
    return rows;
}

async function main(){
    const {values,positionals}=parseArgs({allowPositionals:true,options:{
        output:{type:'string'},fixture:{type:'string'},amazon:{type:'string'},'amazon-deck':{type:'string'},twins:{type:'string'},
        cdb:{type:'string',multiple:true},scripts:{type:'string',multiple:true},
        count:{type:'string',default:'100'},train:{type:'string',default:'4'},
        validation:{type:'string',default:'8'},seed:{type:'string',default:'20261204'},
        'repair-cases':{type:'string',default:'4'},'repair-branches':{type:'string',default:'3'},
    }});
    assert(positionals.length===1,'Usage: node run.cjs /absolute/path/to/deck.ydk');
    const file=path.resolve(positionals[0]), own=readDeck(file);
    const range=(key,min,max)=>{
        const n=Number(values[key]);
        assert(Number.isInteger(n)&&n>=min&&n<=max,'Invalid --'+key);
        return n;
    };
    const count=range('count',1,1000),train=range('train',2,40),audit=range('validation',4,40);
    const seed=range('seed',1,0x0fffffff);
    const cases=range('repair-cases',1,20),branches=range('repair-branches',1,8);
    const dir=path.resolve(values.output||path.join(root,'artifacts',path.basename(file,'.ydk')+'-winrate-'+Date.now()));
    fs.mkdirSync(path.dirname(dir),{recursive:true});
    fs.mkdirSync(dir);
    const info={file,sha256:sha(file),size:{main:own.main.length,extra:own.extra.length,side:own.side.length},
        stages:{seed,train,validation:audit,count,repairCases:cases,repairBranches:branches},format:'BO1'};
    save(dir,'deck.json',info);
    let engine, summary;
    try{
        engine=await boot(own,values);
        save(dir,'runtime.json',engine.resources);
        const native=nativeMatch(own,readDeck);
        const gryphon=gryphonDeck(own);
        const specialist=gryphon||originalDeck(own);
        const Executor=gryphon?GryphonTwins:LightDarkTwins;
        const canonical=native?nativeProvider(values.twins):null;
        let fixed;
        if(specialist){
            const result=await verifyLightDark(engine,own,Executor,gryphon);
            save(dir,'fixed-fixtures.json',result);
            fixed={passed:result.cases.filter(c=>c.passed).length,total:result.cases.length};
            if(!result.passed)throw Error('Light/Dark Twins fixed gates failed: '+result.cases.filter(c=>!c.passed).map(c=>c.id).join(', '));
        }
        if(native)save(dir,'released-twins.json',canonical.files);
        const make=id=>(_item,seat)=>native?
            (duel,decks)=>canonical.make(engine,seat,duel,decks):
            specialist?()=>new Executor(engine,seat,own):automatic(engine,seat,own,profiles[id]);
        let ranking=[];
        if(native)ranking=['released-twins2'];
        else if(specialist)ranking=[gryphon?'light-dark-twins-gryphon-night-first':'light-dark-twins-specialist-v1'];
        else{
            const shared=inputs(own,engine.amazon,seed,train);
            const tested=[];
            for(const id of ['develop','pressure','conserve']){
                const rows=await evaluate(engine,shared,make(id),dir,'train-'+id);
                tested.push({id,valid:rows.filter(settled).length,wins:rows.filter(r=>settled(r)&&r.winner===r.seat).length,
                    productive:rows.filter(r=>settled(r)&&useful(r)).length,life:rows.reduce((sum,row)=>sum+row.score,0)});
            }
            ranking=tested.sort((a,b)=>b.valid-a.valid||b.wins-a.wins||b.productive-a.productive||b.life-a.life).map(x=>x.id);
            save(dir,'training.json',tested);
            ranking.push('deeper');
        }
        const validations=[];
        let selected, selectedRules=[];
        const witnessSeeds=new Set();
        for(const [i,id] of ranking.entries()){
            let candidate;
            if(!native&&!specialist){
                const discovery=inputs(own,engine.amazon,seed+0x800000+i*0x80000,Math.max(train,cases+1));
                process.stderr.write('repair-'+id+': paired loss replays\n');
                candidate=await repair(engine,own,profiles[id],discovery,cases,branches);
                for(const w of candidate.witnesses)witnessSeeds.add(w.input.id);
                save(dir,'repair-'+id+'.json',{...candidate,witnesses:candidate.witnesses.map(w=>({id:w.id,seed:w.input.id,expected:w.expected}))});
            }
            const games=inputs(own,engine.amazon,seed+0x1000000+i*0x100000,audit+1)
                .filter(item=>!witnessSeeds.has(item.id)).slice(0,audit);
            const rows=await evaluate(engine,games,make(id),dir,'validation-'+id);
            let check=qualification(rows,audit,native,specialist);
            if(candidate){
                const rules=candidate.rules;
                if(rules.length){
                    const edited=await evaluate(engine,games,make(id),dir,'validation-repaired-'+id,rules);
                    const quality=qualification(edited,audit,false);
                    let paired=pairedGate(rows,edited);
                    let targeted;
                    if(!paired.applied){
                        const candidates=targetedInputs((s,n)=>inputs(own,engine.amazon,s,n),rules,
                            seed+0x2500000+i*0x100000,audit,witnessSeeds);
                        if(candidates.length){
                            const control=await evaluate(engine,candidates,make(id),dir,'validation-targeted-base-'+id);
                            const corrected=await evaluate(engine,candidates,make(id),dir,'validation-targeted-repaired-'+id,rules);
                            targeted=pairedGate(control,corrected);
                            paired=pairedGate([...rows,...control],[...edited,...corrected]);
                        }
                    }
                    const regressionResult=await regression(engine,own,profiles[id],candidate.witnesses,rules);
                    check={...quality,paired,targeted,regression:regressionResult,
                        passed:quality.passed&&paired.passed&&regressionResult.passed};
                    if(check.passed)selectedRules=rules;
                }else{
                    check.regression=await regression(engine,own,profiles[id],candidate.witnesses,[]);
                    check.passed&&=check.regression.passed;
                }
            }
            validations.push({id,...check});
            save(dir,'validation.json',validations);
            if(check.passed){selected=id;break;}
        }
        if(!selected)summary={status:'unqualified',reason:'独立样本中的策略结算、配对复验或固定回归未通过。',validations};
        else{
            const sources=['policy.cjs','duel.cjs','runtime.cjs','native.cjs','learning.cjs','run.cjs'];
            if(specialist)sources.push('specialists/light-dark-twins.cjs','specialists/light-dark-fixtures.cjs');
            if(gryphon)sources.push('specialists/gryphon-twins.cjs');
            save(dir,'policy.json',{id:selected,deckSha256:info.sha256,
                config:specialist?profiles.pressure:profiles[selected]||canonical.files,
                rules:selectedRules,sources:sources.map(file=>({file,sha256:sha(path.join(__dirname,file))}))});
            const heldOut=inputs(own,engine.amazon,seed+0x6000000,count+witnessSeeds.size)
                .filter(item=>!witnessSeeds.has(item.id)).slice(0,count);
            const rows=await evaluate(engine,heldOut,make(selected),dir,'bo1',selectedRules);
            const results=[metric(rows,0),metric(rows,1),metric(rows)];
            if(results[2].unresolved) summary={status:'incomplete',policy:selected,
                reason:'正式样本有技术失败或未决局，结果保留在 summary.json。',results,validations};
            else summary={status:'qualified',policy:selected,developedRules:selectedRules.length,results,validations,fixed};
        }
    }catch(error){
        summary={status:'blocked',reason:error.message};
    }finally{
        if(engine)save(dir,'scripts.json',Object.fromEntries(engine.scriptDigests));
        engine?.release.close();
        engine?.core.finalize();
    }
    save(dir,'summary.json',summary);
    writeReport(dir,info,summary);
    console.log(JSON.stringify({output:dir,...summary}));
    if(summary.status!=='qualified')process.exitCode=2;
}

main().catch(error=>{console.error(error);process.exitCode=1;});
