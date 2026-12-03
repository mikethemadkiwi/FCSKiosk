# VibeSite

VibeSite is an Express and Pug display server for local media and product
slideshows. It also provides product displays and JSON endpoints for the FC
Surplus product categories.

## Set up and run

1. Install [Node.js 18 or later](https://nodejs.org/) and npm. The server needs
   an internet connection to load product listings and remote featured or
   webcam content.
2. Clone the repository and install its dependencies:

   ```sh
   git clone https://github.com/mikethemadkiwi/vibesite.git
   cd vibesite
   npm install
   ```

3. Configure the slideshow in `config/config.json` (see
   [Configuration](#configuration) below).
4. Add any local images and videos to `media/images/` and `media/videos/`.
   Create these folders if they do not exist. Supported image extensions are
   `.avif`, `.gif`, `.jpeg`, `.jpg`, `.png`, `.svg`, and `.webp`; supported
   video extensions are `.m4v`, `.mov`, `.mp4`, `.ogv`, and `.webm`.
5. Add your logo image at `config/logotext.png`.
6. Start the server:

   ```sh
   npm start
   ```

7. Open [http://localhost:8000](http://localhost:8000). The default port is
   `8000`. To use another port, set `PORT` before starting the server:

   ```sh
   # macOS / Linux
   PORT=8080 npm start
   ```

   ```powershell
   # Windows PowerShell
   $env:PORT = 8080
   npm start
   ```

Product lists load in the background when the server starts. The home page
shows which displays are ready and refreshes while they load. Product lists are
also refreshed daily at 6 a.m. server-local time.

## Configuration

Edit `config/config.json`. Changes take effect after restarting the server.
The configuration has three properties:

```json
{
  "duration": 15,
  "useSchedule": true,
  "schedule": ["images", "videos", "featured", "webcam", "features"]
}
```

- `duration` is how many seconds to show an image or featured page before
  reloading. Videos play until they end.
- `useSchedule` enables the ordered schedule. When it is `false`, the server
  randomly chooses a local image or video and a random item from that folder.
- `schedule` is an ordered list of media types:
  - `images` — a random supported image from `media/images/`.
  - `videos` — a random supported video from `media/videos/`.
  - `featured` — a random FC Surplus featured product.
  - `webcam` or `webcams` — a random snapshot from the available store webcams.
  - `features` — the FC Surplus featured page displayed in an iframe.

The schedule advances on each page load. Repeated entries are allowed and
increase how often that media type is selected. If a scheduled local media
folder is empty, that entry is skipped until an available type is found. If no
media types are available, the display falls back to `config/logotext.png`.

The `webcam`/`webcams`, `featured`, and `features` types require internet access
and the remote site to be available. Webcam snapshots are saved under
`media/webcams/` and reused for up to five minutes.

## Displays and product data

- `/` — route index and product-list loading status.
- `/featured` — scheduled media display.
- `/tech` — random Computer Equipment product.
- `/gifts` — random Gifts & Seasonal product.
- `/camping` — random Camping Gear product.
- `/tactical` — random Military Surplus or Airsoft/BB/Pellet/Paintball
  product.

Product information is fetched from FC Surplus at startup and refreshed daily.
The JSON endpoints return the product name, category, SKU, price, and image
URL:

- `/api/featured-products`
- `/api/tech-products`
- `/api/gift-products`
- `/api/camping-products`
- `/api/tactical-products`

Products without a usable image are omitted from the lists. Product display
pages choose a random available product when loaded.

This code was designed and implimented by Madkiwi, Jnr Dev tasks handed off to Luna-6 and Qwen 3.5
