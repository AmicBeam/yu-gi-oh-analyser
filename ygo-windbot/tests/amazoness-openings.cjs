'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const P = require('ygopro-msg-encode');
const { loadEngine } = require('../../skills/ygo-deck-analyze/scripts/search-hand.cjs');
const { amazonessService, readDeck } = require('../experiment/senet-matchups.cjs');
const { nameOf, openDuel } = require('./engine-search-protocol.cjs');
const { openWindBot } = require('./replay-windbot-seat.cjs');

const C = {
    warchief: 50486289, fighter: 44618916, curse: 70612015, harpie: 17101624, princess: 84539520,
    sword: 90139089, empress: 23965033, baronne: 84815190, george: 70522875, legion: 12496261,
    rescue: 5059914, formation: 57283005, dugares: 66011101, ash: 14558128, maxx: 23434538,
};
const summonable = new Set([C.warchief, C.fighter, C.curse, C.harpie, C.princess]);
const amazoness = new Set([...summonable, C.sword, C.empress]);

function settledBoard(query, dugaresDrew) {
    const monsters = query(0, 4);
    const backrow = query(0, 8);
    const hand = query(0, 2);
    const grave = query(0, 16);
    const ids = cards => cards.filter(card => card.code).map(card => card.code);
    const active = card => (card.position & 5) && !(card.status & P.OcgcoreScriptConstants.STATUS_DISABLED);
    const enabled = code => monsters.some(card => card.code === code && active(card));
    const set = code => backrow.some(card => card.code === code && (card.position & 10));
    const equipped = backrow.some(card => card.code === C.legion && card.equipCard?.location === 4 &&
        card.equipCard.controller === 0 && monsters[card.equipCard.sequence]?.code === C.george);
    const hasSpace = monsters.slice(0, 5).some(card => !card.code);
    const interaction = {
        sword: enabled(C.sword) ? 1 : 0,
        baronne: enabled(C.baronne) ? 1.4 : 0,
        george: enabled(C.george) && equipped ? 2 : 0,
        rescue: hasSpace && set(C.rescue) && [...hand, ...query(0, 1)].some(card => summonable.has(card.code)) ? 1 : 0,
        formation: hasSpace && set(C.formation) && monsters.some(card => active(card) && amazoness.has(card.code)) &&
            [...grave, ...query(0, 32)].some(card => summonable.has(card.code)) ? 1 : 0,
    };
    const draw = dugaresDrew ? 0.75 : 0;
    return { field: ids(monsters), back: ids(backrow), handEnd: ids(hand), grave: ids(grave),
        interaction, draw, score: Math.round((Object.values(interaction).reduce((sum, value) => sum + value, draw)) * 100) / 100 };
}

async function play(engine, runtime, service, test) {
    const { seed, ashOn, maxxOn } = test;
    const pressureCode = ashOn ? C.ash : maxxOn ? C.maxx : null;
    const deck = readDeck(runtime, 'Amazoness', seed ^ 0x57494e44);
    const opponent = { main: [...(pressureCode ? [pressureCode] : []), ...Array(pressureCode ? 39 : 40).fill(89631139)], extra: [] };
    const decks = [deck, opponent];
    const duel = openDuel(engine.core, { ...deck, opponent, draw_seed: seed }, { options: 5 << 16 });
    const query = (player, location) => duel.queryFieldCard({ player, location, queryFlag: 0xfbffff, useCache: 0 }).cards;
    const effects = new Map();
    const result = { seed, ashOn, maxxOn, hand: null, effects: [], pressureUsed: false, enemyDraws: 0, maxResponseMs: 0 };
    let seat, solving, dugaresDrew = false, ownTurnStarted = false;
    try {
        seat = await openWindBot(path.join(runtime, 'AmazonessSeat.exe'), { decks, startLp: 8000, startupTimeoutMs: 45000,
            responseTimeoutMs: 20000, ...service }, () => {}, 0, 'Amazoness');
        for (let step = 0; step < 2000; step++) {
            for (const { message } of duel.splitProcessResult(duel.process())) {
                if (!message) continue;
                const name = nameOf(message);
                if (name === 'NewTurn') {
                    if (message.player === 1) return { ...result, ...settledBoard(query, dugaresDrew) };
                    ownTurnStarted = true;
                }
                assert.notEqual(name, 'Retry', `OCGCore rejected a response at seed ${seed}`);
                if (name === 'Draw' && message.player === 0) {
                    result.hand ??= message.cards.map(code => code & 0x7fffffff);
                    if (solving === C.dugares && message.cards.length === 2) dugaresDrew = true;
                }
                if (name === 'Draw' && message.player === 1 && ownTurnStarted) result.enemyDraws += message.cards.length;
                if (name === 'Chaining') {
                    effects.set(message.chainCount, message.code);
                    result.effects.push([message.code, message.desc, message.chainCount]);
                }
                if (name === 'ChainSolving') solving = effects.get(message.chainCount);
                if (name === 'ChainEnd') { effects.clear(); solving = undefined; }

                if (message instanceof P.YGOProMsgResponseBase) {
                    if (message.responsePlayer() === 1) {
                        const response = name === 'SelectChain' && pressureCode &&
                            (ashOn ?? maxxOn) === [...effects.values()].at(-1) && !result.pressureUsed
                            ? message.chains.findIndex(card => card.code === pressureCode) : -1;
                        if (response >= 0) result.pressureUsed = true;
                        duel.setResponse(response >= 0 ? message.prepareResponse(P.IndexResponse(response)) : message.defaultResponse());
                        continue;
                    }
                    for (const [player, locations] of [[0, [2, 4, 8, 16, 64]], [1, [4, 8, 16]]])
                        for (const location of locations) seat.onMessage(new P.YGOProMsgUpdateData()
                            .fromPartial({ player, location, cards: query(player, location) }));
                    const start = performance.now();
                    duel.setResponse(await seat.choose(message));
                    result.maxResponseMs = Math.max(result.maxResponseMs, Math.round(performance.now() - start));
                } else if (message.getSendTargets().includes(0)) {
                    seat.onMessage(message);
                }
            }
        }
        throw new Error(`Opening exceeded the step budget at seed ${seed}`);
    } finally {
        seat?.close();
        duel.endDuel();
    }
}

async function main() {
    const args = process.argv.slice(2);
    const observe = args[0] === '--observe';
    if (observe) args.shift();
    const [url, port, fixture, runtime, inputs, ...data] = args;
    assert(data.length, 'Usage: [--observe] URL ROOM_PORT FIXTURE RUNTIME INPUTS_JSON DATA [DATA...]');
    const service = amazonessService(url, port);
    const engine = await loadEngine(path.resolve(fixture), data.map(dir => path.resolve(dir)));
    for (const entry of JSON.parse(fs.readFileSync(inputs, 'utf8'))) {
        const test = typeof entry === 'number' ? { seed: entry } : entry;
        engine.engineErrors.clear();
        const result = await play(engine, runtime, service, test);
        assert.equal(engine.engineErrors.size, 0, [...engine.engineErrors].join('\n'));
        console.log(JSON.stringify(result));
        if (!observe) {
            if (test.ashOn || test.maxxOn) assert(result.pressureUsed, `Hand trap did not respond at seed ${test.seed}`);
            if (test.maxEnemyDraws !== undefined)
                assert(result.enemyDraws <= test.maxEnemyDraws, `Too many opposing draws at seed ${test.seed}`);
            if (test.hand) assert.deepEqual(result.hand, test.hand, `Wrong opening at seed ${test.seed}`);
            for (const zone of ['field', 'back'])
                for (const code of test[zone] ?? []) assert(result[zone].includes(code), `Missing ${code} in ${zone} at seed ${test.seed}`);
            if (test.minScore !== undefined) assert(result.score >= test.minScore, `Weak board at seed ${test.seed}`);
        }
    }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
