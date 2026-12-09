'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const P=require('ygopro-msg-encode');
const {openWindBot}=require('../../tests/replay-windbot-seat.cjs');
const {nameOf}=require('../../tests/engine-search-protocol.cjs');
const {root,sha}=require('./runtime.cjs');

const expected={
    'WindBot.exe':'3b7aaf954ff0970396e807ef45b3d36419b291cd747e91f1b8d331c0b1cede49',
    'bundle/catalog.json':'00b9077d7df31ec91951d9ca2f343456907d3e9660a0b99c28dcdd0ae77a9635',
    'bundle/live-hook.cjs':'ce41c6725f8de49a9bc09070345b52af19c6fe050500dfbe2b84f79ab104fac8',
    'Models/Twins2.turn-ranker.json':'63d54235b94e1bcbe99bd98693a7e0e6a45da54b9ec7e5a7b8e9d6d636b6411a',
};
let logForGame;

function nativeMatch(own,readDeck){
    const canonical=readDeck(path.join(root,'ygo-windbot/Decks/AI_Twins2.ydk'));
    return own.main.slice().sort().join(',')===canonical.main.slice().sort().join(',')&&
        own.extra.slice().sort().join(',')===canonical.extra.slice().sort().join(',');
}

function nativeProvider(config){
    const runtime=config||process.env.YGO_EVAL_TWINS_RUNTIME||'/tmp/ygo-twins-full-runtime';
    assert(fs.existsSync(path.join(runtime,'WindBot.exe')),
        'Configure the released Twins2 runtime with --twins or YGO_EVAL_TWINS_RUNTIME');
    const files=Object.entries(expected).map(([file,digest])=>{
        file=path.join(runtime,file);
        assert.equal(sha(file),digest,'Unexpected released Twins2 asset '+file);
        return {file,sha256:digest};
    });
    process.env.TWINS_PLAN_TRACE='1';
    process.env.TWINS2_STAGE=path.join(runtime,'bundle/stage');
    process.env.TWINS2_FIXTURE=path.join(runtime,'fixture');
    const {Room}=require(path.join(process.env.TWINS2_FIXTURE,'dist/src/room/room.js'));
    const prior=console.log;
    console.log=(line,...rest)=>{
        if(typeof line==='string'&&line.startsWith('{"twins2Route":')){logForGame?.push(JSON.parse(line));return;}
        prior(line,...rest);
    };
    require(path.join(runtime,'bundle/live-hook.cjs'));
    return {files, make:async (engine,seat,duel,decks)=>{
        const metrics={native:true,modelLoads:[],routeSteps:0,searchLogs:0};
        const events=[];
        logForGame=events;
        const room=new Room(seat,engine.cardReader,duel);
        const native=await openWindBot(path.join(runtime,'WindBot.exe'),{decks,lp:[8000,8000],field:[],responseTimeoutMs:30000},chunk=>{
            for(const line of chunk.split(/\r?\n/)){
                if(line.includes('ranker loaded'))metrics.modelLoads.push(line);
                if(line.includes('TwinsPlan search-ms'))metrics.searchLogs++;
            }
        },seat,'Twins2');
        return {metrics,async observe(raw){await room.routeGameMsg(raw);native.onMessage(raw);},
            async choose(_,msg,state,raw){
                if(nameOf(msg)==='SelectChain'&&!msg.chains.length)return {key:'pass',response:msg.prepareResponse()};
                await room.routeGameMsg(raw);
                for(const p of [0,1])for(const location of [4,8,...(p===seat?[2,16,64]:[])]){
                    const cards=duel.queryFieldCard({player:p,location,queryFlag:0xfbdfff,useCache:0}).cards
                        .map(c=>p===seat||c.empty||c.position&5?c:{empty:false,position:c.position,code:0});
                    native.onMessage(new P.YGOProMsgUpdateData().fromPartial({player:p,location,cards}));
                }
                const proposed=await native.choose(raw);
                room.lastResponseRequestMsg=raw;
                room.acceptResponse=true;
                room.responsePlayer=room.client;
                const response=await room.onResponse(room.client,new P.YGOProCtosResponse().fromPartial({response:proposed}));
                room.lastDuelRecord.responses.push(response);
                room.acceptResponse=false;
                if(events.some(e=>e.twins2Route==='fallback-error'))throw Error('Released Twins2 route hook failed');
                metrics.routeSteps=events.filter(e=>e.twins2Route==='step').length;
                return {key:'native-'+Buffer.from(response).toString('hex'),response};
            },
            close(){native.close();logForGame=null;}};
    }};
}

module.exports={nativeMatch,nativeProvider};
