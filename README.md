# FCSKiosk

An Express and Pug display server for local media, store notices, and FC Surplus product slides.

## Quick start

1. Install Node.js 18 or later and npm.
2. Clone the repository and run `npm install`.
3. Add a logo at `config/logotext.png`; add local media to `media/images/` or `media/videos/`.
4. Configure the slideshow in `config/config.json`.
5. Set the environment variables described below, then run `npm start`.
6. Open [http://localhost:8000](http://localhost:8000), or use the port set by `PORT`.

Supported images are `.avif`, `.gif`, `.jpeg`, `.jpg`, `.png`, `.svg`, and `.webp`; supported videos are `.m4v`, `.mov`, `.mp4`, `.ogv`, and `.webm`.

## Environment variables

| Variable | Purpose |
| --- | --- |
| `PORT` | Optional HTTP port; defaults to `8000`. |
| `ADMIN_USERNAME` | Required username for `/admin`. |
| `ADMIN_PASSWORD` | Required password for `/admin`. |

Set both admin credentials in the environment that starts Node; this project does not load `.env` files, and environment changes require a server restart. Serve `/admin` over HTTPS and do not commit credentials.

Windows PowerShell:

```powershell
$env:ADMIN_USERNAME = "site-admin"
$securePassword = Read-Host "Admin password" -AsSecureString
$credential = [System.Net.NetworkCredential]::new("", $securePassword)
$env:ADMIN_PASSWORD = $credential.Password
$env:PORT = "8080" # Optional; omit for port 8000.
npm start
```

macOS or Linux (Bash):

```sh
export ADMIN_USERNAME='site-admin'
read -rsp 'Admin password: ' ADMIN_PASSWORD
printf '\n'
export ADMIN_PASSWORD
export PORT=8080 # Optional; omit for port 8000.
npm start
```

## Configuration

Edit `config/config.json` directly and restart the server, or use `/admin` to save changes immediately.

```json
{
  "duration": 15,
  "useSchedule": true,
  "schedule": ["images", "videos", "featured", "webcam", "features", "notice"],
  "noticeMsgs": ["Store notice"]
}
```

- `duration` sets the display time in seconds; videos play until they end.
- `useSchedule` enables ordered playback; when false, `/featured` randomly selects available local media.
- `schedule` lists media types in playback order; repeated entries increase their frequency.
- `noticeMsgs` contains messages used by scheduled notices and product displays.
- `images` and `videos` select random local files from their matching media folders.
- `featured` selects a random FC Surplus featured product.
- `webcam` or `webcams` selects a store webcam snapshot; snapshots are reused for up to five minutes.
- `features` displays the FC Surplus featured page in an iframe.
- `notice` displays a random message from `noticeMsgs`.

Unavailable local media folders are skipped; if no media is available, `/featured` falls back to `config/logotext.png`.

## Features and routes

- `/` shows the available displays and product-list loading status.
- `/featured` plays the configured media schedule.
- `/tech` displays random Computer Equipment products.
- `/gifts` displays random Gifts & Seasonal products.
- `/camping` displays random Camping Gear products.
- `/tactical` displays random Military Surplus or Airsoft products.
- Product display pages show a notice after every five product slides, shared across those pages.
- `/admin` provides an authenticated, CSRF-protected JSON editor for the app configuration.
- `/api/featured-products`, `/api/tech-products`, `/api/gift-products`, `/api/camping-products`, and `/api/tactical-products` return product data as JSON.
- Product lists load at startup, refresh daily at 6 a.m. server-local time, and omit products without usable images.
- Display requests log the client's IP address and the item shown.

## Kiosk mode

Start the server with `npm start`, then launch the browser; substitute your server address and port if needed.

- Edge: `msedge --kiosk http://localhost:8000 --edge-kiosk-type=fullscreen`
- Chrome: `chrome --kiosk http://localhost:8000`
- Firefox: `firefox --kiosk http://localhost:8000`
- Brave: `brave --kiosk http://localhost:8000`

Browser command names can vary by Linux distribution.
