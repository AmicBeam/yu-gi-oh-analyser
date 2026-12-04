'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const JSZip = require('jszip');
const Deck = require('ygopro-deck-encode').default;
const P = require('ygopro-msg-encode');
const { createDuelFromYrp } = require('koishipro-core.js');
const { loadEngine } = require('../../skills/ygo-deck-analyze/scripts/search-hand.cjs');
const { nameOf } = require('./engine-search-protocol.cjs');

const starters = new Map([
    [72278590, '归光之契'], [47095439, '斯芬克斯'], [84512726, '奈菲尔塔利'],
    [41350417, '黑魔导的幕帘'], [7084129, '魔术师之杖'], [12266229, '混沌之幻想魔术师'],
    [9762295, '归光之旅'], [97462632, '栗球兽卫'], [98684220, '超魔剑士黑混沌'],
]);
const allowedDraws = new Map([
    [14558127, '灰流丽'], [23434538, '增殖的G'], [42141493, '长尾山雀'], [94145021, '锁鸟'],
    [38814750, 'γ'], [40366667, '灵王'], [24203749, '大义贼'],
]);
const coreBoard = [37818794, 46396218, 4993187, 65741787];

function checkReplay(core, bytes, name, deck) {
    const { duel, yrp } = createDuelFromYrp(core, bytes);
    const opening = [], draws = [];
    let turn = 0, phase, consumed = 0, board, hand, back, equipped;
    let mageReturned = false, mageSearched = false, witchDiscarded = false;
    try {
        assert.equal(yrp.startHand, 1, name + ' must start with one card');
        for (const zone of ['main', 'extra']) {
            const sorted = ids => [...ids].sort((a, b) => a - b);
            assert.deepEqual(sorted(yrp.hostDeck[zone]), sorted(deck[zone]), name + ' ' + zone);
        }
        for (let step = 0; step < 5000; step++) {
            for (const { message } of duel.splitProcessResult(duel.process())) {
                if (!message) continue;
                const kind = nameOf(message);
                assert.notEqual(kind, 'Retry', name + ' diverged at response ' + consumed);
                if (kind === 'NewTurn' && ++turn === 2) {
                    const field = location => duel.queryFieldCard({ player: 0, location, queryFlag: 0xfbffff }).cards;
                    const monsters = field(4);
                    board = monsters.map(c => c.code).filter(Boolean);
                    hand = field(2).map(c => c.code).filter(Boolean);
                    back = field(8).filter(c => c.code);
                    equipped = back.some(c => c.code === 49036338 && c.equipCard?.controller === 0 &&
                        c.equipCard.location === 4 && monsters[c.equipCard.sequence]?.code === 47095439);
                }
                if (kind === 'NewPhase') phase = message.phase;
                if (kind === 'Move' && message.current.controller === 0 && opening[0] === 97462632) {
                    const from = message.previous.location, to = message.current.location;
                    if (turn === 1 && message.code === 44001993 && from === 32 && to === 1) mageReturned = true;
                    if (turn === 2 && message.code === 44001993 && from === 1 && to === 2) mageSearched = true;
                    if (turn === 2 && message.code === 72270339 && from === 2 && to === 16 && (message.reason & 0x4000))
                        witchDiscarded = true;
                }
                if (kind === 'Draw' && message.player === 0) {
                    const ids = message.cards.map(id => id & 0x7fffffff);
                    if (turn === 0) opening.push(...ids);
                    else {
                        // Count each actual draw even when the card is immediately discarded or was put on top.
                        for (const id of ids) assert(allowedDraws.has(id), name + ' drew engine card ' + id);
                        draws.push(...ids);
                    }
                }
                if (!(message instanceof P.YGOProMsgResponseBase)) continue;
                if (consumed === yrp.responses.length) {
                    assert.equal(turn, 2, name);
                    assert.equal(phase, 4, name + ' must replay through the opponent’s Main Phase 1');
                    assert.equal(kind, 'SelectIdleCmd', name);
                    assert.equal(opening.length, 1, name);
                    const starter = starters.get(opening[0]);
                    assert(starter && name.startsWith('单' + starter + '—'), name + ' starter mismatch');
                    const [, front, rear = ''] = name.slice(0, -4).split('—');
                    const expectedBoard = [...coreBoard];
                    if (front.includes('斯芬克斯')) expectedBoard.push(47095439);
                    if (front.includes('骸骨')) expectedBoard.push(24088928);
                    assert.deepEqual([...board].sort(), [...expectedBoard].sort(), name + ' end board');
                    assert.equal(equipped, front.includes('驱动者装备斯芬克斯'), name + ' equip');
                    assert.equal(back.some(c => c.code === 46273941 && (c.position & 5)), rear.includes('场地'), name);
                    assert.equal(back.some(c => c.code === 40366667 && (c.position & 10)), rear.includes('盖灵王'), name);
                    if (opening[0] === 97462632) {
                        assert(rear.includes('两颗心灵') && back.some(c => c.code === 24749710 && (c.position & 5)), name);
                        assert(hand.includes(72270339) && draws.length === 1, name + ' keep Diabellstar and draw once');
                        const currentHand = duel.queryFieldCard({ player: 0, location: 2, queryFlag: 1 }).cards.map(c => c.code);
                        assert(mageReturned && mageSearched && witchDiscarded, name + ' return the banished Mage, search it and discard Diabellstar');
                        assert.deepEqual([...currentHand].sort(), [44001993, ...draws].sort(), name + ' keep the hand trap and Mage');
                        const currentBoard = duel.queryFieldCard({ player: 0, location: 4, queryFlag: 1 }).cards.map(c => c.code);
                        assert.deepEqual(currentBoard.filter(Boolean).sort(), [...board].sort(), name + ' keep all four monsters');
                    }
                    assert(draws.length > 0 && hand.length >= 2, name);
                    return { starter: opening[0], draws, board, hand };
                }
                duel.setResponse(yrp.responses[consumed++]);
            }
        }
        throw Error(name + ' did not finish playback');
    } finally {
        duel.endDuel();
    }
}

async function main() {
    const [fixture, archive, ...data] = process.argv.slice(2);
    assert(fixture && archive && data.length, 'Usage: node senet-replays.cjs FIXTURE ARCHIVE.zip DATA [DATA...]');
    const { core, engineErrors } = await loadEngine(path.resolve(fixture), data.map(p => path.resolve(p)));
    const deck = Deck.fromYdkString(fs.readFileSync(path.join(__dirname, '../Decks/AI_Senet.ydk'), 'utf8'));
    const zip = await JSZip.loadAsync(fs.readFileSync(archive), { checkCRC32: true });
    const entries = Object.values(zip.files);
    assert.equal(entries.length, starters.size);
    const seen = new Set();
    for (const entry of entries) {
        assert(!entry.dir && !entry.name.includes('/') && entry.name.endsWith('.yrp'), entry.name);
        const result = checkReplay(core, await entry.async('uint8array'), entry.name, deck);
        assert(!seen.has(result.starter), 'Duplicate starter ' + result.starter);
        seen.add(result.starter);
        console.log(starters.get(result.starter), result.draws.map(id => allowedDraws.get(id)).join('、'),
            result.board.length + '怪', result.hand.length + '手牌');
    }
    assert.deepEqual([...engineErrors], []);
}

main().catch(error => { console.error(error); process.exitCode = 1; });
