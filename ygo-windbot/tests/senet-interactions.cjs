'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const P = require('ygopro-msg-encode');
const { loadEngine } = require('../../skills/ygo-deck-analyze/scripts/search-hand.cjs');
const { openDuel, nameOf } = require('./engine-search-protocol.cjs');
const { openWindBot } = require('./replay-windbot-seat.cjs');

const hearts = 24749710, witch = 72270339, mage = 44001993, knight = 98684220;
const magician = 46986414, driver = 49036338, ash = 14558127, ritual = 33599853;
const dragoon = 37818794, silvia = 46396218, buster = 53038956, pact = 72278590;
const mst = 5318639, duster = 18144506, book = 14087893, upstart = 70368879;
const sphinx = 47095439, nefertari = 84512726;
const eye = 22283204, destruction = 59400890, calledBy = 24224830, impermanence = 10045474;
const wp = 4993187, ip = 65741787, charmers = 27519978, impulse = 40366667, reborn = 83764718;
const darkHole = 53129443, storm = 14532163, sparks = 76103675, raigeki = 12580477, greed = 55144522, elf = 15025844;
const hand = 2, monster = 4, back = 8, grave = 16;

const tests = [
    {
        name: '双心连锁旋风，黑混沌保住双心并回收契',
        field: [[witch, monster], [hearts, back], [pact, grave]], hand: [mage],
        plays: [[mst, hearts]], responses: [[mst, hearts]],
        end: [[witch, hand], [mage, monster], [pact, hand], [hearts, back]],
    },
    {
        name: '双心连锁羽扫，优先保护后场并保留龙骑士',
        field: [[dragoon, monster], [witch, monster], [hearts, back]], hand: [mage, driver],
        plays: [[duster]], responses: [[duster, hearts]],
        end: [[witch, hand], [mage, monster], [dragoon, monster], [driver, hand], [hearts, back]],
    },
    {
        name: '黑混沌已保护后场，双心和龙骑士均不交',
        field: [[mage, monster], [dragoon, monster], [hearts, back]], hand: [knight],
        plays: [[mst, hearts], [duster]], responses: [],
        end: [[mage, monster], [knight, hand], [dragoon, monster], [hearts, back]],
    },
    {
        name: '电爆选择后场，黑混沌保护后场时保留龙骑士',
        field: [[mage, monster], [witch, monster], [dragoon, monster], [hearts, back]], hand: [driver],
        plays: [[storm]], option: 1, responses: [],
        end: [[mage, monster], [witch, monster], [dragoon, monster], [hearts, back], [driver, hand]],
    },
    {
        name: '电爆选择前场，龙骑士保护攻击表示的黑魔女',
        field: [[mage, monster], [witch, monster], [dragoon, monster], [hearts, back]], hand: [driver],
        plays: [[storm]], option: 0, responses: [[storm, dragoon]], negates: [storm],
        end: [[mage, monster], [witch, monster], [dragoon, monster], [hearts, back], [driver, grave]],
    },
    {
        name: '双心躲月书优先回手被取对象的黑魔女',
        field: [[magician, monster], [witch, monster], [hearts, back]], hand: [knight],
        plays: [[book, witch]], responses: [[book, hearts]],
        end: [[witch, hand], [knight, monster], [magician, monster], [hearts, back]],
    },
    {
        name: '仪式在墓，超魔剑士吃月书不浪费换人',
        field: [[knight, monster], [dragoon, monster], [ritual, grave], [hearts, back]], hand: [mage],
        plays: [[book, knight]], responses: [],
        end: [[knight, monster, 1], [mage, hand], [dragoon, monster], [hearts, back]],
    },
    {
        name: '斯芬克斯由奈菲尔塔利贴装备后放过月书',
        field: [[sphinx, monster], [dragoon, monster], [hearts, back], [nefertari, grave], [magician, grave]],
        hand: [driver], plays: [[upstart], [book, sphinx]], responses: [], allowNefertari: true,
        end: [[sphinx, monster, 1], [dragoon, monster], [driver, hand], [magician, back]], equipped: true,
    },
    {
        name: '双心同一连锁先护旋风再躲月书',
        field: [[witch, monster], [magician, monster], [hearts, back]], hand: [mage, knight],
        plays: [[mst, hearts], [book, magician]], nested: true, responses: [[mst, hearts], [book, hearts]],
        end: [[witch, hand], [magician, hand], [mage, monster], [knight, monster], [hearts, back]],
    },
    {
        name: '双心连续换人后，黑混沌本回合已经回收过',
        field: [[witch, monster], [magician, monster], [hearts, back], [pact, grave], [ritual, grave]], hand: [mage, knight],
        plays: [[mst, hearts], [book, mage], [upstart]], responses: [[mst, hearts], [book, hearts]],
        end: [[witch, hand], [mage, hand], [pact, hand], [knight, monster], [hearts, back]],
    },
    {
        name: '黑混沌尚可回收时用闲置黑魔术师换人',
        field: [[magician, monster], [hearts, back], [pact, grave]], hand: [mage],
        plays: [[upstart]], responses: [[upstart, hearts]],
        end: [[magician, hand], [mage, monster], [pact, hand], [hearts, back]],
    },
    {
        name: '龙骑士放过火星，给雷击丢驱动者',
        field: [[dragoon, monster], [witch, monster]], hand: [ash, driver],
        plays: [[sparks], [raigeki]], responses: [[raigeki, dragoon]], negates: [raigeki], damage: 200,
        end: [[dragoon, monster], [witch, monster], [driver, grave], [ash, hand]],
    },
    {
        name: '火星能斩杀时龙骑士立即交康',
        field: [[dragoon, monster]], hand: [driver], lp: 200,
        plays: [[sparks]], responses: [[sparks, dragoon]], negates: [sparks], damage: 0,
        end: [[dragoon, monster], [driver, grave]],
    },
    {
        name: '背信放过哥布林，留下来无效雷击',
        field: [[silvia, monster], [witch, monster]], hand: [],
        plays: [[upstart], [raigeki]], responses: [[raigeki, silvia]], negates: [raigeki],
        end: [[silvia, grave], [witch, monster]],
    },
    {
        name: '魔法康优先于龙骑士，保留弃牌',
        field: [[buster, monster], [dragoon, monster]], hand: [driver],
        plays: [[raigeki]], responses: [[raigeki, buster]], negates: [raigeki],
        end: [[dragoon, monster], [buster, monster], [driver, hand]],
    },
    {
        name: '黑洞只会破坏对手的怪兽时龙骑士留康',
        field: [[dragoon, monster], [mage, monster]], enemyField: [[elf, monster]], hand: [driver],
        plays: [[darkHole]], responses: [],
        end: [[dragoon, monster], [mage, monster], [driver, hand]], enemyEnd: [[elf, grave]],
    },
    {
        name: '灰流丽接强欲之壶，保留龙骑士和背信',
        field: [[dragoon, monster], [silvia, monster]], hand: [ash, driver],
        plays: [[greed]], responses: [[greed, ash]], negates: [greed],
        end: [[ash, grave], [dragoon, monster], [silvia, monster], [driver, hand]],
    },
    {
        name: '电爆前场只打龙骑士，守备黑魔女无需交康',
        field: [[dragoon, monster], [witch, monster, 4], [hearts, back]], hand: [mage, driver],
        plays: [[storm]], option: 0, responses: [],
        end: [[dragoon, monster], [witch, monster, 4], [mage, hand], [driver, hand]],
    },
    {
        name: '电爆只有一只攻击怪需要躲，双心换黑混沌',
        field: [[dragoon, monster], [witch, monster], [magician, monster, 4], [hearts, back]], hand: [mage, driver],
        plays: [[storm]], option: 0, responses: [[storm, hearts]],
        end: [[dragoon, monster], [witch, hand], [magician, monster, 4], [mage, monster], [driver, hand]],
    },
    {
        name: '电爆能打两只怪，龙骑士保全场',
        field: [[dragoon, monster], [witch, monster], [magician, monster], [hearts, back]], hand: [mage, driver],
        plays: [[storm]], option: 0, responses: [[storm, dragoon]], negates: [storm],
        end: [[dragoon, monster], [witch, monster], [magician, monster], [mage, hand], [driver, grave]],
    },
    {
        name: '泡影点有抗性的超魔剑士，龙骑士和双心留着',
        field: [[knight, monster], [dragoon, monster], [ritual, grave], [hearts, back]], hand: [mage, driver],
        plays: [[impermanence, knight]], responses: [],
        end: [[knight, monster], [dragoon, monster], [mage, hand], [driver, hand]],
    },
    {
        name: '对方黑混沌要除外双心，换人护住后场',
        field: [[witch, monster], [hearts, back], [pact, grave]], hand: [mage],
        enemyField: [[mage, monster]], opponentHand: [], plays: [[mage, hearts]], responses: [[mage, hearts]],
        end: [[mage, monster], [witch, hand], [hearts, back], [pact, hand]],
    },
    {
        name: '龙骑士留黑混沌给双心，连挡强欲和羽扫',
        field: [[witch, monster], [dragoon, monster], [hearts, back]], hand: [mage, 94145021],
        plays: [[greed], [duster]], responses: [[greed, dragoon], [duster, hearts]], negates: [greed],
        end: [[dragoon, monster], [mage, monster], [witch, hand], [hearts, back], [94145021, grave]],
    },
    {
        name: '墓指点毁灭时连锁眼光，再用魔法康拦雷击',
        field: [[dragoon, monster], [witch, monster], [eye, back, 8], [destruction, grave]], hand: [driver], extra: [buster],
        quickOpening: true, plays: [[calledBy, destruction], [raigeki]],
        responses: [[calledBy, eye], [raigeki, buster]], negates: [raigeki],
        end: [[buster, monster], [witch, monster], [dragoon, monster], [driver, hand], [destruction, 64]],
    },
    {
        name: '手发灵王会封四花，用背信截死苏',
        field: [[silvia, monster], [wp, monster], [ip, monster]], hand: [impulse], extra: [charmers],
        enemyField: [[magician, grave]], plays: [[reborn, magician]], responses: [[reborn, silvia]], negates: [reborn],
        end: [[impulse, hand]], enemyEnd: [[magician, grave]],
    },
    {
        name: '盖放灵王不会封四花，先交盖卡保住背信',
        field: [[silvia, monster], [wp, monster], [ip, monster], [impulse, back, 8]], hand: [], extra: [charmers],
        enemyField: [[magician, grave]], plays: [[reborn, magician]], responses: [[reborn, impulse]], negates: [reborn],
        end: [[silvia, monster], [wp, monster], [ip, monster], [impulse, grave]], enemyEnd: [[magician, grave]],
    },
    {
        name: '舞夜和莱娜能做四花苏回黑魔女，仅有手发灵王时放过死苏',
        field: [[wp, monster], [ip, monster], [witch, grave]], hand: [impulse], extra: [charmers],
        enemyField: [[magician, grave]], plays: [[reborn, magician]], responses: [],
        end: [[wp, monster], [ip, monster], [impulse, hand]], enemyEnd: [[magician, monster]],
    },
    {
        name: '只有同属性同种族的舞夜和莱娜，仍可手发灵王',
        field: [[wp, monster], [ip, monster]], hand: [impulse], extra: [charmers],
        enemyField: [[magician, grave]], plays: [[reborn, magician]], responses: [[reborn, impulse]], negates: [reborn],
        end: [[wp, monster], [impulse, grave]], enemyEnd: [[magician, grave]],
    },
    {
        name: 'I:P 用场上已有的骸骨做小夜除外，保留龙骑士和 W:P',
        field: [[dragoon, monster], [silvia, monster], [wp, monster], [ip, monster], [24088928, monster]],
        hand: [driver], extra: [charmers, 29301451], enemyField: [[65192027, monster]], plays: [], responses: [],
        end: [[dragoon, monster], [silvia, monster], [wp, monster], [29301451, monster], [24088928, grave], [ip, grave]],
        enemyEnd: [[65192027, 32]],
    },
    {
        name: '混元仍被除外且没有合适的送墓牌，保留黑魔女和灰流丽',
        field: [[dragoon, monster], [silvia, monster], [wp, monster], [ip, monster], [hearts, back], [24088928, grave], [mage, 32, 1, true]],
        hand: [witch, ash], searchTarget: knight, plays: [], responses: [],
        end: [[witch, hand], [ash, hand], [dragoon, monster], [silvia, monster], [wp, monster], [ip, monster], [hearts, back]],
    },
    {
        name: '双心丢黑魔女后送表侧欺骗起跳，结束阶段重新盖欺骗',
        field: [[dragoon, monster], [hearts, back], [66328392, back], [24088928, grave]],
        hand: [witch, ash], searchTarget: knight, plays: [], responses: [],
        end: [[witch, monster], [ash, hand], [knight, hand], [hearts, back], [66328392, back, 10]],
    },
    {
        name: '双心拿混元丢黑魔女，送欺骗苏生，再连锁旋风换混元护双心',
        field: [[hearts, back], [66328392, back], [24088928, grave], [pact, grave]],
        hand: [witch, ash], searchTarget: mage, plays: [[mst, hearts]], responses: [[mst, hearts]],
        end: [[mage, monster], [witch, hand], [ash, hand], [pact, hand], [hearts, back], [66328392, back, 10]],
    },
    {
        name: '后攻保住手上的奈菲尔塔利，先不从手牌发动灵王',
        field: [], hand: [nefertari, impulse], enemyField: [[magician, grave]], plays: [[reborn, magician]],
        responses: [], end: [[nefertari, hand], [impulse, hand]], enemyEnd: [[magician, monster]],
    },
    {
        name: '驱动者先清守备怪，宇宙女王直击打完 2900',
        field: [[driver, monster], [38999506, monster]], hand: [], enemyField: [[magician, monster, 4]],
        plays: [], responses: [], lethal: 2900,
    },
];

// Neutral draws isolate the interaction from unrelated engine starters. All contested moves run through OCGCore.
function makeDeck(opening) {
    return { main: opening.concat(Array(46 - opening.length).fill(elf)), extra: [], startHand: opening.length };
}

async function play(core, exe, test) {
    const bot = 1;
    const field = [test.enemyField || [], test.field].flatMap((cards, player) => {
        const positions = new Map();
        return cards.map(([code, location, position = 1, fromDeck = false]) => {
            const sequence = positions.get(location) || 0;
            positions.set(location, sequence + 1);
            return { code, player, location, sequence, position, fromDeck };
        });
    });
    const decks = [makeDeck(test.opponentHand || test.plays.map(([code]) => code)), makeDeck(test.hand)];
    if (test.searchTarget) decks[bot].main[decks[bot].main.length - 1] = test.searchTarget;
    decks[bot].extra = test.extra || [];
    const lp = [test.lethal || 8000, test.lp || 8000];
    const duel = openDuel(core, { ...decks[0], opponent: decks[1], field, lp, draw_seed: 691 });
    const query = (player, location) => duel.queryFieldCard({ player, location, queryFlag: 0xfbffff }).cards;
    let seat, turn = 0, playIndex = 0, damage = 0, nested = false;
    const chain = new Map(), responses = [], negates = [], diagnostics = [];
    try {
        seat = await openWindBot(exe, { decks, field, lp, startupTimeoutMs: 30000 }, line => diagnostics.push(line), bot, 'Senet');
        for (let step = 0; step < 250; step++) {
            for (const { message } of duel.splitProcessResult(duel.process())) {
                if (!message) continue;
                const name = nameOf(message);
                assert.notEqual(name, 'Retry', 'Illegal response');
                if (test.lethal && name === 'Win') {
                    assert.equal(message.player, bot);
                    assert.equal(turn, 2);
                    console.log(test.name + ' OK');
                    return;
                }
                if (name === 'Chaining') {
                    const previous = chain.get(message.chainCount - 1);
                    if (message.controller === bot && previous && test.plays.some(([code]) => code === previous) &&
                        !(test.allowNefertari && previous === upstart && message.code === nefertari))
                        responses.push([previous, message.code]);
                    chain.set(message.chainCount, message.code);
                }
                if (name === 'ChainNegated' || name === 'ChainDisabled') negates.push(chain.get(message.chainCount));
                if (name === 'ChainEnd') chain.clear();
                if (name === 'Damage' && message.player === bot) damage += message.value;
                if (name === 'NewTurn' && ++turn === (test.lethal ? 3 : 2)) {
                    assert(!test.lethal, 'Missed lethal on turn two');
                    if (test.equipped) {
                        const equipped = query(bot, back).find(c => c.code === magician)?.equipCard;
                        assert(equipped && equipped.controller === bot && equipped.location === monster &&
                            query(bot, monster)[equipped.sequence]?.code === sphinx, 'Active equip attached to Sphinx');
                    }
                    if (test.nested) assert(nested, 'Opponent must chain Book over the pending Hearts effect');
                    assert.equal(playIndex, test.plays.length, 'All scripted threats were offered');
                    assert.deepEqual(responses, test.responses, 'Immediate responses to the opposing actions');
                    assert.deepEqual(negates, test.negates || [], 'Effects the engine actually negated');
                    if (test.damage !== undefined) assert.equal(damage, test.damage);
                    for (const [player, expected] of [[bot, test.end], [1 - bot, test.enemyEnd || []]]) {
                        for (const [code, location, position] of expected)
                            assert(query(player, location).some(c => c.code === code &&
                                (position === undefined || position === c.position)), 'Unexpected final zone/position for ' + code);
                    }
                    console.log(test.name + ' OK');
                    return;
                }
                if (!(message instanceof P.YGOProMsgResponseBase)) {
                    seat.onMessage(message);
                    continue;
                }
                let response;
                if (message.responsePlayer() === bot) {
                    for (const player of [0, 1]) for (const location of player === bot ? [hand, monster, back, grave, 64] : [monster, back, grave]) {
                        seat.onMessage(new P.YGOProMsgUpdateData().fromPartial({ player, location, cards: query(player, location) }));
                    }
                    response = await seat.choose(message);
                } else if (name === 'SelectIdleCmd') {
                    const spell = message.activatableCards.find(c => c.code === test.plays[playIndex]?.[0]);
                    if (spell) playIndex++;
                    response = spell ? message.prepareResponse(P.IdleCmdType.ACTIVATE, spell) : message.prepareResponse(P.IdleCmdType.TO_EP);
                } else if (name === 'SelectOption') {
                    assert(test.option !== undefined && test.option < message.options.length, 'Missing scripted mode');
                    response = message.prepareResponse(P.IndexResponse(test.option));
                } else if (name === 'SelectPlace') {
                    response = message.prepareResponse(message.getSelectablePlaces().slice(0, message.count || 1));
                } else if (name === 'SelectCard') {
                    const target = test.plays[playIndex - 1]?.[1];
                    const index = message.cards.findIndex(c => c.code === target);
                    assert(index >= 0, 'Missing target ' + target + ', available ' + message.cards.map(c => c.code) + ', responses ' + JSON.stringify(responses));
                    response = message.prepareResponse([P.IndexResponse(index)]);
                } else if (name === 'SelectPosition') {
                    response = message.prepareResponse([1, 4, 2, 8].find(position => message.positions & position));
                } else if (name === 'SelectChain') {
                    const overHearts = test.nested && chain.get(2) === hearts;
                    const next = (overHearts || test.quickOpening && playIndex === 0) &&
                        message.chains.find(c => c.code === test.plays[playIndex]?.[0]);
                    if (next) { playIndex++; if (overHearts) nested = true; }
                    response = message.prepareResponse(next || message.chains.find(c => c.forced));
                } else {
                    response = message.defaultResponse();
                }
                assert(response, 'Unhandled prompt ' + name);
                duel.setResponse(response);
            }
        }
        throw new Error('Duel did not reach the next turn');
    } catch (error) {
        throw new Error(test.name + ': ' + error.message + '\n' + diagnostics.join('').slice(-500), { cause: error });
    } finally {
        seat?.close();
        duel.endDuel();
    }
}

async function main() {
    const [fixture, exe, ...data] = process.argv.slice(2);
    assert(fixture && exe && data.length, 'Usage: node senet-interactions.cjs FIXTURE WINDBOT_EXE DATA [DATA...]');
    const { core, engineErrors } = await loadEngine(path.resolve(fixture), data.map(p => path.resolve(p)));
    for (const test of tests) await play(core, path.resolve(exe), test);
    assert.deepEqual([...engineErrors], []);
}

main().catch(error => { console.error(error); process.exitCode = 1; });
