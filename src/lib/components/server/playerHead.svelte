<script lang="ts">
    import { mdiAccount } from '@mdi/js';
    import Icon from '../elements/icon.svelte';
    import { playerHeadUrl } from '$lib/code/playerList';

    export let name: string;
    export let uuid: string | undefined = undefined;
    let loaded = false;
    let failed = false;
    let previousUrl: string | null = null;
    $: url = playerHeadUrl(name, uuid);
    $: if (url !== previousUrl) {
        loaded = false;
        failed = false;
        previousUrl = url;
    }
</script>

<!-- Decorative: the adjacent player name is already announced by assistive technology. -->
<span class="relative flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-md bg-gray-200 text-gray-500 dark:bg-gray-600 dark:text-gray-300" aria-hidden="true">
    {#if !loaded || failed}
        <Icon data={mdiAccount} size={6} />
    {/if}
    {#if url && !failed}
        {#key url}
        <img src={url} alt="" width="32" height="32" loading="lazy" decoding="async"
            referrerpolicy="no-referrer" crossorigin="anonymous"
            on:load={() => loaded = true} on:error={() => failed = true}
            class="absolute inset-0 h-full w-full object-contain" class:opacity-0={!loaded} />
        {/key}
    {/if}
</span>

<style>
    img { image-rendering: pixelated; }
</style>
