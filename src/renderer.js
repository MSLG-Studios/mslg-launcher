/* ============================================================
   low-launcher / src/renderer.js
   All UI logic — runs in the Electron renderer process
   ============================================================ */

/* ── state ── */
let state = null;

/* ══════════════════════════════════════════════════════════
   UTILS
   ══════════════════════════════════════════════════════════ */
const $ = id => document.getElementById(id);

function showError(msg) {
  const box = $('error-box');
  box.textContent = '⚠ ' + msg;
  box.style.display = 'block';
}

function hideError() {
  $('error-box').style.display = 'none';
}

function showPanel(...ids) {
  ['install-panel', 'progress-panel', 'play-section', 'update-notice'].forEach(id => {
    $(id).style.display = 'none';
  });
  ids.forEach(id => {
    if ($(id)) $(id).style.display = id === 'play-section' ? 'flex' : 'block';
  });
}

/* ══════════════════════════════════════════════════════════
   LOADING OVERLAY
   ══════════════════════════════════════════════════════════ */
function hideLoading() {
  const ov = $('loading-overlay');
  ov.classList.add('hidden');
  setTimeout(() => { ov.remove(); }, 600);
  $('app').style.display = 'flex';
}

/* ══════════════════════════════════════════════════════════
   RENDER STATE
   ══════════════════════════════════════════════════════════ */
function renderState(s) {
  state = s;
  hideError();

  /* sidebar settings */
  $('settings-path').textContent    = s.installPath || '—';
  $('settings-version').textContent = s.installedVersion || '—';
  $('settings-arch').textContent    = s.arch || '—';

  /* banner version */
  $('banner-version').textContent = s.installedVersion ? 'v' + s.installedVersion : '';

  /* changelog */
  if (s.changelog) {
    $('changelog-content').textContent = s.changelog;
  }

  if (!s.installed) {
    /* ── NOT INSTALLED ── */
    $('install-path').value = s.installPath;
    showPanel('install-panel');
  } else {
    /* ── INSTALLED ── */
    $('play-info').textContent =
      `wersja: ${s.installedVersion || '?'}  |  arch: ${s.arch}  |  ${s.installPath}`;

    if (s.updateAvailable && s.latestRelease) {
      $('update-version').textContent = s.latestRelease.tag;
      showPanel('update-notice', 'play-section');
    } else {
      showPanel('play-section');
    }
  }
}

/* ══════════════════════════════════════════════════════════
   INSTALL / UPDATE
   ══════════════════════════════════════════════════════════ */
async function startInstall(installPath) {
  if (!state.latestRelease || !state.latestRelease.zipUrl) {
    showError('Nie można pobrać informacji o najnowszej wersji. Sprawdź połączenie z internetem.');
    return;
  }

  hideError();
  showPanel('progress-panel');
  $('progress-title').textContent = '📥 pobieranie...';
  $('progress-stage').textContent = 'Pobieranie paczki gry...';
  $('progress-fill').style.width  = '0%';
  $('progress-pct').textContent   = '0%';

  /* listen for progress events from main */
  window.launcher.onProgress(({ stage, pct }) => {
    if (stage === 'download') {
      $('progress-stage').textContent = 'Pobieranie: ' + pct + '%';
      $('progress-fill').style.width  = pct + '%';
      $('progress-pct').textContent   = pct + '%';
    } else if (stage === 'extract') {
      $('progress-title').textContent = '📦 rozpakowywanie...';
      $('progress-stage').textContent = 'Rozpakowywanie archiwum...';
      $('progress-fill').style.width  = '100%';
      $('progress-pct').textContent   = '100%';
    }
  });

  const result = await window.launcher.installGame({
    installPath,
    zipUrl:  state.latestRelease.zipUrl,
    version: state.latestRelease.tag
  });

  if (!result.ok) {
    showError('Błąd instalacji: ' + result.reason);
    showPanel('install-panel');
    return;
  }

  /* success — reload state */
  if (result.changelog) {
    $('changelog-content').textContent = result.changelog;
  }

  const newState = await window.launcher.getState();
  renderState(newState);
}

/* ══════════════════════════════════════════════════════════
   NAVIGATION (sidebar)
   ══════════════════════════════════════════════════════════ */
document.querySelectorAll('.snav-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.snav-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
    btn.classList.add('active');
    $('view-' + btn.dataset.view).classList.add('active');
  });
});

/* ══════════════════════════════════════════════════════════
   TITLEBAR
   ══════════════════════════════════════════════════════════ */
$('btn-minimize').addEventListener('click', () => window.launcher.minimize());
$('btn-close').addEventListener('click',    () => window.launcher.close());

/* ══════════════════════════════════════════════════════════
   SIDEBAR LINKS
   ══════════════════════════════════════════════════════════ */
$('btn-github').addEventListener('click', () =>
  window.launcher.openExternal('https://github.com/szczurek9/Legends-of-Wpierdol')
);
$('btn-releases').addEventListener('click', () =>
  window.launcher.openExternal('https://github.com/szczurek9/Legends-of-Wpierdol/releases')
);

/* ══════════════════════════════════════════════════════════
   INSTALL PANEL
   ══════════════════════════════════════════════════════════ */

/* browse button */
$('btn-browse').addEventListener('click', async () => {
  const folder = await window.launcher.browseFolder();
  if (folder) $('install-path').value = folder;
});

/* install button */
$('btn-install').addEventListener('click', async () => {
  const installPath = $('install-path').value.trim();
  if (!installPath) { showError('Podaj ścieżkę instalacji.'); return; }
  await startInstall(installPath);
});

/* existing install button */
$('btn-existing').addEventListener('click', async () => {
  const folder = await window.launcher.browseFolder();
  if (!folder) return;

  hideError();
  const result = await window.launcher.verifyInstall(folder);
  if (!result.ok) {
    showError(result.reason);
    return;
  }

  const newState = await window.launcher.getState();
  renderState(newState);
});

/* ══════════════════════════════════════════════════════════
   PLAY BUTTON
   ══════════════════════════════════════════════════════════ */
$('btn-play').addEventListener('click', async () => {
  const result = await window.launcher.launchGame();
  if (!result.ok) showError(result.reason);
});

/* ══════════════════════════════════════════════════════════
   UPDATE BUTTONS
   ══════════════════════════════════════════════════════════ */
$('btn-do-update').addEventListener('click', async () => {
  await startInstall(state.installPath);
});

$('btn-skip-update').addEventListener('click', () => {
  $('update-notice').style.display = 'none';
});

/* ══════════════════════════════════════════════════════════
   SETTINGS — change path
   ══════════════════════════════════════════════════════════ */
$('btn-change-path').addEventListener('click', async () => {
  const folder = await window.launcher.browseFolder();
  if (!folder) return;

  const result = await window.launcher.verifyInstall(folder);
  if (!result.ok) {
    showError(result.reason);
    return;
  }

  const newState = await window.launcher.getState();
  renderState(newState);
});

/* ══════════════════════════════════════════════════════════
   INIT — load state and render
   ══════════════════════════════════════════════════════════ */
(async () => {
  /* wait for loading animation */
  await new Promise(r => setTimeout(r, 1800));

  const s = await window.launcher.getState();
  hideLoading();
  renderState(s);
})();
