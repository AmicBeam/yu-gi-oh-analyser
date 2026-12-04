'use strict';

const { isMainThread } = require('node:worker_threads');

if (isMainThread) {
    const path = require('node:path');
    const { spawn } = require('node:child_process');
    const { WindBotProvider } = require(path.join(process.cwd(), 'dist/src/feats/windbot/windbot-provider.js'));
    const port = Number(process.env.RAISE_MOON_PORT || 2405);
    if (!Number.isInteger(port) || port < 1 || port > 65535)
        throw new Error('RAISE_MOON_PORT must be a TCP port');

    const join = WindBotProvider.prototype.requestWindbotJoin;
    WindBotProvider.prototype.requestWindbotJoin = function (room, name, options) {
        if (name && this.getBotByNameOrDeck(name)?.deck === 'RaiseMoon') {
            const routed = Object.create(this, { endpoint: { value: 'http://127.0.0.1:' + port } });
            return join.call(routed, room, name, options);
        }
        return join.call(this, room, name, options);
    };

    const cwd = path.join(__dirname, 'windbot');
    const exe = path.join(cwd, 'WindBot.exe');
    const args = ['ServerMode=true', 'ServerBind=127.0.0.1', 'ServerPort=' + port];
    const windows = process.platform === 'win32';
    const child = spawn(windows ? exe : 'mono', windows ? args : [exe, ...args], {
        cwd, stdio: 'inherit', windowsHide: true,
    });
    child.on('error', error => console.error('RaiseMoon WindBot start failed:', error.message));
    child.on('exit', (code, signal) => {
        if (code || signal) console.error('RaiseMoon WindBot exited:', code ?? signal);
    });
    process.once('exit', () => child.kill());
}
