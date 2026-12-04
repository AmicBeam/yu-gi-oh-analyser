const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = 'C:/srvpro2-trial';
const stage = path.join(root, 'resource-update-20261204', 'candidate');
const { CardLoadWorker } = require(path.join(root, 'dist/src/ygopro/card-load-worker'));
const coreApi = require(path.join(root, 'node_modules/koishipro-core.js'));
const samples = [100274201, 100274027, 70612015, 5837376, 31321471];

async function main() {
    const before = await new CardLoadWorker([path.join(root, 'ygopro')]).load();
    const next = await new CardLoadWorker([stage]).load();
    assert.deepEqual(next.failedFiles, []);
    const readScript = await coreApi.DirScriptReaderEx(stage);
    const core = await coreApi.createOcgcoreWrapper();
    const errors = [];
    core.setCardReader(next.cardStorage.toCardReader());
    core.setScriptReader(readScript);
    core.messageHandlers.push((duel, message, type) => errors.push({ message, type }));
    const mapping = JSON.parse(fs.readFileSync(path.join(stage, '..', 'card-id-migration.json'), 'utf8'));
    for (const [previous, card] of Object.entries(mapping)) {
        assert(!next.cardStorage.readCard(Number(previous)), 'Unexpected retired card ' + previous);
        assert(next.cardStorage.readCard(card.id), 'Missing formal card ' + card.id);
        assert(readScript('./script/c' + card.id + '.lua'), 'Missing formal script ' + card.id);
    }
    for (const file of ['AI_Amazoness.ydk', 'AI_SeaSeaSea.ydk']) {
        const deck = fs.readFileSync(path.join(stage, '..', file), 'utf8');
        for (const code of deck.match(/^\d+(?=\r?$)/gm)) {
            assert(next.cardStorage.readCard(Number(code)), 'Missing deck card ' + code + ' in ' + file);
        }
    }
    const duel = core.createDuelV2([1, 2, 3, 4, 5, 6, 7, 8]);
    try {
        for (const file of ['patches/entry.lua', 'constant.lua', 'utility.lua', 'procedure.lua']) {
            duel.preloadScript('./script/' + file);
        }
        for (const id of samples) {
            assert(!before.cardStorage.readCard(id), 'Expected a newly available card ' + id);
            assert(next.cardStorage.readCard(id), 'Missing database entry ' + id);
            assert(readScript('./script/c' + id + '.lua'), 'Missing script ' + id);
            duel.newCard({code: id, player: 0, owner: 0, location: 4, sequence: 0, position: 1});
        }
        assert.deepEqual(errors, []);
    } finally {
        duel.endDuel();
    }
    console.log(JSON.stringify({before: before.cardStorage.size, after: next.cardStorage.size, dbCount: next.dbCount, formalIds: Object.keys(mapping).length, samples}));
}

main().catch(error => { console.error(error); process.exitCode = 1; });
