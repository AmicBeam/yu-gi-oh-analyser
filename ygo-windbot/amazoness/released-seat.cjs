'use strict';

const { spawn } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const net = require('node:net');
const path = require('node:path');
const P = require('ygopro-msg-encode');

async function listen(server) {
    return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', () => resolve(server.address().port));
    });
}

async function startRelease(runtime, model, library) {
    let pending;
    const games = net.createServer(socket => {
        const setup = pending;
        pending = null;
        if (!setup) return socket.destroy();
        setup.accept(socket);
    });
    const gamePort = await listen(games);
    const probe = net.createServer();
    const servicePort = await listen(probe);
    await new Promise(resolve => probe.close(resolve));
    const processHandle = spawn('mono', [path.join(runtime, 'AmazonessSeat.exe'), String(servicePort), String(gamePort),
        '--overlay', model], {
        cwd: runtime,
        env: { ...process.env, DYLD_LIBRARY_PATH: library },
        stdio: ['ignore', 'ignore', 'pipe'],
    });
    let diagnostic = '';
    processHandle.stderr.on('data', part => { diagnostic = (diagnostic + part).slice(-1600); });
    processHandle.on('error', error => { diagnostic = String(error); });
    const address = 'http://127.0.0.1:' + servicePort;
    const stop = () => { games.close(); processHandle.kill(); };
    let healthy = false;
    for (let i = 0; i < 100; i++) {
        try {
            const result = await fetch(address + '/healthz', {signal:AbortSignal.timeout(500)});
            healthy = result.ok && result.headers.get('amazoness-policy') === 'rescue-mirror-embedded';
            if (healthy) break;
        } catch {}
        if (processHandle.exitCode !== null) break;
        await new Promise(resolve => setTimeout(resolve, 50));
    }
    if (!healthy) {
        stop();
        throw Error('Release process did not report rescue-mirror-embedded: ' + diagnostic);
    }

    return {
        async open(seat, decks) {
            if (pending) throw Error('Previous released seat is still connecting');
            const password = 'AIJOIN#' + randomBytes(8).toString('hex').slice(0, 12);
            let wire;
            const connected = new Promise((resolve, reject) => {
                pending = { accept(socket) {
                    wire = socket;
                    socket.setNoDelay(true);
                    let data = Buffer.alloc(0), receive, failure;
                    const send = packet => socket.write(packet.toFullPayload());
                    const onMessage = msg => send(new P.YGOProStocGameMsg().fromPartial({msg:msg.playerView?.(seat)??msg}));
                    function fail(error) {
                        failure = error;
                        reject(error);
                        receive?.reject(error);
                        receive = null;
                    }
                    socket.on('error', fail);
                    socket.on('close', () => fail(Error('Released seat closed its duel connection: ' + diagnostic)));
                    socket.on('data', chunk => {
                        data = Buffer.concat([data, chunk]);
                        while (data.length >= 3 && data.length >= data.readUInt16LE(0) + 2) {
                            const length = data.readUInt16LE(0) + 2;
                            const packet = data.subarray(0, length);
                            data = data.subarray(length);
                            if (packet[2] === P.YGOProCtosJoinGame.identifier) {
                                send(new P.YGOProStocTypeChange().fromPartial({type:seat}));
                                const info = deck => ({deckCount:deck.main.length,extraCount:deck.extra.length});
                                onMessage(new P.YGOProMsgStart().fromPartial({playerType:seat,duelRule:5,
                                    startLp0:8000,startLp1:8000,player0:info(decks[0]),player1:info(decks[1])}));
                                resolve({ onMessage, close:()=>socket.destroy(), async choose(msg) {
                                    if (failure) throw failure;
                                    let timer;
                                    try {
                                        return await new Promise((resolve,reject) => {
                                            timer = setTimeout(() => { receive=null; reject(Error('Released seat timed out: ' + msg.constructor.name + ' ' + diagnostic)); }, 5000);
                                            receive={resolve,reject};
                                            onMessage(msg);
                                        });
                                    } finally { clearTimeout(timer); }
                                }});
                            } else if (packet[2] === P.YGOProCtosResponse.identifier) {
                                receive?.resolve(packet.subarray(3));
                                receive = null;
                            }
                        }
                    });
                }};
            });
            connected.catch(()=>{});
            let timer;
            try {
                const response = await fetch(address + '/?' + new URLSearchParams({deck:'Amazoness',password,version:'4962'}),
                    {signal:AbortSignal.timeout(6500)});
                if (!response.ok) throw Error('Release seat request: HTTP ' + response.status + ' ' + diagnostic);
                return await Promise.race([connected, new Promise((_,reject) => {
                    timer = setTimeout(() => reject(Error('Released seat did not join: ' + diagnostic)), 6500);
                })]);
            } catch (error) {
                pending = null;
                wire?.destroy();
                throw error;
            } finally { clearTimeout(timer); }
        },
        close: stop,
    };
}

module.exports = { startRelease };
