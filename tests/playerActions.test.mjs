import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPlayerActionCommand, playerActions } from '../src/lib/code/playerList.ts';

test('builds every supported action for Vanilla and Bukkit-derived servers', () => {
    const commands = {
        kick: 'kick Alex', ban: 'ban Alex', whitelistAdd: 'whitelist add Alex',
        whitelistRemove: 'whitelist remove Alex', op: 'op Alex', deop: 'deop Alex'
    };
    assert.deepEqual(Object.keys(playerActions), Object.keys(commands));
    for (const [action, expected] of Object.entries(commands)) {
        assert.equal(buildPlayerActionCommand('Vanilla', action, 'Alex'), expected);
        assert.equal(buildPlayerActionCommand('Paper', action, 'Alex'), 'minecraft:' + expected);
        assert.equal(buildPlayerActionCommand('Purpur', action, 'Alex'), 'minecraft:' + expected);
    }
});
test('kick and ban accept a single optional reason, preserving spaces and normal German text', () => {
    assert.equal(buildPlayerActionCommand('Paper', 'kick', 'Alex', '  Bitte Regeln beachten!  '), 'minecraft:kick Alex Bitte Regeln beachten!');
    assert.equal(buildPlayerActionCommand('Vanilla', 'ban', 'Steve_123', 'Störung und Beleidigung'), 'ban Steve_123 Störung und Beleidigung');
    assert.equal(buildPlayerActionCommand('Paper', 'kick', 'Alex', '   '), 'minecraft:kick Alex');
    assert.throws(() => buildPlayerActionCommand('Paper', 'whitelistAdd', 'Alex', 'not allowed'), /does not accept/);
});
test('rejects unsupported actions, selectors, and player-name command injection', () => {
    for (const action of ['stop', 'ban-ip', 'constructor', '__proto__', 'kick Alex']) {
        assert.throws(() => buildPlayerActionCommand('Vanilla', action, 'Alex'), /Unsupported/);
    }
    for (const username of ['', '@a', '@e', 'Alex Steve', 'Alex\nkick', 'Alex\n', 'Alex\r', 'Alex\u2028', 'Alex;op', 'Alex\t', '12345678901234567']) {
        assert.throws(() => buildPlayerActionCommand('Paper', 'ban', username), /Invalid Java player name/);
    }
});
test('rejects multiline, control-character and oversized reasons before submission', () => {
    for (const reason of ['test\nstop', 'test\rstop', 'test\u2028stop', 'test\tstop', 'test\u0000stop', 'x'.repeat(121)]) {
        assert.throws(() => buildPlayerActionCommand('Vanilla', 'kick', 'Alex', reason), /single-line reason/);
    }
    assert.equal(buildPlayerActionCommand('Paper', 'ban', 'Alex', 'x'.repeat(120)), 'minecraft:ban Alex ' + 'x'.repeat(120));
});
