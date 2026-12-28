[![SvelteKit](https://img.shields.io/badge/Svelte-4A4A55?style=flat&logo=svelte&logoColor=FF3E00)](https://kit.svelte.dev)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-38B2AC?style=flat&logo=tailwind-css&logoColor=white)](https://tailwindcss.com)
[![Discord](https://img.shields.io/discord/335560186930659328?label=MCSS%20Discord)](https://mcserversoft.com/discord)
[![Maintained](https://img.shields.io/maintenance/yes/2024?label=Maintained)](https://github.com/mcserversoft/RemotePanel)
[![Kofi](https://img.shields.io/badge/Kofi-F16061.svg?logo=ko-fi&logoColor=white)](https://mcserversoft.com/donate)


# MCSS Remote Panel

This repository contains the code that is used for the remote panel. Feel free to [report issues](https://github.com/mcserversoft/RemotePanel/issues), make [pull requests](https://github.com/mcserversoft/RemotePanel/pulls), all is appreciated!

Join our [discord](https://mcserversoft.com/discord) for a chat!


## Live online player list

With automatic refresh enabled, the dashboard reuses its existing player-count and console updates to request a fresh player list when players join or leave, including changes where the total count stays the same. A 30-second fallback and manual refresh remain available. No additional polling endpoint or Minecraft plugin is required; unusually formatted or hidden join/leave messages may only be detected by the fallback.

## Online player heads

The **Heads** toggle in the online players card enables optional Minecraft skin previews provided by [MCHeads](https://mc-heads.net). It is off by default and the preference is stored in the browser. When enabled, the browser requests publicly available skins by Java player name; no MCSS API credentials are included. A generic player icon is shown while images load or if the service is unreachable. The player list and moderation actions do not depend on the skin service.

## Developing

Once you've cloned this project and installed dependencies with `npm install`, start a development server like so:

```bash
npm run dev

# or start the server and open the app in a new browser tab
npm run dev -- --open
```
