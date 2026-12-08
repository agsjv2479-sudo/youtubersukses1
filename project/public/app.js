import { getDemoState, formatCompact, formatCurrency, countryLabel } from './demo-data.js';
import { renderSparkline, renderPerformanceChart } from './charts.js';

const OFFLINE_PASS_HASH = '7b64e17390dd5c55d8400906619da7485f7666cc7426a58cd1eeb8eaeba1b788';
const PREVIEW_AUTH_KEY = 'lndk99_preview_auth';

const TRAFFIC_LABELS = {
  BROWSE: 'Fitur Jelajah (Beranda)',
  SUGGESTED: 'Video Rekomendasi',
  YT_SEARCH: 'Penelusuran YouTube',
  SHORTS: 'Feed YouTube Shorts',
  EXT_URL: 'Sumber Eksternal',
  SUBSCRIBER: 'Halaman Subscriber',
  PLAYLIST: 'Playlist',
  NO_LINK_OTHER: 'Lainnya / Langsung',
};

const PRIVACY_LABELS = {
  public: 'Publik',
  unlisted: 'Tidak Publik',
  private: 'Pribadi',
};

const state = {
  view: 'dashboard',
  health: null,
  demoMode: true,
  channels: [],
  schedules: [],
  dashboard: null,
  selectedChannelFilter: 'all',
  daysFilter: 30,
  searchQuery: '',
  currency: 'IDR',
  usdToIdrRate: 16200,
  targetAccountSlots: 10,
  language: 'id',
  telegramEnabled: false,
  telegramAutoEvents: true,
  telegramNotifyUpload: true,
  telegramChatId: '',
  hasTelegramToken: false,
  lastTelegramReportAt: null,
  selectedFile: null,
  selectedVideoObjectUrl: '',
  selectedVideoMeta: null,
  uploadFormat: 'long',
  queueFilter: 'all',
  activeScheduleId: null,
  activeManageChannelId: null,
  comments: [],
  commentsFilter: 'all',
  commentsChannelFilter: 'all',
  spamKeywords: ['slot', 'gacor', 'judi', 'pinjol', 't.me/', 'wa.me/'],
  oauthProjects: [],
  oauthRotationMode: 'least_loaded',
  recommendedNextProjectId: null,
  connectTargetChannelTitle: '',
  connectPreselectedProjectId: 'auto',
  channelVideosState: {
    channelId: null,
    videos: [],
    totalCount: 0,
    nextPageToken: '',
    search: '',
    privacyFilter: 'all',
    loading: false,
  },
};

function $(id) {
  return document.getElementById(id);
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function toast(msg, type = 'info') {
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = msg;
  $('toast-container').appendChild(el);
  setTimeout(() => el.remove(), 4200);
}

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function api(path, options = {}) {
  const res = await fetch(path, {
    credentials: 'same-origin',
    ...options,
    headers: {
      ...(options.body &&
      !(options.body instanceof ArrayBuffer) &&
      !(options.body instanceof Blob) &&
      !(options.body instanceof FormData)
        ? { 'Content-Type': 'application/json' }
        : {}),
      ...(options.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({ ok: false, error: 'Respons JSON tidak valid' }));
  if (!res.ok || data.ok === false) {
    const err = new Error(data.error || `Permintaan gagal (${res.status})`);
    err.code = data.code;
    err.status = res.status;
    throw err;
  }
  return data;
}

function showAuthGate() {
  $('auth-gate').classList.remove('hidden');
  $('app-shell').classList.add('hidden');
  setTimeout(() => $('login-password')?.focus(), 50);
}

function showAppShell() {
  $('auth-gate').classList.add('hidden');
  $('app-shell').classList.remove('hidden');
}

function computeDemoDashboard(channels, channelFilter = 'all', days = 30) {
  const list = channelFilter && channelFilter !== 'all'
    ? channels.filter((c) => c.id === channelFilter)
    : channels;

  let totalSubscribers = 0;
  let combinedViews = 0;
  let watchHours = 0;
  let estimatedRevenue = 0;
  let prevViews = 0;
  let prevWatch = 0;
  let prevRev = 0;
  let prevSubs = 0;
  let periodSubs = 0;

  const dailyMap = new Map();
  const countryMap = new Map();
  const trafficMap = new Map();
  const recentVideos = [];

  for (const ch of list) {
    totalSubscribers += Number(ch.statistics?.subscriberCount || 0);
    const a = ch.analytics || {};
    const pt = a.periodTotals || {};
    const pp = a.previousPeriod || {};
    combinedViews += Number(pt.views || 0);
    watchHours += Number(pt.watchHours || 0);
    estimatedRevenue += Number(pt.revenue || 0);
    periodSubs += Number(pt.netSubs || 0);

    prevViews += Number(pp.views || 0);
    prevWatch += Number(pp.watchHours || 0);
    prevRev += Number(pp.revenue || 0);
    prevSubs += Number(pp.netSubs || 0);

    for (const d of (a.daily || []).slice(-days)) {
      const cur = dailyMap.get(d.date) || { date: d.date, views: 0, watchHours: 0, netSubs: 0, revenue: 0 };
      cur.views += d.views;
      cur.watchHours += d.watchHours;
      cur.netSubs += d.netSubs;
      cur.revenue += d.revenue;
      dailyMap.set(d.date, cur);
    }

    for (const c of a.countries || []) {
      const cur = countryMap.get(c.code) || { code: c.code, views: 0, watchHours: 0, subsGained: 0, revenue: 0 };
      cur.views += c.views;
      cur.watchHours += c.watchHours;
      cur.subsGained += c.subsGained;
      cur.revenue += c.revenue;
      countryMap.set(c.code, cur);
    }

    for (const t of a.trafficSources || []) {
      const cur = trafficMap.get(t.source) || { source: t.source, views: 0, watchHours: 0 };
      cur.views += t.views;
      cur.watchHours += t.watchHours;
      trafficMap.set(t.source, cur);
    }

    for (const v of ch.recentVideos || []) {
      recentVideos.push({
        ...v,
        channelId: ch.id,
        channelTitle: ch.title,
        channelThumbnail: ch.thumbnail,
      });
    }
  }

  const daily = [...dailyMap.values()].sort((a, b) => a.date.localeCompare(b.date));
  const countries = [...countryMap.values()]
    .sort((a, b) => b.views - a.views)
    .map((c) => ({
      ...c,
      sharePercent: combinedViews > 0 ? Number(((c.views / combinedViews) * 100).toFixed(1)) : 0,
    }));
  const trafficSources = [...trafficMap.values()].sort((a, b) => b.views - a.views);
  const delta = (cur, prev) => (prev ? Number((((cur - prev) / Math.abs(prev)) * 100).toFixed(2)) : 0);

  return {
    summary: {
      totalSubscribers,
      combinedViews,
      watchHours,
      estimatedRevenue,
      deltas: {
        subscribers: delta(periodSubs, prevSubs) || -1.7,
        views: delta(combinedViews, prevViews),
        watchHours: delta(watchHours, prevWatch),
        revenue: delta(estimatedRevenue, prevRev),
      },
    },
    daily,
    countries,
    trafficSources,
    recentVideos,
  };
}

async function loadState() {
  try {
    const health = await api('/api/health');
    state.health = health;

    if (health.authRequired && !health.authenticated) {
      showAuthGate();
      return;
    }

    showAppShell();

    if (health.settings) {
      state.currency = health.settings.currency || 'IDR';
      state.usdToIdrRate = Number(health.settings.usdToIdrRate || 16200);
      state.targetAccountSlots = Number(health.settings.targetAccountSlots || 10);
      state.language = health.settings.language || 'id';
      state.telegramEnabled = Boolean(health.settings.telegramEnabled);
      state.telegramAutoEvents = health.settings.telegramAutoEvents !== false;
      state.telegramNotifyUpload = health.settings.telegramNotifyUpload !== false;
      state.telegramChatId = health.settings.telegramChatId || '';
      state.hasTelegramToken = Boolean(health.settings.hasTelegramToken);
      state.lastTelegramReportAt = health.settings.lastTelegramReportAt || null;
      if (Array.isArray(health.settings.spamKeywords)) {
        state.spamKeywords = health.settings.spamKeywords;
      }
      if (Array.isArray(health.settings.oauthProjects)) {
        state.oauthProjects = health.settings.oauthProjects;
      }
      state.oauthRotationMode = health.settings.oauthRotationMode || 'least_loaded';
      state.recommendedNextProjectId = health.settings.recommendedNextProjectId || null;
    }

    if (health.channelCount > 0) {
      state.demoMode = false;
      const [dashRes, schRes] = await Promise.all([
        api(`/api/dashboard?channelId=${encodeURIComponent(state.selectedChannelFilter)}&days=${state.daysFilter}`),
        api('/api/schedules'),
      ]);
      state.channels = dashRes.channels || [];
      state.dashboard = dashRes;
      state.schedules = schRes.schedules || [];
    } else {
      activateDemoMode();
    }
  } catch {
    state.health = {
      ok: false,
      kvBound: false,
      oauthConfigured: false,
      authRequired: true,
      authenticated: sessionStorage.getItem(PREVIEW_AUTH_KEY) === '1',
      redirectUri: `${location.origin}/api/auth/callback`,
    };
    if (!state.health.authenticated) {
      showAuthGate();
      return;
    }
    showAppShell();
    activateDemoMode();
  }

  renderAll();
}

function activateDemoMode() {
  state.demoMode = true;
  const demo = getDemoState();
  state.channels = demo.channels;
  state.schedules = demo.schedules;
  state.comments = demo.comments || [];
  state.oauthProjects = demo.oauthProjects || [];
  state.oauthRotationMode = demo.oauthRotationMode || 'least_loaded';
  state.recommendedNextProjectId = demo.recommendedNextProjectId || null;
  state.dashboard = computeDemoDashboard(state.channels, state.selectedChannelFilter, state.daysFilter);
}

async function refreshDashboardData() {
  if (state.demoMode) {
    state.dashboard = computeDemoDashboard(state.channels, state.selectedChannelFilter, state.daysFilter);
    renderAll();
    return;
  }
  const dashRes = await api(
    `/api/dashboard?channelId=${encodeURIComponent(state.selectedChannelFilter)}&days=${state.daysFilter}`
  );
  state.channels = dashRes.channels || [];
  state.dashboard = dashRes;
  renderAll();
}

function renderStatusBanner() {
  const banner = $('status-banner');
  const h = state.health || {};
  if (!state.demoMode) {
    banner.classList.add('hidden');
    return;
  }

  let msg = '';
  if (!h.ok) {
    msg = 'Mode Pratinjau / Demo aktif (Backend Cloudflare Worker belum terdeteksi di URL ini).';
  } else if (!h.kvBound || !h.oauthConfigured) {
    msg = 'Mode Demo aktif — Lengkapi Google OAuth & ACCOUNTS_KV di menu Pengaturan agar bisa menghubungkan akun YouTube asli.';
  } else {
    msg = 'Belum ada akun YouTube terhubung (menampilkan Data Demo). Klik "+ Akun Terhubung" untuk menghubungkan channel YouTube Anda!';
  }

  banner.innerHTML = `
    <span>${escapeHtml(msg)}</span>
    <div class="row-actions">
      <button class="btn btn-secondary btn-sm" id="banner-setup-btn">Panduan Setup</button>
      <button class="btn btn-primary btn-sm" id="banner-connect-btn">+ Hubungkan YouTube</button>
    </div>
  `;
  banner.classList.remove('hidden');
  banner.querySelector('#banner-setup-btn').onclick = () => switchView('settings');
  banner.querySelector('#banner-connect-btn').onclick = () => openModal('modal-connect');
}

function renderSidebarChannels() {
  const list = $('sidebar-channel-list');
  const q = state.searchQuery.toLowerCase();
  const filtered = state.channels.filter(
    (c) => !q || c.title.toLowerCase().includes(q) || (c.nicheTag || '').toLowerCase().includes(q)
  );

  list.innerHTML = filtered
    .map((ch) => {
      const selected = state.selectedChannelFilter === ch.id ? 'selected' : '';
      const dotClass = ch.status === 'error' ? 'error' : 'live';
      const dotTitle = ch.status === 'error' ? 'Perlu sinkron ulang' : 'Aktif';
      return `
        <button class="sidebar-channel-item ${selected}" data-ch-id="${escapeHtml(ch.id)}">
          <span class="sidebar-ch-left">
            <img class="ch-avatar-sm" src="${escapeHtml(ch.thumbnail || '')}" alt="" />
            <span class="ch-name-sm">${escapeHtml(ch.title)}</span>
          </span>
          <span class="status-dot ${dotClass}" title="${dotTitle}"></span>
        </button>
      `;
    })
    .join('');

  list.querySelectorAll('.sidebar-channel-item').forEach((btn) => {
    btn.onclick = () => {
      const id = btn.getAttribute('data-ch-id');
      state.selectedChannelFilter = state.selectedChannelFilter === id ? 'all' : id;
      $('dash-channel-filter').value = state.selectedChannelFilter;
      $('an-channel-filter').value = state.selectedChannelFilter;
      refreshDashboardData();
    };
  });
}

function renderSelectOptions() {
  const selects = [$('dash-channel-filter'), $('an-channel-filter'), $('cmt-channel-filter')];
  for (const sel of selects) {
    if (!sel) continue;
    const prev = sel.id === 'cmt-channel-filter'
      ? state.commentsChannelFilter
      : state.selectedChannelFilter;
    sel.innerHTML =
      `<option value="all">Semua Channel Terhubung (${state.channels.length})</option>` +
      state.channels
        .map((c) => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.title)}</option>`)
        .join('');
    sel.value = prev;
  }

  const uploadSel = $('up-channel');
  const schSel = $('sch-channel');
  const prevUploadVal = uploadSel?.value || '';
  const chOpts = state.channels
    .map((c) => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.title)} (${escapeHtml(c.nicheTag || 'Umum')})</option>`)
    .join('');
  if (uploadSel) {
    uploadSel.innerHTML = chOpts || '<option value="">Belum ada channel terhubung</option>';
    if (prevUploadVal && state.channels.some((c) => c.id === prevUploadVal)) {
      uploadSel.value = prevUploadVal;
    }
  }
  if (schSel) schSel.innerHTML = `<option value="all">Channel Mana Saja</option>${chOpts}`;
}

function setDeltaPill(el, val) {
  const num = Number(val || 0);
  const up = num >= 0;
  el.className = `delta-pill ${up ? 'up' : 'down'}`;
  el.textContent = `${up ? '↗' : '↘'} ${Math.abs(num)}%`;
}

function renderDashboard() {
  const dash = state.dashboard;
  if (!dash) return;
  const s = dash.summary;

  $('mode-pill').className = `mode-pill ${state.demoMode ? 'demo' : 'live'}`;
  $('mode-pill').textContent = state.demoMode ? 'DATA DEMO' : 'YOUTUBE LIVE';
  $('mode-indicator-text').textContent = state.demoMode ? 'Mode Demo' : 'YouTube Live Terhubung';

  $('kpi-subs-value').textContent = formatCompact(s.totalSubscribers);
  $('kpi-subs-value').title = `${Number(s.totalSubscribers || 0).toLocaleString('id-ID')} subscriber`;
  $('kpi-views-value').textContent = formatCompact(s.combinedViews);
  $('kpi-views-value').title = `${Number(s.combinedViews || 0).toLocaleString('id-ID')} tayangan (${state.daysFilter} hari) • Total Channel: ${Number(s.lifetimeViews || s.combinedViews || 0).toLocaleString('id-ID')}`;
  $('kpi-watch-value').textContent = `${formatCompact(s.watchHours)} Jam`;
  $('kpi-rev-value').textContent = formatCurrency(s.estimatedRevenue, state.currency, state.usdToIdrRate);

  setDeltaPill($('kpi-subs-delta'), s.deltas?.subscribers);
  setDeltaPill($('kpi-views-delta'), s.deltas?.views);
  setDeltaPill($('kpi-watch-delta'), s.deltas?.watchHours);
  setDeltaPill($('kpi-rev-delta'), s.deltas?.revenue);

  const daily = dash.daily || [];
  renderSparkline($('spark-subs'), daily.map((d) => Math.max(0, d.netSubs + 500)), '#f43f5e');
  renderSparkline($('spark-views'), daily.map((d) => d.views), '#22d3ee');
  renderSparkline($('spark-watch'), daily.map((d) => d.watchHours), '#6366f1');
  renderSparkline($('spark-rev'), daily.map((d) => d.revenue), '#14b8a6');

  // Pusat Manajemen Channel
  const q = state.searchQuery.toLowerCase();
  const filteredChannels = state.channels.filter(
    (c) => !q || c.title.toLowerCase().includes(q) || (c.nicheTag || '').toLowerCase().includes(q)
  );

  const hubTitleEl = $('hub-active-title');
  if (hubTitleEl) {
    hubTitleEl.textContent = filteredChannels.length > 4
      ? `Channel YouTube Aktif (${filteredChannels.length} • Scroll ↓)`
      : `Channel YouTube Aktif (${filteredChannels.length})`;
  }

  $('hub-channels-grid').innerHTML = filteredChannels
    .map((ch) => {
      const isSynced = ch.status === 'synced';
      const subs = formatCompact(ch.statistics?.subscriberCount || 0);
      return `
        <div class="hub-ch-card">
          <div class="hub-ch-top">
            <img class="ch-avatar-md" src="${escapeHtml(ch.thumbnail || '')}" alt="" />
            <div class="hub-ch-info">
              <div class="hub-ch-title-row">
                <span class="hub-ch-name">${escapeHtml(ch.title)}</span>
                <span class="${isSynced ? 'badge-synced' : 'badge-live'}">${isSynced ? 'Tersinkron' : '● Aktif'}</span>
              </div>
              <div class="hub-ch-sub">${subs} Subscriber</div>
            </div>
          </div>
          <div class="hub-ch-actions">
            <button class="btn-hub" data-action="manage" data-id="${escapeHtml(ch.id)}">KELOLA</button>
            <button class="btn-hub" data-action="analytics" data-id="${escapeHtml(ch.id)}">ANALITIK</button>
          </div>
        </div>
      `;
    })
    .join('');

  $('hub-channels-grid').querySelectorAll('.btn-hub').forEach((btn) => {
    btn.onclick = () => {
      const id = btn.getAttribute('data-id');
      const action = btn.getAttribute('data-action');
      if (action === 'manage') {
        switchView('channels');
        openChannelVideosPanel(id);
      } else {
        state.selectedChannelFilter = id;
        $('an-channel-filter').value = id;
        switchView('analytics');
        refreshDashboardData();
      }
    };
  });

  // Grafik Utama
  $('main-chart-title').textContent = `Performa Seiring Waktu (${state.daysFilter} Hari Terakhir)`;
  renderPerformanceChart($('main-chart-container'), daily, formatCompact);

  // Daftar Video Terbaru
  const videos = (dash.recentVideos || []).filter(
    (v) =>
      !q ||
      v.title.toLowerCase().includes(q) ||
      (v.channelTitle || '').toLowerCase().includes(q)
  );

  $('recent-videos-grid').innerHTML = videos.slice(0, 8).map((v) => `
    <div class="video-card" data-cid="${escapeHtml(v.channelId)}" data-vid="${escapeHtml(v.id)}">
      <div class="video-thumb-wrap">
        <img src="${escapeHtml(v.thumbnail || '')}" alt="" />
        <span class="video-duration">${escapeHtml(v.duration || '0:00')}</span>
        <span class="video-privacy-tag">${escapeHtml(PRIVACY_LABELS[v.privacyStatus] || v.privacyStatus || 'Publik')}</span>
      </div>
      <div class="video-meta">
        <div class="video-channel-row">
          <span class="yt-mini-badge">▶</span>
          <span>${escapeHtml(v.channelTitle || 'Channel')}</span>
        </div>
        <div class="video-title-text" title="${escapeHtml(v.title)}">${escapeHtml(v.title)}</div>
        <div class="video-stats-row">
          <span><strong>${formatCompact(v.views)}</strong> Tayangan</span>
          <span><strong>${Number(v.engagementRate || 0)}%</strong> Interaksi</span>
        </div>
      </div>
    </div>
  `).join('') || '<div class="muted small">Belum ada video terbaru. Upload video pertama Anda dari menu Upload & Jadwal Konten!</div>';

  $('recent-videos-grid').querySelectorAll('.video-card').forEach((card) => {
    card.onclick = () => openEditVideoModal(card.getAttribute('data-cid'), card.getAttribute('data-vid'));
  });

  // Negara Penonton Teratas
  const countries = (dash.countries || []).filter((c) => {
    if (!q) return true;
    const info = countryLabel(c.code);
    return info.name.toLowerCase().includes(q) || info.code.toLowerCase().includes(q);
  });

  $('dash-countries-grid').innerHTML = countries.slice(0, 8).map((c) => {
    const info = countryLabel(c.code);
    return `
      <div class="country-mini-card">
        <div class="country-mini-head">
          <span>${info.flag} ${escapeHtml(info.name)}</span>
          <span style="color:#38bdf8;">${c.sharePercent || 0}%</span>
        </div>
        <div class="country-mini-stats">
          <span>${formatCompact(c.views)} tayangan</span>
          <span>${formatCurrency(c.revenue, state.currency, state.usdToIdrRate)}</span>
        </div>
        <div class="country-bar">
          <div class="country-bar-fill" style="width:${Math.min(100, Math.max(4, c.sharePercent || 0))}%"></div>
        </div>
      </div>
    `;
  }).join('') || '<div class="muted small">Data negara penonton akan muncul setelah channel YouTube disinkronkan.</div>';
}

function renderMultiChannelView() {
  const rows = state.channels.map((ch) => {
    const rev = ch.analytics?.periodTotals?.revenue || 0;
    const views = ch.analytics?.periodTotals?.views || ch.statistics?.viewCount || 0;
    const subs = ch.statistics?.subscriberCount || 0;
    const statusText = ch.status === 'error' ? 'Error' : ch.status === 'synced' ? 'Tersinkron' : 'Aktif';
    const projInfo = getProjectForChannel(ch);
    const projName = projInfo?.name || ch.oauthProjectName || 'Project Utama (Env)';
    const remUploads = projInfo ? Math.floor(Math.max(0, Number(projInfo.remainingUnits || 0)) / 1650) : null;
    const videoCount = Number(ch.statistics?.videoCount ?? (ch.recentVideos || []).length);
    return `
      <tr>
        <td>
          <div class="sidebar-ch-left">
            <img class="ch-avatar-sm" src="${escapeHtml(ch.thumbnail || '')}" alt="" />
            <div>
              <div style="font-weight:600;">${escapeHtml(ch.title)}</div>
              <div class="muted small">${escapeHtml(ch.handle || ch.id)} • 🎬 ${videoCount.toLocaleString('id-ID')} video</div>
            </div>
          </div>
        </td>
        <td>
          <input class="input ch-niche-input" data-id="${escapeHtml(ch.id)}" value="${escapeHtml(ch.nicheTag || 'Umum')}" />
        </td>
        <td>
          <span class="oauth-pill ${remUploads === 0 ? 'warn' : ''}" title="${projInfo ? `${Number(projInfo.usedUnits || 0).toLocaleString('id-ID')} / ${Number(projInfo.dailyQuotaLimit || 10000).toLocaleString('id-ID')} unit terpakai hari ini` : 'Project OAuth'}">🔑 ${escapeHtml(projName)}</span>
          ${remUploads !== null ? `<div class="muted small" style="margin-top:3px;">Sisa ~${remUploads} upload/hari ini</div>` : ''}
        </td>
        <td><strong>${formatCompact(subs)}</strong></td>
        <td>${formatCompact(views)}</td>
        <td>${formatCurrency(rev, state.currency, state.usdToIdrRate)}</td>
        <td><span class="${ch.status === 'error' ? 'delta-pill down' : 'badge-live'}">${statusText}</span></td>
        <td>
          <div class="mc-actions-grid">
            <button class="btn btn-secondary btn-sm mc-videos-btn" data-id="${escapeHtml(ch.id)}">Video (${videoCount.toLocaleString('id-ID')})</button>
            <button class="btn btn-primary btn-sm mc-upload-btn" data-id="${escapeHtml(ch.id)}">Upload</button>
            <button class="btn btn-secondary btn-sm mc-reauth-btn" data-id="${escapeHtml(ch.id)}" title="Pindahkan / hubungkan ulang channel ke Google Project OAuth lain">Pindah OAuth</button>
            <button class="btn btn-secondary btn-sm mc-sync-btn" data-id="${escapeHtml(ch.id)}">Sinkron</button>
            <button class="btn btn-danger btn-sm mc-del-btn" data-id="${escapeHtml(ch.id)}">Hapus</button>
          </div>
        </td>
      </tr>
    `;
  }).join('');

  $('mc-table-wrap').innerHTML = `
    <table class="data-table">
      <thead>
        <tr>
          <th>Channel</th>
          <th>Niche / Label</th>
          <th>Project OAuth</th>
          <th>Subscriber</th>
          <th>Tayangan (30h)</th>
          <th>Penghasilan (30h)</th>
          <th>Status</th>
          <th>Aksi</th>
        </tr>
      </thead>
      <tbody>${rows || '<tr><td colspan="8" class="muted">Belum ada channel terhubung.</td></tr>'}</tbody>
    </table>
  `;

  $('mc-table-wrap').querySelectorAll('.ch-niche-input').forEach((inp) => {
    inp.onchange = async () => {
      const id = inp.getAttribute('data-id');
      if (state.demoMode) {
        const ch = state.channels.find((c) => c.id === id);
        if (ch) ch.nicheTag = inp.value;
        toast('Label niche diperbarui (Mode Demo)', 'success');
        return;
      }
      try {
        await api(`/api/channels/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: JSON.stringify({ nicheTag: inp.value }),
        });
        toast('Niche channel berhasil diperbarui', 'success');
      } catch (err) {
        toast(err.message, 'error');
      }
    };
  });

  $('mc-table-wrap').querySelectorAll('.mc-videos-btn').forEach((b) => {
    b.onclick = () => openChannelVideosPanel(b.getAttribute('data-id'));
  });

  $('mc-table-wrap').querySelectorAll('.mc-upload-btn').forEach((b) => {
    b.onclick = () => {
      switchView('scheduler');
      $('up-channel').value = b.getAttribute('data-id');
      updateUploadPreview();
    };
  });

  $('mc-table-wrap').querySelectorAll('.mc-reauth-btn').forEach((b) => {
    b.onclick = () => {
      const ch = state.channels.find((c) => c.id === b.getAttribute('data-id'));
      openModal('modal-connect', { targetChannelTitle: ch?.title || '' });
    };
  });

  $('mc-table-wrap').querySelectorAll('.mc-sync-btn').forEach((b) => {
    b.onclick = async () => {
      const id = b.getAttribute('data-id');
      if (state.demoMode) {
        toast('Data demo berhasil disinkronkan', 'success');
        return;
      }
      try {
        toast('Menyinkronkan channel...');
        await api(`/api/channels/${encodeURIComponent(id)}/sync`, {
          method: 'POST',
          body: JSON.stringify({ days: state.daysFilter }),
        });
        await refreshDashboardData();
        toast('Channel berhasil disinkronkan!', 'success');
      } catch (err) {
        toast(err.message, 'error');
      }
    };
  });

  $('mc-table-wrap').querySelectorAll('.mc-del-btn').forEach((b) => {
    b.onclick = async () => {
      const id = b.getAttribute('data-id');
      if (!confirm('Putuskan sambungan channel YouTube ini dari Creator LNDK99?')) return;
      if (state.demoMode) {
        state.channels = state.channels.filter((c) => c.id !== id);
        await refreshDashboardData();
        return;
      }
      try {
        await api(`/api/channels/${encodeURIComponent(id)}`, { method: 'DELETE' });
        await loadState();
        toast('Channel berhasil diputuskan', 'success');
      } catch (err) {
        toast(err.message, 'error');
      }
    };
  });

  renderMonetizationTracker();
}

function renderMonetizationTracker() {
  const grid = $('ypp-tracker-grid');
  if (!grid) return;

  grid.innerHTML = state.channels.map((ch) => {
    const subs = Number(ch.statistics?.subscriberCount || 0);
    const watch365 = Number(
      ch.analytics?.monetizationProgress?.watchHours365 ??
      ch.analytics?.periodTotals?.watchHours ??
      0
    );
    const shorts90 = Number(ch.analytics?.monetizationProgress?.shortsViews90d ?? 0);
    const rev = Number(ch.analytics?.periodTotals?.revenue || 0);

    const isMonetized = ch.monetizedOverride !== undefined && ch.monetizedOverride !== null
      ? Boolean(ch.monetizedOverride)
      : Boolean(ch.analytics?.monetaryAvailable && rev > 0);

    const subsPct = Math.min(100, Math.round((subs / 1000) * 100));
    const watchPct = Math.min(100, Math.round((watch365 / 4000) * 100));
    const shortsPct = Math.min(100, Math.round((shorts90 / 10_000_000) * 100));

    let summaryHint = '';
    if (isMonetized) {
      summaryHint = `💰 Channel aktif menghasilkan uang (${formatCurrency(rev, state.currency, state.usdToIdrRate)} / 30h)`;
    } else if (subs >= 1000 && (watch365 >= 4000 || shorts90 >= 10_000_000)) {
      summaryHint = '🎉 Syarat YPP terpenuhi! Siap ajukan monetisasi di YouTube Studio.';
    } else {
      const needSubs = Math.max(0, 1000 - subs);
      const needWatch = Math.max(0, Math.round(4000 - watch365));
      summaryHint = needSubs > 0
        ? `Target terdekat: kurang ${formatCompact(needSubs)} subscriber lagi`
        : `Subscriber cukup! Kurang ${formatCompact(needWatch)} jam tayang (atau kejar 10Jt Shorts)`;
    }

    return `
      <div class="ypp-card ${isMonetized ? 'monetized' : ''}">
        <div class="sidebar-ch-left" style="justify-content:space-between;">
          <div class="sidebar-ch-left">
            <img class="ch-avatar-sm" src="${escapeHtml(ch.thumbnail || '')}" alt="" />
            <div>
              <div style="font-weight:600;font-size:13.5px;">${escapeHtml(ch.title)}</div>
              <div class="muted small">${escapeHtml(ch.nicheTag || 'Umum')}</div>
            </div>
          </div>
          <div class="row-actions">
            <span class="mode-pill ${isMonetized ? 'live' : 'demo'}">${isMonetized ? 'SUDAH MONET' : 'BELUM MONET'}</span>
            <button type="button" class="btn btn-secondary btn-sm ypp-toggle-btn" data-id="${escapeHtml(ch.id)}" data-cur="${isMonetized ? '1' : '0'}" title="Ubah status monetisasi manual">
              ${isMonetized ? 'Set Belum' : 'Set Monet'}
            </button>
          </div>
        </div>

        <div class="ypp-metric-row">
          <div class="ypp-metric-head">
            <span>👥 Subscriber (Target 1.000)</span>
            <strong>${formatCompact(subs)} / 1.000 (${subsPct}%)</strong>
          </div>
          <div class="ypp-bar"><div class="ypp-bar-fill subs" style="width:${subsPct}%"></div></div>
        </div>

        <div class="ypp-metric-row">
          <div class="ypp-metric-head">
            <span>⏱️ Jam Tayang 365 Hari (Target 4.000)</span>
            <strong>${formatCompact(watch365)} / 4.000 Jam (${watchPct}%)</strong>
          </div>
          <div class="ypp-bar"><div class="ypp-bar-fill watch" style="width:${watchPct}%"></div></div>
        </div>

        <div class="ypp-metric-row">
          <div class="ypp-metric-head">
            <span>📱 Shorts Views 90 Hari (Target 10 Juta)</span>
            <strong>${formatCompact(shorts90)} / 10M (${shortsPct}%)</strong>
          </div>
          <div class="ypp-bar"><div class="ypp-bar-fill shorts" style="width:${shortsPct}%"></div></div>
        </div>

        <div class="muted small">${escapeHtml(summaryHint)}</div>
      </div>
    `;
  }).join('') || '<div class="muted small">Belum ada channel terhubung.</div>';

  grid.querySelectorAll('.ypp-toggle-btn').forEach((btn) => {
    btn.onclick = async () => {
      const id = btn.getAttribute('data-id');
      const nextVal = btn.getAttribute('data-cur') !== '1';
      const ch = state.channels.find((c) => c.id === id);
      if (ch) ch.monetizedOverride = nextVal;
      renderMonetizationTracker();
      if (!state.demoMode && state.health?.kvBound) {
        await api(`/api/channels/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: JSON.stringify({ monetizedOverride: nextVal }),
        }).catch(() => {});
      }
      toast(`Status monetisasi ${ch?.title || 'channel'} diperbarui!`, 'success');
    };
  });
}

function renderChannelVideosList() {
  const vs = state.channelVideosState;
  const ch = state.channels.find((c) => c.id === vs.channelId);
  const listEl = $('cv-list');
  const countPill = $('cv-video-count-pill');
  const loadMoreWrap = $('cv-load-more-wrap');
  const loadMoreBtn = $('cv-load-more-btn');
  if (!listEl || !ch) return;

  const totalOnYt = Math.max(Number(vs.totalCount || 0), vs.videos.length);
  if (countPill) {
    countPill.textContent = vs.loading
      ? 'Memuat dari YouTube...'
      : `Total ${totalOnYt.toLocaleString('id-ID')} Video • Ditampilkan ${vs.videos.length.toLocaleString('id-ID')}`;
  }

  const q = (vs.search || '').trim().toLowerCase();
  const filtered = vs.videos.filter((v) => {
    if (vs.privacyFilter !== 'all' && (v.privacyStatus || 'public') !== vs.privacyFilter) return false;
    if (q && !String(v.title || '').toLowerCase().includes(q)) return false;
    return true;
  });

  if (vs.loading && vs.videos.length === 0) {
    listEl.innerHTML = '<div class="muted small" style="padding:18px;text-align:center;">Mengambil daftar video terbaru dari YouTube...</div>';
  } else {
    listEl.innerHTML = `
      <table class="data-table">
        <thead>
          <tr>
            <th>Video</th>
            <th>Privasi</th>
            <th>Tayangan</th>
            <th>Suka</th>
            <th>Interaksi</th>
            <th>Aksi</th>
          </tr>
        </thead>
        <tbody>
          ${filtered.map((v) => {
            const priv = v.privacyStatus || 'public';
            const privCls = priv === 'public' ? 'live' : 'demo';
            const dateText = v.publishAt
              ? `Jadwal: ${v.publishAt.slice(0, 16).replace('T', ' ')}`
              : (v.publishedAt || '').slice(0, 10);
            return `
              <tr>
                <td>
                  <div class="sidebar-ch-left">
                    <img src="${escapeHtml(v.thumbnail || '')}" style="width:72px;height:40px;border-radius:6px;object-fit:cover;flex-shrink:0;" alt="" />
                    <div>
                      <div style="font-weight:600;">${escapeHtml(v.title)}</div>
                      <div class="muted small">${escapeHtml(v.duration || '--:--')} • ${escapeHtml(dateText)}</div>
                    </div>
                  </div>
                </td>
                <td><span class="mode-pill ${privCls}">${escapeHtml(PRIVACY_LABELS[priv] || priv)}</span></td>
                <td>${formatCompact(v.views)}</td>
                <td>${formatCompact(v.likes)}</td>
                <td>${v.engagementRate || 0}%</td>
                <td>
                  <div class="row-actions">
                    <button type="button" class="btn btn-secondary btn-sm cv-edit-btn" data-vid="${escapeHtml(v.id)}">✏️ Edit</button>
                    <button type="button" class="btn btn-danger btn-sm cv-delete-btn" data-vid="${escapeHtml(v.id)}">🗑️ Hapus</button>
                  </div>
                </td>
              </tr>
            `;
          }).join('') || `<tr><td colspan="6" class="muted">${vs.videos.length > 0 ? 'Tidak ada video yang cocok dengan filter pencarian.' : 'Belum ada video di channel ini.'}</td></tr>`}
        </tbody>
      </table>
    `;
  }

  listEl.querySelectorAll('.cv-edit-btn').forEach((btn) => {
    btn.onclick = () => openEditVideoModal(ch.id, btn.getAttribute('data-vid'));
  });
  listEl.querySelectorAll('.cv-delete-btn').forEach((btn) => {
    btn.onclick = () => deleteChannelVideo(ch.id, btn.getAttribute('data-vid'));
  });

  if (loadMoreWrap && loadMoreBtn) {
    const hasMore = Boolean(vs.nextPageToken) && !state.demoMode;
    loadMoreWrap.classList.toggle('hidden', !hasMore);
    loadMoreBtn.disabled = vs.loading;
    loadMoreBtn.textContent = vs.loading ? 'Memuat video...' : 'Muat 50 Video Berikutnya';
    loadMoreBtn.onclick = () => loadChannelVideosFromApi(ch.id, { append: true, pageToken: vs.nextPageToken });
  }
}

async function loadChannelVideosFromApi(channelId, { append = false, pageToken = '', silent = false } = {}) {
  const ch = state.channels.find((c) => c.id === channelId);
  if (!ch) return;
  if (state.demoMode || !state.health?.ok) {
    state.channelVideosState.loading = false;
    renderChannelVideosList();
    return;
  }

  state.channelVideosState.loading = true;
  if ($('cv-refresh-btn')) $('cv-refresh-btn').disabled = true;
  renderChannelVideosList();

  try {
    const qs = new URLSearchParams({ limit: '50' });
    if (pageToken) qs.set('pageToken', pageToken);
    const res = await api(`/api/videos/${encodeURIComponent(channelId)}?${qs.toString()}`);
    if (state.channelVideosState.channelId !== channelId) return;

    const fetched = res.videos || [];
    if (append) {
      const seen = new Set(state.channelVideosState.videos.map((v) => v.id));
      state.channelVideosState.videos = [
        ...state.channelVideosState.videos,
        ...fetched.filter((v) => !seen.has(v.id)),
      ];
    } else {
      state.channelVideosState.videos = fetched;
      ch.recentVideos = fetched.slice(0, 20);
    }

    const totalCount = Math.max(
      Number(res.videoCount ?? res.totalResults ?? 0),
      state.channelVideosState.videos.length
    );
    state.channelVideosState.totalCount = totalCount;
    state.channelVideosState.nextPageToken = res.nextPageToken || '';
    if (!ch.statistics) ch.statistics = {};
    ch.statistics.videoCount = totalCount;

    const mcBtn = $('mc-table-wrap')?.querySelector(`.mc-videos-btn[data-id="${CSS.escape(channelId)}"]`);
    if (mcBtn) mcBtn.textContent = `Video (${totalCount.toLocaleString('id-ID')})`;

    if (!silent && !append) {
      toast(`Berhasil memuat ${state.channelVideosState.videos.length} dari ${totalCount.toLocaleString('id-ID')} video ${ch.title}.`, 'success');
    }
  } catch (err) {
    if (!silent) toast(`Gagal memuat video dari YouTube: ${err.message}`, 'error');
  } finally {
    state.channelVideosState.loading = false;
    if ($('cv-refresh-btn')) $('cv-refresh-btn').disabled = false;
    if (state.channelVideosState.channelId === channelId) {
      renderChannelVideosList();
    }
  }
}

async function deleteChannelVideo(channelId, videoId) {
  const ch = state.channels.find((c) => c.id === channelId);
  const vid = (state.channelVideosState.channelId === channelId ? state.channelVideosState.videos : [])
    .find((v) => v.id === videoId) || ch?.recentVideos?.find((v) => v.id === videoId);
  const label = vid?.title ? `"${vid.title}"` : 'video ini';
  if (!confirm(`Hapus permanen ${label} dari YouTube? Tindakan ini tidak bisa dibatalkan.`)) return false;

  if (state.demoMode) {
    if (ch) {
      ch.recentVideos = (ch.recentVideos || []).filter((v) => v.id !== videoId);
      if (ch.statistics) ch.statistics.videoCount = Math.max(0, Number(ch.statistics.videoCount || 1) - 1);
    }
    if (state.channelVideosState.channelId === channelId) {
      state.channelVideosState.videos = state.channelVideosState.videos.filter((v) => v.id !== videoId);
      state.channelVideosState.totalCount = Math.max(0, Number(state.channelVideosState.totalCount || 1) - 1);
      renderChannelVideosList();
    }
    await refreshDashboardData();
    toast('Video dihapus (Mode Demo)', 'success');
    return true;
  }

  try {
    const res = await api(`/api/videos/${encodeURIComponent(channelId)}/${encodeURIComponent(videoId)}`, {
      method: 'DELETE',
    });
    if (ch) {
      ch.recentVideos = (ch.recentVideos || []).filter((v) => v.id !== videoId);
      if (!ch.statistics) ch.statistics = {};
      ch.statistics.videoCount = res.videoCount !== undefined
        ? Number(res.videoCount)
        : Math.max(0, Number(ch.statistics.videoCount || 1) - 1);
    }
    if (state.channelVideosState.channelId === channelId) {
      state.channelVideosState.videos = state.channelVideosState.videos.filter((v) => v.id !== videoId);
      state.channelVideosState.totalCount = ch?.statistics?.videoCount ?? state.channelVideosState.videos.length;
    }
    await refreshDashboardData();
    if (state.channelVideosState.channelId === channelId) {
      renderChannelVideosList();
    }
    toast('Video berhasil dihapus permanen dari YouTube!', 'success');
    return true;
  } catch (err) {
    toast(err.message, 'error');
    return false;
  }
}

function openChannelVideosPanel(channelId) {
  state.activeManageChannelId = channelId;
  const ch = state.channels.find((c) => c.id === channelId);
  if (!ch) return;

  state.channelVideosState = {
    channelId: ch.id,
    videos: [...(ch.recentVideos || [])],
    totalCount: Number(ch.statistics?.videoCount ?? (ch.recentVideos || []).length),
    nextPageToken: '',
    search: '',
    privacyFilter: 'all',
    loading: false,
  };

  const panel = $('channel-videos-panel');
  panel.classList.remove('hidden');
  if ($('cv-channel-avatar')) {
    $('cv-channel-avatar').src = ch.thumbnail || '';
    $('cv-channel-avatar').classList.toggle('hidden', !ch.thumbnail);
  }
  $('cv-panel-title').textContent = `Daftar Video — ${ch.title}`;
  if ($('cv-search-input')) {
    $('cv-search-input').value = '';
    $('cv-search-input').oninput = (e) => {
      state.channelVideosState.search = e.target.value;
      renderChannelVideosList();
    };
  }
  if ($('cv-privacy-filter')) {
    $('cv-privacy-filter').value = 'all';
    $('cv-privacy-filter').onchange = (e) => {
      state.channelVideosState.privacyFilter = e.target.value;
      renderChannelVideosList();
    };
  }
  if ($('cv-refresh-btn')) {
    $('cv-refresh-btn').onclick = () => loadChannelVideosFromApi(ch.id, { append: false, silent: false });
  }
  $('cv-upload-here').onclick = () => {
    switchView('scheduler');
    $('up-channel').value = ch.id;
    updateUploadPreview();
  };
  $('cv-close').onclick = () => {
    state.activeManageChannelId = null;
    state.channelVideosState.channelId = null;
    panel.classList.add('hidden');
  };

  renderChannelVideosList();
  panel.scrollIntoView({ behavior: 'smooth', block: 'start' });

  if (!state.demoMode && state.health?.ok) {
    loadChannelVideosFromApi(ch.id, { append: false, silent: true });
  }
}

function renderDetailedAnalytics() {
  const dash = state.dashboard;
  if (!dash) return;
  const s = dash.summary;

  $('an-summary-strip').innerHTML = `
    <div class="glass-panel">
      <div class="muted small">Total Subscriber</div>
      <div class="kpi-value" style="font-size:22px;">${formatCompact(s.totalSubscribers)}</div>
    </div>
    <div class="glass-panel">
      <div class="muted small">Tayangan (${state.daysFilter} hari)</div>
      <div class="kpi-value" style="font-size:22px;">${formatCompact(s.combinedViews)}</div>
    </div>
    <div class="glass-panel">
      <div class="muted small">Waktu Tonton (${state.daysFilter} hari)</div>
      <div class="kpi-value" style="font-size:22px;">${formatCompact(s.watchHours)} Jam</div>
    </div>
    <div class="glass-panel">
      <div class="muted small">Estimasi Penghasilan (${state.daysFilter} hari)</div>
      <div class="kpi-value" style="font-size:22px;">${formatCurrency(s.estimatedRevenue, state.currency, state.usdToIdrRate)}</div>
    </div>
  `;

  // Tabel Negara
  const countries = dash.countries || [];
  $('an-countries-table').innerHTML = `
    <table class="data-table">
      <thead>
        <tr>
          <th>Negara</th>
          <th>Tayangan</th>
          <th>Jam Tonton</th>
          <th>Subs +</th>
          <th>Penghasilan</th>
          <th>Porsi</th>
        </tr>
      </thead>
      <tbody>
        ${countries.map((c) => {
          const info = countryLabel(c.code);
          return `
            <tr>
              <td><strong>${info.flag} ${escapeHtml(info.name)}</strong> <span class="muted small">(${info.code})</span></td>
              <td>${formatCompact(c.views)}</td>
              <td>${formatCompact(c.watchHours)}</td>
              <td>+${formatCompact(c.subsGained || 0)}</td>
              <td>${formatCurrency(c.revenue, state.currency, state.usdToIdrRate)}</td>
              <td>${c.sharePercent || 0}%</td>
            </tr>
          `;
        }).join('') || '<tr><td colspan="6" class="muted">Belum ada data negara penonton.</td></tr>'}
      </tbody>
    </table>
  `;

  // Sumber Trafik
  const traffic = dash.trafficSources || [];
  const totalTrafficViews = traffic.reduce((sum, t) => sum + Number(t.views || 0), 0) || 1;
  $('an-traffic-list').innerHTML = traffic.map((t) => {
    const pct = ((t.views / totalTrafficViews) * 100).toFixed(1);
    const label = TRAFFIC_LABELS[t.source] || t.source.replace(/_/g, ' ');
    return `
      <div>
        <div class="traffic-row-head">
          <span>${escapeHtml(label)}</span>
          <span><strong>${formatCompact(t.views)}</strong> (${pct}%)</span>
        </div>
        <div class="country-bar">
          <div class="country-bar-fill" style="width:${pct}%"></div>
        </div>
      </div>
    `;
  }).join('') || '<div class="muted small">Belum ada data sumber trafik.</div>';

  // Tabel Video Teratas
  const vids = dash.recentVideos || [];
  $('an-videos-table').innerHTML = `
    <table class="data-table">
      <thead>
        <tr>
          <th>Judul Video</th>
          <th>Channel</th>
          <th>Tayangan</th>
          <th>Suka</th>
          <th>Komentar</th>
          <th>Interaksi</th>
        </tr>
      </thead>
      <tbody>
        ${vids.map((v) => `
          <tr>
            <td><strong>${escapeHtml(v.title)}</strong></td>
            <td>${escapeHtml(v.channelTitle || '')}</td>
            <td>${formatCompact(v.views)}</td>
            <td>${formatCompact(v.likes)}</td>
            <td>${formatCompact(v.comments)}</td>
            <td>${v.engagementRate || 0}%</td>
          </tr>
        `).join('') || '<tr><td colspan="6" class="muted">Belum ada video tersedia.</td></tr>'}
      </tbody>
    </table>
  `;
}

function renderSchedules() {
  const listEl = $('schedule-list');
  if (!listEl) return;

  if (state.queueFilter === 'yt_scheduled') {
    const scheduledOnYt = [];
    for (const ch of state.channels) {
      for (const v of ch.recentVideos || []) {
        if (v.publishAt || v.privacyStatus === 'private') {
          scheduledOnYt.push({ ...v, channelId: ch.id, channelTitle: ch.title });
        }
      }
    }
    listEl.innerHTML = scheduledOnYt.map((v) => `
      <div class="schedule-item-rich">
        <div class="sidebar-ch-left" style="gap:10px;">
          <img src="${escapeHtml(v.thumbnail || '')}" style="width:68px;height:38px;border-radius:6px;object-fit:cover;" alt="" />
          <div>
            <div style="font-weight:600;">${escapeHtml(v.title)}</div>
            <div class="muted small">${escapeHtml(v.channelTitle)} • ${v.publishAt ? `Tayang: ${escapeHtml(v.publishAt.slice(0, 16).replace('T', ' '))}` : escapeHtml(PRIVACY_LABELS[v.privacyStatus] || v.privacyStatus)}</div>
          </div>
        </div>
        <button type="button" class="btn btn-secondary btn-sm sch-yt-edit-btn" data-cid="${escapeHtml(v.channelId)}" data-vid="${escapeHtml(v.id)}">Kelola</button>
      </div>
    `).join('') || '<div class="muted small">Belum ada video privat/terjadwal yang tersinkron dari YouTube.</div>';

    listEl.querySelectorAll('.sch-yt-edit-btn').forEach((btn) => {
      btn.onclick = () => openEditVideoModal(btn.getAttribute('data-cid'), btn.getAttribute('data-vid'));
    });
    return;
  }

  const items = state.schedules.filter((s) => {
    const fmt = s.format === 'shorts' ? 'shorts' : 'long';
    if (state.queueFilter === 'shorts') return fmt === 'shorts';
    if (state.queueFilter === 'long') return fmt === 'long';
    return true;
  });

  listEl.innerHTML = items.map((s) => {
    const fmt = s.format === 'shorts' ? 'shorts' : 'long';
    const isDone = s.status === 'uploaded';
    return `
      <div class="schedule-item-rich">
        <div style="min-width:200px;flex:1;">
          <div style="display:flex;align-items:center;gap:7px;flex-wrap:wrap;">
            <span class="badge-format ${fmt}">${fmt === 'shorts' ? 'SHORTS' : 'LONG'}</span>
            <span class="mode-pill ${isDone ? 'live' : 'demo'}">${isDone ? 'SUDAH DIUPLOAD' : 'TERENCANA'}</span>
            <strong style="font-size:13.5px;">${escapeHtml(s.title)}</strong>
          </div>
          <div class="muted small" style="margin-top:4px;">
            ${escapeHtml(s.channelTitle)} • ${escapeHtml(String(s.scheduledFor || '').replace('T', ' '))} • ${escapeHtml(s.niche || 'Umum')}
            ${s.videoId ? ` • <a href="https://youtu.be/${encodeURIComponent(s.videoId)}" target="_blank" rel="noopener" style="color:#38bdf8;">youtu.be/${escapeHtml(s.videoId)}</a>` : ''}
          </div>
          ${s.notes ? `<div class="muted small" style="margin-top:3px;opacity:0.85;">${escapeHtml(s.notes)}</div>` : ''}
        </div>
        <div class="row-actions">
          ${!isDone ? `<button type="button" class="btn btn-primary btn-sm sch-load-btn" data-id="${escapeHtml(s.id)}">▶ Upload Sekarang</button>` : ''}
          <button type="button" class="btn btn-secondary btn-sm sch-toggle-btn" data-id="${escapeHtml(s.id)}" title="Ubah status">${isDone ? '↺' : '✓'}</button>
          <button type="button" class="btn btn-danger btn-sm sch-del-btn" data-id="${escapeHtml(s.id)}">✕</button>
        </div>
      </div>
    `;
  }).join('') || '<div class="muted small">Belum ada rencana konten di kategori ini. Tambah rencana baru di sebelah kiri!</div>';

  listEl.querySelectorAll('.sch-load-btn').forEach((btn) => {
    btn.onclick = () => {
      const id = btn.getAttribute('data-id');
      const item = state.schedules.find((x) => x.id === id);
      if (!item) return;
      state.activeScheduleId = item.id;
      setUploadFormat(item.format === 'shorts' ? 'shorts' : 'long');
      if (item.channelId && item.channelId !== 'all') {
        $('up-channel').value = item.channelId;
      }
      $('up-title').value = item.title || '';
      if (item.notes) $('up-desc').value = item.notes;
      if (item.niche && item.niche !== 'Umum') {
        $('up-tags').value = `${item.niche.toLowerCase()}, ${item.format === 'shorts' ? 'shorts, ' : ''}youtube`;
      }
      // Jika jadwal target di masa depan, set mode Jadwalkan otomatis
      const ts = Date.parse(item.scheduledFor || '');
      if (!Number.isNaN(ts) && ts > Date.now() + 120_000) {
        const schedRadio = document.querySelector('input[name="up-visibility"][value="schedule"]');
        if (schedRadio) schedRadio.checked = true;
        $('up-publish-at').value = String(item.scheduledFor).slice(0, 16);
      }
      updateVisibilityUi();
      updateUploadPreview();
      $('view-scheduler').scrollIntoView({ behavior: 'smooth', block: 'start' });
      toast('Rencana konten dimuat ke Studio Upload! Tinggal pilih file video lalu upload.', 'success');
    };
  });

  listEl.querySelectorAll('.sch-toggle-btn').forEach((btn) => {
    btn.onclick = async () => {
      const id = btn.getAttribute('data-id');
      const item = state.schedules.find((x) => x.id === id);
      if (!item) return;
      const nextStatus = item.status === 'uploaded' ? 'planned' : 'uploaded';
      item.status = nextStatus;
      renderSchedules();
      if (!state.demoMode && state.health?.kvBound) {
        await api(`/api/schedules/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: JSON.stringify({ status: nextStatus }),
        }).catch(() => {});
      }
    };
  });

  listEl.querySelectorAll('.sch-del-btn').forEach((btn) => {
    btn.onclick = async () => {
      const id = btn.getAttribute('data-id');
      if (state.demoMode) {
        state.schedules = state.schedules.filter((s) => s.id !== id);
        renderSchedules();
        return;
      }
      try {
        await api(`/api/schedules/${encodeURIComponent(id)}`, { method: 'DELETE' });
        state.schedules = state.schedules.filter((s) => s.id !== id);
        renderSchedules();
      } catch (err) {
        toast(err.message, 'error');
      }
    };
  });
}

function getProjectForChannel(ch) {
  if (!ch) return null;
  const pid = ch.oauthProjectId || 'env-default';
  return state.oauthProjects.find((p) => p.id === pid) || state.oauthProjects[0] || null;
}

function recomputeDemoOAuthStats() {
  const counts = new Map();
  for (const ch of state.channels) {
    const pid = ch.oauthProjectId || 'env-default';
    counts.set(pid, (counts.get(pid) || 0) + 1);
  }
  state.oauthProjects = state.oauthProjects.map((p) => {
    const limit = Math.max(1000, Number(p.dailyQuotaLimit || 10000));
    const used = Math.max(0, Number(p.usedUnits || 0));
    return {
      ...p,
      channelCount: counts.get(p.id) || 0,
      remainingUnits: Math.max(0, limit - used),
    };
  });
  const active = state.oauthProjects.filter((p) => p.enabled !== false);
  if (active.length > 0) {
    const sorted = [...active].sort((a, b) => (a.usedUnits - b.usedUnits) || (a.channelCount - b.channelCount));
    state.recommendedNextProjectId = sorted[0].id;
  } else {
    state.recommendedNextProjectId = null;
  }
}

function applyOAuthBundle(res) {
  const srcSettings = res?.settings || res;
  if (Array.isArray(srcSettings?.oauthProjects)) {
    state.oauthProjects = srcSettings.oauthProjects;
  } else if (Array.isArray(res?.projects)) {
    state.oauthProjects = res.projects;
  }
  if (srcSettings?.oauthRotationMode) {
    state.oauthRotationMode = srcSettings.oauthRotationMode;
  } else if (res?.rotationMode) {
    state.oauthRotationMode = res.rotationMode;
  }
  if (srcSettings?.recommendedNextProjectId !== undefined) {
    state.recommendedNextProjectId = srcSettings.recommendedNextProjectId;
  } else if (res?.recommendedNextProjectId !== undefined) {
    state.recommendedNextProjectId = res.recommendedNextProjectId;
  }
  if (state.health) {
    const activeCount = state.oauthProjects.filter((p) => p.enabled && p.hasClientSecret).length;
    state.health.oauthProjectCount = activeCount;
    state.health.oauthConfigured = activeCount > 0;
  }
}

function populateConnectProjectSelect(preselectId = 'auto') {
  const sel = $('connect-project-select');
  if (!sel) return;
  const active = state.oauthProjects.filter((p) => p.enabled !== false);
  const nextProj = active.find((p) => p.id === state.recommendedNextProjectId) || active[0];
  const autoLabel = nextProj
    ? `🔄 Auto-Rotasi (${state.oauthRotationMode === 'round_robin' ? 'Giliran' : 'Paling Lega'}: ${nextProj.name})`
    : '🔄 Auto-Rotasi (Otomatis pilih Project paling lega)';

  const optionsHtml = [`<option value="auto">${escapeHtml(autoLabel)}</option>`];
  for (const p of active) {
    const remUploads = Math.floor(Math.max(0, Number(p.remainingUnits ?? (p.dailyQuotaLimit - (p.usedUnits || 0)))) / 1650);
    optionsHtml.push(
      `<option value="${escapeHtml(p.id)}">🔑 ${escapeHtml(p.name)} — ${p.channelCount || 0} channel • sisa ~${remUploads} upload (${Number(p.remainingUnits || 0).toLocaleString('id-ID')} unit)</option>`
    );
  }
  sel.innerHTML = optionsHtml.join('');
  if (preselectId && [...sel.options].some((o) => o.value === preselectId)) {
    sel.value = preselectId;
  } else {
    sel.value = 'auto';
  }
}

function renderOAuthProjectsPanel() {
  const listEl = $('oauth-projects-list');
  const capPill = $('oauth-total-capacity-pill');
  const modeSel = $('oauth-rotation-mode');
  const nextLabel = $('oauth-next-project-label');
  if (!listEl) return;

  const projects = state.oauthProjects || [];
  const active = projects.filter((p) => p.enabled !== false && p.hasClientSecret !== false);
  const totalQuota = active.reduce((s, p) => s + Number(p.dailyQuotaLimit || 10000), 0);
  const approxUploads = Math.floor(totalQuota / 1650);

  if (capPill) {
    capPill.className = `mode-pill ${active.length > 0 ? 'live' : 'demo'}`;
    capPill.textContent = `${active.length} Project Aktif • ${totalQuota.toLocaleString('id-ID')} unit/hari (~${approxUploads} upload)`;
  }
  if (modeSel) {
    modeSel.value = state.oauthRotationMode === 'round_robin' ? 'round_robin' : 'least_loaded';
  }
  if (nextLabel) {
    const nextProj = active.find((p) => p.id === state.recommendedNextProjectId) || active[0];
    nextLabel.textContent = nextProj ? `${nextProj.name} (${nextProj.channelCount || 0} channel)` : 'Belum ada project aktif';
  }

  if (projects.length === 0) {
    listEl.innerHTML = '<div class="muted small">Belum ada Google Project OAuth terdaftar. Isi form di bawah atau pasang <code>GOOGLE_CLIENT_ID</code> &amp; <code>GOOGLE_CLIENT_SECRET</code> di Cloudflare Secrets.</div>';
    return;
  }

  listEl.innerHTML = projects.map((p) => {
    const limit = Math.max(1000, Number(p.dailyQuotaLimit || 10000));
    const used = Math.max(0, Number(p.usedUnits || 0));
    const rem = Math.max(0, limit - used);
    const pct = Math.min(100, Math.round((used / limit) * 100));
    const barCls = pct >= 85 ? 'high' : pct >= 55 ? 'mid' : '';
    const isNext = p.enabled !== false && p.id === state.recommendedNextProjectId;
    const remUploads = Math.floor(rem / 1650);
    return `
      <div class="oauth-proj-card ${isNext ? 'is-next' : ''} ${p.enabled === false ? 'is-disabled' : ''}">
        <div class="oauth-proj-head">
          <div>
            <div class="oauth-proj-title">
              🔑 ${escapeHtml(p.name)}
              ${p.isEnvDefault ? '<span class="niche-chip" style="margin-left:6px;">Env Cloudflare</span>' : ''}
            </div>
            <div class="oauth-proj-client">${escapeHtml(p.maskedClientId || p.clientId || '')}</div>
          </div>
          <div style="display:flex;flex-direction:column;align-items:flex-end;gap:4px;">
            <span class="mode-pill ${p.enabled !== false ? 'live' : 'demo'}">${p.enabled !== false ? 'AKTIF' : 'NONAKTIF'}</span>
            ${isNext ? '<span class="oauth-pill" style="font-size:10.5px;padding:2px 8px;">🎯 Giliran Berikutnya</span>' : ''}
          </div>
        </div>

        <div>
          <div class="ypp-metric-head" style="margin-bottom:5px;">
            <span class="muted small">${p.channelCount || 0} channel terhubung • Sisa ~${remUploads} upload hari ini</span>
            <strong style="font-size:12px;">${used.toLocaleString('id-ID')} / ${limit.toLocaleString('id-ID')} unit</strong>
          </div>
          <div class="oauth-quota-bar"><div class="oauth-quota-fill ${barCls}" style="width:${pct}%"></div></div>
        </div>

        <div class="row-actions" style="flex-wrap:wrap;">
          ${p.enabled !== false ? `<button type="button" class="btn btn-primary btn-sm oauth-connect-btn" data-id="${escapeHtml(p.id)}">+ Hubungkan Channel</button>` : ''}
          <button type="button" class="btn btn-secondary btn-sm oauth-toggle-btn" data-id="${escapeHtml(p.id)}" data-enabled="${p.enabled !== false ? '1' : '0'}">${p.enabled !== false ? 'Nonaktifkan' : 'Aktifkan'}</button>
          <button type="button" class="btn btn-secondary btn-sm oauth-reset-btn" data-id="${escapeHtml(p.id)}">Reset Kuota</button>
          ${!p.isEnvDefault ? `<button type="button" class="btn btn-danger btn-sm oauth-del-btn" data-id="${escapeHtml(p.id)}" data-count="${p.channelCount || 0}">Hapus</button>` : ''}
        </div>
      </div>
    `;
  }).join('');

  listEl.querySelectorAll('.oauth-connect-btn').forEach((btn) => {
    btn.onclick = () => openModal('modal-connect', { preselectProjectId: btn.getAttribute('data-id') });
  });

  listEl.querySelectorAll('.oauth-toggle-btn').forEach((btn) => {
    btn.onclick = async () => {
      const id = btn.getAttribute('data-id');
      const nextEnabled = btn.getAttribute('data-enabled') !== '1';
      if (state.demoMode) {
        const item = state.oauthProjects.find((p) => p.id === id);
        if (item) item.enabled = nextEnabled;
        recomputeDemoOAuthStats();
        renderSettings();
        toast(`Status project ${nextEnabled ? 'diaktifkan' : 'dinonaktifkan'} (Mode Demo).`, 'success');
        return;
      }
      try {
        const res = await api(`/api/oauth-projects/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: JSON.stringify({ enabled: nextEnabled }),
        });
        applyOAuthBundle(res);
        renderSettings();
        toast(`Project OAuth berhasil ${nextEnabled ? 'diaktifkan' : 'dinonaktifkan'}!`, 'success');
      } catch (err) {
        toast(err.message, 'error');
      }
    };
  });

  listEl.querySelectorAll('.oauth-reset-btn').forEach((btn) => {
    btn.onclick = async () => {
      const id = btn.getAttribute('data-id');
      if (state.demoMode) {
        const item = state.oauthProjects.find((p) => p.id === id);
        if (item) item.usedUnits = 0;
        recomputeDemoOAuthStats();
        renderAll();
        toast('Hitungan kuota harian di-reset (Mode Demo).', 'success');
        return;
      }
      try {
        const res = await api(`/api/oauth-projects/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: JSON.stringify({ resetQuotaCounter: true }),
        });
        applyOAuthBundle(res);
        renderAll();
        toast('Hitungan pemakaian kuota project berhasil di-reset ke 0.', 'success');
      } catch (err) {
        toast(err.message, 'error');
      }
    };
  });

  listEl.querySelectorAll('.oauth-del-btn').forEach((btn) => {
    btn.onclick = async () => {
      const id = btn.getAttribute('data-id');
      const count = Number(btn.getAttribute('data-count') || 0);
      const msg = count > 0
        ? `Ada ${count} channel yang terhubung menggunakan Project ini! Jika dihapus, refresh token channel tersebut akan gagal sampai dipindahkan ke Project lain. Tetap hapus?`
        : 'Hapus Google Project OAuth ini?';
      if (!confirm(msg)) return;
      if (state.demoMode) {
        state.oauthProjects = state.oauthProjects.filter((p) => p.id !== id);
        recomputeDemoOAuthStats();
        renderAll();
        toast('Project OAuth dihapus (Mode Demo).', 'success');
        return;
      }
      try {
        const res = await api(`/api/oauth-projects/${encodeURIComponent(id)}`, { method: 'DELETE' });
        applyOAuthBundle(res);
        renderAll();
        toast('Google Project OAuth berhasil dihapus.', 'success');
      } catch (err) {
        toast(err.message, 'error');
      }
    };
  });
}

function renderSettings() {
  const h = state.health || {};
  const checkRow = (label, ok, okText, badText) => `
    <div class="health-row">
      <span>${label}</span>
      <span class="mode-pill ${ok ? 'live' : 'demo'}">${ok ? okText : badText}</span>
    </div>
  `;

  $('health-checklist').innerHTML = [
    checkRow('API Cloudflare Worker', Boolean(h.ok), 'AKTIF', 'OFFLINE / STATIS'),
    checkRow('Penyimpanan KV (ACCOUNTS_KV)', Boolean(h.kvBound), 'TERHUBUNG', 'BELUM DI-BIND'),
    checkRow('Google OAuth Client ID & Secret', Boolean(h.oauthConfigured), 'TERPASANG', 'SECRET BELUM DIISI'),
    checkRow('Kunci Enkripsi Token', Boolean(h.encryptionKeyConfigured), 'TERPASANG', 'PAKAI DEFAULT'),
    checkRow('Kata Sandi Login Dashboard', Boolean(h.authRequired), 'TERLINDUNGI', 'TERBUKA'),
  ].join('');

  $('redirect-uri-code').textContent = h.redirectUri || `${location.origin}/api/auth/callback`;
  $('set-currency').value = state.currency;
  $('set-rate').value = state.usdToIdrRate;
  $('set-slots').value = state.targetAccountSlots;
  $('set-lang').value = state.language;

  const tgPill = $('tg-status-pill');
  if (tgPill) {
    const ready = state.hasTelegramToken && Boolean(state.telegramChatId);
    const activeAuto = state.telegramEnabled || state.telegramAutoEvents;
    tgPill.className = `mode-pill ${ready ? 'live' : 'demo'}`;
    tgPill.textContent = ready ? (activeAuto ? 'AKTIF OTOMATIS' : 'SIAP (MANUAL)') : 'BELUM DIATUR';
    $('tg-chat-id').value = state.telegramChatId || '';
    $('tg-auto-events').checked = state.telegramAutoEvents !== false;
    $('tg-enabled').checked = Boolean(state.telegramEnabled);
    $('tg-notify-upload').checked = state.telegramNotifyUpload !== false;
    $('tg-bot-token').placeholder = state.hasTelegramToken
      ? 'Sudah tersimpan aman (kosongkan jika tidak diganti)'
      : '123456789:ABCdefGHIjklMNO...';
    $('tg-last-sent').textContent = state.lastTelegramReportAt
      ? `Laporan terakhir: ${new Date(state.lastTelegramReportAt).toLocaleString('id-ID')}`
      : '';
  }

  renderOAuthProjectsPanel();
}

function renderAll() {
  $('connected-count-label').textContent = `Akun Terhubung (${state.channels.length}/${state.targetAccountSlots})`;
  $('btn-currency-toggle').textContent = state.currency;
  $('notif-badge').textContent = String(Math.max(1, state.schedules.length));
  renderStatusBanner();
  renderSidebarChannels();
  renderSelectOptions();
  renderDashboard();
  renderMultiChannelView();
  renderDetailedAnalytics();
  renderSchedules();
  renderSettings();
  renderCommentsView();
  updateUploadPreview();
}

async function loadCommentsInbox({ showToast = false } = {}) {
  if (state.demoMode) {
    renderCommentsView();
    if (showToast) toast('Komentar demo diperbarui!', 'success');
    return;
  }
  if (!state.health?.ok) return;
  try {
    const btn = $('btn-cmt-refresh');
    if (btn) btn.disabled = true;
    const res = await api(`/api/comments?channelId=${encodeURIComponent(state.commentsChannelFilter)}`);
    state.comments = res.comments || [];
    renderCommentsView();
    if (showToast) toast(`Berhasil memuat ${state.comments.length} komentar terbaru.`, 'success');
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    const btn = $('btn-cmt-refresh');
    if (btn) btn.disabled = false;
  }
}

function renderCommentsView() {
  const listEl = $('cmt-list');
  const badgeEl = $('cmt-spam-badge');
  const cleanCountEl = $('cmt-clean-count');
  if (!listEl) return;

  if ($('cmt-spam-keywords') && !$('cmt-spam-keywords').matches(':focus')) {
    $('cmt-spam-keywords').value = (state.spamKeywords || []).join(', ');
  }

  const byChannel = state.comments.filter(
    (c) => state.commentsChannelFilter === 'all' || c.channelId === state.commentsChannelFilter
  );
  const spamTotal = byChannel.filter((c) => c.isSpam).length;

  if (badgeEl) {
    badgeEl.textContent = String(spamTotal);
    badgeEl.classList.toggle('hidden', spamTotal === 0);
  }
  if (cleanCountEl) {
    cleanCountEl.textContent = String(spamTotal);
  }

  const filtered = byChannel.filter((c) => {
    if (state.commentsFilter === 'spam') return Boolean(c.isSpam);
    if (state.commentsFilter === 'unreplied') return !c.replies || c.replies.length === 0;
    return true;
  });

  listEl.innerHTML = filtered.map((c) => {
    const timeStr = c.publishedAt ? new Date(c.publishedAt).toLocaleString('id-ID') : '';
    const repliesHtml = (c.replies || []).length > 0
      ? `<div class="cmt-replies">${c.replies.map((r) => `
          <div class="small">
            <strong style="color:#38bdf8;">${escapeHtml(r.authorName)}</strong>:
            <span>${escapeHtml(r.text)}</span>
          </div>
        `).join('')}</div>`
      : '';

    return `
      <div class="cmt-card ${c.isSpam ? 'is-spam' : ''}" data-cid="${escapeHtml(c.channelId)}" data-cmtid="${escapeHtml(c.commentId)}">
        <div class="cmt-header">
          <div class="cmt-author-wrap">
            <img class="ch-avatar-sm" src="${escapeHtml(c.authorAvatar || c.channelThumbnail || '')}" alt="" />
            <div>
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                <strong>${escapeHtml(c.authorName)}</strong>
                <span class="badge-format long">${escapeHtml(c.channelTitle)}</span>
                ${c.isSpam ? `<span class="delta-pill down">⚠️ SPAM: ${escapeHtml(c.spamReason || 'Mencurigakan')}</span>` : ''}
              </div>
              <div class="muted small">Di video: <strong>${escapeHtml(c.videoTitle || 'Video')}</strong> • ${escapeHtml(timeStr)} • 👍 ${c.likeCount || 0}</div>
            </div>
          </div>
          <div class="row-actions">
            <button type="button" class="btn btn-danger btn-sm cmt-reject-btn" data-cid="${escapeHtml(c.channelId)}" data-cmtid="${escapeHtml(c.commentId)}">🗑️ Hapus / Sembunyikan</button>
            <button type="button" class="btn btn-secondary btn-sm cmt-ban-btn" data-cid="${escapeHtml(c.channelId)}" data-cmtid="${escapeHtml(c.commentId)}">🚫 Blokir User</button>
          </div>
        </div>

        <div class="cmt-text">${escapeHtml(c.text)}</div>
        ${repliesHtml}

        <form class="cmt-reply-row cmt-reply-form" data-cid="${escapeHtml(c.channelId)}" data-parent="${escapeHtml(c.commentId)}">
          <input type="text" class="input cmt-reply-input" placeholder="Tulis balasan langsung ke ${escapeHtml(c.authorName)}..." required />
          <button type="submit" class="btn btn-primary btn-sm">💬 Kirim Balasan</button>
        </form>
      </div>
    `;
  }).join('') || '<div class="glass-panel muted small">Tidak ada komentar pada filter ini. Klik "🔄 Muat Komentar" untuk mengambil komentar terbaru dari YouTube.</div>';

  listEl.querySelectorAll('.cmt-reply-form').forEach((form) => {
    form.onsubmit = async (e) => {
      e.preventDefault();
      const channelId = form.getAttribute('data-cid');
      const parentId = form.getAttribute('data-parent');
      const inp = form.querySelector('.cmt-reply-input');
      const text = inp.value.trim();
      if (!text) return;

      if (state.demoMode) {
        const target = state.comments.find((x) => x.commentId === parentId);
        if (target) {
          target.replies = target.replies || [];
          target.replies.push({ id: `demo-rep-${Date.now()}`, authorName: 'Anda (Creator)', text });
        }
        renderCommentsView();
        toast('Balasan terkirim (Mode Demo)!', 'success');
        return;
      }

      try {
        inp.disabled = true;
        await api('/api/comments/reply', {
          method: 'POST',
          body: JSON.stringify({ channelId, parentId, text }),
        });
        const target = state.comments.find((x) => x.commentId === parentId);
        if (target) {
          target.replies = target.replies || [];
          target.replies.push({ id: `rep-${Date.now()}`, authorName: 'Anda (Creator)', text });
        }
        renderCommentsView();
        toast('Balasan komentar berhasil diposting ke YouTube!', 'success');
      } catch (err) {
        inp.disabled = false;
        toast(err.message, 'error');
      }
    };
  });

  const handleModAction = async (btn, action) => {
    const channelId = btn.getAttribute('data-cid');
    const commentId = btn.getAttribute('data-cmtid');
    if (action === 'ban' && !confirm('Sembunyikan komentar dan blokir user ini dari channel?')) return;

    if (state.demoMode) {
      state.comments = state.comments.filter((x) => x.commentId !== commentId);
      renderCommentsView();
      toast(action === 'ban' ? 'User diblokir & komentar dihapus (Demo)' : 'Komentar dihapus (Demo)', 'success');
      return;
    }

    try {
      await api('/api/comments/moderate', {
        method: 'POST',
        body: JSON.stringify({ channelId, commentId, action }),
      });
      state.comments = state.comments.filter((x) => x.commentId !== commentId);
      renderCommentsView();
      toast(action === 'ban' ? 'Komentar dihapus & user diblokir di YouTube!' : 'Komentar disembunyikan/dihapus dari YouTube!', 'success');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  listEl.querySelectorAll('.cmt-reject-btn').forEach((btn) => {
    btn.onclick = () => handleModAction(btn, 'reject');
  });
  listEl.querySelectorAll('.cmt-ban-btn').forEach((btn) => {
    btn.onclick = () => handleModAction(btn, 'ban');
  });
}

function switchView(viewName) {
  state.view = viewName;
  document.querySelectorAll('.view').forEach((v) => v.classList.remove('active'));
  const target = $(`view-${viewName}`);
  if (target) target.classList.add('active');

  document.querySelectorAll('.nav-item').forEach((n) => {
    n.classList.toggle('active', n.getAttribute('data-view') === viewName);
  });

  $('sidebar').classList.remove('open');
  $('sidebar-backdrop').classList.add('hidden');

  if (viewName === 'comments') {
    loadCommentsInbox({ showToast: false });
  }
}

function openModal(id, opts = {}) {
  if (id === 'modal-connect') {
    const h = state.health || {};
    const warn = $('connect-status-warning');
    if (!h.ok || !h.kvBound || !h.oauthConfigured) {
      warn.textContent = 'Perhatian: Pastikan Worker sudah ter-deploy di Cloudflare dengan ACCOUNTS_KV dan minimal 1 Google Project OAuth aktif (cek menu Pengaturan).';
      warn.classList.remove('hidden');
    } else {
      warn.classList.add('hidden');
    }
    state.connectTargetChannelTitle = opts?.targetChannelTitle || '';
    state.connectPreselectedProjectId = opts?.preselectProjectId || 'auto';
    const hint = $('connect-reconnect-hint');
    if (hint) {
      if (state.connectTargetChannelTitle) {
        hint.textContent = `Memindahkan / menghubungkan ulang "${state.connectTargetChannelTitle}": Pilih Google Project OAuth tujuan di bawah lalu login dengan akun Google pemilik channel tersebut.`;
        hint.classList.remove('hidden');
      } else {
        hint.classList.add('hidden');
      }
    }
    populateConnectProjectSelect(state.connectPreselectedProjectId);
  }
  $(id).classList.remove('hidden');
}

function closeModal(id) {
  $(id).classList.add('hidden');
}

function openEditVideoModal(channelId, videoId) {
  const ch = state.channels.find((c) => c.id === channelId);
  const vid = (state.channelVideosState.channelId === channelId ? state.channelVideosState.videos : [])
    .find((v) => v.id === videoId) || ch?.recentVideos?.find((v) => v.id === videoId);
  if (!vid) return;
  $('ev-channel-id').value = channelId;
  $('ev-video-id').value = videoId;
  $('ev-title').value = vid.title || '';
  $('ev-desc').value = vid.description || '';
  $('ev-privacy').value = vid.privacyStatus || 'public';
  $('ev-tags').value = (vid.tags || []).join(', ');
  $('ev-yt-link').href = `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
  openModal('modal-edit-video');
}

async function uploadVideoResumable(uploadUrl, file, onProgress) {
  const CHUNK_SIZE = 8 * 1024 * 1024; // 8MB per chunk
  let offset = 0;

  while (offset < file.size) {
    const end = Math.min(offset + CHUNK_SIZE, file.size);
    const chunk = file.slice(offset, end);
    const contentRange = `bytes ${offset}-${end - 1}/${file.size}`;
    const mime = file.type || 'video/mp4';

    let res;
    let usedProxy = false;
    try {
      res = await fetch(uploadUrl, {
        method: 'PUT',
        headers: {
          'Content-Type': mime,
          'Content-Range': contentRange,
        },
        body: chunk,
      });
      if (!res.ok && res.status !== 308 && res.status >= 400 && res.status < 500) {
        // Beberapa browser/ekstensi memodifikasi header CORS; coba relay lewat Worker
        throw new Error('FALLBACK_PROXY');
      }
    } catch {
      usedProxy = true;
      res = await fetch('/api/videos/upload-proxy', {
        method: 'PUT',
        headers: {
          'Content-Type': mime,
          'Content-Range': contentRange,
          'X-YouTube-Upload-Url': uploadUrl,
        },
        body: chunk,
      });
    }

    if (usedProxy) {
      const proxyData = await res.json().catch(() => ({ ok: false, data: {} }));
      if (!proxyData.ok) {
        throw new Error(proxyData.data?.error?.message || proxyData.error || 'Upload relay gagal');
      }
      if (proxyData.status === 308 && proxyData.range) {
        const m = String(proxyData.range).match(/bytes=\d+-(\d+)/);
        offset = m ? Number(m[1]) + 1 : end;
      } else {
        offset = end;
      }
      onProgress(Math.round((offset / file.size) * 100), offset, file.size);
      if (proxyData.status === 200 || proxyData.status === 201) {
        return proxyData.data;
      }
    } else if (res.status === 308) {
      const rangeHeader = res.headers.get('Range');
      const m = rangeHeader ? String(rangeHeader).match(/bytes=\d+-(\d+)/) : null;
      offset = m ? Number(m[1]) + 1 : end;
      onProgress(Math.round((offset / file.size) * 100), offset, file.size);
    } else if (res.ok) {
      onProgress(100, file.size, file.size);
      return await res.json();
    } else {
      const txt = await res.text();
      throw new Error(`Upload YouTube gagal (${res.status}): ${txt}`);
    }
  }
  return null;
}

function getSelectedVisibility() {
  const checked = document.querySelector('input[name="up-visibility"]:checked');
  return checked ? checked.value : 'private';
}

function setUploadFormat(format) {
  state.uploadFormat = format === 'shorts' ? 'shorts' : 'long';
  const isShorts = state.uploadFormat === 'shorts';

  $('btn-mode-long')?.classList.toggle('active', !isShorts);
  $('btn-mode-shorts')?.classList.toggle('active', isShorts);

  const badge = $('up-format-badge');
  if (badge) {
    badge.textContent = isShorts ? 'YOUTUBE SHORTS (9:16)' : 'VIDEO PANJANG (16:9)';
    badge.className = `yt-studio-badge ${isShorts ? 'shorts' : ''}`;
  }
  if ($('up-studio-heading')) {
    $('up-studio-heading').textContent = isShorts
      ? 'Upload YouTube Shorts (Vertikal)'
      : 'Upload Video Panjang ke YouTube';
  }
  if ($('up-preview-ratio-badge')) {
    $('up-preview-ratio-badge').textContent = isShorts ? '9:16 SHORTS' : '16:9 LONG';
    $('up-preview-ratio-badge').className = `mode-pill ${isShorts ? 'demo' : 'live'}`;
  }
  if ($('up-preview-stage')) {
    $('up-preview-stage').className = `yt-preview-stage ${isShorts ? 'shorts' : 'long'}`;
  }
  if ($('up-shorts-overlay')) {
    $('up-shorts-overlay').classList.toggle('hidden', !isShorts);
  }
  validateVideoAgainstFormat();
}

function validateVideoAgainstFormat() {
  const warn = $('up-format-warning');
  if (!warn) return;
  const meta = state.selectedVideoMeta;
  if (!meta) {
    warn.classList.add('hidden');
    return;
  }

  if (state.uploadFormat === 'shorts') {
    const problems = [];
    if (!meta.isVertical && meta.width > meta.height) {
      problems.push('rasio video ini horizontal (16:9), sedangkan Shorts disarankan vertikal (9:16)');
    }
    if (meta.duration > 180) {
      problems.push(`durasi video ${Math.round(meta.duration)} detik (lebih dari batas maksimal Shorts 3 menit)`);
    }
    if (problems.length > 0) {
      warn.innerHTML = `
        <span>Perhatian: ${problems.join(' & ')}.</span>
        <button type="button" id="btn-switch-to-long" class="btn-link" style="margin-left:8px;color:#38bdf8;">Pindah ke Video Panjang →</button>
      `;
      warn.classList.remove('hidden');
      warn.querySelector('#btn-switch-to-long').onclick = () => setUploadFormat('long');
      return;
    }
  }
  warn.classList.add('hidden');
}

function updateVisibilityUi() {
  const vis = getSelectedVisibility();
  $('up-schedule-box')?.classList.toggle('hidden', vis !== 'schedule');
  updateUploadPreview();
}

function updateUploadPreview() {
  const titleEl = $('up-title');
  const descEl = $('up-desc');
  const tagsEl = $('up-tags');
  const chSel = $('up-channel');
  if (!titleEl || !chSel) return;

  const title = titleEl.value.trim() || 'Judul video Anda akan tampil di sini';
  const ch = state.channels.find((c) => c.id === chSel.value) || state.channels[0];
  const vis = getSelectedVisibility();
  const visLabel = vis === 'schedule'
    ? `Dijadwalkan (${($('up-publish-at')?.value || 'pilih tanggal').replace('T', ' ')})`
    : (PRIVACY_LABELS[vis] || 'Pribadi');

  if ($('up-title-count')) $('up-title-count').textContent = `${titleEl.value.length}/100`;
  if ($('up-desc-count') && descEl) $('up-desc-count').textContent = `${descEl.value.length}/5000`;
  if ($('up-tags-count') && tagsEl) $('up-tags-count').textContent = `${tagsEl.value.length}/480`;

  if ($('up-preview-title')) $('up-preview-title').textContent = title;
  if ($('up-shorts-title-preview')) $('up-shorts-title-preview').textContent = title;
  if ($('up-preview-channel')) $('up-preview-channel').textContent = ch ? ch.title : 'Channel YouTube';
  if ($('up-shorts-handle')) $('up-shorts-handle').textContent = ch?.handle || `@${(ch?.title || 'creator').replace(/\s+/g, '')}`;
  if ($('up-preview-vis')) $('up-preview-vis').textContent = visLabel;
  if ($('up-channel-avatar')) {
    $('up-channel-avatar').src = ch?.thumbnail || '';
    $('up-channel-avatar').classList.toggle('hidden', !ch?.thumbnail);
  }
  const oauthBadge = $('up-channel-oauth-badge');
  if (oauthBadge) {
    const proj = getProjectForChannel(ch);
    if (proj) {
      const remUploads = Math.floor(Math.max(0, Number(proj.remainingUnits ?? 0)) / 1650);
      oauthBadge.className = `oauth-pill ${remUploads === 0 ? 'warn' : ''}`;
      oauthBadge.textContent = `🔑 ${proj.name} • Sisa ~${remUploads} upload`;
    } else {
      oauthBadge.className = 'oauth-pill';
      oauthBadge.textContent = `🔑 ${ch?.oauthProjectName || 'Project Utama'}`;
    }
  }
}

function bindEvents() {
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.onclick = () => switchView(btn.getAttribute('data-view'));
  });

  $('mobile-menu-btn').onclick = () => {
    $('sidebar').classList.add('open');
    $('sidebar-backdrop').classList.remove('hidden');
  };
  $('sidebar-backdrop').onclick = () => {
    $('sidebar').classList.remove('open');
    $('sidebar-backdrop').classList.add('hidden');
  };

  $('global-search').oninput = (e) => {
    state.searchQuery = e.target.value.trim();
    renderSidebarChannels();
    renderDashboard();
  };

  $('btn-connected-accounts').onclick = () => openModal('modal-connect');
  $('btn-hub-add').onclick = () => openModal('modal-connect');
  $('btn-mc-connect').onclick = () => openModal('modal-connect');
  $('btn-upload-quick').onclick = () => switchView('scheduler');
  $('btn-view-all-videos').onclick = () => switchView('scheduler');
  $('btn-open-geo-analytics').onclick = () => switchView('analytics');

  $('btn-currency-toggle').onclick = () => {
    state.currency = state.currency === 'IDR' ? 'USD' : 'IDR';
    renderAll();
  };

  $('btn-profile-menu').onclick = (e) => {
    e.stopPropagation();
    $('profile-dropdown').classList.toggle('hidden');
  };
  document.addEventListener('click', () => $('profile-dropdown').classList.add('hidden'));

  $('dd-demo-toggle').onclick = () => {
    if (state.demoMode && state.health?.channelCount > 0) {
      loadState();
    } else {
      activateDemoMode();
      renderAll();
    }
  };
  $('dd-open-settings').onclick = () => switchView('settings');
  $('dd-logout').onclick = async () => {
    sessionStorage.removeItem(PREVIEW_AUTH_KEY);
    await api('/api/auth/logout', { method: 'POST' }).catch(() => {});
    $('login-password').value = '';
    showAuthGate();
  };

  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.onclick = () => closeModal(btn.getAttribute('data-close-modal'));
  });

  const onFilterChange = (channelId, days) => {
    state.selectedChannelFilter = channelId;
    state.daysFilter = Number(days || 30);
    $('dash-channel-filter').value = state.selectedChannelFilter;
    $('an-channel-filter').value = state.selectedChannelFilter;
    $('dash-days-filter').value = String(state.daysFilter);
    $('an-days-filter').value = String(state.daysFilter);
    refreshDashboardData();
  };

  $('dash-channel-filter').onchange = (e) => onFilterChange(e.target.value, state.daysFilter);
  $('an-channel-filter').onchange = (e) => onFilterChange(e.target.value, state.daysFilter);
  $('dash-days-filter').onchange = (e) => onFilterChange(state.selectedChannelFilter, e.target.value);
  $('an-days-filter').onchange = (e) => onFilterChange(state.selectedChannelFilter, e.target.value);

  const handleSyncAll = async () => {
    if (state.demoMode) {
      $('btn-sync-all').classList.add('syncing');
      setTimeout(() => {
        $('btn-sync-all').classList.remove('syncing');
        toast('Data demo berhasil diperbarui!', 'success');
      }, 600);
      return;
    }
    try {
      $('btn-sync-all').classList.add('syncing');
      await api('/api/channels/sync', {
        method: 'POST',
        body: JSON.stringify({ days: state.daysFilter }),
      });
      await refreshDashboardData();
      toast('Semua channel YouTube berhasil disinkronkan!', 'success');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      $('btn-sync-all').classList.remove('syncing');
    }
  };
  $('btn-sync-all').onclick = handleSyncAll;
  $('btn-mc-sync').onclick = handleSyncAll;

  $('btn-oauth-start').onclick = async () => {
    const includeMonetary = $('connect-include-monetary').checked ? '1' : '0';
    const projectId = $('connect-project-select')?.value || 'auto';
    if (state.demoMode) {
      toast('Mode Demo: Simulasi rotasi Google Project OAuth berhasil diuji. Deploy di Cloudflare Worker untuk koneksi OAuth asli.', 'info');
      closeModal('modal-connect');
      return;
    }
    try {
      const res = await api(
        `/api/auth/google?monetary=${includeMonetary}&projectId=${encodeURIComponent(projectId)}`
      );
      location.href = res.authUrl;
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  // Form Login Kata Sandi (mendukung Worker API + mode pratinjau offline)
  $('login-form').onsubmit = async (e) => {
    e.preventDefault();
    $('login-error').classList.add('hidden');
    const pwd = $('login-password').value;

    if (state.health && state.health.ok) {
      try {
        await api('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ password: pwd }),
        });
        await loadState();
      } catch (err) {
        $('login-error').textContent = err.message || 'Kata sandi salah.';
        $('login-error').classList.remove('hidden');
      }
      return;
    }

    // Fallback verifikasi untuk mode pratinjau lokal tanpa Worker
    const digest = await sha256Hex(pwd);
    if (digest === OFFLINE_PASS_HASH) {
      sessionStorage.setItem(PREVIEW_AUTH_KEY, '1');
      await loadState();
    } else {
      $('login-error').textContent = 'Kata sandi salah. Silakan coba lagi.';
      $('login-error').classList.remove('hidden');
    }
  };

  // YouTube Studio Format Tabs, Visibility, Preview & Dropzone
  $('btn-mode-long').onclick = () => setUploadFormat('long');
  $('btn-mode-shorts').onclick = () => setUploadFormat('shorts');
  $('up-channel').onchange = updateUploadPreview;
  $('up-title').oninput = updateUploadPreview;
  $('up-desc').oninput = updateUploadPreview;
  $('up-tags').oninput = updateUploadPreview;
  $('up-publish-at').onchange = updateUploadPreview;
  document.querySelectorAll('input[name="up-visibility"]').forEach((r) => {
    r.onchange = updateVisibilityUi;
  });

  document.querySelectorAll('.qf-btn').forEach((btn) => {
    btn.onclick = () => {
      document.querySelectorAll('.qf-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.queueFilter = btn.getAttribute('data-qfilter') || 'all';
      renderSchedules();
    };
  });

  const dz = $('up-dropzone');
  const fileInput = $('up-file');
  dz.onclick = () => fileInput.click();
  dz.ondragover = (e) => {
    e.preventDefault();
    dz.classList.add('dragover');
  };
  dz.ondragleave = () => dz.classList.remove('dragover');
  dz.ondrop = (e) => {
    e.preventDefault();
    dz.classList.remove('dragover');
    if (e.dataTransfer.files[0]) handleVideoFileSelected(e.dataTransfer.files[0]);
  };
  fileInput.onchange = () => {
    if (fileInput.files[0]) handleVideoFileSelected(fileInput.files[0]);
  };

  function handleVideoFileSelected(file) {
    state.selectedFile = file;
    state.selectedVideoMeta = null;
    if (state.selectedVideoObjectUrl) URL.revokeObjectURL(state.selectedVideoObjectUrl);
    state.selectedVideoObjectUrl = URL.createObjectURL(file);

    const mb = (file.size / (1024 * 1024)).toFixed(1);
    $('up-file-label').innerHTML = `<strong>${escapeHtml(file.name)}</strong> (${mb} MB)`;
    $('up-file-meta').textContent = 'Membaca resolusi & durasi video...';

    if (!$('up-title').value) {
      $('up-title').value = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').slice(0, 100);
    }

    const player = $('up-video-player');
    player.src = state.selectedVideoObjectUrl;
    player.classList.remove('hidden');
    $('up-preview-empty').classList.add('hidden');
    $('upload-result-box').classList.add('hidden');

    player.onloadedmetadata = () => {
      const w = player.videoWidth || 0;
      const h = player.videoHeight || 0;
      const dur = Math.round(player.duration || 0);
      const mins = Math.floor(dur / 60);
      const secs = String(dur % 60).padStart(2, '0');
      const isVertical = h > w;

      state.selectedVideoMeta = { width: w, height: h, duration: dur, isVertical };
      $('up-file-meta').textContent = `${w}×${h} • Durasi ${mins}:${secs} • ${mb} MB • ${isVertical ? 'Vertikal (Cocok untuk Shorts)' : 'Horizontal (Video Panjang)'}`;

      if (isVertical && dur > 0 && dur <= 180 && state.uploadFormat !== 'shorts') {
        setUploadFormat('shorts');
        toast('Video vertikal terdeteksi! Mode otomatis dialihkan ke YouTube Shorts.', 'info');
      } else {
        validateVideoAgainstFormat();
      }
    };
    updateUploadPreview();
  }

  $('up-thumb').onchange = () => {
    const f = $('up-thumb').files[0];
    if (!f) return;
    const url = URL.createObjectURL(f);
    $('up-thumb-preview-img').src = url;
    $('up-thumb-preview-img').classList.remove('hidden');
    $('up-thumb-placeholder').classList.add('hidden');
    $('btn-clear-thumb').classList.remove('hidden');
  };

  $('btn-clear-thumb').onclick = () => {
    $('up-thumb').value = '';
    $('up-thumb-preview-img').src = '';
    $('up-thumb-preview-img').classList.add('hidden');
    $('up-thumb-placeholder').classList.remove('hidden');
    $('btn-clear-thumb').classList.add('hidden');
  };

  $('btn-insert-shorts-tag').onclick = () => {
    const desc = $('up-desc').value;
    if (!desc.toLowerCase().includes('#shorts')) {
      $('up-desc').value = `${desc}${desc ? '\n\n' : ''}#Shorts`;
    }
    const tags = $('up-tags').value;
    if (!tags.toLowerCase().includes('shorts')) {
      $('up-tags').value = tags ? `${tags}, shorts` : 'shorts';
    }
    updateUploadPreview();
    toast('#Shorts ditambahkan ke deskripsi & tag!', 'success');
  };

  $('btn-apply-template').onclick = () => {
    const ch = state.channels.find((c) => c.id === $('up-channel').value);
    const niche = ch?.nicheTag || 'Kreator';
    const isShorts = state.uploadFormat === 'shorts';
    if (!$('up-desc').value) {
      $('up-desc').value = isShorts
        ? `Tonton sampai habis! Subscribe untuk video ${niche} lainnya.\n\n#Shorts #${niche.replace(/\s+/g, '')} #YouTubeShorts`
        : `Subscribe untuk video ${niche} terbaru lainnya!\n\nChapter:\n0:00 Pembuka\n1:00 Pembahasan Utama\n\n#${niche.replace(/\s+/g, '')} #YouTube`;
    }
    if (!$('up-tags').value) {
      $('up-tags').value = isShorts
        ? `${niche.toLowerCase()}, shorts, viral, 2026`
        : `${niche.toLowerCase()}, youtube, tutorial, 2026`;
    }
    updateUploadPreview();
    toast('Template SEO berhasil diterapkan!', 'success');
  };

  $('btn-copy-video-link').onclick = async () => {
    await navigator.clipboard.writeText($('upload-result-link').textContent).catch(() => {});
    toast('Link video YouTube berhasil disalin!', 'success');
  };

  $('upload-form').onsubmit = async (e) => {
    e.preventDefault();
    const channelId = $('up-channel').value;
    const file = state.selectedFile;
    if (!file || file.size === 0) {
      toast('Silakan pilih file video yang valid terlebih dahulu.', 'error');
      return;
    }

    const vis = getSelectedVisibility();
    const publishRaw = vis === 'schedule' ? $('up-publish-at').value : '';
    if (vis === 'schedule') {
      if (!publishRaw || Date.parse(publishRaw) <= Date.now() + 120_000) {
        toast('Untuk Jadwalkan Tayang, pilih tanggal & jam minimal 2 menit dari sekarang.', 'error');
        return;
      }
    }
    const privacyStatus = vis === 'schedule' ? 'private' : vis;
    const publishAt = publishRaw ? new Date(publishRaw).toISOString() : null;

    // Pastikan tag #Shorts ikut jika format Shorts
    let rawDesc = $('up-desc').value;
    let tags = $('up-tags').value.split(',').map((t) => t.trim()).filter(Boolean);
    if (state.uploadFormat === 'shorts') {
      if (!rawDesc.toLowerCase().includes('#shorts')) {
        rawDesc = `${rawDesc}${rawDesc ? '\n\n' : ''}#Shorts`;
      }
      if (!tags.some((t) => t.toLowerCase() === 'shorts')) {
        tags.unshift('shorts');
      }
    }

    const wrap = $('upload-progress-wrap');
    const fill = $('upload-progress-fill');
    const textEl = $('upload-progress-text');
    const pctEl = $('upload-progress-pct');
    wrap.classList.remove('hidden');
    $('upload-result-box').classList.add('hidden');

    if (state.demoMode || channelId.startsWith('demo-')) {
      let p = 0;
      const timer = setInterval(() => {
        p = Math.min(100, p + 25);
        fill.style.width = `${p}%`;
        pctEl.textContent = `${p}%`;
        textEl.textContent = p < 100
          ? `Simulasi Upload ${state.uploadFormat === 'shorts' ? 'Shorts' : 'Video Panjang'} (hubungkan akun YouTube asli untuk publish)...`
          : 'Simulasi Upload Demo Selesai!';
        if (p >= 100) {
          clearInterval(timer);
          const ch = state.channels.find((c) => c.id === channelId);
          if (ch) {
            ch.recentVideos.unshift({
              id: `demo-up-${Date.now()}`,
              title: $('up-title').value,
              duration: state.uploadFormat === 'shorts' ? '0:45' : '10:00',
              views: 0,
              likes: 0,
              comments: 0,
              engagementRate: 0,
              privacyStatus,
              publishAt,
              publishedAt: new Date().toISOString(),
              thumbnail: ch.recentVideos[0]?.thumbnail || '',
            });
            const demoProj = getProjectForChannel(ch);
            if (demoProj) {
              demoProj.usedUnits = Number(demoProj.usedUnits || 0) + ($('up-thumb')?.files?.[0] ? 1650 : 1600);
              recomputeDemoOAuthStats();
            }
            refreshDashboardData();
          }
          toast('Video ditambahkan ke Channel Demo! Hubungkan YouTube asli untuk upload live.', 'success');
        }
      }, 200);
      return;
    }

    try {
      $('btn-start-upload').disabled = true;
      textEl.textContent = '1/3 Menyiapkan sesi upload YouTube...';
      fill.style.width = '4%';
      pctEl.textContent = '4%';

      const session = await api('/api/videos/upload-session', {
        method: 'POST',
        body: JSON.stringify({
          channelId,
          title: $('up-title').value,
          description: rawDesc,
          tags,
          categoryId: $('up-category').value,
          privacyStatus,
          publishAt,
          madeForKids: $('up-kids').checked,
          fileSize: file.size,
          mimeType: file.type || 'video/mp4',
          fileName: file.name,
        }),
      });

      const uploadedVideo = await uploadVideoResumable(session.uploadUrl, file, (pct, sent, total) => {
        fill.style.width = `${pct}%`;
        pctEl.textContent = `${pct}%`;
        textEl.textContent = `2/3 Mengupload ke YouTube (${(sent / 1048576).toFixed(1)} / ${(total / 1048576).toFixed(1)} MB)...`;
      });

      const videoId = uploadedVideo?.id || '';
      const thumbFile = $('up-thumb').files[0];
      if (thumbFile && videoId) {
        textEl.textContent = '3/3 Memasang thumbnail kustom...';
        try {
          const buf = await thumbFile.arrayBuffer();
          const thumbRes = await fetch(
            `/api/videos/thumbnail?channelId=${encodeURIComponent(channelId)}&videoId=${encodeURIComponent(videoId)}`,
            {
              method: 'POST',
              headers: { 'Content-Type': thumbFile.type || 'image/jpeg' },
              body: buf,
            }
          );
          if (!thumbRes.ok) {
            const errBody = await thumbRes.json().catch(() => ({}));
            toast(`Video terupload, tapi thumbnail kustom dilewati: ${errBody.error || 'pastikan channel sudah verifikasi nomor HP di YouTube'}`, 'info');
          }
        } catch {
          toast('Video berhasil diupload, namun thumbnail kustom gagal dipasang.', 'info');
        }
      }

      textEl.textContent = `Selesai! Video berhasil diupload (${videoId || 'Siap'})`;
      toast('Video berhasil diupload ke YouTube!', 'success');

      if (videoId) {
        const ytLink = state.uploadFormat === 'shorts'
          ? `https://youtube.com/shorts/${videoId}`
          : `https://youtu.be/${videoId}`;
        $('upload-result-link').textContent = ytLink;
        $('btn-open-video-yt').href = ytLink;
        $('upload-result-box').classList.remove('hidden');
      }

      if (state.activeScheduleId) {
        await api(`/api/schedules/${encodeURIComponent(state.activeScheduleId)}`, {
          method: 'PATCH',
          body: JSON.stringify({ status: 'uploaded', videoId }),
        }).catch(() => {});
        const schItem = state.schedules.find((s) => s.id === state.activeScheduleId);
        if (schItem) {
          schItem.status = 'uploaded';
          schItem.videoId = videoId;
        }
        state.activeScheduleId = null;
      }

      // Kirim notifikasi + thumbnail ke Telegram jika diaktifkan
      const targetChannel = state.channels.find((c) => c.id === channelId);
      const notifyPayload = {
        channelTitle: targetChannel?.title || 'YouTube',
        videoTitle: $('up-title').value,
        videoId,
        privacyStatus,
        publishAt,
      };
      const notifyForm = new FormData();
      notifyForm.append('payload', JSON.stringify(notifyPayload));
      if (thumbFile) {
        notifyForm.append('thumbnail', thumbFile, thumbFile.name || 'thumbnail.jpg');
      }
      api('/api/telegram/upload-notify', {
        method: 'POST',
        body: notifyForm,
      }).catch(() => {});

      try {
        const [synced, projRes] = await Promise.all([
          api('/api/channels/sync-realtime', {
            method: 'POST',
            body: JSON.stringify({
              targetChannelId: channelId,
              channelId: state.selectedChannelFilter,
              days: state.daysFilter,
            }),
          }),
          api('/api/oauth-projects').catch(() => null),
        ]);
        state.channels = synced.channels || state.channels;
        state.dashboard = synced;
        if (projRes) applyOAuthBundle(projRes);
        renderAll();
      } catch {}
    } catch (err) {
      textEl.textContent = `Gagal: ${err.message}`;
      toast(err.message, 'error');
    } finally {
      $('btn-start-upload').disabled = false;
    }
  };

  $('schedule-form').onsubmit = async (e) => {
    e.preventDefault();
    const channelId = $('sch-channel').value;
    const ch = state.channels.find((c) => c.id === channelId);
    const item = {
      channelId,
      channelTitle: ch ? ch.title : 'Channel Mana Saja',
      format: $('sch-format').value === 'shorts' ? 'shorts' : 'long',
      title: $('sch-title').value,
      scheduledFor: $('sch-date').value,
      niche: $('sch-niche').value || 'Umum',
      notes: $('sch-notes').value || '',
      status: 'planned',
    };

    if (state.demoMode) {
      state.schedules.unshift({ id: `sch-${Date.now()}`, ...item });
      renderSchedules();
      $('schedule-form').reset();
      toast('Ditambahkan ke antrean jadwal konten', 'success');
      return;
    }

    try {
      const res = await api('/api/schedules', { method: 'POST', body: JSON.stringify(item) });
      state.schedules.unshift(res.item);
      renderSchedules();
      $('schedule-form').reset();
      toast('Jadwal berhasil disimpan ke Cloudflare KV!', 'success');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  $('edit-video-form').onsubmit = async (e) => {
    e.preventDefault();
    const channelId = $('ev-channel-id').value;
    const videoId = $('ev-video-id').value;
    const payload = {
      title: $('ev-title').value.trim(),
      description: $('ev-desc').value,
      privacyStatus: $('ev-privacy').value,
      tags: $('ev-tags').value.split(',').map((s) => s.trim()).filter(Boolean),
    };

    const applyLocalPatch = (updatedFromServer = null) => {
      const patchObj = {
        title: updatedFromServer?.snippet?.title || payload.title,
        description: updatedFromServer?.snippet?.description ?? payload.description,
        privacyStatus: updatedFromServer?.status?.privacyStatus || payload.privacyStatus,
        tags: updatedFromServer?.snippet?.tags || payload.tags,
      };
      const ch = state.channels.find((c) => c.id === channelId);
      const cachedVid = ch?.recentVideos?.find((x) => x.id === videoId);
      if (cachedVid) Object.assign(cachedVid, patchObj);
      if (state.channelVideosState.channelId === channelId) {
        const listVid = state.channelVideosState.videos.find((x) => x.id === videoId);
        if (listVid) Object.assign(listVid, patchObj);
        renderChannelVideosList();
      }
    };

    if (state.demoMode) {
      applyLocalPatch();
      closeModal('modal-edit-video');
      await refreshDashboardData();
      toast('Video diperbarui (Mode Demo)', 'success');
      return;
    }

    const saveBtn = $('btn-ev-save');
    try {
      if (saveBtn) {
        saveBtn.disabled = true;
        saveBtn.textContent = 'Menyimpan...';
      }
      const res = await api(`/api/videos/${encodeURIComponent(channelId)}/${encodeURIComponent(videoId)}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      applyLocalPatch(res.video);
      closeModal('modal-edit-video');
      await refreshDashboardData();
      toast('Video berhasil diperbarui di YouTube!', 'success');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      if (saveBtn) {
        saveBtn.disabled = false;
        saveBtn.textContent = 'Simpan Perubahan';
      }
    }
  };

  $('btn-ev-delete').onclick = async () => {
    const channelId = $('ev-channel-id').value;
    const videoId = $('ev-video-id').value;
    const delBtn = $('btn-ev-delete');
    if (delBtn) delBtn.disabled = true;
    try {
      const ok = await deleteChannelVideo(channelId, videoId);
      if (ok) closeModal('modal-edit-video');
    } finally {
      if (delBtn) delBtn.disabled = false;
    }
  };

  $('btn-export-csv').onclick = () => {
    const countries = state.dashboard?.countries || [];
    const lines = [
      'KodeNegara,NamaNegara,Tayangan,JamTonton,SubscriberBaru,EstimasiPenghasilanUSD,PorsiPersen',
      ...countries.map((c) => {
        const info = countryLabel(c.code);
        return `${c.code},"${info.name}",${c.views},${c.watchHours},${c.subsGained || 0},${c.revenue},${c.sharePercent || 0}`;
      }),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `creator-lndk99-analitik-negara-${state.daysFilter}h.csv`;
    a.click();
    toast('File CSV berhasil diunduh!', 'success');
  };

  $('btn-copy-redirect').onclick = async () => {
    const uri = $('redirect-uri-code').textContent;
    await navigator.clipboard.writeText(uri).catch(() => {});
    toast('Redirect URI berhasil disalin!', 'success');
  };

  $('settings-form').onsubmit = async (e) => {
    e.preventDefault();
    const patch = {
      currency: $('set-currency').value,
      usdToIdrRate: Number($('set-rate').value || 16200),
      targetAccountSlots: Number($('set-slots').value || 10),
      language: $('set-lang').value,
    };
    Object.assign(state, patch);
    renderAll();

    if (state.health?.ok && state.health?.kvBound) {
      try {
        await api('/api/settings', { method: 'PATCH', body: JSON.stringify(patch) });
      } catch {}
    }
    toast('Pengaturan berhasil disimpan!', 'success');
  };

  $('telegram-form').onsubmit = async (e) => {
    e.preventDefault();
    if (!state.health?.ok || !state.health?.kvBound) {
      toast('Pastikan Worker Cloudflare & ACCOUNTS_KV sudah terhubung.', 'error');
      return;
    }
    const payload = {
      telegramChatId: $('tg-chat-id').value.trim(),
      telegramAutoEvents: $('tg-auto-events').checked,
      telegramEnabled: $('tg-enabled').checked,
      telegramNotifyUpload: $('tg-notify-upload').checked,
    };
    const tokenVal = $('tg-bot-token').value.trim();
    if (tokenVal) payload.telegramBotToken = tokenVal;

    try {
      const res = await api('/api/settings', { method: 'PATCH', body: JSON.stringify(payload) });
      if (res.settings) {
        state.telegramAutoEvents = res.settings.telegramAutoEvents !== false;
        state.telegramEnabled = Boolean(res.settings.telegramEnabled);
        state.telegramNotifyUpload = res.settings.telegramNotifyUpload !== false;
        state.telegramChatId = res.settings.telegramChatId || '';
        state.hasTelegramToken = Boolean(res.settings.hasTelegramToken);
      }
      $('tg-bot-token').value = '';
      renderSettings();
      toast('Pengaturan Telegram berhasil disimpan & dienkripsi!', 'success');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  $('btn-tg-test').onclick = async () => {
    if (!state.health?.ok) {
      toast('Hanya bisa dijalankan di Cloudflare Worker yang aktif.', 'error');
      return;
    }
    try {
      toast('Mengirim pesan tes ke Telegram...');
      await api('/api/telegram/test', {
        method: 'POST',
        body: JSON.stringify({
          botToken: $('tg-bot-token').value.trim(),
          chatId: $('tg-chat-id').value.trim(),
        }),
      });
      toast('Pesan tes terkirim! Cek Telegram Anda.', 'success');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  $('btn-tg-report-now').onclick = async () => {
    if (!state.health?.ok) {
      toast('Hanya bisa dijalankan di Cloudflare Worker yang aktif.', 'error');
      return;
    }
    try {
      toast('Menyinkronkan channel & mengirim laporan ke Telegram...');
      const res = await api('/api/telegram/report-now', { method: 'POST' });
      state.lastTelegramReportAt = new Date().toISOString();
      renderSettings();
      toast(`Laporan harian (${res.channelCount || 0} channel) terkirim ke Telegram!`, 'success');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  // Kotak Masuk Komentar & Anti-Spam
  $('cmt-channel-filter').onchange = (e) => {
    state.commentsChannelFilter = e.target.value;
    if (!state.demoMode) {
      loadCommentsInbox({ showToast: false });
    } else {
      renderCommentsView();
    }
  };

  $('btn-cmt-refresh').onclick = () => loadCommentsInbox({ showToast: true });

  document.querySelectorAll('.cmt-tab-btn').forEach((btn) => {
    btn.onclick = () => {
      document.querySelectorAll('.cmt-tab-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.commentsFilter = btn.getAttribute('data-cmttab') || 'all';
      renderCommentsView();
    };
  });

  $('spam-keywords-form').onsubmit = async (e) => {
    e.preventDefault();
    const keywords = $('cmt-spam-keywords').value
      .split(',')
      .map((k) => k.trim().toLowerCase())
      .filter(Boolean);
    state.spamKeywords = keywords;

    if (!state.demoMode && state.health?.ok && state.health?.kvBound) {
      await api('/api/settings', {
        method: 'PATCH',
        body: JSON.stringify({ spamKeywords: keywords }),
      }).catch(() => {});
      await loadCommentsInbox({ showToast: false });
    } else {
      for (const c of state.comments) {
        const lower = String(c.text || '').toLowerCase();
        const hit = keywords.find((kw) => lower.includes(kw));
        if (/https?:\/\/\S+/i.test(lower)) {
          c.isSpam = true;
          c.spamReason = 'Mengandung link eksternal';
        } else if (hit) {
          c.isSpam = true;
          c.spamReason = `Kata kunci spam: "${hit}"`;
        }
      }
      renderCommentsView();
    }
    toast('Filter kata kunci anti-spam disimpan!', 'success');
  };

  $('btn-cmt-clean-spam').onclick = async () => {
    const banAuthor = $('cmt-ban-spammer').checked;
    const spamCount = state.comments.filter(
      (c) => c.isSpam && (state.commentsChannelFilter === 'all' || c.channelId === state.commentsChannelFilter)
    ).length;

    if (spamCount === 0) {
      toast('Tidak ada komentar spam yang terdeteksi.', 'info');
      return;
    }

    if (state.demoMode) {
      state.comments = state.comments.filter(
        (c) => !(c.isSpam && (state.commentsChannelFilter === 'all' || c.channelId === state.commentsChannelFilter))
      );
      renderCommentsView();
      toast(`Berhasil menghapus ${spamCount} komentar spam (Mode Demo)!`, 'success');
      return;
    }

    try {
      toast('Membersihkan komentar spam di YouTube...');
      const res = await api('/api/comments/auto-clean-spam', {
        method: 'POST',
        body: JSON.stringify({
          channelId: state.commentsChannelFilter,
          banAuthor,
          customKeywords: state.spamKeywords,
        }),
      });
      await loadCommentsInbox({ showToast: false });
      toast(`Selesai! ${res.cleanedCount || 0} komentar spam berhasil dihapus/disembunyikan.`, 'success');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  $('oauth-rotation-mode').onchange = async (e) => {
    const mode = e.target.value === 'round_robin' ? 'round_robin' : 'least_loaded';
    state.oauthRotationMode = mode;
    if (state.demoMode || !state.health?.kvBound) {
      renderOAuthProjectsPanel();
      toast('Strategi rotasi diperbarui!', 'success');
      return;
    }
    try {
      const res = await api('/api/settings', {
        method: 'PATCH',
        body: JSON.stringify({ oauthRotationMode: mode }),
      });
      applyOAuthBundle(res);
      renderOAuthProjectsPanel();
      toast('Strategi rotasi Multi Google Project disimpan!', 'success');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  $('oauth-project-form').onsubmit = async (e) => {
    e.preventDefault();
    const name = $('oauth-proj-name').value.trim();
    const clientId = $('oauth-proj-client-id').value.trim();
    const clientSecret = $('oauth-proj-client-secret').value.trim();
    const dailyQuotaLimit = Number($('oauth-proj-limit').value || 10000);

    if (!name || !clientId || !clientSecret) {
      toast('Nama Project, Client ID, dan Client Secret wajib diisi.', 'error');
      return;
    }

    if (state.demoMode) {
      state.oauthProjects.push({
        id: `demo-gcp-${Date.now()}`,
        name,
        clientId,
        maskedClientId: clientId.length > 24 ? `${clientId.slice(0, 12)}...${clientId.slice(-20)}` : clientId,
        isEnvDefault: false,
        enabled: true,
        hasClientSecret: true,
        dailyQuotaLimit,
        usedUnits: 0,
        remainingUnits: dailyQuotaLimit,
        channelCount: 0,
      });
      recomputeDemoOAuthStats();
      $('oauth-project-form').reset();
      $('oauth-proj-limit').value = '10000';
      renderAll();
      toast(`Project "${name}" ditambahkan (Mode Demo)!`, 'success');
      return;
    }

    try {
      const res = await api('/api/oauth-projects', {
        method: 'POST',
        body: JSON.stringify({ name, clientId, clientSecret, dailyQuotaLimit }),
      });
      applyOAuthBundle(res);
      $('oauth-project-form').reset();
      $('oauth-proj-limit').value = '10000';
      renderAll();
      toast(`Google Project "${name}" berhasil disimpan & dienkripsi!`, 'success');
    } catch (err) {
      toast(err.message, 'error');
    }
  };
}

function handleQueryNotices() {
  const params = new URLSearchParams(location.search);
  const connected = params.get('connected');
  const oauthProject = params.get('oauth_project');
  const err = params.get('oauth_error');
  if (connected) {
    toast(
      `Channel YouTube terhubung: ${connected}${oauthProject ? ` (via ${oauthProject})` : ''}`,
      'success'
    );
    history.replaceState({}, '', '/');
  } else if (err) {
    toast(`Error OAuth: ${err}`, 'error');
    history.replaceState({}, '', '/');
  }
}

bindEvents();
handleQueryNotices();
loadState();
