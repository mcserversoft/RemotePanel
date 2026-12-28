import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePlayerList, newConsoleLines, fetchFreshPlayerList, listCommandForServerType, playerHeadUrl } from '../src/lib/code/playerList.ts';

const list = (n, names) => '[14:20:00] [Server thread/INFO]: There are ' + n + ' of a max of 20 players online: ' + names;
test('parses vanilla, Paper, empty servers and sorts names', () => {
    assert.deepEqual(parsePlayerList(list(3, 'zeta, Alpha, steve_1')), { count: 3, limit: 20, names: ['Alpha', 'steve_1', 'zeta'] });
    assert.deepEqual(parsePlayerList('[14:20:01 INFO]: There are 0 of a max of 20 players online: '), { count: 0, limit: 20, names: [] });
});
test('parses the System chat prefix used by newer Paper console output', () => {
    assert.deepEqual(parsePlayerList('[12:05:26 INFO]: System chat: There are 1 of a max of 20 players online: Alex'), { count: 1, limit: 20, names: ['Alex'] });
    assert.deepEqual(parsePlayerList('[12:03:13 INFO]: System chat: There are 0 of a max of 20 players online:'), { count: 0, limit: 20, names: [] });
    assert.deepEqual(parsePlayerList('[12:05:27] [Server thread/INFO]: System chat: There are 2 of a max of 20 players online: Steve, Alex'), { count: 2, limit: 20, names: ['Alex', 'Steve'] });
    assert.deepEqual(parsePlayerList('System chat: There are 1 of a max of 20 players online: Alex'), { count: 1, limit: 20, names: ['Alex'] });
});
test('selects the appropriate command for vanilla and Bukkit-derived servers', () => {
    for (const type of ['Vanilla', 'Fabric', 'Forge', 'Unknown']) assert.equal(listCommandForServerType(type), 'list');
    for (const type of ['Paper', 'PaperSpigot', 'Purpur', 'CraftBukkit']) assert.equal(listCommandForServerType(type), 'minecraft:list');
    assert.deepEqual(parsePlayerList('There are 1/20 players online: Alex'), { count: 1, limit: 20, names: ['Alex'] });
});
test('rejects chat lookalikes, partial lists and duplicate names', () => {
    for (const line of ['[14:20:00] [Server thread/INFO]: <Alex> There are 1 of a max of 20 players online: Alex', '[14:20:00 INFO]: <Alex> System chat: There are 1 of a max of 20 players online: Alex', '[14:20:00 INFO]: System chat: <Alex> There are 1 of a max of 20 players online: Alex', '[14:20:00 INFO]: [Plugin] System chat: There are 1 of a max of 20 players online: Alex', list(2, 'Alex'), list(2, 'Alex, alex'), list(1, '<img>'), list(0, 'Alex')])
        assert.equal(parsePlayerList(line), null);
});
test('returns only new rows even after the bounded log rotates', () => {
    assert.deepEqual(newConsoleLines(['a', 'b', 'c'], ['b', 'c', 'd']), ['d']);
    assert.deepEqual(newConsoleLines(['a', 'b'], ['a', 'b']), []);
    assert.deepEqual(newConsoleLines([], ['a']), ['a']);
    assert.equal(newConsoleLines(['a'], ['b']), null);
});
test('waits for new response, not the previously cached list', async () => {
    const old = list(1, 'OldPlayer');
    const fresh = '[14:20:01 INFO]: System chat: There are 2 of a max of 20 players online: Steve, Alex';
    const reads = [[old, 'log'], [old, 'log'], ['log', fresh]];
    let commands = 0;
    const result = await fetchFreshPlayerList({
        readConsole: async () => reads.shift(),
        sendList: async () => { commands++; }
    }, new AbortController().signal, { attempts: 3, delayMs: 0 });
    assert.deepEqual(result, { count: 2, limit: 20, names: ['Alex', 'Steve'] });
    assert.equal(commands, 1);
});
test('does not present old names on timeout or lost log continuity', async () => {
    const old = list(1, 'OldPlayer');
    const calls = [[old, 'log'], [old, 'log'], [list(1, 'PossiblyStale')]];
    await assert.rejects(fetchFreshPlayerList({
        readConsole: async () => calls.shift(), sendList: async () => {}
    }, new AbortController().signal, { attempts: 2, delayMs: 0 }), /No fresh Java player list/);
});
test('cancellation prevents command after initial console read', async () => {
    const ctrl = new AbortController();
    await assert.rejects(fetchFreshPlayerList({
        readConsole: async () => { ctrl.abort(); return []; },
        sendList: async () => { assert.fail('must not send command'); }
    }, ctrl.signal, { attempts: 1, delayMs: 0 }), /Cancelled/);
});
test('cancellation during wait prevents further console requests', async () => {
    const ctrl = new AbortController();
    let reads = 0;
    await assert.rejects(fetchFreshPlayerList({
        readConsole: async () => { reads++; return []; },
        sendList: async () => { setTimeout(() => ctrl.abort(), 5); }
    }, ctrl.signal, { attempts: 2, delayMs: 100 }), /Cancelled/);
    assert.equal(reads, 1);
});

test('builds HTTPS head URLs only for valid Java usernames', () => {
    assert.equal(playerHeadUrl('Alex_123'), 'https://mc-heads.net/avatar/Alex_123/64');
    assert.equal(playerHeadUrl('x'.repeat(16)), 'https://mc-heads.net/avatar/' + 'x'.repeat(16) + '/64');
    for (const name of ['', 'x'.repeat(17), '../../test', 'name?token=abc', 'a/b', '<img>', 'hello world', 'a\n']) {
        assert.equal(playerHeadUrl(name), null);
    }
});
