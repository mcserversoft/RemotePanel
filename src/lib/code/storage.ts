import { persisted } from 'svelte-local-storage-store'
import { PanelTheme } from './panel'

export const settings = persisted('settings', {
    consoleRefreshRate: 5,
    autoScrollConsole: true,
    chatModeConsole: false,
    amountOfConsoleLines: 50,
    reverseConsoleLines: false,
    panelTheme: PanelTheme.Light,
    debugging: false,
    loadedSuccessfully: true,
})


// Opt in before sending player names to an external skin service.
export const showPlayerHeads = persisted('showPlayerHeads', false);
