'use strict';

const striker = {
  engage: 63166095, hornet: 52340444, anchor: 98338152,
  fire: 99550630, waves: 25955749, raye: 26077387,
  kagari: 63288573, shizuku: 90673288, hayate: 8491308,
  amatsu: 25072579, zeke: 75147529,
};
const dragon = {
  lubellion: 32731036, magnamhut: 33854624, druiswurm: 6637331,
  regained: 34090915, beast: 32756828,
};
const branded = {
  fusion:44362883, opening:36637374, aluber:62962630, albaz:68468459,
  retribution:17751597, lubellion:70534340, albion:87746184,
  mirrorjade:44146295, titaniklad:41373230, barrier:83326048,
};
const raven = {sin: 42373771, light: 5837376, forest: 19954877, flame: 43596329, illusion: 31321471};
const br = Object.values(dragon);
const skySpells = [striker.engage, striker.hornet, striker.anchor, striker.fire, striker.waves];
const skyLinks = [striker.kagari, striker.shizuku, striker.hayate, striker.amatsu, striker.zeke];
const dragonBodies = [dragon.magnamhut, dragon.druiswurm];
const crossMatch = new Set([
  31439641, 38114652, 38331244, 1710647, 2906939, 43419178, 17020474, 21299968,
  24461358, 97462632, 24749710, 24088928, 33599853, 70405001, 98684220, 44001993,
  40235813, 65118318, 31321471, 30271097, 24203749, 40366667, 63928793, 87746184,
  46396218, 73391962, 17242022, 35269904, 25311006, 81439173, 27204311,
  ...br, ...skySpells, ...skyLinks, ...Object.values(raven), ...Object.values(branded),
]);
const graveStop = new Set([
  65118318, 33599853, 98684220, 70405001, 44001993, 97462632, 43596329,
  31439641, 38114652, 87746184, 101307006, 101307007, 101307074, 101307053,
  101307032, 23965033, 80532587,
]);
const handDraws = new Set([23434538, 42141493, 84192580]);

function applyPackages(ctx) {
  const {seat, all, active, own, cardReader, I, deck} = ctx;
  const hasBranded=deck.main.includes(branded.fusion);
  let ownSummoned = new Set();
  const visibleOpp = location => all(1-seat, location).filter(card => !card.empty && card.position);
  const skySpellsInGrave = () => active(seat,16).filter(card => skySpells.includes(card.code));
  const magicCount = () => active(seat,16).filter(card => cardReader(card.code)?.type & 2).length;
  const sideSpells = () => visibleOpp(8);
  const oppositeHasLightDark = () => active(1-seat,16).some(card => (cardReader(card.code)?.attribute || 0)&48);
  const brightMonster = card => card.code!==0 && (cardReader(card.code)?.attribute || 0)&48;
  const valueOfBackrow = card => (card.position&5 ? 40 : 10);
  const gravePriority = code => graveStop.has(code) ? 200 : 0;

  return {
    crossMatch,
    observe(msg, name) {
      if(name==='NewTurn')ownSummoned=new Set();
      if(['SpSummoning','Summoning'].includes(name)&&msg.controller===seat)ownSummoned.add(msg.code);
    },
    idle(code, type, location, msg, draining) {
      const hasSkyLink = active(seat,4).some(card => skyLinks.includes(card.code));
      const faceUp = visibleOpp(4).filter(card=>card.position&5);
      if(type===I.SSET){
        if(code===striker.anchor)return 33;
        if(code===dragon.beast||code===branded.barrier||code===branded.retribution)return 40;
        return;
      }
      if(type===I.SUMMON&&code===striker.raye)return draining?80:92;
      if(type===I.SUMMON&&code===branded.aluber)return draining?72:119;
      if(type===I.SUMMON&&code===branded.albaz)return faceUp.some(card=>crossMatch.has(card.code))?137:0;
      if(type===I.SPSUMMON){
        if(code===striker.kagari)return skySpellsInGrave().length?106:0;
        if(code===striker.shizuku)return draining&&hasSkyLink?0:94;
        if(code===striker.hayate)return msg.canBp&&faceUp.length?77:0;
        if(code===striker.amatsu)return hasSkyLink&&!ownSummoned.has(striker.shizuku)?0:faceUp.some(card=>(card.attack||0)>=2000)?96:0;
        if(code===striker.zeke)return faceUp.length&&active(seat,4).length>=2?101:0;
        if(code===dragon.lubellion)return own(dragon.regained,8)&&own(dragon.beast,8)?0:105;
        if(code===raven.sin)return draining&&active(seat,4).length?0:106;
        return;
      }
      if(type!==I.ACTIVATE)return;
      if(code===branded.fusion)return draining?84:145;
      if(code===branded.opening)return own(branded.aluber,2)||own(branded.fusion,2)?48:draining?83:124;
      if(code===branded.retribution)return location===16?104:0;
      if(code===branded.mirrorjade)return faceUp.length?161:0;
      if(code===striker.engage)return 147;
      if(code===striker.fire)return faceUp.length?160:0;
      if(code===striker.waves)return sideSpells().some(card=>card.position&10)?159:0;
      if(code===striker.anchor)return faceUp.some(card=>crossMatch.has(card.code))||magicCount()>=3?150:0;
      if(code===striker.hornet)return draining?58:96;
      if(code===striker.raye&&location===4)return 117;
      if(dragonBodies.includes(code)&&location===2)
        return oppositeHasLightDark()||own(dragon.lubellion,16)||own(dragon.regained,8)?115:draining?0:53;
      if(code===dragon.lubellion)return location===4?116:89;
      if(code===dragon.regained)return location===2?88:0;
      if(code===dragon.beast)return location===8&&visibleOpp(4).length+sideSpells().length?151:0;
      if(code===raven.light){
        const exposed=faceUp.some(card=>crossMatch.has(card.code));
        return exposed||own(raven.flame,16)||own(raven.flame,2)?107:70;
      }
    },
    chain(card, last, enemy, foeTurn, draining) {
      const code=card.code;
      if(skyLinks.includes(code)){
        if(code===striker.amatsu)return enemy&&last?.location===4?188:0;
        return 175;
      }
      if(code===branded.barrier){
        const openFusion=[44362883,94845588,31321471,68468459,101307074,101307053,101307054,101307007];
        const openRitual=[33599853,24749710,98684220,44001993,70405001];
        const openSynchro=[31439641,37839434,43419178,17020474];
        return foeTurn&&enemy&&[...openFusion,...openRitual,...openSynchro].includes(last?.code)?190:0;
      }
      if(code===branded.aluber||code===branded.lubellion||hasBranded&&code===branded.albion||code===branded.titaniklad)return 178;
      if(code===branded.albaz)return foeTurn||visibleOpp(4).some(card=>card.position&5)?185:0;
      if(code===branded.mirrorjade)return foeTurn&&enemy&&last?.location===4&&visibleOpp(4).some(card=>card.position&5)?193:0;
      if(code===branded.retribution)return foeTurn&&enemy?178:0;
      if(code===striker.anchor)return enemy&&last?.location===4?185:0;
      if(code===striker.raye)return foeTurn&&enemy&&last?.location!==2?146:0;
      if(dragonBodies.includes(code)){
        if(card.location!==2)return 177;
        if(!foeTurn)return 0;
        if(!enemy&&last)return 0;
        return oppositeHasLightDark()?132:draining?0:own(dragon.lubellion,16)?92:0;
      }
      if(code===dragon.regained)return 173;
      if(code===dragon.beast){
        if(card.location===16)return 170;
        return visibleOpp(4).length+sideSpells().length>0&&foeTurn?167:0;
      }
      if(code===raven.sin)return enemy&&(last?.location===4||last?.location===16)?193:0;
      if(code===raven.light)return enemy&&last?.location===4&&visibleOpp(4).some(card=>card.code===last.code)?187:0;
      if(code===40366667&&enemy&&foeTurn&&card.location===8)return 175;
    },
    target(action, card, last) {
      const code=card.code;
      if(action===branded.fusion){
        if(code===branded.lubellion)return 600;
        if(code===branded.albion)return 390;
        if(code===branded.albaz)return 650;
        if(code===24088928)return 590;
        if(code===44001993)return 550;
        if(code===97462632)return 500;
      }
      if(hasBranded&&[branded.albion,branded.lubellion,branded.albaz].includes(action)){
        if(card.location===64&&code===branded.mirrorjade)return 700;
        if(code===branded.albaz&&card.location!==64)return 610;
        if(card.controller!==seat&&card.location===4)return 570+(cardReader(code)?.attack||0)/65;
        if(action===branded.albion&&code===branded.fusion)return 610;
        if(action===branded.albion&&code===branded.retribution)return 590;
        if(action===branded.lubellion&&code===branded.lubellion)return 580;
      }
      if(action===branded.aluber||action===branded.retribution){
        if(code===branded.fusion)return 580;
        if(code===branded.opening)return 400;
      }
      if(action===branded.opening){
        if(card.location===1&&code===branded.aluber)return 600;
        if(card.location===2&&code===24088928)return 620;
        if(card.location===2&&(code===branded.retribution||code===branded.opening))return 400;
      }
      if(action===branded.mirrorjade){
        if(card.location===64&&code===branded.albion)return 620;
        if(card.location===64&&code===branded.titaniklad)return 500;
        if(card.controller!==seat&&card.location===4)return 550+(last?.code===code?100:0)+(cardReader(code)?.attack||0)/100;
      }
      if(action===81439173&&card.location===1&&code===dragon.lubellion&&own(dragon.magnamhut,2))return 480;
      if(action===dragon.lubellion&&card.controller===seat){
        if(code===dragon.regained)return 410;
        if(code===dragon.beast)return 350;
        if(code===dragon.magnamhut)return 400;
        if(code===dragon.druiswurm)return 375;
      }
      if(dragonBodies.includes(action)){
        if(card.location===16&&brightMonster(card)&&card.controller!==seat)
          return (last?.player!==seat&&last?.code===code?700:430)+gravePriority(code);
        if(card.location===16&&brightMonster(card)&&card.controller===seat)
          return gravePriority(code)?20:210;
        if(card.controller===seat&&card.location===1&&dragonBodies.includes(code))
          return own(code,2)?90:390;
        if(card.controller!==seat&&card.location===4)return 500+(cardReader(code)?.attack||0)/30;
      }
      if(action===dragon.regained&&card.location===16&&dragonBodies.includes(code))return 430;
      if(action===dragon.beast){
        if(card.controller!==seat&&card.location===8)return 480+valueOfBackrow(card);
        if(card.controller!==seat)return 420+(crossMatch.has(code)?25:0);
        if(code===dragon.druiswurm)return 400;
      }
      if(action===striker.engage||action===striker.shizuku||action===striker.kagari){
        if(card.location===1||card.location===16){
          if(code===striker.engage)return 580;
          if(code===striker.fire&&visibleOpp(4).length)return 540;
          if(code===striker.waves&&sideSpells().some(card=>card.position&10))return 530;
          if(code===striker.hornet&&!ownSummoned.has(striker.kagari)&&!visibleOpp(4).length&&!own(striker.hornet,2))return 548;
          if(code===striker.anchor)return own(code,2)?320:520;
          if(code===striker.raye)return 390;
        }
      }
      if(action===striker.raye&&card.location===64){
        if(code===striker.kagari)return skySpellsInGrave().length?550:200;
        if(code===striker.shizuku)return 480;
        if(code===striker.amatsu)return 430;
      }
      if(action===striker.hayate&&card.location===1)return code===striker.engage?550:470;
      if([...skySpells,striker.zeke,raven.sin,raven.light].includes(action)&&card.controller!==seat){
        if(card.location===8)return 510+valueOfBackrow(card);
        return 520+(last?.code===code?70:0)+(cardReader(code)?.attack||0)/100;
      }
      if(action===raven.forest&&card.location===1&&code===raven.sin)
        return own(raven.flame,16)||own(raven.flame)?310:180;
      if(action===raven.sin&&card.controller===seat&&card.location===16)
        return code===raven.flame?500:100;
      if(action===35269904&&card.location===1&&!own(code,2)&&visibleOpp(4).length){
        if(code===striker.fire&&visibleOpp(4).some(card=>card.position&5)&&!active(seat,4).length)return 478;
        if(code===18144506&&sideSpells().length>=2)return 525;
      }
    },
    battle(card, power, foes) {
      if(card.code!==striker.hayate)return;
      if(foes.length)return 90;
      return power;
    },
  };
}

module.exports={applyPackages,crossMatch,handDraws};
