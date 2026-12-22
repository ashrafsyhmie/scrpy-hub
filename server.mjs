import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn, execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = path.join(__dirname, 'data');
const CONFIG_PATH = path.join(DATA_DIR, 'config.json');

const HOST = '127.0.0.1';
const PORT = Number(process.env.PORT) || 3456;

const ALLOWED_RES = new Set(['native', '2560', '1920', '1600', '1280', '1024']);
const ALLOWED_FPS = new Set(['30', '60', '90', '120']);
const ALLOWED_BITRATE = new Set(['4M', '8M', '12M', '16M', '24M', '32M']);
const ALLOWED_CODEC = new Set(['h264', 'h265', 'av1']);

const DEFAULT_SETTINGS = {
  windowTitle: '',
  maxSize: '1920',
  maxFps: '60',
  bitRate: '16M',
  codec: 'h264',
  audio: true,
  stayAwake: true,
  turnScreenOff: false,
  alwaysOnTop: false,
  borderless: false,
  noControl: false,
};

// Locate scrcpy.exe and adb.exe reliably (PATH or WinGet package directory)
function findBinaries() {
  const candidates = [];

  if (process.env.SCRCPY_DIR) {
    candidates.push(process.env.SCRCPY_DIR);
  }

  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const wingetPackages = path.join(localAppData, 'Microsoft', 'WinGet', 'Packages');
  try {
    if (fs.existsSync(wingetPackages)) {
      for (const entry of fs.readdirSync(wingetPackages)) {
        if (entry.toLowerCase().startsWith('genymobile.scrcpy')) {
          const pkgDir = path.join(wingetPackages, entry);
          candidates.push(pkgDir);
          for (const sub of fs.readdirSync(pkgDir)) {
            const full = path.join(pkgDir, sub);
            if (fs.statSync(full).isDirectory()) candidates.push(full);
          }
        }
      }
    }
  } catch {
    // ignore scan errors
  }

  const isWin = process.platform === 'win32';
  const scrcpyName = isWin ? 'scrcpy.exe' : 'scrcpy';
  const adbName = isWin ? 'adb.exe' : 'adb';

  for (const dir of candidates) {
    const s = path.join(dir, scrcpyName);
    const a = path.join(dir, adbName);
    if (fs.existsSync(s) && fs.existsSync(a)) {
      return { scrcpy: s, adb: a, dir };
    }
  }

  // Fall back to PATH
  return { scrcpy: scrcpyName, adb: adbName, dir: null };
}

const BIN = findBinaries();

function runExec(cmd, args, timeout = 5000) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout, windowsHide: true }, (error, stdout, stderr) => {
      resolve({
        ok: !error,
        code: error?.code ?? 0,
        stdout: String(stdout || '').trim(),
        stderr: String(stderr || '').trim(),
      });
    });
  });
}

// Persistent config
function loadConfig() {
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
      if (parsed && typeof parsed === 'object') {
        return { devices: parsed.devices || {} };
      }
    }
  } catch {
    // ignore malformed config
  }
  return { devices: {} };
}

function saveConfig() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2), 'utf8');
}

const config = loadConfig();

// Pre-seed friendly names for known models if encountered
const FRIENDLY_MODEL_MAP = {
  SM_A346E: 'Samsung A34',
  SM_A346B: 'Samsung A34',
  SM_A346M: 'Samsung A34',
  '2410CRP4CG': 'Xiaomi Pad 7',
  '23043RP34G': 'Xiaomi Pad 6',
};

function sanitizeSettings(raw = {}, fallbackTitle = 'Android Device') {
  const title = String(raw.windowTitle ?? '').replace(/[\r\n"]/g, '').trim().slice(0, 64);
  return {
    windowTitle: title || fallbackTitle,
    maxSize: ALLOWED_RES.has(String(raw.maxSize)) ? String(raw.maxSize) : DEFAULT_SETTINGS.maxSize,
    maxFps: ALLOWED_FPS.has(String(raw.maxFps)) ? String(raw.maxFps) : DEFAULT_SETTINGS.maxFps,
    bitRate: ALLOWED_BITRATE.has(String(raw.bitRate)) ? String(raw.bitRate) : DEFAULT_SETTINGS.bitRate,
    codec: ALLOWED_CODEC.has(String(raw.codec)) ? String(raw.codec) : DEFAULT_SETTINGS.codec,
    audio: Boolean(raw.audio ?? DEFAULT_SETTINGS.audio),
    stayAwake: Boolean(raw.stayAwake ?? DEFAULT_SETTINGS.stayAwake),
    turnScreenOff: Boolean(raw.turnScreenOff ?? DEFAULT_SETTINGS.turnScreenOff),
    alwaysOnTop: Boolean(raw.alwaysOnTop ?? DEFAULT_SETTINGS.alwaysOnTop),
    borderless: Boolean(raw.borderless ?? DEFAULT_SETTINGS.borderless),
    noControl: Boolean(raw.noControl ?? DEFAULT_SETTINGS.noControl),
  };
}

function buildScrcpyArgs(serial, settings) {
  const args = ['-s', serial];
  if (settings.maxSize !== 'native') {
    args.push('-m', settings.maxSize);
  }
  args.push(`--max-fps=${settings.maxFps}`);
  args.push(`--video-bit-rate=${settings.bitRate}`);
  if (settings.codec !== 'h264') {
    args.push(`--video-codec=${settings.codec}`);
  }
  if (!settings.audio) {
    args.push('--no-audio');
  }
  if (settings.stayAwake) {
    args.push('--stay-awake');
  }
  if (settings.turnScreenOff) {
    args.push('--turn-screen-off');
  }
  if (settings.alwaysOnTop) {
    args.push('--always-on-top');
  }
  if (settings.borderless) {
    args.push('--window-borderless');
  }
  if (settings.noControl) {
    args.push('--no-control');
  }
  if (settings.windowTitle) {
    args.push(`--window-title=${settings.windowTitle}`);
  }
  return args;
}

// Runtime state
let scrcpyVersion = 'unknown';
let adbReady = false;
let connectedDevices = new Map(); // serial -> device info
const deviceDetailsCache = new Map(); // serial -> { marketName, androidVersion, resolution, ip }
const activeSessions = new Map(); // serial -> { proc, pid, startedAt, args, logs: [] }
const sseClients = new Set();

function broadcast(event, payload) {
  const msg = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(msg);
    } catch {
      sseClients.delete(res);
    }
  }
}

function appendLog(serial, stream, text) {
  const session = activeSessions.get(serial);
  const lines = String(text)
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter(Boolean);
  if (!lines.length) return;
  const entries = lines.map((line) => ({
    ts: new Date().toISOString(),
    stream,
    line,
  }));
  if (session) {
    session.logs.push(...entries);
    if (session.logs.length > 250) {
      session.logs.splice(0, session.logs.length - 250);
    }
  }
  broadcast('log', { serial, entries });
}

function getOrCreateDeviceRecord(serial, adbInfo = null) {
  const existing = config.devices[serial];
  const modelKey = adbInfo?.model || existing?.model || '';
  const defaultName =
    FRIENDLY_MODEL_MAP[modelKey] ||
    adbInfo?.marketName ||
    existing?.nickname ||
    (modelKey ? modelKey.replace(/_/g, ' ') : serial);

  if (!existing) {
    config.devices[serial] = {
      serial,
      nickname: defaultName,
      model: modelKey,
      androidVersion: adbInfo?.androidVersion || '',
      lastSeen: new Date().toISOString(),
      settings: sanitizeSettings({ windowTitle: defaultName }, defaultName),
    };
    saveConfig();
  } else {
    let changed = false;
    if (adbInfo?.model && existing.model !== adbInfo.model) {
      existing.model = adbInfo.model;
      changed = true;
    }
    if (adbInfo?.androidVersion && existing.androidVersion !== adbInfo.androidVersion) {
      existing.androidVersion = adbInfo.androidVersion;
      changed = true;
    }
    if (adbInfo?.marketName && (!existing.nickname || existing.nickname === serial || existing.nickname === existing.model.replace(/_/g, ' '))) {
      const preferred = FRIENDLY_MODEL_MAP[modelKey] || adbInfo.marketName;
      existing.nickname = preferred;
      if (!existing.settings?.windowTitle || existing.settings.windowTitle === serial) {
        existing.settings = sanitizeSettings({ ...existing.settings, windowTitle: preferred }, preferred);
      }
      changed = true;
    }
    if (adbInfo) {
      existing.lastSeen = new Date().toISOString();
      changed = true;
    }
    if (changed) saveConfig();
  }

  return config.devices[serial];
}

async function fetchDeviceDetails(serial) {
  if (deviceDetailsCache.has(serial)) return deviceDetailsCache.get(serial);

  const [marketRes, modelRes, androidRes, ipRes] = await Promise.all([
    runExec(BIN.adb, ['-s', serial, 'shell', 'getprop', 'ro.product.marketname'], 2500),
    runExec(BIN.adb, ['-s', serial, 'shell', 'getprop', 'ro.product.model'], 2500),
    runExec(BIN.adb, ['-s', serial, 'shell', 'getprop', 'ro.build.version.release'], 2500),
    runExec(BIN.adb, ['-s', serial, 'shell', 'ip', 'route'], 2500),
  ]);

  let ip = '';
  const ipMatch = ipRes.stdout.match(/src\s+(\d+\.\d+\.\d+\.\d+)/);
  if (ipMatch) ip = ipMatch[1];

  const details = {
    marketName: marketRes.stdout || modelRes.stdout || '',
    androidVersion: androidRes.stdout || '',
    ip,
  };
  deviceDetailsCache.set(serial, details);
  return details;
}

function parseAdbDevices(output) {
  const map = new Map();
  const lines = output.split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('List of devices') || trimmed.startsWith('*')) continue;
    const parts = trimmed.split(/\s+/);
    if (parts.length < 2) continue;
    const serial = parts[0];
    const state = parts[1]; // device | unauthorized | offline
    const meta = {};
    for (const token of parts.slice(2)) {
      const idx = token.indexOf(':');
      if (idx > 0) {
        meta[token.slice(0, idx)] = token.slice(idx + 1);
      }
    }
    map.set(serial, {
      serial,
      state,
      connection: /^\d+\.\d+\.\d+\.\d+:\d+$/.test(serial) ? 'wifi' : 'usb',
      model: meta.model || '',
      product: meta.product || '',
      device: meta.device || '',
    });
  }
  return map;
}

function buildStateSnapshot() {
  const devices = [];
  const seen = new Set();

  // Connected devices first
  for (const [serial, live] of connectedDevices.entries()) {
    seen.add(serial);
    const details = deviceDetailsCache.get(serial) || {};
    const record = getOrCreateDeviceRecord(serial, { ...live, ...details });
    const session = activeSessions.get(serial);
    devices.push({
      serial,
      connected: true,
      adbState: live.state,
      connection: live.connection,
      nickname: record.nickname,
      model: record.model || live.model,
      androidVersion: record.androidVersion || details.androidVersion || '',
      ip: details.ip || (live.connection === 'wifi' ? serial.split(':')[0] : ''),
      lastSeen: record.lastSeen,
      settings: sanitizeSettings(record.settings, record.nickname),
      session: session
        ? {
            running: true,
            pid: session.pid,
            startedAt: session.startedAt,
            args: session.args,
            logs: session.logs.slice(-80),
          }
        : { running: false, logs: [] },
    });
  }

  // Saved offline devices next
  for (const [serial, record] of Object.entries(config.devices)) {
    if (seen.has(serial)) continue;
    devices.push({
      serial,
      connected: false,
      adbState: 'offline',
      connection: /^\d+\.\d+\.\d+\.\d+:\d+$/.test(serial) ? 'wifi' : 'usb',
      nickname: record.nickname || serial,
      model: record.model || '',
      androidVersion: record.androidVersion || '',
      ip: /^\d+\.\d+\.\d+\.\d+:\d+$/.test(serial) ? serial.split(':')[0] : '',
      lastSeen: record.lastSeen || null,
      settings: sanitizeSettings(record.settings, record.nickname || serial),
      session: { running: false, logs: [] },
    });
  }

  return {
    adbReady,
    scrcpyVersion,
    binaryDir: BIN.dir || 'PATH',
    devices,
  };
}

let lastSignature = '';

async function pollDevices(forceBroadcast = false) {
  const res = await runExec(BIN.adb, ['devices', '-l'], 4000);
  adbReady = res.ok;
  if (!res.ok) {
    if (forceBroadcast) broadcast('state', buildStateSnapshot());
    return;
  }

  const parsed = parseAdbDevices(res.stdout);

  // Clean cache for disconnected devices
  for (const serial of deviceDetailsCache.keys()) {
    if (!parsed.has(serial)) deviceDetailsCache.delete(serial);
  }

  // Fetch props for newly authorized devices
  for (const [serial, info] of parsed.entries()) {
    if (info.state === 'device' && !deviceDetailsCache.has(serial)) {
      await fetchDeviceDetails(serial);
    }
  }

  connectedDevices = parsed;
  const sig = JSON.stringify(
    Array.from(parsed.entries()).map(([s, d]) => [s, d.state, deviceDetailsCache.get(s)?.ip || ''])
  );

  if (forceBroadcast || sig !== lastSignature) {
    lastSignature = sig;
    broadcast('state', buildStateSnapshot());
  }
}

function startScrcpy(serial, overrideSettings = null) {
  const live = connectedDevices.get(serial);
  if (!live) {
    return { ok: false, status: 400, error: 'Device is not connected.' };
  }
  if (live.state !== 'device') {
    return {
      ok: false,
      status: 400,
      error: `Device state is "${live.state}". Check your device screen and allow USB debugging.`,
    };
  }
  if (activeSessions.has(serial)) {
    return { ok: false, status: 409, error: 'scrcpy is already running for this device.' };
  }

  const record = getOrCreateDeviceRecord(serial, live);
  const settings = overrideSettings
    ? sanitizeSettings(overrideSettings, record.nickname)
    : sanitizeSettings(record.settings, record.nickname);

  record.settings = settings;
  saveConfig();

  const args = buildScrcpyArgs(serial, settings);
  const proc = spawn(BIN.scrcpy, args, {
    cwd: BIN.dir || undefined,
    shell: false,
    windowsHide: true,
  });

  const session = {
    proc,
    pid: proc.pid,
    startedAt: new Date().toISOString(),
    args,
    logs: [],
  };
  activeSessions.set(serial, session);
  appendLog(serial, 'system', `Launching: scrcpy ${args.join(' ')}`);
  broadcast('state', buildStateSnapshot());

  proc.stdout.on('data', (chunk) => appendLog(serial, 'stdout', chunk.toString('utf8')));
  proc.stderr.on('data', (chunk) => appendLog(serial, 'stderr', chunk.toString('utf8')));

  proc.on('error', (err) => {
    appendLog(serial, 'error', `Failed to launch scrcpy: ${err.message}`);
    activeSessions.delete(serial);
    broadcast('state', buildStateSnapshot());
  });

  proc.on('close', (code, signal) => {
    appendLog(serial, 'system', `Session ended (code=${code ?? 'null'}${signal ? `, signal=${signal}` : ''})`);
    activeSessions.delete(serial);
    broadcast('state', buildStateSnapshot());
  });

  return { ok: true, pid: proc.pid, args };
}

function stopScrcpy(serial) {
  const session = activeSessions.get(serial);
  if (!session) {
    return { ok: false, status: 404, error: 'No active scrcpy session for this device.' };
  }
  appendLog(serial, 'system', 'Stopping scrcpy...');
  try {
    session.proc.kill();
  } catch {
    // ignore
  }
  return { ok: true };
}

async function switchDeviceToWifi(serial) {
  const live = connectedDevices.get(serial);
  if (!live || live.state !== 'device') {
    return { ok: false, status: 400, error: 'Connect and authorize the device over USB first.' };
  }
  if (live.connection === 'wifi') {
    return { ok: false, status: 400, error: 'This device is already connected over Wi-Fi.' };
  }

  const details = await fetchDeviceDetails(serial);
  if (!details.ip) {
    return { ok: false, status: 400, error: 'Could not detect device Wi-Fi IP. Make sure Wi-Fi is enabled on the device.' };
  }

  const tcp = await runExec(BIN.adb, ['-s', serial, 'tcpip', '5555'], 5000);
  if (!tcp.ok) {
    return { ok: false, status: 500, error: `adb tcpip failed: ${tcp.stderr || tcp.stdout}` };
  }

  // Wait briefly for adbd on device to restart in TCP mode
  await new Promise((r) => setTimeout(r, 900));

  const target = `${details.ip}:5555`;
  const conn = await runExec(BIN.adb, ['connect', target], 6000);
  await pollDevices(true);

  if (!conn.ok || /failed|unable|refused/i.test(conn.stdout + conn.stderr)) {
    return { ok: false, status: 500, error: conn.stdout || conn.stderr || 'Failed to connect over Wi-Fi.' };
  }

  // Copy nickname and settings to the Wi-Fi serial for seamless switching
  const usbRecord = config.devices[serial];
  if (usbRecord && !config.devices[target]) {
    config.devices[target] = {
      serial: target,
      nickname: `${usbRecord.nickname} (Wi-Fi)`,
      model: usbRecord.model,
      androidVersion: usbRecord.androidVersion,
      lastSeen: new Date().toISOString(),
      settings: sanitizeSettings(usbRecord.settings, usbRecord.nickname),
    };
    saveConfig();
    broadcast('state', buildStateSnapshot());
  }

  return { ok: true, target, message: conn.stdout || `Connected to ${target}` };
}

async function connectWifiAddress(address) {
  const clean = String(address || '').trim();
  const match = clean.match(/^(\d{1,3}(?:\.\d{1,3}){3})(?::(\d{1,5}))?$/);
  if (!match) {
    return { ok: false, status: 400, error: 'Enter a valid IPv4 address, e.g. 192.168.1.42:5555' };
  }
  const target = `${match[1]}:${match[2] || '5555'}`;
  const res = await runExec(BIN.adb, ['connect', target], 6000);
  await pollDevices(true);
  if (!res.ok || /failed|unable|refused/i.test(res.stdout + res.stderr)) {
    return { ok: false, status: 400, error: res.stdout || res.stderr || 'Could not connect.' };
  }
  return { ok: true, target, message: res.stdout || `Connected to ${target}` };
}

async function disconnectWifiAddress(serial) {
  if (!/^\d+\.\d+\.\d+\.\d+:\d+$/.test(serial)) {
    return { ok: false, status: 400, error: 'Only Wi-Fi devices can be disconnected via ADB.' };
  }
  if (activeSessions.has(serial)) {
    stopScrcpy(serial);
  }
  const res = await runExec(BIN.adb, ['disconnect', serial], 4000);
  await pollDevices(true);
  return { ok: res.ok, message: res.stdout || res.stderr };
}

// HTTP helpers
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 100_000) {
        reject(new Error('Body too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${HOST}:${PORT}`);
  const pathname = url.pathname;

  try {
    // SSE stream
    if (req.method === 'GET' && pathname === '/api/events') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
      });
      res.write(`event: state\ndata: ${JSON.stringify(buildStateSnapshot())}\n\n`);
      sseClients.add(res);
      const keepAlive = setInterval(() => {
        try {
          res.write(': ping\n\n');
        } catch {
          clearInterval(keepAlive);
        }
      }, 20_000);
      req.on('close', () => {
        clearInterval(keepAlive);
        sseClients.delete(res);
      });
      return;
    }

    // API routes
    if (req.method === 'GET' && pathname === '/api/state') {
      return sendJson(res, 200, buildStateSnapshot());
    }

    if (req.method === 'POST' && pathname === '/api/refresh') {
      await pollDevices(true);
      return sendJson(res, 200, buildStateSnapshot());
    }

    if (req.method === 'POST' && pathname === '/api/wifi/connect') {
      const body = await readJsonBody(req);
      const result = await connectWifiAddress(body.address);
      return sendJson(res, result.ok ? 200 : result.status || 400, result);
    }

    const deviceMatch = pathname.match(/^\/api\/devices\/([^/]+)(?:\/([^/]+))?$/);
    if (deviceMatch) {
      const serial = decodeURIComponent(deviceMatch[1]);
      const action = deviceMatch[2] || '';

      if (req.method === 'PATCH' && !action) {
        const body = await readJsonBody(req);
        const live = connectedDevices.get(serial) || null;
        const record = getOrCreateDeviceRecord(serial, live);
        if (typeof body.nickname === 'string' && body.nickname.trim()) {
          record.nickname = body.nickname.trim().slice(0, 48);
        }
        if (body.settings && typeof body.settings === 'object') {
          record.settings = sanitizeSettings(body.settings, record.nickname);
        }
        saveConfig();
        broadcast('state', buildStateSnapshot());
        return sendJson(res, 200, { ok: true, device: record });
      }

      if (req.method === 'DELETE' && !action) {
        if (activeSessions.has(serial)) {
          return sendJson(res, 409, { ok: false, error: 'Stop mirroring before removing this device profile.' });
        }
        delete config.devices[serial];
        saveConfig();
        broadcast('state', buildStateSnapshot());
        return sendJson(res, 200, { ok: true });
      }

      if (req.method === 'POST' && action === 'start') {
        const body = await readJsonBody(req);
        const result = startScrcpy(serial, body.settings || null);
        return sendJson(res, result.ok ? 200 : result.status || 400, result);
      }

      if (req.method === 'POST' && action === 'stop') {
        const result = stopScrcpy(serial);
        return sendJson(res, result.ok ? 200 : result.status || 400, result);
      }

      if (req.method === 'POST' && action === 'wifi') {
        const result = await switchDeviceToWifi(serial);
        return sendJson(res, result.ok ? 200 : result.status || 400, result);
      }

      if (req.method === 'POST' && action === 'disconnect') {
        const result = await disconnectWifiAddress(serial);
        return sendJson(res, result.ok ? 200 : result.status || 400, result);
      }
    }

    // Static files
    if (req.method === 'GET') {
      const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
      const fullPath = path.resolve(PUBLIC_DIR, rel);
      if (!fullPath.startsWith(PUBLIC_DIR) || !fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end('Not found');
      }
      const ext = path.extname(fullPath);
      res.writeHead(200, {
        'Content-Type': MIME[ext] || 'application/octet-stream',
        'Cache-Control': 'no-cache',
      });
      return fs.createReadStream(fullPath).pipe(res);
    }

    sendJson(res, 404, { ok: false, error: 'Not found' });
  } catch (err) {
    sendJson(res, 500, { ok: false, error: err.message || 'Server error' });
  }
});

async function init() {
  const ver = await runExec(BIN.scrcpy, ['--version'], 4000);
  const firstLine = (ver.stdout || '').split(/\r?\n/)[0] || '';
  const m = firstLine.match(/scrcpy\s+([\d.]+)/i);
  scrcpyVersion = m ? m[1] : ver.ok ? 'installed' : 'not found';

  await pollDevices(false);
  setInterval(() => {
    pollDevices(false).catch(() => {});
  }, 2000);

  server.listen(PORT, HOST, () => {
    console.log(`scrcpy-hub running at http://${HOST}:${PORT}`);
    console.log(`scrcpy: ${BIN.scrcpy} (v${scrcpyVersion})`);
    console.log(`adb:    ${BIN.adb}`);
  });
}

function shutdown() {
  for (const session of activeSessions.values()) {
    try {
      session.proc.kill();
    } catch {
      // ignore
    }
  }
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

init();
