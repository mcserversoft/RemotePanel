<script lang="ts">
    import { onMount, tick } from 'svelte';
    import { mdiAccountGroup, mdiChevronRight, mdiClose, mdiRefresh } from '@mdi/js';
    import Icon from '../elements/icon.svelte';
    import PlayerHead from './playerHead.svelte';
    import { showPlayerHeads } from '$lib/code/storage';
    import { executePlayerAction, readPlayerConsole, playerConsoleWindow } from '$lib/code/playerListApi';
    import { buildPlayerActionCommand, playerActions, applyPlayerEvents, newPlayerTrackingState, newConsoleLines, playerTrackingSnapshot, type PlayerCountSample, type PlayerAction, type PlayerListSnapshot } from '$lib/code/playerList';

    export let serverId: string;
    export let serverType: string;
    export let serverName: string;
    export let online: boolean;
    export let canManage: boolean;
    const refreshMs = 2000;
    let lastStats: PlayerCountSample | null = null;
    let lastConsole: string[] | null = null;
    let tracking = newPlayerTrackingState();
    let needsHistory = true;
    let sessionGeneration = 0;
    let snapshot: PlayerListSnapshot | null = null;
    let updatedAt: Date | null = null;
    let loading = false;
    let error = '';
    let autoRefresh = true;
    let controller: AbortController | null = null;
    let lastAttempt = 0;
    let active = false;

    const groups: { label: string; actions: PlayerAction[] }[] = [
        { label: 'Moderation', actions: ['kick', 'ban'] },
        { label: 'Whitelist', actions: ['whitelistAdd', 'whitelistRemove'] },
        { label: 'Permissions', actions: ['op', 'deop'] }
    ];

    let actionDialog: HTMLDialogElement;
    let selectedPlayer: string | null = null;
    let selectedAction: PlayerAction | null = null;
    let reason = '';
    let validationError = '';
    let actionError = '';
    let notice = '';
    let submitting = false;
    let actionController: AbortController | null = null;
    let cancelConfirmation: HTMLButtonElement;
    $: selectedPlayerOnline = !!(canManage && snapshot?.complete && selectedPlayer && snapshot.names.includes(selectedPlayer));

    async function refresh(fullHistory = true) {
        if (!active || !online || loading || submitting) return;
        loading = true;
        error = '';
        lastAttempt = Date.now();
        const request = new AbortController();
        const generation = sessionGeneration;
        controller = request;
        try {
            let rebuild = fullHistory || needsHistory || lastConsole === null;
            let lines = await readPlayerConsole(serverId, rebuild, request.signal);
            if (!active || request.signal.aborted || generation !== sessionGeneration) return;
            let additions = rebuild ? lines : newConsoleLines(lastConsole ?? [], lines);
            if (additions === null) {
                // The console rotated or the panel missed activity. Replay retained history instead of guessing.
                rebuild = true;
                lines = await readPlayerConsole(serverId, true, request.signal);
                if (!active || request.signal.aborted || generation !== sessionGeneration) return;
                additions = lines;
            }
            tracking = applyPlayerEvents(rebuild ? newPlayerTrackingState() : tracking, additions);
            lastConsole = lines.slice(-playerConsoleWindow);
            needsHistory = false;
            snapshot = playerTrackingSnapshot(tracking, lastStats);
            updatedAt = new Date();
        } catch {
            if (!active || request.signal.aborted || generation !== sessionGeneration) return;
            snapshot = null;
            updatedAt = null;
            needsHistory = true;
            error = 'Player tracking unavailable. Check the console connection and View Console permission.';
        } finally {
            if (active && controller === request) {
                loading = false;
                controller = null;
            }
        }
    }

    async function openPlayerMenu(name: string) {
        if (!active || !online || !canManage || submitting || !snapshot?.complete || !snapshot.names.includes(name) || actionDialog.open) return;
        selectedPlayer = name;
        selectedAction = null;
        reason = '';
        validationError = '';
        actionError = '';
        await tick();
        if (active && online && !actionDialog.open) actionDialog.showModal();
    }

    async function chooseAction(action: PlayerAction) {
        if (submitting || !selectedPlayerOnline) return;
        selectedAction = action;
        reason = '';
        validationError = '';
        actionError = '';
        await tick();
        cancelConfirmation?.focus();
    }

    function closeDialog() {
        if (!submitting && actionDialog?.open) actionDialog.close();
    }

    function resetDialog() {
        selectedPlayer = null;
        selectedAction = null;
        reason = '';
        validationError = '';
        actionError = '';
    }

    function cancelAction() {
        if (submitting) return;
        selectedAction = null;
        reason = '';
        validationError = '';
        actionError = '';
    }

    async function confirmAction() {
        // Prevent double clicks and stale-target mutations during an in-progress refresh.
        if (!active || !online || loading || submitting || !selectedAction || !selectedPlayerOnline || !selectedPlayer) return;
        const action = selectedAction;
        const name = selectedPlayer;
        const uuid = snapshot?.floodgateUuids.get(name.toLowerCase());
        try {
            buildPlayerActionCommand(serverType, action, name, reason, uuid);
        } catch (failure) {
            validationError = failure instanceof Error ? failure.message : 'Invalid action.';
            return;
        }
        validationError = '';
        actionError = '';
        notice = '';
        const request = new AbortController();
        actionController = request;
        submitting = true;
        try {
            await executePlayerAction(serverId, action, name, reason, request.signal, uuid);
            if (!active || request.signal.aborted) return;
            // Do not claim a ban/kick/etc. succeeded: MCSS only acknowledges that the command was sent.
            notice = playerActions[action].label + ': command sent for ' + name + '. Check the console for the result.';
            submitting = false;
            closeDialog();
            // Read the new console events, even if automatic tracking is off.
            refresh(false);
        } catch {
            if (!active || request.signal.aborted) return;
            actionError = 'MCSS did not confirm the command. It may have been executed; check the console before retrying.';
        } finally {
            if (active && !request.signal.aborted) {
                submitting = false;
                actionController = null;
            }
        }
    }

    // Stats only corroborate the tracked names and provide the player limit. They never supply names.
    export function observeStats(sample: { serverId: string; count: number; limit: number; startDate: number }) {
        if (!active || !online || sample.serverId !== serverId || !Number.isSafeInteger(sample.count) ||
            !Number.isSafeInteger(sample.limit) || sample.count < 0 || sample.limit <= 0) return;
        if (lastStats && sample.startDate > 0 && lastStats.startDate > 0 && sample.startDate !== lastStats.startDate) {
            sessionGeneration++;
            controller?.abort();
            tracking = newPlayerTrackingState();
            lastConsole = null;
            snapshot = null;
            needsHistory = true;
        }
        lastStats = { count: sample.count, limit: sample.limit, startDate: sample.startDate };
        if (snapshot && autoRefresh) snapshot = playerTrackingSnapshot(tracking, lastStats);
    }

    function refreshIfDue() {
        if (autoRefresh && !document.hidden && Date.now() - lastAttempt >= (error ? 10000 : refreshMs)) refresh(false);
    }
    function toggleAutoRefresh() {
        autoRefresh = !autoRefresh;
        if (autoRefresh) {
            needsHistory = true;
            refresh(true);
        } else {
            controller?.abort();
        }
    }
    function visibilityChanged() {
        if (!document.hidden && autoRefresh) refresh(false);
        else if (document.hidden && autoRefresh) controller?.abort();
    }
    onMount(() => {
        active = true;
        if (online && !document.hidden) refresh(true);
        const timer = window.setInterval(refreshIfDue, 1000);
        document.addEventListener('visibilitychange', visibilityChanged);
        return () => {
            active = false;
            controller?.abort();
            actionController?.abort();
            window.clearInterval(timer);
            document.removeEventListener('visibilitychange', visibilityChanged);
        };
    });
</script>

<section class="mb-3 rounded-lg border border-gray-200 bg-white p-4 text-gray-700 shadow dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300" aria-label="Online players">
    <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="flex min-w-0 items-center gap-3">
            <Icon data={mdiAccountGroup} size={7} class="text-gray-500 dark:text-gray-400" />
            <div>
                <h2 class="font-semibold">Online players</h2>
                {#if snapshot}
                    <p class="text-xl font-extrabold tabular-nums">{snapshot.count} / {snapshot.limit ?? '—'}</p>
                {:else}
                    <p class="text-sm text-gray-500 dark:text-gray-400">{online ? '—' : 'Server offline'}</p>
                {/if}
            </div>
        </div>
        {#if online}
            <div class="flex flex-wrap items-center gap-2">
                <button type="button" on:click={() => $showPlayerHeads = !$showPlayerHeads} aria-pressed={$showPlayerHeads}
                    title="Load player heads from MCHeads using player names or Floodgate UUIDs" aria-label="Show player heads (MCHeads)"
                    class="rounded-lg border border-gray-200 px-3 py-2 text-xs font-medium hover:bg-gray-100 focus:ring-2 focus:ring-blue-500 dark:border-gray-600 dark:hover:bg-gray-700">
                    Heads: {$showPlayerHeads ? 'On' : 'Off'}
                </button>
                <button type="button" on:click={toggleAutoRefresh} aria-pressed={autoRefresh}
                    title="Track login and logout events automatically"
                    class="rounded-lg border border-gray-200 px-3 py-2 text-xs font-medium hover:bg-gray-100 focus:ring-2 focus:ring-blue-500 dark:border-gray-600 dark:hover:bg-gray-700">
                    Auto: {autoRefresh ? 'On' : 'Off'}
                </button>
                <button type="button" on:click={() => refresh(true)} disabled={loading || submitting} aria-label="Refresh player list"
                    class="rounded-lg border border-gray-200 p-2 hover:bg-gray-100 focus:ring-2 focus:ring-blue-500 disabled:opacity-50 dark:border-gray-600 dark:hover:bg-gray-700">
                    <Icon data={mdiRefresh} size={5} class={loading ? 'animate-spin' : ''} />
                </button>
            </div>
        {/if}
    </div>

    {#if notice}
        <div role="status" class="mt-3 flex items-start gap-2 rounded-md border border-blue-200 bg-blue-50 p-3 text-sm text-blue-800 dark:border-blue-800 dark:bg-blue-900/30 dark:text-blue-200">
            <p class="flex-1">{notice}</p>
            <button type="button" on:click={() => notice = ''} aria-label="Dismiss command notification" class="shrink-0 rounded p-1 hover:bg-blue-100 focus:ring-2 focus:ring-blue-500 dark:hover:bg-blue-900">
                <Icon data={mdiClose} size={4} />
            </button>
        </div>
    {/if}

    <div class="mt-3 border-t border-gray-200 pt-3 dark:border-gray-700" aria-live="polite">
        {#if !online}
            <p class="text-sm text-gray-500 dark:text-gray-400">No active connection to this server.</p>
        {:else if error}
            <p class="text-sm text-red-600 dark:text-red-400">{error}</p>
        {:else if snapshot}
            {#if !snapshot.complete}
                <p role="status" class="mb-2 text-sm text-amber-700 dark:text-amber-300">Tracked {snapshot.names.length} player(s); {lastStats ? 'MCSS reports ' + snapshot.count + '.' : 'Earlier events may be missing.'} The retained console history may be incomplete.</p>
            {/if}
            {#if snapshot.names.length === 0}
                <p class="text-sm text-gray-500 dark:text-gray-400">{snapshot.complete ? 'No players online.' : 'No player names confirmed yet.'}</p>
            {:else}
                <ul class="grid max-h-60 grid-cols-1 gap-2 overflow-auto sm:grid-cols-2 lg:grid-cols-3">
                    {#each snapshot.names as name (name)}
                        <li class="min-w-0">
                            <button type="button" on:click={() => openPlayerMenu(name)}
                                aria-label={(canManage && snapshot.complete ? 'Manage ' : 'Player ') + name} aria-haspopup={canManage && snapshot.complete ? 'dialog' : undefined}
                                disabled={!canManage || !snapshot.complete}
                                class="flex min-w-0 w-full items-center gap-2 rounded-md bg-gray-50 px-3 py-2 text-left hover:bg-gray-100 focus:ring-2 focus:ring-blue-500 dark:bg-gray-700 dark:hover:bg-gray-600">
                                {#if $showPlayerHeads}
                                    <PlayerHead {name} uuid={snapshot.floodgateUuids.get(name.toLowerCase())} />
                                {:else}
                                    <span class="h-2 w-2 shrink-0 rounded-full bg-green-500" aria-hidden="true"></span>
                                {/if}
                                <span class="min-w-0 flex-1 truncate text-sm font-medium" title={name}>{name}</span>
                                {#if canManage && snapshot.complete}<Icon data={mdiChevronRight} size={5} class="shrink-0 text-gray-400" />{/if}
                            </button>
                        </li>
                    {/each}
                </ul>
                {#if !$showPlayerHeads}
                    <p class="mt-2 text-xs text-gray-500 dark:text-gray-400">Enable heads to look up player names or Floodgate UUIDs at MCHeads (mc-heads.net).</p>
                {/if}
            {/if}
            <p class="mt-3 text-xs text-gray-500 dark:text-gray-400">
                {autoRefresh ? 'Tracking login/logout · Last checked' : 'Tracking paused · Last checked'} {updatedAt?.toLocaleTimeString()}
            </p>
        {:else}
            <p class="text-sm text-gray-500 dark:text-gray-400">{loading ? 'Fetching online players…' : 'Waiting for first refresh…'}</p>
        {/if}
    </div>
</section>

<dialog bind:this={actionDialog} on:cancel|preventDefault={closeDialog} on:close={resetDialog}
    aria-labelledby="player-actions-title" aria-describedby="player-actions-server"
    class="m-auto w-11/12 max-w-md max-h-[85vh] overflow-y-auto rounded-xl border border-gray-200 bg-white p-0 text-gray-700 shadow-2xl backdrop:bg-gray-900/60 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200">
    <div class="flex items-start justify-between gap-3 border-b border-gray-200 px-5 py-4 dark:border-gray-700">
        <div class="flex min-w-0 items-center gap-3">
            {#if $showPlayerHeads && selectedPlayer}
                {#key selectedPlayer}
                    <PlayerHead name={selectedPlayer} uuid={snapshot?.floodgateUuids.get(selectedPlayer.toLowerCase())} />
                {/key}
            {/if}
            <div class="min-w-0">
                <h2 id="player-actions-title" class="truncate text-lg font-bold">{selectedPlayer ?? 'Player actions'}</h2>
                <p id="player-actions-server" class="truncate text-sm text-gray-500 dark:text-gray-400">{serverName}</p>
            </div>
        </div>
        <button type="button" on:click={closeDialog} disabled={submitting} aria-label="Close player actions"
            class="rounded-md p-2 text-gray-500 hover:bg-gray-100 focus:ring-2 focus:ring-blue-500 disabled:opacity-50 dark:hover:bg-gray-700">
            <Icon data={mdiClose} size={5} />
        </button>
    </div>

    <div class="space-y-4 p-5">
        {#if !selectedPlayerOnline}
            <p role="status" class="rounded-md bg-gray-100 p-3 text-sm dark:bg-gray-700">This player is not confirmed online, or management is unavailable. Refresh and select a player again.</p>
        {/if}

        {#if selectedAction}
            <div>
                <h3 class="font-semibold">{playerActions[selectedAction].label}</h3>
                <p class="mt-1 text-sm leading-5 text-gray-500 dark:text-gray-400">{playerActions[selectedAction].description}</p>
            </div>
            {#if playerActions[selectedAction].reason}
                <div>
                    <label for="player-action-reason" class="mb-1 block text-sm font-medium">Reason (optional)</label>
                    <input id="player-action-reason" type="text" bind:value={reason} maxlength="120" disabled={submitting}
                        placeholder="Enter a reason" class="block w-full rounded-lg border border-gray-300 bg-gray-50 p-2.5 text-sm focus:border-blue-500 focus:ring-blue-500 dark:border-gray-600 dark:bg-gray-700 dark:text-white" />
                </div>
            {/if}
            {#if validationError || actionError}
                <p role="alert" class="rounded-md bg-red-50 p-3 text-sm text-red-700 dark:bg-red-900/30 dark:text-red-300">{validationError || actionError}</p>
            {/if}
            <div class="flex flex-wrap justify-end gap-2 border-t border-gray-200 pt-3 dark:border-gray-700">
                <button bind:this={cancelConfirmation} type="button" disabled={submitting} on:click={cancelAction}
                    class="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium hover:bg-gray-100 focus:ring-2 focus:ring-blue-500 disabled:opacity-50 dark:border-gray-600 dark:hover:bg-gray-700">Back</button>
                <button type="button" on:click={confirmAction} disabled={!selectedPlayerOnline || loading || submitting}
                    class="rounded-lg px-4 py-2 text-sm font-medium text-white focus:ring-2 focus:ring-offset-2 disabled:opacity-50 {playerActions[selectedAction].dangerous ? 'bg-red-600 hover:bg-red-700 focus:ring-red-500' : 'bg-blue-600 hover:bg-blue-700 focus:ring-blue-500'}">
                    {submitting ? 'Sending…' : 'Confirm ' + playerActions[selectedAction].label.toLowerCase()}
                </button>
            </div>
        {:else}
            {#each groups as group}
                <div>
                    <h3 class="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">{group.label}</h3>
                    <div class="divide-y divide-gray-200 overflow-hidden rounded-lg border border-gray-200 dark:divide-gray-700 dark:border-gray-700">
                        {#each group.actions as action}
                            <button type="button" on:click={() => chooseAction(action)} disabled={!selectedPlayerOnline}
                                class="flex w-full items-center justify-between gap-2 px-3 py-3 text-left text-sm font-medium hover:bg-gray-50 focus:ring-2 focus:ring-inset focus:ring-blue-500 disabled:opacity-50 dark:hover:bg-gray-700 {playerActions[action].dangerous ? 'text-red-600 dark:text-red-400' : ''}">
                                {playerActions[action].label}
                                <Icon data={mdiChevronRight} size={5} class="shrink-0 text-gray-400" />
                            </button>
                        {/each}
                    </div>
                </div>
            {/each}
        {/if}
    </div>
</dialog>
