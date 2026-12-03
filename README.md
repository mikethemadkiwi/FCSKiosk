# VibeSite

A simple Node.js web server using Express and Pug.

## Run locally

```sh
npm install
npm start
```

Open [http://localhost:3000](http://localhost:3000) for the route index. Set
the `PORT` environment variable to use a different port. Open `/featured` for
the scheduled media display. Open `/tech` to display a random,
non-discontinued product with its SKU from the Computer Equipment categories.
Open `/gifts` to display a random product from the Gifts & Seasonal category.
Open `/camping` to display a random product from Camping Gear.
The server starts accepting requests immediately; while product lists load,
the homepage refreshes every five seconds and each display route becomes
available as soon as its own list is ready.
Open `/tactical` to display a random product from the Military Surplus and
Airsoft/BB/Pellet/Paintball categories.

## Configuration

Edit `config/config.json` to set the image and no-media display duration in
seconds, enable or disable the media selection schedule, and set the folder
order. When `useSchedule` is enabled, each page load advances to the next
available folder in `schedule`; a random file is chosen from that folder.
Repeated folders are separate schedule entries. Add `features` to display the
original FC Surplus featured page in an iframe, or `webcams` to show a random
locally saved, freshly fetched image from the three active FC Surplus webcams.
Webcam snapshots are written to `media/webcams/` and refreshed when selected if
the local copy is more than five minutes old. The singular `webcam` is also
accepted.
Add `featured` to display a random featured product with its image and price.
When disabled, the server randomly selects an available media folder and file.
Featured, tech, gift, camping, and tactical product lists are fetched when the
server starts and refreshed daily at 6 a.m. server-local time. They are
available as JSON at `/api/featured-products`,
`/api/tech-products`, `/api/gift-products`, `/api/camping-products`, and
`/api/tactical-products`.
Products with unavailable images are omitted. Each list includes the product
name, category, SKU, price, and image URL.

## Media

Put image files in `media/images/` and video files in `media/videos/`. The
selected item displays fullscreen. Images display for the configured duration
after loading; videos autoplay and the page reloads when playback ends. Media
is served at the matching `/media/` URL.

The background and logo images are stored in `config/` and served under `/config`.
The logo is randomly aligned to the left or right on each page load.

If there are no image or video files, the page displays "No media present" and
reloads after the configured duration.