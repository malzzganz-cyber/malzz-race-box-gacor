/* ═══════════════════════════════════════════════════════════════
   Malzz Race Box — script.js
   GPS Performance Tracker untuk Motor
   © 2026 Malzz Race Box
   ═══════════════════════════════════════════════════════════════ */

'use strict';

/* ═══════════════ STATE ═══════════════ */
const App = {
  // GPS
  gpsWatchId: null,
  gpsOk: false,
  lastPos: null,
  currentSpeed: 0,       // m/s
  lastSpeed: 0,          // m/s
  lastGpsTime: 0,
  accel: 0,              // m/s²

  // Settings
  unit: 'kmh',           // 'kmh' | 'mph'

  // Dashboard stats
  topSpeed: 0,
  speedSamples: [],
  sessionStart: null,

  // Sensor
  sensorSupported: false,
  lean: 0, pitch: 0, roll: 0, yaw: 0,

  // Track Recorder
  trackActive: false,
  trackPoints: [],
  trackStartTime: null,
  trackMovingTime: 0,
  trackStoppedTime: 0,
  trackLastTime: null,
  trackDistance: 0,
  trackMaxSpeed: 0,
  trackMap: null,
  trackPolyline: null,
  trackStartMarker: null,
  trackFinishMarker: null,
  trackAutoFollow: true,
  trackCurrentMarker: null,

  // Performance Test
  perfActive: false,
  perfStartTime: null,
  perfStartSpeed: 0,
  perfDistance: 0,
  perfLastPos: null,
  perfLaunchDetected: false,
  perfReactionStart: null,
  perfResults: {},       // { '0-30': ms, ... }
  perfTimers: {},        // active timers
  perfSpeedHistory: [],
  perfTimeHistory: [],
  perfAccelHistory: [],
  perfDistHistory: [],
  perfMaxAccel: 0,
  perfMaxDecel: 0,
  perfTopSpeed: 0,
  perf60Ready: false,    // for 60-100 test
  perf60StartTime: null,
  perf100Ready: false,   // for 100-0 test
  perf100StartTime: null,
  perf100StartPos: null,

  // Charts
  chartSpeed: null,
  chartAccel: null,
  chartDist: null,

  // History
  history: [],

  // PWA
  installPrompt: null,

  // Detail modal
  selectedHistory: null,

  // rAF
  rafId: null,
  lastRenderTime: 0,

  // Speedo arc params
  speedoR: 120,
  speedoCx: 150,
  speedoCy: 170,

  // Launch control
  lcLights: [false,false,false,false,false],
  lcTimer: null,
  lcActive: false,
};

/* ═══════════════ UTILITY ═══════════════ */
function kmhFromMs(ms) { return ms * 3.6; }
function mphFromMs(ms) { return ms * 2.23694; }
function displaySpeed(ms) {
  return App.unit === 'mph' ? mphFromMs(ms) : kmhFromMs(ms);
}
function speedUnit() { return App.unit === 'mph' ? 'mph' : 'km/h'; }
function haversine(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat/2)**2 + Math.cos(lat1*Math.PI/180)*Math.cos(lat2*Math.PI/180)*Math.sin(dLon/2)**2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
}
function fmt(n, dec=2) { return (n ?? 0).toFixed(dec); }
function fmtTime(ms) {
  if (!ms || ms < 0) return '—';
  return (ms/1000).toFixed(3) + 's';
}
function fmtDuration(s) {
  const m = Math.floor(s/60);
  const sec = Math.floor(s%60);
  return `${String(m).padStart(2,'0')}:${String(sec).padStart(2,'0')}`;
}
function now() { return performance.now(); }
function showToast(msg, type='', duration=2400) {
  const t = document.createElement('div');
  t.className = `toast${type ? ' '+type : ''}`;
  t.textContent = msg;
  document.getElementById('toast-container').appendChild(t);
  setTimeout(() => {
    t.style.animation = 'toastOut 0.25s ease forwards';
    setTimeout(() => t.remove(), 250);
  }, duration);
}
function confirm(msg) { return window.confirm(msg); }

function loadSettings() {
  App.unit = localStorage.getItem('mrb_unit') || 'kmh';
  App.history = JSON.parse(localStorage.getItem('mrb_history') || '[]');
}
function saveSettings() {
  localStorage.setItem('mrb_unit', App.unit);
}

/* ═══════════════ CLOCK ═══════════════ */
function startClock() {
  const timeEl = document.getElementById('live-time');
  const dateEl = document.getElementById('live-date');
  const days = ['Min','Sen','Sel','Rab','Kam','Jum','Sab'];
  const months = ['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Ags','Sep','Okt','Nov','Des'];
  function tick() {
    const d = new Date();
    timeEl.textContent = d.toTimeString().slice(0,8);
    dateEl.textContent = `${days[d.getDay()]}, ${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}`;
  }
  tick(); setInterval(tick, 1000);
}

/* ═══════════════ GPS ═══════════════ */
function initGPS() {
  if (!navigator.geolocation) {
    updateGpsStatus('error');
    return;
  }
  App.gpsWatchId = navigator.geolocation.watchPosition(
    onGpsSuccess, onGpsError,
    { enableHighAccuracy: true, maximumAge: 0, timeout: 10000 }
  );
}

function onGpsSuccess(pos) {
  App.gpsOk = true;
  const t = pos.timestamp;
  const lat = pos.coords.latitude;
  const lon = pos.coords.longitude;
  const alt = pos.coords.altitude;
  const acc = pos.coords.accuracy;
  const hdg = pos.coords.heading;
  const spd = pos.coords.speed || 0; // m/s from GPS

  // Acceleration from speed delta
  if (App.lastGpsTime > 0 && spd !== null) {
    const dt = (t - App.lastGpsTime) / 1000;
    if (dt > 0) {
      App.accel = (spd - App.lastSpeed) / dt;
    }
  }
  App.lastSpeed = App.currentSpeed;
  App.currentSpeed = spd || 0;
  App.lastGpsTime = t;

  // Top speed
  if (App.currentSpeed > App.topSpeed) App.topSpeed = App.currentSpeed;
  App.speedSamples.push(App.currentSpeed);

  // GPS quality indicator
  let sigQuality;
  if (acc <= 5) sigQuality = 'green';
  else if (acc <= 15) sigQuality = 'yellow';
  else sigQuality = 'red';

  updateGpsStatus(sigQuality, acc);
  updateDashboard(lat, lon, alt, acc, hdg, spd);

  // Track recorder
  if (App.trackActive) updateTrack(lat, lon, spd, t);

  // Performance test
  if (App.perfActive) updatePerf(lat, lon, spd, t);

  App.lastPos = { lat, lon, t };
}

function onGpsError(err) {
  App.gpsOk = false;
  updateGpsStatus('error');
  console.warn('GPS error:', err.message);
}

function updateGpsStatus(quality, acc) {
  const dot = document.getElementById('gps-status-dot');
  const txt = document.getElementById('gps-status-text');
  const settingsGps = document.getElementById('settings-gps-status');
  const settingsBadge = document.getElementById('settings-gps-badge');

  dot.className = 'status-dot ' + (quality === 'green' ? 'green' : quality === 'yellow' ? 'yellow' : 'red');

  const labels = { green: 'GPS Bagus', yellow: 'GPS Sedang', red: 'GPS Buruk', error: 'GPS Error' };
  txt.textContent = labels[quality] || 'GPS —';

  if (settingsGps) settingsGps.textContent = acc ? `Akurasi ±${fmt(acc,0)}m` : 'Tidak tersedia';
  if (settingsBadge) settingsBadge.textContent = labels[quality] || '—';

  // Signal info
  const sigEl = document.getElementById('info-signal');
  if (sigEl) {
    const sigText = { green: '● Bagus', yellow: '● Sedang', red: '● Buruk', error: '● Error' };
    sigEl.textContent = sigText[quality] || '—';
    sigEl.style.color = quality === 'green' ? 'var(--green)' : quality === 'yellow' ? 'var(--yellow)' : 'var(--red)';
  }
}

/* ═══════════════ DASHBOARD ═══════════════ */
function updateDashboard(lat, lon, alt, acc, hdg, spd) {
  const kmh = kmhFromMs(spd);
  const dispSpd = displaySpeed(spd);
  const maxSpd = App.unit === 'mph' ? mphFromMs(280/3.6) : 280;

  // Speedometer SVG arc
  updateSpeedoArc(dispSpd, maxSpd);

  // Speed number with color coding
  const speedEl = document.getElementById('speedo-speed');
  const speedoContainer = document.querySelector('.speedometer-container');
  speedEl.textContent = Math.round(dispSpd);
  document.getElementById('speedo-unit').textContent = speedUnit().toUpperCase();
  speedoContainer.classList.remove('speed-low','speed-medium','speed-high');
  if (kmh < 60) speedoContainer.classList.add('speed-low');
  else if (kmh < 120) speedoContainer.classList.add('speed-medium');
  else speedoContainer.classList.add('speed-high');

  // Heading/compass
  if (hdg !== null && hdg !== undefined && !isNaN(hdg)) {
    const dirs = ['N','NE','E','SE','S','SW','W','NW'];
    document.getElementById('speedo-heading').textContent = dirs[Math.round(hdg/45)%8];
    document.getElementById('info-heading').textContent = Math.round(hdg) + '°';
  } else {
    document.getElementById('speedo-heading').textContent = '—';
    document.getElementById('info-heading').textContent = '—';
  }

  // Stats
  document.getElementById('stat-topspeed').textContent = Math.round(displaySpeed(App.topSpeed));
  document.getElementById('stat-topspeed-unit').textContent = speedUnit();
  const avg = App.speedSamples.length ? App.speedSamples.reduce((a,b)=>a+b,0)/App.speedSamples.length : 0;
  document.getElementById('stat-avgspeed').textContent = Math.round(displaySpeed(avg));
  document.getElementById('stat-avgspeed-unit').textContent = speedUnit();

  const accelMps = App.accel;
  document.getElementById('stat-accel').textContent = accelMps >= 0 ? '+'+fmt(accelMps,1) : fmt(accelMps,1);
  const gforce = Math.abs(accelMps) / 9.81;
  document.getElementById('stat-gforce').textContent = fmt(gforce, 2);

  // GPS info
  document.getElementById('info-lat').textContent = lat.toFixed(6);
  document.getElementById('info-lon').textContent = lon.toFixed(6);
  document.getElementById('info-alt').textContent = alt !== null ? fmt(alt,0) + ' m' : '—';
  document.getElementById('info-accuracy').textContent = '±' + fmt(acc,0) + ' m';
}

function updateSpeedoArc(speed, maxSpeed) {
  const arc = document.getElementById('speedo-arc');
  if (!arc) return;
  const pct = Math.min(speed / maxSpeed, 1);
  // Arc from 210° to -30° (total 240°)
  const startAngle = 210 * Math.PI / 180;
  const totalAngle = 240 * Math.PI / 180;
  const endAngle = startAngle - pct * totalAngle;
  const R = 120, cx = 150, cy = 170;
  const startX = cx + R * Math.cos(startAngle);
  const startY = cy + R * Math.sin(startAngle);
  if (pct <= 0) { arc.setAttribute('d', `M ${startX} ${startY}`); return; }
  const endX = cx + R * Math.cos(endAngle);
  const endY = cy + R * Math.sin(endAngle);
  const largeArc = pct > 0.5 ? 1 : 0;
  arc.setAttribute('d', `M ${startX} ${startY} A ${R} ${R} 0 ${largeArc} 0 ${endX} ${endY}`);
}

/* ═══════════════ SENSOR ═══════════════ */
function initSensor() {
  const settingsSensor = document.getElementById('settings-sensor-status');
  if (typeof DeviceOrientationEvent !== 'undefined') {
    const requestPerm = DeviceOrientationEvent.requestPermission;
    if (typeof requestPerm === 'function') {
      requestPerm().then(res => {
        if (res === 'granted') setupOrientationListener();
        else markSensorUnsupported(settingsSensor);
      }).catch(() => markSensorUnsupported(settingsSensor));
    } else {
      setupOrientationListener();
    }
  } else {
    markSensorUnsupported(settingsSensor);
  }
}

function setupOrientationListener() {
  App.sensorSupported = true;
  document.getElementById('settings-sensor-status').textContent = 'Tersedia';
  window.addEventListener('deviceorientation', (e) => {
    App.pitch = e.beta || 0;
    App.roll = e.gamma || 0;
    App.yaw = e.alpha || 0;
    App.lean = e.gamma || 0;
    document.getElementById('sensor-lean').textContent = fmt(Math.abs(App.lean), 1) + '°';
    document.getElementById('sensor-pitch').textContent = fmt(App.pitch, 1) + '°';
    document.getElementById('sensor-roll').textContent = fmt(App.roll, 1) + '°';
    document.getElementById('sensor-yaw').textContent = fmt(App.yaw, 1) + '°';
  });
}

function markSensorUnsupported(el) {
  App.sensorSupported = false;
  document.getElementById('sensor-unsupported').classList.remove('hidden');
  document.getElementById('sensor-content').classList.add('hidden');
  if (el) el.textContent = 'Tidak tersedia';
  document.getElementById('settings-sensor-status').textContent = 'Tidak tersedia';
}

/* ═══════════════ TRACK RECORDER ═══════════════ */
function initTrackMap() {
  if (App.trackMap) return;
  App.trackMap = L.map('track-map', { zoomControl: true, attributionControl: false });
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19, attribution: '© OpenStreetMap'
  }).addTo(App.trackMap);
  L.control.attribution({ position: 'bottomright' }).addTo(App.trackMap);
  App.trackMap.setView([-6.2, 106.8], 14);

  // Custom current location icon
  const locIcon = L.divIcon({
    className: '',
    html: `<div style="width:14px;height:14px;background:#3B82F6;border:3px solid white;border-radius:50%;box-shadow:0 0 0 4px rgba(59,130,246,0.25);"></div>`,
    iconSize: [14,14], iconAnchor: [7,7]
  });
  App.trackCurrentMarker = L.marker([0,0], { icon: locIcon }).addTo(App.trackMap);

  // Resize map
  setTimeout(() => App.trackMap.invalidateSize(), 300);
}

function startTrack() {
  if (!App.gpsOk) { showToast('GPS belum aktif', 'error'); return; }
  App.trackActive = true;
  App.trackPoints = [];
  App.trackDistance = 0;
  App.trackMaxSpeed = 0;
  App.trackMovingTime = 0;
  App.trackStoppedTime = 0;
  App.trackStartTime = Date.now();
  App.trackLastTime = Date.now();

  // Clear map
  if (App.trackPolyline) { App.trackMap.removeLayer(App.trackPolyline); App.trackPolyline = null; }
  if (App.trackStartMarker) { App.trackMap.removeLayer(App.trackStartMarker); App.trackStartMarker = null; }
  if (App.trackFinishMarker) { App.trackMap.removeLayer(App.trackFinishMarker); App.trackFinishMarker = null; }

  App.trackPolyline = L.polyline([], { color: '#3B82F6', weight: 4, opacity: 0.9 }).addTo(App.trackMap);

  document.getElementById('btn-track-start').classList.add('hidden');
  document.getElementById('btn-track-stop').classList.remove('hidden');
  document.getElementById('track-status-badge').textContent = '● Rekam';
  document.getElementById('track-status-badge').className = 'badge badge-red';
  showToast('Track recorder dimulai', 'success');
}

function stopTrack() {
  App.trackActive = false;
  document.getElementById('btn-track-start').classList.remove('hidden');
  document.getElementById('btn-track-stop').classList.add('hidden');
  document.getElementById('track-status-badge').textContent = 'Selesai';
  document.getElementById('track-status-badge').className = 'badge badge-blue';

  // Add finish marker
  if (App.trackPoints.length > 0) {
    const last = App.trackPoints[App.trackPoints.length-1];
    const finIcon = L.divIcon({ className: '', html: `<div style="width:14px;height:14px;background:#EF4444;border:3px solid white;border-radius:50%;"></div>`, iconSize:[14,14], iconAnchor:[7,7] });
    App.trackFinishMarker = L.marker([last.lat, last.lon], { icon: finIcon }).addTo(App.trackMap);
  }
  showToast('Track disimpan', 'success');
}

function resetTrack() {
  stopTrack();
  App.trackPoints = [];
  App.trackDistance = 0;
  App.trackMaxSpeed = 0;
  App.trackMovingTime = 0;
  App.trackStoppedTime = 0;
  if (App.trackPolyline) { App.trackMap.removeLayer(App.trackPolyline); App.trackPolyline = null; }
  if (App.trackStartMarker) { App.trackMap.removeLayer(App.trackStartMarker); App.trackStartMarker = null; }
  if (App.trackFinishMarker) { App.trackMap.removeLayer(App.trackFinishMarker); App.trackFinishMarker = null; }
  updateTrackUI();
  document.getElementById('track-status-badge').textContent = 'Tidak Aktif';
  document.getElementById('track-status-badge').className = 'badge badge-gray';
  document.getElementById('btn-track-start').classList.remove('hidden');
  document.getElementById('btn-track-stop').classList.add('hidden');
}

function updateTrack(lat, lon, spd, t) {
  const dt = (Date.now() - App.trackLastTime) / 1000;
  App.trackLastTime = Date.now();

  const speedKmh = kmhFromMs(spd);
  if (speedKmh > 2) App.trackMovingTime += dt;
  else App.trackStoppedTime += dt;

  if (spd > App.trackMaxSpeed) App.trackMaxSpeed = spd;

  if (App.trackPoints.length > 0) {
    const prev = App.trackPoints[App.trackPoints.length-1];
    App.trackDistance += haversine(prev.lat, prev.lon, lat, lon);
  } else {
    // Start marker
    const startIcon = L.divIcon({ className: '', html: `<div style="width:14px;height:14px;background:#22C55E;border:3px solid white;border-radius:50%;"></div>`, iconSize:[14,14], iconAnchor:[7,7] });
    App.trackStartMarker = L.marker([lat,lon], { icon: startIcon }).addTo(App.trackMap);
  }

  App.trackPoints.push({ lat, lon, spd, t });
  if (App.trackPolyline) App.trackPolyline.addLatLng([lat,lon]);

  // Update current marker
  if (App.trackCurrentMarker) App.trackCurrentMarker.setLatLng([lat,lon]);

  if (App.trackAutoFollow && App.trackMap) App.trackMap.setView([lat,lon], 17, { animate: true, duration: 0.5 });

  updateTrackUI();
}

function updateTrackUI() {
  const distKm = App.trackDistance / 1000;
  document.getElementById('track-distance').textContent = distKm.toFixed(3);
  document.getElementById('track-moving-time').textContent = fmtDuration(App.trackMovingTime);
  document.getElementById('track-stopped-time').textContent = fmtDuration(App.trackStoppedTime);

  const totalMoving = App.trackMovingTime || 1;
  const avgMs = App.trackDistance / totalMoving;
  document.getElementById('track-avg-speed').textContent = Math.round(displaySpeed(avgMs));
  document.getElementById('track-avg-unit').textContent = speedUnit();
  document.getElementById('track-max-speed').textContent = Math.round(displaySpeed(App.trackMaxSpeed));
  document.getElementById('track-max-unit').textContent = speedUnit();
  document.getElementById('track-waypoints').textContent = App.trackPoints.length;
}

/* ═══════════════ PERFORMANCE TEST ═══════════════ */
const PERF_TARGETS = [
  { id: '0-30',   speedTarget: 30,  type: 'accel', fromSpeed: 0  },
  { id: '0-40',   speedTarget: 40,  type: 'accel', fromSpeed: 0  },
  { id: '0-60',   speedTarget: 60,  type: 'accel', fromSpeed: 0  },
  { id: '0-80',   speedTarget: 80,  type: 'accel', fromSpeed: 0  },
  { id: '0-100',  speedTarget: 100, type: 'accel', fromSpeed: 0  },
  { id: '60-100', speedTarget: 100, type: 'accel', fromSpeed: 60, waitFor60: true },
  { id: '100-0',  speedTarget: 0,   type: 'decel', fromSpeed: 100 },
  { id: '0-200',  distTarget: 200,  type: 'dist'  },
  { id: '0-400',  distTarget: 400,  type: 'dist'  },
];

function startPerf() {
  if (!App.gpsOk) { showToast('GPS belum aktif', 'error'); return; }
  App.perfActive = true;
  App.perfStartTime = null;
  App.perfStartSpeed = App.currentSpeed;
  App.perfDistance = 0;
  App.perfLastPos = App.lastPos ? { ...App.lastPos } : null;
  App.perfLaunchDetected = false;
  App.perfReactionStart = now();
  App.perfResults = {};
  App.perfTimers = {};
  App.perfSpeedHistory = [];
  App.perfTimeHistory = [];
  App.perfAccelHistory = [];
  App.perfDistHistory = [];
  App.perfMaxAccel = 0;
  App.perfMaxDecel = 0;
  App.perfTopSpeed = 0;
  App.perf60Ready = false;
  App.perf60StartTime = null;
  App.perf100Ready = false;
  App.perf100StartTime = null;
  App.perf100StartPos = null;

  // Reset UI
  PERF_TARGETS.forEach(t => {
    const el = document.getElementById(`perf-${t.id}-time`);
    const bar = document.getElementById(`perf-${t.id}-bar`);
    if (el) { el.textContent = '—'; el.className = 'perf-time'; }
    if (bar) bar.style.width = '0%';
    const card = document.getElementById(`perf-${t.id}`);
    if (card) card.classList.remove('completed');
  });
  document.getElementById('perf-topspeed').textContent = '0';
  document.getElementById('perf-avgspeed').textContent = '0';
  document.getElementById('perf-bestaccel').textContent = '0.0';
  document.getElementById('perf-bestdecel').textContent = '0.0';
  document.getElementById('perf-reaction').textContent = '—';
  document.getElementById('perf-gforce').textContent = '0.00';

  // Charts
  clearCharts();

  // Launch control sequence
  startLaunchControl();

  document.getElementById('btn-perf-start').classList.add('hidden');
  document.getElementById('btn-perf-stop').classList.remove('hidden');
  document.getElementById('perf-status-badge').textContent = 'Aktif';
  document.getElementById('perf-status-badge').className = 'badge badge-red';
}

function stopPerf() {
  App.perfActive = false;
  clearLaunchControl();
  document.getElementById('btn-perf-start').classList.remove('hidden');
  document.getElementById('btn-perf-stop').classList.add('hidden');
  document.getElementById('perf-status-badge').textContent = 'Selesai';
  document.getElementById('perf-status-badge').className = 'badge badge-blue';
  showToast('Test dihentikan', '');
}

function startLaunchControl() {
  // Reset lights
  for (let i = 1; i <= 5; i++) {
    const l = document.getElementById(`lc-light-${i}`);
    if (l) { l.className = 'lc-light lc-red'; }
  }
  document.getElementById('lc-label').textContent = 'Siap…';
  document.getElementById('reaction-badge').classList.add('hidden');
  App.lcActive = true;
  App.lcLights = [false,false,false,false,false];
  let idx = 0;
  App.lcTimer = setInterval(() => {
    if (idx < 5) {
      App.lcLights[idx] = true;
      const l = document.getElementById(`lc-light-${idx+1}`);
      if (l) l.classList.add('on-red');
      idx++;
      if (idx === 5) {
        clearInterval(App.lcTimer);
        // Random delay 0.5–2s before go
        const delay = 500 + Math.random() * 1500;
        App.lcTimer = setTimeout(() => {
          for (let i = 1; i <= 5; i++) {
            const li = document.getElementById(`lc-light-${i}`);
            if (li) { li.className = 'lc-light lc-red on-green'; }
          }
          document.getElementById('lc-label').textContent = 'GO!';
          App.perfReactionStart = now();
          // Auto-detect launch from speed increase
        }, delay);
      }
    }
  }, 600);
}

function clearLaunchControl() {
  if (App.lcTimer) { clearInterval(App.lcTimer); clearTimeout(App.lcTimer); App.lcTimer = null; }
  App.lcActive = false;
}

function updatePerf(lat, lon, spd, t) {
  const kmh = kmhFromMs(spd);

  // Detect launch (speed > 5 km/h for first time)
  if (!App.perfLaunchDetected && kmh > 5) {
    App.perfLaunchDetected = true;
    App.perfStartTime = now();
    const rt = App.perfReactionStart ? Math.round(App.perfStartTime - App.perfReactionStart) : null;
    if (rt && rt > 0 && rt < 5000) {
      document.getElementById('perf-reaction').textContent = rt;
      document.getElementById('reaction-badge').textContent = `RT: ${rt}ms`;
      document.getElementById('reaction-badge').classList.remove('hidden');
      App.perfResults.reaction = rt;
    }
  }

  if (!App.perfLaunchDetected) return;

  const elapsed = (now() - App.perfStartTime) / 1000;

  // Distance from GPS
  if (App.perfLastPos) {
    App.perfDistance += haversine(App.perfLastPos.lat, App.perfLastPos.lon, lat, lon);
  }
  App.perfLastPos = { lat, lon };

  // Top speed
  if (spd > App.perfTopSpeed) App.perfTopSpeed = spd;
  document.getElementById('perf-topspeed').textContent = Math.round(displaySpeed(App.perfTopSpeed));
  document.getElementById('perf-topspeed-unit').textContent = speedUnit();

  // Acceleration
  const accel = App.accel;
  if (accel > App.perfMaxAccel) App.perfMaxAccel = accel;
  if (accel < -0.1 && Math.abs(accel) > App.perfMaxDecel) App.perfMaxDecel = Math.abs(accel);
  document.getElementById('perf-bestaccel').textContent = fmt(App.perfMaxAccel, 1);
  document.getElementById('perf-bestdecel').textContent = fmt(App.perfMaxDecel, 1);
  document.getElementById('perf-gforce').textContent = fmt(Math.max(App.perfMaxAccel, App.perfMaxDecel) / 9.81, 2);

  // Speed history for charts
  App.perfSpeedHistory.push(displaySpeed(spd));
  App.perfTimeHistory.push(parseFloat(elapsed.toFixed(1)));
  App.perfAccelHistory.push(parseFloat(fmt(accel, 2)));
  App.perfDistHistory.push(parseFloat((App.perfDistance).toFixed(1)));
  updateCharts();

  // Avg speed
  const speedArr = App.perfSpeedHistory;
  const avg = speedArr.length ? speedArr.reduce((a,b)=>a+b,0)/speedArr.length : 0;
  document.getElementById('perf-avgspeed').textContent = Math.round(avg);
  document.getElementById('perf-avgspeed-unit').textContent = speedUnit();

  // 0→X km/h tests
  const accelTargets = [
    { id: '0-30',  target: 30  },
    { id: '0-40',  target: 40  },
    { id: '0-60',  target: 60  },
    { id: '0-80',  target: 80  },
    { id: '0-100', target: 100 },
  ];
  accelTargets.forEach(({ id, target }) => {
    if (!App.perfResults[id] && kmh >= target) {
      App.perfResults[id] = now() - App.perfStartTime;
      markPerfDone(id, App.perfResults[id], target/100);
    } else if (!App.perfResults[id]) {
      // live timer
      const el = document.getElementById(`perf-${id}-time`);
      if (el) el.textContent = elapsed.toFixed(2) + 's';
      const bar = document.getElementById(`perf-${id}-bar`);
      if (bar) bar.style.width = Math.min(kmh/target*100,99) + '%';
    }
  });

  // 60→100 km/h
  if (!App.perf60Ready && kmh >= 60) {
    App.perf60Ready = true;
    App.perf60StartTime = now();
  }
  if (App.perf60Ready && !App.perfResults['60-100'] && kmh >= 100) {
    App.perfResults['60-100'] = now() - App.perf60StartTime;
    markPerfDone('60-100', App.perfResults['60-100'], 1.0);
  } else if (App.perf60Ready && !App.perfResults['60-100']) {
    const el = document.getElementById('perf-60-100-time');
    if (el) el.textContent = ((now() - App.perf60StartTime)/1000).toFixed(2) + 's';
    const bar = document.getElementById('perf-60-100-bar');
    if (bar) bar.style.width = Math.min((kmh-60)/40*100, 99) + '%';
  }

  // 100→0 km/h
  if (!App.perf100Ready && kmh >= 100) {
    App.perf100Ready = true;
    App.perf100StartTime = now();
    App.perf100StartPos = { lat, lon };
  }
  if (App.perf100Ready && !App.perfResults['100-0'] && kmh <= 2) {
    App.perfResults['100-0'] = now() - App.perf100StartTime;
    markPerfDone('100-0', App.perfResults['100-0'], 1.0);
  } else if (App.perf100Ready && !App.perfResults['100-0']) {
    const el = document.getElementById('perf-100-0-time');
    if (el) el.textContent = ((now() - App.perf100StartTime)/1000).toFixed(2) + 's';
    const bar = document.getElementById('perf-100-0-bar');
    if (bar) bar.style.width = Math.min((100-kmh)/100*100, 99) + '%';
  }

  // 0→200m
  if (!App.perfResults['0-200'] && App.perfDistance >= 200) {
    App.perfResults['0-200'] = now() - App.perfStartTime;
    markPerfDone('0-200', App.perfResults['0-200'], 1.0);
  } else if (!App.perfResults['0-200']) {
    const el = document.getElementById('perf-0-200-time');
    if (el) el.textContent = elapsed.toFixed(2) + 's';
    const bar = document.getElementById('perf-0-200-bar');
    if (bar) bar.style.width = Math.min(App.perfDistance/200*100, 99) + '%';
  }

  // 0→400m
  if (!App.perfResults['0-400'] && App.perfDistance >= 400) {
    App.perfResults['0-400'] = now() - App.perfStartTime;
    markPerfDone('0-400', App.perfResults['0-400'], 1.0);
    // Auto-stop after 400m achieved
    setTimeout(stopPerf, 1500);
  } else if (!App.perfResults['0-400']) {
    const el = document.getElementById('perf-0-400-time');
    if (el) el.textContent = elapsed.toFixed(2) + 's';
    const bar = document.getElementById('perf-0-400-bar');
    if (bar) bar.style.width = Math.min(App.perfDistance/400*100, 99) + '%';
  }
}

function markPerfDone(id, ms, maxPct) {
  const el = document.getElementById(`perf-${id}-time`);
  const bar = document.getElementById(`perf-${id}-bar`);
  const card = document.getElementById(`perf-${id}`);
  const timeStr = fmtTime(ms);
  if (el) { el.textContent = timeStr; el.className = 'perf-time done'; }
  if (bar) bar.style.width = '100%';
  if (card) card.classList.add('completed');
  playBeep();
  vibrateFinish();
  showToast(`${id}: ${timeStr}`, 'success');
}

/* ═══════════════ CHARTS ═══════════════ */
function initCharts() {
  const commonOptions = {
    responsive: true, animation: false,
    plugins: { legend: { display: false } },
    scales: {
      x: { grid: { color: '#F3F4F6' }, ticks: { color: '#9CA3AF', font: { size: 10 }, maxTicksLimit: 6 } },
      y: { grid: { color: '#F3F4F6' }, ticks: { color: '#9CA3AF', font: { size: 10 } } }
    }
  };

  App.chartSpeed = new Chart(document.getElementById('chart-speed').getContext('2d'), {
    type: 'line',
    data: { labels: [], datasets: [{ data: [], borderColor: '#3B82F6', backgroundColor: 'rgba(59,130,246,0.08)', fill: true, tension: 0.4, borderWidth: 2, pointRadius: 0 }] },
    options: { ...commonOptions, scales: { ...commonOptions.scales, y: { ...commonOptions.scales.y, title: { display: true, text: speedUnit(), color: '#9CA3AF', font: { size: 10 } } } } }
  });

  App.chartAccel = new Chart(document.getElementById('chart-accel').getContext('2d'), {
    type: 'line',
    data: { labels: [], datasets: [{ data: [], borderColor: '#F59E0B', backgroundColor: 'rgba(245,158,11,0.08)', fill: true, tension: 0.4, borderWidth: 2, pointRadius: 0 }] },
    options: { ...commonOptions, scales: { ...commonOptions.scales, y: { ...commonOptions.scales.y, title: { display: true, text: 'm/s²', color: '#9CA3AF', font: { size: 10 } } } } }
  });

  App.chartDist = new Chart(document.getElementById('chart-dist').getContext('2d'), {
    type: 'line',
    data: { labels: [], datasets: [{ data: [], borderColor: '#22C55E', backgroundColor: 'rgba(34,197,94,0.08)', fill: true, tension: 0.4, borderWidth: 2, pointRadius: 0 }] },
    options: { ...commonOptions, scales: { ...commonOptions.scales, y: { ...commonOptions.scales.y, title: { display: true, text: 'm', color: '#9CA3AF', font: { size: 10 } } } } }
  });
}

function clearCharts() {
  [App.chartSpeed, App.chartAccel, App.chartDist].forEach(c => {
    if (!c) return;
    c.data.labels = [];
    c.data.datasets[0].data = [];
    c.update();
  });
}

let chartUpdateCounter = 0;
function updateCharts() {
  chartUpdateCounter++;
  if (chartUpdateCounter % 3 !== 0) return; // Update every 3rd GPS tick to reduce overhead
  const labels = App.perfTimeHistory;
  if (App.chartSpeed) {
    App.chartSpeed.data.labels = labels;
    App.chartSpeed.data.datasets[0].data = App.perfSpeedHistory;
    App.chartSpeed.update('none');
  }
  if (App.chartAccel) {
    App.chartAccel.data.labels = labels;
    App.chartAccel.data.datasets[0].data = App.perfAccelHistory;
    App.chartAccel.update('none');
  }
  if (App.chartDist) {
    App.chartDist.data.labels = labels;
    App.chartDist.data.datasets[0].data = App.perfDistHistory;
    App.chartDist.update('none');
  }
}

/* ═══════════════ AUDIO & VIBRATION ═══════════════ */
let audioCtx = null;
function getAudioCtx() {
  if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  return audioCtx;
}

function playBeep() {
  try {
    const ctx = getAudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain); gain.connect(ctx.destination);
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.setValueAtTime(1100, ctx.currentTime + 0.1);
    gain.gain.setValueAtTime(0.3, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.3);
    osc.start(ctx.currentTime);
    osc.stop(ctx.currentTime + 0.3);
  } catch(e) { /* silent */ }
}

function vibrateFinish() {
  if (navigator.vibrate) navigator.vibrate([100, 50, 200]);
}

/* ═══════════════ HISTORY ═══════════════ */
function saveResult() {
  if (!App.perfLaunchDetected && Object.keys(App.perfResults).length === 0) {
    showToast('Tidak ada data untuk disimpan', 'error'); return;
  }
  const now = new Date();
  const entry = {
    id: Date.now(),
    date: now.toLocaleDateString('id-ID'),
    time: now.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }),
    topSpeed: Math.round(displaySpeed(App.perfTopSpeed)),
    topSpeedUnit: speedUnit(),
    avg: Math.round(App.perfSpeedHistory.length ? App.perfSpeedHistory.reduce((a,b)=>a+b,0)/App.perfSpeedHistory.length : 0),
    unit: speedUnit(),
    results: { ...App.perfResults },
    distance: fmt(App.perfDistance, 1),
    maxAccel: fmt(App.perfMaxAccel, 2),
    maxDecel: fmt(App.perfMaxDecel, 2),
    maxGforce: fmt(Math.max(App.perfMaxAccel, App.perfMaxDecel)/9.81, 3),
  };
  App.history.unshift(entry);
  localStorage.setItem('mrb_history', JSON.stringify(App.history));
  renderHistory();
  showToast('Hasil disimpan!', 'success');
}

function renderHistory() {
  const list = document.getElementById('history-list');
  const empty = document.getElementById('history-empty');
  if (!App.history.length) {
    empty.classList.remove('hidden');
    list.innerHTML = '';
    return;
  }
  empty.classList.add('hidden');
  list.innerHTML = App.history.map((h, i) => `
    <div class="history-card">
      <div class="history-card-header">
        <div>
          <div class="history-card-date">${h.date}</div>
          <div class="history-card-time">${h.time}</div>
        </div>
        <div style="text-align:right">
          <div class="stat-label">Top Speed</div>
          <div class="stat-value" style="font-size:20px">${h.topSpeed}</div>
          <div class="stat-unit">${h.topSpeedUnit || h.unit}</div>
        </div>
      </div>
      <div class="history-card-stats">
        <div class="history-stat"><span class="history-stat-label">0-60</span><span class="history-stat-value">${h.results['0-60'] ? fmtTime(h.results['0-60']) : '—'}</span></div>
        <div class="history-stat"><span class="history-stat-label">0-100</span><span class="history-stat-value">${h.results['0-100'] ? fmtTime(h.results['0-100']) : '—'}</span></div>
        <div class="history-stat"><span class="history-stat-label">400m</span><span class="history-stat-value">${h.results['0-400'] ? fmtTime(h.results['0-400']) : '—'}</span></div>
        <div class="history-stat"><span class="history-stat-label">Avg</span><span class="history-stat-value">${h.avg} <span class="history-stat-unit">${h.unit}</span></span></div>
        <div class="history-stat"><span class="history-stat-label">Jarak</span><span class="history-stat-value">${h.distance}m</span></div>
        <div class="history-stat"><span class="history-stat-label">G-Max</span><span class="history-stat-value">${h.maxGforce}g</span></div>
      </div>
      <div class="history-card-actions">
        <button class="btn-view" onclick="viewHistory(${i})">Lihat Detail</button>
        <button class="btn-exp" onclick="exportHistoryItem(${i})">Export JSON</button>
        <button class="btn-del" onclick="deleteHistory(${i})">Hapus</button>
      </div>
    </div>
  `).join('');
}

function viewHistory(i) {
  const h = App.history[i];
  App.selectedHistory = h;
  document.getElementById('modal-title').textContent = `Test — ${h.date} ${h.time}`;
  const results = h.results || {};
  const items = [
    { label: 'Top Speed', value: h.topSpeed, unit: h.topSpeedUnit || h.unit },
    { label: 'Avg Speed', value: h.avg, unit: h.unit },
    { label: '0 → 30', value: results['0-30'] ? fmtTime(results['0-30']) : '—', unit: '' },
    { label: '0 → 40', value: results['0-40'] ? fmtTime(results['0-40']) : '—', unit: '' },
    { label: '0 → 60', value: results['0-60'] ? fmtTime(results['0-60']) : '—', unit: '' },
    { label: '0 → 80', value: results['0-80'] ? fmtTime(results['0-80']) : '—', unit: '' },
    { label: '0 → 100', value: results['0-100'] ? fmtTime(results['0-100']) : '—', unit: '' },
    { label: '60 → 100', value: results['60-100'] ? fmtTime(results['60-100']) : '—', unit: '' },
    { label: '100 → 0', value: results['100-0'] ? fmtTime(results['100-0']) : '—', unit: '' },
    { label: '0 → 200m', value: results['0-200'] ? fmtTime(results['0-200']) : '—', unit: '' },
    { label: '0 → 400m', value: results['0-400'] ? fmtTime(results['0-400']) : '—', unit: '' },
    { label: 'Reaction', value: results.reaction ? `${results.reaction}ms` : '—', unit: '' },
    { label: 'Best Accel', value: h.maxAccel, unit: 'm/s²' },
    { label: 'Best Decel', value: h.maxDecel, unit: 'm/s²' },
    { label: 'G-Force Max', value: h.maxGforce, unit: 'g' },
    { label: 'Jarak', value: h.distance, unit: 'm' },
  ];
  document.getElementById('modal-body').innerHTML = `
    <div class="modal-detail-grid">
      ${items.map(it => `
        <div class="modal-detail-item">
          <span class="modal-detail-label">${it.label}</span>
          <span class="modal-detail-value">${it.value}</span>
          ${it.unit ? `<span class="modal-detail-unit">${it.unit}</span>` : ''}
        </div>
      `).join('')}
    </div>
  `;
  document.getElementById('detail-modal').classList.remove('hidden');
}

function deleteHistory(i) {
  if (!confirm('Hapus riwayat ini?')) return;
  App.history.splice(i, 1);
  localStorage.setItem('mrb_history', JSON.stringify(App.history));
  renderHistory();
  showToast('Dihapus', '');
}

function exportHistoryItem(i) {
  const h = App.history[i];
  downloadJSON(h, `mrb-result-${h.id}.json`);
  showToast('File diunduh', 'success');
}

function downloadJSON(data, filename) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
}

function exportBackup() {
  const backup = { version: '1.0.0', exported: new Date().toISOString(), history: App.history, settings: { unit: App.unit } };
  downloadJSON(backup, `mrb-backup-${Date.now()}.json`);
  showToast('Backup diunduh', 'success');
}

function importJSON(file) {
  const reader = new FileReader();
  reader.onload = (e) => {
    try {
      const data = JSON.parse(e.target.result);
      if (data.history && Array.isArray(data.history)) {
        App.history = [...data.history, ...App.history];
        localStorage.setItem('mrb_history', JSON.stringify(App.history));
        renderHistory();
        showToast(`${data.history.length} item diimport`, 'success');
      } else if (data.id) {
        // Single result
        App.history.unshift(data);
        localStorage.setItem('mrb_history', JSON.stringify(App.history));
        renderHistory();
        showToast('1 item diimport', 'success');
      } else {
        showToast('Format tidak dikenal', 'error');
      }
    } catch(ex) {
      showToast('File tidak valid', 'error');
    }
  };
  reader.readAsText(file);
}

/* ═══════════════ EXPORT PNG ═══════════════ */
function exportResultPNG() {
  const canvas = document.createElement('canvas');
  canvas.width = 800; canvas.height = 600;
  const ctx = canvas.getContext('2d');

  // Background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, 800, 600);

  // Header gradient
  const grad = ctx.createLinearGradient(0,0,800,0);
  grad.addColorStop(0, '#3B82F6');
  grad.addColorStop(1, '#1D4ED8');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.roundRect ? ctx.roundRect(0, 0, 800, 120, [0, 0, 24, 24]) : ctx.rect(0, 0, 800, 120);
  ctx.fill();

  // Title
  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 28px Inter, sans-serif';
  ctx.fillText('MALZZ RACE BOX', 40, 52);
  ctx.font = '16px Inter, sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,0.7)';
  ctx.fillText('GPS Performance Tracker', 40, 78);
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  ctx.font = '14px Inter, sans-serif';
  ctx.fillText(new Date().toLocaleString('id-ID'), 40, 104);

  // Top Speed big
  ctx.fillStyle = '#111827';
  ctx.font = 'bold 72px Inter, sans-serif';
  ctx.fillText(Math.round(displaySpeed(App.perfTopSpeed)), 560, 240);
  ctx.font = '18px Inter, sans-serif';
  ctx.fillStyle = '#6B7280';
  ctx.fillText(speedUnit(), 680, 250);

  ctx.fillStyle = '#9CA3AF';
  ctx.font = '13px Inter, sans-serif';
  ctx.fillText('TOP SPEED', 560, 280);

  // Results grid
  const items = [
    ['0 → 60 km/h', App.perfResults['0-60'] ? fmtTime(App.perfResults['0-60']) : '—'],
    ['0 → 100 km/h', App.perfResults['0-100'] ? fmtTime(App.perfResults['0-100']) : '—'],
    ['0 → 400m', App.perfResults['0-400'] ? fmtTime(App.perfResults['0-400']) : '—'],
    ['60 → 100 km/h', App.perfResults['60-100'] ? fmtTime(App.perfResults['60-100']) : '—'],
    ['100 → 0 km/h', App.perfResults['100-0'] ? fmtTime(App.perfResults['100-0']) : '—'],
    ['G-Force Max', fmt(Math.max(App.perfMaxAccel, App.perfMaxDecel)/9.81, 2) + 'g'],
  ];

  items.forEach(([label, value], idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const x = 40 + col * 260;
    const y = 170 + row * 90;

    ctx.fillStyle = '#F9FAFB';
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, 230, 72, 12);
    else ctx.rect(x, y, 230, 72);
    ctx.fill();

    ctx.fillStyle = '#9CA3AF';
    ctx.font = '11px Inter, sans-serif';
    ctx.fillText(label, x + 14, y + 22);
    ctx.fillStyle = '#3B82F6';
    ctx.font = 'bold 26px Inter, sans-serif';
    ctx.fillText(value, x + 14, y + 54);
  });

  // Footer
  ctx.fillStyle = '#E5E7EB';
  ctx.fillRect(0, 565, 800, 1);
  ctx.fillStyle = '#9CA3AF';
  ctx.font = '12px Inter, sans-serif';
  ctx.fillText('© 2026 Malzz Race Box — malzz.app', 40, 590);

  // Download
  canvas.toBlob(blob => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `mrb-result-${Date.now()}.png`; a.click();
    URL.revokeObjectURL(url);
  });
  showToast('PNG diunduh', 'success');
}

function shareResult() {
  const text = `🏍️ Malzz Race Box Result\n` +
    `Top Speed: ${Math.round(displaySpeed(App.perfTopSpeed))} ${speedUnit()}\n` +
    (App.perfResults['0-60'] ? `0-60: ${fmtTime(App.perfResults['0-60'])}\n` : '') +
    (App.perfResults['0-100'] ? `0-100: ${fmtTime(App.perfResults['0-100'])}\n` : '') +
    (App.perfResults['0-400'] ? `0-400m: ${fmtTime(App.perfResults['0-400'])}\n` : '') +
    `\n#MalzzRaceBox #GPSTracker`;

  if (navigator.share) {
    navigator.share({ title: 'Malzz Race Box', text }).catch(() => {});
  } else {
    navigator.clipboard?.writeText(text).then(() => showToast('Disalin ke clipboard', 'success'));
  }
}

/* ═══════════════ NAVIGATION ═══════════════ */
function initNav() {
  document.querySelectorAll('.nav-item').forEach(btn => {
    btn.addEventListener('click', () => {
      const page = btn.dataset.page;
      navigateTo(page);
    });
  });
}

function navigateTo(page) {
  document.querySelectorAll('.nav-item').forEach(b => b.classList.toggle('active', b.dataset.page === page));
  document.querySelectorAll('.page').forEach(p => p.classList.toggle('active', p.id === `page-${page}`));

  // Init map on first visit
  if (page === 'track' && !App.trackMap) {
    setTimeout(initTrackMap, 100);
  }
  // Update unit labels
  if (page === 'track') updateTrackUI();
}

/* ═══════════════ SETTINGS ═══════════════ */
function initSettings() {
  document.getElementById('unit-kmh').addEventListener('click', () => setUnit('kmh'));
  document.getElementById('unit-mph').addEventListener('click', () => setUnit('mph'));

  document.getElementById('btn-clear-history').addEventListener('click', () => {
    if (!confirm('Hapus semua history?')) return;
    App.history = [];
    localStorage.setItem('mrb_history', '[]');
    renderHistory();
    showToast('History dihapus', 'success');
  });

  document.getElementById('btn-reset-all').addEventListener('click', () => {
    if (!confirm('Reset SEMUA data aplikasi? Tindakan ini tidak bisa dibatalkan.')) return;
    localStorage.clear();
    App.history = [];
    App.topSpeed = 0;
    App.speedSamples = [];
    renderHistory();
    showToast('Semua data direset', '');
  });

  document.getElementById('btn-export-backup').addEventListener('click', exportBackup);
}

function setUnit(unit) {
  App.unit = unit;
  saveSettings();
  document.getElementById('unit-kmh').classList.toggle('active', unit === 'kmh');
  document.getElementById('unit-mph').classList.toggle('active', unit === 'mph');
  showToast(`Satuan: ${unit.toUpperCase()}`, '');
}

/* ═══════════════ PWA INSTALL ═══════════════ */
function initPWA() {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    App.installPrompt = e;
    document.getElementById('install-banner').classList.remove('hidden');
  });

  document.getElementById('btn-install').addEventListener('click', async () => {
    if (!App.installPrompt) return;
    App.installPrompt.prompt();
    const result = await App.installPrompt.userChoice;
    if (result.outcome === 'accepted') showToast('App dipasang!', 'success');
    App.installPrompt = null;
    document.getElementById('install-banner').classList.add('hidden');
  });

  document.getElementById('btn-install-close').addEventListener('click', () => {
    document.getElementById('install-banner').classList.add('hidden');
  });

  // Register Service Worker
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/service-worker.js').catch(err => console.warn('SW:', err));
  }
}

/* ═══════════════ MODAL ═══════════════ */
function initModal() {
  document.getElementById('btn-modal-close').addEventListener('click', closeModal);
  document.getElementById('btn-modal-close-2').addEventListener('click', closeModal);
  document.getElementById('detail-modal').addEventListener('click', (e) => {
    if (e.target === document.getElementById('detail-modal')) closeModal();
  });
  document.getElementById('btn-modal-export-json').addEventListener('click', () => {
    if (App.selectedHistory) {
      downloadJSON(App.selectedHistory, `mrb-result-${App.selectedHistory.id}.json`);
      showToast('JSON diunduh', 'success');
    }
  });
}

function closeModal() {
  document.getElementById('detail-modal').classList.add('hidden');
}

/* ═══════════════ SPLASH ═══════════════ */
function hideSplash() {
  const splash = document.getElementById('splash-screen');
  splash.classList.add('fade-out');
  setTimeout(() => { splash.style.display = 'none'; }, 500);
}

function showGpsPopup() {
  document.getElementById('gps-popup').classList.remove('hidden');
}

/* ═══════════════ GLOBAL HELPERS (called from HTML) ═══════════════ */
window.viewHistory = viewHistory;
window.deleteHistory = deleteHistory;
window.exportHistoryItem = exportHistoryItem;

/* ═══════════════ MAIN INIT ═══════════════ */
document.addEventListener('DOMContentLoaded', () => {
  loadSettings();
  startClock();
  initCharts();
  initNav();
  initModal();
  initSettings();
  initPWA();

  // Apply saved unit
  document.getElementById('unit-kmh').classList.toggle('active', App.unit === 'kmh');
  document.getElementById('unit-mph').classList.toggle('active', App.unit === 'mph');

  // Render history
  renderHistory();

  // Splash → GPS popup → app
  setTimeout(() => {
    hideSplash();
    setTimeout(() => {
      document.getElementById('app').classList.remove('hidden');
      showGpsPopup();
    }, 300);
  }, 2200);

  // GPS permission buttons
  document.getElementById('btn-allow-gps').addEventListener('click', () => {
    document.getElementById('gps-popup').classList.add('hidden');
    navigator.geolocation.getCurrentPosition(
      () => {
        initGPS();
        initSensor();
        showToast('GPS aktif!', 'success');
      },
      () => {
        document.getElementById('gps-denied').classList.remove('hidden');
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  });

  document.getElementById('btn-deny-gps').addEventListener('click', () => {
    document.getElementById('gps-popup').classList.add('hidden');
    // Still try GPS silently
    initGPS();
    initSensor();
  });

  // Track controls
  document.getElementById('btn-track-start').addEventListener('click', startTrack);
  document.getElementById('btn-track-stop').addEventListener('click', stopTrack);
  document.getElementById('btn-track-reset').addEventListener('click', resetTrack);
  document.getElementById('btn-center-map').addEventListener('click', () => {
    if (App.lastPos && App.trackMap) App.trackMap.setView([App.lastPos.lat, App.lastPos.lon], 17);
  });
  document.getElementById('btn-auto-follow').addEventListener('click', function() {
    App.trackAutoFollow = !App.trackAutoFollow;
    this.classList.toggle('active', App.trackAutoFollow);
    showToast(App.trackAutoFollow ? 'Auto-follow aktif' : 'Auto-follow nonaktif', '');
  });

  // Performance controls
  document.getElementById('btn-perf-start').addEventListener('click', startPerf);
  document.getElementById('btn-perf-stop').addEventListener('click', stopPerf);
  document.getElementById('btn-perf-export-png').addEventListener('click', exportResultPNG);
  document.getElementById('btn-perf-share').addEventListener('click', shareResult);
  document.getElementById('btn-perf-save').addEventListener('click', saveResult);

  // Import
  document.getElementById('btn-import-json').addEventListener('click', () => {
    document.getElementById('import-file-input').click();
  });
  document.getElementById('import-file-input').addEventListener('change', (e) => {
    if (e.target.files[0]) importJSON(e.target.files[0]);
    e.target.value = '';
  });

  // Also add GPS update for current marker on track map
  document.getElementById('page-track').addEventListener('click', () => {
    if (App.trackMap) setTimeout(() => App.trackMap.invalidateSize(), 100);
  });
});
