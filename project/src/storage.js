const CHANNELS_INDEX_KEY = 'channels:index';
const SCHEDULES_KEY = 'schedules:list';
const SETTINGS_KEY = 'settings:app';

export function isKvBound(env) {
  return Boolean(env && env.ACCOUNTS_KV && typeof env.ACCOUNTS_KV.get === 'function');
}

export async function getChannelIds(env) {
  if (!isKvBound(env)) return [];
  const raw = await env.ACCOUNTS_KV.get(CHANNELS_INDEX_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function saveChannelIds(env, ids) {
  if (!isKvBound(env)) throw new Error('KV_NOT_BOUND');
  const unique = [...new Set(ids)];
  await env.ACCOUNTS_KV.put(CHANNELS_INDEX_KEY, JSON.stringify(unique));
}

export async function getChannelRecord(env, channelId) {
  if (!isKvBound(env)) return null;
  const raw = await env.ACCOUNTS_KV.get(`channel:${channelId}`);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export async function saveChannelRecord(env, record) {
  if (!isKvBound(env)) throw new Error('KV_NOT_BOUND');
  await env.ACCOUNTS_KV.put(`channel:${record.id}`, JSON.stringify(record));
  const ids = await getChannelIds(env);
  if (!ids.includes(record.id)) {
    ids.push(record.id);
    await saveChannelIds(env, ids);
  }
}

export async function deleteChannelRecord(env, channelId) {
  if (!isKvBound(env)) throw new Error('KV_NOT_BOUND');
  await env.ACCOUNTS_KV.delete(`channel:${channelId}`);
  const ids = await getChannelIds(env);
  await saveChannelIds(env, ids.filter((id) => id !== channelId));
}

export async function getAllChannelRecords(env) {
  const ids = await getChannelIds(env);
  if (ids.length === 0) return [];
  const records = await Promise.all(ids.map((id) => getChannelRecord(env, id)));
  return records.filter(Boolean);
}

export function sanitizeChannelForClient(record) {
  const {
    encryptedRefreshToken,
    accessToken,
    accessTokenExpiresAt,
    ...safe
  } = record;
  return {
    ...safe,
    oauthProjectId: safe.oauthProjectId || 'env-default',
    oauthProjectName: safe.oauthProjectName || 'Project Utama (Env)',
    hasRefreshToken: Boolean(encryptedRefreshToken),
  };
}

export async function getSchedules(env) {
  if (!isKvBound(env)) return [];
  const raw = await env.ACCOUNTS_KV.get(SCHEDULES_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function saveSchedules(env, schedules) {
  if (!isKvBound(env)) throw new Error('KV_NOT_BOUND');
  await env.ACCOUNTS_KV.put(SCHEDULES_KEY, JSON.stringify(schedules));
}

export async function getAppSettings(env) {
  const defaults = {
    currency: env.DEFAULT_CURRENCY || 'IDR',
    usdToIdrRate: Number(env.USD_TO_IDR_RATE || 16200),
    targetAccountSlots: 10,
    language: env.DEFAULT_LANGUAGE || 'id',
    telegramEnabled: false,
    telegramAutoEvents: true,
    telegramNotifyUpload: true,
    telegramChatId: env.TELEGRAM_CHAT_ID || '',
    encryptedTelegramToken: '',
    lastTelegramReportAt: null,
    lastDailyReportDateWib: '',
    spamKeywords: ['slot', 'gacor', 'judi', 'pinjol', 't.me/', 'wa.me/'],
    oauthProjects: [],
    oauthRotationMode: 'least_loaded',
    oauthRoundRobinIndex: 0,
    envOAuthEnabled: true,
    envDailyQuotaLimit: 10000,
    oauthQuotaUsage: {},
  };
  if (!isKvBound(env)) return defaults;
  const raw = await env.ACCOUNTS_KV.get(SETTINGS_KEY);
  if (!raw) return defaults;
  try {
    return { ...defaults, ...JSON.parse(raw) };
  } catch {
    return defaults;
  }
}

export async function getTelegramSnapshot(env) {
  if (!isKvBound(env)) return null;
  const raw = await env.ACCOUNTS_KV.get('telegram:snapshot');
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export async function saveTelegramSnapshot(env, snapshot) {
  if (!isKvBound(env)) return;
  await env.ACCOUNTS_KV.put('telegram:snapshot', JSON.stringify(snapshot));
}

export function sanitizeSettingsForClient(settings, env) {
  if (!settings) return null;
  const { encryptedTelegramToken, oauthProjects, ...rest } = settings;
  const safeProjects = Array.isArray(oauthProjects)
    ? oauthProjects.map((p) => {
        const { encryptedClientSecret, clientSecret, ...safeProj } = p;
        return {
          ...safeProj,
          hasClientSecret: Boolean(encryptedClientSecret || clientSecret),
        };
      })
    : [];
  return {
    ...rest,
    oauthProjects: safeProjects,
    telegramChatId: rest.telegramChatId || env?.TELEGRAM_CHAT_ID || '',
    hasTelegramToken: Boolean(encryptedTelegramToken || env?.TELEGRAM_BOT_TOKEN),
  };
}

export async function saveAppSettings(env, patch) {
  if (!isKvBound(env)) throw new Error('KV_NOT_BOUND');
  const current = await getAppSettings(env);
  const next = { ...current, ...patch };
  await env.ACCOUNTS_KV.put(SETTINGS_KEY, JSON.stringify(next));
  return next;
}
