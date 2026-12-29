[![SvelteKit](https://img.shields.io/badge/Svelte-4A4A55?style=flat&logo=svelte&logoColor=FF3E00)](https://kit.svelte.dev)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-38B2AC?style=flat&logo=tailwind-css&logoColor=white)](https://tailwindcss.com)
[![Discord](https://img.shields.io/discord/335560186930659328?label=MCSS%20Discord)](https://mcserversoft.com/discord)
[![Maintained](https://img.shields.io/maintenance/yes/2024?label=Maintained)](https://github.com/mcserversoft/RemotePanel)
[![Kofi](https://img.shields.io/badge/Kofi-F16061.svg?logo=ko-fi&logoColor=white)](https://mcserversoft.com/donate)


# MCSS Remote Panel

This repository contains the code that is used for the remote panel. Feel free to [report issues](https://github.com/mcserversoft/RemotePanel/issues), make [pull requests](https://github.com/mcserversoft/RemotePanel/pulls), all is appreciated!

Join our [discord](https://mcserversoft.com/discord) for a chat!


## Live online player list

The dashboard tracks Java Edition and Floodgate/Bedrock login and logout events from the read-only MCSS console API. It reconstructs the names from the retained history when opened, then reads recent entries every two seconds and replays the history if continuity is lost. No console command is sent to retrieve the list. MCSS player counts corroborate the names when statistics are available; incomplete history or nonstandard login/logout messages can leave names unconfirmed. Prefixed Floodgate usernames are preserved; Floodgate authentication logs supply UUIDs but do not by themselves establish that a player entered the game. The tracker runs while the dashboard is open and replays retained history upon reopening. View Console permission is sufficient to view names; Use Console is still required for explicitly confirmed moderation actions.

## Online player heads

The **Heads** toggle in the online players card enables optional Minecraft skin previews provided by [MCHeads](https://mc-heads.net). It is off by default and the preference is stored in the browser. When enabled, the browser requests publicly available skins by Java player name or known Floodgate UUID; no MCSS API credentials are included. A generic player icon is shown while images load or if the service is unreachable. The player list and moderation actions do not depend on the skin service.

## Developing

Once you've cloned this project and installed dependencies with `npm install`, start a development server like so:

```bash
npm run dev

# or start the server and open the app in a new browser tab
npm run dev -- --open
```
