'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const P = require('ygopro-msg-encode');
const { OcgcoreDuelOptionFlag } = require('koishipro-core.js');
const mixedDeals = require('./fixtures/senet-mixed-openings.json');
const Deck = require('ygopro-deck-encode').default;
const { loadEngine } = require('../../skills/ygo-deck-analyze/scripts/search-hand.cjs');
const { openDuel, nameOf } = require('./engine-search-protocol.cjs');
const { openWindBot } = require('./replay-windbot-seat.cjs');

const sphinx = 47095439, pact = 72278590, nefertari = 84512726, curtain = 41350417;
const witch = 72270339, driver = 49036338, ash = 14558127, bird = 42141493, roach = 23434538;
const dragoon = 37818794, silvia = 46396218, magician = 46986414, elf = 15025844;
const upstart = 70368879, sparks = 76103675, charmers = 27519978;
const impulse = 40366667, reasoning = 58577036, snow = 55623480, wp = 4993187;
const burial = 46273941, souls = 97631303, wanted = 80845034, deceit = 66328392, gameciel = 55063751;
const skullKnight = 2504891, destruction = 59400890, journey = 9762295, queen = 38999506;
const eye = 22283204, buster = 53038956, blackChaos = 44001993;
const fieldDraw = [burial, 1], sheepDraw = [50277355, 2], wantedDraw = [wanted, 1];
const pactBoard = [silvia, dragoon, 4993187, 65741787];
const ritualBoard = [...pactBoard, sphinx];
const fiveDraws = [fieldDraw, sheepDraw, [souls, 1], wantedDraw];
const passiveTop = [40366667, 40366667, bird, bird, ash];
const shorterDraws = [[souls, 1], wantedDraw];
const alternativeStarts = [
    ['斯芬克斯', sphinx, ritualBoard, fiveDraws, 2],
    ['奈菲尔塔利', nefertari, ritualBoard, fiveDraws, 2],
    ['归光之旅', 9762295, pactBoard, [sheepDraw, wantedDraw], 0],
    ['魔术师之杖', 7084129, ritualBoard, [[souls, 1], sheepDraw, wantedDraw], 1],
    ['混沌之幻想魔术师', 12266229, ritualBoard, [[souls, 1], sheepDraw, wantedDraw], 1],
    ['幕帘', curtain, ritualBoard, fiveDraws, 1],
    ['栗球兽卫', 97462632, pactBoard, [wantedDraw], 0],
    ['超魔剑士 黑混沌', 98684220, pactBoard, shorterDraws, 0],
].map(([name, code, board, draws, rituals]) => ({
    name: '单卡' + name, hand: [code], top: passiveTop, solo: true, board, draws, rituals,
}));
// Freeze the five-card deal and subsequent shuffle stream from each paired engine run.
function mixedOpening(deal, expected) {
    const main = mixedDeals[deal].main;
    const top = main.slice(5);
    if (expected.externalDraws) {
        const external = new Set([impulse, ash, roach, bird, 94145021, 38814750, 24203749]);
        top.sort((a, b) => Number(external.has(b)) - Number(external.has(a)));
    }
    return { hand: main.slice(0, 5), top, replaySeed: mixedDeals[deal].seed, ...expected };
}

const cases = [
    { name: '斯芬克斯', hand: [sphinx, ash, ash, bird, roach], board: ritualBoard, equipped: driver },
    { name: '奈菲尔塔利', hand: [nefertari, ash, ash, bird, bird], board: ritualBoard, equipped: driver },
    { name: '归光之契', hand: [pact, ash, ash, bird, bird], board: ritualBoard, repeatRitual: true, pactLine: true, draws: fiveDraws },
    { name: '归光之契抽到灵王', hand: [pact, ash, ash, bird, bird], draw: 40366667, board: ritualBoard, repeatRitual: true, pactLine: true, draws: fiveDraws },
    { name: '场地抽到狩猎仍能盖回欺骗', hand: [pact, ash, ash, bird, bird], draw: wanted, earlyWanted: true,
        board: ritualBoard, repeatRitual: true, pactLine: true, draws: [fieldDraw, wantedDraw, sheepDraw, [souls, 1]] },
    { name: '展示手中通常怪兽并再次仪式抽六', hand: [pact, magician, ash, bird, 40366667], board: ritualBoard, repeatRitual: true, pactLine: true,
        draws: [[9762295, 1], ...fiveDraws] },
    { name: '双魂送两张归光之契抽六', hand: [pact, pact, pact, bird, bird], board: pactBoard, pactLine: true,
        keepField: true, draws: [fieldDraw, [souls, 2], sheepDraw, wantedDraw] },
    { name: '归光之旅展示黑魔术师', hand: [pact, magician, bird, bird, bird], board: ritualBoard, repeatRitual: true, pactLine: true,
        draws: [[9762295, 1], ...fiveDraws] },
    { name: '展示黑魔术师并用双魂换两张', hand: [pact, magician, pact, pact, 40366667], board: pactBoard, pactLine: true,
        keepField: true, draws: [[9762295, 1], fieldDraw, [souls, 2], sheepDraw, wantedDraw] },
    { name: '只发一张归光之契', hand: [pact], draw: 40366667, board: ritualBoard, repeatRitual: true, pactLine: true, draws: fiveDraws },
    { name: '龙骑士被坏兽解放后复活背信和舞夜', hand: [pact], draw: 40366667, recycle: true, board: [charmers, silvia, 4993187] },
    { name: '龙骑士苏生后二次无效', hand: [pact, ash, ash, bird, bird], resetDragoon: true,
        board: [charmers, ...ritualBoard] },
    { name: '先盖灵王截特召，再用舞夜和已交康的龙骑士做四花打第二康',
        hand: [pact, impulse, ash, bird, bird], setImpulse: true, resetDragoon: true, board: [charmers, ...ritualBoard] },
    { name: '舞夜和盖灵王同时能康墓地白雪，交盖卡保住舞夜',
        hand: [pact, bird, bird, ash, ash], competingImpulse: true, board: ritualBoard },
    { name: '归光之契的斯芬克斯吃灰', hand: [pact, ash, ash, bird, bird], negate: sphinx, board: [2504891] },
    { name: '提前登场的龙骑士护住追傩仪姬', hand: [pact, ash, ash, bird, bird], ashTarget: 7594154,
        negate: ash, board: ritualBoard },
    { name: '幕帘', hand: [curtain, ash, ash, bird, bird], board: [dragoon] },
    { name: '黑魔女', hand: [witch, driver, ash, bird, bird], board: [silvia] },
    { name: '重叠的黑魔女支付特召做背信', hand: [witch, witch, ash, ash, bird], board: [silvia] },
    { name: 'γ护住狩猎后用幻想继续做场', hand: [wanted, driver, deceit, 38814750, 12266229],
        ashTarget: wanted, negate: ash, board: [dragoon, silvia] },
    { name: '龙骑士护航', hand: [sphinx, curtain, bird, bird, roach], negate: ash, board: [dragoon, sphinx] },
    { name: '检索吃灰后用手中场地', hand: [sphinx, 46273941, bird, bird, roach], negate: sphinx, board: [sphinx], equipped: driver },
    { name: '对手回合翻盖并苏生', hand: [sphinx, ash, ash, bird, bird], flip: true, board: [sphinx, driver] },
    { name: '第五召吃陨石后保住装备和龙骑士', hand: [pact], top: passiveTop,
        nibiruAt: 5, board: [dragoon, sphinx, 27204312] },
    { name: '龙骑士登场时无效陨石', hand: [pact], top: passiveTop, nibiruAt: 7, board: [dragoon, sphinx] },
    { name: '幻想先吃灰保住手中归光之契', hand: [94145021, pact, 12266229, blackChaos, roach],
        ashTarget: 12266229, negate: 12266229, board: [dragoon, sphinx] },
    { name: '栗球兽卫起手双心吃灰，通常召唤大义贼保留阻抗',
        hand: [eye, blackChaos, 24203749, 97462632, queen], ashTarget: 24749710, negate: 24749710, board: [24203749] },
    { name: '混合五卡骸骨保留待仪式的斯芬克斯', hand: [97462632, 94145021, 38814750, pact, 94845588],
        top: passiveTop, protectRitual: true, board: [sphinx] },
    mixedOpening('curtainPact', { name: '先通召猫娘再开欺骗，蓟花保留背信',
        board: [sphinx, souls, dragoon, silvia, destruction], equipped: driver, faceup: [burial], setBack: [deceit], minHand: 2 }),
    mixedOpening('curtainKnight', { name: '幕帘后超魔剑士先放双心', board: [...ritualBoard, 98684220],
        faceup: [burial, 24749710], minHand: 3 }),
    ...[false, true].map(external => mixedOpening('deceitSphinx', {
        name: '欺骗保留猫娘通召' + (external ? '，只抽系统外' : '，自然洗牌'),
        board: [dragoon, silvia, blackChaos, 50277355, sphinx], equipped: driver,
        faceup: [burial], setBack: [deceit, 24749710], minHand: 3,
        externalDraws: external ? [38814750, 38814750, 24203749, 24203749] : undefined })),
    mixedOpening('spentRod', { name: '杖用过通召后斯芬克斯拿场地', board: [...ritualBoard, witch],
        equipped: driver, faceup: [burial], minHand: 3 }),
    mixedOpening('journeyHearts', { name: '双心已展开时旅先提供素材', board: ritualBoard,
        equipped: driver, faceup: [24749710, burial], minHand: 5 }),
    mixedOpening('curtainNormal', { name: '通常怪兽和重复幕帘起手先开契',
        board: pactBoard, faceup: [burial], minHand: 4 }),
    mixedOpening('nefertariNormal', { name: '猫娘和斯芬克斯都在手时先通召',
        board: [...pactBoard, witch, 24088928], faceup: [24749710, burial], setBack: [impulse], minHand: 2 }),
    mixedOpening('curtainHearts', { name: '幕帘和双心起手保留归光展开',
        board: [...ritualBoard, witch], equipped: driver, faceup: [burial], setBack: [eye], minHand: 3 }),
    mixedOpening('drawnRitualTarget', { name: '混元上手时幻想把骸骨的检索目标送回卡组',
        board: [...ritualBoard, witch], faceup: [24749710, burial], minHand: 4 }),
    { name: '追傩的安全素材不够五点时保留龙骑士和斯芬克斯',
        hand: [24203749, ash], incompleteLink: true, board: [dragoon, sphinx] },
    ...alternativeStarts,
    ...[[7084129, '杖'], [12266229, '幻想'], [9762295, '旅'], [97462632, '栗球兽卫'], [98684220, '超魔剑士']].map(([id, name]) =>
        ({ name: '五张起手' + name, hand: [id, ash, ash, bird, bird], top: [40366667, 40366667, 94145021, roach, bird], board: pactBoard })),
    { name: '增殖的G通过后停在装备斯芬克斯', hand: [pact, bird, bird, witch, driver],
        maxx: true, board: [sphinx] },
    { name: '单旅吃增殖的G，展示三张特招奈菲尔塔利，两召停',
        hand: [journey], maxx: true, catOpening: true, board: [sphinx] },
    { name: '单杖抽到栗球兽卫优先保住斯芬克斯', hand: [7084129], shuffleSeed: 13, solo: true, reserveJourney: true,
        board: ritualBoard, draws: [[souls, 1], sheepDraw, wantedDraw], rituals: 1 },
    { name: '绵羊抽到栗球兽卫后先调度两颗心灵', hand: [pact], top: [40366667, 97462632, 24749710, bird],
        board: [...ritualBoard, 98684220], solo: true, heartsFirst: true, draws: fiveDraws, rituals: 2 },
    { name: '二次仪式保住装备和墓地奈菲尔塔利', hand: [pact], holdEquip: true, draw: 40366667, board: ritualBoard },
    { name: '单归光之旅保留两张龙骑士代价', hand: [journey], shuffleSeed: 13,
        board: pactBoard, journeyDiscards: true },
    { name: '单归光之旅抽到奈菲尔塔利和栗球兽卫', hand: [journey], shuffleSeed: 27,
        board: pactBoard, journeyDiscards: true },
    { name: '单两颗心灵对手回合堆骸骨', hand: [24749710], delayedHearts: true, board: [] },
    { name: '后攻单大义贼解放两个守备怪', hand: [24203749], top: [33599853], second: true,
        outlaw: true, board: [24203749] },
    { name: '单双魂苏生黑魔术师', hand: [souls], board: [magician], loneSouls: true },
    { name: '三卡动保留毁灭并用眼光追加魔法康', hand: [pact, pact, 24203749], top: passiveTop,
        secondEye: true, board: [] },
    { name: '五张起手保留眼光和装备', hand: [pact, pact, 24203749, ash, bird], top: [40366667, 40366667, bird],
        secondEye: true, board: [] },
    { name: '第三回合抽契重新展开', hand: [ash, ash, bird, bird, 40366667],
        top: [pact], followup: true, board: [sphinx, dragoon] },
    { name: '后攻战斗', hand: [sphinx, ash, ash, bird, bird], second: true, board: [sphinx] },
];

function stack(deck, hand) {
    const rest = [...deck.main];
    for (const code of hand) {
        const index = rest.indexOf(code);
        assert(index >= 0, 'Opening card missing from YDK: ' + code);
        rest.splice(index, 1);
    }
    return { main: [...hand, ...rest], extra: deck.extra };
}

async function play(core, exe, deck, test) {
    const bot = test.second ? 1 : 0;
    const spells = test.resetDragoon ? [12580477, 53129443] : test.secondEye ? [upstart, sparks] : test.recycle ? [12580477] : [];
    if (test.setImpulse) spells.unshift(reasoning);
    const opener = test.outlaw ? [60764581] : test.maxx ? [roach] : test.nibiruAt ? [27204311] : test.negate ? [ash] : test.recycle ? [gameciel, ...spells] : spells;
    const opponent = { main: [...opener, ...Array(40 - opener.length).fill(elf)], extra: [] };
    if (test.hand.length === 1 && !test.recycle) opponent.startHand = 1;
    const own = stack(deck, [...test.hand, ...(test.top || (test.draw ? [test.draw] : []))]);
    own.startHand = test.hand.length;
    const initialField = [];
    if (test.incompleteLink) {
        own.extra = [7594154];
        const index = own.main.indexOf(sphinx);
        assert(index >= own.startHand);
        own.main.splice(index, 1);
        for (const [code, sequence] of [[dragoon, 0], [sphinx, 1], [73391962, 2], [37458564, 5]])
            initialField.push({ code, player: bot, location: 4, sequence, position: 1, fromDeck: code === sphinx });
    }
    if (test.competingImpulse) {
        const trapIndex = own.main.lastIndexOf(impulse);
        assert(trapIndex >= own.startHand, 'Take the set trap from a spare deck copy');
        own.main.splice(trapIndex, 1);
        initialField.push({ code: impulse, player: bot, location: 8, sequence: 0, position: 8, fromDeck: true });
        [snow, ...Array(7).fill(elf)].forEach((code, sequence) =>
            initialField.push({ code, player: 1 - bot, location: 16, sequence, position: 1 }));
    }
    const decks = bot === 0 ? [own, opponent] : [opponent, own];
    const seed = test.replaySeed ?? test.shuffleSeed;
    const shuffle = seed && { seed: [seed, 0, 0, 0, 0, 0, 0, 0],
        options: (5 << 16) | (test.externalDraws ? OcgcoreDuelOptionFlag.PseudoShuffle : 0) };
    const duel = openDuel(core, { ...decks[0], opponent: decks[1], field: initialField, draw_seed: test.replaySeed ?? 421 }, shuffle);
    const chain = new Map(), negated = new Set(), diagnostics = [];
    const draws = new Map(), soulsCosts = [], dragoonNegates = [], revived = [];
    let nibiruSummon = 0, summonCount = 0, dragoonSummon = 0, chainedEye = false;
    let skullDiscard = false, skullRevived = false, soulsRevived = false, silviaSummoned = false;
    let heartPlaced = false, lateDraw = false, skullMilled = false, saintSearched = false;
    let secondDriverEquipped = false, firstDriverSpent = false, opponentEquip = 0;
    let blackChaosTributed = false, sphinxSpentAfterDraw = false, impulseAndWpOffered = false;
    let queenUsed = false, queenRestored = false, eyeRecovered = false, destructionUsed = false;
    let busterFused = false, busterNegated = false, busterDestroyed = false, reserveBoardChecked = false;
    const banishedNormals = [], drawnCards = [];
    let journeySummonedSkull = false, skullBanished = false, skullPaidForDestruction = false;
    const linkMaterials = [], sheepMaterials = [], ipMaterials = [];
    let sphinxRituals = 0, fieldRecovered = false, fieldReplayed = false;
    let outlawTributes = 0;
    const journeyReveals = [];
    let catFromDeck = false, opponentDraws = 0;
    let recoveredKuriboh = false, zennahOffered = false;
    let sheepDiscards = 0, wantedRecycled = false, wantedFusion = false, kaijuSummoned = false;
    let seat, turn = 0, lastChain, resolving, damage = 0, summoned = false, spellsUsed = 0;
    try {
        seat = await openWindBot(exe, { decks, field: initialField, startLp: 8000, startupTimeoutMs: 35000, replaySeed: test.replaySeed }, line => diagnostics.push(line), bot, 'Senet');
        for (let steps = 0; steps < 1400; steps++) {
            for (const { message } of duel.splitProcessResult(duel.process())) {
                if (!message) continue;
                const name = nameOf(message);
                assert.notEqual(name, 'Retry', test.name + ' sent an illegal response');
                if (test.incompleteLink && name === 'SelectIdleCmd' && message.player === bot)
                    zennahOffered ||= message.spSummonableCards.some(c => c.code === 7594154);
                if (turn === 0 && name === 'Draw' && message.player === bot) {
                    assert.deepEqual(message.cards.map(code => code & 0x7fffffff), test.hand, 'Unexpected opening hand');
                }
                if (name === 'Win' && (test.second && !test.outlaw || test.followup)) {
                    assert.equal(message.player, bot, test.name + ' winner');
                    assert((summoned || test.followup && turn === 3) && damage >= 8000, test.name + ' lethal damage');
                    if (test.followup) {
                        const board = duel.queryFieldCard({ player: bot, location: 4, queryFlag: 1 }).cards.map(c => c.code);
                        assert(test.board.every(id => board.includes(id)));
                    }
                    console.log(test.name + ' OK');
                    return;
                }
                if (name === 'Chaining') {
                    if (turn === 1 && fieldRecovered && message.code === burial && message.desc === 0) fieldReplayed = true;
                    if (message.code === 22283204 && message.chainCount === 2 && chain.get(1) === 37458564)
                        chainedEye = true;
                    lastChain = message.code;
                    chain.set(message.chainCount, message.code);
                }
                if (name === 'ChainSolving') resolving = chain.get(message.chainCount);
                if (test.catOpening && resolving === journey && name === 'ConfirmCards')
                    journeyReveals.push(...message.cards.map(c => c.code));
                if (test.catOpening && resolving === journey && name === 'Move' && message.code === nefertari &&
                    message.previous.location === 1 && message.current.location === 4) catFromDeck = true;
                if (turn === 1 && name === 'Draw' && message.player !== bot) opponentDraws += message.cards.length;
                if (name === 'Draw' && message.player === bot && turn === 1) {
                    if (test.externalDraws) drawnCards.push(...message.cards.map(code => code & 0x7fffffff));
                    draws.set(resolving, (draws.get(resolving) || 0) + message.cards.length);
                    if (resolving === souls) lateDraw = soulsRevived && skullMilled && skullDiscard && saintSearched && silviaSummoned && firstDriverSpent &&
                        (!test.heartsFirst || heartPlaced);
                }
                if (name === 'ChainNegated' || name === 'ChainDisabled') {
                    const target = chain.get(message.chainCount);
                    negated.add(target);
                    if (resolving === dragoon) dragoonNegates.push(target);
                    if (turn === 2 && resolving === buster && spells.includes(target)) busterNegated = true;
                    if (test.setImpulse && target === reasoning) assert.equal(resolving, impulse);
                    if (test.competingImpulse && target === snow) assert.equal(resolving, impulse);
                }
                if (name === 'Move' && turn === 1 && resolving === 50277355 &&
                    message.previous.controller === bot && message.previous.location === 2 &&
                    message.current.location === 16 && (message.reason & 0x4000)) sheepDiscards++;
                if (test.outlaw && name === 'Move' && turn === 2 && message.previous.controller !== bot &&
                    [60764582, 60764583].includes(message.code) && message.previous.location === 4 && message.previous.position === 4 &&
                    (message.reason & 2)) outlawTributes++;
                if (test.secondEye && name === 'Move' && turn === 2 && message.previous.controller !== bot &&
                    message.code === elf && message.previous.location === 4 && message.current.location === 16 && resolving === buster)
                    busterDestroyed = true;
                if (test.secondEye && name === 'Move' && message.current.controller === bot) {
                    const from = message.previous.location, to = message.current.location;
                    if (turn === 1 && message.code === queen && from === 16 && to === 32 && resolving === 33599853) queenUsed = true;
                    if (turn === 1 && message.code === queen && from === 32 && to === 1 && resolving === 24088928) queenRestored = true;
                    if (turn === 1 && message.code === eye && from === 16 && to === 2 && resolving === blackChaos) eyeRecovered = true;
                    if (turn === 2 && message.code === destruction && from === 16 && to === 64 && resolving === eye) destructionUsed = true;
                    if (turn === 2 && message.code === buster && from === 64 && to === 4 && resolving === eye) busterFused = true;
                }
                if (test.protectRitual && turn === 1 && resolving === 24088928 && name === 'Move' &&
                    sphinxRituals === 0 && message.code === sphinx)
                    assert.notEqual(message.current.location, 1, 'Keep the pending Ritual Monster in the grave');
                if (name === 'Move' && turn === 1 && message.current.controller === bot) {
                    const from = message.previous.location, to = message.current.location;
                    if (resolving === 33599853 && message.code === 97462632 && from === 16 && to === 2) recoveredKuriboh = true;
                    if (from === 64 && to === 4 && message.code === skullKnight && resolving === journey)
                        journeySummonedSkull = true;
                    if (to === 32 && [magician, queen, driver].includes(message.code)) banishedNormals.push(message.code);
                    if (from === 4 && to === 32 && message.code === skullKnight && (message.reason & 0x800))
                        skullBanished = journeySummonedSkull;
                    if (from === 64 && to === 4 && message.code === destruction) skullPaidForDestruction = skullBanished;
                    if (from === 4 && to === 16 && (message.reason & 0x10000000)) {
                        linkMaterials.push(message.code);
                        if (message.code === sphinx) sphinxSpentAfterDraw = firstDriverSpent && draws.has(souls);
                    }
                    if (message.code === 44001993 && from === 4 && to === 16 && lastChain === deceit &&
                        (message.reason & 2)) blackChaosTributed = fieldRecovered;
                    if (to === 4 && from !== 4) {
                        if (message.code === 50277355) sheepMaterials.push(...linkMaterials);
                        if (message.code === 65741787) ipMaterials.push(...linkMaterials);
                        linkMaterials.length = 0;
                        summonCount++;
                        if (message.code === dragoon) dragoonSummon = summonCount;
                        if (message.code === silvia) silviaSummoned = true;
                        if (message.code === souls && from === 16 && resolving === 50277355) soulsRevived = true;
                        if (message.code === 24088928 && from === 16 && resolving === message.code) skullRevived = true;
                    }
                    if (message.code === 24088928 && from === 2 && to === 16 && resolving === 50277355 &&
                        (message.reason & 0x4000)) skullDiscard = true;
                    if (message.code === 24088928 && from === 1 && to === 16 && resolving === 7594154)
                        skullMilled = true;
                    if (from === 1 && to === 2 && resolving === 73391962) saintSearched = true;
                    if (message.code === driver && from === 16 && to === 8 && resolving === burial && sphinxRituals === 2)
                        secondDriverEquipped = true;
                    if (message.code === driver && from === 8 && to === 16 && sphinxRituals === 1) {
                        firstDriverSpent = lastChain === souls && blackChaosTributed && soulsRevived;
                    }
                    if (message.code === 24749710 && from === 1 && to === 8) heartPlaced = true;
                    if (resolving === burial && message.code === sphinx &&
                        message.previous.location === 16 && message.current.location === 4) sphinxRituals++;
                    if (resolving === 44001993 && message.code === burial &&
                        message.previous.location === 16 && message.current.location === 2) fieldRecovered = true;
                    if (lastChain === souls && message.current.location === 16 &&
                        (message.previous.location === 2 || message.previous.location === 8)) soulsCosts.push(message.code);
                    if (resolving === wanted && message.code === deceit && message.previous.location === 16 &&
                        message.current.location === 1 && message.current.sequence === 0) wantedRecycled = true;
                    if (resolving === 94845588 && message.code === wanted && message.current.location === 16) wantedFusion = true;
                }
                if (name === 'Move' && turn === 2 && resolving === nefertari && message.current.controller === bot &&
                    message.previous.location === 16 && message.current.location === 8) opponentEquip = message.code;
                if (name === 'Move' && turn === 2 && resolving === charmers &&
                    message.previous.location === 16 && message.current.location === 4) revived.push(message.code);
                if (name === 'ChainEnd') { lastChain = null; resolving = null; chain.clear(); }
                if (name === 'Damage' && message.player !== bot) damage += message.value;
                if (name === 'NewTurn') turn++;
                if (test.setImpulse && name === 'NewTurn' && turn === 2) {
                    const back = duel.queryFieldCard({ player: bot, location: 8, queryFlag: 0xfbffff }).cards;
                    assert(back.some(c => c.code === impulse && (c.position & 10)), 'Impulse must already be set');
                }
                if (test.secondEye && name === 'NewTurn' && turn === 2) {
                    const query = location => duel.queryFieldCard({ player: bot, location, queryFlag: 0xfbffff }).cards;
                    const monsters = query(4).map(c => c.code), back = query(8);
                    assert.deepEqual(monsters.filter(Boolean).sort(), [...ritualBoard].sort());
                    assert(back.some(c => c.code === burial && c.position & 5));
                    assert(back.some(c => c.code === eye && c.position & 10));
                    assert(back.some(c => c.code === driver && c.equipCard?.location === 4 && monsters[c.equipCard.sequence] === sphinx));
                    assert(query(16).some(c => c.code === destruction) && query(2).length >= 1);
                    assert(queenUsed && queenRestored && eyeRecovered);
                    reserveBoardChecked = true;
                }
                const endOfTest = test.holdEquip ? turn === 2 && name === 'NewPhase' && message.phase === 4 :
                    name === 'NewTurn' && turn === (test.followup ? 4 : test.delayedHearts || test.flip || spells.length ? 3 : bot + 2);
                if (endOfTest) {
                    const field = location => duel.queryFieldCard({ player: bot, location, queryFlag: 0xfbffff }).cards;
                    const monsters = field(4).map(c => c.code);
                    for (const card of test.board) assert(monsters.includes(card), test.name + ' missing ' + card);
                    if (test.incompleteLink) assert(zennahOffered && field(64).some(c => c.code === 7594154));
                    if (test.minHand) assert(field(2).length >= test.minHand, test.name + ' lost follow-up');
                    for (const id of test.faceup || []) assert(field(8).some(c => c.code === id && (c.position & 5)), test.name + ' face-up ' + id);
                    for (const id of test.setBack || []) assert(field(8).some(c => c.code === id && (c.position & 10)), test.name + ' set ' + id);
                    if (test.externalDraws) assert.deepEqual(drawnCards, test.externalDraws);
                    if (test.competingImpulse) assert(impulseAndWpOffered && negated.has(snow), 'Both negates must be offered for Snow');
                    if (test.delayedHearts) {
                        assert(field(8).some(c => c.code === 24749710 && c.position & 5));
                        assert(field(2).some(c => c.code === blackChaos));
                        assert([24088928, 33599853].every(id => field(16).some(c => c.code === id)));
                    }
                    if (test.outlaw) {
                        assert.equal(outlawTributes, 2, 'Both tributes came from the opposing defense-position monsters');
                        assert(field(2).some(c => c.code === 33599853), 'Keep the normal draw in hand');
                    }
                    if (test.maxx) {
                        assert(field(8).some(c => c.equipCard?.location === 4 && monsters[c.equipCard.sequence] === sphinx));
                        assert(summonCount <= 2 && !negated.has(roach), 'Stop on a live disruption under resolved Maxx C');
                        assert(duel.queryFieldCard({ player: 1 - bot, location: 16, queryFlag: 1 }).cards.some(c => c.code === roach));
                    }
                    if (test.catOpening) {
                        assert.deepEqual(journeyReveals.sort(), [driver, magician, queen].sort());
                        assert(catFromDeck && summonCount === 2 && opponentDraws === 2);
                        assert(field(2).some(c => c.code === pact) && field(8).some(c => c.code === burial));
                    }
                    if (test.loneSouls) assert(field(2).length === 0 && field(16).some(c => c.code === souls));
                    if (test.journeyDiscards)
                        assert(field(2).length >= 2 && field(2).some(c => c.code === 97462632));
                    if (test.secondEye)
                        assert(reserveBoardChecked && destructionUsed && busterFused && busterNegated && busterDestroyed, 'Resolve the second Eye and negate an opposing Spell with its fusion');
                    if (test.holdEquip) {
                        assert(secondDriverEquipped && !opponentEquip && field(16).some(c => c.code === nefertari),
                            'Save Nefertari while the second ritual equip is still present');
                        assert(field(8).some(c => c.code === burial && (c.position & 5)));
                        assert(field(8).some(c => c.code === driver && c.equipCard?.controller === bot &&
                            c.equipCard.location === 4 && monsters[c.equipCard.sequence] === sphinx));
                    }
                    if (test.nibiruAt) {
                        assert.equal(nibiruSummon, test.nibiruAt);
                        assert.equal(dragoonNegates.includes(27204311), test.nibiruAt === 7);
                        assert(field(8).some(c => c.code === driver && c.equipCard?.location === 4 &&
                            monsters[c.equipCard.sequence] === sphinx));
                        if (test.nibiruAt === 5) assert(field(2).length > 0, 'Keep a discard for Dragoon after Nibiru');
                    }
                    if (test.solo) {
                        assert.deepEqual(monsters.filter(Boolean).sort(), [...test.board].sort(), test.name + ' end board');
                        assert.deepEqual([...draws], test.draws, test.name + ' effect draws');
                        assert.equal(sphinxRituals, test.rituals);
                        assert(field(2).length > 0, 'Dragoon needs a discard');
                        if (test.hand[0] === 97462632) {
                            assert(recoveredKuriboh, 'Recover Kuriboh for the four-monster opening');
                            assert(field(8).some(c => c.code === 24749710 && (c.position & 5)), 'Keep Two Hearts face-up');
                            assert(field(2).some(c => c.code === witch), 'Keep Diabellstar in hand for the opponent’s turn');
                            assert(field(1).some(c => c.code === blackChaos), 'Return the banished Mage for Two Hearts to search');
                        }
                        if (test.reserveJourney) assert(field(2).length >= 2 && field(2).some(c => c.code === journey),
                            'Reserve Journey as a second discard once the four core monsters are in place');
                        const dragonTiming = new Map([[curtain, 12], [7084129, 11], [12266229, 11],
                            [9762295, 11], [97462632, 6], [98684220, 6]]);
                        assert.equal(dragoonSummon, dragonTiming.get(test.hand[0]) || 7);
                        if ([curtain, 7084129, 12266229].includes(test.hand[0]) && !test.shuffleSeed)
                            assert.deepEqual(banishedNormals, [magician], 'Only the opening Dark Magician is banished');
                        if (test.hand[0] === journey) {
                            assert(skullPaidForDestruction);
                            assert.deepEqual(banishedNormals, []);
                        }
                        if (test.hand[0] === curtain) {
                            assert.deepEqual(soulsCosts, [driver]);
                            assert(field(8).some(c => c.code === burial && (c.position & 5)));
                            assert(field(16).some(c => c.code === nefertari));
                        } else if (test.board.includes(sphinx) && test.rituals !== 2) assert(field(8).some(c => c.code === driver &&
                            c.equipCard?.location === 4 && monsters[c.equipCard.sequence] === sphinx));
                    }
                    if (test.repeatRitual || test.rituals === 2) {
                        assert(skullPaidForDestruction, 'Destruction should banish the Skull Knight summoned by Journey');
                        assert.deepEqual(banishedNormals, [], 'Keep all Main Deck Normal Monsters available');
                        assert(chainedEye && firstDriverSpent, test.name + ' early Eye and first ritual equip');
                        assert(lateDraw && blackChaosTributed, test.name + ' Deception must tribute Black Chaos after recovering the field');
                        assert.deepEqual(sheepMaterials.sort(), [7594154, 73391962].sort(), 'Use Zennah and the spent Bat for Sheep');
                        assert(sphinxSpentAfterDraw && skullRevived, 'Keep Sphinx equipped until Souls pays for the draw');
                        assert.deepEqual(ipMaterials.sort(), [sphinx, 24088928].sort(), 'Use the unequipped Sphinx and revived Archfiend for I:P');
                        assert.deepEqual(soulsCosts, [driver], 'Souls must send only the equipped Driver');
                        assert(field(8).some(c => c.code === burial && (c.position & 5)), 'Keep the recovered Field Spell');
                        assert(secondDriverEquipped && field(8).some(c => c.code === driver && c.equipCard?.controller === bot &&
                            c.equipCard.location === 4 && monsters[c.equipCard.sequence] === sphinx), 'Re-equip Driver on the second ritual');
                        assert.equal(dragoonSummon, 7, 'Dragoon summon number');
                    }
                    if (test.resetDragoon) {
                        if (test.setImpulse) assert(negated.has(reasoning), 'The set Impulse must negate Reasoning');
                        assert.deepEqual(dragoonNegates, spells.slice(-2), 'Both wipes must be negated by Dragoon itself');
                        assert.deepEqual(revived.sort(), [dragoon, 4993187].sort(), 'Charmers must revive W:P and Dragoon');
                    }
                    if (test.pactLine) {
                        assert.deepEqual([...draws], test.draws || [fieldDraw, [souls, 1], wantedDraw], 'Opening effect draws');
                        assert.equal(sheepDiscards, draws.get(50277355) || 0, 'Cross-Sheep must discard what it drew');
                        const backrow = field(8);
                        assert.equal(sphinxRituals, test.repeatRitual ? 2 : 1, 'Successful Sphinx rituals from the grave');
                        assert.equal(fieldReplayed, !!test.repeatRitual, 'Black Chaos must recover the Field Spell for its second activation');
                        if (test.keepField) {
                            assert(backrow.some(c => c.code === burial && (c.position & 5)));
                            assert.deepEqual(soulsCosts, [pact, pact], 'Souls must pay for both draws');
                        }
                        assert.equal(wantedFusion, !test.earlyWanted, 'Expected the correct Sinful Spoils material');
                        assert(wantedRecycled, 'Expected WANTED to return Deception to the bottom of the deck');
                        assert(field(32).some(c => c.code === wanted), 'WANTED should be banished for its grave effect');
                        assert.equal(backrow.some(c => c.code === deceit && (c.position & 10)), !!test.earlyWanted);
                        assert(field(16).some(c => c.code === pact), 'Pact must stay in the graveyard to avoid its Zombie lock');
                    }
                    if (test.equipped) assert(field(8).some(c => c.code === test.equipped && c.equipCard?.controller === bot &&
                        c.equipCard.location === 4 && monsters[c.equipCard.sequence] === sphinx), test.name + ' missing equip');
                    if (test.recycle) {
                        assert(spellsUsed === 1 && negated.has(spells[0]), 'Expected Silvia to negate Raigeki before revival');
                        assert(kaijuSummoned && field(16).some(c => c.code === dragoon), 'Gameciel should have tributed Dragoon');
                    }
                    if (test.negate) assert(negated.has(test.negate), test.name + ' missing negation');
                    if (test.flip) {
                        const enemies = duel.queryFieldCard({ player: 1 - bot, location: 4, queryFlag: 0xfbffff }).cards;
                        assert(enemies.some(c => c.code === elf && c.position === 8), test.name + ' missing set monster');
                    }
                    if (test.second) assert((test.outlaw || summoned) && damage > 0, 'Expected damage after opponent developed a monster');
                    console.log(test.name + ' OK');
                    return;
                }
                if (!(message instanceof P.YGOProMsgResponseBase)) {
                    seat.onMessage(message);
                    continue;
                }
                let response;
                if (message.responsePlayer() === bot) {
                    if (test.competingImpulse && name === 'SelectChain' && lastChain === snow)
                        impulseAndWpOffered ||= [wp, impulse].every(id => message.chains.some(c => c.code === id));
                    for (const player of [0, 1]) for (const location of player === bot ? [2, 4, 8, 16, 64] : [4, 8]) {
                        const cards = duel.queryFieldCard({ player, location, queryFlag: 0xfbffff }).cards;
                        seat.onMessage(new P.YGOProMsgUpdateData().fromPartial({ player, location, cards }));
                    }
                    response = await seat.choose(message);
                } else if (name === 'SelectIdleCmd') {
                    const kaiju = test.recycle && !kaijuSummoned && message.spSummonableCards.find(c => c.code === gameciel);
                    const spell = message.activatableCards.find(c => c.code === (test.outlaw ? 60764581 : spells[spellsUsed]));
                    const summon = (test.second || test.flip || test.secondEye) && !summoned && !test.outlaw && message.summonableCards.find(c => c.code === elf);
                    if (summon) summoned = true;
                    if (kaiju) {
                        kaijuSummoned = true;
                        response = message.prepareResponse(P.IdleCmdType.SPSUMMON, kaiju);
                    } else if (test.secondEye && summon) {
                        response = message.prepareResponse(P.IdleCmdType.SUMMON, summon);
                    } else if (spell) {
                        spellsUsed++;
                        response = message.prepareResponse(P.IdleCmdType.ACTIVATE, spell);
                    } else {
                        response = summon ? message.prepareResponse(P.IdleCmdType.SUMMON, summon) : message.prepareResponse(P.IdleCmdType.TO_EP);
                    }
                } else if (test.recycle && name === 'SelectUnselectCard' && message.selectableCards.some(c => c.code === dragoon)) {
                    response = message.prepareResponse(P.IndexResponse(message.selectableCards.findIndex(c => c.code === dragoon)));
                } else if (name === 'SelectChain') {
                    const snowEffect = test.competingImpulse &&
                        duel.queryFieldCard({ player: bot, location: 4, queryFlag: 1 }).cards.some(c => c.code === wp) &&
                        message.chains.find(c => c.code === snow);
                    const nibiru = test.nibiruAt && !nibiruSummon && summonCount >= test.nibiruAt &&
                        message.chains.find(c => c.code === 27204311);
                    if (nibiru) nibiruSummon = summonCount;
                    const counter = nibiru || test.maxx && message.chains.find(c => c.code === roach) || test.negate && lastChain === (test.ashTarget || sphinx) && message.chains.find(c => c.code === ash);
                    response = message.prepareResponse(snowEffect || counter || message.chains.find(c => c.forced));
                } else if (test.competingImpulse && name === 'SelectCard') {
                    response = message.prepareResponse(message.cards.filter(c => c.code === elf).slice(0, message.min).map(c =>
                        P.IndexResponse(message.cards.indexOf(c))));
                } else if (name === 'SelectEffectYn' || name === 'SelectYesNo') {
                    response = message.prepareResponse(false);
                } else if (name === 'SelectPosition') {
                    const priority = test.outlaw ? [4, 1, 2, 8] : [1, 4, 2, 8];
                    response = message.prepareResponse(priority.find(position => message.positions & position));
                } else if (name === 'SelectPlace') {
                    response = message.prepareResponse(message.getSelectablePlaces().slice(0, message.count || 1));
                } else {
                    response = message.defaultResponse();
                }
                assert(response, test.name + ' missing response for ' + name);
                duel.setResponse(response);
            }
        }
        throw new Error(test.name + ' did not reach the end of the turn');
    } catch (error) {
        process.stderr.write(diagnostics.join('').slice(-3000));
        throw error;
    } finally {
        seat?.close();
        duel.endDuel();
    }
}

async function main() {
    const [fixture, windbot, ...data] = process.argv.slice(2);
    assert(fixture && windbot && data.length, 'Usage: node senet-openings.cjs FIXTURE WINDBOT_EXE DATA [DATA...]');
    const deck = Deck.fromYdkString(fs.readFileSync(path.join(__dirname, '../Decks/AI_Senet.ydk'), 'utf8'));
    assert.deepEqual([deck.main.length, deck.extra.length, deck.side.length], [46, 15, 15]);
    const { core, cardReader, engineErrors } = await loadEngine(path.resolve(fixture), data.map(p => path.resolve(p)));
    for (const code of [...deck.main, ...deck.extra, ...deck.side]) assert(cardReader(code), 'Missing card ' + code);
    for (const test of cases) await play(core, path.resolve(windbot), deck, test);
    assert.deepEqual([...engineErrors], []);
}

main().catch(error => { console.error(error); process.exitCode = 1; });
