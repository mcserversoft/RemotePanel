/** Current names reconstructed from Minecraft login/logout events. */
export interface PlayerListSnapshot {
    count: number;
    limit: number | null;
    names: string[];
    floodgateUuids: Map<string, string>;
    complete: boolean;
}

// Accept vanilla/Paper console prefixes, not player chat, plugin messages or partial lists.
const logPrefix = /^(?:\[\d{2}:\d{2}:\d{2}\]\s*\[[^\]\r\n]+\/INFO\]:?\s*|\[\d{2}:\d{2}:\d{2} INFO\]:?\s*|\[INFO\]:?\s*)/;
const username = /^[A-Za-z0-9_]{1,16}$/;
// Floodgate's default prefix is '.', but servers can configure other prefixes.
// Restrict the entire target to safe characters; never accept selectors, quotes,
// command separators, control characters or backslashes. Spaces require UUID evidence.
const extendedUsername = /^[A-Za-z0-9_.+*~!#$%^&= -]{1,64}$/;
const floodgateUuid = /^00000000-0000-0000-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isFloodgateUuid(uuid: string | undefined): uuid is string {
    return typeof uuid === 'string' && floodgateUuid.test(uuid) && uuid !== '00000000-0000-0000-0000-000000000000';
}

function isPlayerName(name: string, uuid?: string): boolean {
    if (username.test(name)) return true;
    if (!extendedUsername.test(name) || name.trim() !== name || !/[A-Za-z0-9_]/.test(name)) return false;
    if (isFloodgateUuid(uuid)) return true;
    // Recognize common non-alphanumeric prefixes even if Floodgate's UUID line is absent.
    return !name.includes(' ') && /^[.+*~!#$%^&=-][A-Za-z0-9_.+*~!#$%^&=-]+$/.test(name);
}

/** Prefer known Floodgate UUIDs for Bedrock heads; never guess a Java account by removing its prefix. */
export function playerHeadUrl(name: string, uuid?: string): string | null {
    const identifier = isFloodgateUuid(uuid) && isPlayerName(name, uuid) ? uuid : username.test(name) ? name : null;
    return identifier ? 'https://mc-heads.net/avatar/' + encodeURIComponent(identifier) + '/64' : null;
}

// Only Bukkit-derived servers guarantee the minecraft: command alias.
function commandPrefixForServerType(serverType: string): string {
    return /bukkit|spigot|paper|purpur|pufferfish|folia/i.test(serverType) ? 'minecraft:' : '';
}

/** The only mutations the player menu can issue; all operate on one exact Java or Floodgate username. */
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

export function buildPlayerActionCommand(serverType: string, action: PlayerAction, name: string, reason = '', uuid?: string): string {
    if (!Object.prototype.hasOwnProperty.call(playerActions, action)) throw new Error('Unsupported player action.');
    // Full validation is repeated here, not just in the UI: no selectors, whitespace or injected commands.
    if (!isPlayerName(name, uuid)) throw new Error('Invalid player name.');
    const option = playerActions[action];
    if (reason.length > 120 || /[\u0000-\u001f\u007f\u0080-\u009f\u2028\u2029]/.test(reason)) {
        throw new Error('Use a single-line reason of at most 120 characters.');
    }
    const cleanReason = reason.trim();
    if (!option.reason && cleanReason) throw new Error('This action does not accept a reason.');
    // No leading slash and no console chat-mode transformation; the command is exactly one line.
    // Preserve the full Floodgate name and quote it as one literal command argument.
    const target = username.test(name) ? name : '"' + name + '"';
    return commandPrefixForServerType(serverType) + option.command + ' ' + target +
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
    floodgateUuids: Map<string, string>;
    hasSessionStart: boolean;
}

export interface PlayerCountSample {
    count: number;
    limit: number;
    startDate: number;
}

export function newPlayerTrackingState(): PlayerTrackingState {
    return { names: new Map(), floodgateUuids: new Map(), hasSessionStart: false };
}

// Only standard server-origin events are accepted. Authentication attempts and chat
// lookalikes must never add players, and duplicate login/join lines are idempotent.
export function applyPlayerEvents(state: PlayerTrackingState, lines: string[]): PlayerTrackingState {
    const names = new Map(state.names);
    const floodgateUuids = new Map(state.floodgateUuids);
    let hasSessionStart = state.hasSessionStart;
    for (const line of lines) {
        const message = consoleMessage(line);
        if (/^(?:Starting minecraft server version \S+|Stopping server)$/i.test(message)) {
            names.clear();
            floodgateUuids.clear();
            hasSessionStart = true;
            continue;
        }
        // Floodgate authentication can succeed before the player enters the game.
        // Store the UUID for identity/skin resolution, but wait for an actual server login/join.
        const identity = /^UUID of player (.{1,64}?) is ([0-9a-f-]{36})$/i.exec(message) ??
            /^\[floodgate\]:? Floodgate player (?:who is )?logged in as (.{1,64}?) joined \(UUID: ([0-9a-f-]{36})\)$/i.exec(message);
        if (identity) {
            const [, name, uuid] = identity;
            if (isFloodgateUuid(uuid) && isPlayerName(name, uuid)) floodgateUuids.set(name.toLowerCase(), uuid.toLowerCase());
            continue;
        }
        const join = /^(.{1,64}?)(?: \(formerly known as [^()\r\n]{1,64}\))? joined the game$/.exec(message) ??
            /^(.{1,64}?)\[[^\r\n]+\] logged in with entity id -?\d+ at \(/.exec(message);
        if (join) {
            const name = join[1], key = name.toLowerCase();
            if (isPlayerName(name, floodgateUuids.get(key))) names.set(key, name);
            continue;
        }
        const leave = /^(.{1,64}?) left the game$/.exec(message) ??
            /^(.{1,64}?) lost connection: /.exec(message) ??
            /^\[floodgate\]:? Floodgate player (?:who is )?logged in as (.{1,64}?) disconnected$/i.exec(message);
        if (leave) {
            const key = leave[1].toLowerCase();
            names.delete(key);
            floodgateUuids.delete(key);
        }
    }
    return { names, floodgateUuids, hasSessionStart };
}

export function playerTrackingSnapshot(state: PlayerTrackingState, stats: PlayerCountSample | null): PlayerListSnapshot {
    const names = [...state.names.values()].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }));
    return {
        names, floodgateUuids: new Map([...state.floodgateUuids].filter(([key]) => state.names.has(key))),
        count: stats?.count ?? names.length, limit: stats?.limit ?? null,
        // Stats cannot identify names, but a disagreement means the list is not verified.
        complete: stats ? names.length === stats.count : state.hasSessionStart
    };
}
