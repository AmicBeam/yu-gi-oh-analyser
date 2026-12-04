'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const P = require('ygopro-msg-encode');
const Deck = require('ygopro-deck-encode').default;
const { loadEngine } = require('../../skills/ygo-deck-analyze/scripts/search-hand.cjs');
const { openDuel, nameOf } = require('./engine-search-protocol.cjs');
const { openWindBot } = require('./replay-windbot-seat.cjs');

const cielo = 75934716, carol = 11333460, lapi = 47828069, blade = 74212164;
const stars = 46983930, city = 72978038, boss = 73090586, winnings = 9484285;
const brilliance = 9362643;
const fallen = 30271097, albion = 87746184, purulia = 84192580;
const nibiru = 27204311, soulCharge = 54447022, manju = 95492061, magicianOfBlackChaos = 44001993;
const upstart = 70368879, elf = 15025844, veiler = 97268402, ash = 14558127, squeeze = 47605577;
const fieldCard = (code, player, sequence = 0) => ({ code, player, sequence, location: 4, position: 1 });

function fixedDeck(deck, hand, top, field) {
    const rest = [...deck.main];
    const extra = [...deck.extra];
    for (const card of [...hand, ...top, ...field]) {
        const pile = rest.includes(card) ? rest : extra;
        const index = pile.indexOf(card);
        assert.notEqual(index, -1, 'Missing fixture card ' + card);
        pile.splice(index, 1);
    }
    return { main: [...hand, ...top, ...rest], extra, startHand: hand.length };
}

async function play(core, windbot, deck, test) {
    const bot = test.bot || 0, field = test.field || [];
    const own = fixedDeck(deck, test.hand, test.top || [], field.filter(c => c.player === bot).map(c => c.code));
    const opponentOpener = test.normalSummon || test.spell || (test.ashCarol ? ash : upstart);
    const other = { main: [opponentOpener, test.normalSummon === manju ? magicianOfBlackChaos : elf, ...Array(38).fill(elf)], extra: [], startHand: 1 };
    const decks = bot === 0 ? [own, other] : [other, own];
    const duel = openDuel(core, { ...decks[0], opponent: decks[1], field, draw_seed: 7 });
    const events = { chains: [], summons: [], returns: [], draws: [], declined: [], disabled: [], grave: [], sets: [] };
    const diagnostics = [];
    let seat, turn = 0, links = 0;
    const chain = new Map();
    try {
        seat = await openWindBot(windbot, { decks, field, startLp: 8000, startupTimeoutMs: 20000 },
            line => diagnostics.push(line), bot, 'RaiseMoon');
        for (let step = 0; step < 1200; step++) {
            for (const { message: msg } of duel.splitProcessResult(duel.process())) {
                if (!msg) continue;
                const name = nameOf(msg);
                assert.notEqual(name, 'Retry', test.name + ' illegal response');
                if (name === 'NewTurn' && ++turn === (test.endTurn || 2)) {
                    const board = duel.queryFieldCard({ player: bot, location: 4, queryFlag: 1 }).cards;
                    test.check(events, board.map(c => c.code));
                    return;
                }
                if (name === 'Chaining') {
                    links = msg.chainCount;
                    chain.set(links, msg.code);
                    if (msg.controller === bot) events.chains.push([msg.code, msg.desc, links]);
                }
                if (name === 'ChainDisabled' || name === 'ChainNegated') events.disabled.push(chain.get(msg.chainCount));
                if (name === 'ChainEnd') { links = 0; chain.clear(); }
                if (name === 'Draw' && turn && msg.player === bot)
                    events.draws.push(...msg.cards.map(id => id & 0x7fffffff));
                if (name === 'Move' && msg.current.location === 4 && msg.current.controller === bot)
                    events.summons.push([msg.code, msg.current.sequence, msg.current.position]);
                if (name === 'Move' && msg.previous.controller !== bot && msg.previous.location === 4 && msg.current.location === 1)
                    events.returns.push(msg.code);
                if (name === 'Move' && msg.current.location === 16) events.grave.push(msg.code);
                if (name === 'Move' && msg.current.controller === bot && msg.current.location === 8 && (msg.current.position & 10))
                    events.sets.push(msg.code);
                if (!(msg instanceof P.YGOProMsgResponseBase)) {
                    seat.onMessage(msg);
                    continue;
                }
                let response;
                if (msg.responsePlayer() === bot) {
                    for (const player of [0, 1]) for (const location of player === bot ? [2, 4, 8, 16, 64] : [4, 8]) {
                        const cards = duel.queryFieldCard({ player, location, queryFlag: 0xfbffff }).cards;
                        seat.onMessage(new P.YGOProMsgUpdateData().fromPartial({ player, location, cards }));
                    }
                    response = await seat.choose(msg);
                    if (links && name === 'SelectChain' && response.readInt32LE() === -1)
                        events.declined.push(...msg.chains.map(c => c.code));
                } else if (name === 'SelectIdleCmd') {
                    const spell = turn >= (test.spellTurn || 1) && msg.activatableCards.find(c => c.code === (test.spell || upstart));
                    const summon = msg.summonableCards.find(c => c.code === test.normalSummon);
                    if (summon) response = msg.prepareResponse(P.IdleCmdType.SUMMON, summon);
                    else response = spell ? msg.prepareResponse(P.IdleCmdType.ACTIVATE, spell) : msg.prepareResponse(P.IdleCmdType.TO_EP);
                } else if (name === 'SelectChain') {
                    const interrupt = test.ashCarol && chain.get(links) === carol && msg.chains.find(c => c.code === ash);
                    response = msg.prepareResponse(interrupt || msg.chains.find(c => c.code === manju || c.forced));
                } else if (name === 'SelectEffectYn' && msg.code === manju) {
                    response = msg.prepareResponse(true);
                } else if (test.spell === soulCharge && name === 'SelectCard') {
                    response = msg.prepareResponse(msg.cards.slice(0, msg.max));
                } else if (name === 'SelectPosition') {
                    response = msg.prepareResponse([1, 4, 2, 8].find(p => msg.positions & p));
                } else if (name === 'SelectPlace') {
                    response = msg.prepareResponse(msg.getSelectablePlaces().slice(0, msg.count || 1));
                } else response = msg.defaultResponse();
                assert(response, 'Missing test response for ' + name);
                duel.setResponse(response);
            }
        }
        throw new Error('Turn did not finish');
    } catch (error) {
        console.error(test.name, JSON.stringify(events), diagnostics.join('').slice(-1000));
        throw error;
    } finally {
        seat?.close();
        duel.endDuel();
    }
}

const cases = [
    { name: '手中有希耶娜可接群星时，斯奎兹先在空连锁抽牌', hand: [stars, blade, squeeze], top: [carol],
        check(e) {
            assert.equal(e.chains[0][0], squeeze);
            assert.equal(e.chains[0][2], 1);
            assert.equal(e.draws[0], carol);
            assert(e.chains.some(([id]) => id === stars));
        } },
    { name: '手中只有群星和斯奎兹时保留堆顶抽牌', hand: [stars, squeeze], check(e) {
        assert.equal(e.chains[0][0], stars);
        assert.equal(e.draws[0], cielo);
    } },
    { name: '千金大奖解场并战斗后叠天霆号，对手铺场时清场并保住一掷乾坤', bot: 1,
        hand: [veiler], top: [veiler], spell: soulCharge, spellTurn: 3, endTurn: 4,
        field: [fieldCard(boss, 1, 5), fieldCard(blade, 1), fieldCard(blade, 1, 1), fieldCard(elf, 0),
            ...Array.from({ length: 3 }, (_, sequence) => ({ code: elf, player: 0, sequence, location: 16, position: 1 }))],
        check(e, board) {
            assert(e.returns.includes(elf));
            assert(e.summons.some(([id]) => id === 90448279));
            assert(e.chains.some(([id, desc]) => id === 90448279 && desc === id * 16 + 1));
            assert.equal(e.grave.filter(id => id === elf).length, 3);
            assert(board.includes(90448279) && board[5] === boss);
        } },
    { name: '未眠之城先抽手中菈碧，再由菈碧抽群星堆好的希耶娜',
        hand: [stars, city, lapi, veiler], field: [fieldCard(elf, 1)], check(e) {
            assert.deepEqual(e.draws.slice(0, 2), [lapi, blade]);
            assert(e.summons.some(([id]) => id === lapi) && e.returns.includes(elf));
        } },
    { name: '手中已有西艾萝时群星堆菈碧续抽', hand: [stars, cielo, ash], check(e) {
        assert.equal(e.draws[0], lapi);
        assert(e.summons.some(([id]) => id === lapi));
        assert(e.chains.some(([id, desc, n]) => id === lapi && desc === lapi * 16 + 1 && n === 1));
    } },
    { name: '对手已有高攻怪时菈碧守备入场', bot: 1, hand: [veiler], top: [lapi],
        field: [fieldCard(cielo, 1), fieldCard(89631139, 0)], check(e) {
            assert(e.summons.some(([id, , position]) => id === lapi && position === 4));
        } },
    { name: '未眠之城保留群星堆好的西艾萝', hand: [city, stars, blade, nibiru], check(e) {
        assert.equal(e.draws[0], cielo);
        assert(e.summons.some(([id]) => id === cielo));
    } },
    { name: '遮蒙者结算前保留落胤与圣女', bot: 1, hand: [veiler], normalSummon: manju,
        field: [{ code: fallen, player: 1, sequence: 0, location: 8, position: 8 }], check(e) {
            assert(e.chains.some(([id, , n]) => id === veiler && n === 2));
            assert(!e.chains.some(([id, , n]) => id === fallen && n > 2));
            assert(e.disabled.includes(manju));
        } },
    { name: '对手五次召唤后交陨石并保住额外区一掷乾坤', bot: 1, hand: [nibiru], spell: soulCharge,
        field: [fieldCard(boss, 1, 5), ...Array.from({ length: 5 }, (_, sequence) =>
            ({ code: elf, player: 0, sequence, location: 16, position: 1 }))], check(e, board) {
            assert(e.chains.some(([id]) => id === nibiru));
            assert(board.includes(nibiru) && board[5] === boss);
            assert.equal(e.grave.filter(id => id === elf).length, 5);
        } },
    { name: '落胤与圣女以白界龙为代价解场，结束阶段盖放第二张', hand: [fallen],
        field: [fieldCard(elf, 1)], check(e) {
            assert(e.chains.some(([id]) => id === fallen));
            assert(e.grave.includes(albion) && e.grave.includes(elf));
            assert(e.chains.some(([id]) => id === albion));
            assert(e.sets.includes(fallen));
        } },
    { name: '水母在对手通召前发动，抽到的希耶娜能自跳', bot: 1, hand: [purulia],
        top: [blade], normalSummon: elf, check(e) {
            assert(e.chains.some(([id]) => id === purulia));
            assert.equal(e.draws[0], blade);
            assert(e.summons.some(([id]) => id === blade));
        } },
    { name: '群星堆顶后抽到西艾萝', hand: [stars], check(e) {
        assert.equal(e.draws[0], cielo);
        assert(e.chains.some(([id, desc]) => id === cielo && desc === cielo * 16));
        assert(e.summons.some(([id]) => id === cielo));
    } },
    { name: '斯奎兹主动抽牌在C1', hand: [squeeze], top: [lapi, veiler], check(e) {
        assert(e.chains.some(([id, , n]) => id === squeeze && n === 1));
        assert.equal(e.draws[0], lapi);
        assert(e.summons.some(([id]) => id === lapi));
    } },
    { name: '卡萝尔吃灰后由场地续展', hand: [carol, city, blade], ashCarol: true, check(e) {
        assert(e.disabled.includes(carol));
        assert.equal(e.draws[0], blade);
        assert(e.summons.some(([id]) => id === blade));
    } },
    { name: '两只七星做额外区一掷乾坤', hand: [carol], top: [lapi, veiler], check(e) {
        assert(e.summons.some(([id, zone]) => id === boss && zone >= 5));
        assert(e.chains.some(([id, desc, n]) => id === lapi && desc === lapi * 16 + 1 && n === 1));
    } },
    { name: '未眠之城回顶抽刃并解场', hand: [city, blade], field: [fieldCard(elf, 1)], check(e) {
        assert.equal(e.draws[0], blade);
        assert(e.summons.some(([id]) => id === blade));
        assert(e.returns.includes(elf));
    } },
    { name: '对方回合放过C2并在新连锁C1抽牌', bot: 1, hand: [veiler], top: [blade],
        field: [fieldCard(cielo, 1)], check(e) {
            assert(e.declined.includes(cielo), 'No declined CL2 draw window');
            assert(e.chains.some(([id, desc, n]) => id === cielo && desc === cielo * 16 + 2 && n === 1));
            assert(e.summons.some(([id]) => id === blade));
        } },
    { name: '对面有怪也先做一掷乾坤', hand: [carol], top: [lapi, veiler], field: [fieldCard(elf, 1)],
        check: checkBossFirst },
    { name: '对方回合用菈碧优先叠一掷乾坤', bot: 1, hand: [veiler],
        field: [fieldCard(lapi, 1), fieldCard(blade, 1, 1), fieldCard(elf, 0)], check(e, board) {
            assert(e.chains.some(([id, desc]) => id === lapi && desc === lapi * 16 + 2));
            checkBossFirst(e, board);
        } },
    { name: '辉煌拉一掷乾坤进额外区', bot: 1, hand: [veiler],
        field: [{ code: brilliance, player: 1, sequence: 0, location: 8, position: 8 }, fieldCard(elf, 0)],
        check(e, board) {
            assert(e.chains.some(([id, desc]) => id === brilliance && desc === brilliance * 16));
            checkBossFirst(e, board);
        } },
    { name: '首只一掷乾坤留场，再用余下素材做千金大奖解场', hand: [veiler],
        field: [fieldCard(carol, 0), fieldCard(lapi, 0, 1), fieldCard(blade, 0, 2), fieldCard(blade, 0, 3), fieldCard(elf, 1)],
        check(e, board) {
            checkBossFirst(e, board);
            assert(board.includes(winnings));
            assert(e.returns.includes(elf));
        } },
];

function checkBossFirst(events, board) {
    const first = events.summons.find(([id]) => id === boss || id === winnings);
    assert(first && first[0] === boss && first[1] >= 5, 'Expected No More Bets in the extra monster zone first');
    assert(board.slice(5).includes(boss), 'No More Bets should stay in the extra monster zone through the end phase');
}

async function main() {
    const [fixture, exe, ...data] = process.argv.slice(2);
    assert(fixture && exe && data.length, 'Expected FIXTURE WINDBOT DATA...');
    const deck = Deck.fromYdkString(fs.readFileSync(path.join(__dirname, '../Decks/AI_RaiseMoon.ydk'), 'utf8'));
    assert.deepEqual([deck.main.length, deck.extra.length, deck.side.length], [40, 15, 0]);
    const engine = await loadEngine(path.resolve(fixture), data.map(p => path.resolve(p)));
    try {
        for (const code of [...deck.main, ...deck.extra]) assert(engine.cardReader(code), 'Missing card ' + code);
        for (const test of cases) {
            await play(engine.core, path.resolve(exe), deck, test);
            console.log(test.name + ' OK');
        }
        assert.deepEqual([...engine.engineErrors], []);
    } finally { engine.core.finalize(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
