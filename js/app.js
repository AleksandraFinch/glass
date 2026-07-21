/* Glass Archive — app core. Archive flow end-to-end; Map / Projects / Solar / Export arrive on later sheets. */
(function () {
  'use strict';

  // Shown in Settings so a redeploy is confirmable. Bump alongside sw.js VERSION.
  const APP_VERSION = 'v26';
  // Local preview only — gates dev-only helpers so the deployed app never shows them.
  const IS_DEV = location.hostname === 'localhost' || location.hostname === '127.0.0.1';

  // ---------- presets: guidance without constraint ----------
  const PRESET_MOTIFS = ['BIRDS', 'FLORAL', 'GEOMETRIC', 'FIGURES', 'ANIMALS', 'LANDSCAPE', 'HERALDIC', 'ABSTRACT', 'TEXT'];
  const PRESET_STYLES = ['MEDIEVAL', 'VICTORIAN', 'ARTS & CRAFTS', 'ART NOUVEAU', 'ART DECO', 'MODERNIST', 'CONTEMPORARY'];
  const PRESET_SETTINGS = ['CHURCH', 'HOUSE', 'PUB', 'MUSEUM', 'PUBLIC BUILDING', 'OTHER'];
  const PRESET_TECHNIQUES = ['LEAD CAME', 'COPPER FOIL', 'PAINTED & FIRED', 'FUSED', 'SLUMPED', 'ETCHED', 'SANDBLASTED', 'DALLE DE VERRE'];
  const PIECE_PHOTO_KINDS = ['MAIN', 'DETAIL', 'CONTEXT', 'OTHER'];
  const PROJECT_PHOTO_KINDS = ['SKETCH', 'CARTOON', 'CUT LIST', 'IN PROGRESS', 'FINISHED', 'OTHER'];
  const STASH_FORMS = ['SHEET', 'THIN SHEET', 'POWDER', 'FRIT', 'STRINGER', 'ROD', 'OTHER'];
  const STASH_AMOUNTS = ['FULL SHEET', '2+ SHEETS', 'LARGE OFFCUT', 'SMALL SCRAPS', 'FULL JAR', 'HALF JAR', 'RUNNING LOW'];
  // Each form lives in a bucket with its own presentation: sheets riffle like a
  // sample box, loose material (powder/frit) shows as jars, rods/stringers as a list.
  const FORM_BUCKETS = [
    { k: 'SHEETS', forms: ['SHEET', 'THIN SHEET'], view: 'deck' },
    { k: 'POWDER', forms: ['POWDER'], view: 'jar' },
    { k: 'FRIT', forms: ['FRIT'], view: 'jar' },
    { k: 'RODS', forms: ['STRINGER', 'ROD'], view: 'list' },
    { k: 'OTHER', forms: ['OTHER'], view: 'list' },
  ];
  const bucketOf = (form) => (FORM_BUCKETS.find((b) => b.forms.includes(form)) || FORM_BUCKETS[4]).k;
  const COLOUR_FAMILIES = [
    { k: 'RED', dot: '#A33B4A' }, { k: 'ORANGE', dot: '#D97E3F' }, { k: 'YELLOW', dot: '#E8C84B' },
    { k: 'GREEN', dot: '#2E7D5B' }, { k: 'TEAL', dot: '#3B8F8F' }, { k: 'BLUE', dot: '#2C5BA8' },
    { k: 'PURPLE', dot: '#6B4FA3' }, { k: 'PINK', dot: '#C77B95' }, { k: 'BROWN', dot: '#8A5A38' },
    { k: 'NEUTRAL', dot: '#B9B2A2' },
  ];
  const ACCENTS = ['#E8B84B', '#7FC4E8', '#D98E62', '#7FBF9E'];
  const ACCENT_INKS = { '#E8B84B': '#111F37', '#7FC4E8': '#0E1C33', '#D98E62': '#111F37', '#7FBF9E': '#0E1C33' };
  const DEFAULT_SETTINGS = {
    key: 'app',
    theme: 'dark',              // 'light' | 'dark' | 'auto'
    accent: '#E8B84B',
    statuses: ['GATHERING REFS', 'SKETCHING', 'CUTTING', 'COMPLETE'],
    nextNum: 1,
    drawnBy: '',
    lastExport: null,
    welcomed: false,
    toured: false,
    // The suggestion vocabularies — editable in Settings; presets are just the starting point.
    vocab: {
      motifs: [...PRESET_MOTIFS],
      styles: [...PRESET_STYLES],
      techniques: [...PRESET_TECHNIQUES],
      settings: [...PRESET_SETTINGS],
    },
  };

  // ---------- state ----------
  let leafletMap = null;
  let prevView = null;          // last rendered view — drives screen transitions
  const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Suggestion vocabulary, with preset fallback for settings saved before vocab existed.
  const VOCAB_DEFAULTS = { motifs: PRESET_MOTIFS, styles: PRESET_STYLES, techniques: PRESET_TECHNIQUES, settings: PRESET_SETTINGS };
  const vocab = (key) => (state.settings.vocab && Array.isArray(state.settings.vocab[key]))
    ? state.settings.vocab[key]
    : [...VOCAB_DEFAULTS[key]];

  const state = {
    settings: { ...DEFAULT_SETTINGS },
    pieces: [],
    projects: [],
    thumbs: new Map(),          // pieceId -> object URL of the PRIMARY photo's thumb
    photos: [],                 // photo metadata: {id, ownerType, ownerId, kind, addedAt}
    photoThumbs: new Map(),     // photoId -> object URL of that photo's thumb
    view: 'archive',            // archive | detail | map | projects | project | more
    detailId: null,
    projectId: null,
    filterChip: 'ALL',
    filterColour: 'ALL',
    query: '',
    catFamily: 'ALL',
    catQuery: '',
    stashQuery: '',
    stashBucket: 'SHEETS',
    stashIndex: 0,
    nudgeDismissed: false,
    draft: null,                // piece being created/edited in the form
    draftBlobs: null,           // {full, thumb} for a new photo
  };

  const $ = (sel, root) => (root || document).querySelector(sel);
  const app = () => $('#app');
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const fmtNum = (n) => 'No. ' + String(n).padStart(3, '0');
  const fmtDate = (ts) => {
    const d = new Date(ts);
    return [d.getDate(), d.getMonth() + 1, String(d.getFullYear()).slice(2)].map((x) => String(x).padStart(2, '0')).join('·');
  };
  const fmtCoord = (lat, lng) =>
    Math.abs(lat).toFixed(4) + '° ' + (lat >= 0 ? 'N' : 'S') + ', ' + Math.abs(lng).toFixed(4) + '° ' + (lng >= 0 ? 'E' : 'W');
  const fmtTime = (d) => String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const compassOf = (deg) => COMPASS[Math.round(((deg % 360) + 360) % 360 / 45) % 8];

  // ---------- colour matching (OKLab nearest-neighbour) ----------
  const hexToRgb = (h) => {
    const n = parseInt(h.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  };
  function srgbToOklab(r, g, b) {
    const f = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    const R = f(r), G = f(g), B = f(b);
    const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
    const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
    const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
    return [
      0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
      1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
      0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s,
    ];
  }
  // Classify a hex into one of COLOUR_FAMILIES for colour search / stash sorting.
  function familyOfHex(hex) {
    const [r, g, b] = hexToRgb(hex).map((v) => v / 255);
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
    const sat = mx === mn ? 0 : (mx - mn) / (1 - Math.abs(2 * l - 1));
    if (sat < 0.14) return 'NEUTRAL';
    let h = 0;
    if (mx === r) h = ((g - b) / (mx - mn)) % 6;
    else if (mx === g) h = (b - r) / (mx - mn) + 2;
    else h = (r - g) / (mx - mn) + 4;
    h = (h * 60 + 360) % 360;
    if (h < 15 || h >= 345) return l < 0.28 ? 'BROWN' : 'RED';
    if (h < 40) return l < 0.42 && sat < 0.6 ? 'BROWN' : 'ORANGE';
    if (h < 68) return l < 0.35 ? 'BROWN' : 'YELLOW';
    if (h < 160) return 'GREEN';
    if (h < 195) return 'TEAL';
    if (h < 255) return 'BLUE';
    if (h < 300) return 'PURPLE';
    return 'PINK';
  }
  const pieceFamilies = (p) => [...new Set((p.palette || []).map(familyOfHex))];

  // ---------- glass stash (stored in settings store, key 'stash') ----------
  let stash = { key: 'stash', items: [] };  // items: {id, code, form, amount, addedAt}
  const stashFor = (code) => stash.items.filter((it) => it.code === code);
  const saveStash = () => GDB.put('settings', stash);

  function bullseyeMatches(hex, n) {
    if (!window.BULLSEYE) return [];
    const t = srgbToOklab(...hexToRgb(hex));
    return BULLSEYE.colours
      .map((c) => {
        const o = srgbToOklab(...hexToRgb(c.hex));
        return { c, d: (t[0] - o[0]) ** 2 + (t[1] - o[1]) ** 2 + (t[2] - o[2]) ** 2 };
      })
      .sort((a, b) => a.d - b.d)
      .slice(0, n || 2)
      .map((x) => x.c);
  }

  // ---------- theme ----------
  function applyTheme() {
    const s = state.settings;
    const mode = s.theme === 'auto'
      ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
      : s.theme;
    document.documentElement.dataset.theme = mode;
    document.documentElement.style.setProperty('--acc', s.accent);
    document.documentElement.style.setProperty('--acc-ink', ACCENT_INKS[s.accent] || '#111F37');
    const meta = $('meta[name="theme-color"]');
    if (meta) meta.content = mode === 'dark' ? '#111F37' : '#FAF7F0';
  }
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (state.settings.theme === 'auto') applyTheme();
  });

  // ---------- image pipeline ----------
  function fileToImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not read image')); };
      img.src = url;
    });
  }
  function scaleToCanvas(img, maxSide) {
    const r = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * r));
    c.height = Math.max(1, Math.round(img.naturalHeight * r));
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c;
  }
  const canvasBlob = (c, q) => new Promise((res) => c.toBlob(res, 'image/jpeg', q));

  // Dominant glass colours for the glow: hue buckets weighted by saturation.
  function extractPalette(canvas) {
    const c = document.createElement('canvas');
    c.width = c.height = 32;
    c.getContext('2d').drawImage(canvas, 0, 0, 32, 32);
    const d = c.getContext('2d').getImageData(0, 0, 32, 32).data;
    const buckets = new Map();
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i] / 255, g = d[i + 1] / 255, b = d[i + 2] / 255;
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
      const sat = mx === mn ? 0 : (mx - mn) / (1 - Math.abs(2 * l - 1));
      if (sat < 0.22 || l < 0.12 || l > 0.9) continue;
      let h = 0;
      if (mx === r) h = ((g - b) / (mx - mn)) % 6;
      else if (mx === g) h = (b - r) / (mx - mn) + 2;
      else h = (r - g) / (mx - mn) + 4;
      h = Math.round(((h * 60 + 360) % 360) / 30) * 30 % 360;
      const bk = buckets.get(h) || { score: 0, r: 0, g: 0, b: 0, n: 0 };
      bk.score += sat; bk.r += d[i]; bk.g += d[i + 1]; bk.b += d[i + 2]; bk.n++;
      buckets.set(h, bk);
    }
    const top = [...buckets.values()].sort((a, b) => b.score - a.score).slice(0, 3);
    const hex = (v) => Math.round(v).toString(16).padStart(2, '0');
    const out = top.map((bk) => '#' + hex(bk.r / bk.n) + hex(bk.g / bk.n) + hex(bk.b / bk.n));
    return out.length ? out : ['#8FA9C9'];
  }

  async function processPhoto(file) {
    const img = await fileToImage(file);
    const fullC = scaleToCanvas(img, 1600);
    const thumbC = scaleToCanvas(img, 480);
    const [full, thumb] = await Promise.all([canvasBlob(fullC, 0.82), canvasBlob(thumbC, 0.8)]);
    return { full, thumb, palette: extractPalette(thumbC) };
  }

  function glowStyle(palette) {
    const a = getComputedStyle(document.documentElement).getPropertyValue('--glow-a').trim() || '0.34';
    const rgba = (hexColor) => {
      const n = parseInt(hexColor.slice(1), 16);
      return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
    };
    const p0 = palette && palette[0] ? palette[0] : '#8FA9C9';
    const p1 = palette && palette[1] ? palette[1] : p0;
    return `box-shadow: -8px 14px 30px -8px ${rgba(p0)}, 8px 14px 30px -8px ${rgba(p1)}`;
  }

  // ---------- photos ----------
  // The primary photo drives state.thumbs (pieceId -> thumb URL): MAIN if the
  // piece has one, otherwise the oldest photo.
  function pickPrimary(recs) {
    if (!recs.length) return null;
    const mains = recs.filter((r) => r.kind === 'MAIN');
    const pool = mains.length ? mains : recs;
    return pool.slice().sort((a, b) => a.addedAt - b.addedAt)[0];
  }
  const piecePhotoRecs = (id) => state.photos.filter((ph) => ph.ownerType === 'piece' && ph.ownerId === id);
  const projectPhotoRecs = (id) => state.photos.filter((ph) => ph.ownerType === 'project' && ph.ownerId === id);
  // Gallery order: primary first, then the rest oldest-to-newest.
  function orderedPiecePhotos(id) {
    const recs = piecePhotoRecs(id);
    const primary = pickPrimary(recs);
    return recs.slice().sort((a, b) => {
      if (primary) { if (a.id === primary.id) return -1; if (b.id === primary.id) return 1; }
      return a.addedAt - b.addedAt;
    });
  }
  const projectPhotos = (id) => projectPhotoRecs(id).slice().sort((a, b) => a.addedAt - b.addedAt);
  const primaryPhotoIdOf = (id) => { const p = pickPrimary(piecePhotoRecs(id)); return p ? p.id : null; };

  // Repoint the piece's primary thumb after photos are added or removed.
  function refreshPieceThumb(pieceId) {
    const primary = pickPrimary(piecePhotoRecs(pieceId));
    const url = primary ? state.photoThumbs.get(primary.id) : null;
    if (url) state.thumbs.set(pieceId, url);
    else state.thumbs.delete(pieceId);
  }

  async function addPhotoRecord({ id, ownerType, ownerId, kind, full, thumb }) {
    const rec = { id: id || (ownerId + '-' + uid()), ownerType, ownerId, kind, full, thumb, addedAt: Date.now() };
    await GDB.put('photos', rec);
    state.photos.push({ id: rec.id, ownerType, ownerId, kind, addedAt: rec.addedAt });
    if (thumb) state.photoThumbs.set(rec.id, URL.createObjectURL(thumb));
    if (ownerType === 'piece') refreshPieceThumb(ownerId);
    return rec;
  }

  async function deletePhotoRecord(photoId) {
    const meta = state.photos.find((ph) => ph.id === photoId);
    await GDB.del('photos', photoId);
    const url = state.photoThumbs.get(photoId);
    state.photos = state.photos.filter((ph) => ph.id !== photoId);
    state.photoThumbs.delete(photoId);
    if (meta && meta.ownerType === 'piece') refreshPieceThumb(meta.ownerId);
    if (url) URL.revokeObjectURL(url);   // no longer referenced by photoThumbs or thumbs
    return meta;
  }

  // ---------- persistence ----------
  async function loadAll() {
    const saved = await GDB.get('settings', 'app');
    if (saved) state.settings = { ...DEFAULT_SETTINGS, ...saved };
    const savedStash = await GDB.get('settings', 'stash');
    if (savedStash && Array.isArray(savedStash.items)) stash = savedStash;
    state.pieces = (await GDB.getAll('pieces')).sort((a, b) => b.num - a.num);
    state.projects = (await GDB.getAll('projects')).sort((a, b) => b.startedAt - a.startedAt);
    const photos = await GDB.getAll('photos');
    for (const rec of photos) {
      state.photos.push({ id: rec.id, ownerType: rec.ownerType, ownerId: rec.ownerId, kind: rec.kind, addedAt: rec.addedAt });
      if (rec.thumb) state.photoThumbs.set(rec.id, URL.createObjectURL(rec.thumb));
    }
    // Primary thumbnail per piece (kind MAIN if present, else oldest).
    for (const p of state.pieces) refreshPieceThumb(p.id);
  }
  const saveSettings = () => GDB.put('settings', state.settings);

  async function savePiece(piece, blobs) {
    await GDB.put('pieces', piece);
    if (blobs) {
      // A new piece's captured photo becomes its MAIN photo record.
      await addPhotoRecord({ id: piece.id + '-main', ownerType: 'piece', ownerId: piece.id, kind: 'MAIN', full: blobs.full, thumb: blobs.thumb });
    }
    const i = state.pieces.findIndex((p) => p.id === piece.id);
    if (i >= 0) state.pieces[i] = piece; else state.pieces.push(piece);
    state.pieces.sort((a, b) => b.num - a.num);
  }

  async function deletePiece(id) {
    await GDB.del('pieces', id);
    for (const ph of piecePhotoRecs(id)) {
      await GDB.del('photos', ph.id);
      const u = state.photoThumbs.get(ph.id);
      if (u) URL.revokeObjectURL(u);
      state.photoThumbs.delete(ph.id);
    }
    state.photos = state.photos.filter((ph) => !(ph.ownerType === 'piece' && ph.ownerId === id));
    state.thumbs.delete(id);       // its URL was revoked with the photo above
    state.pieces = state.pieces.filter((p) => p.id !== id);
    for (const pr of state.projects.filter((pr) => pr.refIds.includes(id))) {
      pr.refIds = pr.refIds.filter((r) => r !== id);
      await GDB.put('projects', pr);
    }
  }

  async function saveProject(pr) {
    await GDB.put('projects', pr);
    const i = state.projects.findIndex((x) => x.id === pr.id);
    if (i >= 0) state.projects[i] = pr; else state.projects.unshift(pr);
  }
  async function deleteProject(id) {
    await GDB.del('projects', id);
    for (const ph of projectPhotoRecs(id)) {
      await GDB.del('photos', ph.id);
      const u = state.photoThumbs.get(ph.id);
      if (u) URL.revokeObjectURL(u);
      state.photoThumbs.delete(ph.id);
    }
    state.photos = state.photos.filter((ph) => !(ph.ownerType === 'project' && ph.ownerId === id));
    state.projects = state.projects.filter((pr) => pr.id !== id);
  }
  const isDone = (pr) => state.settings.statuses.indexOf(pr.status) === state.settings.statuses.length - 1;

  // ---------- shared render bits ----------
  function titleblock(title, sheet, metaCells) {
    const drawn = state.settings.drawnBy ? `DRAWN BY <b>${esc(state.settings.drawnBy)}</b>` : `REV <b>${fmtDate(Date.now())}</b>`;
    const cells = metaCells.map((c) => `<div>${c}</div>`).join('') + `<div>${drawn}</div>`;
    return `
      <div class="titleblock">
        <div class="tb-top"><h1>${title}</h1><span class="sheet">${sheet}</span></div>
        <div class="tb-meta">${cells}</div>
      </div>`;
  }

  const ICONS = {
    grid: '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke-width="1.5"><rect x="2" y="2" width="7" height="7"/><rect x="11" y="2" width="7" height="7"/><rect x="2" y="11" width="7" height="7"/><rect x="11" y="11" width="7" height="7"/></svg>',
    map: '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke-width="1.5"><path d="M10 18 C10 18 16 12.5 16 8 A6 6 0 0 0 4 8 C4 12.5 10 18 10 18 Z"/><circle cx="10" cy="8" r="2.2"/></svg>',
    cam: '<svg width="22" height="22" viewBox="0 0 22 22" fill="none" stroke-width="1.6"><rect x="2" y="6" width="18" height="13" rx="2.5"/><path d="M7.5 6 L9 3.5 H13 L14.5 6"/><circle cx="11" cy="12.5" r="3.6"/></svg>',
    proj: '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke-width="1.5"><path d="M3 4 H8 L10 6.5 H17 V16 H3 Z"/><path d="M3 9 H17"/></svg>',
    more: '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke-width="1.5"><path d="M4 4 H16 M4 10 H16 M4 16 H10"/></svg>',
    search: '<svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke-width="1.6"><circle cx="6" cy="6" r="4.6"/><path d="M9.5 9.5 L13 13"/></svg>',
    refresh: '<svg width="20" height="20" viewBox="0 0 22 22" fill="none" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M18 11 a7 7 0 1 1 -2.05 -4.95"/><path d="M18 4 v3.4 h-3.4"/></svg>',
    sun: '<svg width="20" height="20" viewBox="0 0 22 22" fill="none" stroke-width="1.6" stroke-linecap="round"><circle cx="11" cy="11" r="4"/><path d="M11 2.5 V5 M11 17 V19.5 M2.5 11 H5 M17 11 H19.5 M4.9 4.9 L6.7 6.7 M15.3 15.3 L17.1 17.1 M17.1 4.9 L15.3 6.7 M6.7 15.3 L4.9 17.1"/></svg>',
    save: '<svg width="20" height="20" viewBox="0 0 22 22" fill="none" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M11 3 V13"/><path d="M6.5 9 L11 13.5 L15.5 9"/><path d="M4 17.5 H18"/></svg>',
  };

  function navHTML() {
    const item = (view, icon, label) =>
      `<button class="item ${state.view === view ? 'on' : ''}" data-nav="${view}">${ICONS[icon]}${label}</button>`;
    return `
      <div class="nav">
        ${item('archive', 'grid', 'ARCHIVE')}
        ${item('map', 'map', 'MAP')}
        <button class="cam" data-nav="add" aria-label="Add piece">${ICONS.cam}</button>
        ${item('projects', 'proj', 'PROJECTS')}
        ${item('more', 'more', 'MORE')}
      </div>`;
  }

  // Paint a screen into the app shell: content scrolls, nav is the bottom flex child.
  function paint(content) {
    app().innerHTML = '<div class="screen-scroll">' + content + '</div>' + navHTML();
  }

  // ---------- archive screen ----------
  // ---------- search matching ----------
  // Every query word must appear somewhere (substring); words of 4+ letters
  // also tolerate a single typo against any word in the haystack.
  function editDist1(a, b) {
    if (a === b) return true;
    if (a.length === b.length) {
      // one substitution, or one adjacent swap (the commonest typo)
      let i = 0;
      while (i < a.length && a[i] === b[i]) i++;
      if (a.slice(i + 1) === b.slice(i + 1)) return true;
      return a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2);
    }
    // one insertion / deletion
    const [s, l] = a.length < b.length ? [a, b] : [b, a];
    if (l.length - s.length > 1) return false;
    let i = 0;
    while (i < s.length && s[i] === l[i]) i++;
    return s.slice(i) === l.slice(i + 1);
  }
  function matchesQuery(hay, query) {
    const words = query.toUpperCase().split(/\s+/).filter(Boolean);
    if (!words.length) return true;
    const H = hay.toUpperCase();
    let hayWords = null;
    return words.every((w) => {
      if (H.includes(w)) return true;
      if (w.length < 4) return false;
      if (!hayWords) hayWords = H.split(/[^A-Z0-9]+/).filter((x) => x.length > 1);
      return hayWords.some((hw) => editDist1(hw, w));
    });
  }

  function pieceMatches(p) {
    if (state.filterChip !== 'ALL' && !(p.motifs || []).includes(state.filterChip)) return false;
    if (state.filterColour !== 'ALL' && !pieceFamilies(p).includes(state.filterColour)) return false;
    if (!state.query) return true;
    const hay = [p.title, p.site, p.notes, ...(p.motifs || []), ...(p.styles || []), ...(p.tags || []),
      ...(p.techniques || []), ...pieceFamilies(p), p.setting, fmtNum(p.num)]
      .filter(Boolean).join(' ');
    return matchesQuery(hay, state.query);
  }

  function renderArchive() {
    const sites = new Set(state.pieces.map((p) => (p.site || '').trim().toUpperCase()).filter(Boolean));
    const shown = state.pieces.filter(pieceMatches);
    const usedMotifs = new Set(state.pieces.flatMap((p) => p.motifs || []));
    const chipList = ['ALL', ...vocab('motifs').filter((m) => usedMotifs.has(m) || state.pieces.length === 0),
      ...[...usedMotifs].filter((m) => !vocab('motifs').includes(m)).sort()];

    const cards = shown.map((p) => `
      <div class="card" data-open="${p.id}">
        <div class="frame" style="${glowStyle(p.palette)}">
          <img src="${state.thumbs.get(p.id) || ''}" alt="">
        </div>
        <div class="cap"><b>${esc(fmtNum(p.num))} — ${esc(p.title || 'UNTITLED')}</b><br>${esc(p.site || '—')}</div>
      </div>`).join('');

    const empty = `
      <div class="empty">
        NO PIECES ${state.pieces.length ? 'MATCH' : 'YET'}<br>
        ${state.pieces.length ? 'ADJUST SEARCH OR FILTER' : `TAP THE CAMERA TO CAPTURE <b>${esc(fmtNum(state.settings.nextNum))}</b>`}
      </div>`;

    const usedFamilies = new Set(state.pieces.flatMap(pieceFamilies));
    const colourChips = COLOUR_FAMILIES.filter((f) => usedFamilies.has(f.k));
    const days = state.settings.lastExport ? Math.floor((Date.now() - state.settings.lastExport) / 86400000) : null;
    const nudge = state.pieces.length > 0 && !state.nudgeDismissed && (days === null || days > 30) ? `
      <div class="nudge">
        <span class="nudge-txt">${days === null ? 'NO BACKUP YET' : 'LAST BACKUP ' + days + ' DAYS AGO'} — KEEP A COPY OFF THE PHONE</span>
        <button class="nudge-go" data-nudge-go>EXPORT</button>
        <button class="nudge-x" data-nudge-x aria-label="Dismiss">&times;</button>
      </div>` : '';

    paint(`
      ${titleblock('GLASS ARCHIVE', 'SHEET 01 / GALLERY', [`PIECES <b>${state.pieces.length}</b>`, `SITES <b>${sites.size}</b>`])}
      ${nudge}
      <div class="search">${ICONS.search}<input id="q" type="search" placeholder="SEARCH MOTIF, PLACE, COLOUR…" value="${esc(state.query)}"></div>
      <div class="chips">${chipList.map((c) => `<button class="chip ${state.filterChip === c ? 'on' : ''}" data-chip="${esc(c)}">${esc(c)}</button>`).join('')}</div>
      ${colourChips.length > 1 ? `<div class="chips colour-chips">
        <button class="chip dotchip ${state.filterColour === 'ALL' ? 'on' : ''}" data-colchip="ALL">ALL</button>
        ${colourChips.map((f) => `<button class="chip dotchip ${state.filterColour === f.k ? 'on' : ''}" data-colchip="${f.k}"><span class="dot" style="background:${f.dot}"></span>${f.k}</button>`).join('')}
      </div>` : ''}
      ${shown.length ? `<div class="grid">${cards}</div>` : empty}
      `);

    const q = $('#q');
    q.addEventListener('input', () => { state.query = q.value; refreshGridOnly(); });
    app().querySelectorAll('[data-colchip]').forEach((b) => b.addEventListener('click', () => {
      state.filterColour = b.dataset.colchip; render();
    }));
    const ng = app().querySelector('[data-nudge-go]');
    if (ng) ng.addEventListener('click', () => { state.view = 'more'; render(); });
    const nx = app().querySelector('[data-nudge-x]');
    if (nx) nx.addEventListener('click', () => { state.nudgeDismissed = true; render(); });
    bindCommon();
  }

  function refreshGridOnly() {
    // Re-render but keep the search input focused and its value.
    const pos = $('#q').selectionStart;
    renderArchive();
    const q = $('#q');
    q.focus();
    q.setSelectionRange(pos, pos);
  }

  // ---------- detail screen ----------
  function renderDetail() {
    const p = state.pieces.find((x) => x.id === state.detailId);
    if (!p) { state.view = 'archive'; return renderArchive(); }
    const chips = (arr) => (arr && arr.length ? arr.map((m) => `<span class="minichip">${esc(m)}</span>`).join('') : '—');
    const dots = (p.palette || []).map((c) => `<span class="cdot" style="background:${esc(c)}"></span>`).join('');

    const photos = orderedPiecePhotos(p.id);
    const canDelete = photos.length > 1;
    const frames = photos.map((ph) => `
      <div style="position:relative; flex:0 0 100%; scroll-snap-align:center; border:1px solid var(--line); background:var(--bg2);">
        <img data-full="${esc(ph.id)}" src="${state.photoThumbs.get(ph.id) || ''}" alt="" style="width:100%; max-height:46vh; object-fit:contain; display:block;">
        ${canDelete ? `<button data-delphoto="${esc(ph.id)}" aria-label="Delete photo" style="position:absolute; top:8px; right:8px; width:26px; height:26px; border-radius:50%; background:rgba(8,14,26,.6); color:#FAF7F0; font-size:15px; line-height:1; display:flex; align-items:center; justify-content:center;">&times;</button>` : ''}
      </div>`).join('');
    const gallery = photos.length ? `
      <div id="dGal" class="d-gallery-scroll" style="display:flex; overflow-x:auto; scroll-snap-type:x mandatory; -webkit-overflow-scrolling:touch; scrollbar-width:none; margin:8px 16px 0;">
        ${frames}
      </div>
      <div style="display:flex; justify-content:space-between; align-items:center; margin:8px 16px 0; font-family:var(--mono); font-size:9px; letter-spacing:.12em; color:var(--mut);">
        <span id="galKind">${esc(photos[0].kind)}</span>
        ${photos.length > 1 ? `<span id="galCount">1 / ${photos.length}</span>` : ''}
      </div>`
      : `<div class="d-photo" style="display:flex; align-items:center; justify-content:center; min-height:120px; color:var(--mut); font-family:var(--mono); font-size:10px; letter-spacing:.12em;">NO PHOTO</div>`;

    paint(`
      <div class="topbar">
        <button data-nav="archive">&larr; ARCHIVE</button>
        <b>${esc(fmtNum(p.num))}</b>
        <span><button data-edit="${p.id}">EDIT</button>&nbsp;&nbsp;<button class="danger" data-delete="${p.id}">DELETE</button></span>
      </div>
      ${gallery}
      <button data-addphoto style="display:block; margin:12px 16px 0; width:calc(100% - 32px); padding:12px; text-align:center; border:1.5px dashed var(--line2); border-radius:2px; font-family:var(--mono); font-size:10px; letter-spacing:.12em; color:var(--mut);">+ ADD PHOTO</button>
      <div class="spec">
        <div class="s-row"><div class="s-key">TITLE</div><div class="s-val">${esc(p.title || 'UNTITLED')}</div></div>
        <div class="s-row"><div class="s-key">MOTIF</div><div class="s-val">${chips(p.motifs)}</div></div>
        <div class="s-row"><div class="s-key">STYLE</div><div class="s-val">${chips(p.styles)}</div></div>
        <div class="s-row"><div class="s-key">TECHNIQUE</div><div class="s-val">${chips(p.techniques)}</div></div>
        <div class="s-row"><div class="s-key">SETTING</div><div class="s-val">${esc(p.setting || '—')}</div></div>
        <button class="s-row tap" data-colours><div class="s-key">COLOURS</div><div class="s-val">${dots || '—'}<span class="row-hint">GLASS MATCHES &rsaquo;</span></div></button>
        <div class="s-row"><div class="s-key">SITE</div><div class="s-val">${esc(p.site || '—')}${p.lat != null ? '<br>' + fmtCoord(p.lat, p.lng) : ''}</div></div>
        <div class="s-row"><div class="s-key">TAKEN</div><div class="s-val">${fmtDate(p.takenAt || p.addedAt)}</div></div>
        <div class="s-row"><div class="s-key">TAGS</div><div class="s-val">${chips(p.tags)}</div></div>
        <button class="s-row tap" data-projrow><div class="s-key">PROJECTS</div><div class="s-val">${state.projects.filter((pr) => pr.refIds.includes(p.id)).map((pr) => `<span class="minichip proj">${esc(pr.name)}</span>`).join('') }<span class="minichip dashed">+ ADD</span></div></button>
        <div class="s-row"><div class="s-key">NOTES</div><div class="s-val" style="color:var(--ink2)">${esc(p.notes || '—')}</div></div>
        ${p.lat != null && window.GSolar ? `<button class="s-row tap" data-solar><div class="s-key">SOLAR</div><div class="s-val"><span style="color:var(--ink2)">SUN PATH &amp; LIGHT</span><span class="row-hint">SHEET &rsaquo;</span></div></button>` : ''}
      </div>
      `);

    const colBtn = app().querySelector('[data-colours]');
    if (colBtn) colBtn.addEventListener('click', () => openColourSheet(p));
    const projBtn = app().querySelector('[data-projrow]');
    if (projBtn) projBtn.addEventListener('click', () => openPieceProjectsSheet(p));
    const solBtn = app().querySelector('[data-solar]');
    if (solBtn) solBtn.addEventListener('click', () => { state.view = 'solar'; render(); });

    // add-photo affordance
    const addBtn = app().querySelector('[data-addphoto]');
    if (addBtn) addBtn.addEventListener('click', () => openAddPhotoSheet({ ownerType: 'piece', ownerId: p.id }));
    // per-frame delete (only present when the piece has >1 photo)
    app().querySelectorAll('[data-delphoto]').forEach((b) => b.addEventListener('click', async () => {
      if (!confirm('Delete this photo? This cannot be undone.')) return;
      await deletePhotoRecord(b.dataset.delphoto);
      render();
      toast('PHOTO REMOVED');
    }));

    // gallery: upgrade each frame to full resolution as it comes into view, and
    // keep the counter / kind label in step with the current frame.
    const gal = $('#dGal');
    if (gal) {
      const imgs = gal.querySelectorAll('img[data-full]');
      const upgrade = (img) => {
        if (!img || img.dataset.up) return;
        img.dataset.up = '1';
        GDB.get('photos', img.dataset.full).then((rec) => { if (rec && rec.full) img.src = URL.createObjectURL(rec.full); });
      };
      upgrade(imgs[0]);
      gal.addEventListener('scroll', () => {
        const i = Math.round(gal.scrollLeft / gal.clientWidth);
        const ph = photos[i];
        if (!ph) return;
        const kEl = $('#galKind'); if (kEl) kEl.textContent = ph.kind;
        const cEl = $('#galCount'); if (cEl) cEl.textContent = (i + 1) + ' / ' + photos.length;
        upgrade(imgs[i]);
      }, { passive: true });
    }
    bindCommon();
  }

  // ---------- geocoding (OSM Nominatim) ----------
  async function geocode(q) {
    const url = 'https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&q=' + encodeURIComponent(q);
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error('geocode failed');
    return res.json();
  }
  const shortPlace = (r) => r.display_name.split(',').slice(0, 2).join(',');

  // ---------- map screen ----------
  function renderMap() {
    const pinned = state.pieces.filter((p) => p.lat != null && p.lng != null);
    const unpinned = state.pieces.length - pinned.length;
    const sites = new Set(pinned.map((p) => (p.site || '').trim().toUpperCase()).filter(Boolean));
    const note = unpinned
      ? `${unpinned} PIECE${unpinned === 1 ? '' : 'S'} WITHOUT A PIN — ADD VIA EDIT`
      : (pinned.length ? 'EVERY PIECE IS PINNED' : 'NO PINS YET — PIN A LOCATION WHEN ADDING A PIECE');

    paint(`
      ${titleblock('MAP', 'SHEET 02 / SURVEY', [`PINNED <b>${pinned.length}</b>`, `SITES <b>${sites.size}</b>`])}
      <div class="search" style="margin-bottom:0">${ICONS.search}<input id="mapQ" type="search" placeholder="FIND ADDRESS OR PLACE…" enterkeyhint="search"></div>
      <div class="map-wrap">
        <div id="mapResults" class="geo-results" hidden></div>
        <div id="map" class="map-canvas"></div>
      </div>
      <div class="map-note">${note}</div>
      `);
    bindCommon();

    const mapQ = $('#mapQ');
    mapQ.addEventListener('keydown', async (e) => {
      if (e.key !== 'Enter' || !mapQ.value.trim()) return;
      const box = $('#mapResults');
      box.hidden = false;
      box.innerHTML = '<div class="geo-row muted">SEARCHING…</div>';
      try {
        const results = await geocode(mapQ.value.trim());
        box.innerHTML = results.length
          ? results.map((r, i) => `<button class="geo-row" data-geo="${i}">${esc(shortPlace(r))}<span>${esc(r.display_name.split(',').slice(2, 4).join(','))}</span></button>`).join('')
          : '<div class="geo-row muted">NO MATCHES</div>';
        box.querySelectorAll('[data-geo]').forEach((b) => b.addEventListener('click', () => {
          const r = results[+b.dataset.geo];
          box.hidden = true;
          if (leafletMap) {
            leafletMap.setView([+r.lat, +r.lon], 15);
            L.circleMarker([+r.lat, +r.lon], { radius: 10, color: state.settings.accent, weight: 2, fillOpacity: 0.15 }).addTo(leafletMap);
          }
        }));
      } catch {
        box.innerHTML = '<div class="geo-row muted">SEARCH NEEDS A CONNECTION</div>';
      }
    });

    if (typeof L === 'undefined') { $('#map').textContent = 'MAP LIBRARY MISSING'; return; }
    const map = L.map('map', { zoomControl: false });
    leafletMap = map;
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(map);

    if (pinned.length) {
      const bounds = [];
      for (const p of pinned) {
        const c = (p.palette && p.palette[0]) || '#E8B84B';
        const icon = L.divIcon({
          className: 'glass-pin-wrap',
          html: `<span class="glass-pin" style="background:${c}; box-shadow: 0 0 12px ${c}"></span>`,
          iconSize: [18, 18], iconAnchor: [9, 9],
        });
        const m = L.marker([p.lat, p.lng], { icon }).addTo(map);
        const pop = document.createElement('div');
        pop.className = 'map-pop';
        pop.innerHTML = `<img src="${state.thumbs.get(p.id) || ''}" alt=""><div class="t"><b>${esc(fmtNum(p.num))}</b><br>${esc(p.title || 'UNTITLED')}<br><span style="color:var(--mut)">${esc(p.site || '')}</span></div>`;
        pop.addEventListener('click', () => { state.view = 'detail'; state.detailId = p.id; render(); });
        m.bindPopup(pop, { closeButton: false });
        bounds.push([p.lat, p.lng]);
      }
      map.fitBounds(bounds, { padding: [40, 40], maxZoom: 14 });
    } else {
      map.setView([54.5, -2.5], 5);
    }
    setTimeout(() => { if (leafletMap === map) map.invalidateSize(); }, 60);
  }

  // ---------- projects ----------
  const projRefs = (pr) => pr.refIds.map((id) => state.pieces.find((p) => p.id === id)).filter(Boolean);

  function renderProjects() {
    const done = state.projects.filter(isDone).length;
    const cards = state.projects.map((pr) => {
      const refs = projRefs(pr);
      const thumbs = refs.slice(0, 3).map((p) =>
        `<div class="t"><img src="${state.thumbs.get(p.id) || ''}" alt=""></div>`).join('');
      const more = refs.length > 3 ? `<div class="t more">+${refs.length - 3}</div>` : '';
      const noteBit = pr.notes ? ' · ' + esc(pr.notes.slice(0, 42).toLowerCase()) : '';
      return `
        <div class="proj-card" data-openproj="${pr.id}">
          <div class="p-head">
            <span class="name">${esc(pr.name)}</span>
            <span class="stamp ${isDone(pr) ? 'done' : ''}">${esc(pr.status)}</span>
          </div>
          ${refs.length ? `<div class="p-thumbs">${thumbs}${more}</div>` : ''}
          <div class="p-foot"><b>${refs.length} REF${refs.length === 1 ? '' : 'S'}</b> · STARTED ${fmtDate(pr.startedAt)}${noteBit}</div>
        </div>`;
    }).join('');

    paint(`
      ${titleblock('PROJECTS', 'SHEET 03 / WORKBENCH', [`ACTIVE <b>${state.projects.length - done}</b>`, `COMPLETE <b>${done}</b>`])}
      ${cards || `<div class="empty">NO PROJECT SHEETS YET<br>GATHER REFERENCES FOR A PIECE TO MAKE</div>`}
      <button class="newproj" data-newproj>+ NEW PROJECT SHEET</button>
      `);

    app().querySelectorAll('[data-openproj]').forEach((el) => el.addEventListener('click', () => {
      state.view = 'project'; state.projectId = el.dataset.openproj; render();
    }));
    const nb = app().querySelector('[data-newproj]');
    if (nb) nb.addEventListener('click', () => openProjectForm(null));
    bindCommon();
  }

  function renderProject() {
    const pr = state.projects.find((x) => x.id === state.projectId);
    if (!pr) { state.view = 'projects'; return renderProjects(); }
    const refs = projRefs(pr);
    const photos = projectPhotos(pr.id);
    const sheetNo = 'P-' + String(state.projects.length - state.projects.indexOf(pr)).padStart(2, '0');
    const tiles = refs.map((p) => `
      <div class="p-cell" data-open="${p.id}">
        <div class="frame"><img src="${state.thumbs.get(p.id) || ''}" alt=""></div>
        <div class="cap"><b>${esc(fmtNum(p.num))}</b><br>${esc(p.title || 'UNTITLED')}</div>
      </div>`).join('');

    paint(`
      <div class="topbar">
        <button data-nav="projects">&larr; PROJECTS</button>
        <span></span>
        <button data-editproj>EDIT</button>
      </div>
      <div class="titleblock">
        <div class="tb-top"><h1>${esc(pr.name)}</h1><button class="stamp ${isDone(pr) ? 'done' : ''}" data-stamp>${esc(pr.status)}</button></div>
        <div class="tb-meta">
          <div>REFS <b>${refs.length}</b></div>
          <div>STARTED <b>${fmtDate(pr.startedAt)}</b></div>
          <div>SHEET <b>${sheetNo}</b></div>
        </div>
      </div>
      ${pr.notes ? `<div class="p-notes"><span class="k">NOTES</span>${esc(pr.notes)}</div>` : ''}
      ${refs.length ? `<div class="f-section" style="margin-bottom:0"><div class="f-label">REFERENCES</div></div>
      <div class="p-grid">${tiles}</div>` : ''}
      ${photos.length ? `<div class="f-section" style="margin-bottom:0"><div class="f-label">PROJECT PHOTOS</div></div>
      <div class="d-gallery-scroll" style="display:flex; gap:12px; overflow-x:auto; -webkit-overflow-scrolling:touch; scrollbar-width:none; padding:2px 16px 4px;">
        ${photos.map((ph) => `
          <button data-photoview="${esc(ph.id)}" style="flex:0 0 auto; width:96px; text-align:left; font-family:var(--mono);">
            <div style="border:1px solid var(--line); background:var(--bg2); aspect-ratio:1; overflow:hidden;">
              <img src="${state.photoThumbs.get(ph.id) || ''}" alt="" style="width:100%; height:100%; object-fit:cover; display:block;">
            </div>
            <div style="font-size:8px; letter-spacing:.08em; color:var(--mut); margin-top:5px;">${esc(ph.kind)}</div>
          </button>`).join('')}
      </div>` : ''}
      ${!refs.length && !photos.length ? '<div class="empty">NOTHING ON THIS SHEET YET<br>ADD REFERENCES OR PHOTOS BELOW</div>' : ''}
      <button class="newproj" data-addto><span class="plus">+</span> ADD TO SHEET</button>
      `);

    app().querySelector('[data-editproj]').addEventListener('click', () => openProjectForm(pr));
    app().querySelector('[data-stamp]').addEventListener('click', () => openStatusSheet(pr));
    app().querySelector('[data-addto]').addEventListener('click', () => openProjectAddSheet(pr));
    app().querySelectorAll('[data-photoview]').forEach((b) => b.addEventListener('click', () => openPhotoLightbox(b.dataset.photoview)));
    bindCommon();
  }

  function openProjectAddSheet(pr) {
    killOverlays();
    const div = document.createElement('div');
    div.className = 'overlay';
    div.innerHTML = `
      <div class="action-sheet">
        <div class="f-label" style="margin-bottom:12px">ADD TO ${esc(pr.name)}</div>
        <button class="opt primary-opt" data-add-ref>${ICONS.grid} ADD REFERENCE FROM ARCHIVE</button>
        <button class="opt" data-add-photo>${ICONS.cam} ADD PHOTO — SKETCH, CARTOON…</button>
        <button class="cancel">CANCEL</button>
      </div>`;
    document.body.appendChild(div);
    div.addEventListener('click', (e) => {
      if (e.target === div || e.target.classList.contains('cancel')) return closeOverlay(div);
      if (e.target.closest('[data-add-ref]')) { closeOverlay(div); openAddRefsSheet(pr); }
      else if (e.target.closest('[data-add-photo]')) { closeOverlay(div); openAddPhotoSheet({ ownerType: 'project', ownerId: pr.id }); }
    });
  }

  function openProjectForm(existing) {
    killOverlays();
    const pr = existing
      ? JSON.parse(JSON.stringify(existing))
      : { id: uid(), name: '', status: state.settings.statuses[0], notes: '', refIds: [], startedAt: Date.now() };
    const div = document.createElement('div');
    div.className = 'overlay';
    div.innerHTML = `
      <div class="action-sheet">
        <div class="f-label" style="margin-bottom:12px">${existing ? 'EDIT PROJECT SHEET' : 'NEW PROJECT SHEET'}</div>
        <input id="prName" class="f-input" placeholder="E.G. FRONT DOOR PANEL" value="${esc(pr.name)}" style="margin-bottom:12px">
        <div class="f-chips" id="prStatus" style="margin-bottom:12px">
          ${state.settings.statuses.map((s) => `<button class="chip ${pr.status === s ? 'on' : ''}" data-st="${esc(s)}">${esc(s)}</button>`).join('')}
        </div>
        <textarea id="prNotes" class="f-textarea" placeholder="MEASUREMENTS, PALETTE, IDEAS…" style="margin-bottom:14px">${esc(pr.notes)}</textarea>
        <button class="opt" id="prSave" style="justify-content:center; background: var(--acc); color: var(--acc-ink); border-color: var(--acc); font-weight:700">SAVE SHEET</button>
        ${existing ? '<button class="cancel" id="prDelete" style="color:#C25B6A">DELETE PROJECT (KEEPS THE PIECES)</button>' : ''}
        <button class="cancel">CANCEL</button>
      </div>`;
    document.body.appendChild(div);
    div.addEventListener('click', (e) => { if (e.target === div || (e.target.classList.contains('cancel') && e.target.id !== 'prDelete')) closeOverlay(div); });
    $('#prStatus', div).addEventListener('click', (e) => {
      const b = e.target.closest('[data-st]');
      if (!b) return;
      pr.status = b.dataset.st;
      $('#prStatus', div).querySelectorAll('.chip').forEach((c) => c.classList.toggle('on', c.dataset.st === pr.status));
    });
    $('#prSave', div).addEventListener('click', async () => {
      pr.name = ($('#prName', div).value.trim() || 'UNTITLED PROJECT').toUpperCase();
      pr.notes = $('#prNotes', div).value.trim();
      await saveProject(pr);
      closeOverlay(div);
      state.view = 'project'; state.projectId = pr.id;
      render();
      toast(existing ? 'SHEET UPDATED' : 'SHEET OPENED');
    });
    const del = $('#prDelete', div);
    if (del) del.addEventListener('click', async () => {
      if (!confirm('Delete project "' + pr.name + '"? The pieces stay in the archive.')) return;
      await deleteProject(pr.id);
      closeOverlay(div);
      state.view = 'projects';
      render();
      toast('SHEET DELETED');
    });
  }

  function openStatusSheet(pr) {
    killOverlays();
    const div = document.createElement('div');
    div.className = 'overlay';
    div.innerHTML = `
      <div class="action-sheet">
        <div class="f-label" style="margin-bottom:12px">STATUS — ${esc(pr.name)}</div>
        ${state.settings.statuses.map((s) => `<button class="opt ${pr.status === s ? 'sel' : ''}" data-st="${esc(s)}">${esc(s)}</button>`).join('')}
        <button class="cancel">CANCEL</button>
      </div>`;
    document.body.appendChild(div);
    div.addEventListener('click', async (e) => {
      if (e.target === div || e.target.classList.contains('cancel')) return closeOverlay(div);
      const b = e.target.closest('[data-st]');
      if (!b) return;
      pr.status = b.dataset.st;
      await saveProject(pr);
      closeOverlay(div);
      render();
    });
  }

  function openAddRefsSheet(pr) {
    killOverlays();
    const div = document.createElement('div');
    div.className = 'overlay';
    const cells = state.pieces.map((p) => `
      <button class="rp ${pr.refIds.includes(p.id) ? 'on' : ''}" data-rp="${p.id}">
        <img src="${state.thumbs.get(p.id) || ''}" alt="">
        <span>${esc(fmtNum(p.num))}</span>
      </button>`).join('');
    div.innerHTML = `
      <div class="action-sheet">
        <div class="f-label" style="margin-bottom:12px">REFS — ${esc(pr.name)}</div>
        <div class="refpick">${cells || '<div class="f-hint">THE ARCHIVE IS EMPTY</div>'}</div>
        <button class="opt" id="rpDone" style="justify-content:center; background: var(--acc); color: var(--acc-ink); border-color: var(--acc); font-weight:700">DONE</button>
      </div>`;
    document.body.appendChild(div);
    div.querySelectorAll('[data-rp]').forEach((b) => b.addEventListener('click', () => {
      const id = b.dataset.rp;
      if (pr.refIds.includes(id)) pr.refIds = pr.refIds.filter((r) => r !== id);
      else pr.refIds.push(id);
      b.classList.toggle('on');
    }));
    $('#rpDone', div).addEventListener('click', async () => {
      await saveProject(pr);
      closeOverlay(div);
      render();
    });
    div.addEventListener('click', (e) => { if (e.target === div) closeOverlay(div); });
  }

  function openPieceProjectsSheet(piece) {
    killOverlays();
    const div = document.createElement('div');
    div.className = 'overlay';
    const rows = state.projects.map((pr) => `
      <button class="opt ${pr.refIds.includes(piece.id) ? 'sel' : ''}" data-pr="${pr.id}">
        ${esc(pr.name)} <span style="margin-left:auto; font-size:9px; color:var(--mut)">${pr.refIds.includes(piece.id) ? 'IN — TAP TO REMOVE' : 'TAP TO ADD'}</span>
      </button>`).join('');
    div.innerHTML = `
      <div class="action-sheet">
        <div class="f-label" style="margin-bottom:12px">PROJECTS — ${esc(fmtNum(piece.num))}</div>
        ${rows || ''}
        <button class="opt" data-newproj>+ NEW PROJECT SHEET WITH THIS PIECE</button>
        <button class="cancel">CLOSE</button>
      </div>`;
    document.body.appendChild(div);
    div.addEventListener('click', async (e) => {
      if (e.target === div || e.target.classList.contains('cancel')) { closeOverlay(div); render(); return; }
      const nb = e.target.closest('[data-newproj]');
      if (nb) {
        closeOverlay(div);
        const pr = { id: uid(), name: '', status: state.settings.statuses[0], notes: '', refIds: [piece.id], startedAt: Date.now() };
        await saveProject(pr);
        openProjectForm(pr);
        return;
      }
      const b = e.target.closest('[data-pr]');
      if (!b) return;
      const pr = state.projects.find((x) => x.id === b.dataset.pr);
      if (pr.refIds.includes(piece.id)) pr.refIds = pr.refIds.filter((r) => r !== piece.id);
      else pr.refIds.push(piece.id);
      await saveProject(pr);
      b.classList.toggle('sel');
      b.querySelector('span').textContent = pr.refIds.includes(piece.id) ? 'IN — TAP TO REMOVE' : 'TAP TO ADD';
    });
  }

  // ---------- stubs ----------
  function renderStub(title, sheet, lines) {
    paint(`
      ${titleblock(title, sheet, [`PIECES <b>${state.pieces.length}</b>`])}
      <div class="stub">${lines}</div>
      `);
    bindCommon();
  }

  // ---------- settings / more ----------
  function renderMore() {
    const s = state.settings;
    const seg = (val) => `<span class="seg">${['light', 'dark', 'auto'].map((m) =>
      `<button data-theme-set="${m}" class="${val === m ? 'on' : ''}">${m.toUpperCase()}</button>`).join('')}</span>`;
    const sw = ACCENTS.map((a) =>
      `<button class="swatch ${s.accent === a ? 'on' : ''}" style="background:${a}" data-accent="${a}" aria-label="${a}"></button>`).join('');
    paint(`
      ${titleblock('SETTINGS', 'SHEET 04 / SPEC', [`VERSION <b>1.0</b>`])}
      <div class="set-section">
        <div class="f-label">APPEARANCE</div>
        <div class="set-box">
          <div class="set-row">THEME ${seg(s.theme)}</div>
          <div class="set-row">ACCENT <span class="swatches">${sw}</span></div>
          <div class="set-row">DRAWN BY <input id="drawnBy" class="set-input" maxlength="12" placeholder="INITIALS" value="${esc(s.drawnBy)}"></div>
        </div>
      </div>
      <div class="set-section">
        <div class="f-label">FILING</div>
        <div class="set-box">
          <div class="set-row" data-statuses>PROJECT STATUSES<span class="hint">${s.statuses.length} &rsaquo;</span></div>
          <div class="set-row" data-vocab="motifs">MOTIF SUGGESTIONS<span class="hint">${vocab('motifs').length} &rsaquo;</span></div>
          <div class="set-row" data-vocab="styles">STYLE SUGGESTIONS<span class="hint">${vocab('styles').length} &rsaquo;</span></div>
          <div class="set-row" data-vocab="techniques">TECHNIQUE SUGGESTIONS<span class="hint">${vocab('techniques').length} &rsaquo;</span></div>
          <div class="set-row" data-vocab="settings">SETTING SUGGESTIONS<span class="hint">${vocab('settings').length} &rsaquo;</span></div>
        </div>
        <div class="f-hint" style="margin-top:10px">HOW PIECES AND PROJECTS GET LABELLED. PIECES ALREADY TAGGED KEEP THEIR TAGS, WHATEVER CHANGES HERE.</div>
      </div>
      <div class="set-section">
        <div class="f-label">REFERENCE</div>
        <div class="set-box">
          <div class="set-row" data-cat-open>BULLSEYE GLASS CATALOGUE<span class="hint">${window.BULLSEYE ? 'SHEET 05 &rsaquo;' : 'LOADING SOON'}</span></div>
          <div class="set-row" data-stash-view>GLASS STASH<span class="hint">${stash.items.length ? stash.items.length + ' ENTR' + (stash.items.length === 1 ? 'Y' : 'IES') + ' &rsaquo;' : 'EMPTY &rsaquo;'}</span></div>
        </div>
      </div>
      <div class="set-section">
        <div class="f-label">DATA</div>
        <div class="set-box">
          <div class="set-row" data-backup>FULL BACKUP<span class="hint" id="backupHint">SAVE EVERYTHING &rsaquo;</span></div>
          <div class="set-row" data-restore>RESTORE FROM BACKUP<span class="hint">READ A BACKUP FILE &rsaquo;</span></div>
          <div class="set-row" data-export>EXPORT PHOTOS BY CATEGORY<span class="hint" id="exportHint">TAP TO EXPORT &rsaquo;</span></div>
          <div class="set-row">LAST BACKUP<span class="hint">${s.lastExport ? fmtDate(s.lastExport) : 'NEVER'}</span></div>
          <div class="set-row">PIECES STORED<span class="hint">${state.pieces.length}</span></div>
        </div>
        <div class="f-hint" style="margin-top:10px">EVERYTHING LIVES ON THIS PHONE. A FULL BACKUP IS ONE RESTORABLE FILE; THE PHOTO EXPORT IS FOLDERS BY MOTIF FOR THE COMPUTER.</div>
      </div>
      <div class="set-section">
        <div class="f-label">APP</div>
        <div class="set-box">
          <div class="set-row" data-update>CHECK FOR UPDATE<span class="hint">GET THE LATEST &rsaquo;</span></div>
          <div class="set-row" data-gift>GIFT NOTE<span class="hint">SHEET 00 &rsaquo;</span></div>
          <div class="set-row" data-tour>ORIENTATION TOUR<span class="hint">SHEET 00.1 &rsaquo;</span></div>
          <div class="set-row">VERSION<span class="hint">${APP_VERSION}</span></div>
          ${IS_DEV ? '<div class="set-row" data-dev-firstopen>REPLAY FIRST OPEN<span class="hint">DEV PREVIEW ONLY &rsaquo;</span></div>' : ''}
        </div>
      </div>
      `);

    $('#drawnBy').addEventListener('change', () => {
      state.settings.drawnBy = $('#drawnBy').value.trim().toUpperCase();
      saveSettings();
    });
    app().querySelectorAll('[data-theme-set]').forEach((b) => b.addEventListener('click', () => {
      state.settings.theme = b.dataset.themeSet; saveSettings(); applyTheme(); renderMore();
    }));
    app().querySelectorAll('[data-accent]').forEach((b) => b.addEventListener('click', () => {
      state.settings.accent = b.dataset.accent; saveSettings(); applyTheme(); renderMore();
    }));
    const stEd = app().querySelector('[data-statuses]');
    if (stEd) stEd.addEventListener('click', () => openListEditor('PROJECT STATUSES', state.settings.statuses, {
      min: 1, minMsg: 'KEEP AT LEAST ONE STATUS',
    }));
    const stBtn = app().querySelector('[data-stash-view]');
    if (stBtn) stBtn.addEventListener('click', () => { state.view = 'stash'; render(); });
    const catBtn = app().querySelector('[data-cat-open]');
    if (catBtn) catBtn.addEventListener('click', () => {
      if (!window.BULLSEYE) return toast('CATALOGUE NOT LOADED YET');
      state.view = 'catalogue';
      render();
    });
    const expBtn = app().querySelector('[data-export]');
    if (expBtn) expBtn.addEventListener('click', () => runExport($('#exportHint')));
    const bkBtn = app().querySelector('[data-backup]');
    if (bkBtn) bkBtn.addEventListener('click', () => runBackup());
    const rsBtn = app().querySelector('[data-restore]');
    if (rsBtn) rsBtn.addEventListener('click', () => $('#inRestore').click());
    const upBtn = app().querySelector('[data-update]');
    if (upBtn) upBtn.addEventListener('click', openUpdateSheet);
    const gfBtn = app().querySelector('[data-gift]');
    if (gfBtn) gfBtn.addEventListener('click', () => showWelcome(true));
    const trBtn = app().querySelector('[data-tour]');
    if (trBtn) trBtn.addEventListener('click', showTour);
    app().querySelectorAll('[data-vocab]').forEach((b) => b.addEventListener('click', () => openVocabSheet(b.dataset.vocab)));
    const devBtn = app().querySelector('[data-dev-firstopen]');
    if (devBtn) devBtn.addEventListener('click', async () => {
      delete state.settings.welcomed;
      delete state.settings.toured;
      await saveSettings();
      location.reload();
    });
    bindCommon();
  }

  // ---------- list editor (statuses + tag suggestions) ----------
  const VOCAB_LABELS = { motifs: 'MOTIF SUGGESTIONS', styles: 'STYLE SUGGESTIONS', techniques: 'TECHNIQUE SUGGESTIONS', settings: 'SETTING SUGGESTIONS' };

  function openVocabSheet(key) {
    // Materialise the list onto settings so edits persist (older records lack vocab).
    if (!state.settings.vocab) state.settings.vocab = {};
    if (!Array.isArray(state.settings.vocab[key])) state.settings.vocab[key] = [...VOCAB_DEFAULTS[key]];
    openListEditor(VOCAB_LABELS[key], state.settings.vocab[key], {
      emptyHint: 'NO SUGGESTIONS — THE FORM STILL TAKES FREE ENTRIES.',
    });
  }

  function openListEditor(title, list, opts) {
    killOverlays();
    const min = (opts && opts.min) || 0;
    const div = document.createElement('div');
    div.className = 'overlay';
    const draw = () => `
      <div class="action-sheet">
        <div class="f-label" style="margin-bottom:12px">${esc(title)}</div>
        <div class="vocab-list">
          ${list.map((v, i) => `
            <div class="set-row stash-row">
              <button class="txt" data-v-edit="${i}">${esc(v)}</button>
              <button class="x" data-v-del="${i}">&times;</button>
            </div>`).join('') || `<div class="f-hint" style="padding:6px 0 10px">${esc((opts && opts.emptyHint) || 'NOTHING HERE YET.')}</div>`}
        </div>
        <div class="f-addrow"><input id="vNew" class="f-input" placeholder="ADD…"><button id="vAdd">ADD</button></div>
        <button class="cancel">CLOSE</button>
      </div>`;
    div.innerHTML = draw();
    document.body.appendChild(div);
    const rebind = () => {
      div.querySelectorAll('[data-v-edit]').forEach((b) => b.addEventListener('click', async () => {
        const i = +b.dataset.vEdit;
        const v = prompt('Rename', list[i]);
        if (v && v.trim()) { list[i] = v.trim().toUpperCase(); await saveSettings(); div.innerHTML = draw(); rebind(); }
      }));
      div.querySelectorAll('[data-v-del]').forEach((b) => b.addEventListener('click', async () => {
        if (list.length <= min) return toast((opts && opts.minMsg) || 'KEEP AT LEAST ONE');
        list.splice(+b.dataset.vDel, 1);
        await saveSettings();
        div.innerHTML = draw();
        rebind();
      }));
      div.querySelector('#vAdd').addEventListener('click', async () => {
        const v = div.querySelector('#vNew').value.trim().toUpperCase();
        if (!v) return;
        if (!list.includes(v)) { list.push(v); await saveSettings(); }
        div.innerHTML = draw();
        rebind();
      });
    };
    rebind();
    div.addEventListener('click', (e) => {
      if (e.target === div || e.target.classList.contains('cancel')) { closeOverlay(div); render(); }
    });
  }

  // ---------- app update (pull a new deploy) ----------
  function openUpdateSheet() {
    killOverlays();
    const never = !state.settings.lastExport;
    const div = document.createElement('div');
    div.className = 'overlay';
    div.innerHTML = `
      <div class="action-sheet">
        <div class="f-label" style="margin-bottom:12px">UPDATE THE APP</div>
        <div class="f-hint" style="margin:0 0 14px; color:var(--ink2)">
          THIS LOADS THE LATEST VERSION. YOUR PIECES, PHOTOS AND PROJECTS STAY — BUT ${never ? 'YOU HAVE NO BACKUP YET. BACK UP FIRST.' : 'BACK UP FIRST IF IT’S BEEN A WHILE.'}
        </div>
        <button class="opt primary-opt" data-do-backup>${ICONS.save} BACK UP FIRST</button>
        <button class="opt" data-do-update>${ICONS.refresh} UPDATE NOW</button>
        <button class="cancel">CANCEL</button>
      </div>`;
    document.body.appendChild(div);
    div.addEventListener('click', (e) => {
      if (e.target === div || e.target.classList.contains('cancel')) return closeOverlay(div);
      if (e.target.closest('[data-do-backup]')) { closeOverlay(div); runBackup(); }
      else if (e.target.closest('[data-do-update]')) { closeOverlay(div); checkForUpdate(); }
    });
  }

  async function checkForUpdate() {
    if (!('serviceWorker' in navigator)) { location.reload(); return; }
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg) { location.reload(); return; }   // dev / no worker: just reload
    toast('CHECKING FOR UPDATE…');
    let found = false;
    reg.addEventListener('updatefound', () => { found = true; });
    try { await reg.update(); } catch (err) { /* offline or blocked */ }
    if (reg.waiting) { reg.waiting.postMessage({ type: 'SKIP_WAITING' }); found = true; }
    // A found update activates, claims clients, and the boot-time controllerchange
    // listener reloads the page. If nothing new, tell the user they're current.
    setTimeout(() => { if (!found) toast('ALREADY UP TO DATE'); }, 2600);
  }

  // ---------- welcome (sheet 00 — the gift note) ----------
  const WELCOME_LINES = [
    'HAPPY BIRTHDAY!',
    'CAN’T WAIT TO SEE WHAT YOU DO WITH YOUR GLASS CRAFT. HOPE THIS HELPS WITH INSPIRATION.',
  ];
  const WELCOME_LOVE = ['LOVE YOU LOTS AND LOTS,', 'A. XXX'];
  // Michael Scott, party hat, thumbs up, inflatable-doll chaos. Hidden gracefully if offline.
  const WELCOME_GIF = 'https://media1.tenor.com/m/TNLdDcBUgN4AAAAd/the-office-blow-up-doll.gif';

  function showWelcome(replay) {
    const div = document.createElement('div');
    div.className = 'welcome';
    div.innerHTML = `
      <canvas class="confetti" aria-hidden="true"></canvas>
      <div class="welcome-card">
        <div class="w-top"><h1>GLASS ARCHIVE</h1><span>SHEET 00 / A GIFT</span></div>
        <div class="w-body">
          <img class="w-gif" src="${WELCOME_GIF}" alt="Michael Scott giving a thumbs up at a chaotic office party" onerror="this.style.display='none'">
          ${WELCOME_LINES.map((l) => `<p>${esc(l)}</p>`).join('')}
          <p class="w-love">${WELCOME_LOVE.map(esc).join('<br>')}</p>
        </div>
        <button class="w-open">${replay ? 'CLOSE' : 'OPEN SHEET 01'}</button>
      </div>`;
    document.body.appendChild(div);
    div.querySelector('.w-open').addEventListener('click', async () => {
      div.classList.add('closing');
      setTimeout(() => div.remove(), 450);
      if (!state.settings.welcomed) { state.settings.welcomed = true; await saveSettings(); }
      if (!state.settings.toured) setTimeout(showTour, 500);
    });
    if (!reducedMotion()) startConfetti(div.querySelector('.confetti'));
  }

  // ---------- first-open tour (sheet 00.1 — orientation) ----------
  // Each step opens the real section behind a translucent scrim and spotlights
  // (with a gentle pulse) the control it talks about.
  const TOUR_STEPS = [
    { icon: 'grid', title: 'THE ARCHIVE', view: 'archive', target: '.nav .cam', pos: 'top', lines: [
      'THIS BUTTON FILES A PIECE: PHOTO, TAGS, DONE — NUMBERED LIKE A DRAWING (No. 001, No. 002…).',
      'ON A PIECE, SWIPE LEFT OR RIGHT TO FLIP THROUGH THE ARCHIVE.'] },
    { icon: 'map', title: 'THE MAP', view: 'map', target: '.search', pos: 'bottom', lines: [
      'PIECES PIN THEMSELVES WHERE YOU FOUND THEM — AND YOU CAN SEARCH ANY PLACE HERE.',
      'FOR WINDOWS SEEN ONLINE OR REMEMBERED LATER, TYPE THE PLACE INTO A PIECE’S EDIT SHEET AND TAP FIND.'] },
    { icon: 'proj', title: 'PROJECT SHEETS', view: 'projects', target: '.newproj', pos: 'bottom', lines: [
      'A SHEET FOR EACH PIECE YOU’LL MAKE: GATHER REFERENCES FROM THE ARCHIVE, ADD YOUR OWN SKETCHES AND PROGRESS PHOTOS.'] },
    { icon: 'search', title: 'THE GLASS ITSELF', view: 'catalogue', target: '.cat-list .colour-row', pos: 'bottom', lines: [
      'THE FULL BULLSEYE CATALOGUE — TAP THE COLOURS ROW ON ANY PIECE AND IT NAMES THE NEAREST GLASS.',
      'MARK WHAT YOU OWN AND THE STASH KEEPS TRACK OF HOW MUCH IS LEFT.'] },
    { icon: 'sun', title: 'THE SOLAR SHEET', view: 'map', target: null, pos: 'center', lines: [
      'STAINED GLASS IS A DIFFERENT THING WITH THE SUN BEHIND IT.',
      'ON A PINNED PIECE, OPEN SOLAR AND SET WHICH WAY THE WINDOW FACES — IT WORKS OUT WHEN DIRECT SUN HITS THE GLASS, SO YOU KNOW EXACTLY WHEN TO GO BACK AND SEE IT GLOW.'] },
    { icon: 'save', title: 'SAFEKEEPING', view: 'more', target: '[data-backup]', pos: 'top', lines: [
      'EVERYTHING LIVES ON THIS PHONE — NOWHERE ELSE.',
      'EVERY SO OFTEN: FULL BACKUP. ONE FILE SAVES THE WHOLE ARCHIVE, AND RESTORE BRINGS IT ALL BACK.'] },
  ];

  function showTour() {
    killOverlays();
    const returnView = 'archive';
    const div = document.createElement('div');
    div.className = 'welcome tour card-center';
    document.body.appendChild(div);
    let i = 0;
    const done = async () => {
      div.classList.add('closing');
      setTimeout(() => div.remove(), 450);
      if (!state.settings.toured) { state.settings.toured = true; await saveSettings(); }
      state.view = returnView;
      render();
    };
    const draw = async () => {
      const s = TOUR_STEPS[i];
      const seq = i;
      const switching = state.view !== s.view;
      if (switching) { state.view = s.view; render(); }
      div.className = 'welcome tour card-' + s.pos;
      div.innerHTML = `
        <div class="tour-spot" style="opacity:0"></div>
        <div class="welcome-card">
          <div class="w-top"><h1>ORIENTATION</h1><span>SHEET 00.${i + 1} / ${TOUR_STEPS.length}</span></div>
          <div class="w-body">
            <div class="t-head"><span class="t-icon">${ICONS[s.icon]}</span><b>${esc(s.title)}</b></div>
            ${s.lines.map((l) => `<p>${esc(l)}</p>`).join('')}
          </div>
          <div class="tour-dots">${TOUR_STEPS.map((_, d) => `<i class="${d === i ? 'on' : ''}"></i>`).join('')}</div>
          <div class="tour-foot">
            <button data-t-skip>${i < TOUR_STEPS.length - 1 ? 'SKIP' : ''}</button>
            <span>
              ${i > 0 ? '<button data-t-back>&larr; BACK</button>' : ''}
              <button class="w-open t-next" data-t-next>${i < TOUR_STEPS.length - 1 ? 'NEXT &rarr;' : 'TO THE ARCHIVE'}</button>
            </span>
          </div>
        </div>`;
      wire();
      // Let the view transition settle, then place the spotlight.
      await new Promise((r) => setTimeout(r, switching ? 360 : 90));
      if (!div.isConnected || seq !== i) return;
      const spot = div.querySelector('.tour-spot');
      if (!spot) return;
      const target = s.target ? document.querySelector(s.target) : null;
      if (target) {
        const sc = target.closest('.screen-scroll');
        if (sc) target.scrollIntoView({ block: 'center' });
        await new Promise((r) => setTimeout(r, 60));
        if (!div.isConnected || seq !== i) return;
        const r = target.getBoundingClientRect();
        const pad = 8;
        spot.style.cssText = `left:${(r.left - pad).toFixed(0)}px; top:${(r.top - pad).toFixed(0)}px; width:${(r.width + pad * 2).toFixed(0)}px; height:${(r.height + pad * 2).toFixed(0)}px; opacity:1;`;
      } else {
        // No target: a zero-size hole in the centre dims the screen evenly.
        spot.style.cssText = `left:50%; top:50%; width:0; height:0; opacity:1; border-color:transparent;`;
      }
    };
    const wire = () => {
      div.querySelector('[data-t-next]').addEventListener('click', () => {
        if (i < TOUR_STEPS.length - 1) { i++; draw(); } else done();
      });
      const back = div.querySelector('[data-t-back]');
      if (back) back.addEventListener('click', () => { i--; draw(); });
      div.querySelector('[data-t-skip]').addEventListener('click', done);
    };
    draw();
  }

  // Jewel-toned glass shards with lead-line edges, tumbling down.
  function startConfetti(canvas) {
    const ctx = canvas.getContext('2d');
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = canvas.width = innerWidth * dpr;
    const H = canvas.height = innerHeight * dpr;
    const COLS = ['#2C5BA8', '#A33B4A', '#E8B84B', '#2E7D5B', '#6B4FA3', '#7FC4E8', '#D98E62'];
    const shards = Array.from({ length: 90 }, () => ({
      x: Math.random() * W, y: -Math.random() * H * 0.9 - 20 * dpr,
      w: (6 + Math.random() * 10) * dpr, h: (8 + Math.random() * 12) * dpr,
      vy: (2.2 + Math.random() * 2.6) * dpr,
      sway: (3 + Math.random() * 5) * dpr, ph: Math.random() * Math.PI * 2,
      rot: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 0.12,
      c: COLS[(Math.random() * COLS.length) | 0],
    }));
    let t = 0;
    const tick = () => {
      if (!canvas.isConnected) return;
      t++;
      ctx.clearRect(0, 0, W, H);
      let falling = false;
      for (const s of shards) {
        s.y += s.vy; s.rot += s.vr;
        if (s.y > H + 40 * dpr) continue;
        falling = true;
        const x = s.x + Math.sin(t / 26 + s.ph) * s.sway;
        ctx.save();
        ctx.translate(x, s.y); ctx.rotate(s.rot);
        ctx.globalAlpha = 0.92;
        ctx.fillStyle = s.c;
        ctx.fillRect(-s.w / 2, -s.h / 2, s.w, s.h);
        ctx.globalAlpha = 1;
        ctx.lineWidth = 1.5 * dpr;
        ctx.strokeStyle = '#12131A';
        ctx.strokeRect(-s.w / 2, -s.h / 2, s.w, s.h);
        ctx.restore();
      }
      if (falling) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  // ---------- full backup / restore ----------
  async function deliverBlob(blob, fname) {
    const file = new File([blob], fname, { type: blob.type || 'application/octet-stream' });
    try {
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: 'Glass Archive' });
        return 'shared';
      }
    } catch (err) {
      if (err && err.name === 'AbortError') return 'cancelled';
      console.error(err);
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = fname;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    return 'downloaded';
  }

  async function runBackup() {
    const hint = $('#backupHint');
    if (hint) hint.textContent = 'PREPARING…';
    try {
      const pieces = await GDB.getAll('pieces');
      const projects = await GDB.getAll('projects');
      const photos = await GDB.getAll('photos');
      const appS = await GDB.get('settings', 'app');
      const stashS = await GDB.get('settings', 'stash');
      if (!pieces.length && !projects.length) { if (hint) hint.textContent = 'SAVE EVERYTHING ›'; return toast('NOTHING TO BACK UP YET'); }
      const manifest = {
        format: 'glass-archive-backup', version: 1, exportedAt: new Date().toISOString(),
        pieces, projects, settings: appS || null, stash: stashS || null,
        photos: photos.map((p) => ({ id: p.id, ownerType: p.ownerType, ownerId: p.ownerId, kind: p.kind, addedAt: p.addedAt })),
      };
      const entries = [{ name: 'backup.json', data: JSON.stringify(manifest) }];
      for (const ph of photos) {
        if (ph.full) entries.push({ name: '_data/' + ph.id + '.f.jpg', data: ph.full });
        if (ph.thumb) entries.push({ name: '_data/' + ph.id + '.t.jpg', data: ph.thumb });
      }
      const blob = await GZip.build(entries);
      const fname = 'glass-archive-backup-' + new Date().toISOString().slice(0, 10) + '.zip';
      const res = await deliverBlob(blob, fname);
      if (hint) hint.textContent = 'SAVE EVERYTHING ›';
      if (res === 'cancelled') return;
      state.settings.lastExport = Date.now();
      await saveSettings();
      toast('BACKUP READY — ' + pieces.length + ' PIECES');
      if (state.view === 'more') renderMore();
    } catch (err) {
      console.error(err);
      if (hint) hint.textContent = 'SAVE EVERYTHING ›';
      toast('BACKUP FAILED');
    }
  }

  async function runRestore(file) {
    if (!file) return;
    let entries;
    try { entries = await GZip.read(file); }
    catch (err) { console.error(err); return toast('COULDN’T READ THAT FILE'); }
    const map = new Map(entries.map((e) => [e.name, e.bytes]));
    const jsonBytes = map.get('backup.json');
    if (!jsonBytes) return toast('NOT A GLASS BACKUP FILE');
    let manifest;
    try { manifest = JSON.parse(new TextDecoder().decode(jsonBytes)); }
    catch (err) { return toast('BACKUP FILE IS DAMAGED'); }
    if (manifest.format !== 'glass-archive-backup') return toast('NOT A GLASS BACKUP FILE');
    const pc = (manifest.pieces || []).length;
    if (!confirm('Restore ' + pc + ' piece' + (pc === 1 ? '' : 's') + ' from this backup?\n\nThis REPLACES everything currently in the app.')) return;
    toast('RESTORING…');
    try {
      await GDB.clear('pieces'); await GDB.clear('projects'); await GDB.clear('photos');
      for (const p of manifest.pieces || []) await GDB.put('pieces', p);
      for (const pr of manifest.projects || []) await GDB.put('projects', pr);
      for (const meta of manifest.photos || []) {
        const f = map.get('_data/' + meta.id + '.f.jpg');
        const t = map.get('_data/' + meta.id + '.t.jpg');
        await GDB.put('photos', {
          id: meta.id, ownerType: meta.ownerType, ownerId: meta.ownerId, kind: meta.kind, addedAt: meta.addedAt,
          full: f ? new Blob([f], { type: 'image/jpeg' }) : null,
          thumb: t ? new Blob([t], { type: 'image/jpeg' }) : null,
        });
      }
      if (manifest.settings) await GDB.put('settings', manifest.settings);
      if (manifest.stash) await GDB.put('settings', manifest.stash);
      toast('RESTORED — RELOADING');
      setTimeout(() => location.reload(), 700);
    } catch (err) {
      console.error(err);
      toast('RESTORE FAILED');
    }
  }

  // ---------- export ----------
  // Strip characters illegal in filenames, collapse whitespace.
  const cleanName = (s) =>
    String(s == null ? '' : s).replace(/[/\\:*?"<>|]/g, '').replace(/\s+/g, ' ').trim();

  function readmeText() {
    return [
      'GLASS ARCHIVE — EXPORT',
      '',
      'This zip is a full backup of your archive.',
      '',
      'Piece photos are filed under "GLASS ARCHIVE EXPORT/", one folder per',
      'primary motif. Pieces with no motif sit in UNSORTED. A piece can hold',
      'several photos: the primary is named by its catalogue number and title',
      '(e.g. "No 042 - KINGFISHER PANEL.jpg"), and any extra photos add their',
      'kind — for example "No 042 - KINGFISHER PANEL - DETAIL.jpg". Repeated',
      'kinds get a trailing number.',
      '',
      'Project photos live under "GLASS ARCHIVE EXPORT/PROJECTS/<PROJECT NAME>/",',
      'each named by its kind (SKETCH, CARTOON, CUT LIST, IN PROGRESS, FINISHED',
      'or OTHER), numbered when a kind repeats.',
      '',
      'archive.json holds all the metadata: every piece with its title, motifs,',
      'styles, tags, setting, site, location (latitude and longitude), notes,',
      'colours and dates, plus your project sheets and status list. Each piece',
      'and project also lists its photos (id, kind and date). The photos are',
      'only the pictures — archive.json is the catalogue.',
      '',
      'All data lives on the phone and nowhere else. Keep this file somewhere',
      'safe, and export again whenever you have added pieces worth keeping.',
      '',
    ].join('\n');
  }

  async function runExport(hintEl) {
    if (!state.pieces.length) return toast('NOTHING TO EXPORT YET');
    const total = state.pieces.length;
    const rest = total + (total === 1 ? ' PIECE' : ' PIECES');
    const setHint = (t) => { if (hintEl && hintEl.isConnected) hintEl.textContent = t; };

    // uniqueName reserves a base name within a folder, numbering collisions.
    const uniqueName = (used, base) => {
      let candidate = base, i = 2;
      while (used.has(candidate)) candidate = base + ' - ' + (i++);
      used.add(candidate);
      return candidate;
    };

    const entries = [];
    let n = 0;
    for (const p of state.pieces) {
      setHint('PREPARING ' + (++n) + '/' + total + '…');
      const motif = cleanName((p.motifs && p.motifs[0]) || '').toUpperCase() || 'UNSORTED';
      const base = 'No ' + String(p.num).padStart(3, '0') + ' - ' + (cleanName(p.title).toUpperCase() || 'UNTITLED');
      const photos = orderedPiecePhotos(p.id);   // primary first
      const used = new Set();
      for (let i = 0; i < photos.length; i++) {
        const ph = photos[i];
        const rec = await GDB.get('photos', ph.id);
        if (!rec || !rec.full) continue;
        // Primary keeps the bare "No 042 - TITLE" name; extras append the kind
        // (then a number if that clashes).
        const wanted = i === 0 ? base : base + ' - ' + (cleanName(ph.kind).toUpperCase() || 'OTHER');
        const name = uniqueName(used, wanted);
        entries.push({
          name: 'GLASS ARCHIVE EXPORT/' + motif + '/' + name + '.jpg',
          data: rec.full,
          date: new Date(ph.addedAt || p.takenAt || p.addedAt || Date.now()),
        });
      }
    }

    // Project photos filed per project, named by kind.
    for (const pr of state.projects) {
      const photos = projectPhotos(pr.id);
      if (!photos.length) continue;
      const projName = cleanName(pr.name).toUpperCase() || 'UNTITLED PROJECT';
      const used = new Set();
      for (const ph of photos) {
        const rec = await GDB.get('photos', ph.id);
        if (!rec || !rec.full) continue;
        const name = uniqueName(used, cleanName(ph.kind).toUpperCase() || 'OTHER');
        entries.push({
          name: 'GLASS ARCHIVE EXPORT/PROJECTS/' + projName + '/' + name + '.jpg',
          data: rec.full,
          date: new Date(ph.addedAt || Date.now()),
        });
      }
    }

    const photoMeta = (recs) => recs.map((ph) => ({ id: ph.id, kind: ph.kind, addedAt: ph.addedAt }));
    const manifest = {
      exportedAt: new Date().toISOString(),
      pieces: state.pieces.map((p) => ({ ...p, photos: photoMeta(orderedPiecePhotos(p.id)) })),
      projects: state.projects.map((pr) => ({ ...pr, photos: photoMeta(projectPhotos(pr.id)) })),
      statuses: state.settings.statuses,
    };
    entries.push({ name: 'archive.json', data: JSON.stringify(manifest, null, 2) });
    entries.push({ name: 'README.txt', data: readmeText() });

    let blob;
    try {
      blob = await GZip.build(entries);
    } catch (err) {
      console.error(err);
      setHint(rest);
      return toast('EXPORT FAILED');
    }

    const fname = 'glass-archive-' + new Date().toISOString().slice(0, 10) + '.zip';
    const file = new File([blob], fname, { type: 'application/zip' });
    let delivered = false;
    try {
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: 'Glass Archive' });
        delivered = true;
      }
    } catch (err) {
      if (err && err.name === 'AbortError') { setHint(rest); return; }
      console.error(err);
    }
    if (!delivered) {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fname;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    }

    state.settings.lastExport = Date.now();
    await saveSettings();
    toast('EXPORTED ' + rest);
    if (state.view === 'more') renderMore();
  }

  // ---------- add / edit form ----------
  function chipToggleHTML(list, selected, dataKey) {
    return list.map((m) => `<button class="chip ${selected.includes(m) ? 'on' : ''}" data-${dataKey}="${esc(m)}">${esc(m)}</button>`).join('');
  }

  function openForm(piece, blobs, photoURL) {
    state.draft = piece;
    state.draftBlobs = blobs || null;
    const isNew = !state.pieces.some((p) => p.id === piece.id);
    const motifList = [...new Set([...vocab('motifs'), ...(piece.motifs || [])])];
    const styleList = [...new Set([...vocab('styles'), ...(piece.styles || [])])];

    const div = document.createElement('div');
    div.className = 'form-screen';
    div.id = 'formScreen';
    div.innerHTML = `
      <div class="form-inner">
        <div class="topbar"><button id="fCancel">&larr; CANCEL</button><b>${isNew ? 'NEW PIECE — ' : 'EDIT — '}${esc(fmtNum(piece.num))}</b><span></span></div>
        <div class="f-photo"><img src="${photoURL || state.thumbs.get(piece.id) || ''}" alt=""></div>
        <div class="f-section">
          <div class="f-label">COLOURS (AUTO)</div>
          <div class="pal-dots">${(piece.palette || []).map((c) => `<span class="cdot" style="background:${esc(c)}"></span>`).join('') || '<span class="f-hint">—</span>'}</div>
        </div>
        <div class="f-section"><div class="f-label">TITLE</div>
          <input id="fTitle" class="f-input" placeholder="E.G. KINGFISHER PANEL" value="${esc(piece.title || '')}"></div>
        <div class="f-section"><div class="f-label">MOTIF</div>
          <div class="f-chips" id="fMotifs">${chipToggleHTML(motifList, piece.motifs || [], 'motif')}</div>
          <div class="f-addrow"><input id="fMotifNew" class="f-input" placeholder="ADD YOUR OWN…"><button id="fMotifAdd">ADD</button></div></div>
        <div class="f-section"><div class="f-label">STYLE</div>
          <div class="f-chips" id="fStyles">${chipToggleHTML(styleList, piece.styles || [], 'style')}</div>
          <div class="f-addrow"><input id="fStyleNew" class="f-input" placeholder="ADD YOUR OWN…"><button id="fStyleAdd">ADD</button></div></div>
        <div class="f-section"><div class="f-label">TECHNIQUE</div>
          <div class="f-chips" id="fTechniques">${chipToggleHTML([...new Set([...vocab('techniques'), ...(piece.techniques || [])])], piece.techniques || [], 'technique')}</div>
          <div class="f-addrow"><input id="fTechNew" class="f-input" placeholder="ADD YOUR OWN…"><button id="fTechAdd">ADD</button></div></div>
        <div class="f-section"><div class="f-label">SETTING</div>
          <div class="f-chips" id="fSettings">${chipToggleHTML([...new Set([...vocab('settings'), ...(piece.setting ? [piece.setting] : [])])], piece.setting ? [piece.setting] : [], 'setting')}</div></div>
        <div class="f-section"><div class="f-label">SITE / PLACE NAME</div>
          <div class="f-addrow" style="margin-top:0"><input id="fSite" class="f-input" placeholder="E.G. ST ALDATE'S, OXFORD" value="${esc(piece.site || '')}"><button id="fSiteFind">FIND</button></div>
          <div class="f-hint">FIND LOOKS UP THE PLACE AND PINS IT — FOR WINDOWS SEEN ONLINE OR REMEMBERED LATER.</div></div>
        <div class="f-section"><div class="f-label">LOCATION</div>
          <div class="loc-row"><span id="fLocTxt">${piece.lat != null ? fmtCoord(piece.lat, piece.lng) : 'NOT PINNED'}</span>
          <span><button id="fLocPin">PIN CURRENT</button>${piece.lat != null ? '&nbsp;&nbsp;<button id="fLocClear">CLEAR</button>' : ''}</span></div>
          <div class="f-hint">PINNED PIECES APPEAR ON THE MAP.</div></div>
        <div class="f-section"><div class="f-label">TAGS</div>
          <div class="f-chips" id="fTags">${(piece.tags || []).map((t) => `<button class="chip on" data-tag="${esc(t)}">${esc(t)} &times;</button>`).join('')}</div>
          <div class="f-addrow"><input id="fTagNew" class="f-input" placeholder="ANYTHING ELSE…"><button id="fTagAdd">ADD</button></div></div>
        <div class="f-section"><div class="f-label">NOTES</div>
          <textarea id="fNotes" class="f-textarea" placeholder="TECHNIQUE, LIGHT, IDEAS…">${esc(piece.notes || '')}</textarea></div>
      </div>
      <div class="savebar">
        <button class="btn ghost" id="fCancel2">CANCEL</button>
        <button class="btn primary" id="fSave">SAVE PIECE</button>
      </div>`;
    document.body.appendChild(div);

    const closeForm = () => {
      state.draft = null; state.draftBlobs = null;
      if (reducedMotion() || div.dataset.closing) { div.remove(); return; }
      div.dataset.closing = '1';
      div.classList.add('closing');
      let done = false;
      const finish = () => { if (done) return; done = true; div.remove(); };
      div.addEventListener('animationend', finish, { once: true });
      setTimeout(finish, 280);
    };
    $('#fCancel', div).addEventListener('click', closeForm);
    $('#fCancel2', div).addEventListener('click', closeForm);

    const toggleIn = (arr, val) => {
      const i = arr.indexOf(val);
      if (i >= 0) arr.splice(i, 1); else arr.push(val);
    };
    const bindChips = (rootSel, key, arrName) => {
      $(rootSel, div).addEventListener('click', (e) => {
        const b = e.target.closest(`[data-${key}]`);
        if (!b) return;
        toggleIn(piece[arrName], b.dataset[key]);
        b.classList.toggle('on');
      });
    };
    piece.motifs = piece.motifs || []; piece.styles = piece.styles || []; piece.tags = piece.tags || []; piece.techniques = piece.techniques || [];
    bindChips('#fMotifs', 'motif', 'motifs');
    bindChips('#fStyles', 'style', 'styles');
    bindChips('#fTechniques', 'technique', 'techniques');
    $('#fSettings', div).addEventListener('click', (e) => {
      const b = e.target.closest('[data-setting]');
      if (!b) return;
      piece.setting = piece.setting === b.dataset.setting ? '' : b.dataset.setting;
      $('#fSettings', div).querySelectorAll('.chip').forEach((c) => c.classList.toggle('on', c.dataset.setting === piece.setting));
    });
    const addChip = (inputSel, containerSel, arrName, key) => {
      const inp = $(inputSel, div);
      const v = inp.value.trim().toUpperCase();
      if (!v) return;
      if (!piece[arrName].includes(v)) {
        piece[arrName].push(v);
        const b = document.createElement('button');
        b.className = 'chip on';
        b.dataset[key] = v;
        b.textContent = key === 'tag' ? v + ' ×' : v;
        $(containerSel, div).appendChild(b);
      }
      inp.value = '';
    };
    $('#fMotifAdd', div).addEventListener('click', () => addChip('#fMotifNew', '#fMotifs', 'motifs', 'motif'));
    $('#fStyleAdd', div).addEventListener('click', () => addChip('#fStyleNew', '#fStyles', 'styles', 'style'));
    $('#fTechAdd', div).addEventListener('click', () => addChip('#fTechNew', '#fTechniques', 'techniques', 'technique'));
    $('#fTagAdd', div).addEventListener('click', () => addChip('#fTagNew', '#fTags', 'tags', 'tag'));
    $('#fTags', div).addEventListener('click', (e) => {
      const b = e.target.closest('[data-tag]');
      if (!b) return;
      piece.tags = piece.tags.filter((t) => t !== b.dataset.tag);
      b.remove();
    });

    $('#fSiteFind', div).addEventListener('click', async () => {
      const q = $('#fSite', div).value.trim();
      if (!q) return;
      const txt = $('#fLocTxt', div);
      txt.textContent = 'SEARCHING…';
      try {
        const results = await geocode(q);
        if (!results.length) { txt.textContent = 'PLACE NOT FOUND'; return; }
        piece.lat = +results[0].lat; piece.lng = +results[0].lon;
        txt.textContent = fmtCoord(piece.lat, piece.lng);
        toast('PINNED: ' + shortPlace(results[0]).toUpperCase().slice(0, 32));
      } catch {
        txt.textContent = 'SEARCH NEEDS A CONNECTION';
      }
    });
    $('#fLocPin', div).addEventListener('click', () => pinLocation(piece, div));
    const clearBtn = $('#fLocClear', div);
    if (clearBtn) clearBtn.addEventListener('click', () => {
      piece.lat = null; piece.lng = null;
      $('#fLocTxt', div).textContent = 'NOT PINNED';
    });
    if (isNew && piece.lat == null) pinLocation(piece, div, true);

    $('#fSave', div).addEventListener('click', async () => {
      piece.title = $('#fTitle', div).value.trim().toUpperCase();
      piece.site = $('#fSite', div).value.trim();
      piece.notes = $('#fNotes', div).value.trim();
      await savePiece(piece, state.draftBlobs);
      if (isNew) { state.settings.nextNum = Math.max(state.settings.nextNum, piece.num) + 1; await saveSettings(); }
      closeForm();
      state.view = 'detail'; state.detailId = piece.id;
      render();
      toast(isNew ? fmtNum(piece.num) + ' FILED' : 'UPDATED');
    });
  }

  function pinLocation(piece, root, quiet) {
    const txt = $('#fLocTxt', root);
    if (!('geolocation' in navigator)) { if (!quiet) txt.textContent = 'NO LOCATION ACCESS'; return; }
    txt.textContent = 'LOCATING…';
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        piece.lat = pos.coords.latitude; piece.lng = pos.coords.longitude;
        if (txt.isConnected) txt.textContent = fmtCoord(piece.lat, piece.lng);
      },
      () => { if (txt.isConnected) txt.textContent = quiet ? 'NOT PINNED' : 'LOCATION UNAVAILABLE'; },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 }
    );
  }

  // ---------- colour sheet ----------
  function openColourSheet(p) {
    killOverlays();
    const div = document.createElement('div');
    div.className = 'overlay';
    const rows = (p.palette || []).map((c) => {
      const matches = bullseyeMatches(c, 2);
      const matchHTML = matches.length
        ? matches.map((m) => `
            <span class="match"><i style="background:${esc(m.hex)}"></i>${esc(m.code)} ${esc(m.name)} · ${esc(m.type)}${stashFor(m.code).length ? ' <span class="stockb">IN STASH</span>' : ''}</span>`).join('')
        : '<span class="c-sub">BULLSEYE CATALOGUE UNAVAILABLE</span>';
      return `
      <div class="colour-row">
        <span class="big-swatch" style="background:${esc(c)}"></span>
        <span class="c-info"><b>${esc(c.toUpperCase())}</b>${matchHTML}</span>
      </div>`;
    }).join('');
    div.innerHTML = `
      <div class="action-sheet">
        <div class="f-label" style="margin-bottom:14px">GLASS COLOURS — ${esc(fmtNum(p.num))}</div>
        ${rows || '<div class="f-hint">NO COLOURS EXTRACTED</div>'}
        ${window.BULLSEYE ? '<button class="opt" data-catalogue style="justify-content:center">VIEW FULL CATALOGUE</button>' : ''}
        <button class="cancel">CLOSE</button>
      </div>`;
    document.body.appendChild(div);
    div.addEventListener('click', (e) => {
      if (e.target === div || e.target.classList.contains('cancel')) return closeOverlay(div);
      if (e.target.closest('[data-catalogue]')) {
        closeOverlay(div);
        state.view = 'catalogue';
        render();
      }
    });
  }

  // ---------- bullseye catalogue ----------
  function renderCatalogue() {
    const data = window.BULLSEYE;
    if (!data) {
      paint(`${titleblock('CATALOGUE', 'SHEET 05 / BULLSEYE', [])}<div class="stub">CATALOGUE DATA — <b>MISSING</b></div>`);
      return bindCommon();
    }
    const fams = ['ALL', ...(stash.items.length ? ['IN STASH'] : []), ...[...new Set(data.colours.map((c) => c.family))]];
    const shown = data.colours.filter((c) =>
      (state.catFamily === 'ALL' || (state.catFamily === 'IN STASH' ? stashFor(c.code).length > 0 : c.family === state.catFamily)) &&
      matchesQuery(c.code + ' ' + c.name + ' ' + c.type, state.catQuery));

    paint(`
      <div class="topbar"><button data-nav="more">&larr; MORE</button><b>CATALOGUE</b><span></span></div>
      ${titleblock('BULLSEYE', 'SHEET 05 / CATALOGUE', [`COLOURS <b>${data.colours.length}</b>`, `SHOWN <b>${shown.length}</b>`])}
      <div class="search">${ICONS.search}<input id="catQ" type="search" placeholder="SEARCH CODE OR NAME…" value="${esc(state.catQuery)}"></div>
      <div class="chips">${fams.map((f) => `<button class="chip ${state.catFamily === f ? 'on' : ''}" data-fam="${esc(f)}">${esc(f)}</button>`).join('')}</div>
      <div class="cat-list">
        ${shown.map((c) => `
          <button class="colour-row cat" data-stash-open="${esc(c.code)}">
            <span class="big-swatch" style="background:${esc(c.hex)}"></span>
            <span class="c-info"><b>${esc(c.code)} — ${esc(c.name)}</b><br><span class="c-sub">${esc(c.type)} · ${esc(c.family)}</span></span>
            ${stashFor(c.code).length ? '<span class="stockb">IN STASH</span>' : '<span class="row-hint">+ STASH</span>'}
          </button>`).join('') || '<div class="empty">NO COLOURS MATCH</div>'}
      </div>
      <div class="map-note" style="margin-bottom:8px">${esc(data.note || '')}</div>
      `);

    const catQ = $('#catQ');
    catQ.addEventListener('input', () => {
      state.catQuery = catQ.value;
      const pos = catQ.selectionStart;
      renderCatalogue();
      const el = $('#catQ');
      el.focus(); el.setSelectionRange(pos, pos);
    });
    app().querySelectorAll('[data-fam]').forEach((b) => b.addEventListener('click', () => {
      state.catFamily = b.dataset.fam; renderCatalogue();
    }));
    app().querySelectorAll('[data-stash-open]').forEach((b) => b.addEventListener('click', () => {
      const c = bullseyeByCode(b.dataset.stashOpen);
      if (c) openStashSheet(c, 'catalogue');
    }));
    bindCommon();
  }

  // ---------- glass stash ----------
  const shade = (hex, amt) => {
    const [r, g, b] = hexToRgb(hex);
    const t = amt > 0 ? 255 : 0, a = Math.abs(amt);
    const c = (v) => Math.round(v + (t - v) * a);
    return `rgb(${c(r)},${c(g)},${c(b)})`;
  };
  const hexRgba = (hex, a) => {
    const [r, g, b] = hexToRgb(hex);
    return `rgba(${r},${g},${b},${a})`;
  };

  // A pane of "real" glass: colour gradient warped by an SVG turbulence filter,
  // light streaks for transparents, milky patches + granite noise for opals.
  function glassPaneHTML(c) {
    const h = c.hex;
    const n = parseInt(c.code, 10) || 0;
    const opal = c.type !== 'TRANSPARENT';
    const tex = (n % 2) + 1;
    const grad = opal
      ? `radial-gradient(120% 90% at 30% 25%, ${shade(h, .26)} 0%, ${h} 55%, ${shade(h, -.14)} 100%)`
      : `linear-gradient(${125 + (n % 3) * 14}deg, ${shade(h, .34)} 0%, ${shade(h, .06)} 38%, ${h} 60%, ${shade(h, -.3)} 100%)`;
    return `
      <div class="pane" style="--pglow:${hexRgba(h, .5)}">
        <div class="pglass ${opal ? 'opal' : 'tex' + tex}" style="background:${grad}">
          ${opal ? '<i class="milk"></i>' : '<i class="streak"></i><i class="streak s2"></i>'}
        </div>
      </div>`;
  }

  const stashByCode = () => {
    const map = new Map();
    for (const it of stash.items) {
      if (!map.has(it.code)) map.set(it.code, []);
      map.get(it.code).push(it);
    }
    return map;
  };
  const bullseyeByCode = (code) => (window.BULLSEYE ? BULLSEYE.colours.find((c) => c.code === code) : null);

  function renderStash() {
    const matchItem = (it) => {
      const c = bullseyeByCode(it.code);
      if (!c) return false;
      return matchesQuery(c.code + ' ' + c.name + ' ' + c.type + ' ' + c.family + ' ' + it.form + ' ' + it.amount, state.stashQuery);
    };
    const itemsMatched = stash.items.filter(matchItem);
    const present = FORM_BUCKETS.filter((b) => itemsMatched.some((it) => bucketOf(it.form) === b.k));
    let bucket = present.find((b) => b.k === state.stashBucket) || present[0];
    if (bucket) state.stashBucket = bucket.k;

    // Codes present in the current bucket, grouped with their entries.
    const grouped = new Map();
    if (bucket) {
      itemsMatched.filter((it) => bucketOf(it.form) === bucket.k)
        .forEach((it) => { if (!grouped.has(it.code)) grouped.set(it.code, []); grouped.get(it.code).push(it); });
    }
    const codes = [...grouped.keys()].map(bullseyeByCode).filter(Boolean)
      .sort((a, b) => (a.family + a.code).localeCompare(b.family + b.code));

    const seg = present.length > 1
      ? `<div class="stash-seg">${present.map((b) => `<button class="${b.k === state.stashBucket ? 'on' : ''}" data-bucket="${b.k}">${b.k}</button>`).join('')}</div>`
      : '';

    let content = '';
    if (!bucket) {
      content = `<div class="empty">${stash.items.length ? 'NOTHING MATCHES' : 'THE STASH IS EMPTY<br>MARK GLASS HE OWNS FROM THE CATALOGUE'}</div>`;
    } else if (bucket.view === 'deck') {
      content = `
        <div class="deck">
          ${codes.map((c) => `
            <div class="dcard">
              <button class="schip" data-spin="${esc(c.code)}" aria-label="Turn sample over">
                <span class="schip-inner">
                  <span class="sface front">
                    ${glassPaneHTML(c)}<i class="hole"></i><span class="etch">${esc(c.code)}</span><i class="dimmer"></i>
                  </span>
                  <span class="sface back">
                    <b>${esc(c.code)}</b><span>${esc(c.name)}</span>
                    <span class="c-sub">${esc(c.type)} · ${esc(c.family)}</span>
                    <span class="amts">${grouped.get(c.code).map((it) => `${esc(it.form)} — ${esc(it.amount)}`).join('<br>')}</span>
                    <span class="stash-edit" data-stash-edit="${esc(c.code)}">EDIT</span>
                  </span>
                </span>
              </button>
            </div>`).join('')}
        </div>
        <div class="deck-caption" id="deckCap"></div>
        <div class="map-note">SWIPE THROUGH THE BOX — TAP A SAMPLE TO TURN IT OVER</div>`;
    } else if (bucket.view === 'jar') {
      const coarse = bucket.k === 'FRIT';
      content = `
        <div class="jar-grid">
          ${codes.map((c) => `
            <div class="jar-card">
              <div class="jar ${coarse ? 'coarse' : 'fine'}" style="--gc:${esc(c.hex)}"><i class="grain"></i><i class="rim"></i></div>
              <div class="jar-cap">
                <b>${esc(c.code)}</b><span class="nm">${esc(c.name)}</span>
                ${grouped.get(c.code).map((it) => `<span class="amt">${esc(it.amount)}</span>`).join('')}
                <button class="stash-edit" data-stash-edit="${esc(c.code)}">EDIT</button>
              </div>
            </div>`).join('')}
        </div>`;
    } else {
      content = `
        <div class="rod-list">
          ${codes.map((c) => `
            <button class="rod-row" data-stash-edit="${esc(c.code)}">
              <span class="rod-bar" style="background:${esc(c.hex)}"></span>
              <span class="rod-info"><b>${esc(c.code)} — ${esc(c.name)}</b><span class="c-sub">${grouped.get(c.code).map((it) => `${esc(it.form)} — ${esc(it.amount)}`).join(' · ')}</span></span>
            </button>`).join('')}
        </div>`;
    }

    paint(`
      <div class="topbar"><button data-nav="more">&larr; MORE</button><b>GLASS STASH</b><span></span></div>
      ${titleblock('STASH', 'SHEET 06 / STOCK', [`COLOURS <b>${new Set(itemsMatched.map((it) => it.code)).size}</b>`, `ENTRIES <b>${itemsMatched.length}</b>`])}
      <div class="search">${ICONS.search}<input id="stashQ" type="search" placeholder="SEARCH THE STASH…" value="${esc(state.stashQuery)}"></div>
      ${seg}
      ${content}
      <button class="newproj" data-nav="catalogue">+ ADD FROM CATALOGUE</button>
      `);

    const sq = $('#stashQ');
    sq.addEventListener('input', () => {
      state.stashQuery = sq.value;
      const pos = sq.selectionStart;
      renderStash();
      const el = $('#stashQ');
      el.focus(); el.setSelectionRange(pos, pos);
    });
    app().querySelectorAll('[data-bucket]').forEach((b) => b.addEventListener('click', () => {
      state.stashBucket = b.dataset.bucket; state.stashIndex = 0; renderStash();
    }));

    // Gesture deck: discrete index, finger-follow drag, no native scroll (which
    // was the source of the jitter). o = card index - current index.
    const deck = app().querySelector('.deck');
    let moved = false;
    if (deck) {
      const cards = [...deck.querySelectorAll('.dcard')];
      const n = cards.length;
      let index = Math.min(Math.max(state.stashIndex, 0), n - 1);
      let startX = null, startY = null, dx = 0, dragging = false, raf = 0;
      const cap = $('#deckCap');
      const EASE = 'transform .4s cubic-bezier(.2,.68,.28,1), opacity .34s ease';
      // Resting transform for a card at offset o from the front.
      const rest = (o) => {
        if (o === 0) return { t: 'translate3d(0,0,0) scale(1)', op: 1, z: 200, dim: 0 };
        if (o > 0) { const c = Math.min(o, 4); return { t: `translate3d(0,${-c * 14}px,0) scale(${(1 - c * 0.05).toFixed(3)})`, op: o > 4.5 ? 0 : 1, z: 190 - o, dim: Math.min(0.55, o * 0.18) }; }
        const u = -o; return { t: `translate3d(${-u * 64}%,${u * 26}px,0) rotate(${-u * 11}deg)`, op: Math.max(0, 1 - u * 1.5), z: 90, dim: 0 };
      };
      const settle = (animate) => {
        cards.forEach((el, i) => {
          const r = rest(i - index);
          el.style.transition = animate ? EASE : 'none';
          el.style.transform = r.t; el.style.opacity = String(r.op); el.style.zIndex = String(r.z);
          el.querySelector('.dimmer').style.opacity = String(r.dim);
          el.style.pointerEvents = i === index ? 'auto' : 'none';
        });
        if (cap && codes[index]) cap.innerHTML = `<b>${esc(codes[index].code)} — ${esc(codes[index].name)}</b><span>${index + 1} / ${n}</span>`;
      };
      // During a drag only the front (and the next card, for parallax) move —
      // rAF-throttled so we touch at most two elements per frame, not all of them.
      const dragFrame = () => {
        raf = 0;
        const front = cards[index];
        if (!front) return;
        front.style.transition = 'none';
        front.style.transform = `translate3d(${dx.toFixed(1)}px,${(Math.abs(dx) * 0.04).toFixed(1)}px,0) rotate(${(dx * 0.024).toFixed(2)}deg)`;
        front.style.opacity = Math.max(0.4, 1 - Math.abs(dx) / 520).toFixed(2);
        const nxt = cards[index + 1];
        if (nxt) {
          const p = Math.min(1, Math.abs(dx) / 200);
          nxt.style.transition = 'none';
          nxt.style.transform = `translate3d(0,${(-14 + 14 * p).toFixed(1)}px,0) scale(${(0.95 + 0.05 * p).toFixed(3)})`;
          nxt.querySelector('.dimmer').style.opacity = (0.18 - 0.18 * p).toFixed(2);
        }
      };
      deck.addEventListener('touchstart', (e) => {
        if (e.touches.length !== 1) return;
        startX = e.touches[0].clientX; startY = e.touches[0].clientY; dx = 0; dragging = false; moved = false;
        if (cards[index]) cards[index].style.willChange = 'transform, opacity';
      }, { passive: true });
      deck.addEventListener('touchmove', (e) => {
        if (startX === null) return;
        const cx = e.touches[0].clientX, cy = e.touches[0].clientY;
        if (!dragging) {
          if (Math.abs(cx - startX) > 8 && Math.abs(cx - startX) > Math.abs(cy - startY)) { dragging = true; moved = true; }
          else if (Math.abs(cy - startY) > 10) { startX = null; return; }
        }
        if (dragging) { dx = cx - startX; if (!raf) raf = requestAnimationFrame(dragFrame); }
      }, { passive: true });
      const endDrag = () => {
        if (startX === null) return;
        if (raf) { cancelAnimationFrame(raf); raf = 0; }
        const TH = 48;
        if (dragging) {
          if (dx <= -TH && index < n - 1) index++;
          else if (dx >= TH && index > 0) index--;
        }
        startX = null; dragging = false; dx = 0; state.stashIndex = index;
        settle(true);
        setTimeout(() => { cards.forEach((el) => { el.style.willChange = 'auto'; }); }, 440);
        setTimeout(() => { moved = false; }, 60);
      };
      deck.addEventListener('touchend', endDrag);
      deck.addEventListener('touchcancel', endDrag);
      requestAnimationFrame(() => settle(false));
    }

    app().querySelectorAll('[data-spin]').forEach((b) => b.addEventListener('click', (e) => {
      if (moved) return;
      const edit = e.target.closest('[data-stash-edit]');
      if (edit) { const c = bullseyeByCode(edit.dataset.stashEdit); if (c) openStashSheet(c, 'stash'); return; }
      b.classList.toggle('flipped');
    }));
    app().querySelectorAll('.jar-card [data-stash-edit], .rod-row[data-stash-edit]').forEach((b) => b.addEventListener('click', () => {
      const c = bullseyeByCode(b.dataset.stashEdit);
      if (c) openStashSheet(c, 'stash');
    }));
    bindCommon();
  }

  function openStashSheet(c, origin) {
    killOverlays();
    const div = document.createElement('div');
    div.className = 'overlay';
    let form = STASH_FORMS[0];
    let changed = false;
    const draw = () => {
      const items = stashFor(c.code);
      return `
      <div class="action-sheet">
        <div class="stash-head">
          <div class="stash-head-pane">${glassPaneHTML(c)}</div>
          <div class="c-info"><b>${esc(c.code)} — ${esc(c.name)}</b><br><span class="c-sub">${esc(c.type)} · ${esc(c.family)}</span></div>
        </div>
        ${items.length ? `<div class="f-label" style="margin:4px 0 8px">IN THE STASH</div>
        ${items.map((it) => `
          <div class="set-row stash-row">
            <span>${esc(it.form)} — ${esc(it.amount)}</span>
            <button class="x" data-stash-del="${it.id}">&times;</button>
          </div>`).join('')}` : ''}
        <div class="f-label" style="margin:14px 0 8px">${items.length ? 'ADD MORE' : 'ADD TO STASH'}</div>
        <div class="f-chips" id="stForm">${STASH_FORMS.map((f) => `<button class="chip ${f === form ? 'on' : ''}" data-stform="${f}">${f}</button>`).join('')}</div>
        <input id="stAmount" class="f-input" style="margin-top:10px" placeholder="HOW MUCH? E.G. 2 SHEETS, SMALL OFFCUT…">
        <div class="f-chips" style="margin-top:8px">${STASH_AMOUNTS.map((a) => `<button class="chip" data-stamt="${a}">${a}</button>`).join('')}</div>
        <div class="stash-actions">
          <button class="btn ghost" data-close>CLOSE</button>
          <button class="btn primary" id="stAdd">ADD TO STASH</button>
        </div>
      </div>`;
    };
    div.innerHTML = draw();
    document.body.appendChild(div);
    const finish = () => {
      closeOverlay(div);
      if (origin === 'catalogue' && changed) state.view = 'stash';
      render();
    };
    const rebind = () => {
      div.querySelector('#stForm').addEventListener('click', (e) => {
        const b = e.target.closest('[data-stform]');
        if (!b) return;
        form = b.dataset.stform;
        div.querySelectorAll('[data-stform]').forEach((x) => x.classList.toggle('on', x.dataset.stform === form));
      });
      div.querySelectorAll('[data-stamt]').forEach((b) => b.addEventListener('click', () => {
        div.querySelector('#stAmount').value = b.dataset.stamt;
      }));
      div.querySelector('#stAdd').addEventListener('click', async () => {
        const amount = div.querySelector('#stAmount').value.trim().toUpperCase();
        if (!amount) return toast('SAY HOW MUCH — EVEN ROUGHLY');
        stash.items.push({ id: uid(), code: c.code, form, amount, addedAt: Date.now() });
        await saveStash();
        changed = true;
        form = STASH_FORMS[0];
        div.innerHTML = draw();
        rebind();
        toast('IN THE STASH');
      });
      div.querySelectorAll('[data-stash-del]').forEach((b) => b.addEventListener('click', async () => {
        stash.items = stash.items.filter((it) => it.id !== b.dataset.stashDel);
        await saveStash();
        changed = true;
        div.innerHTML = draw();
        rebind();
      }));
      div.querySelector('[data-close]').addEventListener('click', finish);
    };
    rebind();
    div.addEventListener('click', (e) => { if (e.target === div) finish(); });
  }

  // ---------- solar sheet ----------
  function renderSolar() {
    const p = state.pieces.find((x) => x.id === state.detailId);
    if (!p || p.lat == null || !window.GSolar) { state.view = 'detail'; return renderDetail(); }
    const now = new Date();
    const times = GSolar.sunTimes(now, p.lat, p.lng);
    const path = GSolar.dayPath(now, p.lat, p.lng, 10);
    const pos = GSolar.sunPosition(now, p.lat, p.lng);
    const facing = p.facing != null ? p.facing : null;
    const lit = facing != null ? GSolar.litPeriods(now, p.lat, p.lng, facing) : null;
    const golden = facing != null ? GSolar.goldenPeriods(now, p.lat, p.lng, facing) : null;
    const litNow = !!(lit && lit.some((w) => now >= w.start && now <= w.end));
    const fmtPeriods = (arr) => (arr && arr.length)
      ? arr.map((w) => `${fmtTime(w.start)} – ${fmtTime(w.end)}`).join(' / ')
      : 'NONE TODAY';

    // sun path diagram: x = time of day, y = altitude
    const X0 = 16, X1 = 327, Y_HOR = 132, Y_SCALE = 115 / 90;
    const dayStart = new Date(now); dayStart.setHours(0, 0, 0, 0);
    const xOf = (t) => X0 + ((t - dayStart) / 86400000) * (X1 - X0);
    const yOf = (alt) => Y_HOR - Math.max(-6, alt) * Y_SCALE;
    const vis = path.filter((s) => s.altitude > -6);
    const d = vis.map((s, i) => (i ? 'L' : 'M') + xOf(s.t).toFixed(1) + ' ' + yOf(s.altitude).toFixed(1)).join(' ');
    const litSamples = lit ? vis.filter((s) => lit.some((w) => s.t >= w.start && s.t <= w.end)) : [];
    const dLit = litSamples.map((s, i) => (i ? 'L' : 'M') + xOf(s.t).toFixed(1) + ' ' + yOf(s.altitude).toFixed(1)).join(' ');
    const sunVisible = pos.altitude > -6;
    const sx = xOf(now), sy = yOf(pos.altitude);
    const tick = (t, label) => t ? `
      <line x1="${xOf(t).toFixed(1)}" y1="129" x2="${xOf(t).toFixed(1)}" y2="135" stroke="var(--mut)" stroke-width="1"/>
      <text x="${xOf(t).toFixed(1)}" y="147" text-anchor="middle" font-size="8" fill="var(--mut)" letter-spacing="1">${fmtTime(t)}</text>
      <text x="${xOf(t).toFixed(1)}" y="160" text-anchor="middle" font-size="8" fill="var(--mut)" letter-spacing="1">${label}</text>` : '';
    const riseAz = times.sunrise ? compassOf(GSolar.sunPosition(times.sunrise, p.lat, p.lng).azimuth) : '';
    const setAz = times.sunset ? compassOf(GSolar.sunPosition(times.sunset, p.lat, p.lng).azimuth) : '';

    // current light period for the tint strip
    const phase = pos.altitude <= 0 ? 'DUSK' : pos.altitude <= 12 ? (now < times.solarNoon ? 'DAWN' : 'GOLDEN') : 'NOON';
    const TINTS = [
      { k: 'DAWN', ovl: 'rgba(120,140,200,.35)' },
      { k: 'NOON', ovl: '' },
      { k: 'GOLDEN', ovl: 'rgba(232,160,60,.4)' },
      { k: 'DUSK', ovl: 'rgba(40,55,110,.55)' },
    ];

    paint(`
      <div class="topbar">
        <button data-nav="detail">&larr; ${esc(fmtNum(p.num))}</button>
        <b>SOLAR</b>
        <span></span>
      </div>
      <div class="piece-strip">
        <div class="mini"><img src="${state.thumbs.get(p.id) || ''}" alt=""></div>
        <div class="txt"><b>${esc(p.title || 'UNTITLED')}</b><br>${esc((p.site || '').toUpperCase() || '—')}<br>${fmtCoord(p.lat, p.lng)}</div>
      </div>
      <div class="solar-box">
        <div class="solar-head">
          <span>SUN PATH — ${now.getDate()} ${now.toLocaleString('en', { month: 'long' }).toUpperCase()}</span>
          ${litNow ? '<span class="lit">LIT NOW</span>' : ''}
        </div>
        <svg viewBox="0 0 343 168" style="display:block; width:100%">
          <line x1="${X0}" y1="${Y_HOR}" x2="${X1}" y2="${Y_HOR}" stroke="var(--mut)" stroke-width="1"/>
          <path d="${d}" fill="none" stroke="var(--line2)" stroke-width="1.2" stroke-dasharray="4 4"/>
          ${dLit ? `<path d="${dLit}" fill="none" stroke="var(--acc)" stroke-width="3" stroke-linecap="round"/>` : ''}
          ${sunVisible ? `
            <circle cx="${sx.toFixed(1)}" cy="${sy.toFixed(1)}" r="7" fill="var(--acc)"/>
            <g stroke="var(--acc)" stroke-width="1.2">
              <line x1="${sx.toFixed(1)}" y1="${(sy - 13).toFixed(1)}" x2="${sx.toFixed(1)}" y2="${(sy - 18).toFixed(1)}"/>
              <line x1="${sx.toFixed(1)}" y1="${(sy + 13).toFixed(1)}" x2="${sx.toFixed(1)}" y2="${(sy + 18).toFixed(1)}"/>
              <line x1="${(sx - 13).toFixed(1)}" y1="${sy.toFixed(1)}" x2="${(sx - 18).toFixed(1)}" y2="${sy.toFixed(1)}"/>
              <line x1="${(sx + 13).toFixed(1)}" y1="${sy.toFixed(1)}" x2="${(sx + 18).toFixed(1)}" y2="${sy.toFixed(1)}"/>
            </g>` : ''}
          ${tick(times.sunrise, 'RISE ' + riseAz)}
          ${tick(times.solarNoon, 'NOON')}
          ${tick(times.sunset, 'SET ' + setAz)}
        </svg>
        <div class="solar-rows">
          <div class="r"><span>WINDOW FACES</span><b>${facing != null ? compassOf(facing) + ' · ' + Math.round(facing) + '°' : 'NOT SET'} <button data-facing style="color:var(--acc); font-size:9px; letter-spacing:.1em">&nbsp;EDIT</button></b></div>
          <div class="r"><span>DIRECT LIGHT TODAY</span><b>${facing != null ? fmtPeriods(lit) : 'SET FACING FIRST'}</b></div>
          <div class="r"><span>BEST VISIT (GOLDEN)</span><b>${facing != null ? fmtPeriods(golden) : '—'}</b></div>
        </div>
      </div>
      <div class="tint-strip">
        <div class="f-label">VIEW UNDER — TAP TO PREVIEW</div>
        <div class="tint-stage">
          <img id="tintStage" src="${state.thumbs.get(p.id) || ''}" alt="">
          <div class="ovl" id="tintOvl" style="${TINTS.find((t) => t.k === phase).ovl ? 'background:' + TINTS.find((t) => t.k === phase).ovl : ''}"></div>
        </div>
        <div class="tints">
          ${TINTS.map((t) => `
            <button class="tint ${phase === t.k ? 'on' : ''}" data-tint="${t.k}">
              <div class="tframe">
                <img src="${state.thumbs.get(p.id) || ''}" alt="">
                ${t.ovl ? `<div class="ovl" style="background:${t.ovl}"></div>` : ''}
              </div>
              <div class="tcap">${t.k}${phase === t.k ? ' · NOW' : ''}</div>
            </button>`).join('')}
        </div>
      </div>
      <div class="map-note">COMPUTED OFFLINE FROM SITE COORDINATES — TIMES IN THIS DEVICE'S TIMEZONE</div>
      `);

    app().querySelector('[data-nav="detail"]').addEventListener('click', () => { state.view = 'detail'; render(); });
    app().querySelector('[data-facing]').addEventListener('click', () => openFacingSheet(p));
    app().querySelectorAll('[data-tint]').forEach((b) => b.addEventListener('click', () => {
      const t = TINTS.find((x) => x.k === b.dataset.tint);
      $('#tintOvl').style.background = t.ovl || 'transparent';
      app().querySelectorAll('[data-tint]').forEach((x) => x.classList.toggle('on', x === b));
    }));
    // swap the stage up to full resolution once available (primary photo)
    const pid = primaryPhotoIdOf(p.id);
    if (pid) GDB.get('photos', pid).then((rec) => {
      const img = $('#tintStage');
      if (rec && rec.full && img) img.src = URL.createObjectURL(rec.full);
    });
    bindCommon();
  }

  function openFacingSheet(p) {
    killOverlays();
    const div = document.createElement('div');
    div.className = 'overlay';
    div.innerHTML = `
      <div class="action-sheet">
        <div class="f-label" style="margin-bottom:12px">WINDOW FACES — SEEN FROM INSIDE, WHICH WAY DOES IT LOOK OUT?</div>
        <div class="f-chips" style="margin-bottom:14px">
          ${COMPASS.map((c, i) => `<button class="chip ${p.facing === i * 45 ? 'on' : ''}" data-face="${i * 45}">${c} · ${i * 45}°</button>`).join('')}
        </div>
        ${p.facing != null ? '<button class="cancel" data-clearface style="color:#C25B6A">CLEAR FACING</button>' : ''}
        <button class="cancel">CANCEL</button>
      </div>`;
    document.body.appendChild(div);
    div.addEventListener('click', async (e) => {
      if (e.target.closest('[data-clearface]')) {
        p.facing = null; await savePiece(p, null); closeOverlay(div); render(); return;
      }
      if (e.target === div || e.target.classList.contains('cancel')) return closeOverlay(div);
      const b = e.target.closest('[data-face]');
      if (!b) return;
      p.facing = +b.dataset.face;
      await savePiece(p, null);
      closeOverlay(div);
      render();
    });
  }

  // ---------- add sheet ----------
  function openAddSheet() {
    killOverlays();
    photoTarget = null;   // the nav "+" always means a brand-new piece
    const div = document.createElement('div');
    div.className = 'overlay';
    div.innerHTML = `
      <div class="action-sheet">
        <button class="opt" id="optCamera">${ICONS.cam} TAKE PHOTO — ${esc(fmtNum(state.settings.nextNum))}</button>
        <button class="opt" id="optLibrary">${ICONS.grid} CHOOSE FROM LIBRARY</button>
        <button class="cancel">CANCEL</button>
      </div>`;
    document.body.appendChild(div);
    div.addEventListener('click', (e) => { if (e.target === div || e.target.classList.contains('cancel')) closeOverlay(div); });
    $('#optCamera', div).addEventListener('click', () => { closeOverlay(div); $('#inCamera').click(); });
    $('#optLibrary', div).addEventListener('click', () => { closeOverlay(div); $('#inLibrary').click(); });
  }

  async function handleFile(file) {
    if (!file) return;
    toast('PROCESSING…');
    try {
      const { full, thumb, palette } = await processPhoto(file);
      const piece = {
        id: uid(), num: state.settings.nextNum,
        title: '', motifs: [], styles: [], tags: [], setting: '',
        site: '', lat: null, lng: null, notes: '',
        palette, takenAt: file.lastModified || Date.now(), addedAt: Date.now(),
        projectIds: [],
      };
      openForm(piece, { full, thumb }, URL.createObjectURL(thumb));
    } catch (err) {
      console.error(err);
      toast('COULD NOT READ THAT IMAGE');
    }
  }

  // ---------- add photo to an existing piece or project ----------
  // The hidden file inputs are shared with the new-piece flow; photoTarget
  // routes the next pick. null => capture a brand-new piece.
  let photoTarget = null;

  function onFilePicked(file) {
    const target = photoTarget;
    photoTarget = null;
    if (!file) return;
    if (!target) return handleFile(file);          // new piece
    return addPhotoToOwner(file, target);
  }

  function openAddPhotoSheet(target) {
    killOverlays();
    const div = document.createElement('div');
    div.className = 'overlay';
    div.innerHTML = `
      <div class="action-sheet">
        <button class="opt" id="optCamera">${ICONS.cam} TAKE PHOTO</button>
        <button class="opt" id="optLibrary">${ICONS.grid} FROM LIBRARY</button>
        <button class="cancel">CANCEL</button>
      </div>`;
    document.body.appendChild(div);
    div.addEventListener('click', (e) => { if (e.target === div || e.target.classList.contains('cancel')) closeOverlay(div); });
    $('#optCamera', div).addEventListener('click', () => { photoTarget = target; closeOverlay(div); $('#inCamera').click(); });
    $('#optLibrary', div).addEventListener('click', () => { photoTarget = target; closeOverlay(div); $('#inLibrary').click(); });
  }

  function openKindSheet(ownerType, cb) {
    killOverlays();
    const kinds = ownerType === 'piece' ? PIECE_PHOTO_KINDS : PROJECT_PHOTO_KINDS;
    const div = document.createElement('div');
    div.className = 'overlay';
    div.innerHTML = `
      <div class="action-sheet">
        <div class="f-label" style="margin-bottom:12px">WHAT KIND OF PHOTO?</div>
        ${kinds.map((k) => `<button class="opt" data-kind="${esc(k)}" style="justify-content:center">${esc(k)}</button>`).join('')}
        <button class="cancel">CANCEL</button>
      </div>`;
    document.body.appendChild(div);
    div.addEventListener('click', (e) => {
      if (e.target === div || e.target.classList.contains('cancel')) return closeOverlay(div);
      const b = e.target.closest('[data-kind]');
      if (!b) return;
      const k = b.dataset.kind;
      closeOverlay(div);
      cb(k);
    });
  }

  async function addPhotoToOwner(file, target) {
    toast('PROCESSING…');
    let blobs;
    try {
      blobs = await processPhoto(file);
    } catch (err) {
      console.error(err);
      return toast('COULD NOT READ THAT IMAGE');
    }
    openKindSheet(target.ownerType, async (kind) => {
      await addPhotoRecord({ ownerType: target.ownerType, ownerId: target.ownerId, kind, full: blobs.full, thumb: blobs.thumb });
      render();
      toast('PHOTO ADDED');
    });
  }

  // ---------- project photo lightbox ----------
  function openPhotoLightbox(photoId) {
    killOverlays();
    const meta = state.photos.find((ph) => ph.id === photoId);
    if (!meta) return;
    const div = document.createElement('div');
    div.className = 'overlay';
    div.style.alignItems = 'center';
    div.innerHTML = `
      <div style="width:100%; max-width:560px; padding:24px 16px calc(24px + env(safe-area-inset-bottom)); display:flex; flex-direction:column; align-items:center; gap:16px;">
        <img id="lbImg" src="${state.photoThumbs.get(photoId) || ''}" alt="" style="max-width:100%; max-height:64vh; object-fit:contain; border:1px solid var(--line); background:var(--bg2);">
        <div style="font-family:var(--mono); font-size:11px; letter-spacing:.16em; color:#FAF7F0;">${esc(meta.kind)}</div>
        <div style="display:flex; gap:14px; font-family:var(--mono); font-size:10px; letter-spacing:.14em;">
          <button data-lbdel style="padding:11px 20px; border:1px solid #C25B6A; border-radius:3px; color:#C25B6A;">DELETE</button>
          <button data-lbclose style="padding:11px 20px; border:1px solid var(--line); border-radius:3px; color:#FAF7F0;">CLOSE</button>
        </div>
      </div>`;
    document.body.appendChild(div);
    GDB.get('photos', photoId).then((rec) => { const im = $('#lbImg', div); if (rec && rec.full && im) im.src = URL.createObjectURL(rec.full); });
    div.addEventListener('click', async (e) => {
      if (e.target === div || e.target.closest('[data-lbclose]')) return closeOverlay(div);
      if (e.target.closest('[data-lbdel]')) {
        if (!confirm('Delete this photo? This cannot be undone.')) return;
        await deletePhotoRecord(photoId);
        closeOverlay(div);
        render();
        toast('PHOTO REMOVED');
      }
    });
  }

  // ---------- common bindings + routing ----------
  function bindCommon() {
    app().querySelectorAll('[data-nav]').forEach((b) => b.addEventListener('click', () => {
      const v = b.dataset.nav;
      if (v === 'add') return openAddSheet();
      state.view = v;
      render();
    }));
    app().querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', () => {
      state.view = 'detail'; state.detailId = b.dataset.open; render();
    }));
    app().querySelectorAll('[data-chip]').forEach((b) => b.addEventListener('click', () => {
      state.filterChip = b.dataset.chip; render();
    }));
    app().querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => {
      const p = state.pieces.find((x) => x.id === b.dataset.edit);
      if (p) openForm(JSON.parse(JSON.stringify(p)), null, null);
    }));
    app().querySelectorAll('[data-delete]').forEach((b) => b.addEventListener('click', async () => {
      const p = state.pieces.find((x) => x.id === b.dataset.delete);
      if (p && confirm('Delete ' + fmtNum(p.num) + (p.title ? ' — ' + p.title : '') + '? This cannot be undone.')) {
        await deletePiece(p.id);
        state.view = 'archive';
        render();
        toast('DELETED');
      }
    }));
  }

  // Reverse the open animation, then remove the node. Falls back to instant
  // removal when motion is reduced. Shared by every overlay close path.
  // Remove any open overlays immediately — guards against a fast tap stacking a
  // new sheet over one still playing its close animation.
  function killOverlays() {
    document.querySelectorAll('.overlay').forEach((o) => o.remove());
  }

  function closeOverlay(div) {
    if (!div || !div.isConnected) return;
    if (reducedMotion() || !div.classList.contains('overlay')) { div.remove(); return; }
    if (div.dataset.closing) return;
    div.dataset.closing = '1';
    div.classList.add('closing');
    const target = div.querySelector('.action-sheet') || div;
    let done = false;
    const finish = () => { if (done) return; done = true; div.remove(); };
    target.addEventListener('animationend', finish, { once: true });
    setTimeout(finish, 280);
  }

  function render() {
    const from = prevView;
    const to = state.view;
    prevView = to;
    const body = () => {
      if (leafletMap) { leafletMap.remove(); leafletMap = null; }
      switch (state.view) {
        case 'archive': return renderArchive();
        case 'detail': return renderDetail();
        case 'map': return renderMap();
        case 'projects': return renderProjects();
        case 'project': return renderProject();
        case 'solar': return renderSolar();
        case 'catalogue': return renderCatalogue();
        case 'stash': return renderStash();
        case 'more': return renderMore();
        default: return renderArchive();
      }
    };
    // Animate only on real view changes; skip same-view re-renders (search
    // keystrokes, chip filters), the first paint, the map view (Leaflet
    // snapshots glitch), reduced-motion, and browsers without the API.
    const animate = from !== null && from !== to
      && to !== 'map' && from !== 'map'
      && typeof document.startViewTransition === 'function'
      && !reducedMotion();
    if (animate) document.startViewTransition(body);
    else body();
  }

  let toastTimer = null;
  function toast(msg) {
    let t = $('#toast');
    if (!t) { t = document.createElement('div'); t.id = 'toast'; t.className = 'toast'; document.body.appendChild(t); }
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 1800);
  }

  // ---------- swipe gestures ----------
  // Edge-swipe to go back; horizontal swipe in detail view to step pieces.
  function initGestures() {
    const EDGE = 28, THRESH = 70, VLIMIT = 40;
    const BACK = { detail: 'archive', solar: 'detail', project: 'projects', catalogue: 'more', stash: 'more' };
    let sx = 0, sy = 0, edge = false, tracking = false;

    const blocked = () => !!document.querySelector('.overlay, .form-screen');

    document.addEventListener('touchstart', (e) => {
      tracking = false;
      if (e.touches.length !== 1 || blocked()) return;
      const t = e.touches[0];
      if (e.target.closest && e.target.closest('input, textarea, select, #map, .leaflet-container, .chips, .d-gallery-scroll')) return;
      sx = t.clientX; sy = t.clientY;
      edge = sx <= EDGE;
      tracking = true;
    }, { passive: true });

    document.addEventListener('touchmove', (e) => {
      if (tracking && e.touches.length > 1) tracking = false;
    }, { passive: true });

    document.addEventListener('touchend', (e) => {
      if (!tracking) return;
      tracking = false;
      if (blocked()) return;
      const t = e.changedTouches[0];
      const dx = t.clientX - sx, dy = t.clientY - sy;

      // (a) edge-swipe back
      if (edge && dx > THRESH && Math.abs(dy) < VLIMIT) {
        const to = BACK[state.view];
        if (to) { state.view = to; render(); }
        return;
      }
      // (b) piece swipe in detail view — reuse archive's filtered + sorted order
      if (!edge && state.view === 'detail' && Math.abs(dx) > THRESH && Math.abs(dx) > 2 * Math.abs(dy)) {
        const list = state.pieces.filter(pieceMatches);
        const idx = list.findIndex((p) => p.id === state.detailId);
        if (idx < 0) return;
        const ni = idx + (dx < 0 ? 1 : -1);   // left = next (older), right = prev (newer)
        if (ni < 0 || ni >= list.length) return;   // no wrap at the ends
        state.detailId = list[ni].id;
        render();
      }
    }, { passive: true });
  }

  // ---------- boot ----------
  async function boot() {
    await loadAll();
    applyTheme();
    render();
    initGestures();
    if (!state.settings.welcomed) showWelcome();
    $('#inCamera').addEventListener('change', (e) => { onFilePicked(e.target.files[0]); e.target.value = ''; });
    $('#inLibrary').addEventListener('change', (e) => { onFilePicked(e.target.files[0]); e.target.value = ''; });
    $('#inRestore').addEventListener('change', (e) => { runRestore(e.target.files[0]); e.target.value = ''; });
    if ('serviceWorker' in navigator && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') {
      // When a redeploy's new worker takes over, reload once so the running app
      // swaps to the new version automatically — no need to delete/re-add the icon.
      const hadController = !!navigator.serviceWorker.controller;
      let refreshing = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (refreshing || !hadController) return;
        refreshing = true;
        location.reload();
      });
      navigator.serviceWorker.register('./sw.js')
        .then((reg) => { reg.update(); })
        .catch(() => {});
    }
  }

  // Exposed for debugging/tests.
  window.GlassApp = { state, savePiece, deletePiece, processPhoto, render, handleFile, matchesQuery };

  document.addEventListener('DOMContentLoaded', boot);
})();
