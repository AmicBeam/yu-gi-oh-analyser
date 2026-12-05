'use strict';

// node senet-matchups.cjs [--deck NAME] [--trace] [--amazoness-service URL GAME_PORT] [--bot-amazoness-service URL GAME_PORT] FIXTURE BOT_EXE OPPONENT EXECUTOR SEEDS DATA [DATA...]
// OPPONENT is a WindBot executable, or an Amazoness sidecar model inside its runtime's Models directory.
// With --amazoness-service, pass the published AmazonessSeat.exe and its configured local game port.
// Emits one JSON row per seed and seat. Both seats use the same five-card hands.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const P = require('ygopro-msg-encode');
const Deck = require('ygopro-deck-encode').default;
const { loadEngine } = require('../../skills/ygo-deck-analyze/scripts/search-hand.cjs');
const { nameOf, openDuel } = require('../tests/engine-search-protocol.cjs');
const { openWindBot } = require('../tests/replay-windbot-seat.cjs');

function shuffle(cards, seed) {
    const result = [...cards];
    let state = seed >>> 0;
    for (let i = result.length - 1; i > 0; --i) {
        state = (Math.imul(1664525, state) + 1013904223) >>> 0;
        const j = Math.floor((state / 0x100000000) * (i + 1));
        [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
}

function readDeck(runtime, deck, seed) {
    const yDeck = path.join(runtime, 'Decks', 'AI_' + deck + '.ydk');
    const cards = Deck.fromYdkString(fs.readFileSync(yDeck, 'utf8'));
    return { main: shuffle(cards.main, seed), extra: cards.extra };
}

function openAmazoness(player, cardReader, model, extra) {
    const { AmazonessPolicy } = require('../amazoness/live-policy.cjs');
    const policy = new AmazonessPolicy(player, cardReader, model, () => {}, extra);
    const view = msg => msg.playerView?.(player) ?? msg;
    return {
        onMessage(msg) { policy.observe(view(msg)); },
        choose(msg) {
            const visible = view(msg);
            policy.observe(visible);
            return policy.choose(visible);
        },
        close() {},
    };
}

async function play(engine, exe, opponent, oppName, seed, bot, deckName, trace, botService) {
    const decks = [], seats = [];
    decks[bot] = readDeck(path.dirname(exe), deckName, seed);
    decks[1 - bot] = readDeck(opponent.runtime, oppName, seed ^ 0x57494e44);
    const duel = openDuel(engine.core, { ...decks[0], opponent: decks[1], draw_seed: seed },
        { seed: [seed, 0, 0, 0, 0, 0, 0, 0], options: 5 << 16 });
    const query = (player, location) => duel.queryFieldCard({ player, location, queryFlag: 0xfbffff }).cards;
    const diagnostics = [];
    const result = { opponent: oppName, seed, first: bot === 0, opening: null, opponentOpening: null, firstBoard: null,
        opponentEffects: [], replies: [], turns: 0, damage: 0, winner: null };
    if (trace) result.trace = [];
    let turnPlayer = -1, phase, lastPrompt;
    const chain = new Map();
    try {
        for (const player of [bot, 1 - bot]) {
            if (player !== bot && opponent.model) {
                seats[player] = openAmazoness(player, engine.cardReader, opponent.model, decks[player].extra);
                continue;
            }
            const replaySeed = player === bot ? seed : seed ^ 0x57494e44;
            const seatDeck = player === bot ? deckName : oppName;
            const service = player === bot ? botService : opponent.service;
            seats[player] = await openWindBot(player === bot ? exe : opponent.file, { decks, startLp: 8000, startupTimeoutMs: 45000,
                responseTimeoutMs: seatDeck === 'Twins' || seatDeck === 'Twins2' || service ? 60000 : undefined, replaySeed, ...service },
                line => { diagnostics.push(line.trim()); if (diagnostics.length > 20) diagnostics.shift(); },
                player, seatDeck);
        }
        for (let step = 0; step < 12000; ++step) {
            for (const { message } of duel.splitProcessResult(duel.process())) {
                if (!message) continue;
                const name = nameOf(message);
                if (trace) {
                    if (name === 'Chaining') result.trace.push([result.turns, name, message.controller === bot, message.code, message.desc, message.chainCount]);
                    if (name === 'Draw') result.trace.push([result.turns, name, message.player === bot, ...message.cards.map(c => c & 0x7fffffff)]);
                    if (name === 'Damage') result.trace.push([result.turns, name, message.player === bot, message.value]);
                    if (name === 'Move' && (message.previous.location === 4 || message.current.location === 4))
                        result.trace.push([result.turns, name, message.current.controller === bot, message.code, message.previous.location, message.current.location, message.current.position]);
                }
                if (name === 'Retry') throw Error('OCGCore rejected ' + lastPrompt);
                if (name === 'Win') {
                    if (!result.firstBoard && turnPlayer === bot)
                        result.firstBoard = query(bot, 4).map(c => c.code).filter(Boolean);
                    result.winner = message.player === 2 ? 'draw' : message.player === bot ? deckName : oppName;
                    return result;
                }
                if (name === 'NewTurn') {
                    if (turnPlayer === bot && !result.firstBoard)
                        result.firstBoard = query(bot, 4).map(c => c.code).filter(Boolean);
                    ++result.turns;
                    turnPlayer = message.player;
                }
                if (name === 'Draw' && !result.turns) {
                    const opening = message.cards.map(c => c & 0x7fffffff);
                    assert.equal(opening.length, 5);
                    result[message.player === bot ? 'opening' : 'opponentOpening'] = opening;
                }
                if (name === 'NewPhase') phase = message.phase;
                if (name === 'Chaining') {
                    const previous = chain.get(message.chainCount - 1);
                    chain.set(message.chainCount, { player: message.chainCardLocation.controller, code: message.code });
                    if (turnPlayer !== bot && message.chainCardLocation.controller !== bot)
                        result.opponentEffects.push([result.turns, message.code, message.desc]);
                    if (turnPlayer !== bot && previous?.player === 1 - bot && message.chainCardLocation.controller === bot)
                        result.replies.push([result.turns, previous.code, message.code, message.desc]);
                }
                if (name === 'ChainEnd') chain.clear();
                if (name === 'Damage' && message.player !== bot) result.damage += message.value;
                if (message instanceof P.YGOProMsgResponseBase) {
                    const player = message.responsePlayer();
                    for (const [owner, zones] of [[player, [2, 4, 8, 16, 64]], [1 - player, [4, 8, 16]]])
                        for (const location of zones) seats[player].onMessage(new P.YGOProMsgUpdateData()
                            .fromPartial({ player: owner, location, cards: query(owner, location) }));
                    lastPrompt = [name, player, result.turns, phase].join('/');
                    const response = await seats[player].choose(message);
                    if (trace && player === bot && name === 'SelectChain' && message.chains.length && response.readInt32LE() === -1)
                        result.trace.push([result.turns, 'Declined', true, ...new Set(message.chains.map(c => c.code))]);
                    if (trace && player === bot && name === 'SelectIdleCmd' && (response.readInt32LE() & 0xffff) === P.IdleCmdType.TO_EP)
                        result.trace.push([result.turns, 'EndMain', true, query(bot, 4).map(c => c.code || 0),
                            query(bot, 2).map(c => c.code), message.summonableCards.map(c => c.code), message.spSummonableCards.map(c => c.code)]);
                    duel.setResponse(response);
                } else for (const player of message.getSendTargets())
                    if (seats[player]) seats[player].onMessage(message);
            }
        }
        throw Error('Duel exceeded the protocol step budget');
    } catch (error) {
        result.error = String(error.message || error) + ' at ' + lastPrompt;
        result.diagnostics = diagnostics.slice(-4);
        return result;
    } finally {
        for (const seat of seats) seat?.close();
        duel.endDuel();
    }
}

function amazonessService(url, port) {
    const endpoint = new URL(url);
    const serviceRoomPort = Number(port);
    assert(Number.isInteger(serviceRoomPort) && serviceRoomPort > 0 && serviceRoomPort <= 65535);
    endpoint.search = new URLSearchParams({ deck: 'Amazoness', name: 'Amazoness',
        password: 'AIJOIN#Amazoness001', version: '4962', hand: '1' });
    return {
        serviceRoomPort,
        async requestJoin() {
            const res = await fetch(endpoint, { signal: AbortSignal.timeout(10000) });
            const body = await res.text();
            if (!res.ok) throw Error('Amazoness seat returned ' + res.status + ': ' + body);
        },
    };
}

async function main() {
    const args = process.argv.slice(2);
    let deckName = 'Senet';
    if (args[0] === '--deck') { args.shift(); deckName = args.shift(); }
    const trace = args[0] === '--trace';
    if (trace) args.shift();
    let service, botService;
    while (args[0] === '--amazoness-service' || args[0] === '--bot-amazoness-service') {
        const option = args.shift();
        const connection = amazonessService(args.shift(), args.shift());
        if (option === '--amazoness-service') service = connection;
        else botService = connection;
    }
    const [fixture, exe, opponent, name, seeds, ...data] = args;
    assert(deckName && data.length && seeds, 'Usage: [--deck NAME] [--trace] [--amazoness-service URL GAME_PORT] [--bot-amazoness-service URL GAME_PORT] FIXTURE BOT_EXE OPPONENT OPPONENT_NAME SEEDS DATA [DATA...]');
    const file = path.resolve(opponent);
    const other = { file, runtime: path.dirname(file), service };
    if (service) assert(name === 'Amazoness' && path.basename(file) === 'AmazonessSeat.exe');
    if (botService) assert(deckName === 'Amazoness' && path.basename(exe) === 'AmazonessSeat.exe');
    if (path.extname(file) === '.json') {
        assert.equal(name, 'Amazoness');
        other.runtime = path.dirname(other.runtime);
        const { loadModel } = require('../amazoness/live-server.cjs');
        other.model = loadModel(file, path.join(other.runtime, 'Decks/AI_Amazoness.ydk'));
    }
    const engine = await loadEngine(path.resolve(fixture), data.map(p => path.resolve(p)));
    const { engineErrors } = engine;
    for (const seed of seeds.split(',').map(Number)) for (const bot of [0, 1]) {
        engineErrors.clear();
        const row = await play(engine, path.resolve(exe), other, name, seed, bot, deckName, trace, botService);
        if (engineErrors.size) row.engineErrors = [...engineErrors];
        console.log(JSON.stringify(row));
        if (row.error || row.engineErrors) process.exitCode = 1;
    }
}
if (require.main === module)
    main().catch(error => { console.error(error); process.exitCode = 1; });

module.exports = { amazonessService, readDeck };
