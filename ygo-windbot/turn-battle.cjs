'use strict';

const { compareRoutes } = require('./turn-objective.cjs');

// Search only public battle positions. A used attacker and a destroyed
// attacker are separate bits because a survivor can still be used in Main 2.
function planTurnBattle(attackers, defenders, life, retained, directAfterClear = true, onAttack) {
    if (!(life>0) || attackers.length>7 || defenders.length>7 ||
        attackers.some(c=>!Number.isFinite(c.attack)) || defenders.some(c=>!Number.isFinite(c.strength)))
        return undefined;
    const memo=new Map();
    let budget=6000;
    function search(ready, remaining, lost, damage, root = false) {
        const cleared=defenders.reduce((n,_,i)=>n+Number(!(remaining & 1<<i)),0);
        const lethal=damage>=life;
        const after=retained(lost,remaining,lethal);
        const value={lethal,cleared,retained:after,damage,lost,remaining};
        if (typeof after==='object') Object.assign(value,{...after,cleared:cleared+after.cleared,battleCleared:cleared});
        if (value.lethal || !ready || budget<=0) return value;
        const key=[ready,remaining,lost,damage].join('/');
        if (memo.has(key)) return memo.get(key);
        budget--;
        let best=value;
        for (let i=0;i<attackers.length;i++) {
            const bit=1<<i, a=attackers[i];
            if (!(ready & bit) || a.attack<=0) continue;
            const consider=(remainingAfter,lostAfter,hit,target)=>{
                const child=search(ready^bit,remainingAfter,lostAfter,damage+hit);
                const route={...child,attacker:a.sequence,target};
                if (root) onAttack?.(route);
                if (compareRoutes(route,best)>0) best=route;
            };
            if (a.direct || (!remaining && directAfterClear)) consider(remaining,lost,a.attack,undefined);
            for (let j=0;j<defenders.length;j++) {
                const enemyBit=1<<j, d=defenders[j];
                if (!(remaining & enemyBit)) continue;
                // A losing attack may require a deck-specific damage-step plan.
                if (a.attack<d.strength && !d.defending) continue;
                if (a.attack<=d.strength && d.defending) continue;
                const enemyDestroyed=!d.protected;
                const ownDestroyed=!d.defending && a.attack===d.strength && !a.protected;
                consider(enemyDestroyed ? remaining^enemyBit : remaining,
                    ownDestroyed ? lost|bit : lost,d.defending ? 0 : a.attack-d.strength,d.sequence);
            }
        }
        memo.set(key,best);
        return best;
    }
    return search((1<<attackers.length)-1,(1<<defenders.length)-1,0,0,true);
}

function publicBattle(own, enemy, life, score, { attackable, canDirectAfterClear = true, onAttack } = {}) {
    if (enemy.some(c=>!(c.position&5))) return undefined;
    const attackers=own.filter(c=>attackable ? attackable.some(card=>card.sequence===c.sequence) : c.position&1)
        .map(c=>({...c,direct:Boolean(attackable?.find(card=>card.sequence===c.sequence)?.directAttack)}));
    if (attackable?.some(c=>!attackers.some(a=>a.sequence===c.sequence))) return undefined;
    const defenders=enemy.map(c=>({
        sequence:c.sequence,defending:!(c.position&1),strength:c.position&1?c.attack:c.defense,protected:c.protected,
    }));
    const endScores=new Map();
    return planTurnBattle(attackers,defenders,life,(lost,remaining,lethal)=>{
        const key=lost+'/'+remaining+'/'+lethal;
        if (!endScores.has(key)) {
            const fallen=attackers.filter((_,i)=>lost & 1<<i);
            const survivors=own.filter(c=>!fallen.some(f=>f.sequence===c.sequence));
            endScores.set(key,score(survivors,fallen,enemy.filter((_,i)=>remaining & 1<<i),lethal));
        }
        return endScores.get(key);
    },canDirectAfterClear,onAttack);
}

// A main-phase effect can be compared with going directly to battle by
// projecting its verified resource change before running the same battle search.
function bestRemovalRoute(baseline, targets, project) {
    if (baseline?.lethal) return undefined;
    let choice;
    for (const target of targets) {
        const after=project(target);
        if (!after) continue;
        const route={...after,cleared:after.cleared+1};
        if (baseline && compareRoutes(route,baseline)<=0) continue;
        if (!choice || compareRoutes(route,choice.route)>0) choice={target,route};
    }
    return choice;
}

module.exports = { planTurnBattle, publicBattle, bestRemovalRoute };
