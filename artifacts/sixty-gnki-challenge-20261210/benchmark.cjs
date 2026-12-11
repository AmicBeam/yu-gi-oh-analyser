const fs=require('node:fs'), path=require('node:path');
const coreApi=require('koishipro-core.js'), P=require('ygopro-msg-encode');
const db=process.env.YGO_CDB;
if (!db || !process.env.YGO_SCRIPTS) throw Error('Set YGO_CDB and YGO_SCRIPTS before running the benchmark');
const root=path.resolve(__dirname,'../..');
const {optionsFor}=require(root+'/skills/ygo-deck-analyze/scripts/search-hand.cjs');
const {nameOf}=require(root+'/ygo-windbot/tests/engine-search-protocol.cjs');
const {applyPackages,crossMatch,handDraws}=require('./package-policy.cjs');
const {createHash}=require('node:crypto');
function rankedWitness(msg, witness) {
    const name = nameOf(msg);
    if (!['SelectSum', 'SelectCard'].includes(name)) return witness;
    const bytes = Buffer.from(witness, 'base64');
    if (!bytes.length || bytes[0] === 255) return witness;
    const mandatory = name === 'SelectSum' ? msg.mustSelectCards.length : 0;
    const optional = bytes[0] - mandatory;
    if (optional < 0) return witness;
    if (bytes.length === optional + 1 || bytes.length === bytes[0] + 1) {
        const selected = [...bytes.slice(bytes.length - optional)].sort((a, b) => a - b);
        return Buffer.from([bytes[0], ...Array(mandatory).fill(0), ...selected]).toString('base64');
    }
    return witness;
}
const {AmazonessPolicy}=require(root+'/ygo-windbot/amazoness/live-policy.cjs');
const I=P.IdleCmdType,B=P.BattleCmdType;
const ydk=file=>{
 const deck={main:[],extra:[],side:[]}; let part='main';
 for(const line of fs.readFileSync(file,'utf8').split(/\r?\n/)){
  if(line==='#extra')part='extra'; if(line==='!side')part='side';
  if(/^\d+$/.test(line))deck[part].push(Number(line));
 }
 return deck;
};
const baselineFile=path.join(__dirname,'baseline.ydk');
const raven=ydk(process.env.YGO_DECK ?? baselineFile);
const amazon=ydk(process.env.YGO_AMAZON_DECK ?? root+'/ygo-windbot/Decks/AI_Amazoness.ydk');
const IDS={forest:19954877,fire:43596329,deceit:66328392,flower:94845588,mu:73391962,wanted:80845034,
 witch:72270339,whisper:62173132,destroyer:59400890,souls:97631303,silvia:46396218,
 rabbit:1528054,trick:24440742,pharaoh:88570003,griph:97462632,mind:24749710,skull:24088928,
 ritual:33599853,bls:70405001,mag:44001993,selene:45819647,access:86066372};
const ASH={tama:31439641,miku:38114652,aka:38331244,yoa:1710647,yoami:21299968,king:43419178,
 sus:17020474,gate:2906939,domain:37839434,web:64455720,howl:91444835};
const traps=new Set([ASH.domain,ASH.web,ASH.howl]);
const ASH_ID=new Set(Object.values(ASH));
const DTW=40235813, ROB=65118318, FTV=30271097, ROTATE=73468603, POWER=71599345,
 IMPULSE=40366667, BLACK=98684220, BANDIT=24203749, ORIGINAL=89023486,
 WINTER=31321471, DIABELLZE=63928793, EXCEED=17242022, RITUAL_RECORDS=24461358;
const THRUST=35269904, TALENT=25311006;
const SHATTER=77456448;
const DEBUG=process.env.DEBUG;
const runMode=process.argv[2];
const releaseRun=['release-paired','release-mirror','release-rules'].includes(runMode);
const duelBetweenBuilds=runMode==='direct';
const fixed=runMode==='fixed';
const enemyRun=releaseRun||['match','paired','mirror'].includes(runMode);
const releaseRulesControl=runMode==='release-rules';
const mirrorRun=['mirror','release-mirror'].includes(runMode);
const mirrorHandtraps=new Set([14558128,73642296,59438930,23434539,94145021,97268402,
  10045474,97045737,27204311,65302903]);
const mirrorCallStarter=mirrorRun&&process.env.YGO_MIRROR_CALL_STARTER==='1';
const mirrorOpeningAudit=mirrorRun&&process.env.YGO_MIRROR_OPENING_AUDIT==='1';
const mirrorNoTurnOneHandtraps=mirrorRun&&process.env.YGO_MIRROR_NO_TURN1_HANDTRAPS==='1';
const auditVariant=process.env.YGO_SCREENSHOT_AUDIT;
const auditAkasuna=['akasuna','both'].includes(auditVariant);
const auditBandit=auditVariant==='bandit-open';
const auditDecisions=!!auditVariant;
const powerTactics=process.env.YGO_POWER_TACTICS==='1';
const powerAudit=powerTactics||process.env.YGO_POWER_AUDIT==='1';
const monsterDisruptions=new Set([101307032,84815190,70522875,23965033,65424481,101307050]);
const akasunaFlipOffset=auditAkasuna?1:0;
const legacyPolicy=process.env.YGO_SCREENSHOT_LEGACY==='1';
const effectChecks=['effects','artmage-effects'].includes(process.argv[2]);
const artmageCheck=['artmage','artmage-effects'].includes(process.argv[2]);
const atk=(cardReader,c)=>c.attack??cardReader(c.code)?.attack??0;
const H=P.OcgcoreScriptConstants;
async function boot(){
 const sql=await require('sql.js')();
 const preview=process.env.YGO_PREVIEW_CDB;
 const currentReader=coreApi.createSqljsCardReader(sql,fs.readFileSync(db));
 const previewReader=preview?coreApi.createSqljsCardReader(sql,fs.readFileSync(preview)):null;
 const overlayPaths=(process.env.YGO_OVERLAY_CDBS||'').split(path.delimiter).filter(Boolean);
 const overlayReaders=overlayPaths.map(file=>coreApi.createSqljsCardReader(sql,fs.readFileSync(file)));
 const reader=code=>currentReader.apply(code)??overlayReaders.map(resolve=>resolve.apply(code)).find(Boolean)??previewReader?.apply(code);
 const aliases={101307006:44618916,101307007:70612015,101307008:17101624,101307032:90139089,
  101307050:22011594,101307053:21899906,101307054:57283005,101307074:5059914};
 const previewDirectory=process.env.YGO_PREVIEW_SCRIPTS;
 const mirror=process.env.YGO_AMAZON_MIRROR_SCRIPT;
 const augusta=process.env.YGO_AMAZON_AUGUSTA_SCRIPT;
 const byPath=new Map();
 const scripts=(request)=>{
  const relative=request.replace(/^\.?\/?script\//,'');
  if(!byPath.has(relative)){
   let file=previewDirectory&&path.join(previewDirectory,relative);
   const code=Number(/^c(\d+)\.lua$/.exec(relative)?.[1]);
   if(!file||!fs.existsSync(file)){
    if(code===101307075&&mirror&&fs.existsSync(mirror))file=mirror;
    else if(code===23965033&&augusta&&fs.existsSync(augusta))file=augusta;
    else {
     const overlay=path.join(root,'ygo-ypk/examples/twins/script',relative);
     file=fs.existsSync(overlay)?overlay:path.join(process.env.YGO_SCRIPTS,aliases[code]?'c'+aliases[code]+'.lua':relative);
    }
   }
   let source=fs.existsSync(file)?fs.readFileSync(file):null;
   if(source&&aliases[code]&&path.basename(file)!==relative){
    for(const [preview,official] of Object.entries(aliases))
     source=Buffer.from(source.toString().replaceAll(String(official),preview));
   }
   if(code===57312333&&source){
    const text=source.toString();
    const find='local tc=g:GetFirst()';
    if(!text.includes(find))throw Error('Amazoness Call empty-target guard needs review');
    source=Buffer.from(text.replace(find,find+'\n\tif not tc then return end'));
   }
   byPath.set(relative,source);
  }
  return byPath.get(relative);
 };
 const core=await coreApi.createOcgcoreWrapper();
 core.setCardReader(reader).setScriptReader(scripts);
 return {core,cardReader:reader,scripts};
}
// The existing 艮鬼 decisions also serve as a seat-local policy in direct matches.
function createSpecialist({seat,duel,cardReader,all,active,sees,lp,route,refined,deck}){
 const trace=[],draws=[],auditEvents=[];
 const packages=applyPackages({seat,all,active,own:(...args)=>own(...args),cardReader,I,deck});
 const ownSets=()=>all(seat,8).some(c=>!c.empty&&c.position&10);
 const own=(code,location=4)=>active(seat,location).some(c=>c.code===code);
 let turn=0,turnPlayer,firstPlayer,openingBoard,phase,hint,solving,chosenAction,pending=null,seen=new Map(),
     chain=new Map(),summons=[0,0],usedAttributes=new Map(),settledAttributes=new Set(),powerMode=0,madeMu=false,responded=new Set();
 const ashtraBouncers=[ASH.miku,ASH.aka,ASH.yoa];
 const usedAshtraBounces=new Set();
 const recoveredThrustCards=new Set();
 let thrustSet=null, opponentMainMonsterEffect=false, draining=false;
 const invalidLinks=new Set();
 const canBounceThrust=()=>ashtraBouncers.some(code=>own(code,2)&&!usedAshtraBounces.has(code))&&
  all(seat,4).slice(0,5).some(c=>c.empty||!c.position);
 const ashtraReturn=()=>!solving&&pending?.type===I.SPSUMMON&&pending.location===2&&ashtraBouncers.includes(pending.code);
 const visibleEnemy=location=>all(1-seat,location).filter(c=>!c.empty && c.position).map(c=>
   c.position&5?c:{position:c.position,code:0,defense:1600,attack:0});
 const useful=(code)=>((duelBetweenBuilds||fixed)&&crossMatch.has(code))||[101307007,101307006,101307074,101307054,101307053,101307008,101307032,23965033,50486289,84539520,57312333,
   59400890,72270339,94845588,66328392,19954877,43596329,24088928,14558128,23434539,97045737].includes(code);

 const faceupEnemies=()=>visibleEnemy(4).filter(c=>c.position&5);
 const stallBoard=()=>active(seat,4).some(c=>[IDS.bls,IDS.silvia,ASH.king,ASH.yoami,DIABELLZE,BANDIT,90673288].includes(c.code));
 const defensiveCards=[10045474,FTV,IMPULSE,ASH.domain,ASH.web,ROB,98338152,53329234,83326048,17751597];
 const setGuard=()=>active(seat,8).some(c=>defensiveCards.includes(c.code));
 const opponentExtraDraws=()=>opponentDraws.filter(drawTurn=>drawTurn===turn).length;
 const opponentDraws=[];

 const swordReady=()=>own(IDS.ritual,2)||own(IDS.ritual,16);
 const swordTargets=()=>swordReady()?faceupEnemies().filter(c=>!(c.status&H.STATUS_DISABLED)): [];
 const swordSpells=()=>visibleEnemy(8).filter(c=>c.position&5 && cardReader(c.code)?.type&2);
 const swordThreat=c=>monsterDisruptions.has(c.code)||useful(c.code);
 const hasEnemyMonster=()=>visibleEnemy(4).length>0;
 const talentThreat=c=>monsterDisruptions.has(c.code)&&!(c.status&H.STATUS_DISABLED);
 const talentControlScore=c=>(talentThreat(c)?500:useful(c.code)?70:0)+atk(cardReader,c)/12;
 const thrustScore=code=>{
  const enemy=hasEnemyMonster();
  const hold=own(code,2)||own(code,8);
  if(!enemy&&canBounceThrust()&&!hold){
   if(code===73628505&&!own(IDS.forest,2)&&!own(IDS.forest,8))return 520;
   if(code===TALENT&&opponentMainMonsterEffect)return 505;
   if(code===ORIGINAL&&!own(IDS.fire)&&!own(IDS.fire,2)&&!own(IDS.fire,16))return 480;
   if(code===RITUAL_RECORDS)return 460;
   if(code===94845588&&(own(IDS.deceit,8)||own(IDS.flower,8)))return 440;
  }
  if(!enemy){
   if(code===10045474)return 390;
   if(code===ASH.domain)return hold?240:365;
   if(code===IMPULSE)return !hold?355:250;
   if(code===ASH.web)return 330;
   if(code===ROB)return 300;
   if(code===WINTER)return 280;
   return 100;
  }
  const forest=own(IDS.forest,2)||own(IDS.forest,8);
  if(code===TALENT)return !hold&&faceupEnemies().some(talentThreat)?520:hold?50:320;
  if(code===FTV)return !hold?460:230;
  if(code===73628505)return !forest&&!hold?455:85;
  if(code===ORIGINAL)return !hold&&!own(IDS.fire)&&!own(IDS.fire,2)&&active(seat,8).length?430:150;
  if(code===RITUAL_RECORDS)return hold?120:390;
  if(code===10045474)return hold?140:345;
  if(code===ASH.domain||code===IMPULSE||code===ASH.web)return hold?100:280;
  return 140;
 };
 const canFuseEnemy=()=>faceupEnemies().some((a,i,all)=>all.slice(i+1).some(b=>{
  const left=cardReader(a.code),right=cardReader(b.code);
  return a.code!==b.code&&left?.race&&left.race===right?.race&&left.attribute===right.attribute;
 }));
 const protectionNames={14558128:14558127,23434539:23434538,94145021:94145022,
  10045474:10045474,27204311:27204311};
 const scoreEnemy=c=>c.location===8?180+(c.position&5?10:0):atk(cardReader,c)/12+120;
 const priorities=new Map([
  [ASH.aka,117],[ASH.miku,116],[ASH.yoa,115],[ASH.king,104],[ASH.yoami,105],[ASH.sus,102],
  [65961304,101],[65424481,102],[31114334,100],[78397661,94],[30983281,83],[44508094,75],
  [RITUAL_RECORDS,101],[ASH.gate,67],[BANDIT,102],[BLACK,103],[ROB,91],[FTV,113],[ROTATE,111],[POWER,104],[ORIGINAL,114],[WINTER,109],
  [DIABELLZE,99],[EXCEED,124],
  [73628505,103],[19954877,101],[43596329,100],[66328392,98],[94845588,96],[73391962,113],[80845034,115],[72270339,95],
  [59400890,94],[96729612,84],[12266229,82],[97631303,90],[62173132,77],[42201897,77],[24749710,81],
  [33599853,71],[70405001,73],[44001993,73],[13048472,81],[97462632,70],[1528054,63],[45819647,57],[86066372,60],
  [18144506,140],[12580477,139],[14532163,139],[8267140,136],[35480699,134],[40235813,55],[17242022,83],[88570003,66],
  [41350417,92],[22283204,72],[11110587,130],[81439173,93],[1122030,91],[97556336,93],[17473466,99],[60946049,89],[34541940,92],[24299458,129],[9785661,60],[29301450,55],[65741786,47],[2857636,49],[8264361,43],[93039339,14],
 ]);
 const interruptions=new Set([94145021,14558127,23434538,10045474,42141493,84192580,94145022,97268402,73642296,27204311,
  46396218,24440742,53329234,67457739,88570003,65741786,29301450,4993187]);
 const pick=(pool,score)=>pool.map((card,index)=>({card,index,value:score(card,index)})).sort((a,b)=>b.value-a.value)[0];
 const last=()=>[...chain.values()].at(-1);
 function verdict(msg,n){
  if(n==='SelectIdleCmd'){
   const field=active(seat,4),oppField=visibleEnemy(4),oppBack=all(1-seat,8).filter(c=>!c.empty&&c.position);

   if(msg.canBp && !oppField.length && field.reduce((sum,c)=>sum+(c.position&1?atk(cardReader,c):0),0)>=lp[1-seat])
    return msg.prepareResponse(I.TO_BP);
   if(msg.canBp && own(15693423,2) && !field.length &&
      !all(seat,8).some(c=>!c.empty&&c.position) && oppField.length+oppBack.length>=3)
    return msg.prepareResponse(I.TO_BP);
   const choices=[[I.ACTIVATE,msg.activatableCards],[I.SPSUMMON,msg.spSummonableCards],[I.SUMMON,msg.summonableCards],[I.SSET,msg.ssetableCards],
    ...(!legacyPolicy?[[I.REPOS,msg.reposableCards]]:[])]
    .flatMap(([type,cards])=>cards.map((c,i)=>({c,i,type,weight:0})));
   for(const a of choices){
    const {c,type}=a, code=c.code;
    let w=priorities.get(code)??0;
    if(type===I.SSET&&[IMPULSE,FTV,ROB,...traps,WINTER,10045474].includes(code))
     w=!ownSets()&&(own(ASH.aka,2)||own(ASH.miku,2)||own(ASH.yoa,2)||own(ASH.miku))?155:24;
    else if(type===I.SSET) w=[10045474,24440742,53329234,67457739,24749710,35480699,8267140,48130397,41420027,24299458,65681983].includes(code)?24:0;
    if(type===I.SSET&&code===SHATTER)w=20;
    if(powerTactics&&type===I.SSET&&code===POWER&&turn===1)w=18;
    if(refined&&type===I.SSET&&defensiveCards.includes(code))w=Math.max(w,37);
    if(refined&&type===I.SSET&&code===RITUAL_RECORDS&&draining&&stallBoard())w=0;
    if(!legacyPolicy&&type===I.SSET&&!ownSets()&&
       [ASH.miku,ASH.yoa,ASH.aka].some(card=>own(card,2)))
      w=Math.max(w,code===IDS.wanted||code===IDS.ritual?128:145);
    if(!legacyPolicy&&type===I.REPOS){
      const monster=all(seat,4)[c.sequence];
      const canAttack=msg.canBp&&monster?.position===4&&atk(cardReader,monster)>0;
      w=canAttack&&(!oppField.length||oppField.some(x=>
        atk(cardReader,monster)>(x.position&12?(x.defense??1600):atk(cardReader,x))))?98:0;
    }
    if(type===I.SUMMON&&code===ASH.tama)w=133;
    else if(type===I.SUMMON&&code===BANDIT){
     const followUp=turn===1&&own(IDS.skull,2)&&!field.length;
     if(auditDecisions&&turn===1)
      auditEvents.push({turn,apparentOpponentMonsters:oppField.length,skullInHand:followUp,event:'bandit-legal'});
     w=oppField.length>=2?165:auditBandit&&turn===1&&!field.length?155:0;
     if(refined&&oppField.length===1&&faceupEnemies().some(talentThreat)&&active(seat,2).length>=4)w=156;
    }
    else if(type===I.SUMMON) w=code===97556336?93:code===IDS.fire?87:code===IDS.souls?75:route==='match'?15:0;
    if(refined&&type===I.SUMMON&&interruptions.has(code))w=0;
    if(type===I.SPSUMMON){
     if(thrustSet&&cardReader(thrustSet.code)?.type===2&&c.location===2&&ashtraBouncers.includes(code))w=158;
     if(code===ASH.yoami)w=own(ASH.miku)?127:99;
     if(code===ASH.king)w=oppField.length&&own(ASH.miku)?131:own(ASH.yoami)?118:90;
     if(code===ASH.sus)w=oppField.length?122:83;
     if(code===50277355)w=0;
     if(code===EXCEED)w=oppField.some(x=>x.position&5)||field.some(x=>(x.attack??0)<2000)?126:3;
     if(code===BLACK)w=oppField.length||oppBack.length?126:83;
     if(code===60946049)w=86;
     if(code===IDS.rabbit)w=own(53589300)&&field.length<5?0:route==='otk'||oppField.length?20:64;
     if(code===IDS.selene)w=msg.canBp&&field.length>=(own(53589300)?5:3)?79:0;
     if(code===IDS.access)w=msg.canBp&&own(IDS.selene)?68:0;
     if(code===29301450)w=oppField.length||oppBack.length?61:0;
     if([2857636,8264361,29301450].includes(code)&&own(53589300)&&field.length<5)w=0;
     if([2857636,8264361].includes(code)&&field.reduce((sum,x)=>sum+atk(cardReader,x),0)>=3100)w=0;
     if(code===65741786)w=!own(53589300)&&field.filter(c=>c.code!==IDS.silvia).length>=3?47:0;
     if(code===IDS.destroyer&&!own(IDS.witch)&&(own(IDS.bls)||own(IDS.mag)))w=0;
    }
    if(type===I.ACTIVATE){
     if(!legacyPolicy&&code===ASH.miku&&c.location===4)w=149;
     if(code===ROTATE&&own(IDS.forest,8))w=0;
     if(code===FTV)w=oppField.some(x=>x.position&5)||visibleEnemy(8).some(x=>x.position&5)?152:0;
     if(code===POWER){
      const faceUp=oppField.filter(x=>x.position&5);
      if(!powerTactics)w=faceUp.length&&(usedAttributes.size>=2||!field.length)?130:0;
      else if(turn===1)w=settledAttributes.size>=3?113:0;
      else w=faceUp.length&&(settledAttributes.size>=2||!field.length)?
       (faceUp.some(x=>monsterDisruptions.has(x.code)&&!(x.status&H.STATUS_DISABLED))?150:120):0;
     }
     if(code===WINTER)w=turn>1&&oppField.length+oppBack.length>0?129:0;
     if(code===ASH.aka&&c.desc%16===akasunaFlipOffset)w=oppField.filter(x=>x.position&5).length>=2?123:0;
     if(code===ASH.yoami&&c.desc%16===1)w=oppBack.some(x=>x.position&10)?124:0;
     if(code===BLACK&&c.location===2)w=0;
     if(code===ASH.gate&&c.location===8)w=ownSets()&&!own(ASH.tama,2)&&!own(ASH.tama)?108:0;
     if(code===THRUST)w=hasEnemyMonster()?151:canBounceThrust()?156:42;
     if(code===TALENT)w=faceupEnemies().some(talentThreat)?168:133;
     if(code===SHATTER){
      const targets=swordTargets();
      w=targets.some(swordThreat)?161:swordSpells().length?148:targets.length&&msg.canBp&&field.length?101:0;
     }
     if(traps.has(code))w=0;
     if(code===24299458)w=oppField.some(x=>[101307032,23965033,84815190].includes(x.code))?129:0;
     if([10045474,97268402].includes(code)&&c.location===2&&!oppField.some(x=>x.code===23965033||x.code===101307032))w=0;
     if(code===IDS.flower && c.location===1)w=0;
     if(code===IDS.flower && c.location===2 && c.desc%16===0 && own(IDS.mu))w=36;
     if(code===IDS.flower && c.location===2 && own(IDS.wanted,2) && !own(IDS.mu)&&!own(IDS.silvia)) w=121;
     if(code===IDS.wanted && c.location===2 && (own(IDS.mu)||own(IDS.flower,2)) && own(IDS.forest,8)&&!own(IDS.silvia))w=7;
     if(code===IDS.wanted && c.location===16 && own(IDS.mu)&&!own(IDS.witch)&&!own(IDS.silvia))w=4;
     if(code===IDS.wanted && c.location===16 && own(IDS.witch)&&own(IDS.flower,16)&&!own(IDS.silvia))w=71;
     if(code===IDS.fire && c.location===2 && !own(IDS.forest,8))w=0;
     if(refined&&code===ROB&&c.location===2&&active(seat,16).length===0&&active(1-seat,16).length>0)w=135;
     if(refined&&code===WINTER&&turn===1)w=0;
     if(code===IDS.souls && c.location===4 && !own(IDS.whisper,8) && route!=='match')w=0;
     if(code===IDS.souls&&c.location===4&&own(IDS.whisper,2)&&!own(IDS.whisper,8))w=88;
     if(code===IDS.whisper && route==='first')w=0;
     if(code===97556336 && c.location===16)w=0;
     if(code===60946049 && c.location===4 && !oppBack.length)w=0;
     if(code===34541940&&c.location===4&& !oppField.some(x=>x.position&5))w=0;
     if(code===53329234 && c.location===16 && own(IDS.silvia))w=87;
     if(code===IDS.whisper && !own(IDS.souls) && route!=='match')w=0;
     if(code===IDS.griph && (own(IDS.ritual,2)||own(IDS.bls)||own(IDS.mind,8)))w=0;
     if(code===2263869)w=144;
     if([18144506,8267140].includes(code)&&!oppBack.length)w=0;
     if(code===14532163&&!oppBack.length&&!oppField.length)w=0;
     if(code===12580477&&!oppField.length)w=0;
     if(code===48130397)w=canFuseEnemy()?137:0;
     if(code===41350417&&own(IDS.witch))w=0;
     if(code===DTW)w=oppField.length&&!field.length?148:!own(ROB,2)&&!own(ROB,8)&&!own(ROB,16)?87:0;
     if(code===IDS.griph && !own(IDS.ritual,2) && !own(IDS.bls) && !own(IDS.mind,8))w=106;
     if(code===35480699&&oppField.length<2&&!own(IDS.bls))w=0;
     if(code===IDS.access)w=c.desc%16===0?126:oppBack.length||oppField.length?126:0;
     if(code===IDS.pharaoh)w=c.location===2?66:oppBack.length?125:0;
     if(code===IDS.selene)w=89;
     if(code===24440742)w=0;
     if(code===IDS.mind&&c.location===8&&!own(IDS.bls)&&!own(IDS.ritual,2))w=116;
    }
    const packageWeight=packages.idle(code,type,c.location,msg,draining);
    if(packageWeight!==undefined)w=packageWeight;
    if(refined&&draining&&turn===1&&stallBoard()&&opponentExtraDraws()>=1){
     if(type===I.SPSUMMON||type===I.SUMMON)w=0;
     if(type===I.ACTIVATE&&[IDS.ritual,IDS.flower,ORIGINAL,52340444,IDS.witch].includes(code)&&c.location!==16)w=0;
    }
    if(refined&&draining&&turn===1&&type===I.SPSUMMON&&setGuard()&&opponentExtraDraws()>=2)w=0;
    const key=[type,code,c.location,c.desc].join(':');
    a.weight=w-40*(seen.get(key)??0); a.key=key;
   }
   const best=pick(choices,a=>a.weight);
   if(best?.value>(msg.canBp&&field.some(c=>atk(cardReader,c)>0)?38:3)){
    const {c,type,i,key}=best.card;
    chosenAction=c.code; pending={code:c.code,type,desc:c.desc,location:c.location};
    seen.set(key,(seen.get(key)??0)+1);
    if(powerAudit&&c.code===POWER&&type===I.SSET)auditEvents.push({event:'power-set',turn});
    if(c.code===POWER&&type===I.ACTIVATE)powerMode=powerTactics&&turn===1?3:2;
    return msg.prepareResponse(type,P.IndexResponse(i));
   }
   return msg.canBp?msg.prepareResponse(I.TO_BP):msg.canEp?msg.prepareResponse(I.TO_EP):msg.defaultResponse();
  }
  if(n==='SelectChain'){
   const enemy=last()?.player!==seat;
   const option=pick(msg.chains,c=>{
    if(c.forced)return 1000;
    const packageWeight=packages.chain(c,last(),enemy,turnPlayer!==seat,draining);
    if(packageWeight!==undefined)return packageWeight;
    if(c.code===SHATTER){
     if(c.location!==8&&c.location!==2)return 170;
     const source=last();
     const targets=swordTargets();
     if(enemy&&source?.location===4&&targets.some(x=>x.code===source.code&&swordThreat(x)))return 187;
     if(enemy&&source?.location===8&&swordSpells().some(x=>x.code===source.code&&(cardReader(x.code)?.type&0xa0000)))
      return 181;
     return 0;
    }
    if(powerTactics&&c.code===POWER)return turnPlayer!==seat&&c.location===8&&settledAttributes.size>=2&&
        !chain.size&&faceupEnemies().some(x=>monsterDisruptions.has(x.code)&&!(x.status&H.STATUS_DISABLED))?190:0;
    if(c.code===IMPULSE)return enemy&&useful(last()?.code)&&(c.location!==2||![ASH.king,ASH.yoa,IDS.bls].some(id=>own(id)))?178:0;
    if(c.code===94145021)return enemy&&(chain.size||refined&&turnPlayer!==seat)?114:0;
    if(c.code===BANDIT)return enemy&&last()?.location!==4?220:0;
    if(c.code===FTV)return turnPlayer!==seat&&faceupEnemies().some(x=>useful(x.code))?169:0;
    if(refined&&c.code===ASH.aka&&c.desc%16===1&&turnPlayer!==seat&&enemy&&last()?.location===4&&
       visibleEnemy(4).filter(card=>card.position&5&&useful(card.code)).length>=1&&faceupEnemies().some(card=>card.code===last()?.code))
     return 210;
    if(c.code===ASH.aka&&c.desc%16===akasunaFlipOffset)
     return turnPlayer!==seat&&faceupEnemies().some(x=>useful(x.code))&&
        (faceupEnemies().length>=2||faceupEnemies().some(x=>[23965033,101307032].includes(x.code)))?190:0;
    if(traps.has(c.code)) {
     if(c.location===16)return 0;
     if(c.code===ASH.howl)return enemy&&faceupEnemies().some(x=>useful(x.code))?174:0;
     if(c.code===ASH.domain)return enemy&&last()?.location===8?176:0;
     return turnPlayer!==seat&&faceupEnemies().length>0&&(!own(ASH.king)||!own(ASH.yoami))?130:0;
    }
    if(c.code===WINTER)return turnPlayer!==seat&&visibleEnemy(4).length+visibleEnemy(8).length>=2?164:0;
    if(c.code===ROB)return turnPlayer!==seat&&active(seat,16).some(x=>[ASH.miku,ASH.aka,IDS.fire,IDS.witch].includes(x.code))?146:0;
    if(c.code===DIABELLZE||ASH_ID.has(c.code)||[65961304,17020474,65424481,31114334,78397661,30983281,44508094,87746184].includes(c.code))
     return c.code!==ASH.yoa||c.desc%16!==1||enemy?183:0;
    if(c.code===IDS.wanted && c.location===2 && last()?.code===IDS.flower && last()?.location===8 && last()?.player===seat && own(IDS.forest,8))return 350;
    if(c.code===53329234 && c.location===16 && own(IDS.silvia))return 230;
    if(c.code===IDS.whisper && c.location===16)return 230;
    if(c.code===IDS.whisper&&c.location!==8)return 0;
    if(c.code===IDS.mind&&turnPlayer===seat&&c.desc%16===0&&!own(IDS.bls)&&!own(IDS.ritual,2))return 180;
    if(c.code===65681983)return turnPlayer===seat&&enemy&&protectionNames[last()?.code]&&
      !own(protectionNames[last()?.code],2)?255:0;
    if(c.code===41420027)return enemy&&turnPlayer!==seat&&
      [101307074,101307053,101307054,23965033,101307032,57312333,10443957].includes(last()?.code)?225:0;
    if(c.code===48130397)return turnPlayer!==seat&&canFuseEnemy()?161:0;
    if(c.code===35480699)return turnPlayer!==seat&&(
      faceupEnemies().some(x=>x.code===23965033)||faceupEnemies().length>=3)&&
      !own(IDS.silvia)&&!own(53589300)?150:0;
    if(c.code===8267140)return turnPlayer!==seat&&visibleEnemy(8).some(x=>x.code===101307075)?151:0;
    if(c.code===23002292)return enemy&&last()?.location===8&&
     [101307074,101307054,101307075,10045474,97045737].includes(last()?.code)?215:0;
    if(c.code===24299458)return enemy&&last()?.location===4&&useful(last()?.code)?158:0;
    if(c.code===15693423)return turnPlayer===seat&&(phase===128||phase===256)&&
      visibleEnemy(4).length+visibleEnemy(8).length>=3&&!active(seat,4).length?260:0;
    if(c.code===IDS.trick&&c.location===8) {
     if(turnPlayer===seat)return 0;
     if(effectChecks)return last()?.code===84539520?190:0;
     return visibleEnemy(4).some(x=>x.position&5) &&
       (last()?.location===4&&last()?.player!==seat || visibleEnemy(4).length>=2)?190:0;
    }
    if(c.code===IDS.rabbit&&effectChecks)return 200;
    if(effectChecks&&[23434538,94145022].includes(c.code))return 0;
    if(c.code===IDS.whisper && c.location===8)
     return turnPlayer!==seat&&own(IDS.trick)&&own(82344137,16)&&
      visibleEnemy(4).filter(x=>x.position&5).length>=2?135:0;
    if(c.code===82344137)return c.location===4?185:0;
    if(c.code===17473466)return 160;
    if(c.code===34541940&&c.location===4)
     return turnPlayer!==seat&&faceupEnemies().length&&
      (faceupEnemies().length+visibleEnemy(8).length>=2||useful(last()?.code))?195:0;
    if(c.code===60946049)return turnPlayer!==seat&&visibleEnemy(8).length?176:0;
    if(c.code===53589300)return visibleEnemy(4).length+visibleEnemy(8).length>=2||artmageCheck?180:0;
    if(refined&&c.code===IDS.silvia&&enemy&&last()?.code===27204311)return 270;
    if(c.code===IDS.silvia)
     return enemy&&chain.size&&(effectChecks?last()?.code===55144522:useful(last()?.code))?140:0;
    if(c.code===65741786 && turnPlayer!==seat && enemy && active(1-seat,4).length)return 122;
    if(c.code===29301450 && (c.desc%16===0||enemy&&chain.size))return 125;
    if(c.code===IDS.mag || c.code===IDS.bls || [IDS.skull,IDS.fire,IDS.mu,IDS.witch,IDS.rabbit,IDS.destroyer,IDS.selene,IDS.access,IDS.pharaoh,IDS.trick,IDS.griph,4993187,17242022].includes(c.code)){
     if(c.code===IDS.griph)return enemy&&turnPlayer!==seat?88:0;
     if(c.code===IDS.pharaoh&&c.location===4&&turnPlayer!==seat) return all(1-seat,8).filter(x=>!x.empty&&x.position).length>=2?101:0;
     if(c.code===IDS.witch&&c.location===16&&turnPlayer===seat)return 0;
     return 180;
    }
    if(!interruptions.has(c.code))return 0;
    if([42141493,84192580,23434538].includes(c.code))return turnPlayer!==seat&&summons[1-seat]<3?80:0;
    if(c.code===27204311)return turnPlayer!==seat&&summons[1-seat]>=5?90:0;
    if(c.code===53329234) {
     if(effectChecks)return last()?.code===50486289&&last()?.location===4?105:0;
     return turnPlayer!==seat&&visibleEnemy(4).some(x=>x.position&5)?105:0;
    }
    if(c.code===67457739)return turnPlayer!==seat&&visibleEnemy(4).some(x=>x.position&5)?105:0;
    if(c.code===94145022)return enemy?115:0;
    if([10045474,97268402].includes(c.code))return enemy&&last()?.location===4&&useful(last()?.code)?145:0;
    if(c.code===14558127)return enemy&&(useful(last()?.code)||refined&&handDraws.has(last()?.code))?130:0;
    return enemy&&chain.size?110:0;
   });
   if(option?.value>0){
    chosenAction=option.card.code;
    if(chosenAction===POWER)powerMode=2;
    if(auditDecisions&&option.card.desc===ASH.aka*16+1)
     auditEvents.push({turn,faceupEnemies:faceupEnemies().map(c=>c.code),
       respondingTo:last()?.code,event:'akasuna-flip'});
    return msg.prepareResponse(P.IndexResponse(option.index));
   }
   return msg.prepareResponse();
  }
  if(n==='SelectEffectYn'||n==='SelectYesNo'){
   if(n==='SelectYesNo'&&msg.desc===ASH.tama*16+2)return msg.prepareResponse(false);
   if(n==='SelectYesNo'&&msg.desc===ASH.yoami*16+2)return msg.prepareResponse(!ownSets());
   if(hint===H.HINTMSG_ATTACKTARGET)return msg.prepareResponse(true);
   return msg.prepareResponse(true);
  }
  if(n==='SelectPosition'&&[ASH.aka,ASH.king,ASH.yoami,ASH.sus,BANDIT,BLACK,DIABELLZE,EXCEED].includes(msg.code))
   return msg.prepareResponse(msg.positions&1?1:msg.positions&-msg.positions);
  if(n==='SelectPosition')return msg.prepareResponse(msg.positions&1?1:msg.positions&4?4:msg.positions&-msg.positions);
  if(n==='SelectPlace'||n==='SelectDisField')return msg.prepareResponse(msg.getSelectablePlaces().slice(0,msg.count||1));
  if(n==='SelectBattleCmd'){
   if(msg.activatableCards.length){const c=msg.activatableCards[0];chosenAction=c.code;return msg.prepareResponse(B.ACTIVATE,P.IndexResponse(0));}
   const foes=visibleEnemy(4), us=all(seat,4);
   const best=pick(msg.attackableCards,c=>{
    const power=atk(cardReader,us[c.sequence]??c);
    const packageWeight=packages.battle(c,power,foes);
    if(packageWeight!==undefined)return packageWeight;
    if(!foes.length)return power+[IDS.bls,IDS.access].includes(c.code)*30;
    const gaps=foes.map(o=>power-(o.position&12?(o.defense??1000):atk(cardReader,o)));
    return Math.max(...gaps)+(c.code===IDS.bls?45:0);
   });
   if(best&&(best.value>0||!msg.canM2&&!msg.canEp)){chosenAction=best.card.code;return msg.prepareResponse(B.ATTACK,P.IndexResponse(best.index));}
   return msg.canM2?msg.prepareResponse(B.TO_M2):msg.canEp?msg.prepareResponse(B.TO_EP):msg.defaultResponse();
  }
  function priority(c){
   const a=solving?.code??chosenAction, code=c.code;
   const packageWeight=packages.target(a,c,last(),hint,H);
   if(packageWeight!==undefined)return packageWeight;
   if(ashtraReturn()&&thrustSet&&c.controller===seat&&c.location===8&&c.sequence===thrustSet.sequence&&
      c.code===thrustSet.code&&cardReader(c.code)?.type===2)return 650;
   if(a===THRUST&&c.location===1)return thrustScore(code);
   if(a===TALENT&&c.controller!==seat){
    if(c.location===4){
     const target=all(1-seat,4)[c.sequence];
     return target?.position&5?talentControlScore(target):0;
    }
    if(c.location===2)return [101307007,101307074,57312333,50486289,84539520].includes(code)?300:
      [101307008,101307006,101307054,101307053,94145021,10045474].includes(code)?200:0;
   }
   if(auditBandit&&a===BANDIT&&c.code===IDS.skull&&c.location===2)return 420;
   if(a===EXCEED&&c.location===4)return c.controller!==seat?700:(c.code===ASH.tama||c.code===IDS.fire?300:180-atk(cardReader,c)/30);
   if(a===ASH.tama&&c.location===1)return code===ASH.miku?390:code===ASH.yoa?300:code===ASH.aka?200:50;
   if(refined&&a===ASH.miku&&c.location===1&&code===ASH.tama&&
      !own(ASH.tama,2)&&!own(ASH.tama)&&!ownSets()&&!own(ASH.aka,2))return 450;
   if(a===ASH.miku&&c.location===1)return code===ASH.aka&&!own(ASH.aka,2)?400:code===ASH.tama&&!own(ASH.tama,2)?350:code===ASH.yoa?260:70;
   if(a===2263869&&c.location===64)return code===87746184?420:code===80532587?400:70;
   if(refined&&a===FTV&&c.controller!==seat&&c.location===4){
    const monster=all(1-seat,4)[c.sequence];
    if(monster&&(talentThreat(monster)||last()?.code===monster.code))return 530;
   }
   if(a===FTV&&c.location===64)return code===87746184?400:70;
   if(a===ASH.king&&c.location===1)return code===ASH.howl?400:code===ASH.web?360:code===ASH.domain?320:65;
   if([ASH.yoami,ASH.yoa,ASH.aka,ASH.king].includes(a)&&(c.location===1||c.location===16))
    return code===ASH.howl?395:code===ASH.web?385:code===ASH.domain?375:code===IMPULSE?355:80;
   if(a===ASH.gate&&c.location===1)return code===ASH.tama&&!own(ASH.tama,2)?400:code===ASH.miku?260:code===ASH.aka?240:95;
   if(a===DTW&&c.location===1)return code===ROB?360:80;
   if(a===ROB&&c.location===16)return code===ASH.aka?400:code===ASH.miku?390:code===IDS.witch?375:code===IDS.fire?355:0;
   if(a===ROTATE)return code===IDS.forest?365:95;
   if(a===ORIGINAL)return code===IDS.fire?400:30;
   if(a===IDS.forest&&c.location===1&&code===WINTER)return 280;
   if(a===WINTER&&c.location===64)return code===DIABELLZE?450:code===87746184?390:code===21299968?350:230;
   if(a===WINTER&&c.location===4)return code===IDS.fire?390:code===IDS.mu?350:50;
   if(a===IDS.fire&&c.location===1&&code===ORIGINAL)return own(IDS.witch)?265:150;
   if(a===IDS.witch&&c.location===1&&code===ORIGINAL)return !own(IDS.fire)&&!own(IDS.fire,16)?310:220;
   if(a===97556336)return code===17473466?280:50;
   if(a===17473466)return [60946049,34541940].includes(code)?280:code===97556336?200:60;
   if(a===60946049)return code===1122030?280:70;
   if(a===14965712)return code===46986414?300:code===97462632?270:80;
   if(a===1122030)return code===97556336?270:80;
   if(a===81439173)return code===IDS.skull?290:code===IDS.mag?230:80;
   if(hint===H.HINTMSG_ATTACKTARGET){
    const raw=all(1-seat,4)[c.sequence]??c;
    const target=raw.position&5?raw:{position:raw.position,defense:1600};
    const def=target.position&12?(target.defense??1000):atk(cardReader,target);
    return -def-(target.position&12?200:0);
   }
   if(c.controller!==seat) {
    if(chosenAction===SHATTER){
     const target=all(1-seat,c.location)[c.sequence];
     if(c.location===4&&target?.position&5){
      if(last()?.player!==seat&&last()?.location===4&&last()?.code===target.code)return 580;
      return (swordThreat(target)?400:200)+(target.attack??0)/100;
     }
    }
    if(a===FTV&&c.location===8)return 460;
    if(a===IDS.trick&&c.location===4)return 320;
    if(a===8267140&&c.code===101307075)return 320;
    if(hint===H.HINTMSG_NEGATE&&last()?.code===c.code)return 450;
    return scoreEnemy(c);
   }
   if(powerTactics&&a===POWER){
    if(c.controller!==seat&&c.location===4){
     const monster=all(1-seat,4)[c.sequence];
     if(monster?.position&5){
      if(!(monster.status&H.STATUS_DISABLED)&&monsterDisruptions.has(monster.code))return 500;
      return 200+(monster.attack??0)/100;
     }
    }
    if(c.controller===seat&&c.location===2&&hint===H.HINTMSG_DISCARD)
     return code===IDS.skull?350:code===POWER?275:own(code,2)&&code===42141493?220:65;
   }
   if(a===RITUAL_RECORDS){
    if(code===IDS.ritual)return 400;
    if(code===IDS.griph&&!own(IDS.griph,2)&&!own(IDS.griph,16)&&!own(IDS.mind,8))return 390;
    if(code===BLACK&&[IDS.bls,IDS.mag].some(id=>own(id,2)||own(id,16)))return 380;
    if(code===IDS.bls&&!own(IDS.bls,2)&&!own(IDS.bls))return 360;
    if(code===IDS.mag&&!own(IDS.mag,2)&&!own(IDS.mag))return 340;
    return code===IDS.skull?250:100;
   }
   if(a===IDS.forest || a===73628505)return code===IDS.fire||code===IDS.forest?240:0;
   if(a===IDS.fire)return code===IDS.deceit?250:code===IDS.wanted?230:code===IDS.whisper?180:0;
   if(a===IDS.deceit)return code===IDS.flower?260:code===IDS.fire?235:
      code===IDS.skull?220:code===IDS.souls?40:c.location===2?90:0;
   if(a===IDS.flower){
    if(c.location===2&&code===ORIGINAL)return 200;
    if(c.location===64) {
     const target=madeMu||own(IDS.mu)||own(IDS.mu,16)?
      (route==='otk'||(route==='match'&&turnPlayer===seat&&turn>1&&visibleEnemy(4).length)?9785661:IDS.silvia):IDS.mu;
     return code===target?260:50;
    }
    if(code===IDS.wanted&&c.location===8)return 280;
    if(code===IDS.mu)return 270;
    if(code===IDS.deceit)return 260;
    return code===IDS.whisper?230:90;
   }
   if(a===IDS.mu)return code===IDS.wanted?270:code===42201897?260:code===53329234?200:0;
   if(a===IDS.wanted)return code===IDS.witch?275:code===IDS.deceit?260:code===IDS.whisper?200:0;
   if(a===IDS.witch)return code===82344137?310:code===IDS.forest?280:code===IDS.whisper?275:code===IDS.deceit?230:code===IDS.silvia?-200:4;
   if(a===IDS.destroyer){
    if(turnPlayer!==seat)return code===14965712?290:code===IDS.souls?270:50;
    return code===41350417?(route==='otk'||(route==='match'&&turn>1&&own(9785661))?320:210):
      code===IDS.souls?(own(IDS.souls,2)||own(IDS.souls)?200:270):
      code===22283204?240:code===14965712?165:code===IDS.witch?51:0;
   }
   if(a===41350417)return code===46986414?300:code===IDS.witch?270:
     code===22283204?240:code===IDS.pharaoh?200:code===IDS.souls?150:0;
   if(a===22283204)return code===85899505?270:code===IDS.destroyer?240:0;
   if(a===IDS.souls){
    if(c.location===1)return code===82344137?320:code===46986414?300:code===IDS.pharaoh?275:code===IDS.mag?220:code===IDS.witch?190:0;
    return code===53329234?330:code===IDS.whisper?280:code===IDS.forest?230:code===IDS.trick?-100:30;
   }
   if(a===IDS.whisper)return c.location===4?(code===IDS.trick?310:code===IDS.souls?295:-100):
    code===82344137?320:code===IDS.witch?275:code===IDS.pharaoh?240:0;
   if(a===IDS.rabbit)return code===IDS.trick?270:[IDS.silvia,53589300,60946049,97556336].includes(code)?-250:code===IDS.witch?180:code===IDS.souls?175:60;
   if(a===IDS.griph)return code===IDS.mind?280:code===SHATTER?180:0;
   if(a===IDS.mind)return c.location===1?(code===IDS.skull?280:code===IDS.bls?255:125):
    code===IDS.skull?300:code===BLACK?230:code===IDS.ritual?100:0;
   if(a===IDS.skull)return code===IDS.ritual?290:code===IDS.bls?280:code===IDS.mag?235:0;
   if(a===IDS.ritual)return code===IDS.bls?290:code===IDS.griph?275:code===IDS.mag?260:code===IDS.silvia?-230:50;
   if(a===IDS.selene)return code===IDS.silvia||code===IDS.bls?-240:code===IDS.souls?100:60;
   if(a===IDS.access)return code===IDS.selene?290:code===IDS.souls?120:code===IDS.silvia||code===IDS.bls?-240:30;
   if(a===12266229||a===96729612)return c.location===1?(code===IDS.souls?300:code===12266229?270:80):code===12266229?200:0;
   if(a===13048472)return code===IDS.ritual?260:code===IDS.bls?245:100;
   return c.location===16?90:c.location===4?(code===IDS.silvia?-180:50):40;
  }
  if(n==='AnnounceCard'&&chosenAction===65681983)
   return msg.prepareResponse(protectionNames[last()?.code]??14558127);
  if(n==='SelectCounter'){
   let left=msg.counterCount;
   return msg.prepareResponse(msg.cards.map((card,i)=>{
    const count=Math.min(left,card.counterCount);
    left-=count;
    return {card:P.IndexResponse(i),count};
   }));
  }
  if(n==='AnnounceAttrib'){
   const usingPower=chosenAction===POWER;
   const observed=powerTactics&&usingPower?settledAttributes:usedAttributes.keys();
   const legal=[...observed,32,1,2,4,8,16,64].filter(a=>a&msg.availableAttributes);
   if(powerAudit&&usingPower)auditEvents.push({event:'power-mode',turn,count:msg.count,settled:[...settledAttributes]});
   return msg.prepareResponse([...new Set(legal)].slice(0,msg.count).reduce((mask,a)=>mask|a,0));
  }
  if(n==='SelectSum'){
   const options=optionsFor(msg,{});
   const cand=pick(options,item=>item.key.split(',').map(Number).reduce((score,code)=>
    score+([ASH.miku,ASH.tama,ASH.domain,ASH.web,ASH.howl,IDS.griph,IDS.fire].includes(code)?4:0),0)
    - item.key.split(',').length);
   if(!cand)return msg.defaultResponse();
   const witness=Buffer.from(cand.card.response).toString('base64');
   return Buffer.from(rankedWitness(msg,witness),'base64');
  }
  if(n==='SelectOption'){
   const action=solving?.code??chosenAction;
   const opts=msg.options;
   if(chosenAction===83326048){
    const ritual=[33599853,24749710,98684220,44001993,70405001];
    const synchro=[31439641,38114652,38331244,37839434,43419178,17020474];
    const choice=ritual.includes(last()?.code)?1057:synchro.includes(last()?.code)?1063:1056;
    if(opts.includes(choice))return msg.prepareResponse(P.IndexResponse(opts.indexOf(choice)));
   }
   if(chosenAction===36637374){
    const special=opts.indexOf(1153);
    if(special>=0)return msg.prepareResponse(P.IndexResponse(special));
   }
   const find=offset=>opts.indexOf(action*16+offset);
   let option=-1;
   if(action===DTW&&turnPlayer===seat&&faceupEnemies().length&&!active(seat,4).length)option=find(2);
   if(action===ASH.domain&&last()?.player!==seat&&last()?.location===8)option=find(2);
   if(action===ASH.howl&&faceupEnemies().length)option=find(2);
   if(action===ASH.web&&own(ASH.miku,16)&&!own(ASH.aka)&&!own(ASH.king))option=find(2);
   if(action===ASH.yoami&&opts.includes(1153))option=opts.indexOf(1153);
   if(solving?.code===THRUST&&opts.includes(1190)&&opts.includes(1153)){
    return msg.prepareResponse(P.IndexResponse(opts.indexOf(1190)));
   }
   if(opts.some(opt=>Math.floor(opt/16)===TALENT)){
    const threats=faceupEnemies().some(talentThreat);
    const stealsForLethal=faceupEnemies().length===1&&faceupEnemies()[0].position===1&&
      [...active(seat,4).filter(c=>c.position===1),faceupEnemies()[0]].reduce((sum,c)=>sum+atk(cardReader,c),0)>=lp[1-seat];
    const established=[IDS.silvia,ASH.king,ASH.yoami,DIABELLZE].filter(code=>own(code)).length>=2;
    const rip=turn===1&&established;
    const preference=threats||stealsForLethal?[1,0,2]:rip?[2,0,1]:[0,1,2];
    const choice=preference.find(offset=>opts.includes(TALENT*16+offset));
    auditEvents.push({event:'talent-mode',turn,choice});
    return msg.prepareResponse(P.IndexResponse(opts.indexOf(TALENT*16+choice)));
   }
   if(opts.includes(SHATTER*16+2)&&opts.includes(SHATTER*16+1)){
    const negate=swordTargets().some(swordThreat)||swordSpells().length<=1;
    const mode=negate?2:1;
    auditEvents.push({event:'sword-mode',turn,mode});
    return msg.prepareResponse(P.IndexResponse(opts.indexOf(SHATTER*16+mode)));
   }
   if(action===POWER)option=find(powerTactics&&powerMode===3?2:1);
   if(option>=0)return msg.prepareResponse(P.IndexResponse(option));
   if(chosenAction===14532163){
    const option=msg.options.indexOf(14532163*16+1);
    if(option>=0&&visibleEnemy(8).length>=2)return msg.prepareResponse(P.IndexResponse(option));
   }
   if(solving?.code===97556336&&msg.options.includes(1152))return msg.prepareResponse(P.IndexResponse(msg.options.indexOf(1152)));
   if(solving?.code===14965712&&msg.options.includes(1152))return msg.prepareResponse(P.IndexResponse(msg.options.indexOf(1152)));
   const setting=msg.options.indexOf(IDS.griph*16+2);
   return msg.prepareResponse(P.IndexResponse(setting>=0?setting:0));
  }
  if(n==='SelectCard'||n==='SelectTribute'){
   const ranked=msg.cards.map((c,i)=>({i,score:priority(c),release:c.releaseParam||1})).sort((a,b)=>b.score-a.score);
   if(powerAudit&&(solving?.code??chosenAction)===POWER){
    const target=msg.cards[ranked[0]?.i];
    if(target?.controller===1-seat&&target.location===4){
     const monster=all(1-seat,4)[target.sequence];
     auditEvents.push({event:'power-target',turn,code:monster?.position&5?monster.code:0,
      candidates:msg.cards.filter(c=>c.controller===1-seat&&c.location===4).map(c=>all(1-seat,4)[c.sequence])
       .filter(c=>c?.position&5).map(c=>c.code)});
    }
   }
   let size=msg.min;
   if(n==='SelectTribute'){
    size=1;while(ranked.slice(0,size).reduce((sum,c)=>sum+c.release,0)<msg.min&&size<msg.max)size++;
   }
   if(chosenAction===IDS.trick&&pending?.location!==8&&msg.cancelable!==2)
    size=Math.max(msg.min,Math.min(msg.max,ranked.filter(c=>c.score>=120).length));
   return msg.prepareResponse(ranked.slice(0,size).map(c=>P.IndexResponse(c.i)));
  }
  if(n==='SelectUnselectCard'){
   const link=msg.selectableCards.findIndex(c=>c.code===IDS.selene);
   if(msg.finishable)return msg.prepareResponse(null);
   const pickIndex=link>=0&&chosenAction===IDS.access?link:pick(msg.selectableCards,priority)?.index;
   return pickIndex===undefined?msg.defaultResponse():msg.prepareResponse(P.IndexResponse(pickIndex));
  }
  return msg.defaultResponse();
 }
 function observe(raw,n){
   packages.observe(raw,n);
   if(n==='NewTurn'){
    if(turn===0)firstPlayer=raw.player;
    if(turn===1)openingBoard={player:turnPlayer,monsters:sees(turnPlayer,4),spells:sees(turnPlayer,8)};
    draining=false;thrustSet=null;usedAshtraBounces.clear();recoveredThrustCards.clear();opponentMainMonsterEffect=false;
    turn++;turnPlayer=raw.player;summons=[0,0];madeMu=false;seen.clear();usedAttributes.clear();settledAttributes.clear();powerMode=0;
   }
   if(n==='NewPhase'){phase=raw.phase;seen.clear();}
   if(n==='Hint'&&raw.player===seat&&raw.type===3)hint=raw.desc;
   if(n==='Move'&&thrustSet&&raw.previous.controller===seat&&raw.previous.location===8&&
      raw.previous.sequence===thrustSet.sequence&&raw.code===thrustSet.code){
    if(ashtraReturn()&&raw.current.controller===seat&&raw.current.location===2){
     recoveredThrustCards.add(raw.code);
     auditEvents.push({event:'thrust-ashtra-return',turn,code:raw.code,ashtra:pending.code});
    }
    thrustSet=null;
   }
   if(n==='Move'&&ashtraReturn()&&raw.previous.controller===seat&&[4,8].includes(raw.previous.location)&&
      [2,64].includes(raw.current.location))
    usedAshtraBounces.add(pending.code);
   if(n==='Chaining'){
    if(raw.controller!==seat&&turnPlayer===seat&&[4,256].includes(phase)&&cardReader(raw.code)?.type&1)
     opponentMainMonsterEffect=true;
    if(raw.controller===seat&&raw.location===8&&recoveredThrustCards.delete(raw.code))
     auditEvents.push({event:'thrust-card-activated-after-return',turn,code:raw.code});
    if(raw.controller===seat&&[4,16].includes(raw.location)){
     const card=cardReader(raw.code);
     if(card?.type&1&&card.attribute)usedAttributes.set(card.attribute,true);
    }
    if(raw.controller===seat&&turnPlayer!==seat)responded.add(raw.code);chain.set(raw.chainCount,{code:raw.code,player:raw.controller,location:raw.location});trace.push([turn,n,raw.controller,raw.code,raw.location,raw.desc]);}
   if(n==='ChainSolving')solving=chain.get(raw.chainCount);
   if(n==='ChainSolved'){
    if(solving?.player===1-seat&&turnPlayer===seat&&handDraws.has(solving.code)&&!invalidLinks.has(raw.chainCount))draining=true;
    if([4,16].includes(solving?.location)&&solving?.player===seat){
     const card=cardReader(solving.code);
     if(card?.type&1&&card.attribute)settledAttributes.add(card.attribute);
    }
    trace.push([turn,n,solving?.player,solving?.code]);
    if(effectChecks&&solving?.code===82344137)
     trace.push([turn,'controlled-after-phara',active(seat,4).map(c=>c.code)]);
    if(effectChecks&&solving?.code===24440742)
     trace.push([turn,'monsters-after-trick',visibleEnemy(4).map(c=>[c.code,c.status])]);
    solving=null;
   }
   if(n==='ChainNegated'||n==='ChainDisabled'){
    invalidLinks.add(raw.chainCount);
    const disabled=chain.get(raw.chainCount);
    trace.push([turn,n,disabled?.player,disabled?.code]);
   }
   if(effectChecks&&n==='PosChange')trace.push([turn,n,raw.card.controller,raw.code,raw.currentPosition]);
   if(effectChecks&&n==='Move')trace.push([turn,n,raw.current.controller,raw.code,raw.previous.location,raw.current.location]);
   if(n==='ChainEnd'){chain.clear();invalidLinks.clear();}
   if(['Summoning','SpSummoning'].includes(n)){if(raw.controller===seat&&raw.code===IDS.mu)madeMu=true;summons[raw.controller]++;trace.push([turn,n,raw.controller,raw.code]);}
   if(n==='Move'&&solving?.player===seat&&solving.code===THRUST&&raw.previous.location===1&&
      [2,8].includes(raw.current.location)){
    auditEvents.push({event:'thrust-fetch',turn,code:raw.code,to:raw.current.location});
    if(raw.current.location===8)thrustSet={code:raw.code,sequence:raw.current.sequence};
   }
   if(n==='Move'&&solving?.player===seat&&solving.code===TALENT){
    if(raw.previous.location===4&&raw.current.location===4&&raw.previous.controller!==seat&&raw.current.controller===seat)
     auditEvents.push({event:'talent-steal',turn,code:raw.code});
    if(raw.previous.location===2&&raw.current.location===1&&raw.previous.controller!==seat)
     auditEvents.push({event:'talent-rip',turn,code:raw.code});
   }
   if(n==='Draw'&&raw.player===seat)draws.push([turn,solving?.code??0,raw.cards]);
   if(n==='Draw'&&raw.player===1-seat&&turnPlayer===seat)opponentDraws.push(...raw.cards.map(()=>turn));
 }
 return {verdict,observe,trace,draws,auditEvents,get responded(){return responded;},
  get turn(){return turn;},get firstPlayer(){return firstPlayer;},get openingBoard(){return openingBoard;},
  get pending(){return pending;},get solving(){return solving;},get hint(){return hint;}};
}

async function run(engine,{decks,seat,seed,release,handCount=5,route='first',until=22,fixture=[],fixedOpponent={}}){
 const {core,cardReader,scripts}=engine, duel=core.createDuelV2([seed,0,0,0,0,0,0,0]);
 const scriptErrors=new Set(),trace=[], decisions=[], draws=[], damages=[], lp=[8000,8000];
 core.setMessageHandler((_,msg,type)=>{if(type===coreApi.OcgcoreMessageType.ScriptError)scriptErrors.add(msg);},true);
 duel.loadRegistry({duel_mode:'single',start_lp:'8000',start_hand:'5',draw_count:'1'});
 for(const f of ['patches/entry.lua','constant.lua','utility.lua','procedure.lua'])duel.preloadScript('./script/'+f);
 decks.forEach((deck,player)=>{
  duel.setPlayerInfo({player,lp:8000,startHand:player===seat?handCount:5,drawCount:1});
  for(const [cards,location] of [[deck.main,1],[deck.extra,64]])for(const code of [...cards].reverse())
   duel.newCard({code,owner:player,player,location,sequence:0,position:8});
 });
 for(const c of fixture)duel.newCard({...c,owner:c.player});
 const bots=decks.map((deck,player)=>(!release&&(mirrorRun||player!==seat)||releaseRulesControl&&player===seat)?
  new AmazonessPolicy(player,cardReader,null,()=>{},deck.extra,deck.main):null);
 const openingHands=[[],[]];
 const releaseSeats=[null,null];
 const auditEvents=[];
 const all=(player,location)=>duel.queryFieldCard({player,location,queryFlag:0xfbdfff,useCache:0}).cards;
 const active=(player,location)=>all(player,location).filter(c=>c.code);
 const sees=(player,location)=>all(player,location).map(c=>c.code);
 const refresh=(observer)=>{for(const player of [0,1])for(const location of [4,8,...(player===observer?[2,16]:[])]){
  const cards=all(player,location).map(c=>player===observer||c.empty||c.position&5?c:{empty:false,position:c.position,code:0});
  const msg=new P.YGOProMsgUpdateData().fromPartial({player,location,cards});
  if(releaseSeats[observer])releaseSeats[observer].onMessage(msg);
  else bots[observer].observe(msg);
 }};
 const refine=process.env.YGO_REFINED;
 const policies=decks.map((deck,player)=>createSpecialist({seat:player,duel,cardReader,all,active,sees,lp,route,deck,
  refined:refine==='both'||refine==='candidate'&&player===seat}));
 const policy=policies[seat], hash=createHash('sha256');
 const fieldHistory=[], movements=[], allDraws=[];
 let turn=0;
 function stop(extra={}){
  const {firstPlayer,openingBoard,trace,draws,responded,auditEvents}=policy;
  const errors=[...scriptErrors];
  if(firstPlayer!==0&&turn>0)errors.push('first seat mismatch');
  if(!fixed&&openingHands.some((hand,i)=>JSON.stringify(hand.map(code=>code&0x7fffffff))!==JSON.stringify(decks[i].main.slice(0,5))))
   errors.push('opening hands mismatch');
  return {seed,seat,firstPlayer,openingHands,openingBoard,turn,lp,board:sees(seat,4),
   back:sees(seat,8),hand:sees(seat,2),draws,allDraws,damages,scriptErrors:errors,trace,
   responded:[...responded],auditEvents,fieldHistory,...(fixed?{movements}:{}),responseHash:hash.copy().digest('hex'),...extra};
 }
 try{
  if(release)for(const player of [0,1]){
   if(mirrorRun||player!==seat)releaseSeats[player]=await release.open(player,decks);
  }
  duel.startDuel((5<<16)|coreApi.OcgcoreDuelOptionFlag.PseudoShuffle);
  for(let i=0;i<5200;i++)for(const {message:raw} of duel.splitProcessResult(duel.process())){
   if(!raw)continue;
   const n=nameOf(raw);
   if(n==='NewTurn'){
    if(turn===until)return stop();
    if(turn)fieldHistory.push([turn,...decks.map((_,p)=>[sees(p,4),sees(p,8),sees(p,2),sees(p,16)])]);
   }
   if(n==='Win')return stop({winner:raw.player,reason:raw.reason});
   if(n==='Retry')return stop({error:'illegal response',decisions:decisions.slice(-10)});
   policy.observe(raw,n);
   if(duelBetweenBuilds)policies[1-seat].observe(raw,n);
   turn=policy.turn;
   const {solving}=policy;
   if(n==='Move'&&fixed)movements.push([turn,raw.code,raw.previous.controller,raw.previous.location,raw.current.controller,raw.current.location,solving?.player,solving?.code]);
   if(n==='Draw')allDraws.push([turn,raw.player,solving?.code??0,raw.cards]);
   if(n==='Draw'&&turn===0)openingHands[raw.player].push(...raw.cards);
   if(n==='Damage'){lp[raw.player]-=raw.value;damages.push([turn,raw.player,raw.value]);}
   if(n==='Recover')lp[raw.player]+=raw.value;
   if(n==='PayLpCost')lp[raw.player]-=raw.cost;
   if(!(raw instanceof P.YGOProMsgResponseBase)){
    if(enemyRun)bots.forEach((bot,player)=>{
     if(releaseSeats[player]&&n!=='Start')releaseSeats[player].onMessage(raw);
     else bot?.observe(raw.playerView?.(player)??raw);
    });
    continue;
   }
   const p=raw.responsePlayer();
   let r;
   if(duelBetweenBuilds)r=policies[p].verdict(raw.playerView?.(p)??raw,n);
   else if(p===seat&&!mirrorRun&&!releaseRulesControl)r=policy.verdict(raw.playerView?.(p)??raw,n);
   else if(enemyRun){
    refresh(p);
    r=releaseSeats[p]?await releaseSeats[p].choose(raw):bots[p].choose(raw.playerView?.(p)??raw);
    if(mirrorCallStarter&&turn===1&&p===0&&n==='SelectCard'&&solving?.code===57312333&&
       r?.length===2&&r[0]===1&&raw.cards[r[1]]?.code===101307074&&
       !active(p,4).length&&!active(p,2).some(c=>[101307006,101307007,50486289,84539520].includes(c.code))){
     const index=raw.cards.findIndex(c=>c.location===1&&c.code===101307007);
     if(index!==-1){
      auditEvents.push({event:'call-select-curse',turn});
      r=raw.prepareResponse([P.IndexResponse(index)]);
     }
    }
    if(mirrorNoTurnOneHandtraps&&turn===1&&p===1&&n==='SelectChain'&&r&&r.length===4&&!raw.chains.some(c=>c.forced)){
     const selected=raw.chains[Buffer.from(r).readInt32LE(0)];
     if(selected?.location===2&&mirrorHandtraps.has(selected.code)){
      auditEvents.push({event:'suppressed-handtrap',code:selected.code});
      bots[p].state.pendingEffect=undefined;
      r=raw.prepareResponse();
     }
    }
    if(!r&&n==='SelectBattleCmd'&&raw.attackableCards.length)
     r=raw.prepareResponse(B.ATTACK,P.IndexResponse(0));
   }
   else if(fixed&&n==='SelectChain'){
    const index=raw.chains.findIndex(card=>fixedOpponent.chain?.includes(card.code));
    r=index>=0?raw.prepareResponse(P.IndexResponse(index)):raw.prepareResponse();
   }
   else if(fixed&&n==='SelectIdleCmd'){
    const index=raw.activatableCards.findIndex(card=>fixedOpponent.activate?.includes(card.code));
    if(index>=0)r=raw.prepareResponse(I.ACTIVATE,P.IndexResponse(index));
    else if(raw.canEp)r=raw.prepareResponse(I.TO_EP);
    else r=raw.defaultResponse();
   }
   else if(fixed&&(n==='SelectPlace'||n==='SelectDisField')){
    r=raw.prepareResponse(raw.getSelectablePlaces().slice(0,raw.count||1));
   }
   else if(fixed&&n==='SelectPosition')r=raw.prepareResponse(raw.positions&-raw.positions);
   else if(fixed&&n==='SelectCard'){
    r=raw.prepareResponse(raw.cards.slice(0,raw.min).map((_,index)=>P.IndexResponse(index)));
   }
   else if(effectChecks&&n==='SelectIdleCmd'){
    const options=[712559,...(active(p,4).some(c=>c.code===84539520)?[83764718,55144522,50486289]:[])].map(code=>
     raw.activatableCards.find(c=>c.code===code)).filter(Boolean);
    if(options.length)r=raw.prepareResponse(I.ACTIVATE,options[0]);
    else if(raw.summonableCards.length&&!active(p,4).some(c=>c.code===84539520))
     r=raw.prepareResponse(I.SUMMON,raw.summonableCards[0]);
    else if(raw.canBp)r=raw.prepareResponse(I.TO_BP);
    else r=raw.prepareResponse(I.TO_EP);
   }
   else if(effectChecks&&n==='SelectBattleCmd'){
    if(raw.attackableCards.length)r=raw.prepareResponse(B.ATTACK,P.IndexResponse(0));
    else if(raw.canM2)r=raw.prepareResponse(B.TO_M2);
    else r=raw.prepareResponse(B.TO_EP);
   }
   else if(n==='SelectIdleCmd')r=raw.prepareResponse(I.TO_EP);
   else if(n==='SelectChain')r=raw.prepareResponse();
   else if(effectChecks&&n==='SelectCard')r=raw.prepareResponse(raw.cards.slice(0,raw.min).map((_,i)=>P.IndexResponse(i)));
   else if(effectChecks&&(n==='SelectPlace'||n==='SelectDisField'))r=raw.prepareResponse(raw.getSelectablePlaces().slice(0,raw.count||1));
   else if(effectChecks&&n==='SelectPosition')r=raw.prepareResponse(raw.positions&-raw.positions);
   else if(effectChecks&&(n==='SelectYesNo'||n==='SelectEffectYn'))r=raw.prepareResponse(true);
   else r=raw.defaultResponse();
   decisions.push([turn,p,n,Buffer.from(r??[]).toString('hex'),raw.toJSON?.()??raw,policy.pending,solving,policy.hint]);
   if(DEBUG)console.error(JSON.stringify(decisions.at(-1)));
   if(!r)return stop({error:'empty response '+n,decisions:decisions.slice(-10)});
   hash.update(JSON.stringify([p,n,Buffer.from(r).toString('hex')]));
   duel.setResponse(r);
  }
  return stop({error:'prompt limit',decisions:decisions.slice(-10)});
 }catch(e){return stop({error:e.stack,decisions:decisions.slice(-10)});}
 finally{releaseSeats.forEach(bot=>bot?.close());duel.endDuel();}
}
function shuffle(arr,seed){
 const a=[...arr];
 for(let i=a.length-1;i>0;i--){seed=(Math.imul(seed,1664525)+1013904223)>>>0;
  const j=Math.floor((seed/2**32)*(i+1));[a[i],a[j]]=[a[j],a[i]];
 }
 return a;
}
(async()=>{
 const engine=await boot();
 if(enemyRun||duelBetweenBuilds){
  const total=Number(process.argv[3]??12), initialSeed=Number(process.argv[4]??20261202);
  const release=releaseRun?await require(root+'/ygo-windbot/amazoness/released-seat.cjs').startRelease(
   process.env.YGO_RELEASE_RUNTIME,process.env.YGO_RELEASE_MODEL,process.env.YGO_RELEASE_LIBRARY):null;
  try{for(let i=0;i<total;i++){
   const seed=initialSeed+i*823;
   const candidate=mirrorRun||releaseRulesControl?amazon:raven;
   const a={...candidate,main:shuffle(candidate.main,seed)};
   const opponent=duelBetweenBuilds?ydk(process.env.YGO_GNKI_DECK ?? baselineFile):amazon;
   const b={...opponent,main:shuffle(opponent.main,seed^0x97448612)};
   for(const seat of runMode==='match'?[i%2]:[0,1]){
    console.log(JSON.stringify(await run(engine,{decks:seat?[b,a]:[a,b],seed,seat,release,route:'match',
     until:Number(process.env.YGO_MAX_TURNS??22)})));
   }
  }}finally{release?.close();}
 } else if(fixed){
  const input=JSON.parse(fs.readFileSync(process.argv[3],'utf8'));
  for(const item of input){
   const remaining=[...raven.main];
   for(const card of item.hand){
    const index=remaining.indexOf(card);
    if(index<0)throw Error('Card missing from YDK: '+card);
    remaining.splice(index,1);
   }
   const arranged=[...item.hand,...(item.fillers||[]),...(item.draws||[])];
   for(const card of arranged.slice(item.hand.length)){
    const index=remaining.indexOf(card);
    if(index>=0)remaining.splice(index,1);
   }
   const probe={...raven,main:[...arranged,...remaining].slice(0,raven.main.length)};
   const opponent={main:[...(item.opponent||[]),...Array(40).fill(46986414)],extra:[]};
   const seat=item.seat||0;
   const result=await run(engine,{decks:seat?[opponent,probe]:[probe,opponent],seat,seed:item.seed||78641273,
    handCount:item.hand.length+(item.fillers||[]).length,route:item.route||'match',
    until:item.until||seat+2,fixture:item.fixture||[],fixedOpponent:item.fixedOpponent});
   console.log(JSON.stringify({case:item.name,...result}));
  }
 } else {
  const otk=process.argv[2]==='otk', draws=[23434538,94145022];
  const start=[artmageCheck?97556336:IDS.forest],stack=[...start,...draws];
  const main=[...raven.main];for(const card of stack)main.splice(main.indexOf(card),1);
  const blank=effectChecks?
   {main:[712559,84539520,83764718,55144522,50486289,57312333,57312333,57312333,86758746,83407038,...Array(30).fill(46986414)],extra:[]}:
   {main:Array(40).fill(46986414),extra:[]};
  console.log(JSON.stringify(await run(engine,{decks:otk?[blank,{...raven,main:[...stack,...main]}]:[{...raven,main:[...stack,...main]},blank],
   seed:20261202,seat:otk?1:0,handCount:start.length,route:otk?'otk':'first',
   until:otk||effectChecks?2:1,fixture:effectChecks?[{code:50486289,player:1,location:16,sequence:0,position:1}]:otk?[{code:46986414,player:0,location:4,sequence:0,position:1}]:[]}),null,2));
 }
})().catch(e=>{console.error(e);process.exitCode=1;});
