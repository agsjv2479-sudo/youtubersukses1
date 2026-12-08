const GOOGLE_AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
const YOUTUBE_API_BASE = 'https://www.googleapis.com/youtube/v3';
const YOUTUBE_UPLOAD_BASE = 'https://www.googleapis.com/upload/youtube/v3';
const YOUTUBE_ANALYTICS_BASE = 'https://youtubeanalytics.googleapis.com/v2';

export const BASE_SCOPES = [
  'https://www.googleapis.com/auth/youtube.readonly',
  'https://www.googleapis.com/auth/youtube.upload',
  'https://www.googleapis.com/auth/youtube.force-ssl',
  'https://www.googleapis.com/auth/yt-analytics.readonly',
];

export const MONETARY_SCOPE = 'https://www.googleapis.com/auth/yt-analytics-monetary.readonly';

export function buildGoogleAuthUrl({ clientId, redirectUri, state, includeMonetary = true }) {
  const scopes = includeMonetary ? [...BASE_SCOPES, MONETARY_SCOPE] : [...BASE_SCOPES];
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: scopes.join(' '),
    access_type: 'offline',
    prompt: 'consent select_account',
    include_granted_scopes: 'true',
    state,
  });
  return `${GOOGLE_AUTH_ENDPOINT}?${params.toString()}`;
}

export async function exchangeCodeForTokens({ code, clientId, clientSecret, redirectUri }) {
  const body = new URLSearchParams({
    code,
    client_id: clientId,
    client_secret: clientSecret,
    redirect_uri: redirectUri,
    grant_type: 'authorization_code',
  });
  const res = await fetch(GOOGLE_TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error_description || data.error || 'Failed to exchange OAuth code');
  }
  return data;
}

export async function refreshAccessToken({ refreshToken, clientId, clientSecret }) {
  const body = new URLSearchParams({
    refresh_token: refreshToken,
    client_id: clientId,
    client_secret: clientSecret,
    grant_type: 'refresh_token',
  });
  const res = await fetch(GOOGLE_TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error_description || data.error || 'Failed to refresh YouTube access token');
  }
  return data;
}

async function ytFetchJson(url, accessToken, init = {}) {
  const res = await fetch(url, {
    cache: 'no-store',
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init.headers || {}),
    },
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { raw: text };
  }
  if (!res.ok) {
    const err = new Error(json?.error?.message || `YouTube API error (${res.status})`);
    err.status = res.status;
    err.details = json;
    throw err;
  }
  return json;
}

export async function fetchOwnedChannels(accessToken) {
  const url = `${YOUTUBE_API_BASE}/channels?part=snippet,statistics,contentDetails,brandingSettings,status&mine=true&maxResults=50`;
  const data = await ytFetchJson(url, accessToken);
  return data.items || [];
}

export function parseIsoDuration(iso) {
  if (!iso || typeof iso !== 'string') return '0:00';
  const match = iso.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!match) return '0:00';
  const h = Number(match[1] || 0);
  const m = Number(match[2] || 0);
  const s = Number(match[3] || 0);
  const secStr = String(s).padStart(2, '0');
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${secStr}`;
  }
  return `${m}:${secStr}`;
}

function mapYouTubeVideoItem(v) {
  const views = Number(v.statistics?.viewCount || 0);
  const likes = Number(v.statistics?.likeCount || 0);
  const comments = Number(v.statistics?.commentCount || 0);
  const engagementRate = views > 0 ? Number((((likes + comments) / views) * 100).toFixed(2)) : 0;
  return {
    id: v.id,
    title: v.snippet?.title || 'Untitled Video',
    description: v.snippet?.description || '',
    tags: v.snippet?.tags || [],
    categoryId: v.snippet?.categoryId || '22',
    publishedAt: v.snippet?.publishedAt || '',
    publishAt: v.status?.publishAt || null,
    privacyStatus: v.status?.privacyStatus || 'public',
    madeForKids: Boolean(v.status?.madeForKids || v.status?.selfDeclaredMadeForKids),
    thumbnail:
      v.snippet?.thumbnails?.medium?.url ||
      v.snippet?.thumbnails?.high?.url ||
      v.snippet?.thumbnails?.default?.url ||
      '',
    duration: parseIsoDuration(v.contentDetails?.duration),
    durationIso: v.contentDetails?.duration || '',
    views,
    likes,
    comments,
    engagementRate,
  };
}

export async function fetchChannelVideosPage(accessToken, uploadsPlaylistId, { maxResults = 50, pageToken = '' } = {}) {
  if (!uploadsPlaylistId) return { videos: [], nextPageToken: '', totalResults: 0 };
  const limit = Math.min(Math.max(Number(maxResults || 50), 1), 50);
  let plUrl = `${YOUTUBE_API_BASE}/playlistItems?part=snippet,contentDetails,status&playlistId=${encodeURIComponent(uploadsPlaylistId)}&maxResults=${limit}`;
  if (pageToken) {
    plUrl += `&pageToken=${encodeURIComponent(pageToken)}`;
  }
  let plData;
  try {
    plData = await ytFetchJson(plUrl, accessToken);
  } catch (err) {
    // YouTube mengembalikan 404 playlistNotFound jika channel belum memiliki 1 video pun
    if (/not found|playlistNotFound|\(404\)/i.test(String(err?.message || ''))) {
      return { videos: [], nextPageToken: '', totalResults: 0 };
    }
    throw err;
  }
  const items = plData.items || [];
  const nextPageToken = plData.nextPageToken || '';
  const totalResults = Number(plData.pageInfo?.totalResults || 0);
  const videoIds = items
    .map((item) => item?.contentDetails?.videoId || item?.snippet?.resourceId?.videoId)
    .filter(Boolean);

  if (videoIds.length === 0) return { videos: [], nextPageToken, totalResults };

  const vidsUrl = `${YOUTUBE_API_BASE}/videos?part=snippet,statistics,contentDetails,status&id=${encodeURIComponent(videoIds.join(','))}`;
  const vidsData = await ytFetchJson(vidsUrl, accessToken);

  return {
    videos: (vidsData.items || []).map(mapYouTubeVideoItem),
    nextPageToken,
    totalResults,
  };
}

export async function fetchChannelVideos(accessToken, uploadsPlaylistId, maxResults = 20) {
  const page = await fetchChannelVideosPage(accessToken, uploadsPlaylistId, { maxResults });
  return page.videos;
}

export const DEFAULT_SPAM_KEYWORDS = [
  'slot', 'gacor', 'maxwin', 'judi', 'judol', 'togel', 'sbobet', 'zeus',
  'pinjol', 't.me/', 'wa.me/', 'bit.ly/', 'tinyurl.com', 'saldo gratis',
  'cek bio', 'cek profil', 'whatsapp me', 'crypto giveaway', 'telegram @',
];

export function detectSpamComment(text, customKeywords = []) {
  const lower = String(text || '').toLowerCase();
  if (!lower.trim()) return { isSpam: false, reason: '' };
  if (/https?:\/\/\S+/i.test(lower)) {
    return { isSpam: true, reason: 'Mengandung link eksternal' };
  }
  const combined = [...DEFAULT_SPAM_KEYWORDS, ...(Array.isArray(customKeywords) ? customKeywords : [])];
  for (const rawKw of combined) {
    const kw = String(rawKw || '').trim().toLowerCase();
    if (!kw) continue;
    if (lower.includes(kw)) {
      return { isSpam: true, reason: `Kata kunci spam: "${kw}"` };
    }
  }
  return { isSpam: false, reason: '' };
}

export async function fetchChannelCommentThreads(accessToken, channelId, maxResults = 25, customKeywords = []) {
  if (!channelId) return [];
  const url = `${YOUTUBE_API_BASE}/commentThreads?part=snippet,replies&allThreadsRelatedToChannelId=${encodeURIComponent(channelId)}&maxResults=${maxResults}&order=time&textFormat=plainText`;
  const data = await ytFetchJson(url, accessToken);
  return (data.items || []).map((item) => {
    const topComment = item?.snippet?.topLevelComment || {};
    const top = topComment.snippet || {};
    const text = String(top.textDisplay || '');
    const spamCheck = detectSpamComment(text, customKeywords);
    const replies = (item?.replies?.comments || []).map((r) => ({
      id: r.id,
      authorName: r.snippet?.authorDisplayName || 'Creator',
      authorAvatar: r.snippet?.authorProfileImageUrl || '',
      text: String(r.snippet?.textDisplay || ''),
      publishedAt: r.snippet?.publishedAt || '',
    }));
    return {
      threadId: item.id,
      commentId: topComment.id || item.id,
      videoId: item?.snippet?.videoId || top.videoId || '',
      authorName: top.authorDisplayName || 'Penonton',
      authorAvatar: top.authorProfileImageUrl || '',
      text,
      likeCount: Number(top.likeCount || 0),
      publishedAt: top.publishedAt || '',
      totalReplyCount: Number(item?.snippet?.totalReplyCount || replies.length),
      replies,
      isSpam: spamCheck.isSpam,
      spamReason: spamCheck.reason,
    };
  });
}

export async function replyToYouTubeComment(accessToken, parentId, text) {
  return ytFetchJson(`${YOUTUBE_API_BASE}/comments?part=snippet`, accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      snippet: {
        parentId,
        textOriginal: String(text || '').trim().slice(0, 2000),
      },
    }),
  });
}

export async function moderateYouTubeComment(accessToken, commentId, action = 'reject') {
  if (action === 'delete') {
    const res = await fetch(`${YOUTUBE_API_BASE}/comments?id=${encodeURIComponent(commentId)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (res.ok) return { ok: true, action: 'delete' };
    // Jika bukan komentar sendiri, fallback ke setModerationStatus=rejected
  }
  const banAuthor = action === 'ban' ? 'true' : 'false';
  const url = `${YOUTUBE_API_BASE}/comments/setModerationStatus?id=${encodeURIComponent(commentId)}&moderationStatus=rejected&banAuthor=${banAuthor}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`Gagal memoderasi komentar (${res.status}): ${txt}`);
  }
  return { ok: true, action: action === 'ban' ? 'ban' : 'reject' };
}

export async function fetchChannelLatestComments(accessToken, channelId, maxResults = 8) {
  if (!channelId) return [];
  try {
    const url = `${YOUTUBE_API_BASE}/commentThreads?part=snippet&allThreadsRelatedToChannelId=${encodeURIComponent(channelId)}&maxResults=${maxResults}&order=time&textFormat=plainText`;
    const data = await ytFetchJson(url, accessToken);
    return (data.items || []).map((item) => {
      const top = item?.snippet?.topLevelComment?.snippet || {};
      return {
        id: item.id,
        videoId: item?.snippet?.videoId || top.videoId || '',
        authorName: top.authorDisplayName || 'Penonton',
        authorAvatar: top.authorProfileImageUrl || '',
        text: String(top.textDisplay || '').slice(0, 200),
        publishedAt: top.publishedAt || '',
      };
    });
  } catch {
    return [];
  }
}

function formatDateYmd(date) {
  return date.toISOString().slice(0, 10);
}

function daysAgo(n) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - n);
  return formatDateYmd(d);
}

async function queryAnalyticsReport(accessToken, paramsObj) {
  const params = new URLSearchParams(paramsObj);
  const url = `${YOUTUBE_ANALYTICS_BASE}/reports?${params.toString()}`;
  return ytFetchJson(url, accessToken);
}

function mapReportRows(report) {
  const headers = (report.columnHeaders || []).map((h) => h.name);
  return (report.rows || []).map((row) => {
    const obj = {};
    headers.forEach((h, idx) => {
      obj[h] = row[idx];
    });
    return obj;
  });
}

export async function fetchChannelAnalytics(accessToken, { days = 30, tryMonetary = true } = {}) {
  const endDate = daysAgo(0);
  const startDate = daysAgo(days);
  const prevEndDate = daysAgo(days + 1);
  const prevStartDate = daysAgo(days * 2);

  let monetaryAvailable = Boolean(tryMonetary);

  async function runWithMonetaryFallback(baseParams) {
    if (monetaryAvailable) {
      try {
        return await queryAnalyticsReport(accessToken, {
          ...baseParams,
          metrics: `${baseParams.metrics},estimatedRevenue`,
        });
      } catch (err) {
        if (err.status === 401 || err.status === 403 || err.status === 400) {
          monetaryAvailable = false;
        } else {
          throw err;
        }
      }
    }
    return queryAnalyticsReport(accessToken, baseParams);
  }

  // 1. Daily series for current window
  let dailyRows = [];
  try {
    const dailyReport = await runWithMonetaryFallback({
      ids: 'channel==MINE',
      startDate,
      endDate,
      metrics: 'views,estimatedMinutesWatched,subscribersGained,subscribersLost',
      dimensions: 'day',
      sort: 'day',
    });
    dailyRows = mapReportRows(dailyReport).map((r) => ({
      date: r.day,
      views: Number(r.views || 0),
      watchHours: Number(((Number(r.estimatedMinutesWatched || 0)) / 60).toFixed(2)),
      subsGained: Number(r.subscribersGained || 0),
      subsLost: Number(r.subscribersLost || 0),
      netSubs: Number(r.subscribersGained || 0) - Number(r.subscribersLost || 0),
      revenue: Number(r.estimatedRevenue || 0),
    }));
  } catch (err) {
    dailyRows = [];
  }

  // 2. Previous period totals for percentage deltas
  let previousPeriod = { views: 0, watchHours: 0, netSubs: 0, revenue: 0 };
  try {
    const prevReport = await runWithMonetaryFallback({
      ids: 'channel==MINE',
      startDate: prevStartDate,
      endDate: prevEndDate,
      metrics: 'views,estimatedMinutesWatched,subscribersGained,subscribersLost',
    });
    const prevRow = mapReportRows(prevReport)[0];
    if (prevRow) {
      previousPeriod = {
        views: Number(prevRow.views || 0),
        watchHours: Number(((Number(prevRow.estimatedMinutesWatched || 0)) / 60).toFixed(2)),
        netSubs: Number(prevRow.subscribersGained || 0) - Number(prevRow.subscribersLost || 0),
        revenue: Number(prevRow.estimatedRevenue || 0),
      };
    }
  } catch {
    // Ignore previous period errors for brand-new channels
  }

  // 3. Country breakdown
  let countries = [];
  try {
    const countryReport = await runWithMonetaryFallback({
      ids: 'channel==MINE',
      startDate,
      endDate,
      metrics: 'views,estimatedMinutesWatched,subscribersGained',
      dimensions: 'country',
      sort: '-views',
      maxResults: '25',
    });
    countries = mapReportRows(countryReport).map((r) => ({
      code: r.country,
      views: Number(r.views || 0),
      watchHours: Number(((Number(r.estimatedMinutesWatched || 0)) / 60).toFixed(2)),
      subsGained: Number(r.subscribersGained || 0),
      revenue: Number(r.estimatedRevenue || 0),
    }));
  } catch {
    countries = [];
  }

  // 4. Traffic source breakdown
  let trafficSources = [];
  try {
    const trafficReport = await queryAnalyticsReport(accessToken, {
      ids: 'channel==MINE',
      startDate,
      endDate,
      metrics: 'views,estimatedMinutesWatched',
      dimensions: 'insightTrafficSourceType',
      sort: '-views',
      maxResults: '10',
    });
    trafficSources = mapReportRows(trafficReport).map((r) => ({
      source: r.insightTrafficSourceType,
      views: Number(r.views || 0),
      watchHours: Number(((Number(r.estimatedMinutesWatched || 0)) / 60).toFixed(2)),
    }));
  } catch {
    trafficSources = [];
  }

  const periodTotals = dailyRows.reduce(
    (acc, row) => {
      acc.views += row.views;
      acc.watchHours += row.watchHours;
      acc.netSubs += row.netSubs;
      acc.revenue += row.revenue;
      return acc;
    },
    { views: 0, watchHours: 0, netSubs: 0, revenue: 0 }
  );

  // 5. Target Monetisasi YPP: Jam Tayang 365 Hari & Shorts Views 90 Hari
  let watchHours365 = 0;
  try {
    const yppWatch = await queryAnalyticsReport(accessToken, {
      ids: 'channel==MINE',
      startDate: daysAgo(365),
      endDate,
      metrics: 'estimatedMinutesWatched',
    });
    const row = mapReportRows(yppWatch)[0];
    if (row) {
      watchHours365 = Number(((Number(row.estimatedMinutesWatched || 0)) / 60).toFixed(1));
    }
  } catch {
    watchHours365 = Number(periodTotals.watchHours.toFixed(1));
  }

  let shortsViews90d = 0;
  try {
    const shortsReport = await queryAnalyticsReport(accessToken, {
      ids: 'channel==MINE',
      startDate: daysAgo(90),
      endDate,
      metrics: 'views',
      dimensions: 'creatorContentType',
    });
    const shortsRow = mapReportRows(shortsReport).find(
      (r) => String(r.creatorContentType || '').toUpperCase() === 'SHORTS'
    );
    if (shortsRow) {
      shortsViews90d = Number(shortsRow.views || 0);
    }
  } catch {
    const shortsTraffic = trafficSources.find((t) => t.source === 'SHORTS');
    shortsViews90d = shortsTraffic ? Number(shortsTraffic.views || 0) : 0;
  }

  return {
    rangeDays: days,
    startDate,
    endDate,
    monetaryAvailable,
    monetizationProgress: {
      watchHours365,
      shortsViews90d,
    },
    periodTotals: {
      views: periodTotals.views,
      watchHours: Number(periodTotals.watchHours.toFixed(2)),
      netSubs: periodTotals.netSubs,
      revenue: Number(periodTotals.revenue.toFixed(2)),
    },
    previousPeriod,
    daily: dailyRows,
    countries,
    trafficSources,
  };
}

function sanitizeYouTubeTags(tags) {
  if (!Array.isArray(tags)) return [];
  const clean = [];
  let totalChars = 0;
  for (const raw of tags) {
    const tag = String(raw || '').replace(/[<>]/g, '').trim();
    if (!tag) continue;
    const cost = tag.includes(' ') ? tag.length + 2 : tag.length;
    if (totalChars + cost + 1 > 480) break;
    clean.push(tag);
    totalChars += cost + 1;
    if (clean.length >= 30) break;
  }
  return clean;
}

export async function initiateResumableUpload(accessToken, payload) {
  const {
    title,
    description = '',
    tags = [],
    categoryId = '22',
    privacyStatus = 'private',
    publishAt = null,
    madeForKids = false,
    fileSize,
    mimeType = 'video/mp4',
    origin = '',
  } = payload;

  let finalPublishAt = null;
  if (publishAt) {
    const ts = Date.parse(publishAt);
    if (Number.isNaN(ts) || ts <= Date.now() + 60_000) {
      throw new Error('Waktu jadwal tayang harus di masa depan (minimal 2 menit dari sekarang).');
    }
    finalPublishAt = new Date(ts).toISOString();
  }

  const statusObj = {
    privacyStatus: finalPublishAt ? 'private' : privacyStatus,
    selfDeclaredMadeForKids: Boolean(madeForKids),
  };
  if (finalPublishAt) {
    statusObj.publishAt = finalPublishAt;
  }

  const cleanTags = sanitizeYouTubeTags(tags);
  const body = {
    snippet: {
      title: String(title || 'Video Tanpa Judul').trim().slice(0, 100),
      description: String(description || '').slice(0, 5000),
      categoryId: String(categoryId || '22'),
    },
    status: statusObj,
  };
  if (cleanTags.length > 0) {
    body.snippet.tags = cleanTags;
  }

  const headers = {
    Authorization: `Bearer ${accessToken}`,
    'Content-Type': 'application/json; charset=UTF-8',
    'X-Upload-Content-Type': mimeType || 'video/*',
  };
  if (fileSize) {
    headers['X-Upload-Content-Length'] = String(fileSize);
  }
  if (origin) {
    headers.Origin = origin;
  }

  const res = await fetch(
    `${YOUTUBE_UPLOAD_BASE}/videos?uploadType=resumable&part=snippet,status`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    }
  );

  if (!res.ok) {
    const errText = await res.text();
    let msg = `Failed to initiate upload (${res.status})`;
    try {
      const parsed = JSON.parse(errText);
      msg = parsed?.error?.message || msg;
    } catch {}
    throw new Error(msg);
  }

  const uploadUrl = res.headers.get('location') || res.headers.get('Location');
  if (!uploadUrl) {
    throw new Error('YouTube did not return a resumable upload session URL');
  }
  return uploadUrl;
}

export async function uploadThumbnailToYouTube(accessToken, videoId, imageBuffer, mimeType) {
  const res = await fetch(
    `${YOUTUBE_UPLOAD_BASE}/thumbnails/set?videoId=${encodeURIComponent(videoId)}`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': mimeType || 'image/jpeg',
      },
      body: imageBuffer,
    }
  );
  const text = await res.text();
  if (!res.ok) {
    let msg = `Thumbnail upload failed (${res.status})`;
    try {
      msg = JSON.parse(text)?.error?.message || msg;
    } catch {}
    throw new Error(msg);
  }
  return text ? JSON.parse(text) : { ok: true };
}

export async function updateYouTubeVideo(accessToken, { videoId, title, description, tags, categoryId, privacyStatus, publishAt }) {
  const existing = await ytFetchJson(
    `${YOUTUBE_API_BASE}/videos?part=snippet,status&id=${encodeURIComponent(videoId)}`,
    accessToken
  );
  const item = existing.items?.[0];
  if (!item) throw new Error('Video not found on YouTube');

  const rawTitle = title !== undefined ? String(title).trim().slice(0, 100) : item.snippet.title;
  if (!rawTitle) throw new Error('Judul video tidak boleh kosong');

  const nextSnippet = {
    title: rawTitle,
    description: description !== undefined ? String(description).slice(0, 5000) : (item.snippet.description || ''),
    categoryId: String(categoryId !== undefined ? categoryId : (item.snippet.categoryId || '22')),
  };
  if (item.snippet.defaultLanguage) nextSnippet.defaultLanguage = item.snippet.defaultLanguage;
  if (item.snippet.defaultAudioLanguage) nextSnippet.defaultAudioLanguage = item.snippet.defaultAudioLanguage;

  const cleanTags = tags !== undefined
    ? sanitizeYouTubeTags(tags)
    : sanitizeYouTubeTags(item.snippet.tags || []);
  if (cleanTags.length > 0) {
    nextSnippet.tags = cleanTags;
  }

  const nextStatus = {
    privacyStatus: publishAt ? 'private' : (privacyStatus || item.status.privacyStatus),
  };
  if (item.status.selfDeclaredMadeForKids !== undefined) {
    nextStatus.selfDeclaredMadeForKids = Boolean(item.status.selfDeclaredMadeForKids);
  }
  if (publishAt) {
    nextStatus.publishAt = publishAt;
  }

  return ytFetchJson(`${YOUTUBE_API_BASE}/videos?part=snippet,status`, accessToken, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      id: videoId,
      snippet: nextSnippet,
      status: nextStatus,
    }),
  });
}

export async function deleteYouTubeVideo(accessToken, videoId) {
  const res = await fetch(`${YOUTUBE_API_BASE}/videos?id=${encodeURIComponent(videoId)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`Failed to delete video (${res.status}): ${txt}`);
  }
  return { deleted: true, videoId };
}
