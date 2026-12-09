'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
const coreApi=require('koishipro-core.js');
const {startRelease}=require('../../amazoness/released-seat.cjs');
const root=path.resolve(__dirname,'../../..');
const sha=file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const identify=file=>({file,sha256:sha(file)});

function ydk(file) {
    const deck = { main: [], extra: [], side: [] };
    let section;
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
        if (line === '#main' || line === '#extra') section = line.slice(1);
        if (line === '!side') section = 'side';
        if (section && /^\d+$/.test(line)) deck[section].push(Number(line));
    }
    assert(deck.main.length>=40&&deck.main.length<=60&&deck.extra.length<=15&&deck.side.length<=15, 'Invalid YDK section sizes');
    return deck;
}

async function boot(own, opts) {
    const sources = opts.fixture || process.env.YGO_EVAL_FIXTURE ||
        (fs.existsSync('/tmp/raven-seat-audit-path') && fs.readFileSync('/tmp/raven-seat-audit-path','utf8').trim());
    assert(sources,'Configure the local released-seat and card fixture with YGO_EVAL_FIXTURE');
    const runtime=opts.amazon||process.env.YGO_EVAL_AMAZON||path.join(sources,'release-fast');
    const amazonFile=opts['amazon-deck']?path.resolve(opts['amazon-deck']):path.join(runtime,'Decks/AI_Amazoness.ydk');
    const amazon=ydk(amazonFile);
    const sql = await require('sql.js')();
    const cdbs = [...new Set([
        ...(opts.cdb || []),
        process.env.YGO_CUSTOM_CDB,
        path.join(sources,'cards/locales/en-US/cards.cdb'),
        path.join(runtime,'cards.cdb'),
    ].filter(Boolean).map(file=>path.resolve(file)))].filter(file=>fs.existsSync(file));
    assert((opts.cdb||[]).every(file=>fs.existsSync(file)),'Missing configured card database');
    const readers = cdbs.map(file => coreApi.createSqljsCardReader(sql, fs.readFileSync(file)));
    const allCodes = [...new Set([own,amazon].flatMap(deck => [...deck.main, ...deck.extra]))];
    const cardReader = code => readers.map(r => r.apply(code)).find(Boolean);
    const missing = allCodes.filter(code => !cardReader(code));
    if (missing.length) throw Error('Missing CDB entries: ' + missing.join(', '));
    const previews = {101307006:44618916,101307007:70612015,101307008:17101624,101307032:90139089,
        101307050:22011594,101307053:21899906,101307054:57283005,101307074:5059914};
    const aliases = {14558128:14558127, 10045474:10045474, ...previews};
    const cache = new Map(), scriptDigests = new Map();
    const locate = (request) => {
        if (cache.has(request)) return cache.get(request);
        const relative = request.replace(/^\.?\/?script\//, '');
        const code = Number(/^c(\d+)\.lua$/.exec(relative)?.[1]);
        const external = path.join(sources, 'scripts', relative);
        const custom = root + '/ygo-ypk/examples/twins/script/' + relative;
        const alternate = path.join(sources, 'scripts', 'c'+(aliases[code] || cardReader(code)?.alias)+'.lua');
        const file = [...(opts.scripts||[]).map(directory=>path.resolve(directory,relative)),custom, external, alternate].find(f => f && fs.existsSync(f));
        let source = file ? fs.readFileSync(file) : null;
        if (source && previews[code] && file === alternate) {
            let rewritten = source.toString();
            for (const [old, recent] of Object.entries(previews)) rewritten = rewritten.replaceAll(String(recent), old);
            source = Buffer.from(rewritten);
        }
        if (source && code===57312333) {
            const text=source.toString(), needle='local tc=g:GetFirst()';
            if (!text.includes(needle)) throw Error('Amazoness Call guard source changed');
            source=Buffer.from(text.replace(needle,needle+'\n\tif not tc then return end'));
        }
        if(file)scriptDigests.set(relative,{file,sha256:createHash('sha256').update(source).digest('hex')});
        cache.set(request, source);
        return source;
    };
    const absent=allCodes.filter(id=>cardReader(id).type!==17&&!locate('c'+id+'.lua'));
    if(absent.length) throw Error('Missing Lua: '+absent.join(', '));
    const core = await coreApi.createOcgcoreWrapper();
    core.setCardReader(cardReader).setScriptReader(locate);
    const library=process.env.YGO_RELEASE_LIBRARY||runtime;
    const model=process.env.YGO_RELEASE_MODEL||path.join(runtime,'model');
    const files=[path.join(runtime,'AmazonessSeat.exe'),path.join(runtime,'WindBot.exe'),
        ...['overlay.dat','overlay.idx','overlay.js','overlay.json'].map(name=>path.join(model,name)),
        ...[path.join(runtime,'Models/Amazoness.turn-ranker.json'),path.join(runtime,'cards.cdb')].filter(file=>fs.existsSync(file))];
    assert(files.every(file=>fs.existsSync(file)),'Missing released Amazoness runtime');
    assert.equal(sha(path.join(runtime,'Decks/AI_Amazoness.ydk')),sha(amazonFile),'Released Amazoness YDK mismatch');
    let release;
    try { release=await startRelease(runtime,model,library); }
    catch(error){core.finalize();throw error;}
    return {core, cardReader, scriptReader:locate, scriptDigests, amazon, release,
        resources:{cdbs:cdbs.map(identify),amazon:{policy:'rescue-mirror-embedded',
            deck:identify(amazonFile),runtime:files.map(identify)}}};
}

function shuffled(cards,seed) {
    const copy=cards.slice();
    for(let i=copy.length-1;i>0;i--){
        seed=(Math.imul(seed,1664525)+1013904223)>>>0;
        const j=Math.floor(seed/2**32*(i+1));
        [copy[i],copy[j]]=[copy[j],copy[i]];
    }
    return copy;
}

function inputs(own,amazon,seed,count) {
    return Array.from({length:count},(_,i)=>{
        const id=(seed+i*823)>>>0;
        return {id,own:{main:shuffled(own.main,id),extra:own.extra},
            amazon:{main:shuffled(amazon.main,id^0x97448612),extra:amazon.extra}};
    });
}

function openDuel(core,decks,seed,setup={}){
    const duel=core.createDuelV2([seed,0,0,0,0,0,0,0]);
    duel.loadRegistry({duel_mode:'single',start_lp:'8000',start_hand:'5',draw_count:'1'});
    for(const file of ['patches/entry.lua','constant.lua','utility.lua','procedure.lua'])
        duel.preloadScript('./script/'+file);
    decks.forEach((deck,player)=>{
        duel.setPlayerInfo({player,lp:setup.lp?.[player]??8000,startHand:5,drawCount:1});
        for(const [location,group] of [[1,deck.main],[64,deck.extra]])
            for(const code of [...group].reverse()) duel.newCard({code,player,owner:player,location,sequence:0,position:8});
    });
    for(const card of setup.field??[])duel.newCard({...card,owner:card.player});
    duel.startDuel((5<<16)|coreApi.OcgcoreDuelOptionFlag.PseudoShuffle);
    return duel;
}

module.exports={root,sha,readDeck:ydk,boot,inputs,openDuel};
