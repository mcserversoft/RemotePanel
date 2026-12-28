/** A complete snapshot from the Java Edition vanilla minecraft:list command. */
export interface PlayerListSnapshot {
    count: number;
    limit: number;
    names: string[];
}

// Accept vanilla/Paper console prefixes, not player chat, plugin messages or partial lists.
const logPrefix = /^(?:\[\d{2}:\d{2}:\d{2}\]\s*\[Server thread\/INFO\]:\s*|\[\d{2}:\d{2}:\d{2} INFO\]:\s*|\[INFO\]\s*)/;
const listLine = /^There are (\d+)\s*(?:of a max of|\/)\s*(\d+) players online:\s*(.*?)\s*$/;
const username = /^[A-Za-z0-9_]{1,16}$/;

/** Public skin lookup by validated Java username (no MCSS credentials or server ID). */
export function playerHeadUrl(name: string): string | null {
    if (!username.test(name)) return null;
    return 'https://mc-heads.net/avatar/' + encodeURIComponent(name) + '/64';
}

// Only Bukkit-derived servers guarantee the minecraft: command alias.
function commandPrefixForServerType(serverType: string): string {
    return /bukkit|spigot|paper|purpur|pufferfish|folia/i.test(serverType) ? 'minecraft:' : '';
}

export function listCommandForServerType(serverType: string): string {
    return commandPrefixForServerType(serverType) + 'list';
}

/** The only mutations the player menu can issue; all operate on one exact Java username. */
export const playerActions = {
    kick: {
        label: 'Kick player', command: 'kick', group: 'Moderation', reason: true, dangerous: true,
        description: 'Disconnects this player. They can reconnect.'
    },
    ban: {
        label: 'Ban player', command: 'ban', group: 'Moderation', reason: true, dangerous: true,
        description: 'Disconnects this player and prevents them from joining until their ban is removed.'
    },
    whitelistAdd: {
        label: 'Add to whitelist', command: 'whitelist add', group: 'Whitelist', reason: false, dangerous: false,
        description: 'Adds this account to the whitelist. Does not enable the whitelist.'
    },
    whitelistRemove: {
        label: 'Remove from whitelist', command: 'whitelist remove', group: 'Whitelist', reason: false, dangerous: false,
        description: 'Removes this account from the whitelist. They may lose access if the whitelist is enabled.'
    },
    op: {
        label: 'Grant operator (OP)', command: 'op', group: 'Permissions', reason: false, dangerous: true,
        description: 'Gives this player powerful administrative permissions inside Minecraft.'
    },
    deop: {
        label: 'Revoke operator (OP)', command: 'deop', group: 'Permissions', reason: false, dangerous: false,
        description: 'Removes this player’s operator permissions.'
    }
} as const;
export type PlayerAction = keyof typeof playerActions;

export function buildPlayerActionCommand(serverType: string, action: PlayerAction, name: string, reason = ''): string {
    if (!Object.prototype.hasOwnProperty.call(playerActions, action)) throw new Error('Unsupported player action.');
    // Full validation is repeated here, not just in the UI: no selectors, whitespace or injected commands.
    if (!username.test(name)) throw new Error('Invalid Java player name.');
    const option = playerActions[action];
    if (reason.length > 120 || /[\u0000-\u001f\u007f\u0080-\u009f\u2028\u2029]/.test(reason)) {
        throw new Error('Use a single-line reason of at most 120 characters.');
    }
    const cleanReason = reason.trim();
    if (!option.reason && cleanReason) throw new Error('This action does not accept a reason.');
    // No leading slash and no console chat-mode transformation; the command is exactly one line.
    return commandPrefixForServerType(serverType) + option.command + ' ' + name +
        (cleanReason && option.reason ? ' ' + cleanReason : '');
}

function consoleMessage(line: string): string {
    return line.replace(/\u001b\[[0-9;]*m/g, '').replace(/§[0-9a-fk-or]/gi, '')
        // Newer Paper wraps command feedback and announcements in 'System chat:'.
        .trim().replace(logPrefix, '').replace(/^System chat:\s*/, '');
}

export function parsePlayerList(line: string): PlayerListSnapshot | null {
    const match = listLine.exec(consoleMessage(line));
    if (!match) return null;
    const count = Number(match[1]);
    const limit = Number(match[2]);
    if (!Number.isSafeInteger(count) || !Number.isSafeInteger(limit)) return null;
    const names = match[3] ? match[3].split(',').map(name => name.trim()) : [];
    if (names.length !== count || !names.every(name => username.test(name)) ||
        new Set(names.map(name => name.toLowerCase())).size !== count) return null;
    return { count, limit, names: names.sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' })) };
}

/** Only trust entries after the pre-command log snapshot; unknown continuity fails closed. */
export function newConsoleLines(before: string[], after: string[]): string[] | null {
    if (!before.length) return after;
    for (let overlap = Math.min(before.length, after.length); overlap > 0; overlap--) {
        if (before.slice(-overlap).every((line, index) => line === after[index])) {
            return after.slice(overlap);
        }
    }
    return null;
}

/** Join/leave lines are only a signal to query the authoritative list, never a source of player names. */
export function hasPlayerConnectionChange(lines: string[], snapshot: PlayerListSnapshot | null): boolean {
    const changes = new Map<string, boolean>();
    for (const line of lines) {
        const match = /^([A-Za-z0-9_]{1,16}) (joined|left) the game$/.exec(consoleMessage(line));
        if (match) changes.set(match[1].toLowerCase(), match[2] === 'joined');
    }
    if (!snapshot) return changes.size > 0;
    const online = new Set(snapshot.names.map(name => name.toLowerCase()));
    // Coalesce a burst of events, and ignore events a previous list query has already accounted for.
    return [...changes].some(([name, joined]) => online.has(name) !== joined);
}

export interface PlayerListTransport {
    readConsole(signal: AbortSignal): Promise<string[]>;
    sendList(signal: AbortSignal): Promise<void>;
}

function pause(ms: number, signal: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
        if (signal.aborted) { reject(new Error('Cancelled')); return; }
        const onAbort = () => { clearTimeout(timer); reject(new Error('Cancelled')); };
        const timer = setTimeout(() => {
            signal.removeEventListener('abort', onAbort);
            resolve();
        }, ms);
        signal.addEventListener('abort', onAbort, { once: true });
    });
}

export async function fetchFreshPlayerList(
    transport: PlayerListTransport,
    signal: AbortSignal,
    options = { attempts: 10, delayMs: 650 }
): Promise<PlayerListSnapshot> {
    const before = await transport.readConsole(signal);
    if (signal.aborted) throw new Error('Cancelled');
    await transport.sendList(signal);
    for (let attempt = 0; attempt < options.attempts; attempt++) {
        await pause(options.delayMs, signal);
        const after = await transport.readConsole(signal);
        if (signal.aborted) throw new Error('Cancelled');
        const additions = newConsoleLines(before, after);
        // Prefer the latest complete reply; never invent names from statistics or old logs.
        for (const entry of (additions ?? []).slice().reverse()) {
            const result = parsePlayerList(entry);
            if (result) return result;
        }
    }
    throw new Error('No fresh Java player list received. Check that the list command works in the server console.');
}
