const PRESETS = {
  'obs-1080': {
    maxSize: '1920',
    maxFps: '60',
    bitRate: '16M',
    codec: 'h264',
    audio: true,
    stayAwake: true,
    turnScreenOff: false,
    noControl: false,
    borderless: false,
    alwaysOnTop: false,
  },
  'obs-native': {
    maxSize: 'native',
    maxFps: '60',
    bitRate: '24M',
    codec: 'h264',
    audio: true,
    stayAwake: true,
    turnScreenOff: false,
    noControl: false,
    borderless: false,
    alwaysOnTop: false,
  },
  'low-latency': {
    maxSize: '1280',
    maxFps: '120',
    bitRate: '12M',
    codec: 'h264',
    audio: true,
    stayAwake: true,
    turnScreenOff: false,
    noControl: false,
    borderless: false,
    alwaysOnTop: false,
  },
  silent: {
    maxSize: '1920',
    maxFps: '60',
    bitRate: '16M',
    codec: 'h264',
    audio: false,
    stayAwake: true,
    turnScreenOff: false,
    noControl: true,
    borderless: false,
    alwaysOnTop: false,
  },
};

const state = {
  adbReady: false,
  scrcpyVersion: '—',
  devices: [],
  selectedSerial: null,
  logsBySerial: new Map(),
  dirtyForm: false,
  saveTimer: null,
};

const els = {
  scrcpyVersion: document.getElementById('scrcpy-version'),
  adbStatus: document.getElementById('adb-status'),
  deviceCount: document.getElementById('device-count'),
  deviceList: document.getElementById('device-list'),
  emptyWorkspace: document.getElementById('empty-workspace'),
  deviceStudio: document.getElementById('device-studio'),
  nickname: document.getElementById('device-nickname'),
  connBadge: document.getElementById('device-conn-badge'),
  stateBadge: document.getElementById('device-state-badge'),
  deviceMeta: document.getElementById('device-meta'),
  deviceAlert: document.getElementById('device-alert'),
  btnToggleWifi: document.getElementById('btn-toggle-wifi'),
  wifiBar: document.getElementById('wifi-connect-bar'),
  wifiForm: document.getElementById('wifi-connect-form'),
  wifiAddress: document.getElementById('wifi-address'),
  btnWifiSubmit: document.getElementById('btn-wifi-submit'),
  btnWifiCancel: document.getElementById('btn-wifi-cancel'),
  btnRefresh: document.getElementById('btn-refresh'),
  btnSwitchWifi: document.getElementById('btn-switch-wifi'),
  btnDisconnectWifi: document.getElementById('btn-disconnect-wifi'),
  btnToggleMirror: document.getElementById('btn-toggle-mirror'),
  presetRow: document.getElementById('preset-row'),
  saveStatus: document.getElementById('save-status'),
  form: document.getElementById('settings-form'),
  optWindowTitle: document.getElementById('opt-window-title'),
  optMaxSize: document.getElementById('opt-max-size'),
  optMaxFps: document.getElementById('opt-max-fps'),
  optBitrate: document.getElementById('opt-bitrate'),
  optCodec: document.getElementById('opt-codec'),
  optAudio: document.getElementById('opt-audio'),
  optStayAwake: document.getElementById('opt-stay-awake'),
  optScreenOff: document.getElementById('opt-screen-off'),
  optNoControl: document.getElementById('opt-no-control'),
  optBorderless: document.getElementById('opt-borderless'),
  optAlwaysOnTop: document.getElementById('opt-always-on-top'),
  obsWindowTarget: document.getElementById('obs-window-target'),
  obsAudioTarget: document.getElementById('obs-audio-target'),
  cliPreview: document.getElementById('cli-preview'),
  btnCopyCmd: document.getElementById('btn-copy-cmd'),
  sessionMeta: document.getElementById('session-meta'),
  logOutput: document.getElementById('log-output'),
  btnClearLogs: document.getElementById('btn-clear-logs'),
  btnRemoveDevice: document.getElementById('btn-remove-device'),
  toastRegion: document.getElementById('toast-region'),
};

function showToast(message, type = 'info') {
  const node = document.createElement('div');
  node.className = `toast${type === 'error' ? ' is-error' : type === 'success' ? ' is-success' : ''}`;
  node.textContent = message;
  els.toastRegion.appendChild(node);
  setTimeout(() => node.remove(), 3600);
}

async function api(url, options = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

function getSelectedDevice() {
  return state.devices.find((d) => d.serial === state.selectedSerial) || null;
}

function readFormSettings() {
  return {
    windowTitle: els.optWindowTitle.value.trim(),
    maxSize: els.optMaxSize.value,
    maxFps: els.optMaxFps.value,
    bitRate: els.optBitrate.value,
    codec: els.optCodec.value,
    audio: els.optAudio.checked,
    stayAwake: els.optStayAwake.checked,
    turnScreenOff: els.optScreenOff.checked,
    noControl: els.optNoControl.checked,
    borderless: els.optBorderless.checked,
    alwaysOnTop: els.optAlwaysOnTop.checked,
  };
}

function populateForm(device) {
  const s = device.settings;
  els.optWindowTitle.value = s.windowTitle || device.nickname || '';
  els.optMaxSize.value = s.maxSize;
  els.optMaxFps.value = s.maxFps;
  els.optBitrate.value = s.bitRate;
  els.optCodec.value = s.codec;
  els.optAudio.checked = Boolean(s.audio);
  els.optStayAwake.checked = Boolean(s.stayAwake);
  els.optScreenOff.checked = Boolean(s.turnScreenOff);
  els.optNoControl.checked = Boolean(s.noControl);
  els.optBorderless.checked = Boolean(s.borderless);
  els.optAlwaysOnTop.checked = Boolean(s.alwaysOnTop);
  updatePreviewAndPresets(device.serial);
}

function buildCliPreview(serial, s) {
  const args = ['scrcpy', '-s', serial];
  if (s.maxSize !== 'native') args.push('-m', s.maxSize);
  args.push(`--max-fps=${s.maxFps}`);
  args.push(`--video-bit-rate=${s.bitRate}`);
  if (s.codec !== 'h264') args.push(`--video-codec=${s.codec}`);
  if (!s.audio) args.push('--no-audio');
  if (s.stayAwake) args.push('--stay-awake');
  if (s.turnScreenOff) args.push('--turn-screen-off');
  if (s.alwaysOnTop) args.push('--always-on-top');
  if (s.borderless) args.push('--window-borderless');
  if (s.noControl) args.push('--no-control');
  const title = s.windowTitle || 'Android Device';
  args.push(`--window-title="${title}"`);
  return args.join(' ');
}

function updatePreviewAndPresets(serial) {
  const s = readFormSettings();
  const title = s.windowTitle || 'Android Device';
  els.obsWindowTarget.textContent = `[scrcpy.exe]: ${title}`;
  els.obsAudioTarget.textContent = s.audio ? 'scrcpy.exe (Application Audio Capture)' : 'Disabled (--no-audio)';
  els.cliPreview.textContent = buildCliPreview(serial, s);

  for (const btn of els.presetRow.querySelectorAll('.preset-btn')) {
    const preset = PRESETS[btn.dataset.preset];
    const matches = Object.entries(preset).every(([k, v]) => s[k] === v);
    btn.classList.toggle('is-active', matches);
  }
}

function formatLogLine(entry) {
  const time = new Date(entry.ts).toLocaleTimeString([], { hour12: false });
  return `[${time}] ${entry.line}`;
}

function renderLogs(serial) {
  const entries = state.logsBySerial.get(serial) || [];
  if (!entries.length) {
    els.logOutput.textContent = 'No session logs yet. Click “Start Mirroring” to launch scrcpy.';
    return;
  }
  els.logOutput.textContent = entries.map(formatLogLine).join('\n');
  els.logOutput.scrollTop = els.logOutput.scrollHeight;
}

function renderTopbar() {
  els.scrcpyVersion.textContent = `scrcpy ${state.scrcpyVersion}`;
  els.adbStatus.classList.toggle('is-ready', state.adbReady);
  els.adbStatus.classList.toggle('is-error', !state.adbReady);
  els.adbStatus.querySelector('.status-text').textContent = state.adbReady ? 'ADB ready' : 'ADB unavailable';
}

function renderDeviceList() {
  els.deviceCount.textContent = String(state.devices.length);
  els.deviceList.innerHTML = '';

  if (!state.devices.length) {
    const empty = document.createElement('div');
    empty.className = 'sidebar-empty';
    empty.textContent = 'No devices detected yet. Plug in a device via USB or connect over Wi-Fi.';
    els.deviceList.appendChild(empty);
    return;
  }

  for (const d of state.devices) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `device-item${d.serial === state.selectedSerial ? ' is-selected' : ''}`;
    btn.setAttribute('role', 'option');
    btn.setAttribute('aria-selected', String(d.serial === state.selectedSerial));

    let dotClass = '';
    let pillText = 'Offline';
    let pillClass = '';

    if (d.session.running) {
      dotClass = 'is-live';
      pillText = 'Live';
      pillClass = 'is-live';
    } else if (d.connected && d.adbState === 'device') {
      dotClass = 'is-connected';
      pillText = d.connection === 'wifi' ? 'Wi-Fi' : 'USB';
    } else if (d.connected) {
      dotClass = 'is-warning';
      pillText = d.adbState === 'unauthorized' ? 'Allow USB' : d.adbState;
      pillClass = 'is-warning';
    }

    btn.innerHTML = `
      <div class="device-item-top">
        <span class="device-item-name">
          <span class="state-dot ${dotClass}" aria-hidden="true"></span>
          <span></span>
        </span>
        <span class="mini-pill ${pillClass}">${pillText}</span>
      </div>
      <div class="device-item-sub">
        <span class="device-serial"></span>
        <span>${d.androidVersion ? `Android ${d.androidVersion}` : ''}</span>
      </div>
    `;
    btn.querySelector('.device-item-name span:last-child').textContent = d.nickname;
    btn.querySelector('.device-serial').textContent = d.serial;

    btn.addEventListener('click', () => {
      if (state.selectedSerial !== d.serial) {
        state.selectedSerial = d.serial;
        state.dirtyForm = false;
        renderAll(true);
      }
    });

    els.deviceList.appendChild(btn);
  }
}

function renderStudio(forceFormSync = false) {
  const device = getSelectedDevice();
  if (!device) {
    els.emptyWorkspace.hidden = false;
    els.deviceStudio.hidden = true;
    return;
  }

  els.emptyWorkspace.hidden = true;
  els.deviceStudio.hidden = false;

  if (document.activeElement !== els.nickname) {
    els.nickname.value = device.nickname;
  }

  els.connBadge.textContent = device.connection === 'wifi' ? 'Wi-Fi' : 'USB';

  els.stateBadge.className = 'badge';
  if (device.session.running) {
    els.stateBadge.textContent = 'Mirroring Live';
    els.stateBadge.classList.add('is-live');
  } else if (device.connected && device.adbState === 'device') {
    els.stateBadge.textContent = 'Ready';
    els.stateBadge.classList.add('is-connected');
  } else if (device.connected) {
    els.stateBadge.textContent = device.adbState === 'unauthorized' ? 'Unauthorized' : device.adbState;
    els.stateBadge.classList.add('is-warning');
  } else {
    els.stateBadge.textContent = 'Offline';
  }

  const metaParts = [];
  if (device.model) metaParts.push(`<span class="meta-item">Model <code>${escapeHtml(device.model)}</code></span>`);
  if (device.androidVersion) metaParts.push(`<span class="meta-item">Android ${escapeHtml(device.androidVersion)}</span>`);
  metaParts.push(`<span class="meta-item">Serial <code>${escapeHtml(device.serial)}</code></span>`);
  if (device.ip) metaParts.push(`<span class="meta-item">IP <code>${escapeHtml(device.ip)}</code></span>`);
  els.deviceMeta.innerHTML = metaParts.join('<span class="meta-sep" aria-hidden="true">&middot;</span>');

  // Alerts for non-ready states
  if (device.connected && device.adbState === 'unauthorized') {
    els.deviceAlert.hidden = false;
    els.deviceAlert.textContent =
      'Unlock your device and tap “Allow” on the USB debugging popup (check “Always allow from this computer”).';
  } else if (!device.connected) {
    els.deviceAlert.hidden = false;
    els.deviceAlert.textContent =
      'This device is currently offline. You can still edit and save its OBS preset, then plug it in to mirror.';
  } else {
    els.deviceAlert.hidden = true;
  }

  // Action buttons
  const canMirror = device.connected && device.adbState === 'device';
  els.btnToggleMirror.disabled = !canMirror && !device.session.running;
  if (device.session.running) {
    els.btnToggleMirror.className = 'btn btn-danger btn-lg';
    els.btnToggleMirror.innerHTML = `
      <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <rect x="6" y="6" width="12" height="12" rx="1.5"></rect>
      </svg>
      <span>Stop Mirroring</span>
    `;
  } else {
    els.btnToggleMirror.className = 'btn btn-primary btn-lg';
    els.btnToggleMirror.innerHTML = `
      <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <polygon points="6 4 20 12 6 20 6 4"></polygon>
      </svg>
      <span>Start Mirroring</span>
    `;
  }

  els.btnSwitchWifi.hidden = !(canMirror && device.connection === 'usb');
  els.btnDisconnectWifi.hidden = !(device.connected && device.connection === 'wifi');
  els.btnRemoveDevice.hidden = device.connected || device.session.running;

  if (device.session.running) {
    const started = new Date(device.session.startedAt).toLocaleTimeString([], { hour12: false });
    els.sessionMeta.textContent = `PID ${device.session.pid} · Started ${started}`;
  } else {
    els.sessionMeta.textContent = 'Idle';
  }

  if (forceFormSync || !state.dirtyForm) {
    populateForm(device);
  } else {
    updatePreviewAndPresets(device.serial);
  }

  renderLogs(device.serial);
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function renderAll(forceFormSync = false) {
  renderTopbar();
  renderDeviceList();
  renderStudio(forceFormSync);
}

function applySnapshot(snapshot) {
  state.adbReady = Boolean(snapshot.adbReady);
  state.scrcpyVersion = snapshot.scrcpyVersion || '—';
  state.devices = snapshot.devices || [];

  for (const d of state.devices) {
    if (d.session?.logs?.length && !state.logsBySerial.has(d.serial)) {
      state.logsBySerial.set(d.serial, [...d.session.logs]);
    }
  }

  const stillExists = state.devices.some((d) => d.serial === state.selectedSerial);
  let selectionChanged = false;
  if (!stillExists) {
    state.selectedSerial = state.devices[0]?.serial || null;
    state.dirtyForm = false;
    selectionChanged = true;
  }

  renderAll(selectionChanged);
}

function scheduleSave(immediate = false) {
  const device = getSelectedDevice();
  if (!device) return;
  const serial = device.serial;

  clearTimeout(state.saveTimer);
  els.saveStatus.textContent = 'Saving…';

  const commit = async () => {
    try {
      const settings = readFormSettings();
      const nickname = els.nickname.value.trim() || device.nickname;
      await api(`/api/devices/${encodeURIComponent(serial)}`, {
        method: 'PATCH',
        body: JSON.stringify({ nickname, settings }),
      });
      state.dirtyForm = false;
      els.saveStatus.textContent = 'Saved';
      setTimeout(() => {
        if (els.saveStatus.textContent === 'Saved') els.saveStatus.textContent = '';
      }, 1500);
    } catch (err) {
      els.saveStatus.textContent = '';
      showToast(err.message, 'error');
    }
  };

  if (immediate) {
    commit();
  } else {
    state.saveTimer = setTimeout(commit, 350);
  }
}

// Event bindings
els.form.addEventListener('input', () => {
  const device = getSelectedDevice();
  if (!device) return;
  state.dirtyForm = true;
  updatePreviewAndPresets(device.serial);
  scheduleSave();
});

els.form.addEventListener('change', () => {
  const device = getSelectedDevice();
  if (!device) return;
  state.dirtyForm = true;
  updatePreviewAndPresets(device.serial);
  scheduleSave();
});

els.nickname.addEventListener('change', () => scheduleSave(true));
els.nickname.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    els.nickname.blur();
  }
});

els.presetRow.addEventListener('click', (e) => {
  const btn = e.target.closest('.preset-btn');
  if (!btn) return;
  const device = getSelectedDevice();
  if (!device) return;
  const preset = PRESETS[btn.dataset.preset];
  if (!preset) return;

  els.optMaxSize.value = preset.maxSize;
  els.optMaxFps.value = preset.maxFps;
  els.optBitrate.value = preset.bitRate;
  els.optCodec.value = preset.codec;
  els.optAudio.checked = preset.audio;
  els.optStayAwake.checked = preset.stayAwake;
  els.optScreenOff.checked = preset.turnScreenOff;
  els.optNoControl.checked = preset.noControl;
  els.optBorderless.checked = preset.borderless;
  els.optAlwaysOnTop.checked = preset.alwaysOnTop;

  state.dirtyForm = true;
  updatePreviewAndPresets(device.serial);
  scheduleSave(true);
});

els.btnToggleMirror.addEventListener('click', async () => {
  const device = getSelectedDevice();
  if (!device) return;

  els.btnToggleMirror.disabled = true;
  try {
    if (device.session.running) {
      await api(`/api/devices/${encodeURIComponent(device.serial)}/stop`, { method: 'POST' });
      showToast(`Stopped mirroring ${device.nickname}`);
    } else {
      const settings = readFormSettings();
      await api(`/api/devices/${encodeURIComponent(device.serial)}/start`, {
        method: 'POST',
        body: JSON.stringify({ settings }),
      });
      state.dirtyForm = false;
      showToast(`Mirroring ${device.nickname} started`, 'success');
    }
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    els.btnToggleMirror.disabled = false;
  }
});

els.btnSwitchWifi.addEventListener('click', async () => {
  const device = getSelectedDevice();
  if (!device) return;
  els.btnSwitchWifi.disabled = true;
  try {
    const res = await api(`/api/devices/${encodeURIComponent(device.serial)}/wifi`, { method: 'POST' });
    showToast(`Wi-Fi ready (${res.target}). You can unplug USB now.`, 'success');
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    els.btnSwitchWifi.disabled = false;
  }
});

els.btnDisconnectWifi.addEventListener('click', async () => {
  const device = getSelectedDevice();
  if (!device) return;
  els.btnDisconnectWifi.disabled = true;
  try {
    await api(`/api/devices/${encodeURIComponent(device.serial)}/disconnect`, { method: 'POST' });
    showToast(`Disconnected ${device.serial}`);
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    els.btnDisconnectWifi.disabled = false;
  }
});

els.btnRefresh.addEventListener('click', async () => {
  els.btnRefresh.disabled = true;
  try {
    const snap = await api('/api/refresh', { method: 'POST' });
    applySnapshot(snap);
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    els.btnRefresh.disabled = false;
  }
});

els.btnToggleWifi.addEventListener('click', () => {
  const open = els.wifiBar.hidden;
  els.wifiBar.hidden = !open;
  els.btnToggleWifi.setAttribute('aria-expanded', String(open));
  if (open) els.wifiAddress.focus();
});

els.btnWifiCancel.addEventListener('click', () => {
  els.wifiBar.hidden = true;
  els.btnToggleWifi.setAttribute('aria-expanded', 'false');
});

els.wifiForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const address = els.wifiAddress.value.trim();
  if (!address) return;
  els.btnWifiSubmit.disabled = true;
  try {
    const res = await api('/api/wifi/connect', {
      method: 'POST',
      body: JSON.stringify({ address }),
    });
    showToast(res.message || `Connected to ${res.target}`, 'success');
    els.wifiAddress.value = '';
    els.wifiBar.hidden = true;
    els.btnToggleWifi.setAttribute('aria-expanded', 'false');
    if (res.target) state.selectedSerial = res.target;
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    els.btnWifiSubmit.disabled = false;
  }
});

els.btnCopyCmd.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(els.cliPreview.textContent);
    showToast('CLI command copied', 'success');
  } catch {
    showToast('Could not access clipboard', 'error');
  }
});

els.btnClearLogs.addEventListener('click', () => {
  const device = getSelectedDevice();
  if (!device) return;
  state.logsBySerial.set(device.serial, []);
  renderLogs(device.serial);
});

els.btnRemoveDevice.addEventListener('click', async () => {
  const device = getSelectedDevice();
  if (!device) return;
  try {
    await api(`/api/devices/${encodeURIComponent(device.serial)}`, { method: 'DELETE' });
    state.logsBySerial.delete(device.serial);
    showToast(`Removed saved profile for ${device.nickname}`);
  } catch (err) {
    showToast(err.message, 'error');
  }
});

// Live SSE connection
function connectEvents() {
  const es = new EventSource('/api/events');

  es.addEventListener('state', (ev) => {
    try {
      applySnapshot(JSON.parse(ev.data));
    } catch {
      // ignore malformed event
    }
  });

  es.addEventListener('log', (ev) => {
    try {
      const { serial, entries } = JSON.parse(ev.data);
      const list = state.logsBySerial.get(serial) || [];
      list.push(...entries);
      if (list.length > 250) list.splice(0, list.length - 250);
      state.logsBySerial.set(serial, list);
      if (serial === state.selectedSerial) {
        renderLogs(serial);
      }
    } catch {
      // ignore
    }
  });

  es.onerror = () => {
    state.adbReady = false;
    renderTopbar();
  };
}

connectEvents();
