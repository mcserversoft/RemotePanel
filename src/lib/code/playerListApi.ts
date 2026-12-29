import axiosClient from './axiosClient';
import { get } from 'svelte/store';
import { selectedServerId, servers } from './global';
import { hasPermission, Permission } from './permissions';
import { buildPlayerActionCommand, type PlayerAction } from './playerList';

export const playerConsoleWindow = 200;

/** Read-only tracker: initial history and bounded recent entries; never sends a server command. */
export async function readPlayerConsole(serverId: string, fullHistory: boolean, signal: AbortSignal): Promise<string[]> {
    if (!serverId || !hasPermission(Permission.viewConsole, serverId)) {
        throw new Error('View Console permission is required.');
    }
    const response = await axiosClient().get('/api/v2/servers/' + encodeURIComponent(serverId) + '/console', {
        params: { amountOfLines: fullHistory ? -1 : playerConsoleWindow, reversed: false, takeFromBeginning: fullHistory },
        timeout: fullHistory ? 15000 : 5000,
        signal
    });
    if (response?.status !== 200 || !Array.isArray(response.data) || !response.data.every(line => typeof line === 'string')) {
        throw new Error('Could not read the server console.');
    }
    return response.data;
}

/** Sends one explicit user-confirmed player command through the existing authenticated MCSS endpoint.
 * HTTP 200 confirms submission, not the in-game effect, so the caller must not claim execution succeeded.
 */
export async function executePlayerAction(
    serverId: string, action: PlayerAction, name: string, reason: string, signal: AbortSignal, uuid?: string
): Promise<void> {
    const server = get(servers).find(s => s.serverId === serverId);
    if (signal.aborted || !server || get(selectedServerId) !== serverId || server.status !== 1) {
        throw new Error('Selected server is no longer online.');
    }
    if (!hasPermission(Permission.viewConsole, serverId) || !hasPermission(Permission.useConsole, serverId)) {
        throw new Error('View Console and Use Console permissions are required.');
    }
    const command = buildPlayerActionCommand(server.type, action, name, reason, uuid);
    const response = await axiosClient().post(
        '/api/v2/servers/' + encodeURIComponent(serverId) + '/execute/command',
        JSON.stringify({ command }),
        { timeout: 5000, signal, headers: { 'Content-Type': 'application/json' } }
    );
    if (response?.status !== 200) throw new Error('MCSS did not confirm the command submission.');
}
