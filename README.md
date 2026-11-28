# Get All Images

Chrome extension that collects the images on the current page and downloads them in one click. On a Shopee product page it keeps the product gallery, color variations, and description photos, and upgrades thumbnail URLs to the full-size file.

## Install

1. Open `chrome://extensions`.
2. Turn on **Developer mode**.
3. Click **Load unpacked** and choose this folder.
4. Pin **Get All Images** from the puzzle-piece menu.

## Use it on Shopee

1. Open a product page and wait until the photos are visible.
2. Click the extension icon.
3. Leave **Product photos**, **Variations**, and **Description** checked. Uncheck anything you do not want.
4. Click **Download ZIP**.

The ZIP is saved under `Downloads/Get All Images/`. Photos that arrive as WebP or AVIF are converted to JPG so they can be uploaded to ad tools. PNG files stay PNG. Product videos are packed into that same ZIP, under `videos/`, so Chrome does not ask you to confirm each video. Keep the popup open until the download finishes.

If the description section was still collapsed, click **Scan again**. That scrolls the page, expands "Xem thêm", then restores your scroll position.

**Save separately** writes one file per image. **Copy links** copies the full-size URLs.

## Other websites

The same popup lists the images on any normal page. Large images are selected by default. Turn on **Small** to include icons and tiny thumbnails.

## What gets downloaded

Shopee thumbnail addresses such as `.../file/<id>_tn` and `...@resize_w82_nl.webp` are rewritten to `https://down-vn.img.susercontent.com/file/<id>` (or the matching regional CDN). The extension also asks Shopee's product API for the gallery, variation, and description image ids when that request is allowed in your logged-in session. If the API is blocked, it falls back to the images already loaded on the page.

The extension only runs when you click its icon. It does not watch tabs in the background.
