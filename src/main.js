/* ============================================================
   low-launcher / src/main.js  —  Electron main process
   ============================================================ */

const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path  = require('path');
const fs    = require('fs');
const os    = require('os');
const https = require('https');

const CONFIG_DIR  = app.getPath('userData');
const CONFIG_FILE = path.join(CONFIG_DIR, 'config.json');

const GITHUB_API = 'https://api.github.com/repos/szczurek9/Legends-of-Wpierdol/releases/latest';
const DEFAULT_INSTALL_PATH = 'C:\\Games\\LegendsOfWpierdol';

/* ── config ── */
function loadConfig() {
  try {
    if (fs.existsSync(CONFIG_FILE))
      return JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
  } catch (_) {}
  return { installPath: null, installedVersion: null, arch: null };
}

function saveConfig(cfg) {
  if (!fs.existsSync(CONFIG_DIR)) fs.mkdirSync(CONFIG_DIR, { recursive: true });
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(cfg, null, 2), 'utf8');
}

/* ── arch ── */
function detectArch() {
  const envArch = process.env.PROCESSOR_ARCHITECTURE || '';
  if (process.arch === 'x64' || envArch.includes('64')) return 'x64';
  return 'x86';
}

/* ── https helper (follows redirects) ── */
function httpsGet(url) {
  return new Promise((resolve, reject) => {
    https.get(url, { headers: { 'User-Agent': 'low-launcher/1.0' } }, res => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location)
        return httpsGet(res.headers.location).then(resolve).catch(reject);
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => resolve({ statusCode: res.statusCode, body: data }));
    }).on('error', reject);
  });
}

async function fetchLatestRelease() {
  const res = await httpsGet(GITHUB_API);
  if (res.statusCode !== 200) throw new Error('GitHub API ' + res.statusCode);
  return JSON.parse(res.body);
}

/* ── download with progress ── */
function downloadFile(url, dest, onProgress) {
  return new Promise((resolve, reject) => {
    function doGet(u) {
      https.get(u, { headers: { 'User-Agent': 'low-launcher/1.0' } }, res => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location)
          return doGet(res.headers.location);
        if (res.statusCode !== 200)
          return reject(new Error('HTTP ' + res.statusCode));
        const total = parseInt(res.headers['content-length'] || '0', 10);
        let received = 0;
        const file = fs.createWriteStream(dest);
        res.on('data', chunk => {
          received += chunk.length;
          file.write(chunk);
          if (total > 0 && onProgress) onProgress(Math.round(received / total * 100));
        });
        res.on('end', () => { file.end(); resolve(); });
        res.on('error', reject);
      }).on('error', reject);
    }
    doGet(url);
  });
}

/* ── extract ── */
async function extractZip(zipPath, destDir) {
  const extract = require('extract-zip');
  await extract(zipPath, { dir: destDir });
}

/* ── version detection ── */
function detectInstalledVersion(installPath) {
  if (!installPath || !fs.existsSync(installPath)) return null;
  const files = fs.readdirSync(installPath);
  const f = files.find(x => x.toLowerCase().includes('legends of wpierdol') && x.endsWith('.txt'));
  if (!f) return null;
  const m = f.match(/(\d+\.\d+)/);
  return m ? m[1] : null;
}

function gameExeExists(installPath, arch) {
  if (!installPath) return false;
  return fs.existsSync(path.join(installPath, arch === 'x64' ? 'x64' : 'x86', 'LegendsOfWpierdol.exe'));
}

function readChangelog(installPath) {
  const p = path.join(installPath, 'changelog.txt');
  if (fs.existsSync(p)) return fs.readFileSync(p, 'utf8');
  return null;
}

/* ══════════════════════════════════════════════════════════
   WINDOW
   ══════════════════════════════════════════════════════════ */
let win;

function createWindow() {
  win = new BrowserWindow({
    width: 820, height: 620,
    minWidth: 680, minHeight: 520,
    frame: false,
    backgroundColor: '#111111',
    icon: path.join(__dirname, '..', 'assets', 'icon.ico'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  win.loadFile(path.join(__dirname, 'index.html'));
}

app.whenReady().then(createWindow);
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });

/* ══════════════════════════════════════════════════════════
   IPC
   ══════════════════════════════════════════════════════════ */
ipcMain.on('win-minimize', () => win.minimize());
ipcMain.on('win-close',    () => win.close());
ipcMain.on('open-external', (_, url) => shell.openExternal(url));

ipcMain.handle('get-state', async () => {
  const cfg  = loadConfig();
  const arch = detectArch();
  const installed = gameExeExists(cfg.installPath, arch);

  let latestRelease = null;
  let updateAvailable = false;
  let changelog = installed ? readChangelog(cfg.installPath) : null;

  if (installed) {
    try {
      const rel = await fetchLatestRelease();
      const latestTag = rel.tag_name.replace(/^v/, '');
      const current   = cfg.installedVersion || detectInstalledVersion(cfg.installPath) || '0';
      updateAvailable = latestTag !== current;
      latestRelease   = {
        tag:    rel.tag_name,
        name:   rel.name,
        body:   rel.body,
        zipUrl: (rel.assets.find(a => a.name.endsWith('.zip')) || {}).browser_download_url
      };
    } catch (_) { /* offline */ }
  } else {
    // still fetch release info so we know what to download
    try {
      const rel = await fetchLatestRelease();
      latestRelease = {
        tag:    rel.tag_name,
        name:   rel.name,
        body:   rel.body,
        zipUrl: (rel.assets.find(a => a.name.endsWith('.zip')) || {}).browser_download_url
      };
    } catch (_) {}
  }

  return {
    installed,
    installPath:      cfg.installPath || DEFAULT_INSTALL_PATH,
    installedVersion: cfg.installedVersion || detectInstalledVersion(cfg.installPath),
    arch,
    latestRelease,
    updateAvailable,
    changelog
  };
});

ipcMain.handle('browse-folder', async () => {
  const r = await dialog.showOpenDialog(win, {
    properties: ['openDirectory', 'createDirectory'],
    title: 'Wybierz folder instalacji'
  });
  return r.canceled ? null : r.filePaths[0];
});

ipcMain.handle('verify-install', async (_, installPath) => {
  const arch = detectArch();
  if (!gameExeExists(installPath, arch))
    return { ok: false, reason: 'Nie znaleziono LegendsOfWpierdol.exe w podanej lokalizacji.' };

  const version = detectInstalledVersion(installPath);
  const cfg = loadConfig();
  cfg.installPath = installPath; cfg.installedVersion = version; cfg.arch = arch;
  saveConfig(cfg);
  return { ok: true, version };
});

ipcMain.handle('install-game', async (_, { installPath, zipUrl, version }) => {
  try {
    if (!fs.existsSync(installPath)) fs.mkdirSync(installPath, { recursive: true });
    const tmpZip = path.join(os.tmpdir(), 'low_release.zip');

    win.webContents.send('install-progress', { stage: 'download', pct: 0 });
    await downloadFile(zipUrl, tmpZip, pct =>
      win.webContents.send('install-progress', { stage: 'download', pct })
    );

    win.webContents.send('install-progress', { stage: 'extract', pct: 0 });
    await extractZip(tmpZip, installPath);
    win.webContents.send('install-progress', { stage: 'extract', pct: 100 });

    try { fs.unlinkSync(tmpZip); } catch (_) {}

    const arch = detectArch();
    const cfg  = loadConfig();
    cfg.installPath      = installPath;
    cfg.installedVersion = version ? version.replace(/^v/, '') : detectInstalledVersion(installPath);
    cfg.arch             = arch;
    saveConfig(cfg);

    return { ok: true, changelog: readChangelog(installPath) };
  } catch (e) {
    return { ok: false, reason: e.message };
  }
});

ipcMain.handle('launch-game', async () => {
  const cfg = loadConfig();
  const arch = cfg.arch || detectArch();

  const exePath = path.join(
    cfg.installPath,
    arch === 'x64' ? 'x64' : 'x86',
    'LegendsOfWpierdol.exe'
  );

  if (!fs.existsSync(exePath)) {
    return {
      ok: false,
      reason: 'Nie znaleziono: ' + exePath
    };
  }

  try {
    // Minimize launcher
    if (win && !win.isMinimized())
      win.minimize();

    // Launch exactly like double-clicking in Explorer
    const err = await shell.openPath(exePath);

    if (err) {
      return {
        ok: false,
        reason: err
      };
    }

    return { ok: true };
  } catch (e) {
    return {
      ok: false,
      reason: e.message
    };
  }
});
