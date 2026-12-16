# us again

A handmade digital scrapbook for photographs, captions, dates, and small stories you want to keep close.

**Live demo:** https://astafofo.github.io/usagain/

## Features

- Build a book of up to 24 pages with warm, graph, linen, or black paper.
- Add local photographs with captions and dates; move, resize, and rotate them.
- Add handwritten notes, original stickers, and masking tape.
- Save automatically in IndexedDB; export/import the full book as JSON.
- Export a page as PNG, print all pages, or create a self-contained offline HTML gift with embedded photographs.
- No photographs or project content are uploaded to a service.

## Technology

HTML, CSS, vanilla JavaScript, Canvas 2D, IndexedDB, and original vector illustrations. Special Elite and Caveat are optional free Google Fonts. No build process or packages are required.

## Usage

Open `index.html` from a local web server or GitHub Pages. Choose a JPEG, PNG, WebP, or GIF image (up to 8 MB), add a caption or date, and place it on the active page. Drag page pieces to arrange them; use the selection controls to resize, rotate, or remove a piece. Add pages, then use **Export book** for a portable project backup.

## GitHub Pages

Create a public repository and upload the contents of this folder to its `main` branch. In repository **Settings → Pages**, choose **Deploy from a branch**, select `main` and `/ (root)`, then save.

## Limitations and privacy

Photos and scrapbook data stay in this browser's IndexedDB. They do not sync across devices and can be removed by clearing site data; export the JSON project file to back up or move a book. IndexedDB may be unavailable when opening the page directly as a `file://` URL, so use a local static server or the published Pages site. The offline gift is a downloadable HTML file containing its selected photos and text; treat it like the original album. Exported images and print pages are rendered locally. Optional fonts require internet access; no photos are transmitted.

## License

MIT License. See [`LICENSE`](LICENSE). Original source and illustrations are copyright (c) 2026 Astafofo.
