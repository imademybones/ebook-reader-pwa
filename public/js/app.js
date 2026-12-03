(function () {
  'use strict';

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker
        .register('sw.js')
        .then((reg) => {
          reg.update();
          setInterval(() => reg.update(), 60 * 60 * 1000);
        })
        .catch((err) => console.warn('SW register failed', err));
    });

    // A new service worker version just took over - reload once so the page
    // itself (not just future network requests) reflects the latest deploy.
    let swRefreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (swRefreshing) return;
      swRefreshing = true;
      window.location.reload();
    });
  }

  // ---------- Elements ----------
  const libraryView = document.getElementById('library-view');
  const readerView = document.getElementById('reader-view');
  const bookGrid = document.getElementById('book-grid');
  const emptyState = document.getElementById('empty-state');
  const addBookBtn = document.getElementById('add-book-btn');
  const fileInput = document.getElementById('file-input');

  const backBtn = document.getElementById('back-btn');
  const readerTitle = document.getElementById('reader-title');
  const viewerEl = document.getElementById('viewer');
  const tapPrev = document.getElementById('tap-prev');
  const tapNext = document.getElementById('tap-next');
  const progressSlider = document.getElementById('progress-slider');
  const progressLabel = document.getElementById('progress-label');
  const pageLabel = document.getElementById('page-label');

  const tocBtn = document.getElementById('toc-btn');
  const tocDrawer = document.getElementById('toc-drawer');
  const tocList = document.getElementById('toc-list');
  const tocClose = document.getElementById('toc-close');

  const settingsBtn = document.getElementById('settings-btn');
  const settingsDrawer = document.getElementById('settings-drawer');
  const settingsClose = document.getElementById('settings-close');
  const fontDec = document.getElementById('font-dec');
  const fontInc = document.getElementById('font-inc');
  const fontSizeLabel = document.getElementById('font-size-label');
  const themeDayBtn = document.getElementById('theme-day');
  const themeSepiaBtn = document.getElementById('theme-sepia');
  const themeNightBtn = document.getElementById('theme-night');
  const layoutSingleBtn = document.getElementById('layout-single');
  const layoutDoubleBtn = document.getElementById('layout-double');

  const drawerBackdrop = document.getElementById('drawer-backdrop');

  // ---------- State ----------
  let currentBook = null;      // epub.js Book
  let currentRendition = null; // epub.js Rendition
  let currentId = null;
  let locationsReady = false;
  let fontSize = parseInt(localStorage.getItem('reader.fontSize') || '100', 10);
  let theme = localStorage.getItem('reader.theme') || 'day';
  let layout = localStorage.getItem('reader.layout') || 'single';
  let saveTimer = null;

  // ---------- Library ----------
  async function renderLibrary() {
    const books = await DB.getAllBooks();
    books.sort((a, b) => b.addedAt - a.addedAt);
    bookGrid.innerHTML = '';
    emptyState.hidden = books.length > 0;

    for (const book of books) {
      const progress = await DB.getProgress(book.id);
      const pct = progress ? Math.round((progress.percentage || 0) * 100) : 0;

      const card = document.createElement('div');
      card.className = 'book-card';

      const cover = document.createElement('div');
      cover.className = 'book-cover';
      if (book.cover) {
        const img = document.createElement('img');
        img.src = book.cover;
        cover.appendChild(img);
      } else {
        cover.textContent = book.title;
      }

      const title = document.createElement('div');
      title.className = 'book-title';
      title.textContent = book.title;

      const author = document.createElement('div');
      author.className = 'book-author';
      author.textContent = book.author || '';

      const barWrap = document.createElement('div');
      barWrap.className = 'book-progress-bar';
      const bar = document.createElement('div');
      bar.className = 'book-progress-fill';
      bar.style.width = pct + '%';
      barWrap.appendChild(bar);

      const delBtn = document.createElement('button');
      delBtn.className = 'book-delete';
      delBtn.textContent = '×';
      delBtn.title = 'Delete book';
      delBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        if (confirm(`Remove "${book.title}" from this device?`)) {
          await DB.deleteBook(book.id);
          renderLibrary();
        }
      });

      card.appendChild(delBtn);
      card.appendChild(cover);
      card.appendChild(title);
      card.appendChild(author);
      card.appendChild(barWrap);

      card.addEventListener('click', () => openBook(book.id));
      bookGrid.appendChild(card);
    }
  }

  addBookBtn.addEventListener('click', () => fileInput.click());

  fileInput.addEventListener('change', async () => {
    const files = Array.from(fileInput.files || []);
    fileInput.value = '';
    for (const file of files) {
      await importBook(file);
    }
    renderLibrary();
  });

  async function importBook(file) {
    const arrayBuffer = await file.arrayBuffer();
    const id = await DB.hashFile(arrayBuffer);

    const existing = await DB.getBook(id);
    if (existing) return; // already in the library

    const book = ePub(arrayBuffer.slice(0));
    await book.ready;
    const metadata = await book.loaded.metadata;

    let coverDataUrl = null;
    try {
      const coverUrl = await book.coverUrl();
      if (coverUrl) {
        const resp = await fetch(coverUrl);
        const blob = await resp.blob();
        coverDataUrl = await blobToDataUrl(blob);
        URL.revokeObjectURL(coverUrl);
      }
    } catch (err) {
      console.warn('No cover extracted', err);
    }

    await DB.addBook({
      id,
      title: metadata.title || file.name.replace(/\.epub$/i, ''),
      author: metadata.creator || '',
      cover: coverDataUrl,
      file: arrayBuffer,
      addedAt: Date.now(),
    });

    book.destroy();
  }

  function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  }

  // ---------- Reader ----------
  async function openBook(id) {
    const record = await DB.getBook(id);
    if (!record) return;

    currentId = id;
    locationsReady = false;
    readerTitle.textContent = record.title;
    pageLabel.textContent = '';

    libraryView.hidden = true;
    readerView.hidden = false;

    if (currentRendition) {
      currentRendition.destroy();
      currentRendition = null;
    }
    if (currentBook) {
      currentBook.destroy();
      currentBook = null;
    }

    currentBook = ePub(record.file.slice(0));
    currentRendition = currentBook.renderTo(viewerEl, {
      width: '100%',
      height: '100%',
      flow: 'paginated',
      spread: layout === 'double' ? 'auto' : 'none',
    });

    registerThemes();
    applyFontSize();
    applyTheme();
    applyLayout();
    attachSwipeHandling(currentRendition);

    const progress = await DB.getProgress(id);
    await currentRendition.display(progress ? progress.cfi : undefined);

    currentRendition.on('relocated', onRelocated);

    currentBook.locations.generate(1600).then(() => {
      locationsReady = true;
      if (progress && progress.percentage != null) {
        progressSlider.value = Math.round(progress.percentage * 1000);
        progressLabel.textContent = Math.round(progress.percentage * 100) + '%';
      }
      const current = currentRendition.currentLocation();
      const cfi = (progress && progress.cfi) || (current && current.start && current.start.cfi);
      if (cfi) updatePageLabel(cfi);
    });

    currentBook.loaded.navigation.then((nav) => {
      tocList.innerHTML = '';
      (nav.toc || []).forEach((item) => {
        const li = document.createElement('li');
        const a = document.createElement('a');
        a.href = '#';
        a.textContent = item.label.trim();
        a.addEventListener('click', (e) => {
          e.preventDefault();
          currentRendition.display(item.href);
          closeDrawers();
        });
        li.appendChild(a);
        tocList.appendChild(li);
      });
    });
  }

  function updatePageLabel(cfi) {
    if (!locationsReady || !currentBook) {
      pageLabel.textContent = '';
      return;
    }
    const total = currentBook.locations.length();
    if (!total) {
      pageLabel.textContent = '';
      return;
    }
    const index = currentBook.locations.locationFromCfi(cfi);
    pageLabel.textContent = `Page ${index + 1} of ${total}`;
  }

  function onRelocated(location) {
    if (!currentId) return;
    const cfi = location.start.cfi;
    const percentage = locationsReady
      ? currentBook.locations.percentageFromCfi(cfi)
      : null;

    if (percentage != null) {
      progressSlider.value = Math.round(percentage * 1000);
      progressLabel.textContent = Math.round(percentage * 100) + '%';
    }

    updatePageLabel(cfi);

    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      DB.setProgress(currentId, {
        cfi,
        percentage: percentage || 0,
        lastRead: Date.now(),
      });
    }, 400);
  }

  function closeReader() {
    if (currentRendition) {
      currentRendition.destroy();
      currentRendition = null;
    }
    if (currentBook) {
      currentBook.destroy();
      currentBook = null;
    }
    currentId = null;
    readerView.hidden = true;
    libraryView.hidden = false;
    renderLibrary();
  }

  backBtn.addEventListener('click', closeReader);

  tapPrev.addEventListener('click', () => currentRendition && currentRendition.prev());
  tapNext.addEventListener('click', () => currentRendition && currentRendition.next());

  document.addEventListener('keydown', (e) => {
    if (readerView.hidden) return;
    if (e.key === 'ArrowLeft') currentRendition.prev();
    if (e.key === 'ArrowRight') currentRendition.next();
  });

  progressSlider.addEventListener('change', () => {
    if (!locationsReady || !currentBook) return;
    const pct = Number(progressSlider.value) / 1000;
    const cfi = currentBook.locations.cfiFromPercentage(pct);
    currentRendition.display(cfi);
  });

  // ---------- Drawers ----------
  function openDrawer(drawer) {
    drawer.hidden = false;
    drawerBackdrop.hidden = false;
  }
  function closeDrawers() {
    tocDrawer.hidden = true;
    settingsDrawer.hidden = true;
    drawerBackdrop.hidden = true;
  }
  tocBtn.addEventListener('click', () => openDrawer(tocDrawer));
  settingsBtn.addEventListener('click', () => openDrawer(settingsDrawer));
  tocClose.addEventListener('click', closeDrawers);
  settingsClose.addEventListener('click', closeDrawers);
  drawerBackdrop.addEventListener('click', closeDrawers);

  // ---------- Display settings ----------
  function registerThemes() {
    currentRendition.themes.register('day', {
      body: { background: '#ffffff', color: '#1a1a1a' },
    });
    currentRendition.themes.register('sepia', {
      body: { background: '#f4ecd8', color: '#5b4636' },
    });
    currentRendition.themes.register('night', {
      body: { background: '#121212', color: '#cfcfcf' },
    });
  }

  function applyFontSize() {
    fontSizeLabel.textContent = fontSize + '%';
    if (currentRendition) currentRendition.themes.fontSize(fontSize + '%');
  }

  function applyTheme() {
    themeDayBtn.classList.toggle('active', theme === 'day');
    themeSepiaBtn.classList.toggle('active', theme === 'sepia');
    themeNightBtn.classList.toggle('active', theme === 'night');
    readerView.classList.remove('theme-day', 'theme-sepia', 'theme-night');
    readerView.classList.add('theme-' + theme);
    if (currentRendition) currentRendition.themes.select(theme);
  }

  function applyLayout() {
    layoutSingleBtn.classList.toggle('active', layout === 'single');
    layoutDoubleBtn.classList.toggle('active', layout === 'double');
    if (currentRendition) currentRendition.spread(layout === 'double' ? 'auto' : 'none');
  }

  fontDec.addEventListener('click', () => {
    fontSize = Math.max(70, fontSize - 10);
    localStorage.setItem('reader.fontSize', fontSize);
    applyFontSize();
  });
  fontInc.addEventListener('click', () => {
    fontSize = Math.min(200, fontSize + 10);
    localStorage.setItem('reader.fontSize', fontSize);
    applyFontSize();
  });
  themeDayBtn.addEventListener('click', () => {
    theme = 'day';
    localStorage.setItem('reader.theme', theme);
    applyTheme();
  });
  themeSepiaBtn.addEventListener('click', () => {
    theme = 'sepia';
    localStorage.setItem('reader.theme', theme);
    applyTheme();
  });
  themeNightBtn.addEventListener('click', () => {
    theme = 'night';
    localStorage.setItem('reader.theme', theme);
    applyTheme();
  });
  layoutSingleBtn.addEventListener('click', () => {
    layout = 'single';
    localStorage.setItem('reader.layout', layout);
    applyLayout();
  });
  layoutDoubleBtn.addEventListener('click', () => {
    layout = 'double';
    localStorage.setItem('reader.layout', layout);
    applyLayout();
  });

  // ---------- Swipe to turn pages ----------
  function attachSwipeHandling(rendition) {
    let startX = 0;
    let startY = 0;
    let startT = 0;

    rendition.on('touchstart', (e) => {
      const t = e.changedTouches ? e.changedTouches[0] : e;
      startX = t.clientX;
      startY = t.clientY;
      startT = Date.now();
    });

    rendition.on('touchend', (e) => {
      const t = e.changedTouches ? e.changedTouches[0] : e;
      const dx = t.clientX - startX;
      const dy = t.clientY - startY;
      const dt = Date.now() - startT;
      const horizontalEnough = Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.2;
      if (dt > 800 || !horizontalEnough) return;
      if (dx < 0) rendition.next();
      else rendition.prev();
    });
  }

  // ---------- Init ----------
  renderLibrary();
})();
