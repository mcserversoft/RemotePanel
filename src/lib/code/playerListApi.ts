import axiosClient from './axiosClient';
import { get } from 'svelte/store';
import { selectedServerId, servers } from './global';
import { hasPermission, Permission } from './permissions';
import { fetchFreshPlayerList, listCommandForServerType, buildPlayerActionCommand, type PlayerAction, type PlayerListSnapshot } from './playerList';

export function getOnlinePlayers(serverId: string, serverType: string, signal: AbortSignal): Promise<PlayerListSnapshot> {
    const checkPermissions = () => {
        if (!serverId || !hasPermission(Permission.viewConsole, serverId) ||
            !hasPermission(Permission.useConsole, serverId)) {
            throw new Error('View Console and Use Console permissions are required.');
        }
    };
    const path = '/api/v2/servers/' + encodeURIComponent(serverId);
    return fetchFreshPlayerList({
        async readConsole(signal) {
            checkPermissions();
            const response = await axiosClient().get(path + '/console', {
                params: { amountOfLines: 200, reversed: false, takeFromBeginning: false },
                timeout: 5000,
                signal
            });
            if (response?.status !== 200 || !Array.isArray(response.data) ||
                !response.data.every(line => typeof line === 'string')) {
                throw new Error('Could not read the server console.');
            }
            return response.data;
        },
        async sendList(signal) {
            checkPermissions();
            // The console's chat-mode setting must never turn this into a public chat message.
            const response = await axiosClient().post(path + '/execute/command',
                JSON.stringify({ command: listCommandForServerType(serverType) }),
                { timeout: 5000, signal, headers: { 'Content-Type': 'application/json' } }
            );
            if (response?.status !== 200) throw new Error('Could not request the player list.');
        }
    }, signal);
}

/** Sends one explicit user-confirmed player command through the existing authenticated MCSS endpoint.
 * HTTP 200 confirms submission, not the in-game effect, so the caller must not claim execution succeeded.
 */
export async function executePlayerAction(
    serverId: string, action: PlayerAction, name: string, reason: string, signal: AbortSignal
): Promise<void> {
    const server = get(servers).find(s => s.serverId === serverId);
    if (signal.aborted || !server || get(selectedServerId) !== serverId || server.status !== 1) {
        throw new Error('Selected server is no longer online.');
    }
    if (!hasPermission(Permission.viewConsole, serverId) || !hasPermission(Permission.useConsole, serverId)) {
        throw new Error('View Console and Use Console permissions are required.');
    }
    const command = buildPlayerActionCommand(server.type, action, name, reason);
    const response = await axiosClient().post(
        '/api/v2/servers/' + encodeURIComponent(serverId) + '/execute/command',
        JSON.stringify({ command }),
        { timeout: 5000, signal, headers: { 'Content-Type': 'application/json' } }
    );
    if (response?.status !== 200) throw new Error('MCSS did not confirm the command submission.');
}
