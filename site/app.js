'use strict';
/* Cristal Légende — version navigateur */
const DEPOT = 'https://raw.githubusercontent.com/Akuuna-beep/cristal251fr-maj/main/';
const $ = id => document.getElementById(id);

/* ---------- stockage local (IndexedDB) ---------- */
const db = new Promise((ok, ko) => { const r = indexedDB.open('cristal', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); });
const lire = async k => { const d = await db; return new Promise(ok => { const q = d.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => ok(q.result); q.onerror = () => ok(undefined); }); };
const ecrire = async (k, v) => { const d = await db; return new Promise(ok => { const t = d.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); t.oncomplete = ok; t.onerror = ok; }); };

/* ---------- patch BPS ---------- */
const CRC = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = b => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function appliquerBps(src, p) {
  if (String.fromCharCode(...p.subarray(0, 4)) !== 'BPS1') throw new Error('patch invalide');
  let pos = 4; const num = () => { let d = 0, s = 1; for (;;) { const x = p[pos++]; d += (x & 0x7f) * s; if (x & 0x80) return d; s *= 128; d += s; } };
  num(); const ts = num(), ms = num(); pos += ms;
  const dv = new DataView(p.buffer, p.byteOffset, p.byteLength), L = p.length;
  if (crc32(src) !== dv.getUint32(L - 12, true)) throw new Error('rom');
  const t = new Uint8Array(ts); let o = 0, sr = 0, tr = 0;
  while (pos < L - 12) {
    const d = num(), k = d & 3, n = (d >> 2) + 1;
    if (k === 0) { t.set(src.subarray(o, o + n), o); o += n; }
    else if (k === 1) { t.set(p.subarray(pos, pos + n), o); pos += n; o += n; }
    else if (k === 2) { const v = num(); sr += (v & 1 ? -1 : 1) * (v >> 1); t.set(src.subarray(sr, sr + n), o); sr += n; o += n; }
    else { const v = num(); tr += (v & 1 ? -1 : 1) * (v >> 1); for (let i = 0; i < n; i++) t[o++] = t[tr++]; }
  }
  if (crc32(t) !== dv.getUint32(L - 8, true)) throw new Error('resultat');
  return t;
}
async function lireZip(buf) {   /* extrait le premier .gbc d'un zip (méthode stockée ou deflate) */
  const v = new DataView(buf.buffer); let i = 0;
  while (i + 30 < buf.length && v.getUint32(i, true) === 0x04034b50) {
    const meth = v.getUint16(i + 8, true), cs = v.getUint32(i + 18, true), nl = v.getUint16(i + 26, true), xl = v.getUint16(i + 28, true);
    const nom = new TextDecoder().decode(buf.subarray(i + 30, i + 30 + nl)), deb = i + 30 + nl + xl, data = buf.subarray(deb, deb + cs);
    if (/\.gbc?$/i.test(nom)) {
      if (meth === 0) return data;
      const s = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      return new Uint8Array(await new Response(s).arrayBuffer());
    }
    i = deb + cs;
  }
  throw new Error('zip');
}

/* ---------- préparation de la ROM ---------- */
let romPatchee = null;
async function preparer() {
  const etat = $('etat');
  let ver = null; try { ver = (await (await fetch(DEPOT + 'version.txt', {cache: 'no-store'})).text()).trim(); } catch (e) {}
  const origine = await lire('rom_origine'), verLocale = await lire('rom_version');
  romPatchee = await lire('rom_patchee');
  $('version').textContent = 'Jeu ' + (verLocale || ver || '?');
  if (origine && (!romPatchee || (ver && ver !== verLocale))) {
    etat.textContent = 'Mise à jour du jeu ' + (ver || '') + '…';
    try { await patcher(origine, ver); } catch (e) { etat.textContent = 'Mise à jour impossible pour l\'instant, ancienne version utilisée.'; }
  }
  if (romPatchee) { etat.textContent = 'Prêt !'; $('jouer').hidden = false; }
  else { etat.textContent = 'Première fois : il faut ta ROM.'; $('choixRom').hidden = false; }
}
async function patcher(origine, ver) {
  const p = new Uint8Array(await (await fetch(DEPOT + 'cristal251fr.bps', {cache: 'no-store'})).arrayBuffer());
  romPatchee = appliquerBps(origine, p);
  await ecrire('rom_patchee', romPatchee); await ecrire('rom_version', ver || '');
  $('version').textContent = 'Jeu ' + (ver || '');
}
$('fichierRom').onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  let b = new Uint8Array(await f.arrayBuffer());
  try {
    if (b[0] === 0x50 && b[1] === 0x4b) b = await lireZip(b);
    $('etat').textContent = 'Préparation…';
    let ver = null; try { ver = (await (await fetch(DEPOT + 'version.txt', {cache: 'no-store'})).text()).trim(); } catch (x) {}
    await patcher(b, ver); await ecrire('rom_origine', b);
    $('choixRom').hidden = true; $('etat').textContent = 'Prêt !'; $('jouer').hidden = false;
  } catch (x) {
    $('etat').textContent = x.message === 'rom' ? 'Ce n\'est pas la bonne ROM : il faut « Pokémon - Version Cristal (France) ».' : 'Impossible de lire ce fichier (' + x.message + ').';
  }
};

/* ---------- moteur ---------- */
let M, ptrPix, ptrAud, img, ctx2d, audio, gain, enJeu = false, enPause = false, touches = 0, toucheTactile = 0, toucheManette = 0;
const FPS = 59.7275;
async function demarrer() {
  M = await Moteur();
  const sav = await lire('sav');
  const ac = new (window.AudioContext || window.webkitAudioContext)();
  const pr = M._wb_malloc(romPatchee.length); M.HEAPU8.set(romPatchee, pr);
  let ps = 0, pl = 0; if (sav) { ps = M._wb_malloc(sav.length); M.HEAPU8.set(sav, ps); pl = sav.length; }
  M._wb_init(pr, romPatchee.length, ps, pl, ac.sampleRate);
  ptrPix = M._wb_pixels(); ptrAud = M._wb_malloc(8192 * 4);
  const cv = $('ecran'); ctx2d = cv.getContext('2d'); img = ctx2d.createImageData(160, 144);
  /* son : on tire les échantillons du moteur, avec une petite réserve */
  audio = ac; gain = ac.createGain(); gain.gain.value = (await lire('volume') ?? 70) / 100; $('volume').value = gain.gain.value * 100;
  const fifoL = new Float32Array(32768), fifoR = new Float32Array(32768); let fr = 0, fw = 0;
  const sp = ac.createScriptProcessor(2048, 0, 2);
  sp.onaudioprocess = ev => { const l = ev.outputBuffer.getChannelData(0), r = ev.outputBuffer.getChannelData(1);
    for (let i = 0; i < l.length; i++) { if (fr !== fw && !enPause) { l[i] = fifoL[fr]; r[i] = fifoR[fr]; fr = (fr + 1) & 32767; } else l[i] = r[i] = 0; } };
  sp.connect(gain); gain.connect(ac.destination);
  const tirerSon = () => { const n = M._wb_audio(ptrAud, 8192), h = M.HEAP16, b = ptrAud >> 1;
    for (let i = 0; i < n; i++) { fifoL[fw] = h[b + i * 2] / 32768; fifoR[fw] = h[b + i * 2 + 1] / 32768; fw = (fw + 1) & 32767; }
    const q = (fw - fr) & 32767; if (q > ac.sampleRate / 3) fr = (fw - Math.floor(ac.sampleRate / 10)) & 32767; return q; };
  /* boucle : cadence fixe du Game Boy, indépendante de l'écran (60 / 120 / 144 Hz) */
  let t0 = performance.now(), dette = 0;
  const boucle = now => {
    requestAnimationFrame(boucle);
    if (enPause) { t0 = now; return; }
    dette += (now - t0) / 1000 * FPS; t0 = now; if (dette > 4) dette = 1;
    lireManette();
    let fait = 0;
    while (dette >= 1 && fait < 3) { M._wb_keys(touches | toucheTactile | toucheManette); M._wb_frame(); dette--; fait++; tirerSon(); }
    if (fait) { img.data.set(M.HEAPU8.subarray(ptrPix, ptrPix + 160 * 144 * 4)); ctx2d.putImageData(img, 0, 0); }
  };
  requestAnimationFrame(boucle);
  enJeu = true; $('accueil').hidden = true; $('jeu').hidden = false;
  setInterval(sauver, 5000);
}
let derniereSav = '';
async function sauver() {
  if (!M) return; const n = M._wb_save_size(); if (n <= 0) return;
  const p = M._wb_malloc(n); M._wb_save(p, n); const b = M.HEAPU8.slice(p, p + n); M._wb_free(p);
  const h = crc32(b).toString(16); if (h === derniereSav) return; derniereSav = h; await ecrire('sav', b);
}
document.addEventListener('visibilitychange', () => { if (document.hidden) sauver(); });
window.addEventListener('pagehide', sauver);
$('jouer').onclick = () => { $('jouer').hidden = true; $('etat').textContent = 'Lancement…'; demarrer().catch(e => { $('etat').textContent = 'Erreur : ' + e.message; }); };

/* ---------- commandes ---------- */
const CLAVIER = {ArrowRight: 1, ArrowLeft: 2, ArrowUp: 4, ArrowDown: 8, KeyX: 16, KeyZ: 32, KeyW: 32, Backspace: 64, ShiftRight: 64, Enter: 128};
addEventListener('keydown', e => { if (e.code === 'Escape') { basculerPause(); return; } const k = CLAVIER[e.code]; if (k && enJeu) { touches |= k; e.preventDefault(); } });
addEventListener('keyup', e => { const k = CLAVIER[e.code]; if (k) touches &= ~k; });
/* tactile : on recalcule à chaque mouvement quels boutons sont sous les doigts (glisser d'une flèche à l'autre marche) */
const zones = [...document.querySelectorAll('[data-k]')];
function majTactile(e) {
  e.preventDefault(); let m = 0;
  for (const t of e.touches) { const el = document.elementFromPoint(t.clientX, t.clientY); const z = el && el.closest('[data-k]'); if (z) m |= +z.dataset.k; }
  if (m & ~toucheTactile && navigator.vibrate) navigator.vibrate(8);
  toucheTactile = m; zones.forEach(z => z.classList.toggle('on', !!(m & z.dataset.k)));
}
['touchstart', 'touchmove', 'touchend', 'touchcancel'].forEach(t => $('tactile').addEventListener(t, majTactile, {passive: false}));
function lireManette() {
  toucheManette = 0; const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  for (const g of pads) { if (!g) continue; const b = i => g.buttons[i] && g.buttons[i].pressed;
    let m = 0; if (b(0)) m |= 16; if (b(1)) m |= 32; if (b(8)) m |= 64; if (b(9)) m |= 128;
    if (b(12) || g.axes[1] < -0.5) m |= 4; if (b(13) || g.axes[1] > 0.5) m |= 8; if (b(14) || g.axes[0] < -0.5) m |= 2; if (b(15) || g.axes[0] > 0.5) m |= 1;
    if (b(16) || (b(8) && b(9))) { basculerPause(); }
    toucheManette |= m; }
}

/* ---------- pause ---------- */
function basculerPause() { if (!enJeu) return; enPause = !enPause; $('pause').hidden = !enPause; if (!enPause && audio) audio.resume(); if (enPause) sauver(); }
$('menuBtn').onclick = basculerPause; $('reprendre').onclick = basculerPause;
$('volume').oninput = e => { if (gain) gain.gain.value = e.target.value / 100; ecrire('volume', +e.target.value); };
$('sauverEtat').onclick = async () => { const n = M._wb_state_size(), p = M._wb_malloc(n); M._wb_state_save(p); await ecrire('etat', M.HEAPU8.slice(p, p + n)); M._wb_free(p); basculerPause(); };
$('chargerEtat').onclick = async () => { const s = await lire('etat'); if (!s) return; const p = M._wb_malloc(s.length); M.HEAPU8.set(s, p); M._wb_state_load(p, s.length); M._wb_free(p); basculerPause(); };
$('exporter').onclick = async () => { await sauver(); const s = await lire('sav'); if (!s) return; const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([s])); a.download = 'cristal_legende.sav'; a.click(); };
$('importer').onchange = async e => { const f = e.target.files[0]; if (!f || !confirm('Remplacer ta sauvegarde actuelle par ce fichier ?')) return; await ecrire('sav', new Uint8Array(await f.arrayBuffer())); location.reload(); };

/* ---------- appli installable + mise à jour automatique ---------- */
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').then(r => r.update());
preparer();
