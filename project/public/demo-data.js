function makeThumbSvg(label, bg1, bg2, accent) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${bg1}"/>
        <stop offset="100%" stop-color="${bg2}"/>
      </linearGradient>
    </defs>
    <rect width="640" height="360" fill="url(#g)"/>
    <circle cx="520" cy="70" r="140" fill="${accent}" fill-opacity="0.18"/>
    <circle cx="110" cy="300" r="120" fill="#38bdf8" fill-opacity="0.14"/>
    <rect x="36" y="250" width="210" height="10" rx="5" fill="${accent}" fill-opacity="0.8"/>
    <text x="36" y="218" fill="#ffffff" font-family="Inter, Arial, sans-serif" font-size="34" font-weight="800">${label}</text>
  </svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

function makeAvatarSvg(letter, bg1, bg2) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96">
    <defs>
      <linearGradient id="a" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${bg1}"/>
        <stop offset="100%" stop-color="${bg2}"/>
      </linearGradient>
    </defs>
    <rect width="96" height="96" rx="48" fill="url(#a)"/>
    <text x="48" y="60" text-anchor="middle" fill="#ffffff" font-family="Inter, Arial, sans-serif" font-size="40" font-weight="800">${letter}</text>
  </svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

function buildDailySeries(days, viewBase, subBase, revBase, seed = 1) {
  const rows = [];
  const now = new Date();
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(now);
    d.setUTCDate(d.getUTCDate() - i);
    const wave = Math.sin((days - i + seed * 3) * 0.48) * 0.28 + Math.cos((days - i) * 0.21) * 0.14;
    const trend = ((days - i) / days) * 0.45;
    const mult = Math.max(0.35, 0.78 + wave + trend);
    const views = Math.round(viewBase * mult);
    const netSubs = Math.round(subBase * (0.7 + wave * 0.8 + trend * 0.4));
    const watchHours = Math.round((views * 6.4) / 60);
    const revenue = Number((revBase * mult).toFixed(2));
    rows.push({
      date: d.toISOString().slice(0, 10),
      views,
      watchHours,
      subsGained: Math.max(0, netSubs + 120),
      subsLost: 120,
      netSubs,
      revenue,
    });
  }
  return rows;
}

export function getDemoState() {
  const channels = [
    {
      id: 'demo-yt-1',
      title: 'YouTube 1',
      handle: '@lndk99_tech',
      nicheTag: 'Teknologi & AI',
      notes: 'Channel utama teknologi jangka panjang (target US/ID)',
      oauthProjectId: 'env-default',
      oauthProjectName: 'Project Utama (Cloudflare Env)',
      status: 'live',
      thumbnail: makeAvatarSvg('YT', '#ef4444', '#b91c1c'),
      lastSyncedAt: new Date().toISOString(),
      statistics: { subscriberCount: 1680000, viewCount: 162000000, videoCount: 248 },
      analytics: {
        rangeDays: 30,
        monetaryAvailable: true,
        monetizationProgress: { watchHours365: 185000, shortsViews90d: 3200000 },
        periodTotals: { views: 14200000, watchHours: 4100000, netSubs: 38200, revenue: 46800 },
        previousPeriod: { views: 9800000, watchHours: 3580000, netSubs: 39100, revenue: 44900 },
        daily: buildDailySeries(30, 470000, 1300, 1560, 1),
        countries: [
          { code: 'US', views: 5400000, watchHours: 1680000, subsGained: 14500, revenue: 26400 },
          { code: 'ID', views: 3800000, watchHours: 1020000, subsGained: 11200, revenue: 4900 },
          { code: 'GB', views: 1700000, watchHours: 510000, subsGained: 4300, revenue: 7200 },
          { code: 'IN', views: 1450000, watchHours: 360000, subsGained: 3800, revenue: 2100 },
          { code: 'CA', views: 950000, watchHours: 290000, subsGained: 2400, revenue: 3900 },
          { code: 'DE', views: 900000, watchHours: 240000, subsGained: 2000, revenue: 2300 },
        ],
        trafficSources: [
          { source: 'BROWSE', views: 6900000, watchHours: 2100000 },
          { source: 'SUGGESTED', views: 4100000, watchHours: 1220000 },
          { source: 'YT_SEARCH', views: 2200000, watchHours: 580000 },
          { source: 'EXT_URL', views: 1000000, watchHours: 200000 },
        ],
      },
      recentVideos: [
        {
          id: 'demo-v1',
          title: '2026 AI Automation Setup Guide',
          duration: '13:23',
          views: 389000,
          likes: 11800,
          comments: 640,
          engagementRate: 3.2,
          privacyStatus: 'public',
          publishedAt: '2026-12-01T14:00:00Z',
          thumbnail: makeThumbSvg('AI AUTOMATION', '#0f172a', '#1e3a8a', '#38bdf8'),
          tags: ['ai', 'automation', 'creator'],
        },
      ],
    },
    {
      id: 'demo-yt-2',
      title: 'YouTube 2',
      handle: '@lndk99_vlog',
      nicheTag: 'Hiburan',
      notes: 'Video tantangan & vlog luar ruangan viral',
      oauthProjectId: 'env-default',
      oauthProjectName: 'Project Utama (Cloudflare Env)',
      status: 'live',
      thumbnail: makeAvatarSvg('Y2', '#3b82f6', '#1d4ed8'),
      lastSyncedAt: new Date().toISOString(),
      statistics: { subscriberCount: 1420000, viewCount: 148000000, videoCount: 192 },
      analytics: {
        rangeDays: 30,
        monetaryAvailable: true,
        monetizationProgress: { watchHours365: 142000, shortsViews90d: 4500000 },
        periodTotals: { views: 13400000, watchHours: 3900000, netSubs: 31400, revenue: 38200 },
        previousPeriod: { views: 9200000, watchHours: 3450000, netSubs: 32500, revenue: 37400 },
        daily: buildDailySeries(30, 445000, 1050, 1270, 2),
        countries: [
          { code: 'ID', views: 5900000, watchHours: 1700000, subsGained: 14900, revenue: 8100 },
          { code: 'US', views: 3200000, watchHours: 980000, subsGained: 7200, revenue: 16200 },
          { code: 'MY', views: 1600000, watchHours: 460000, subsGained: 3600, revenue: 3200 },
          { code: 'JP', views: 1100000, watchHours: 340000, subsGained: 2400, revenue: 5800 },
          { code: 'AU', views: 850000, watchHours: 230000, subsGained: 1800, revenue: 3400 },
          { code: 'SG', views: 750000, watchHours: 190000, subsGained: 1500, revenue: 1500 },
        ],
        trafficSources: [
          { source: 'BROWSE', views: 7100000, watchHours: 2050000 },
          { source: 'SHORTS', views: 3300000, watchHours: 940000 },
          { source: 'SUGGESTED', views: 2100000, watchHours: 650000 },
          { source: 'YT_SEARCH', views: 900000, watchHours: 260000 },
        ],
      },
      recentVideos: [
        {
          id: 'demo-v2',
          title: '24 Hours Surviving Off-Grid Camp',
          duration: '13:28',
          views: 3190000,
          likes: 54000,
          comments: 3420,
          engagementRate: 1.8,
          privacyStatus: 'public',
          publishedAt: '2026-12-02T11:30:00Z',
          thumbnail: makeThumbSvg('OFF-GRID 24H', '#064e3b', '#0f172a', '#22c55e'),
          tags: ['vlog', 'challenge'],
        },
      ],
    },
    {
      id: 'demo-yt-3',
      title: 'YouTube 3',
      handle: '@lndk99_finance',
      nicheTag: 'Keuangan',
      notes: 'Konten keuangan & kripto RPM tinggi',
      oauthProjectId: 'demo-gcp-2',
      oauthProjectName: 'Project Ternak 2',
      status: 'live',
      thumbnail: makeAvatarSvg('Y3', '#6366f1', '#4338ca'),
      lastSyncedAt: new Date().toISOString(),
      statistics: { subscriberCount: 980000, viewCount: 84000000, videoCount: 164 },
      analytics: {
        rangeDays: 30,
        monetaryAvailable: true,
        monetizationProgress: { watchHours365: 94000, shortsViews90d: 1100000 },
        periodTotals: { views: 8200000, watchHours: 2600000, netSubs: 19400, revenue: 26100 },
        previousPeriod: { views: 5900000, watchHours: 2300000, netSubs: 19900, revenue: 25600 },
        daily: buildDailySeries(30, 275000, 640, 870, 4),
        countries: [
          { code: 'US', views: 3900000, watchHours: 1290000, subsGained: 9100, revenue: 16900 },
          { code: 'GB', views: 1200000, watchHours: 390000, subsGained: 2800, revenue: 4300 },
          { code: 'ID', views: 1150000, watchHours: 340000, subsGained: 3200, revenue: 1200 },
          { code: 'BR', views: 980000, watchHours: 290000, subsGained: 2100, revenue: 1700 },
          { code: 'DE', views: 970000, watchHours: 290000, subsGained: 2200, revenue: 2000 },
        ],
        trafficSources: [
          { source: 'YT_SEARCH', views: 3800000, watchHours: 1210000 },
          { source: 'BROWSE', views: 2700000, watchHours: 860000 },
          { source: 'SUGGESTED', views: 1700000, watchHours: 530000 },
        ],
      },
      recentVideos: [
        {
          id: 'demo-v3',
          title: 'Global Market Shift & Creator Economy',
          duration: '13:35',
          views: 189000,
          likes: 5700,
          comments: 348,
          engagementRate: 3.2,
          privacyStatus: 'public',
          publishedAt: '2026-11-30T16:15:00Z',
          thumbnail: makeThumbSvg('MARKET SHIFT', '#1e293b', '#7c2d12', '#f59e0b'),
          tags: ['finance', 'economy'],
        },
      ],
    },
    {
      id: 'demo-yt-4',
      title: 'YouTube 4',
      handle: '@lndk99_shorts',
      nicheTag: 'Ternak Shorts',
      notes: 'Klip Shorts harian & video reaksi otomatis',
      oauthProjectId: 'demo-gcp-2',
      oauthProjectName: 'Project Ternak 2',
      status: 'synced',
      thumbnail: makeAvatarSvg('Y4', '#ef4444', '#dc2626'),
      lastSyncedAt: new Date().toISOString(),
      statistics: { subscriberCount: 720000, viewCount: 72000000, videoCount: 412 },
      analytics: {
        rangeDays: 30,
        monetaryAvailable: false,
        monetizationProgress: { watchHours365: 2840, shortsViews90d: 6400000 },
        periodTotals: { views: 6800000, watchHours: 1900000, netSubs: 16200, revenue: 0 },
        previousPeriod: { views: 4950000, watchHours: 1760000, netSubs: 16600, revenue: 13600 },
        daily: buildDailySeries(30, 226000, 540, 446, 7),
        countries: [
          { code: 'ID', views: 2600000, watchHours: 710000, subsGained: 6800, revenue: 2100 },
          { code: 'IN', views: 1800000, watchHours: 490000, subsGained: 4100, revenue: 1800 },
          { code: 'US', views: 1200000, watchHours: 360000, subsGained: 2600, revenue: 6100 },
          { code: 'PH', views: 680000, watchHours: 190000, subsGained: 1500, revenue: 1100 },
          { code: 'BR', views: 520000, watchHours: 150000, subsGained: 1200, revenue: 2300 },
        ],
        trafficSources: [
          { source: 'SHORTS', views: 4500000, watchHours: 1200000 },
          { source: 'BROWSE', views: 1500000, watchHours: 460000 },
          { source: 'SUGGESTED', views: 800000, watchHours: 240000 },
        ],
      },
      recentVideos: [
        {
          id: 'demo-v4',
          title: 'Creator Studio Multi-Cam Rig Tour',
          duration: '12:28',
          views: 723000,
          likes: 59800,
          comments: 3824,
          engagementRate: 8.8,
          privacyStatus: 'public',
          publishedAt: '2026-12-03T09:00:00Z',
          thumbnail: makeThumbSvg('STUDIO RIG', '#1e1b4b', '#0f172a', '#f43f5e'),
          tags: ['studio', 'camera', 'creator'],
        },
      ],
    },
  ];

  const schedules = [
    {
      id: 'sch-1',
      channelId: 'demo-yt-1',
      channelTitle: 'YouTube 1',
      format: 'long',
      title: 'Tutorial Lengkap Cloudflare Workers + YouTube API',
      scheduledFor: '2026-12-06T19:00',
      niche: 'Teknologi & AI',
      notes: 'Video tutorial panjang 16:9 lengkap dengan chapter.',
      status: 'planned',
    },
    {
      id: 'sch-2',
      channelId: 'demo-yt-4',
      channelTitle: 'YouTube 4',
      format: 'shorts',
      title: '5 Niche YouTube Faceless RPM Tertinggi 2026',
      scheduledFor: '2026-12-07T12:00',
      niche: 'Ternak Shorts',
      notes: 'Video vertikal 9:16 durasi 45 detik.',
      status: 'planned',
    },
  ];

  const comments = [
    {
      threadId: 'demo-c1',
      commentId: 'demo-c1',
      channelId: 'demo-yt-1',
      channelTitle: 'YouTube 1',
      channelThumbnail: makeAvatarSvg('YT', '#ef4444', '#b91c1c'),
      videoId: 'demo-v1',
      videoTitle: '2026 AI Automation Setup Guide',
      videoThumbnail: makeThumbSvg('AI AUTOMATION', '#0f172a', '#1e3a8a', '#38bdf8'),
      authorName: '@RizkyTechID',
      authorAvatar: makeAvatarSvg('R', '#0ea5e9', '#1d4ed8'),
      text: 'Penjelasannya super rapi bang, langsung saya praktekkan di Cloudflare!',
      likeCount: 14,
      publishedAt: new Date(Date.now() - 1800_000).toISOString(),
      replies: [],
      isSpam: false,
      spamReason: '',
    },
    {
      threadId: 'demo-c2',
      commentId: 'demo-c2',
      channelId: 'demo-yt-2',
      channelTitle: 'YouTube 2',
      channelThumbnail: makeAvatarSvg('Y2', '#3b82f6', '#1d4ed8'),
      videoId: 'demo-v2',
      videoTitle: '24 Hours Surviving Off-Grid Camp',
      videoThumbnail: makeThumbSvg('OFF-GRID 24H', '#064e3b', '#0f172a', '#22c55e'),
      authorName: '@PromoGacor88',
      authorAvatar: makeAvatarSvg('P', '#ef4444', '#991b1b'),
      text: 'Mau cuan maxwin gacor hari ini? Klik link https://t.me/contohspam sekarang!',
      likeCount: 0,
      publishedAt: new Date(Date.now() - 900_000).toISOString(),
      replies: [],
      isSpam: true,
      spamReason: 'Mengandung link eksternal',
    },
    {
      threadId: 'demo-c3',
      commentId: 'demo-c3',
      channelId: 'demo-yt-4',
      channelTitle: 'YouTube 4',
      channelThumbnail: makeAvatarSvg('Y4', '#ef4444', '#dc2626'),
      videoId: 'demo-v4',
      videoTitle: 'Creator Studio Multi-Cam Rig Tour',
      videoThumbnail: makeThumbSvg('STUDIO RIG', '#1e1b4b', '#0f172a', '#f43f5e'),
      authorName: '@SlotIndoResmi',
      authorAvatar: makeAvatarSvg('S', '#f59e0b', '#b45309'),
      text: 'Daftar slot gacor terpercaya cek bio kami sekarang!',
      likeCount: 0,
      publishedAt: new Date(Date.now() - 300_000).toISOString(),
      replies: [],
      isSpam: true,
      spamReason: 'Kata kunci spam: "slot"',
    },
  ];

  const oauthProjects = [
    {
      id: 'env-default',
      name: 'Project Utama (Cloudflare Env)',
      clientId: 'demo-111111-main.apps.googleusercontent.com',
      maskedClientId: 'demo-111111...googleusercontent.com',
      isEnvDefault: true,
      enabled: true,
      hasClientSecret: true,
      dailyQuotaLimit: 10000,
      usedUnits: 3300,
      remainingUnits: 6700,
      channelCount: 2,
    },
    {
      id: 'demo-gcp-2',
      name: 'Project Ternak 2',
      clientId: 'demo-222222-ternak2.apps.googleusercontent.com',
      maskedClientId: 'demo-222222...googleusercontent.com',
      isEnvDefault: false,
      enabled: true,
      hasClientSecret: true,
      dailyQuotaLimit: 10000,
      usedUnits: 1650,
      remainingUnits: 8350,
      channelCount: 2,
    },
  ];

  return {
    channels,
    schedules,
    comments,
    oauthProjects,
    oauthRotationMode: 'least_loaded',
    recommendedNextProjectId: 'demo-gcp-2',
  };
}

export function formatCompact(num) {
  const n = Number(num || 0);
  const abs = Math.abs(n);
  if (abs >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(1).replace(/\.0$/, '')}B`;
  if (abs >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (abs >= 10_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return Math.round(n).toLocaleString('id-ID');
}

export function formatCurrency(usdAmount, currency = 'USD', usdToIdrRate = 16200) {
  const val = Number(usdAmount || 0);
  if (currency === 'IDR') {
    const idr = val * Number(usdToIdrRate || 16200);
    if (idr >= 1_000_000_000) return `Rp ${(idr / 1_000_000_000).toFixed(2)}M`;
    if (idr >= 1_000_000) return `Rp ${(idr / 1_000_000).toFixed(1)}Jt`;
    if (idr >= 1_000) return `Rp ${(idr / 1_000).toFixed(0)}Rb`;
    return `Rp ${Math.round(idr).toLocaleString('id-ID')}`;
  }
  if (val >= 1_000_000) return `$${(val / 1_000_000).toFixed(2)}M`;
  if (val >= 1_000) return `$${(val / 1_000).toFixed(1)}K`;
  return `$${val.toFixed(2)}`;
}

const regionNames = typeof Intl !== 'undefined' && Intl.DisplayNames
  ? new Intl.DisplayNames(['id'], { type: 'region' })
  : null;

export function countryLabel(code) {
  const c = String(code || '').toUpperCase();
  if (!c || c.length !== 2) return { flag: '🌐', name: c || 'Tidak Diketahui', code: c || '--' };
  const flag = String.fromCodePoint(...[...c].map((ch) => 127397 + ch.charCodeAt(0)));
  let name = c;
  try {
    name = regionNames ? regionNames.of(c) || c : c;
  } catch {
    name = c;
  }
  return { flag, name, code: c };
}
