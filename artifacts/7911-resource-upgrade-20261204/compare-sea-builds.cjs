'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const root = 'C:/srvpro2-trial';
const stage = path.join(root, 'resource-update-20261204');
const bundle = path.join(stage, 'sea-bundle');
const { loadEngine } = require(path.join(bundle, 'skills/ygo-deck-analyze/scripts/search-hand.cjs'));
const sea = path.join(bundle, 'ygo-windbot/sea');
const { readSeaDeck } = require(path.join(sea, 'live-server.cjs'));
const { C } = require(path.join(sea, 'policy.cjs'));
const { run, meetsTarget } = require(path.join(sea, 'engine-fixture.cjs'));

async function main() {
    const original = readSeaDeck();
    const engines = [
        ['formal-id baseline', null, null],
        ['third Lagoon over second Spirit Wave', 40366667, C.lagoon],
        ['third Whirlpool over second Spirit Wave', 40366667, C.whirl],
    ];
    const decks = engines.map(([name, cut, add]) => {
        const deck = structuredClone(original);
        if (cut) {
            const slot = deck.main.lastIndexOf(cut);
            assert(slot >= 0);
            assert(deck.main.filter(id => id === add).length < 3);
            deck.main[slot] = add;
        }
        return { name, deck, net: 0, full: 0, blank: 0, complete: 0, failed: 0, trials: [] };
    });
    const engine = await loadEngine(root, [path.join(stage, 'candidate')]);
    try {
        for (let i = 0; i < 32; i++) {
            const seed = 20261204 + i * 823;
            let random = seed;
            const indices = Array.from({length: original.main.length}, (_, index) => index);
            for (let p = indices.length - 1; p > 0; p--) {
                random = (Math.imul(random, 1664525) + 1013904223) >>> 0;
                const slot = Math.floor((random / 2 ** 32) * (p + 1));
                [indices[slot], indices[p]] = [indices[p], indices[slot]];
            }
            for (const trial of decks) {
                const deck = { ...trial.deck, main: indices.map(index => trial.deck.main[index]) };
                const hand = deck.main.slice(0, 5);
                const started = performance.now();
                try {
                    const opts = {seed, ...(i % 2 === 0 ? {} : {interrupt: C.ash}), abort: () => performance.now() - started > 3000};
                    const result = run(engine, deck, hand, opts);
                    const full = meetsTarget(result);
                    const value = result.points - result.enemyDraws;
                    trial.complete++;
                    trial.full += Number(full);
                    trial.blank += Number(value <= 0);
                    trial.net += value;
                    trial.trials.push({i, value, full, hit: result.used});
                } catch (e) {
                    trial.failed++;
                    trial.trials.push({i, error: e.message});
                }
            }
        }
        const fs = require('node:fs');
        fs.writeFileSync(path.join(stage, 'sea-build-comparison.json'), JSON.stringify({decks, engineErrors: [...engine.engineErrors]}, null, 2));
        console.log(JSON.stringify(decks.map(({name, net, full, blank, complete, failed}) => ({name, net, full, blank, complete, failed}))));
    } finally {
        engine.core.finalize();
    }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
