'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const P = require('ygopro-msg-encode');

const [archive, traceFile, stage] = process.argv.slice(2);
const scenes = JSON.parse(fs.readFileSync(path.join(archive, 'fixed.inputs.json'), 'utf8')).scenes;
const map = JSON.parse(fs.readFileSync(path.join(stage, 'candidate-decks/card-id-migration.json')));
const currentId = code => map[code]?.id ?? code;
const trace = new Map();
for (const line of fs.readFileSync(traceFile, 'utf8').split(/\r?\n/)) {
    const event = line.match(/\] (game|response|modified) (\d+) (.+)$/);
    if (!event) continue;
    const [, key, id, payload] = event;
    if (Number(id) > scenes.length) continue;
    const stream = trace.get(id) ?? [];
    trace.set(id, stream);
    stream.push([key, payload]);
}
assert.equal(trace.size, scenes.length);

function collect(events, opener, examples) {
    const chains = new Map();
    let turn = 0, solving = 0, message;
    const decisions = new Map();
    for (const [event, data] of events) {
        if (event === 'game') {
            const bytes = Buffer.from(data, 'base64');
            const header = Buffer.alloc(2);
            header.writeUInt16LE(bytes.length);
            message = new P.YGOProStocGameMsg().fromFullPayload(Buffer.concat([header, bytes])).msg;
            if (message instanceof P.YGOProMsgNewTurn) turn++;
            if (message instanceof P.YGOProMsgChaining) chains.set(message.chainCount, message);
            if (message instanceof P.YGOProMsgChainSolving) solving = message.chainCount;
            if (message instanceof P.YGOProMsgChainEnd) { chains.clear(); solving = 0; }
        } else {
            const [sequence, prompt, response] = data.split(' ');
            if (prompt !== 'SelectCard' || turn !== 1 || !(message instanceof P.YGOProMsgSelectCard)) continue;
            if (event === 'modified' && decisions.has(sequence)) {
                decisions.get(sequence).response = response;
                continue;
            }
            const chain = chains.get(solving);
            if (!chain || chain.controller !== 0 || message.player !== 0 || message.min !== 1 ||
                message.max !== 1 || !message.cards.every(card => card.controller === 0 && card.location === 1)) continue;
            const legal = [...new Set(message.cards.map(card => currentId(card.code)))];
            if (legal.length < 2) continue;
            decisions.set(sequence, {chain, cards: message.cards, legal, response});
        }
    }
    for (const choice of decisions.values()) {
        const bytes = Buffer.from(choice.response, 'base64');
        if (bytes[0] !== 1 || bytes.length !== 2) continue;
        const selected = currentId(choice.cards[bytes[1]]?.code);
        assert(choice.legal.includes(selected));
        const context = opener + ':' + currentId(choice.chain.code);
        const rows = examples.get(context) ?? [];
        examples.set(context, rows);
        rows.push({opener, effect: currentId(choice.chain.code), selected, legal: choice.legal});
    }
}

const examples = new Map();
for (const [id, events] of trace) {
    const scene = scenes[Number(id) - 1];
    const opener = scene.id === 'double-curse' ? scene.id : currentId(scene.decks[0].main[0]);
    collect(events, opener, examples);
}
const modelFile = path.join(stage, 'amazon-candidate/Models/Amazoness.turn-ranker.json');
const model = JSON.parse(fs.readFileSync(modelFile, 'utf8'));
const labels = [];
for (const rows of examples.values()) {
    if (new Set(rows.map(row => row.selected)).size !== 1) continue;
    const {opener, effect, selected} = rows[0];
    if (!Object.values(map).some(({id}) => id === effect || id === selected)) continue;
    const key = 'csharp:amazon:opening-cherubini:' + opener + ':1:SelectCard:' + selected + ':0:1:*:effect:' + effect;
    labels.push({opener, effect, selected, support: rows.length, key});
    model.weights[key] = (model.weights[key] ?? 0) + 8;
}
assert(labels.length);
fs.writeFileSync(path.join(stage, 'amazon-target-witnesses.json'), JSON.stringify(labels, null, 2));
fs.writeFileSync(path.join(stage, 'amazon-target-ranker.json'), JSON.stringify(model));
console.log(JSON.stringify({labels: labels.length}));
