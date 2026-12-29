/** Current names reconstructed from Minecraft login/logout events. */
export interface PlayerListSnapshot {
    count: number;
    limit: number | null;
    names: string[];
    complete: boolean;
}

// Accept vanilla/Paper console prefixes, not player chat, plugin messages or partial lists.
const logPrefix = /^(?:\[\d{2}:\d{2}:\d{2}\]\s*\[Server thread\/INFO\]:\s*|\[\d{2}:\d{2}:\d{2} INFO\]:\s*|\[INFO\]\s*)/;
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

/** Return only new console entries; a missing overlap requires a history replay. */
export function newConsoleLines(before: string[], after: string[]): string[] | null {
    if (!before.length) return after;
    for (let overlap = Math.min(before.length, after.length); overlap > 0; overlap--) {
        if (before.slice(-overlap).every((line, index) => line === after[index])) {
            return after.slice(overlap);
        }
    }
    return null;
}

export interface PlayerTrackingState {
    names: Map<string, string>;
    hasSessionStart: boolean;
}

export interface PlayerCountSample {
    count: number;
    limit: number;
    startDate: number;
}

export function newPlayerTrackingState(): PlayerTrackingState {
    return { names: new Map(), hasSessionStart: false };
}

// Only standard server-origin events are accepted. Authentication attempts and chat
// lookalikes must never add players, and duplicate login/join lines are idempotent.
export function applyPlayerEvents(state: PlayerTrackingState, lines: string[]): PlayerTrackingState {
    const names = new Map(state.names);
    let hasSessionStart = state.hasSessionStart;
    for (const line of lines) {
        const message = consoleMessage(line);
        if (/^(?:Starting minecraft server version \S+|Stopping server)$/i.test(message)) {
            names.clear();
            hasSessionStart = true;
            continue;
        }
        const join = /^([A-Za-z0-9_]{1,16})(?: \(formerly known as [A-Za-z0-9_]{1,16}\))? joined the game$/.exec(message) ??
            /^([A-Za-z0-9_]{1,16})\[[^\]\r\n]+\] logged in with entity id -?\d+ at \(/.exec(message);
        if (join) {
            names.set(join[1].toLowerCase(), join[1]);
            continue;
        }
        const leave = /^([A-Za-z0-9_]{1,16}) left the game$/.exec(message) ??
            /^([A-Za-z0-9_]{1,16}) lost connection: /.exec(message);
        if (leave) names.delete(leave[1].toLowerCase());
    }
    return { names, hasSessionStart };
}

export function playerTrackingSnapshot(state: PlayerTrackingState, stats: PlayerCountSample | null): PlayerListSnapshot {
    const names = [...state.names.values()].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }));
    return {
        names, count: stats?.count ?? names.length, limit: stats?.limit ?? null,
        // Stats cannot identify names, but a disagreement means the list is not verified.
        complete: stats ? names.length === stats.count : state.hasSessionStart
    };
}
