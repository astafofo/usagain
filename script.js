(() => {
  "use strict";

  const DB_NAME = "usagain-scrapbook";
  const DB_VERSION = 1;
  const BOOK_KEY = "my-book";
  const CANVAS_WIDTH = 1200;
  const CANVAS_HEIGHT = 760;
  const PAGE_WIDTH = 530;
  const PAGE_HEIGHT = 584;
  const PAGE_TOP = 88;
  const PAGE_LEFT = 45;
  const PAGE_RIGHT = 625;
  const MAX_PHOTO_DATA_CHARS = 72 * 1024 * 1024;
  const PAPER_TYPES = ["cream", "graph", "linen", "black"];
  const STICKERS = ["heart", "flower", "star", "moon", "tape"];
  const canvas = document.getElementById("book-canvas");
  const ctx = canvas.getContext("2d");
  const fileInput = document.getElementById("photo-file");
  const captionInput = document.getElementById("photo-caption");
  const dateInput = document.getElementById("memory-date");
  const saveStatus = document.getElementById("save-status");
  const selectionLabel = document.getElementById("selection-label");
  const smallButton = document.getElementById("smaller");
  const largeButton = document.getElementById("larger");
  const leftTurnButton = document.getElementById("turn-left");
  const rightTurnButton = document.getElementById("turn-right");
  const removeButton = document.getElementById("remove-piece");
  const imageCache = new Map();
  const storePromise = openDatabase();
  let book = { version: 1, pages: [newPage(1)], current: 0, activePage: 0 };
  let selected = null;
  let dragging = null;
  let saveTimer = 0;

  function newPage(number) {
    return { paper: "cream", number, elements: [] };
  }

  function photoDataSize() {
    return book.pages.reduce((total, page) => total + page.elements.reduce((pageTotal, item) => pageTotal + (item.type === "photo" ? item.src.length : 0), 0), 0);
  }

  function openDatabase() {
    if (!("indexedDB" in window)) return Promise.reject(new Error("This browser does not support IndexedDB."));
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains("books")) db.createObjectStore("books", { keyPath: "id" });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error("Could not open scrapbook storage."));
      request.onblocked = () => reject(new Error("Scrapbook storage is blocked by another open tab."));
    });
  }

  async function loadBook() {
    try {
      const db = await storePromise;
      const record = await new Promise((resolve, reject) => {
        const request = db.transaction("books", "readonly").objectStore("books").get(BOOK_KEY);
        request.onsuccess = () => resolve(request.result || null);
        request.onerror = () => reject(request.error || new Error("Could not read the scrapbook."));
      });
      if (record && record.book) {
        book = validateBook(record.book);
        book.pages.forEach((page) => page.elements.forEach((element) => { if (element.type === "photo") loadImage(element.src); }));
      }
      updateStatus(record ? "All caught up — saved on this device." : "A new page, ready for a memory.");
      render();
    } catch (error) {
      updateStatus(`${error.message} Your pages will remain here until you close this tab.`);
      render();
    }
  }

  function updateStatus(message) {
    saveStatus.textContent = message;
  }

  async function saveBook() {
    try {
      const db = await storePromise;
      await new Promise((resolve, reject) => {
        const transaction = db.transaction("books", "readwrite");
        transaction.objectStore("books").put({ id: BOOK_KEY, book });
        transaction.oncomplete = resolve;
        transaction.onerror = () => reject(transaction.error || new Error("Could not save your scrapbook."));
        transaction.onabort = () => reject(transaction.error || new Error("Saving your scrapbook was interrupted."));
      });
      updateStatus("Saved on this device.");
    } catch (error) {
      updateStatus(`${error.message} Export your book to keep a backup.`);
    }
  }

  function scheduleSave() {
    clearTimeout(saveTimer);
    updateStatus("Saving your pages…");
    saveTimer = setTimeout(saveBook, 350);
  }

  function validateBook(value) {
    if (!value || value.version !== 1 || !Array.isArray(value.pages) || value.pages.length < 1 || value.pages.length > 24) {
      throw new Error("This scrapbook file is not valid or has too many pages.");
    }
    let photoDataSize = 0;
    const pages = value.pages.map((page, index) => {
      if (!page || !PAPER_TYPES.includes(page.paper) || !Array.isArray(page.elements) || page.elements.length > 80) {
        throw new Error(`Scrapbook page ${index + 1} contains invalid data.`);
      }
      const elements = page.elements.map((element) => {
        if (!element || !["photo", "note", "sticker"].includes(element.type) ||
            !Number.isFinite(element.x) || !Number.isFinite(element.y) ||
            !Number.isFinite(element.rotation)) throw new Error("A scrapbook item has invalid position data.");
        const common = { id: String(element.id || uniqueId()), type: element.type, x: bound(element.x, -100, 630), y: bound(element.y, -100, 680), rotation: bound(element.rotation, -360, 360) };
        if (element.type === "photo") {
          if (typeof element.src !== "string" || !/^data:image\/(?:jpeg|png|webp|gif);base64,/i.test(element.src) || element.src.length > 12_000_000) throw new Error("A photo in this scrapbook is not a supported local image.");
          photoDataSize += element.src.length;
          if (photoDataSize > MAX_PHOTO_DATA_CHARS) throw new Error("This scrapbook's photographs are too large to import together.");
          return { ...common, src: element.src, width: bound(element.width, 90, 270), height: bound(element.height, 100, 290), caption: typeof element.caption === "string" ? element.caption.slice(0, 70) : "", date: typeof element.date === "string" ? element.date.slice(0, 10) : "" };
        }
        if (element.type === "note") return { ...common, width: bound(element.width, 110, 270), height: bound(element.height, 55, 190), text: typeof element.text === "string" ? element.text.slice(0, 180) : "", date: typeof element.date === "string" ? element.date.slice(0, 10) : "" };
        if (!STICKERS.includes(element.sticker)) throw new Error("A scrapbook sticker is not recognized.");
        return { ...common, sticker: element.sticker, size: bound(element.size, 30, 120) };
      });
      return { paper: page.paper, number: index + 1, elements };
    });
    const current = Number.isInteger(value.current) ? Math.max(0, Math.min(Math.floor((pages.length - 1) / 2) * 2, value.current - value.current % 2)) : 0;
    const activePage = Number.isInteger(value.activePage) ? Math.max(0, Math.min(pages.length - 1, value.activePage)) : current;
    return { version: 1, pages, current, activePage };
  }

  function bound(value, min, max) {
    const n = Number(value);
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : min;
  }

  function uniqueId() {
    return `piece-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  }

  function imageFor(src) {
    return imageCache.get(src) || null;
  }

  function loadImage(src) {
    if (imageCache.has(src)) return imageCache.get(src);
    const image = new Image();
    image.onload = render;
    image.onerror = () => updateStatus("A saved photo could not be decoded. Import the original book file to restore it.");
    image.src = src;
    imageCache.set(src, image);
    return image;
  }

  function drawPaper(ctx2, page, x, y, width, height) {
    ctx2.save();
    ctx2.shadowColor = "rgba(0,0,0,.4)"; ctx2.shadowBlur = 20; ctx2.shadowOffsetY = 8;
    ctx2.fillStyle = "#f3eee4"; ctx2.fillRect(x, y, width, height);
    ctx2.restore();
    ctx2.fillStyle = page.paper === "black" ? "#302e2e" : page.paper === "cream" ? "#f5f0e5" : page.paper === "graph" ? "#f3f0e8" : "#eee8dc";
    ctx2.fillRect(x, y, width, height);
    ctx2.strokeStyle = page.paper === "black" ? "#535050" : "#d9d0c3"; ctx2.lineWidth = 2;
    ctx2.strokeRect(x + 2, y + 2, width - 4, height - 4);
    const edgeColor = page.paper === "black" ? "rgba(235,225,209,.2)" : "rgba(120,100,81,.16)";
    ctx2.strokeStyle = edgeColor; ctx2.lineWidth = 1;
    for (let i = 7; i < 18; i += 4) { ctx2.beginPath(); ctx2.moveTo(x + i, y + 8); ctx2.lineTo(x + i, y + height - 8); ctx2.stroke(); }
    ctx2.save();
    ctx2.beginPath(); ctx2.rect(x + 13, y + 13, width - 26, height - 26); ctx2.clip();
    ctx2.fillStyle = page.paper === "black" ? "rgba(240,232,218,.08)" : "rgba(255,255,255,.09)";
    ctx2.fillRect(x + 13, y + 13, width - 26, height - 26);
    if (page.paper === "graph") {
      ctx2.strokeStyle = "rgba(113,140,154,.24)"; ctx2.lineWidth = 1;
      for (let gx = x + 26; gx < x + width; gx += 24) { ctx2.beginPath(); ctx2.moveTo(gx, y + 13); ctx2.lineTo(gx, y + height - 13); ctx2.stroke(); }
      for (let gy = y + 26; gy < y + height; gy += 24) { ctx2.beginPath(); ctx2.moveTo(x + 13, gy); ctx2.lineTo(x + width - 13, gy); ctx2.stroke(); }
    }
    if (page.paper === "linen") {
      ctx2.strokeStyle = "rgba(124,102,84,.13)"; ctx2.lineWidth = 1;
      for (let gy = y + 19; gy < y + height; gy += 10) { ctx2.beginPath(); ctx2.moveTo(x + 13, gy); ctx2.lineTo(x + width - 13, gy); ctx2.stroke(); }
    }
    ctx2.restore();
    ctx2.restore();
  }

  function drawSticker(ctx2, item) {
    const size = item.size;
    ctx2.save(); ctx2.translate(item.x, item.y); ctx2.rotate(item.rotation * Math.PI / 180);
    if (item.sticker === "tape") {
      ctx2.fillStyle = "rgba(205,174,126,.78)"; ctx2.fillRect(-size * .72, -size * .22, size * 1.44, size * .44);
      ctx2.fillStyle = "rgba(255,255,255,.16)";
      for (let x = -size * .6; x < size * .6; x += 8) ctx2.fillRect(x, -size * .18, 3, size * .36);
    } else if (item.sticker === "heart") {
      ctx2.fillStyle = "#ad544d"; ctx2.beginPath(); ctx2.moveTo(0, size * .42); ctx2.bezierCurveTo(-size * .7, -size * .04, -size * .46, -size * .5, -size * .12, -size * .2); ctx2.bezierCurveTo(0, -size * .08, 0, -size * .08, size * .12, -size * .2); ctx2.bezierCurveTo(size * .46, -size * .5, size * .7, -size * .04, 0, size * .42); ctx2.fill();
    } else if (item.sticker === "flower") {
      ctx2.fillStyle = "#c9866d";
      for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; ctx2.beginPath(); ctx2.ellipse(Math.cos(a) * size * .2, Math.sin(a) * size * .2, size * .15, size * .24, a, 0, Math.PI * 2); ctx2.fill(); }
      ctx2.fillStyle = "#d8b15d"; ctx2.beginPath(); ctx2.arc(0, 0, size * .13, 0, Math.PI * 2); ctx2.fill();
    } else if (item.sticker === "star") {
      ctx2.fillStyle = "#c89d50"; ctx2.beginPath();
      for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5; const r = i % 2 ? size * .2 : size * .43; if (!i) ctx2.moveTo(Math.cos(a) * r, Math.sin(a) * r); else ctx2.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
      ctx2.closePath(); ctx2.fill();
    } else if (item.sticker === "moon") {
      ctx2.fillStyle = "#b9a2c2"; ctx2.beginPath(); ctx2.arc(0, 0, size * .4, -.9, Math.PI * .9); ctx2.arc(size * .18, -size * .13, size * .34, Math.PI * .8, -Math.PI * .8, true); ctx2.fill();
    }
    ctx2.restore();
  }

  function wrapLines(ctx2, text, maxWidth) {
    const words = text.split(/\s+/);
    const lines = [];
    let line = "";
    for (const word of words) {
      const next = line ? `${line} ${word}` : word;
      if (line && ctx2.measureText(next).width > maxWidth) { lines.push(line); line = word; }
      else line = next;
    }
    if (line) lines.push(line);
    return lines;
  }

  function drawElement(ctx2, element, selectedId) {
    if (element.type === "sticker") {
      drawSticker(ctx2, element);
      if (selectedId === element.id) {
        ctx2.save(); ctx2.translate(element.x, element.y); ctx2.rotate(element.rotation * Math.PI / 180);
        ctx2.strokeStyle = "#a94f49"; ctx2.setLineDash([6, 4]); ctx2.lineWidth = 2;
        ctx2.strokeRect(-element.size * .6, -element.size * .6, element.size * 1.2, element.size * 1.2);
        ctx2.setLineDash([]); ctx2.restore();
      }
      return;
    }
    ctx2.save();
    ctx2.translate(element.x, element.y);
    ctx2.rotate(element.rotation * Math.PI / 180);
    if (element.type === "photo") {
      const width = element.width;
      const height = element.height;
      ctx2.shadowColor = "rgba(47,37,29,.28)"; ctx2.shadowBlur = 8; ctx2.shadowOffsetY = 4;
      ctx2.fillStyle = "#fffdf7"; ctx2.fillRect(-width / 2, -height / 2, width, height);
      ctx2.shadowColor = "transparent"; ctx2.shadowBlur = 0; ctx2.shadowOffsetY = 0;
      const image = imageFor(element.src);
      const frame = 9;
      const imageHeight = height - 44;
      if (image && image.complete && image.naturalWidth) {
        const scale = Math.max((width - frame * 2) / image.naturalWidth, imageHeight / image.naturalHeight);
        const cropWidth = (width - frame * 2) / scale;
        const cropHeight = imageHeight / scale;
        const sx = (image.naturalWidth - cropWidth) / 2;
        const sy = (image.naturalHeight - cropHeight) / 2;
        ctx2.drawImage(image, sx, sy, cropWidth, cropHeight, -width / 2 + frame, -height / 2 + frame, width - frame * 2, imageHeight);
        ctx2.fillStyle = "rgba(203,170,137,.08)"; ctx2.fillRect(-width / 2 + frame, -height / 2 + frame, width - frame * 2, imageHeight);
      } else {
        ctx2.fillStyle = "#d8d1c6"; ctx2.fillRect(-width / 2 + frame, -height / 2 + frame, width - frame * 2, imageHeight);
        ctx2.fillStyle = "#837970"; ctx2.font = "16px Caveat, cursive"; ctx2.textAlign = "center"; ctx2.fillText("photo", 0, 4);
      }
      if (element.caption) {
        ctx2.fillStyle = "#625954"; ctx2.font = "17px Caveat, cursive"; ctx2.textAlign = "center";
        ctx2.fillText(element.caption, 0, height / 2 - 22, width - 18);
      }
      if (element.date) {
        ctx2.fillStyle = "#a19387"; ctx2.font = "11px Special Elite, monospace"; ctx2.textAlign = "right";
        ctx2.fillText(element.date, width / 2 - 9, height / 2 - 7);
      }
    } else if (element.type === "note") {
      const width = element.width;
      const height = element.height;
      ctx2.shadowColor = "rgba(47,37,29,.2)"; ctx2.shadowBlur = 7; ctx2.shadowOffsetY = 3;
      ctx2.fillStyle = "rgba(250,238,202,.96)"; ctx2.fillRect(-width / 2, -height / 2, width, height);
      ctx2.shadowColor = "transparent"; ctx2.shadowBlur = 0;
      ctx2.fillStyle = "#514942"; ctx2.font = "21px Caveat, cursive"; ctx2.textAlign = "left";
      const lines = wrapLines(ctx2, element.text || "A little note to remember", width - 24).slice(0, 5);
      lines.forEach((line, index) => ctx2.fillText(line, -width / 2 + 12, -height / 2 + 30 + index * 23));
      if (element.date) { ctx2.fillStyle = "#a27462"; ctx2.font = "12px Caveat, cursive"; ctx2.textAlign = "right"; ctx2.fillText(element.date, width / 2 - 10, height / 2 - 9); }
      ctx2.strokeStyle = "rgba(164,103,84,.24)"; ctx2.lineWidth = 1;
      for (let y = -height / 2 + 39; y < height / 2 - 15; y += 23) { ctx2.beginPath(); ctx2.moveTo(-width / 2 + 10, y); ctx2.lineTo(width / 2 - 10, y); ctx2.stroke(); }
    }
    if (selectedId === element.id) {
      const width = element.width + 9;
      const height = element.height + 9;
      ctx2.strokeStyle = "#a94f49"; ctx2.setLineDash([6, 4]); ctx2.lineWidth = 2;
      ctx2.strokeRect(-width / 2, -height / 2, width, height); ctx2.setLineDash([]);
    }
    ctx2.restore();
  }

  function drawPage(page, x, y, selectedId) {
    drawPaper(ctx, page, x, y, PAGE_WIDTH, PAGE_HEIGHT);
    ctx.save(); ctx.beginPath(); ctx.rect(x + 13, y + 13, PAGE_WIDTH - 26, PAGE_HEIGHT - 26); ctx.clip();
    ctx.translate(x, y);
    page.elements.forEach((element) => drawElement(ctx, element, selectedId));
    ctx.restore();
    ctx.fillStyle = page.paper === "black" ? "rgba(240,232,218,.6)" : "#a69a8b";
    ctx.font = "12px Special Elite, monospace"; ctx.textAlign = "center";
    ctx.fillText(String(page.number).padStart(2, "0"), x + PAGE_WIDTH - 24, y + PAGE_HEIGHT - 20);
    ctx.fillStyle = page.paper === "black" ? "rgba(240,232,218,.45)" : "rgba(148,130,113,.4)";
    ctx.beginPath(); ctx.moveTo(x + PAGE_WIDTH - 40, y); ctx.lineTo(x + PAGE_WIDTH, y); ctx.lineTo(x + PAGE_WIDTH, y + 39); ctx.quadraticCurveTo(x + PAGE_WIDTH - 13, y + 25, x + PAGE_WIDTH - 40, y); ctx.fill();
  }

  function render() {
    ctx.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    ctx.fillStyle = "#292727"; ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    ctx.fillStyle = "#383433"; ctx.fillRect(22, 38, 1156, 680);
    ctx.fillStyle = "rgba(230,216,195,.08)";
    for (let i = 0; i < 210; i++) ctx.fillRect((i * 83) % 1200, (i * 137 + 15) % 760, 1, 1);
    const leftPage = book.pages[book.current];
    const rightPage = book.pages[book.current + 1];
    if (leftPage) drawPage(leftPage, PAGE_LEFT, PAGE_TOP, selected && selected.page === book.current ? selected.id : null);
    else drawBlankSide(PAGE_LEFT, PAGE_TOP);
    if (rightPage) drawPage(rightPage, PAGE_RIGHT, PAGE_TOP, selected && selected.page === book.current + 1 ? selected.id : null);
    else drawBlankSide(PAGE_RIGHT, PAGE_TOP);
    drawBinding();
    updateBookControls();
  }

  function drawBlankSide(x, y) {
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,.35)"; ctx.shadowBlur = 18; ctx.shadowOffsetY = 7;
    ctx.fillStyle = "#f2ede3"; ctx.fillRect(x, y, PAGE_WIDTH, PAGE_HEIGHT);
    ctx.restore();
    ctx.fillStyle = "#f5f0e5"; ctx.fillRect(x, y, PAGE_WIDTH, PAGE_HEIGHT);
    ctx.strokeStyle = "#d9d0c3"; ctx.lineWidth = 2; ctx.strokeRect(x + 2, y + 2, PAGE_WIDTH - 4, PAGE_HEIGHT - 4);
    ctx.fillStyle = "#a39586"; ctx.font = "23px Caveat, cursive"; ctx.textAlign = "center";
    ctx.fillText("a blank page", x + PAGE_WIDTH / 2, y + PAGE_HEIGHT / 2 - 9);
    ctx.fillStyle = "#b5a99d"; ctx.font = "15px Caveat, cursive";
    ctx.fillText("give it a little story", x + PAGE_WIDTH / 2, y + PAGE_HEIGHT / 2 + 18);
  }

  function drawBinding() {
    const gradient = ctx.createLinearGradient(586, 0, 614, 0);
    gradient.addColorStop(0, "rgba(38,35,34,.12)"); gradient.addColorStop(.48, "rgba(73,62,54,.52)"); gradient.addColorStop(1, "rgba(32,29,28,.2)");
    ctx.fillStyle = gradient; ctx.fillRect(580, PAGE_TOP, 40, PAGE_HEIGHT);
    ctx.strokeStyle = "rgba(188,166,139,.27)"; ctx.lineWidth = 1;
    for (let y = PAGE_TOP + 12; y < PAGE_TOP + PAGE_HEIGHT - 10; y += 28) {
      ctx.beginPath(); ctx.moveTo(594, y); ctx.bezierCurveTo(600, y + 7, 600, y + 15, 594, y + 22); ctx.stroke();
    }
  }

  function updateBookControls() {
    const first = book.current + 1;
    const last = Math.min(book.current + 2, book.pages.length);
    document.getElementById("page-range").textContent = `${String(first).padStart(2, "0")}—${String(last).padStart(2, "0")}`;
    const spreadCount = Math.ceil(book.pages.length / 2);
    document.getElementById("page-total").textContent = `spread ${Math.floor(book.current / 2) + 1} of ${spreadCount}`;
    document.getElementById("previous-spread").disabled = book.current === 0;
    document.getElementById("next-spread").disabled = book.current + 2 >= book.pages.length;
    const item = selected && findSelected();
    [smallButton, largeButton, leftTurnButton, rightTurnButton, removeButton].forEach((button) => { button.disabled = !item; });
    selectionLabel.textContent = item ? `${labelFor(item)} on page ${item.page + 1}.` : `Editing page ${book.activePage + 1} — choose something on the spread.`;
    const page = book.pages[book.activePage];
    document.querySelectorAll(".texture-button").forEach((button) => {
      const active = page && page.paper === button.dataset.paper;
      button.classList.toggle("active", Boolean(active));
      button.setAttribute("aria-pressed", String(Boolean(active)));
    });
  }

  function labelFor(item) {
    if (item.type === "photo") return "Photo";
    if (item.type === "note") return "Handwritten note";
    return `${item.sticker} sticker`;
  }

  function findSelected() {
    if (!selected || !book.pages[selected.page]) return null;
    const item = book.pages[selected.page].elements.find((element) => element.id === selected.id);
    return item ? { ...item, page: selected.page } : null;
  }

  function locate(pageIndex, id) {
    const page = book.pages[pageIndex];
    return page && page.elements.find((element) => element.id === id);
  }

  function addElement(element) {
    const page = book.pages[book.activePage];
    if (!page) return;
    if (page.elements.length >= 80) { updateStatus("This page is full. Add another page for more memories."); return; }
    page.elements.push({ id: uniqueId(), rotation: 0, ...element });
    selected = { page: book.activePage, id: page.elements[page.elements.length - 1].id };
    animateBook("photo-placement");
    render(); scheduleSave();
  }

  function animateBook(className) {
    const scene = document.getElementById("book-scene");
    scene.classList.remove("turning", "photo-placement");
    void scene.offsetWidth;
    scene.classList.add(className);
    setTimeout(() => scene.classList.remove(className), 600);
  }

  function addPage() {
    if (book.pages.length >= 24) { updateStatus("This book can hold up to 24 pages."); return; }
    const number = book.pages.length + 1;
    book.pages.push(newPage(number));
    book.current = Math.floor((number - 1) / 2) * 2;
    book.activePage = number - 1;
    selected = null;
    animateBook("turning"); render(); scheduleSave();
    updateStatus(`Page ${number} is ready for its first memory.`);
  }

  function turnSpread(direction) {
    const next = book.current + direction * 2;
    if (next < 0 || next >= book.pages.length) return;
    book.current = next;
    book.activePage = next;
    selected = null;
    animateBook("turning"); render();
  }

  function toCanvasPoint(event) {
    const rect = canvas.getBoundingClientRect();
    return { x: (event.clientX - rect.left) / rect.width * CANVAS_WIDTH, y: (event.clientY - rect.top) / rect.height * CANVAS_HEIGHT };
  }

  function sideForPoint(point) {
    if (point.x >= PAGE_LEFT && point.x <= PAGE_LEFT + PAGE_WIDTH && point.y >= PAGE_TOP && point.y <= PAGE_TOP + PAGE_HEIGHT) return { page: book.current, x: point.x - PAGE_LEFT, y: point.y - PAGE_TOP };
    if (point.x >= PAGE_RIGHT && point.x <= PAGE_RIGHT + PAGE_WIDTH && point.y >= PAGE_TOP && point.y <= PAGE_TOP + PAGE_HEIGHT) return { page: book.current + 1, x: point.x - PAGE_RIGHT, y: point.y - PAGE_TOP };
    return null;
  }

  function hitTest(pageIndex, x, y) {
    const page = book.pages[pageIndex];
    if (!page) return null;
    for (let i = page.elements.length - 1; i >= 0; i--) {
      const item = page.elements[i];
      const angle = -item.rotation * Math.PI / 180;
      const dx = x - item.x; const dy = y - item.y;
      const localX = dx * Math.cos(angle) - dy * Math.sin(angle);
      const localY = dx * Math.sin(angle) + dy * Math.cos(angle);
      const w = item.type === "sticker" ? item.size : item.width;
      const h = item.type === "sticker" ? item.size : item.height;
      if (Math.abs(localX) <= w / 2 && Math.abs(localY) <= h / 2) return item;
    }
    return null;
  }

  canvas.addEventListener("pointerdown", (event) => {
    const point = toCanvasPoint(event);
    const side = sideForPoint(point);
    if (!side || !book.pages[side.page]) { selected = null; render(); return; }
    book.activePage = side.page;
    const item = hitTest(side.page, side.x, side.y);
    if (!item) {
      selected = null; render(); return;
    }
    selected = { page: side.page, id: item.id };
    dragging = { page: side.page, id: item.id, startX: side.x, startY: side.y, itemX: item.x, itemY: item.y };
    canvas.setPointerCapture(event.pointerId);
    render();
  });
  canvas.addEventListener("pointermove", (event) => {
    if (!dragging || !canvas.hasPointerCapture(event.pointerId)) return;
    const point = toCanvasPoint(event);
    const side = sideForPoint(point);
    const item = locate(dragging.page, dragging.id);
    if (!item || !side || side.page !== dragging.page) return;
    item.x = bound(dragging.itemX + side.x - dragging.startX, 15, PAGE_WIDTH - 15);
    item.y = bound(dragging.itemY + side.y - dragging.startY, 15, PAGE_HEIGHT - 15);
    render();
  });
  canvas.addEventListener("pointerup", () => {
    if (!dragging) return;
    dragging = null; scheduleSave(); render();
  });
  canvas.addEventListener("pointercancel", () => { dragging = null; render(); });

  function readAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("Could not read this photo."));
      reader.onerror = () => reject(reader.error || new Error("Could not read this photo."));
      reader.readAsDataURL(file);
    });
  }

  document.getElementById("add-photo").addEventListener("click", async () => {
    const file = fileInput.files && fileInput.files[0];
    if (!file) { updateStatus("Choose a photograph first."); fileInput.focus(); return; }
    if (!/^image\/(?:jpeg|png|webp|gif)$/i.test(file.type)) { updateStatus("Choose a JPEG, PNG, WebP, or GIF image."); return; }
    if (file.size > 8 * 1024 * 1024) { updateStatus("That photo is over 8 MB. Choose a smaller image."); return; }
    if (file.size === 0) { updateStatus("This photo file is empty."); return; }
    if (photoDataSize() + file.size * 1.4 > MAX_PHOTO_DATA_CHARS) { updateStatus("This book is getting large. Export it or remove a photo before adding another."); return; }
    try {
      const photoData = await readAsDataUrl(file);
      loadImage(photoData);
      addElement({ type: "photo", src: photoData, x: 265, y: 240, width: 196, height: 222, caption: captionInput.value.trim().slice(0, 70), date: dateInput.value });
      fileInput.value = "";
      updateStatus("Photo placed. Drag it into your story.");
    } catch (error) {
      updateStatus(error.message);
    }
  });

  document.getElementById("add-note").addEventListener("click", () => {
    const text = captionInput.value.trim().slice(0, 180);
    if (!text) { updateStatus("Write a few words in the caption field first."); captionInput.focus(); return; }
    addElement({ type: "note", x: 265, y: 360, width: 220, height: 120, text, date: dateInput.value });
    updateStatus("A handwritten note is on the page.");
  });

  document.querySelectorAll(".sticker-button").forEach((button) => {
    button.addEventListener("click", () => {
      const sticker = button.dataset.sticker;
      addElement({ type: "sticker", sticker, x: 260, y: 260, size: sticker === "tape" ? 80 : 54 });
      updateStatus(`${sticker === "tape" ? "Masking tape" : "A little sticker"} added. Drag it wherever it belongs.`);
    });
  });

  document.querySelectorAll(".texture-button").forEach((button) => {
    button.addEventListener("click", () => {
      const page = book.pages[book.activePage];
      if (!page) return;
      page.paper = button.dataset.paper; render(); scheduleSave();
      updateStatus(`${button.querySelector("span").textContent} selected for page ${page.number}.`);
    });
  });

  smallButton.addEventListener("click", () => scaleSelected(.9));
  largeButton.addEventListener("click", () => scaleSelected(1.1));
  function scaleSelected(factor) {
    const item = selected && locate(selected.page, selected.id);
    if (!item) return;
    if (item.type === "sticker") item.size = bound(item.size * factor, 30, 120);
    else { item.width = bound(item.width * factor, 90, 300); item.height = bound(item.height * factor, 55, 320); }
    render(); scheduleSave();
  }
  leftTurnButton.addEventListener("click", () => rotateSelected(-15));
  rightTurnButton.addEventListener("click", () => rotateSelected(15));
  function rotateSelected(amount) {
    const item = selected && locate(selected.page, selected.id);
    if (!item) return;
    item.rotation = (item.rotation + amount + 360) % 360;
    render(); scheduleSave();
  }
  removeButton.addEventListener("click", () => {
    if (!selected) return;
    const page = book.pages[selected.page];
    page.elements = page.elements.filter((item) => item.id !== selected.id);
    selected = null; render(); scheduleSave(); updateStatus("Piece removed from the page.");
  });

  document.getElementById("previous-spread").addEventListener("click", () => turnSpread(-1));
  document.getElementById("next-spread").addEventListener("click", () => turnSpread(1));
  document.getElementById("new-page").addEventListener("click", addPage);

  function downloadFile(filename, content, type) {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url; link.download = filename; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  document.getElementById("export-project").addEventListener("click", () => {
    downloadFile("usagain-scrapbook.json", JSON.stringify(book, null, 2), "application/json");
    updateStatus("Scrapbook project file exported with its photographs.");
  });
  document.getElementById("import-project").addEventListener("click", () => document.getElementById("project-file").click());
  document.getElementById("project-file").addEventListener("change", async (event) => {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    try {
      if (file.size > 80 * 1024 * 1024) throw new Error("This scrapbook project is over 80 MB.");
      const incoming = validateBook(JSON.parse(await file.text()));
      book = incoming; selected = null;
      book.pages.forEach((page) => page.elements.forEach((element) => { if (element.type === "photo") loadImage(element.src); }));
      render(); await saveBook();
      updateStatus("Scrapbook imported. Its photos remain on this device.");
    } catch (error) {
      updateStatus(`${error.message} Your current scrapbook was not changed.`);
    } finally {
      event.target.value = "";
    }
  });

  function renderStandalonePage(page, index) {
    const pageCanvas = document.createElement("canvas");
    pageCanvas.width = 700; pageCanvas.height = 760;
    const pageCtx = pageCanvas.getContext("2d");
    const bg = page.paper === "black" ? "#302e2e" : page.paper === "graph" ? "#f3f0e8" : page.paper === "linen" ? "#eee8dc" : "#f5f0e5";
    pageCtx.fillStyle = "#fff"; pageCtx.fillRect(0, 0, pageCanvas.width, pageCanvas.height);
    pageCtx.fillStyle = bg; pageCtx.fillRect(32, 32, 636, 696);
    if (page.paper === "graph") {
      pageCtx.strokeStyle = "rgba(113,140,154,.24)";
      for (let x = 56; x < 670; x += 24) { pageCtx.beginPath(); pageCtx.moveTo(x, 32); pageCtx.lineTo(x, 728); pageCtx.stroke(); }
      for (let y = 56; y < 728; y += 24) { pageCtx.beginPath(); pageCtx.moveTo(32, y); pageCtx.lineTo(668, y); pageCtx.stroke(); }
    }
    page.elements.forEach((element) => {
      pageCtx.save(); pageCtx.translate(350 + (element.x - 265) * .8, 380 + (element.y - 292) * .8);
      if (element.type === "sticker") {
        drawSticker(pageCtx, { ...element, x: 0, y: 0, size: element.size * .8 });
        pageCtx.restore();
        return;
      }
      pageCtx.rotate(element.rotation * Math.PI / 180);
      if (element.type === "photo") {
        pageCtx.fillStyle = "#fffdf7"; pageCtx.fillRect(-element.width * .4, -element.height * .4, element.width * .8, element.height * .8);
        const image = imageFor(element.src);
        if (image && image.complete && image.naturalWidth) pageCtx.drawImage(image, -element.width * .34, -element.height * .34, element.width * .68, element.height * .56);
        pageCtx.fillStyle = "#554a43"; pageCtx.font = "18px Caveat, cursive"; pageCtx.textAlign = "center"; pageCtx.fillText(element.caption || "", 0, element.height * .33, element.width * .7);
      } else if (element.type === "note") {
        pageCtx.fillStyle = "#f5eeca"; pageCtx.fillRect(-element.width * .4, -element.height * .4, element.width * .8, element.height * .8);
        pageCtx.fillStyle = "#554a43"; pageCtx.font = "22px Caveat, cursive"; pageCtx.textAlign = "center";
        wrapLines(pageCtx, element.text, element.width * .7).slice(0, 5).forEach((line, lineIndex) => pageCtx.fillText(line, 0, -element.height * .2 + lineIndex * 24));
      }
      pageCtx.restore();
    });
    pageCtx.fillStyle = "#92877b"; pageCtx.font = "13px Special Elite, monospace"; pageCtx.textAlign = "right"; pageCtx.fillText(String(index + 1).padStart(2, "0"), 648, 710);
    return pageCanvas.toDataURL("image/png");
  }

  document.getElementById("export-page").addEventListener("click", () => {
    const page = book.pages[book.activePage];
    if (!page) return;
    const pageCanvas = document.createElement("canvas");
    pageCanvas.width = 1000; pageCanvas.height = 1100;
    const exportCtx = pageCanvas.getContext("2d");
    exportCtx.fillStyle = "#fff"; exportCtx.fillRect(0, 0, 1000, 1100);
    drawPaper(exportCtx, page, 40, 35, 920, 1030);
    exportCtx.save(); exportCtx.beginPath(); exportCtx.rect(55, 50, 890, 1000); exportCtx.clip();
    exportCtx.translate(40, 35); exportCtx.scale(1.72, 1.72);
    page.elements.forEach((item) => drawElement(exportCtx, item, null));
    exportCtx.restore();
    const link = document.createElement("a");
    link.download = `usagain-page-${String(book.activePage + 1).padStart(2, "0")}.png`;
    link.href = pageCanvas.toDataURL("image/png"); link.click();
    updateStatus(`Page ${book.activePage + 1} exported as a PNG.`);
  });

  document.getElementById("print-book").addEventListener("click", () => {
    const pages = book.pages.map((page, index) => renderStandalonePage(page, index));
    const printWindow = window.open("", "_blank");
    if (!printWindow) { updateStatus("Your browser blocked the print page. Allow pop-ups to print the scrapbook."); return; }
    const images = pages.map((src, index) => `<figure><img src="${src}" alt="Scrapbook page ${index + 1}"><figcaption>Page ${index + 1}</figcaption></figure>`).join("");
    printWindow.document.open();
    printWindow.document.write(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Printable scrapbook</title><style>body{margin:0;color:#332f2c;font:14px Georgia,serif}figure{margin:16px auto;width:min(92vw,700px);break-after:page}img{display:block;width:100%;height:auto}figcaption{text-align:center;padding:8px;color:#777} @media print{figure{width:100%;margin:0}}</style><body>${images}<script>window.addEventListener("load",()=>window.print())<\/script></body></html>`);
    printWindow.document.close();
    updateStatus("Printable scrapbook opened in a new tab.");
  });

  document.getElementById("make-gift").addEventListener("click", () => {
    const snapshot = { version: 1, pages: book.pages.map((page) => ({ paper: page.paper, elements: page.elements })) };
    const safeJson = JSON.stringify(snapshot).replace(/</g, "\\u003c");
    const giftHtml = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>A little scrapbook gift</title><style>
      *{box-sizing:border-box}body{margin:0;background:#292727;color:#f5f0e5;font:16px Georgia,serif}.wrap{max-width:980px;margin:0 auto;padding:24px}.bar{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 0}.bar button{padding:9px 13px;border:1px solid #85796e;background:#383433;color:#f5f0e5;cursor:pointer}.count{color:#d8b6a7}.page{position:relative;min-height:68vh;padding:24px;background:#f5f0e5;color:#393330;box-shadow:0 12px 35px #0005}.piece{position:absolute;transform-origin:center;max-width:42%;max-height:48%;text-align:center}.photo{padding:9px 9px 26px;background:#fffdf7;box-shadow:0 5px 15px #0003}.photo img{display:block;width:100%;max-height:35vh;object-fit:cover}.photo span{display:block;padding-top:5px;font:18px cursive}.note{padding:15px;background:#f5eeca;font:20px/1.35 cursive;white-space:pre-wrap}.sticker{font-size:38px;color:#ad544d}.paper-graph{background-color:#f3f0e8;background-image:linear-gradient(#bcc9d0 1px,transparent 1px),linear-gradient(90deg,#bcc9d0 1px,transparent 1px);background-size:24px 24px}.paper-linen{background:repeating-linear-gradient(45deg,#f1ede4,#f1ede4 2px,#e6ded1 3px)}.paper-black{background:#302e2e;color:#eee5d9}.footer{padding:12px 0;color:#b5aaa0;font:14px cursive}</style></head><body><main class="wrap"><div class="bar"><button id="prev" type="button">← Previous</button><span class="count" id="count"></span><button id="next" type="button">Next →</button></div><section id="page" class="page" aria-label="Scrapbook page"></section><div class="footer">A little book, made to be kept.</div></main><script>const book=${safeJson};let current=0;const page=document.getElementById("page");function render(){const data=book.pages[current];page.className="page "+(data.paper==="graph"?"paper-graph":data.paper==="linen"?"paper-linen":data.paper==="black"?"paper-black":"");page.replaceChildren();for(const item of data.elements){const el=document.createElement("div");el.className="piece "+item.type;el.style.left=(item.x/530*100)+"%";el.style.top=(item.y/584*100)+"%";el.style.transform="translate(-50%,-50%) rotate("+item.rotation+"deg)";if(item.type==="photo"){const img=document.createElement("img");img.src=item.src;img.alt=item.caption||"Scrapbook photograph";const caption=document.createElement("span");caption.textContent=item.caption||"";el.append(img,caption)}else if(item.type==="note"){el.textContent=item.text}else{el.textContent={heart:"♥",flower:"✿",star:"✦",moon:"☾",tape:"▰"}[item.sticker]||"✦"}page.append(el)}document.getElementById("count").textContent="Page "+(current+1)+" of "+book.pages.length;document.getElementById("prev").disabled=current===0;document.getElementById("next").disabled=current===book.pages.length-1}document.getElementById("prev").addEventListener("click",()=>{if(current>0){current--;render()}});document.getElementById("next").addEventListener("click",()=>{if(current<book.pages.length-1){current++;render()}});render();</script></body></html>`;
    downloadFile("usagain-offline-gift.html", giftHtml, "text/html;charset=utf-8");
    updateStatus("A self-contained offline gift page is ready to save.");
  });

  loadBook();
})();
