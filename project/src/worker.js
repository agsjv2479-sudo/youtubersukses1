import {
  encryptText,
  decryptText,
  signToken,
  verifyToken,
  timingSafeEqual,
  randomId,
} from './crypto.js';
import {
  isKvBound,
  getAllChannelRecords,
  getChannelRecord,
  saveChannelRecord,
  deleteChannelRecord,
  sanitizeChannelForClient,
  getSchedules,
  saveSchedules,
  getAppSettings,
  saveAppSettings,
  sanitizeSettingsForClient,
  getTelegramSnapshot,
  saveTelegramSnapshot,
} from './storage.js';
import {
  sendTelegramMessage,
  sendTelegramPhoto,
  generatePerformanceChartPng,
  buildDailyReportMessages,
  formatUploadNotificationHtml,
  formatNewVideoDetectedHtml,
  formatMilestoneHtml,
  formatChannelConnectedHtml,
  formatChannelErrorHtml,
  getWibClock,
} from './telegram.js';
import {
  buildGoogleAuthUrl,
  exchangeCodeForTokens,
  refreshAccessToken,
  fetchOwnedChannels,
  fetchChannelVideos,
  fetchChannelVideosPage,
  fetchChannelLatestComments,
  fetchChannelCommentThreads,
  replyToYouTubeComment,
  moderateYouTubeComment,
  fetchChannelAnalytics,
  initiateResumableUpload,
  uploadThumbnailToYouTube,
  updateYouTubeVideo,
  deleteYouTubeVideo,
  MONETARY_SCOPE,
} from './youtube.js';

const SESSION_COOKIE = 'lndk99_session';
const OAUTH_STATE_COOKIE = 'lndk99_oauth_state';

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}

function errorJson(message, status = 400, code = 'BAD_REQUEST', extra = {}) {
  return json({ ok: false, error: message, code, ...extra }, status);
}

function parseCookies(request) {
  const header = request.headers.get('Cookie') || '';
  const map = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx > -1) {
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      map[k] = decodeURIComponent(v);
    }
  }
  return map;
}

function makeCookie(name, value, { maxAge = 3600, secure = true, httpOnly = true, sameSite = 'Lax', path = '/' } = {}) {
  const parts = [`${name}=${encodeURIComponent(value)}`, `Path=${path}`, `Max-Age=${maxAge}`, `SameSite=${sameSite}`];
  if (httpOnly) parts.push('HttpOnly');
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

function getOrigin(request, env) {
  if (env.APP_URL) return env.APP_URL.replace(/\/+$/, '');
  return new URL(request.url).origin;
}

function getAdminPassword(env) {
  if (env && env.ADMIN_PASSWORD !== undefined) return String(env.ADMIN_PASSWORD);
  return 'agung192700';
}

function getEncryptionSecret(env) {
  return env.TOKEN_ENCRYPTION_KEY || env.GOOGLE_CLIENT_SECRET || getAdminPassword(env) || 'fallback-dev-key-change-in-prod';
}

function isSecureRequest(request) {
  return new URL(request.url).protocol === 'https:';
}

async function isAuthenticated(request, env) {
  const adminPassword = getAdminPassword(env);
  if (!adminPassword) return true;
  const cookies = parseCookies(request);
  const token = cookies[SESSION_COOKIE];
  if (!token) return false;
  const payload = await verifyToken(token, getEncryptionSecret(env));
  return Boolean(payload && payload.role === 'admin');
}

async function requireAuth(request, env) {
  const ok = await isAuthenticated(request, env);
  if (!ok) {
    return errorJson('Authentication required', 401, 'UNAUTHORIZED');
  }
  return null;
}

function getPacificQuotaDate() {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(new Date());
  } catch {
    return new Date(Date.now() - 8 * 3600 * 1000).toISOString().slice(0, 10);
  }
}

function maskClientId(clientId) {
  const str = String(clientId || '').trim();
  if (str.length <= 24) return str;
  return `${str.slice(0, 12)}...${str.slice(-24)}`;
}

async function resolveOAuthProjects(env, settings = null) {
  const resolvedSettings = settings || (isKvBound(env) ? await getAppSettings(env) : {});
  const secret = getEncryptionSecret(env);
  const disabledIds = new Set(Array.isArray(resolvedSettings.envOAuthDisabledIds) ? resolvedSettings.envOAuthDisabledIds : []);
  const envLimits = resolvedSettings.envDailyQuotaLimits || {};
  const projects = [];

  if (env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) {
    projects.push({
      id: 'env-default',
      name: env.GOOGLE_PROJECT_NAME || 'Project Utama (Cloudflare Env)',
      clientId: String(env.GOOGLE_CLIENT_ID).trim(),
      clientSecret: String(env.GOOGLE_CLIENT_SECRET).trim(),
      isEnvDefault: true,
      enabled: resolvedSettings.envOAuthEnabled !== false && !disabledIds.has('env-default'),
      dailyQuotaLimit: Math.max(1000, Number(envLimits['env-default'] || resolvedSettings.envDailyQuotaLimit || 10000)),
      createdAt: null,
    });
  }

  // Dukungan tambahan via Cloudflare Environment Secrets (0 kuota write KV!):
  // GOOGLE_CLIENT_ID_2 + GOOGLE_CLIENT_SECRET_2 (opsional GOOGLE_PROJECT_NAME_2) s/d _20
  for (let i = 2; i <= 20; i += 1) {
    const cid = env[`GOOGLE_CLIENT_ID_${i}`];
    const csec = env[`GOOGLE_CLIENT_SECRET_${i}`];
    if (!cid || !csec) continue;
    const pid = `env-${i}`;
    projects.push({
      id: pid,
      name: env[`GOOGLE_PROJECT_NAME_${i}`] || `Project ${i} (Cloudflare Env)`,
      clientId: String(cid).trim(),
      clientSecret: String(csec).trim(),
      isEnvDefault: true,
      enabled: !disabledIds.has(pid),
      dailyQuotaLimit: Math.max(1000, Number(envLimits[pid] || 10000)),
      createdAt: null,
    });
  }

  for (const item of resolvedSettings.oauthProjects || []) {
    if (!item || !item.id || !item.clientId) continue;
    let clientSecret = '';
    if (item.encryptedClientSecret) {
      clientSecret = (await decryptText(item.encryptedClientSecret, secret)) || '';
    }
    projects.push({
      id: item.id,
      name: item.name || 'Google Project OAuth',
      clientId: String(item.clientId).trim(),
      clientSecret: String(clientSecret).trim(),
      isEnvDefault: false,
      enabled: item.enabled !== false && Boolean(clientSecret),
      dailyQuotaLimit: Math.max(1000, Number(item.dailyQuotaLimit || 10000)),
      createdAt: item.createdAt || null,
    });
  }
  return projects;
}

function getProjectDailyUsedUnits(settings, projectId) {
  const todayPt = getPacificQuotaDate();
  const entry = settings?.oauthQuotaUsage?.[projectId];
  if (!entry || entry.date !== todayPt) return 0;
  return Math.max(0, Number(entry.usedUnits || 0));
}

function enrichOAuthProjectsForClient(projects, settings, records = []) {
  const channelCounts = new Map();
  for (const ch of records) {
    const pid = ch.oauthProjectId || 'env-default';
    channelCounts.set(pid, (channelCounts.get(pid) || 0) + 1);
  }
  return projects.map((p) => {
    const usedUnits = getProjectDailyUsedUnits(settings, p.id);
    const limit = Math.max(1000, Number(p.dailyQuotaLimit || 10000));
    return {
      id: p.id,
      name: p.name,
      clientId: p.clientId,
      maskedClientId: maskClientId(p.clientId),
      isEnvDefault: Boolean(p.isEnvDefault),
      enabled: Boolean(p.enabled),
      hasClientSecret: Boolean(p.clientSecret),
      dailyQuotaLimit: limit,
      usedUnits,
      remainingUnits: Math.max(0, limit - usedUnits),
      channelCount: channelCounts.get(p.id) || 0,
      createdAt: p.createdAt || null,
    };
  });
}

function pickRotatedOAuthProject(projects, settings, records = [], requestedProjectId = 'auto') {
  const active = projects.filter((p) => p.enabled && p.clientId && p.clientSecret);
  if (requestedProjectId && requestedProjectId !== 'auto') {
    const chosen = projects.find((p) => p.id === requestedProjectId);
    if (!chosen || !chosen.enabled || !chosen.clientSecret) {
      throw new Error('Google Project OAuth yang dipilih tidak aktif atau kredensialnya tidak valid.');
    }
    return chosen;
  }
  if (active.length === 0) {
    throw new Error('Belum ada Google Project OAuth aktif. Tambahkan Client ID & Secret di Pengaturan atau Cloudflare Secrets.');
  }

  const enriched = enrichOAuthProjectsForClient(active, settings, records);
  const mode = settings?.oauthRotationMode === 'round_robin' ? 'round_robin' : 'least_loaded';

  let pickedId = active[0].id;
  if (mode === 'round_robin') {
    const idx = Math.abs(Number(settings?.oauthRoundRobinIndex || 0)) % enriched.length;
    let candidate = enriched[idx];
    if (candidate.remainingUnits < 1650) {
      const fallback = enriched.find((p) => p.remainingUnits >= 1650);
      if (fallback) candidate = fallback;
    }
    pickedId = candidate.id;
  } else {
    const sorted = [...enriched].sort((a, b) => {
      const ratioA = a.usedUnits / Math.max(1, a.dailyQuotaLimit);
      const ratioB = b.usedUnits / Math.max(1, b.dailyQuotaLimit);
      if (Math.abs(ratioA - ratioB) > 0.02) return ratioA - ratioB;
      if (a.channelCount !== b.channelCount) return a.channelCount - b.channelCount;
      return 0;
    });
    pickedId = sorted[0].id;
  }
  return active.find((p) => p.id === pickedId) || active[0];
}

async function resolveProjectForRecord(env, record, settings = null) {
  const resolvedSettings = settings || (isKvBound(env) ? await getAppSettings(env) : {});
  const projects = await resolveOAuthProjects(env, resolvedSettings);
  const targetId = record?.oauthProjectId || 'env-default';
  const match = projects.find((p) => p.id === targetId && p.clientId && p.clientSecret);
  if (match) return match;
  const envProj = projects.find((p) => p.id === 'env-default' && p.clientId && p.clientSecret);
  if (envProj) return envProj;
  if (env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) {
    return {
      id: 'env-default',
      name: 'Project Utama (Cloudflare Env)',
      clientId: env.GOOGLE_CLIENT_ID,
      clientSecret: env.GOOGLE_CLIENT_SECRET,
    };
  }
  throw new Error('Kredensial Google Project OAuth untuk channel ini tidak ditemukan. Cek Pengaturan Multi Project OAuth.');
}

async function recordOAuthQuotaUsage(env, projectId = 'env-default', units = 0, { advanceRoundRobin = false } = {}) {
  if (!isKvBound(env) || (!units && !advanceRoundRobin)) return;
  try {
    const settings = await getAppSettings(env);
    const todayPt = getPacificQuotaDate();
    const prevUsage = settings.oauthQuotaUsage || {};
    const cur = prevUsage[projectId];
    const baseUsed = cur && cur.date === todayPt ? Number(cur.usedUnits || 0) : 0;
    const patch = {};
    if (units > 0) {
      patch.oauthQuotaUsage = {
        ...prevUsage,
        [projectId]: { date: todayPt, usedUnits: baseUsed + Number(units) },
      };
    }
    if (advanceRoundRobin) {
      patch.oauthRoundRobinIndex = Number(settings.oauthRoundRobinIndex || 0) + 1;
    }
    if (Object.keys(patch).length > 0) {
      await saveAppSettings(env, patch);
    }
  } catch {}
}

async function buildOAuthSettingsBundle(env, settings = null, records = null) {
  const rawSettings = settings || (isKvBound(env) ? await getAppSettings(env) : {});
  const chRecords = records || (isKvBound(env) ? await getAllChannelRecords(env) : []);
  const resolvedProjects = await resolveOAuthProjects(env, rawSettings);
  const enrichedProjects = enrichOAuthProjectsForClient(resolvedProjects, rawSettings, chRecords);
  let recommendedNextProjectId = null;
  try {
    recommendedNextProjectId = pickRotatedOAuthProject(resolvedProjects, rawSettings, chRecords, 'auto').id;
  } catch {}
  const activeCount = enrichedProjects.filter((p) => p.enabled && p.hasClientSecret).length;
  const sanitized = sanitizeSettingsForClient(rawSettings, env);
  return {
    settings: {
      ...sanitized,
      oauthProjects: enrichedProjects,
      oauthRotationMode: rawSettings.oauthRotationMode === 'round_robin' ? 'round_robin' : 'least_loaded',
      recommendedNextProjectId,
      quotaDatePt: getPacificQuotaDate(),
    },
    resolvedProjects,
    enrichedProjects,
    recommendedNextProjectId,
    activeProjectCount: activeCount,
  };
}

function getOAuthStatus(env) {
  return {
    oauthConfigured: Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET),
    kvBound: isKvBound(env),
    encryptionKeyConfigured: Boolean(env.TOKEN_ENCRYPTION_KEY),
    authRequired: Boolean(getAdminPassword(env)),
  };
}

async function ensureFreshAccessToken(env, record, { skipKvCache = false } = {}) {
  const now = Date.now();
  if (record.accessToken && record.accessTokenExpiresAt && record.accessTokenExpiresAt - 60_000 > now) {
    return {
      accessToken: record.accessToken,
      updatedRecord: record,
      oauthProjectId: record.oauthProjectId || 'env-default',
    };
  }

  if (!record.encryptedRefreshToken) {
    throw new Error('Channel has no refresh token. Please reconnect the YouTube account.');
  }

  const secret = getEncryptionSecret(env);
  const refreshToken = await decryptText(record.encryptedRefreshToken, secret);
  if (!refreshToken) {
    throw new Error('Could not decrypt refresh token. Check TOKEN_ENCRYPTION_KEY or reconnect account.');
  }

  const project = await resolveProjectForRecord(env, record);
  const tokenData = await refreshAccessToken({
    refreshToken,
    clientId: project.clientId,
    clientSecret: project.clientSecret,
  });

  const updatedRecord = {
    ...record,
    oauthProjectId: project.id,
    oauthProjectName: project.name,
    accessToken: tokenData.access_token,
    accessTokenExpiresAt: now + Number(tokenData.expires_in || 3500) * 1000,
    status: 'live',
    lastError: null,
  };
  // Cache access token di KV bersifat opsional; jangan gagalkan request jika kuota write KV penuh
  if (!skipKvCache) {
    try {
      await saveChannelRecord(env, updatedRecord);
    } catch {}
  }
  return {
    accessToken: updatedRecord.accessToken,
    updatedRecord,
    oauthProjectId: project.id,
  };
}

async function syncSingleChannel(env, record, days = 30, { saveOnlyIfChanged = false } = {}) {
  try {
    const { accessToken, updatedRecord } = await ensureFreshAccessToken(env, record, { skipKvCache: true });

    const ownedChannels = await fetchOwnedChannels(accessToken);
    const ytChannel = ownedChannels.find((c) => c.id === record.id) || ownedChannels[0];

    const uploadsPlaylistId =
      ytChannel?.contentDetails?.relatedPlaylists?.uploads || record.uploadsPlaylistId || '';

    const [recentVideos, analytics] = await Promise.all([
      fetchChannelVideos(accessToken, uploadsPlaylistId, 20),
      fetchChannelAnalytics(accessToken, {
        days,
        tryMonetary: record.hasMonetaryScope !== false,
      }),
    ]);

    const stats = ytChannel?.statistics || record.statistics || {};
    const liveViewCount = Number(stats.viewCount || 0);
    const prevPeriodViews = record.analytics?.periodTotals?.views;
    const nextPeriodViews = analytics?.periodTotals?.views;
    const analyticsChanged = prevPeriodViews === undefined || nextPeriodViews !== prevPeriodViews;
    const nextBaselineLifetime = analyticsChanged
      ? liveViewCount
      : Number(record.analyticsBaselineLifetimeViews ?? liveViewCount);

    const nextStats = {
      subscriberCount: Number(stats.subscriberCount || 0),
      viewCount: liveViewCount,
      videoCount: Number(stats.videoCount || 0),
      hiddenSubscriberCount: Boolean(stats.hiddenSubscriberCount),
    };

    const nextRecord = {
      ...updatedRecord,
      title: ytChannel?.snippet?.title || updatedRecord.title,
      handle: ytChannel?.snippet?.customUrl || updatedRecord.handle || '',
      description: ytChannel?.snippet?.description || updatedRecord.description || '',
      country: ytChannel?.snippet?.country || updatedRecord.country || '',
      thumbnail:
        ytChannel?.snippet?.thumbnails?.medium?.url ||
        ytChannel?.snippet?.thumbnails?.default?.url ||
        updatedRecord.thumbnail ||
        '',
      uploadsPlaylistId,
      statistics: nextStats,
      analytics,
      analyticsBaselineLifetimeViews: nextBaselineLifetime,
      recentVideos,
      status: 'live',
      lastSyncedAt: new Date().toISOString(),
      lastError: null,
    };

    const prevSavedMs = Date.parse(record.lastSyncedAt || '') || 0;
    const hasMeaningfulChange =
      record.status !== 'live' ||
      nextStats.subscriberCount !== Number(record.statistics?.subscriberCount || 0) ||
      nextStats.videoCount !== Number(record.statistics?.videoCount || 0) ||
      Math.abs(nextStats.viewCount - Number(record.statistics?.viewCount || 0)) >= 25 ||
      (recentVideos?.[0]?.id || '') !== (record.recentVideos?.[0]?.id || '') ||
      analyticsChanged ||
      Date.now() - prevSavedMs > 2 * 60 * 60 * 1000;

    if (!saveOnlyIfChanged || hasMeaningfulChange) {
      try {
        await saveChannelRecord(env, nextRecord);
      } catch (kvErr) {
        if (!saveOnlyIfChanged) throw kvErr;
      }
    }
    return nextRecord;
  } catch (err) {
    const failedRecord = {
      ...record,
      status: 'error',
      lastError: err.message || 'Sync failed',
    };
    if (isKvBound(env) && record.status !== 'error') {
      try {
        await saveChannelRecord(env, failedRecord);
      } catch {}
    }
    throw err;
  }
}

async function syncChannelRealtime(env, record, { fetchComments = false } = {}) {
  const { accessToken, updatedRecord } = await ensureFreshAccessToken(env, record);
  const ownedChannels = await fetchOwnedChannels(accessToken);
  const ytChannel = ownedChannels.find((c) => c.id === record.id) || ownedChannels[0];
  const uploadsPlaylistId =
    ytChannel?.contentDetails?.relatedPlaylists?.uploads || record.uploadsPlaylistId || '';

  const [recentVideos, latestComments] = await Promise.all([
    fetchChannelVideos(accessToken, uploadsPlaylistId, 20),
    fetchComments ? fetchChannelLatestComments(accessToken, record.id, 6) : Promise.resolve(null),
  ]);
  const stats = ytChannel?.statistics || record.statistics || {};
  const liveViewCount = Number(stats.viewCount || 0);

  const prevLatestId = record.recentVideos?.[0]?.id || '';
  const nextLatestId = recentVideos?.[0]?.id || '';
  const prevSavedMs = Date.parse(record.lastKvPersistedAt || record.lastSyncedAt || '') || 0;
  const shouldPersistChannel =
    (nextLatestId && nextLatestId !== prevLatestId) ||
    Date.now() - prevSavedMs > 30 * 60 * 1000;

  const nextRecord = {
    ...updatedRecord,
    title: ytChannel?.snippet?.title || updatedRecord.title,
    handle: ytChannel?.snippet?.customUrl || updatedRecord.handle || '',
    thumbnail:
      ytChannel?.snippet?.thumbnails?.medium?.url ||
      ytChannel?.snippet?.thumbnails?.default?.url ||
      updatedRecord.thumbnail ||
      '',
    uploadsPlaylistId,
    statistics: {
      subscriberCount: Number(stats.subscriberCount || 0),
      viewCount: liveViewCount,
      videoCount: Number(stats.videoCount || 0),
      hiddenSubscriberCount: Boolean(stats.hiddenSubscriberCount),
    },
    recentVideos,
    ...(latestComments !== null ? { latestComments } : {}),
    status: 'live',
    lastSyncedAt: new Date().toISOString(),
    lastKvPersistedAt: shouldPersistChannel ? new Date().toISOString() : (record.lastKvPersistedAt || record.lastSyncedAt || null),
    lastError: null,
  };

  // Hemat kuota write KV: hanya simpan ke KV jika ada video baru atau sudah > 30 menit
  if (shouldPersistChannel) {
    try {
      await saveChannelRecord(env, nextRecord);
    } catch {}
  }
  return nextRecord;
}

function calcPercentDelta(current, previous) {
  if (!previous && !current) return 0;
  if (!previous) return current > 0 ? 100 : 0;
  return Number((((current - previous) / Math.abs(previous)) * 100).toFixed(2));
}

function buildDashboardPayload(channels, { channelId = 'all', days = 30 } = {}) {
  const selected =
    channelId && channelId !== 'all'
      ? channels.filter((c) => c.id === channelId)
      : channels;

  let totalSubscribers = 0;
  let totalLifetimeViews = 0;
  let periodViews = 0;
  let realtimeUnprocessedViews = 0;
  let recentPeriodVideosViews = 0;
  let periodWatchHours = 0;
  let periodRevenue = 0;
  let periodNetSubs = 0;

  let prevViews = 0;
  let prevWatchHours = 0;
  let prevRevenue = 0;
  let prevNetSubs = 0;

  const cutoffMs = Date.now() - days * 24 * 3600 * 1000;
  const dailyMap = new Map();
  const countryMap = new Map();
  const trafficMap = new Map();
  const recentVideos = [];

  for (const ch of selected) {
    const stats = ch.statistics || {};
    const chLifetimeViews = Number(stats.viewCount || 0);
    totalSubscribers += Number(stats.subscriberCount || 0);
    totalLifetimeViews += chLifetimeViews;

    const baseline = Number(ch.analyticsBaselineLifetimeViews ?? chLifetimeViews);
    if (chLifetimeViews > baseline) {
      realtimeUnprocessedViews += chLifetimeViews - baseline;
    }

    const a = ch.analytics || {};
    const pt = a.periodTotals || {};
    const pp = a.previousPeriod || {};

    periodViews += Number(pt.views || 0);
    periodWatchHours += Number(pt.watchHours || 0);
    periodRevenue += Number(pt.revenue || 0);
    periodNetSubs += Number(pt.netSubs || 0);

    prevViews += Number(pp.views || 0);
    prevWatchHours += Number(pp.watchHours || 0);
    prevRevenue += Number(pp.revenue || 0);
    prevNetSubs += Number(pp.netSubs || 0);

    for (const d of a.daily || []) {
      const existing = dailyMap.get(d.date) || {
        date: d.date,
        views: 0,
        watchHours: 0,
        netSubs: 0,
        subsGained: 0,
        revenue: 0,
      };
      existing.views += Number(d.views || 0);
      existing.watchHours += Number(d.watchHours || 0);
      existing.netSubs += Number(d.netSubs || 0);
      existing.subsGained += Number(d.subsGained || 0);
      existing.revenue += Number(d.revenue || 0);
      dailyMap.set(d.date, existing);
    }

    for (const c of a.countries || []) {
      const existing = countryMap.get(c.code) || {
        code: c.code,
        views: 0,
        watchHours: 0,
        subsGained: 0,
        revenue: 0,
      };
      existing.views += Number(c.views || 0);
      existing.watchHours += Number(c.watchHours || 0);
      existing.subsGained += Number(c.subsGained || 0);
      existing.revenue += Number(c.revenue || 0);
      countryMap.set(c.code, existing);
    }

    for (const t of a.trafficSources || []) {
      const existing = trafficMap.get(t.source) || {
        source: t.source,
        views: 0,
        watchHours: 0,
      };
      existing.views += Number(t.views || 0);
      existing.watchHours += Number(t.watchHours || 0);
      trafficMap.set(t.source, existing);
    }

    for (const v of ch.recentVideos || []) {
      const pubMs = Date.parse(v.publishedAt || '');
      if (!Number.isNaN(pubMs) && pubMs >= cutoffMs) {
        recentPeriodVideosViews += Number(v.views || 0);
      }
      recentVideos.push({
        ...v,
        channelId: ch.id,
        channelTitle: ch.title,
        channelThumbnail: ch.thumbnail,
      });
    }
  }

  const daily = [...dailyMap.values()]
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-days)
    .map((d) => ({
      ...d,
      watchHours: Number(d.watchHours.toFixed(1)),
      revenue: Number(d.revenue.toFixed(2)),
    }));

  const countries = [...countryMap.values()]
    .sort((a, b) => b.views - a.views)
    .map((c) => ({
      ...c,
      watchHours: Number(c.watchHours.toFixed(1)),
      revenue: Number(c.revenue.toFixed(2)),
      sharePercent: periodViews > 0 ? Number(((c.views / periodViews) * 100).toFixed(1)) : 0,
    }));

  const trafficSources = [...trafficMap.values()]
    .sort((a, b) => b.views - a.views)
    .map((t) => ({
      ...t,
      watchHours: Number(t.watchHours.toFixed(1)),
    }));

  recentVideos.sort((a, b) => String(b.publishedAt || '').localeCompare(String(a.publishedAt || '')));

  // Gabungkan data Analytics dengan views real-time agar lonjakan views langsung terlihat tanpa menunggu delay Analytics 48 jam
  const livePeriodViews = Math.min(
    totalLifetimeViews > 0 ? Math.max(totalLifetimeViews, recentPeriodVideosViews) : Number.MAX_SAFE_INTEGER,
    Math.max(periodViews + realtimeUnprocessedViews, recentPeriodVideosViews)
  );
  const combinedViewsDisplay = livePeriodViews > 0 ? livePeriodViews : totalLifetimeViews;

  // Jika ada views real-time hari ini yang belum masuk ke Analytics API, tambahkan ke titik hari ini di grafik
  const todayYmd = new Date().toISOString().slice(0, 10);
  if (daily.length > 0 && (realtimeUnprocessedViews > 0 || (periodViews === 0 && recentPeriodVideosViews > 0))) {
    const boostViews = realtimeUnprocessedViews > 0 ? realtimeUnprocessedViews : recentPeriodVideosViews;
    const lastIdx = daily.length - 1;
    if (daily[lastIdx].date === todayYmd) {
      daily[lastIdx] = { ...daily[lastIdx], views: daily[lastIdx].views + boostViews };
    } else {
      daily.push({
        date: todayYmd,
        views: boostViews,
        watchHours: 0,
        netSubs: 0,
        subsGained: 0,
        revenue: 0,
      });
      if (daily.length > days) daily.shift();
    }
  }

  const subsDeltaPercent =
    totalSubscribers > 0 && periodNetSubs !== 0
      ? Number(((periodNetSubs / Math.max(totalSubscribers - periodNetSubs, 1)) * 100).toFixed(2))
      : calcPercentDelta(periodNetSubs, prevNetSubs);

  return {
    channelCount: selected.length,
    totalConnectedChannels: channels.length,
    summary: {
      totalSubscribers,
      combinedViews: combinedViewsDisplay,
      lifetimeViews: totalLifetimeViews,
      periodViews: combinedViewsDisplay,
      watchHours: Number(periodWatchHours.toFixed(1)),
      estimatedRevenue: Number(periodRevenue.toFixed(2)),
      periodNetSubs,
      deltas: {
        subscribers: subsDeltaPercent,
        views: calcPercentDelta(combinedViewsDisplay, prevViews),
        watchHours: calcPercentDelta(periodWatchHours, prevWatchHours),
        revenue: calcPercentDelta(periodRevenue, prevRevenue),
      },
    },
    daily,
    countries,
    trafficSources,
    recentVideos: recentVideos.slice(0, 24),
  };
}

async function resolveTelegramConfig(env) {
  const settings = await getAppSettings(env);
  let botToken = env.TELEGRAM_BOT_TOKEN || '';
  if (!botToken && settings.encryptedTelegramToken) {
    botToken = await decryptText(settings.encryptedTelegramToken, getEncryptionSecret(env));
  }
  const chatId = settings.telegramChatId || env.TELEGRAM_CHAT_ID || '';
  return { settings, botToken, chatId };
}

const SUB_MILESTONES = [
  1000, 5000, 10000, 25000, 50000, 100000, 250000, 500000,
  1000000, 2000000, 5000000, 10000000,
];

function crossedMilestone(prevSubs, nextSubs) {
  for (let i = SUB_MILESTONES.length - 1; i >= 0; i--) {
    const m = SUB_MILESTONES[i];
    if (prevSubs < m && nextSubs >= m) return m;
  }
  return null;
}

async function runDailyTelegramReport(env, { syncFirst = true } = {}) {
  const { settings, botToken, chatId } = await resolveTelegramConfig(env);
  if (!botToken || !chatId) {
    throw new Error('Bot Token atau Chat ID Telegram belum dikonfigurasi.');
  }

  let records = isKvBound(env) ? await getAllChannelRecords(env) : [];
  if (syncFirst && records.length > 0) {
    for (let i = 0; i < records.length; i += 1) {
      try {
        records[i] = await syncSingleChannel(env, records[i], 30, { saveOnlyIfChanged: true });
      } catch {
        // Error dicatat di record.lastError untuk dilaporkan di Telegram
      }
    }
  }

  const dashboard = buildDashboardPayload(records, { channelId: 'all', days: 30 });
  const { caption, extraText } = buildDailyReportMessages({ channels: records, dashboard, settings });
  const chartBlob = await generatePerformanceChartPng({ channels: records, dashboard, settings });

  await sendTelegramPhoto({
    botToken,
    chatId,
    photoBlob: chartBlob,
    caption,
    extraText,
    fileName: 'creator-lndk99-laporan-harian.png',
  });

  if (isKvBound(env)) {
    const clock = getWibClock();
    try {
      await saveAppSettings(env, {
        lastTelegramReportAt: new Date().toISOString(),
        lastDailyReportDateWib: clock.date,
      });
    } catch {}
  }
  return { sent: true, channelCount: records.length };
}

async function runAutoSyncAndNotify(env) {
  const { settings, botToken, chatId } = await resolveTelegramConfig(env);
  if (!isKvBound(env)) return { synced: 0 };

  let records = await getAllChannelRecords(env);
  if (records.length === 0) return { synced: 0 };

  const prevSnap = (await getTelegramSnapshot(env)) || {};

  const freshRecords = [];
  for (const rec of records) {
    try {
      const updated = await syncSingleChannel(env, rec, 30, { saveOnlyIfChanged: true });
      freshRecords.push(updated);
    } catch (err) {
      freshRecords.push({ ...rec, status: 'error', lastError: err.message });
      if (settings.telegramAutoEvents && botToken && chatId && prevSnap[rec.id]?.status !== 'error') {
        await sendTelegramMessage({
          botToken,
          chatId,
          text: formatChannelErrorHtml({ channelTitle: rec.title, errorMessage: err.message }),
        }).catch(() => {});
      }
    }
  }

  records = freshRecords;
  const nextSnap = {};

  for (const ch of records) {
    const stats = ch.statistics || {};
    const subs = Number(stats.subscriberCount || 0);
    const views = Number(stats.viewCount || 0);
    const videoIds = (ch.recentVideos || []).map((v) => v.id);
    nextSnap[ch.id] = { subs, views, videoIds, status: ch.status || 'live' };

    const prev = prevSnap[ch.id];
    if (!prev || !settings.telegramAutoEvents || !botToken || !chatId) continue;

    // 1. Deteksi video baru yang terbit
    const prevSet = new Set(prev.videoIds || []);
    const newVideos = (ch.recentVideos || []).filter((v) => !prevSet.has(v.id)).slice(0, 2);
    for (const v of newVideos) {
      const thumbUrl = v.thumbnail || `https://i.ytimg.com/vi/${encodeURIComponent(v.id)}/hqdefault.jpg`;
      await sendTelegramPhoto({
        botToken,
        chatId,
        photoUrl: thumbUrl,
        caption: formatNewVideoDetectedHtml({ channelTitle: ch.title, video: v }),
      }).catch(() => {});
    }

    // 2. Deteksi milestone subscriber atau lonjakan views >= 5.000
    const milestone = crossedMilestone(prev.subs || 0, subs);
    const viewGain = views - (prev.views || 0);
    if (milestone || viewGain >= 5000) {
      const dash = buildDashboardPayload([ch], { channelId: ch.id, days: 30 });
      const chartBlob = await generatePerformanceChartPng({
        channels: [ch],
        dashboard: dash,
        settings,
        titleOverride: `${ch.title} • Update Performa`,
      });
      await sendTelegramPhoto({
        botToken,
        chatId,
        photoBlob: chartBlob,
        caption: formatMilestoneHtml({
          channelTitle: ch.title,
          milestoneSubs: milestone,
          currentSubs: subs,
          viewGain: viewGain >= 5000 ? viewGain : 0,
        }),
        fileName: 'milestone.png',
      }).catch(() => {});
    }
  }

  if (JSON.stringify(prevSnap) !== JSON.stringify(nextSnap)) {
    try {
      await saveTelegramSnapshot(env, nextSnap);
    } catch {}
  }
  return { synced: records.length };
}

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(
      (async () => {
        const { settings, botToken, chatId } = await resolveTelegramConfig(env);
        if (!botToken || !chatId) return;

        let didSync = false;
        if (settings.telegramAutoEvents) {
          await runAutoSyncAndNotify(env);
          didSync = true;
        }

        // Kirim laporan harian otomatis pukul 21:00 WIB (sekali per hari)
        const clock = getWibClock();
        if (settings.telegramEnabled && clock.hour >= 21 && settings.lastDailyReportDateWib !== clock.date) {
          await runDailyTelegramReport(env, { syncFirst: !didSync });
        }
      })()
    );
  },

  async fetch(request, env) {
    const url = new URL(request.url);
    const { pathname } = url;

    if (!pathname.startsWith('/api/')) {
      return env.ASSETS.fetch(request);
    }

    try {
      // 1. Health & configuration status (publicly readable so login screen knows authRequired)
      if (pathname === '/api/health' && request.method === 'GET') {
        const status = getOAuthStatus(env);
        const authed = await isAuthenticated(request, env);
        const channels = authed && status.kvBound ? await getAllChannelRecords(env) : [];
        let settings = null;
        let oauthConfigured = status.oauthConfigured;
        let oauthProjectCount = status.oauthConfigured ? 1 : 0;
        if (authed) {
          const bundle = await buildOAuthSettingsBundle(env, null, channels);
          settings = bundle.settings;
          oauthProjectCount = bundle.activeProjectCount;
          oauthConfigured = oauthProjectCount > 0;
        }
        const origin = getOrigin(request, env);
        return json({
          ok: true,
          ...status,
          oauthConfigured,
          oauthProjectCount,
          authenticated: authed,
          channelCount: channels.length,
          redirectUri: `${origin}/api/auth/callback`,
          settings,
        });
      }

      // 2. Admin password login/logout
      if (pathname === '/api/auth/login' && request.method === 'POST') {
        const adminPassword = getAdminPassword(env);
        if (!adminPassword) {
          return json({ ok: true, authenticated: true });
        }
        const body = await request.json().catch(() => ({}));
        if (!timingSafeEqual(body.password || '', adminPassword)) {
          return errorJson('Kata sandi salah. Silakan coba lagi.', 401, 'INVALID_CREDENTIALS');
        }
        const token = await signToken(
          { role: 'admin', exp: Date.now() + 7 * 24 * 3600 * 1000 },
          getEncryptionSecret(env)
        );
        return json(
          { ok: true, authenticated: true },
          200,
          {
            'Set-Cookie': makeCookie(SESSION_COOKIE, token, {
              maxAge: 7 * 24 * 3600,
              secure: isSecureRequest(request),
            }),
          }
        );
      }

      if (pathname === '/api/auth/logout' && request.method === 'POST') {
        return json(
          { ok: true },
          200,
          {
            'Set-Cookie': makeCookie(SESSION_COOKIE, '', {
              maxAge: 0,
              secure: isSecureRequest(request),
            }),
          }
        );
      }

      // 3. OAuth Callback (must verify CSRF state cookie + auth)
      if (pathname === '/api/auth/callback' && request.method === 'GET') {
        const authErr = await requireAuth(request, env);
        if (authErr) {
          return Response.redirect(`${getOrigin(request, env)}/?oauth_error=unauthorized`, 302);
        }

        const errParam = url.searchParams.get('error');
        if (errParam) {
          return Response.redirect(
            `${getOrigin(request, env)}/?oauth_error=${encodeURIComponent(errParam)}`,
            302
          );
        }

        const code = url.searchParams.get('code');
        const stateParam = url.searchParams.get('state');
        const cookies = parseCookies(request);
        const stateCookie = cookies[OAUTH_STATE_COOKIE];

        const verifiedState = stateCookie
          ? await verifyToken(stateCookie, getEncryptionSecret(env))
          : null;

        if (!code || !stateParam || !verifiedState || verifiedState.nonce !== stateParam) {
          return Response.redirect(`${getOrigin(request, env)}/?oauth_error=invalid_state`, 302);
        }

        if (!isKvBound(env)) {
          return Response.redirect(`${getOrigin(request, env)}/?oauth_error=kv_not_bound`, 302);
        }

        const origin = getOrigin(request, env);
        const redirectUri = `${origin}/api/auth/callback`;

        try {
          const appSettings = await getAppSettings(env);
          const allProjects = await resolveOAuthProjects(env, appSettings);
          const chosenProject =
            allProjects.find((p) => p.id === (verifiedState.projectId || 'env-default')) ||
            allProjects.find((p) => p.id === 'env-default') ||
            allProjects[0];

          if (!chosenProject || !chosenProject.clientId || !chosenProject.clientSecret) {
            throw new Error('Kredensial Google Project OAuth tidak ditemukan.');
          }

          const tokens = await exchangeCodeForTokens({
            code,
            clientId: chosenProject.clientId,
            clientSecret: chosenProject.clientSecret,
            redirectUri,
          });

          const ownedChannels = await fetchOwnedChannels(tokens.access_token);
          if (!ownedChannels.length) {
            return Response.redirect(`${getOrigin(request, env)}/?oauth_error=no_youtube_channel`, 302);
          }

          const secret = getEncryptionSecret(env);
          const grantedScopes = String(tokens.scope || '').split(/\s+/).filter(Boolean);
          const hasMonetaryScope = grantedScopes.includes(MONETARY_SCOPE);

          const connectedTitles = [];
          for (const ch of ownedChannels) {
            const existing = await getChannelRecord(env, ch.id);
            const encryptedRefresh = tokens.refresh_token
              ? await encryptText(tokens.refresh_token, secret)
              : existing?.encryptedRefreshToken || '';

            const record = {
              id: ch.id,
              title: ch.snippet?.title || 'YouTube Channel',
              handle: ch.snippet?.customUrl || '',
              description: ch.snippet?.description || '',
              country: ch.snippet?.country || '',
              thumbnail:
                ch.snippet?.thumbnails?.medium?.url ||
                ch.snippet?.thumbnails?.default?.url ||
                '',
              uploadsPlaylistId: ch.contentDetails?.relatedPlaylists?.uploads || '',
              nicheTag: existing?.nicheTag || 'General',
              notes: existing?.notes || '',
              monetizedOverride: existing?.monetizedOverride,
              oauthProjectId: chosenProject.id,
              oauthProjectName: chosenProject.name,
              encryptedRefreshToken: encryptedRefresh,
              accessToken: tokens.access_token,
              accessTokenExpiresAt: Date.now() + Number(tokens.expires_in || 3500) * 1000,
              scopes: grantedScopes,
              hasMonetaryScope,
              connectedAt: existing?.connectedAt || new Date().toISOString(),
              lastSyncedAt: null,
              status: 'live',
              statistics: {
                subscriberCount: Number(ch.statistics?.subscriberCount || 0),
                viewCount: Number(ch.statistics?.viewCount || 0),
                videoCount: Number(ch.statistics?.videoCount || 0),
                hiddenSubscriberCount: Boolean(ch.statistics?.hiddenSubscriberCount),
              },
              analytics: existing?.analytics || null,
              recentVideos: existing?.recentVideos || [],
            };

            let finalRecord = record;
            try {
              finalRecord = await syncSingleChannel(env, record, 30);
            } catch {
              // Keep channel connected even if analytics takes a moment
              await saveChannelRecord(env, record);
            }
            connectedTitles.push(finalRecord.title);

            // Kirim notifikasi Telegram jika channel baru berhasil dihubungkan
            try {
              const { settings, botToken, chatId } = await resolveTelegramConfig(env);
              if (settings.telegramAutoEvents && botToken && chatId) {
                const dash = buildDashboardPayload([finalRecord], { channelId: finalRecord.id, days: 30 });
                const chartBlob = await generatePerformanceChartPng({
                  channels: [finalRecord],
                  dashboard: dash,
                  settings,
                  titleOverride: `Channel Terhubung: ${finalRecord.title}`,
                });
                await sendTelegramPhoto({
                  botToken,
                  chatId,
                  photoBlob: chartBlob,
                  photoUrl: finalRecord.thumbnail || '',
                  caption: formatChannelConnectedHtml({ channel: finalRecord }),
                  fileName: 'channel-connected.png',
                });
              }
            } catch {}
          }

          await recordOAuthQuotaUsage(env, chosenProject.id, 10, { advanceRoundRobin: true });

          return new Response(null, {
            status: 302,
            headers: {
              Location: `${origin}/?connected=${encodeURIComponent(connectedTitles.join(', '))}&oauth_project=${encodeURIComponent(chosenProject.name)}`,
              'Set-Cookie': makeCookie(OAUTH_STATE_COOKIE, '', {
                maxAge: 0,
                secure: isSecureRequest(request),
              }),
            },
          });
        } catch (err) {
          const msg = String(err?.message || 'oauth_failed');
          const friendly = /kv put\(\)\s*limit exceeded/i.test(msg)
            ? 'Kuota tulis gratis Cloudflare KV (1.000 put/hari) hari ini sudah habis. Coba hubungkan lagi setelah reset otomatis besok pukul 07:00 WIB (00:00 UTC).'
            : msg;
          return Response.redirect(
            `${origin}/?oauth_error=${encodeURIComponent(friendly)}`,
            302
          );
        }
      }

      // All endpoints below require authentication if ADMIN_PASSWORD is set
      const authErr = await requireAuth(request, env);
      if (authErr) return authErr;

      // 4. Start Google OAuth Connect Flow (mendukung rotasi Multi Google Project)
      if (pathname === '/api/auth/google' && request.method === 'GET') {
        if (!isKvBound(env)) {
          return errorJson(
            'ACCOUNTS_KV namespace is not bound in wrangler.toml / Cloudflare Dashboard.',
            400,
            'KV_NOT_BOUND'
          );
        }
        const appSettings = await getAppSettings(env);
        const projects = await resolveOAuthProjects(env, appSettings);
        const records = await getAllChannelRecords(env);
        const requestedProjectId = url.searchParams.get('projectId') || 'auto';

        let chosenProject;
        try {
          chosenProject = pickRotatedOAuthProject(projects, appSettings, records, requestedProjectId);
        } catch (err) {
          return errorJson(err.message, 400, 'OAUTH_NOT_CONFIGURED');
        }

        const includeMonetary = url.searchParams.get('monetary') !== '0';
        const nonce = randomId(18);
        const stateToken = await signToken(
          {
            nonce,
            projectId: chosenProject.id,
            projectName: chosenProject.name,
            exp: Date.now() + 10 * 60 * 1000,
          },
          getEncryptionSecret(env)
        );
        const redirectUri = `${getOrigin(request, env)}/api/auth/callback`;
        const authUrl = buildGoogleAuthUrl({
          clientId: chosenProject.clientId,
          redirectUri,
          state: nonce,
          includeMonetary,
        });

        return json(
          {
            ok: true,
            authUrl,
            selectedProject: { id: chosenProject.id, name: chosenProject.name },
          },
          200,
          {
            'Set-Cookie': makeCookie(OAUTH_STATE_COOKIE, stateToken, {
              maxAge: 600,
              secure: isSecureRequest(request),
            }),
          }
        );
      }

      // 4B. Kelola Multi Google Project OAuth
      if (pathname === '/api/oauth-projects' && request.method === 'GET') {
        const bundle = await buildOAuthSettingsBundle(env);
        return json({
          ok: true,
          projects: bundle.enrichedProjects,
          rotationMode: bundle.settings.oauthRotationMode,
          recommendedNextProjectId: bundle.recommendedNextProjectId,
          quotaDatePt: bundle.settings.quotaDatePt,
        });
      }

      if (pathname === '/api/oauth-projects' && request.method === 'POST') {
        if (!isKvBound(env)) return errorJson('ACCOUNTS_KV not bound', 400, 'KV_NOT_BOUND');
        const body = await request.json().catch(() => null);
        const name = String(body?.name || '').trim().slice(0, 60);
        const clientId = String(body?.clientId || '').trim();
        const clientSecret = String(body?.clientSecret || '').trim();
        const dailyQuotaLimit = Math.min(Math.max(Number(body?.dailyQuotaLimit || 10000), 1000), 5000000);

        if (!name || !clientId || !clientSecret) {
          return errorJson('Nama Project, Client ID, dan Client Secret wajib diisi.', 400);
        }

        const settings = await getAppSettings(env);
        const existingList = Array.isArray(settings.oauthProjects) ? settings.oauthProjects : [];
        const resolvedExisting = await resolveOAuthProjects(env, settings);
        if (resolvedExisting.some((p) => String(p.clientId || '').trim() === clientId)) {
          return errorJson('Client ID ini sudah terdaftar di daftar Google Project OAuth.', 400);
        }

        const encryptedClientSecret = await encryptText(clientSecret, getEncryptionSecret(env));
        const newProj = {
          id: `gcp_${randomId(6)}`,
          name,
          clientId,
          encryptedClientSecret,
          dailyQuotaLimit,
          enabled: true,
          createdAt: new Date().toISOString(),
        };

        const saved = await saveAppSettings(env, {
          oauthProjects: [...existingList, newProj],
        });
        const bundle = await buildOAuthSettingsBundle(env, saved);
        return json({ ok: true, projectId: newProj.id, ...bundle });
      }

      const oauthProjMatch = pathname.match(/^\/api\/oauth-projects\/([^/]+)$/);
      if (oauthProjMatch && request.method === 'PATCH') {
        if (!isKvBound(env)) return errorJson('ACCOUNTS_KV not bound', 400, 'KV_NOT_BOUND');
        const projId = decodeURIComponent(oauthProjMatch[1]);
        const body = await request.json().catch(() => ({}));
        const settings = await getAppSettings(env);
        const patch = {};

        if (body.resetQuotaCounter) {
          const prevUsage = { ...(settings.oauthQuotaUsage || {}) };
          delete prevUsage[projId];
          patch.oauthQuotaUsage = prevUsage;
        }

        if (projId === 'env-default' || /^env-\d+$/.test(projId)) {
          const disabledSet = new Set(Array.isArray(settings.envOAuthDisabledIds) ? settings.envOAuthDisabledIds : []);
          if (typeof body.enabled === 'boolean') {
            if (body.enabled) disabledSet.delete(projId);
            else disabledSet.add(projId);
            patch.envOAuthDisabledIds = [...disabledSet];
            if (projId === 'env-default') patch.envOAuthEnabled = body.enabled;
          }
          if (body.dailyQuotaLimit && Number(body.dailyQuotaLimit) >= 1000) {
            const limitVal = Math.min(Number(body.dailyQuotaLimit), 5000000);
            patch.envDailyQuotaLimits = { ...(settings.envDailyQuotaLimits || {}), [projId]: limitVal };
            if (projId === 'env-default') patch.envDailyQuotaLimit = limitVal;
          }
        } else {
          const existingList = Array.isArray(settings.oauthProjects) ? settings.oauthProjects : [];
          let found = false;
          const nextList = [];
          for (const item of existingList) {
            if (item.id !== projId) {
              nextList.push(item);
              continue;
            }
            found = true;
            const nextItem = { ...item };
            if (body.name !== undefined && String(body.name).trim()) {
              nextItem.name = String(body.name).trim().slice(0, 60);
            }
            if (body.clientId !== undefined && String(body.clientId).trim()) {
              nextItem.clientId = String(body.clientId).trim();
            }
            if (body.clientSecret !== undefined && String(body.clientSecret).trim()) {
              nextItem.encryptedClientSecret = await encryptText(
                String(body.clientSecret).trim(),
                getEncryptionSecret(env)
              );
            }
            if (typeof body.enabled === 'boolean') nextItem.enabled = body.enabled;
            if (body.dailyQuotaLimit && Number(body.dailyQuotaLimit) >= 1000) {
              nextItem.dailyQuotaLimit = Math.min(Number(body.dailyQuotaLimit), 5000000);
            }
            nextList.push(nextItem);
          }
          if (!found) return errorJson('Google Project OAuth tidak ditemukan.', 404, 'NOT_FOUND');
          patch.oauthProjects = nextList;
        }

        const saved = await saveAppSettings(env, patch);
        const bundle = await buildOAuthSettingsBundle(env, saved);
        return json({ ok: true, ...bundle });
      }

      if (oauthProjMatch && request.method === 'DELETE') {
        if (!isKvBound(env)) return errorJson('ACCOUNTS_KV not bound', 400, 'KV_NOT_BOUND');
        const projId = decodeURIComponent(oauthProjMatch[1]);
        if (projId === 'env-default' || /^env-\d+$/.test(projId)) {
          return errorJson('Project dari Cloudflare Env Secrets dikelola lewat Cloudflare Dashboard Secrets. Gunakan tombol Nonaktifkan bila perlu.', 400);
        }
        const settings = await getAppSettings(env);
        const nextList = (settings.oauthProjects || []).filter((p) => p.id !== projId);
        const nextUsage = { ...(settings.oauthQuotaUsage || {}) };
        delete nextUsage[projId];
        const saved = await saveAppSettings(env, {
          oauthProjects: nextList,
          oauthQuotaUsage: nextUsage,
        });
        const bundle = await buildOAuthSettingsBundle(env, saved);
        return json({ ok: true, deleted: projId, ...bundle });
      }

      // 5. Channels CRUD & Sync
      if (pathname === '/api/channels' && request.method === 'GET') {
        if (!isKvBound(env)) {
          return json({ ok: true, kvBound: false, channels: [] });
        }
        const records = await getAllChannelRecords(env);
        return json({
          ok: true,
          kvBound: true,
          channels: records.map(sanitizeChannelForClient),
        });
      }

      if (pathname === '/api/channels/sync-realtime' && request.method === 'POST') {
        if (!isKvBound(env)) {
          return errorJson('ACCOUNTS_KV not bound', 400, 'KV_NOT_BOUND');
        }
        const body = await request.json().catch(() => ({}));
        const channelId = body.channelId || 'all';
        const targetChannelId = body.targetChannelId || '';
        const days = Math.min(Math.max(Number(body.days || 30), 7), 90);
        const records = await getAllChannelRecords(env);
        const toSync = targetChannelId
          ? records.filter((rec) => rec.id === targetChannelId)
          : records;
        const settled = await Promise.allSettled(toSync.map((rec) => syncChannelRealtime(env, rec)));
        const syncedMap = new Map();
        toSync.forEach((rec, i) => {
          syncedMap.set(rec.id, settled[i].status === 'fulfilled' ? settled[i].value : rec);
        });
        const fresh = records.map((rec) => syncedMap.get(rec.id) || rec);
        const dashboard = buildDashboardPayload(fresh, { channelId, days });
        return json({
          ok: true,
          ...dashboard,
          channels: fresh.map(sanitizeChannelForClient),
        });
      }

      if (pathname === '/api/channels/sync' && request.method === 'POST') {
        if (!isKvBound(env)) {
          return errorJson('ACCOUNTS_KV not bound', 400, 'KV_NOT_BOUND');
        }
        const body = await request.json().catch(() => ({}));
        const days = Math.min(Math.max(Number(body.days || 30), 7), 90);
        const records = await getAllChannelRecords(env);
        const results = [];
        for (const rec of records) {
          try {
            const updated = await syncSingleChannel(env, rec, days);
            results.push({ id: rec.id, ok: true, title: updated.title });
          } catch (err) {
            results.push({ id: rec.id, ok: false, title: rec.title, error: err.message });
          }
        }
        const fresh = await getAllChannelRecords(env);
        return json({
          ok: true,
          results,
          channels: fresh.map(sanitizeChannelForClient),
        });
      }

      const channelSyncMatch = pathname.match(/^\/api\/channels\/([^/]+)\/sync$/);
      if (channelSyncMatch && request.method === 'POST') {
        const channelId = decodeURIComponent(channelSyncMatch[1]);
        const record = await getChannelRecord(env, channelId);
        if (!record) return errorJson('Channel not found', 404, 'NOT_FOUND');
        const body = await request.json().catch(() => ({}));
        const days = Math.min(Math.max(Number(body.days || 30), 7), 90);
        const updated = await syncSingleChannel(env, record, days);
        return json({ ok: true, channel: sanitizeChannelForClient(updated) });
      }

      const channelMatch = pathname.match(/^\/api\/channels\/([^/]+)$/);
      if (channelMatch && request.method === 'PATCH') {
        const channelId = decodeURIComponent(channelMatch[1]);
        const record = await getChannelRecord(env, channelId);
        if (!record) return errorJson('Channel not found', 404, 'NOT_FOUND');
        const body = await request.json().catch(() => ({}));
        const next = {
          ...record,
          nicheTag: body.nicheTag !== undefined ? String(body.nicheTag).slice(0, 40) : record.nicheTag,
          notes: body.notes !== undefined ? String(body.notes).slice(0, 500) : record.notes,
          monetizedOverride: body.monetizedOverride !== undefined ? body.monetizedOverride : record.monetizedOverride,
        };
        await saveChannelRecord(env, next);
        return json({ ok: true, channel: sanitizeChannelForClient(next) });
      }

      if (channelMatch && request.method === 'DELETE') {
        const channelId = decodeURIComponent(channelMatch[1]);
        await deleteChannelRecord(env, channelId);
        return json({ ok: true, deleted: channelId });
      }

      // 6. Aggregated Dashboard & Analytics
      if (pathname === '/api/dashboard' && request.method === 'GET') {
        const channelId = url.searchParams.get('channelId') || 'all';
        const days = Math.min(Math.max(Number(url.searchParams.get('days') || 30), 7), 90);
        const records = isKvBound(env) ? await getAllChannelRecords(env) : [];
        const dashboard = buildDashboardPayload(records, { channelId, days });
        return json({
          ok: true,
          ...dashboard,
          channels: records.map(sanitizeChannelForClient),
        });
      }

      // 7. Video Upload Session (Direct Resumable Upload Browser -> YouTube)
      if (pathname === '/api/videos/upload-session' && request.method === 'POST') {
        if (!isKvBound(env)) return errorJson('ACCOUNTS_KV not bound', 400, 'KV_NOT_BOUND');
        const body = await request.json().catch(() => null);
        if (!body || !body.channelId || !body.title) {
          return errorJson('channelId and title are required', 400);
        }
        const record = await getChannelRecord(env, body.channelId);
        if (!record) return errorJson('Target channel not found', 404, 'NOT_FOUND');

        const { accessToken, oauthProjectId } = await ensureFreshAccessToken(env, record);
        const origin = request.headers.get('Origin') || getOrigin(request, env);
        const uploadUrl = await initiateResumableUpload(accessToken, {
          ...body,
          origin,
        });

        await recordOAuthQuotaUsage(env, oauthProjectId || record.oauthProjectId || 'env-default', 1600);
        return json({ ok: true, uploadUrl, channelId: record.id, oauthProjectId });
      }

      // Fallback upload relay (8MB chunks) if direct browser PUT encounters CORS/extension block
      if (pathname === '/api/videos/upload-proxy' && request.method === 'PUT') {
        const uploadUrl = request.headers.get('X-YouTube-Upload-Url');
        if (!uploadUrl || !uploadUrl.startsWith('https://www.googleapis.com/upload/')) {
          return errorJson('Invalid X-YouTube-Upload-Url', 400);
        }
        const chunkBuf = await request.arrayBuffer();
        const contentType = request.headers.get('Content-Type') || 'video/mp4';
        const contentRange = request.headers.get('Content-Range');
        const forwardHeaders = {
          'Content-Type': contentType,
          'Content-Length': String(chunkBuf.byteLength),
        };
        if (contentRange) forwardHeaders['Content-Range'] = contentRange;

        const ytRes = await fetch(uploadUrl, {
          method: 'PUT',
          headers: forwardHeaders,
          body: chunkBuf,
        });
        const text = await ytRes.text();
        let data = null;
        try {
          data = text ? JSON.parse(text) : {};
        } catch {
          data = { raw: text };
        }
        return json(
          {
            ok: ytRes.ok || ytRes.status === 308,
            status: ytRes.status,
            range: ytRes.headers.get('Range') || null,
            data,
          },
          ytRes.status === 308 ? 200 : ytRes.status
        );
      }

      // 8. Thumbnail Upload
      if (pathname === '/api/videos/thumbnail' && request.method === 'POST') {
        const channelId = url.searchParams.get('channelId');
        const videoId = url.searchParams.get('videoId');
        if (!channelId || !videoId) {
          return errorJson('channelId and videoId query params required', 400);
        }
        const record = await getChannelRecord(env, channelId);
        if (!record) return errorJson('Channel not found', 404, 'NOT_FOUND');
        const { accessToken, oauthProjectId } = await ensureFreshAccessToken(env, record);
        const imgBuf = await request.arrayBuffer();
        const mimeType = request.headers.get('Content-Type') || 'image/jpeg';
        const result = await uploadThumbnailToYouTube(accessToken, videoId, imgBuf, mimeType);
        await recordOAuthQuotaUsage(env, oauthProjectId || record.oauthProjectId || 'env-default', 50);
        return json({ ok: true, result });
      }

      // 9. Video list / update / delete
      const videoListMatch = pathname.match(/^\/api\/videos\/([^/]+)$/);
      if (videoListMatch && request.method === 'GET') {
        const channelId = decodeURIComponent(videoListMatch[1]);
        const record = await getChannelRecord(env, channelId);
        if (!record) return errorJson('Channel not found', 404, 'NOT_FOUND');
        const pageToken = url.searchParams.get('pageToken') || '';
        const limit = Math.min(Math.max(Number(url.searchParams.get('limit') || 50), 1), 50);

        const { accessToken } = await ensureFreshAccessToken(env, record);
        let uploadsPlaylistId = record.uploadsPlaylistId || '';
        let liveStats = record.statistics || {};

        if (!uploadsPlaylistId || !pageToken) {
          try {
            const owned = await fetchOwnedChannels(accessToken);
            const ytCh = owned.find((c) => c.id === record.id) || owned[0];
            if (ytCh) {
              uploadsPlaylistId = ytCh.contentDetails?.relatedPlaylists?.uploads || uploadsPlaylistId;
              liveStats = {
                subscriberCount: Number(ytCh.statistics?.subscriberCount ?? liveStats.subscriberCount ?? 0),
                viewCount: Number(ytCh.statistics?.viewCount ?? liveStats.viewCount ?? 0),
                videoCount: Number(ytCh.statistics?.videoCount ?? liveStats.videoCount ?? 0),
                hiddenSubscriberCount: Boolean(ytCh.statistics?.hiddenSubscriberCount),
              };
            }
          } catch {}
        }

        const page = await fetchChannelVideosPage(accessToken, uploadsPlaylistId, {
          maxResults: limit,
          pageToken,
        });
        const totalVideoCount = Math.max(
          Number(liveStats.videoCount || 0),
          Number(page.totalResults || 0),
          page.videos.length
        );

        if (!pageToken) {
          try {
            await saveChannelRecord(env, {
              ...record,
              uploadsPlaylistId,
              statistics: { ...liveStats, videoCount: totalVideoCount },
              recentVideos: page.videos.slice(0, 20),
            });
          } catch {}
        }

        return json({
          ok: true,
          videos: page.videos,
          nextPageToken: page.nextPageToken,
          totalResults: totalVideoCount,
          videoCount: totalVideoCount,
        });
      }

      const videoItemMatch = pathname.match(/^\/api\/videos\/([^/]+)\/([^/]+)$/);
      if (videoItemMatch && request.method === 'PATCH') {
        const channelId = decodeURIComponent(videoItemMatch[1]);
        const videoId = decodeURIComponent(videoItemMatch[2]);
        const record = await getChannelRecord(env, channelId);
        if (!record) return errorJson('Channel not found', 404, 'NOT_FOUND');
        const body = await request.json().catch(() => ({}));
        const { accessToken, oauthProjectId } = await ensureFreshAccessToken(env, record);
        const updated = await updateYouTubeVideo(accessToken, { videoId, ...body });

        const nextVideos = (record.recentVideos || []).map((v) =>
          v.id === videoId
            ? {
                ...v,
                title: updated?.snippet?.title || body.title || v.title,
                description: updated?.snippet?.description ?? body.description ?? v.description,
                tags: updated?.snippet?.tags || body.tags || v.tags,
                privacyStatus: updated?.status?.privacyStatus || body.privacyStatus || v.privacyStatus,
              }
            : v
        );
        try {
          await saveChannelRecord(env, { ...record, recentVideos: nextVideos });
        } catch {}
        await recordOAuthQuotaUsage(env, oauthProjectId || record.oauthProjectId || 'env-default', 50);

        return json({ ok: true, video: updated });
      }

      if (videoItemMatch && request.method === 'DELETE') {
        const channelId = decodeURIComponent(videoItemMatch[1]);
        const videoId = decodeURIComponent(videoItemMatch[2]);
        const record = await getChannelRecord(env, channelId);
        if (!record) return errorJson('Channel not found', 404, 'NOT_FOUND');
        const { accessToken, oauthProjectId } = await ensureFreshAccessToken(env, record);
        const result = await deleteYouTubeVideo(accessToken, videoId);
        const nextVideos = (record.recentVideos || []).filter((v) => v.id !== videoId);
        const nextVideoCount = Math.max(0, Number(record.statistics?.videoCount || nextVideos.length) - 1);
        try {
          await saveChannelRecord(env, {
            ...record,
            statistics: { ...(record.statistics || {}), videoCount: nextVideoCount },
            recentVideos: nextVideos,
          });
        } catch {}
        await recordOAuthQuotaUsage(env, oauthProjectId || record.oauthProjectId || 'env-default', 50);
        return json({ ok: true, ...result, videoCount: nextVideoCount });
      }

      // 10. Content Scheduler Slots & Templates
      if (pathname === '/api/schedules' && request.method === 'GET') {
        const schedules = await getSchedules(env);
        return json({ ok: true, schedules });
      }

      if (pathname === '/api/schedules' && request.method === 'POST') {
        if (!isKvBound(env)) return errorJson('ACCOUNTS_KV not bound', 400, 'KV_NOT_BOUND');
        const body = await request.json().catch(() => null);
        if (!body || !body.title) return errorJson('Judul rencana video wajib diisi', 400);
        const schedules = await getSchedules(env);
        const item = {
          id: randomId(8),
          channelId: body.channelId || 'all',
          channelTitle: body.channelTitle || 'Channel Mana Saja',
          format: body.format === 'shorts' ? 'shorts' : 'long',
          title: String(body.title).slice(0, 120),
          description: String(body.description || '').slice(0, 2000),
          scheduledFor: body.scheduledFor || new Date().toISOString(),
          niche: body.niche || 'Umum',
          tags: Array.isArray(body.tags) ? body.tags : [],
          categoryId: String(body.categoryId || '22'),
          status: body.status || 'planned',
          videoId: body.videoId || '',
          notes: body.notes || '',
          createdAt: new Date().toISOString(),
        };
        schedules.unshift(item);
        await saveSchedules(env, schedules.slice(0, 100));
        return json({ ok: true, item });
      }

      const scheduleItemMatch = pathname.match(/^\/api\/schedules\/([^/]+)$/);
      if (scheduleItemMatch && request.method === 'PATCH') {
        if (!isKvBound(env)) return errorJson('ACCOUNTS_KV not bound', 400, 'KV_NOT_BOUND');
        const id = decodeURIComponent(scheduleItemMatch[1]);
        const body = await request.json().catch(() => ({}));
        const schedules = await getSchedules(env);
        let updatedItem = null;
        const nextList = schedules.map((s) => {
          if (s.id !== id) return s;
          updatedItem = {
            ...s,
            status: body.status || s.status,
            videoId: body.videoId !== undefined ? body.videoId : s.videoId,
            title: body.title !== undefined ? String(body.title).slice(0, 120) : s.title,
            scheduledFor: body.scheduledFor !== undefined ? body.scheduledFor : s.scheduledFor,
            format: body.format === 'shorts' || body.format === 'long' ? body.format : s.format,
          };
          return updatedItem;
        });
        if (!updatedItem) return errorJson('Jadwal tidak ditemukan', 404, 'NOT_FOUND');
        await saveSchedules(env, nextList);
        return json({ ok: true, item: updatedItem });
      }

      if (scheduleItemMatch && request.method === 'DELETE') {
        if (!isKvBound(env)) return errorJson('ACCOUNTS_KV not bound', 400, 'KV_NOT_BOUND');
        const id = decodeURIComponent(scheduleItemMatch[1]);
        const schedules = await getSchedules(env);
        await saveSchedules(env, schedules.filter((s) => s.id !== id));
        return json({ ok: true, deleted: id });
      }

      // 11. Settings
      if (pathname === '/api/settings' && request.method === 'GET') {
        const bundle = await buildOAuthSettingsBundle(env);
        return json({ ok: true, settings: bundle.settings });
      }

      if (pathname === '/api/settings' && request.method === 'PATCH') {
        if (!isKvBound(env)) return errorJson('ACCOUNTS_KV not bound', 400, 'KV_NOT_BOUND');
        const body = await request.json().catch(() => ({}));
        const allowed = {};
        if (body.currency === 'USD' || body.currency === 'IDR') allowed.currency = body.currency;
        if (body.usdToIdrRate && Number(body.usdToIdrRate) > 0) allowed.usdToIdrRate = Number(body.usdToIdrRate);
        if (body.targetAccountSlots && Number(body.targetAccountSlots) > 0) {
          allowed.targetAccountSlots = Math.min(Number(body.targetAccountSlots), 100);
        }
        if (body.language === 'en' || body.language === 'id') allowed.language = body.language;
        if (body.oauthRotationMode === 'least_loaded' || body.oauthRotationMode === 'round_robin') {
          allowed.oauthRotationMode = body.oauthRotationMode;
        }
        if (typeof body.telegramEnabled === 'boolean') allowed.telegramEnabled = body.telegramEnabled;
        if (typeof body.telegramAutoEvents === 'boolean') allowed.telegramAutoEvents = body.telegramAutoEvents;
        if (typeof body.telegramNotifyUpload === 'boolean') allowed.telegramNotifyUpload = body.telegramNotifyUpload;
        if (body.telegramChatId !== undefined) allowed.telegramChatId = String(body.telegramChatId).trim();
        if (body.telegramBotToken && String(body.telegramBotToken).trim()) {
          allowed.encryptedTelegramToken = await encryptText(
            String(body.telegramBotToken).trim(),
            getEncryptionSecret(env)
          );
        }
        if (Array.isArray(body.spamKeywords)) {
          allowed.spamKeywords = body.spamKeywords
            .map((k) => String(k || '').trim().toLowerCase())
            .filter(Boolean)
            .slice(0, 100);
        }
        const saved = await saveAppSettings(env, allowed);
        const bundle = await buildOAuthSettingsBundle(env, saved);
        return json({ ok: true, settings: bundle.settings });
      }

      // 12. Telegram Notifications & Daily Report
      if (pathname === '/api/telegram/test' && request.method === 'POST') {
        const body = await request.json().catch(() => ({}));
        const resolved = await resolveTelegramConfig(env);
        const botToken = String(body.botToken || '').trim() || resolved.botToken;
        const chatId = String(body.chatId || '').trim() || resolved.chatId;

        const records = isKvBound(env) ? await getAllChannelRecords(env) : [];
        const dashboard = buildDashboardPayload(records, { channelId: 'all', days: 30 });
        const chartBlob = await generatePerformanceChartPng({
          channels: records,
          dashboard,
          settings: resolved.settings,
          titleOverride: 'TES KONEKSI • CREATOR LNDK99',
        });

        await sendTelegramPhoto({
          botToken,
          chatId,
          photoBlob: chartBlob,
          caption: `✅ <b>Koneksi Telegram Creator LNDK99 Berhasil!</b>\n\nBot siap mengirim grafik analitik, laporan harian otomatis (21:00 WIB), serta notif instan setiap ada upload video, video baru, milestone subscriber, atau kendala akun.`,
          fileName: 'creator-lndk99-test.png',
        });
        return json({ ok: true });
      }

      if (pathname === '/api/telegram/report-now' && request.method === 'POST') {
        const result = await runDailyTelegramReport(env, { syncFirst: true });
        return json({ ok: true, ...result });
      }

      if (pathname === '/api/telegram/upload-notify' && request.method === 'POST') {
        const { settings, botToken, chatId } = await resolveTelegramConfig(env);
        if (!settings.telegramNotifyUpload || !botToken || !chatId) {
          return json({ ok: true, skipped: true });
        }

        let payload = {};
        let thumbnailBlob = null;
        const ctype = request.headers.get('Content-Type') || '';
        if (ctype.includes('multipart/form-data')) {
          const form = await request.formData();
          const rawJson = form.get('payload');
          if (rawJson) {
            try { payload = JSON.parse(String(rawJson)); } catch {}
          }
          const thumb = form.get('thumbnail');
          if (thumb && typeof thumb === 'object' && typeof thumb.arrayBuffer === 'function') {
            thumbnailBlob = thumb;
          }
        } else {
          payload = await request.json().catch(() => ({}));
        }

        const caption = formatUploadNotificationHtml(payload);
        let fallbackChart = null;
        const ytThumbUrl = payload.videoId
          ? `https://i.ytimg.com/vi/${encodeURIComponent(payload.videoId)}/hqdefault.jpg`
          : '';
        if (!thumbnailBlob && !ytThumbUrl) {
          fallbackChart = await generatePerformanceChartPng({
            channels: [],
            dashboard: { summary: {}, daily: [] },
            settings,
            titleOverride: `Upload Berhasil • ${payload.channelTitle || 'YouTube'}`,
          });
        }

        await sendTelegramPhoto({
          botToken,
          chatId,
          photoBlob: thumbnailBlob || fallbackChart,
          photoUrl: thumbnailBlob ? '' : ytThumbUrl,
          caption,
          fileName: 'upload-thumbnail.jpg',
        });
        return json({ ok: true, sent: true });
      }

      // 13. Kotak Masuk Komentar Terpusat & Anti-Spam
      if (pathname === '/api/comments' && request.method === 'GET') {
        if (!isKvBound(env)) {
          return json({ ok: true, comments: [], spamCount: 0 });
        }
        const channelFilter = url.searchParams.get('channelId') || 'all';
        const settings = await getAppSettings(env);
        const customKeywords = settings.spamKeywords || [];
        const records = await getAllChannelRecords(env);
        const targetRecords = channelFilter === 'all'
          ? records
          : records.filter((c) => c.id === channelFilter);

        const allComments = [];
        await Promise.allSettled(
          targetRecords.map(async (rec) => {
            try {
              const { accessToken } = await ensureFreshAccessToken(env, rec);
              const threads = await fetchChannelCommentThreads(accessToken, rec.id, 25, customKeywords);
              const videoMap = new Map((rec.recentVideos || []).map((v) => [v.id, v]));
              for (const t of threads) {
                const vid = videoMap.get(t.videoId);
                allComments.push({
                  ...t,
                  channelId: rec.id,
                  channelTitle: rec.title,
                  channelThumbnail: rec.thumbnail || '',
                  videoTitle: vid?.title || 'Video YouTube',
                  videoThumbnail: vid?.thumbnail || '',
                });
              }
            } catch {
              // Abaikan jika channel menonaktifkan komentar
            }
          })
        );

        allComments.sort((a, b) => String(b.publishedAt || '').localeCompare(String(a.publishedAt || '')));
        const spamCount = allComments.filter((c) => c.isSpam).length;
        return json({ ok: true, comments: allComments, spamCount });
      }

      if (pathname === '/api/comments/reply' && request.method === 'POST') {
        const body = await request.json().catch(() => null);
        if (!body || !body.channelId || !body.parentId || !body.text) {
          return errorJson('channelId, parentId, dan text wajib diisi', 400);
        }
        const record = await getChannelRecord(env, body.channelId);
        if (!record) return errorJson('Channel tidak ditemukan', 404, 'NOT_FOUND');
        const { accessToken } = await ensureFreshAccessToken(env, record);
        const reply = await replyToYouTubeComment(accessToken, body.parentId, body.text);
        return json({ ok: true, reply });
      }

      if (pathname === '/api/comments/moderate' && request.method === 'POST') {
        const body = await request.json().catch(() => null);
        if (!body || !body.channelId || !body.commentId) {
          return errorJson('channelId dan commentId wajib diisi', 400);
        }
        const record = await getChannelRecord(env, body.channelId);
        if (!record) return errorJson('Channel tidak ditemukan', 404, 'NOT_FOUND');
        const { accessToken } = await ensureFreshAccessToken(env, record);
        const result = await moderateYouTubeComment(accessToken, body.commentId, body.action || 'reject');
        return json({ ok: true, ...result });
      }

      if (pathname === '/api/comments/auto-clean-spam' && request.method === 'POST') {
        if (!isKvBound(env)) return errorJson('ACCOUNTS_KV not bound', 400, 'KV_NOT_BOUND');
        const body = await request.json().catch(() => ({}));
        const channelFilter = body.channelId || 'all';
        const banAuthor = Boolean(body.banAuthor);
        const settings = await getAppSettings(env);
        const customKeywords = Array.isArray(body.customKeywords) ? body.customKeywords : (settings.spamKeywords || []);
        const records = await getAllChannelRecords(env);
        const targetRecords = channelFilter === 'all'
          ? records
          : records.filter((c) => c.id === channelFilter);

        let cleanedCount = 0;
        const cleanedItems = [];
        for (const rec of targetRecords) {
          try {
            const { accessToken } = await ensureFreshAccessToken(env, rec);
            const threads = await fetchChannelCommentThreads(accessToken, rec.id, 30, customKeywords);
            for (const t of threads) {
              if (!t.isSpam) continue;
              await moderateYouTubeComment(accessToken, t.commentId, banAuthor ? 'ban' : 'reject');
              cleanedCount += 1;
              cleanedItems.push({
                channelTitle: rec.title,
                authorName: t.authorName,
                text: t.text.slice(0, 80),
                reason: t.spamReason,
              });
            }
          } catch {}
        }

        return json({ ok: true, cleanedCount, cleanedItems });
      }

      return errorJson('Endpoint not found', 404, 'NOT_FOUND');
    } catch (err) {
      const msg = String(err?.message || 'Internal Server Error');
      if (/kv put\(\)\s*limit exceeded/i.test(msg)) {
        return errorJson(
          'Batas tulis gratis Cloudflare KV (1.000 put/hari) untuk hari ini sudah penuh dan akan reset otomatis besok pukul 07:00 WIB (00:00 UTC). Solusi cepat tanpa kuota KV: masukkan GOOGLE_CLIENT_ID_2 & GOOGLE_CLIENT_SECRET_2 langsung di Cloudflare Dashboard → Workers → Settings → Variables and Secrets.',
          429,
          'KV_PUT_LIMIT'
        );
      }
      return errorJson(msg, err.status || 500, 'SERVER_ERROR');
    }
  },
};
