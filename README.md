# OmaKarDeck

A local-first home dashboard for Omarchy Linux. Leave it open on your desktop to watch crypto markets, listen to world radio, follow time zones around the world, and keep an eye on your computer.

![OmaKarDeck in Alive mode](docs/screenshots/01-alive.jpg)

## Install on Omarchy

Run as your normal user:

```bash
bash -c "$(curl -fsSL https://raw.githubusercontent.com/KarPage/omakardeck/main/install.sh)"
```

Run the same command again to install the latest version. The installer sets up a systemd user service and an OmaKarDeck launcher in your applications menu. You can also open it with `~/.local/bin/omakardeck`.

Requires Node.js 20 or newer, curl, tar, and Python 3. Chromium-based browsers are recommended.

```bash
sudo pacman -S --needed nodejs curl tar python3 chromium
```

Optional integrations for OmaRaptor and Oma Year can be enabled from a checkout with `bash install.sh --raptor-bridge --omayear-bridge`. These bridges listen only on localhost and use tokens generated on your machine.

## Features

- **BTC and crypto charts:** candlestick charts with a sats-per-dollar ladder, plus a crypto and markets watchlist.
- **Live prices from Kraken:** crypto prices stream from Kraken.
- **World Radio:** listen to radio stations from around the world.
- **World clocks:** follow different time zones, with weather and USD exchange rates.
- **Timer:** countdown timer and stopwatch.
- **Local machine gauges:** CPU temperature, fans, disk, load, battery, and memory.

Available temperature and fan readings depend on the sensors your Linux hardware exposes.

| Calm mode | Cooling fans |
| --- | --- |
| ![Calm mode](docs/screenshots/02-calm.jpg) | ![Cooling fans](docs/screenshots/03-fans.jpg) |

![CPU temperature](docs/screenshots/04-cpu-temp.jpg)

Press **V** to switch between Calm and Alive modes.

## Web version

Try the trimmed web version at **[apps.karpage.com/deck](https://apps.karpage.com/deck)**. The local Omarchy version adds the machine gauges.

## Privacy

The server listens only on `127.0.0.1:5178`. Your layout and settings are stored in your browser. Prices, news, weather, and radio are fetched from their respective online services.

## Uninstall

```bash
~/.local/share/omakardeck/uninstall.sh
```

This keeps your browser data and settings. Use `~/.local/share/omakardeck/uninstall.sh --purge` to remove those as well.

## License

[MIT License](LICENSE), Copyright (c) 2026 Kar Page. Bundled fonts and flag icons retain their own licenses; see `app/fonts/` and `app/flags/README`.
