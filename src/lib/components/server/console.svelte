<script lang="ts">
	import { onDestroy, beforeUpdate, afterUpdate, createEventDispatcher } from 'svelte';
	import { get } from 'svelte/store';
	import { settings } from '$lib/code/storage';
	import { getServerConsole, getIsServerConsoleOutdated, postServerCommand } from '$lib/code/api';
	import { hasPermission, Permission } from '$lib/code/permissions';
	import { mdiChat, mdiRefresh, mdiSend } from '@mdi/js';
	import Icon from '../elements/icon.svelte';
	import { Popover } from 'flowbite-svelte';
	import { selectedServerId } from '$lib/code/global';

	export let fillScreen: boolean = false;

	export function refreshConsole() {
		const serverId = get(selectedServerId);
		reloadConsole(serverId);
	}

	let loadingConsole: boolean;
	let serverConsole = '';
	let consoleRequestId = 0;
	let lastConsoleResponse = 0;
	const dispatch = createEventDispatcher<{ consoleUpdated: { serverId: string; lines: string[] } }>();
	let consoleInput: string;
	let textarea: HTMLTextAreaElement;
	let consoleRequiresUpdate: boolean;

	const unsubscribe = selectedServerId.subscribe((newServerId) => {
		lastConsoleResponse = ++consoleRequestId;
		reloadConsole(newServerId);
	});

	const updateConsole = setInterval(
		() => {
			updateConsoleIfNeeded();
		},
		$settings.consoleRefreshRate * 1000 ?? 5000
	);

	onDestroy(unsubscribe);
	onDestroy(() => clearInterval(updateConsole));

	onDestroy(() => { lastConsoleResponse = ++consoleRequestId; });

	beforeUpdate(() => {
		consoleRequiresUpdate = textarea && textarea.offsetHeight + textarea.scrollTop > textarea.scrollHeight - 20;
	});

	afterUpdate(() => {
		if (consoleRequiresUpdate) {
			scrollToBottom();
		}
	});

	async function reloadConsole(serverId: string) {
		if (!serverId) {
			return;
		}

		loadingConsole = true;
		const requestId = ++consoleRequestId;
		const reversed = get(settings).reverseConsoleLines;

		getServerConsole(
			serverId,
			(consoleLines: string[]) => {
				if (requestId < lastConsoleResponse || get(selectedServerId) !== serverId) return;
				lastConsoleResponse = requestId;
				serverConsole = consoleLines.join('\r\n');
				dispatch('consoleUpdated', { serverId, lines: reversed ? [...consoleLines].reverse() : consoleLines });
				scrollToBottom();
			},
			(wasSuccess: boolean) => {
				if (requestId >= lastConsoleResponse && get(selectedServerId) === serverId) loadingConsole = false;
			}
		);
	}

	async function updateConsoleIfNeeded() {
		const serverId = get(selectedServerId);

		if (!serverId) {
			return;
		}

		loadingConsole = true;

		let lines = textarea.value.split('\n');
		let length: number = lines.length - 1;

		let secondLastLine: string = encodeURIComponent(lines[length - 1]);
		let lastLine: string = encodeURIComponent(lines[length]);

		getIsServerConsoleOutdated(
			serverId,
			secondLastLine,
			lastLine,
			(isOutdated: boolean) => {
				if (isOutdated && get(selectedServerId) === serverId) {
					reloadConsole(serverId);
					scrollToBottom();
				}
			},
			(wasSuccess: boolean) => {
				loadingConsole = false;
			}
		);
	}

	function sendCommand() {
		const serverId = get(selectedServerId);
		if (!consoleInput || !serverId) {
			return;
		}

		postServerCommand(serverId, consoleInput);
		consoleInput = '';
	}

	function scrollToBottom() {
		if (get(settings).autoScrollConsole) {
			textarea?.scrollTo(0, textarea.scrollHeight);
		}
	}

	function clearConsole() {
		serverConsole = '';
	}

	function toggleChatMode() {
		$settings.chatModeConsole = !get(settings).chatModeConsole;
	}

	//FUTURE add console features: reload, clear, download
</script>

<div class="w-full border border-b-0 border-gray-200 rounded-b-none rounded-lg bg-gray-50 dark:bg-gray-700 dark:border-gray-600">
	<div class="flex items-center justify-between px-3 py-2">
		<div class="flex flex-wrap items-center divide-gray-200 sm:divide-x dark:divide-gray-600">
			<div class="flex items-center space-x-1 sm:pr-4">
				<h2 class="font-semibold text-gray-700 dark:text-gray-300">Console</h2>
				<button on:click={() => reloadConsole} disabled={loadingConsole} class="p-2 text-gray-500 rounded cursor-pointer hover:text-gray-900 hover:bg-gray-100 dark:text-gray-400 dark:hover:text-white dark:hover:bg-gray-600 disabled:text-zinc-800 disabled:pointer-events-none">
					<Icon data={mdiRefresh} size={5} class={loadingConsole ? 'animate-spin' : ''} />
				</button>
			</div>
		</div>
		<div class="flex items-center text-xs cursor-pointer">
			<input
				bind:checked={$settings.autoScrollConsole}
				id="autoScrollConsole"
				type="checkbox"
				value=""
				class="w-4 h-4 cursor-pointer text-blue-600 bg-gray-100 border-gray-300 rounded focus:ring-blue-500 dark:focus:ring-blue-600 dark:ring-offset-gray-800 focus:ring-2 dark:bg-gray-700 dark:border-gray-600"
			/>
			<label for="autoScrollConsole" class="ml-2 text-sm cursor-pointer select-none font-medium text-gray-900 dark:text-gray-300">Auto scroll</label>
		</div>
	</div>
	<div class="bg-white dark:bg-gray-800">
		<!-- don't put tabs before </textarea> -->
		<!-- this messes up the getIsServerConsoleOutdated check -->
		<textarea bind:this={textarea} id="console" readonly class="block w-full {fillScreen ? 'h-[calc(100vh-275px)]' : 'h-96'} font-consolas md:px-5 px-2 text-sm text-gray-800 bg-white border-0 dark:bg-gray-800 focus:ring-0 dark:text-white dark:placeholder-gray-400">{serverConsole}</textarea>
	</div>
</div>

{#key $selectedServerId}
	{#if hasPermission(Permission.useConsole, $selectedServerId)}
		<form on:submit|preventDefault={sendCommand} class="">
			<div class="flex items-center px-3 py-2 border rounded-b-lg bg-gray-50 dark:bg-gray-700 dark:border-gray-600">
				<form on:submit|preventDefault={toggleChatMode}>
					<button id="placement-right" type="submit" class="p-2 text-gray-500 rounded-lg cursor-pointer hover:text-gray-900 hover:bg-gray-100 {$settings.chatModeConsole ? 'text-green-400 dark:text-green-400  ' : 'text-gray-400 dark:text-gray-400  '}  dark:hover:bg-gray-600">
						<Icon data={mdiChat} size={6} />
						<span class="sr-only">Chat mode</span>
					</button>
				</form>
				<Popover triggeredBy="[id^='placement-']" placement="right" class="w-64 text-sm font-light " title="Chat Mode {$settings.chatModeConsole ? 'Enabled' : 'Disabled (default)'}">Talk a lot? Automatically convert your console input to the /say format.</Popover>
				<input
					bind:value={consoleInput}
					id="console-input"
					type="text"
					placeholder="Enter command e.g. /say hello"
					class="block mx-4 p-2.5 w-full text-sm text-gray-900 bg-white rounded-lg border border-gray-300 focus:ring-blue-500 focus:border-blue-500 dark:bg-gray-800 dark:border-gray-600 dark:placeholder-gray-400 dark:text-white dark:focus:ring-blue-500 dark:focus:border-blue-500"
				/>
				<button type="submit" class="inline-flex justify-center p-2 text-blue-600 rounded-full cursor-pointer hover:bg-blue-100 dark:text-blue-500 dark:hover:bg-gray-600">
					<Icon data={mdiSend} size={6} />
					<span class="sr-only">Send</span>
				</button>
			</div>
		</form>
	{/if}

	<!--TODO add saved commands here-->
{/key}
