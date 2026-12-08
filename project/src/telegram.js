function escapeTgHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function formatCompact(num) {
  const n = Number(num || 0);
  const abs = Math.abs(n);
  if (abs >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(1).replace(/\.0$/, '')}B`;
  if (abs >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (abs >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(Math.round(n));
}

function formatIdrAndUsd(usdAmount, rate = 16200) {
  const usd = Number(usdAmount || 0);
  const idr = Math.round(usd * Number(rate || 16200));
  return `Rp ${idr.toLocaleString('id-ID')} ($${usd.toFixed(2)})`;
}

function countryFlag(code) {
  const c = String(code || '').toUpperCase();
  if (c.length !== 2) return '🌐';
  return String.fromCodePoint(...[...c].map((ch) => 127397 + ch.charCodeAt(0)));
}

export function getWibClock() {
  const d = new Date(Date.now() + 7 * 3600 * 1000);
  const iso = d.toISOString();
  return {
    date: iso.slice(0, 10),
    hour: d.getUTCHours(),
    label: `${iso.slice(0, 16).replace('T', ' ')} WIB`,
  };
}

export async function sendTelegramMessage({ botToken, chatId, text }) {
  if (!botToken || !chatId) {
    throw new Error('Bot Token dan Chat ID Telegram wajib diisi.');
  }

  const res = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: String(chatId).trim(),
      text,
      parse_mode: 'HTML',
      disable_web_page_preview: true,
    }),
  });

  const data = await res.json().catch(() => ({ ok: false }));
  if (!res.ok || !data.ok) {
    throw new Error(data.description || `Gagal mengirim pesan Telegram (${res.status})`);
  }
  return data.result;
}

export async function sendTelegramPhoto({
  botToken,
  chatId,
  photoBlob = null,
  photoUrl = '',
  caption = '',
  extraText = '',
  fileName = 'creator-lndk99.png',
}) {
  if (!botToken || !chatId) {
    throw new Error('Bot Token dan Chat ID Telegram wajib diisi.');
  }

  // Telegram caption maksimal 1024 karakter
  const safeCaption = caption.length > 980 ? `${caption.slice(0, 975)}...` : caption;

  try {
    let res;
    if (photoBlob) {
      const form = new FormData();
      form.append('chat_id', String(chatId).trim());
      form.append('caption', safeCaption);
      form.append('parse_mode', 'HTML');
      form.append('photo', photoBlob, fileName);

      res = await fetch(`https://api.telegram.org/bot${botToken}/sendPhoto`, {
        method: 'POST',
        body: form,
      });
    } else if (photoUrl) {
      res = await fetch(`https://api.telegram.org/bot${botToken}/sendPhoto`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: String(chatId).trim(),
          photo: photoUrl,
          caption: safeCaption,
          parse_mode: 'HTML',
        }),
      });
    } else {
      return await sendTelegramMessage({
        botToken,
        chatId,
        text: extraText ? `${caption}\n\n${extraText}` : caption,
      });
    }

    const data = await res.json().catch(() => ({ ok: false }));
    if (!res.ok || !data.ok) {
      throw new Error(data.description || `sendPhoto failed (${res.status})`);
    }

    if (extraText && extraText.trim()) {
      await sendTelegramMessage({ botToken, chatId, text: extraText });
    }
    return data.result;
  } catch {
    // Fallback ke pesan teks jika gambar tidak bisa diambil/ditolak Telegram
    const combined = extraText ? `${caption}\n\n${extraText}` : caption;
    return await sendTelegramMessage({ botToken, chatId, text: combined });
  }
}

export async function generatePerformanceChartPng({ channels, dashboard, settings, titleOverride = '' }) {
  const rate = Number(settings?.usdToIdrRate || 16200);
  const s = dashboard?.summary || {};
  const daily = (dashboard?.daily || []).slice(-14);

  const labels = daily.length > 0
    ? daily.map((d) => d.date.slice(5))
    : ['H-6', 'H-5', 'H-4', 'H-3', 'H-2', 'H-1', 'Hari Ini'];
  const viewsData = daily.length > 0 ? daily.map((d) => d.views) : [0, 0, 0, 0, 0, 0, 0];
  const subsData = daily.length > 0 ? daily.map((d) => d.netSubs) : [0, 0, 0, 0, 0, 0, 0];

  const chartTitle = titleOverride || `CREATOR LNDK99 • ${channels.length} Channel Aktif`;
  const subTitle = `Subs: ${formatCompact(s.totalSubscribers)}  |  Views 30h: ${formatCompact(s.combinedViews)}  |  Est: ${formatIdrAndUsd(s.estimatedRevenue, rate)}`;

  const chartConfig = {
    type: 'line',
    data: {
      labels,
      datasets: [
        {
          label: 'Penonton (Views)',
          data: viewsData,
          yAxisID: 'y',
          borderColor: '#22d3ee',
          backgroundColor: 'rgba(34, 211, 238, 0.18)',
          fill: true,
          tension: 0.38,
          borderWidth: 3,
          pointRadius: 2.5,
          pointBackgroundColor: '#22d3ee',
        },
        {
          label: 'Subscriber Baru',
          data: subsData,
          yAxisID: 'y1',
          borderColor: '#f43f5e',
          backgroundColor: 'rgba(244, 63, 94, 0.1)',
          fill: false,
          tension: 0.38,
          borderWidth: 2.5,
          pointRadius: 2.5,
          pointBackgroundColor: '#f43f5e',
        },
      ],
    },
    options: {
      plugins: {
        legend: {
          labels: { color: '#cbd5e1', font: { size: 12, weight: 'bold' } },
        },
        title: {
          display: true,
          text: chartTitle,
          color: '#f8fafc',
          font: { size: 18, weight: 'bold' },
          padding: { top: 10, bottom: 4 },
        },
        subtitle: {
          display: true,
          text: subTitle,
          color: '#38bdf8',
          font: { size: 13, weight: 'bold' },
          padding: { bottom: 14 },
        },
      },
      scales: {
        x: {
          ticks: { color: '#94a3b8' },
          grid: { color: 'rgba(148, 163, 184, 0.12)' },
        },
        y: {
          position: 'left',
          ticks: { color: '#22d3ee' },
          grid: { color: 'rgba(148, 163, 184, 0.12)' },
        },
        y1: {
          position: 'right',
          ticks: { color: '#fb7185' },
          grid: { drawOnChartArea: false },
        },
      },
    },
  };

  try {
    const res = await fetch('https://quickchart.io/chart', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        version: '4',
        width: 900,
        height: 460,
        backgroundColor: '#090f1d',
        format: 'png',
        chart: chartConfig,
      }),
    });
    if (!res.ok) return null;
    return await res.blob();
  } catch {
    return null;
  }
}

export async function generateCountryBarChartPng({ countries, settings }) {
  const top = (countries || []).slice(0, 6);
  if (!top.length) return null;

  const chartConfig = {
    type: 'bar',
    data: {
      labels: top.map((c) => `${c.code} (${c.sharePercent || 0}%)`),
      datasets: [
        {
          label: 'Penonton (Views 30h)',
          data: top.map((c) => c.views),
          backgroundColor: ['#38bdf8', '#22d3ee', '#14b8a6', '#6366f1', '#3b82f6', '#f43f5e'],
          borderRadius: 6,
        },
      ],
    },
    options: {
      indexAxis: 'y',
      plugins: {
        legend: { display: false },
        title: {
          display: true,
          text: 'CREATOR LNDK99 • Top Negara Penonton',
          color: '#f8fafc',
          font: { size: 17, weight: 'bold' },
        },
      },
      scales: {
        x: { ticks: { color: '#94a3b8' }, grid: { color: 'rgba(148,163,184,0.12)' } },
        y: { ticks: { color: '#f1f5f9', font: { weight: 'bold' } }, grid: { display: false } },
      },
    },
  };

  try {
    const res = await fetch('https://quickchart.io/chart', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        version: '4',
        width: 820,
        height: 400,
        backgroundColor: '#090f1d',
        format: 'png',
        chart: chartConfig,
      }),
    });
    if (!res.ok) return null;
    return await res.blob();
  } catch {
    return null;
  }
}

export function buildDailyReportMessages({ channels, dashboard, settings }) {
  const rate = Number(settings?.usdToIdrRate || 16200);
  const s = dashboard?.summary || {};
  const daily = dashboard?.daily || [];
  const latestDay = daily.length > 0 ? daily[daily.length - 1] : null;
  const clock = getWibClock();

  const captionLines = [
    `📊 <b>LAPORAN HARIAN CREATOR LNDK99</b>`,
    `🕒 <i>${escapeTgHtml(clock.label)}</i>`,
    ``,
    `<b>Ringkasan Gabungan (${channels.length} Channel)</b>`,
    `👥 Total Subscriber: <b>${formatCompact(s.totalSubscribers)}</b>`,
    `👁️ Tayangan (30h): <b>${formatCompact(s.combinedViews)}</b>`,
    `⏱️ Jam Tonton (30h): <b>${formatCompact(s.watchHours)} Jam</b>`,
    `💰 Penghasilan (30h): <b>${escapeTgHtml(formatIdrAndUsd(s.estimatedRevenue, rate))}</b>`,
  ];

  if (latestDay) {
    captionLines.push(
      ``,
      `📅 <b>Update Harian (${escapeTgHtml(latestDay.date)})</b>`,
      `• Views: <b>+${formatCompact(latestDay.views)}</b> | Subs: <b>${latestDay.netSubs >= 0 ? '+' : ''}${formatCompact(latestDay.netSubs)}</b>`,
      `• Penghasilan: <b>${escapeTgHtml(formatIdrAndUsd(latestDay.revenue, rate))}</b>`
    );
  }

  const detailLines = [];
  if (channels.length > 0) {
    detailLines.push(`📺 <b>Rincian Per Channel</b>`);
    for (const ch of channels.slice(0, 15)) {
      const subs = formatCompact(ch.statistics?.subscriberCount || 0);
      const views30 = formatCompact(ch.analytics?.periodTotals?.views || 0);
      const rev30 = formatIdrAndUsd(ch.analytics?.periodTotals?.revenue || 0, rate);
      const icon = ch.status === 'error' ? '⚠️' : '🟢';
      detailLines.push(
        `${icon} <b>${escapeTgHtml(ch.title)}</b> — ${subs} subs • ${views30} views • ${escapeTgHtml(rev30)}`
      );
      if (ch.status === 'error' && ch.lastError) {
        detailLines.push(`   <i>Error: ${escapeTgHtml(ch.lastError)}</i>`);
      }
    }
  } else {
    detailLines.push(`<i>Belum ada channel YouTube terhubung.</i>`);
  }

  const topCountries = (dashboard?.countries || []).slice(0, 6);
  if (topCountries.length > 0) {
    detailLines.push(``, `🌍 <b>Negara Penonton Teratas (30h)</b>`);
    for (const c of topCountries) {
      detailLines.push(
        `${countryFlag(c.code)} <b>${escapeTgHtml(c.code)}</b> — ${formatCompact(c.views)} views (${c.sharePercent || 0}%) • ${escapeTgHtml(formatIdrAndUsd(c.revenue, rate))}`
      );
    }
  }

  const caption = captionLines.join('\n');
  const details = detailLines.join('\n');

  if (caption.length + details.length + 2 <= 960) {
    return { caption: `${caption}\n\n${details}`, extraText: '' };
  }
  return { caption, extraText: details };
}

export function formatUploadNotificationHtml({ channelTitle, videoTitle, videoId, privacyStatus, publishAt }) {
  const privacyMap = {
    public: 'Publik',
    unlisted: 'Tidak Publik',
    private: 'Pribadi',
  };
  const lines = [
    `🎬 <b>UPLOAD VIDEO YOUTUBE BERHASIL</b>`,
    `🕒 <i>${escapeTgHtml(getWibClock().label)}</i>`,
    ``,
    `📺 Channel: <b>${escapeTgHtml(channelTitle || 'YouTube')}</b>`,
    `📝 Judul: <b>${escapeTgHtml(videoTitle || 'Tanpa Judul')}</b>`,
    `🔒 Privasi: <b>${escapeTgHtml(privacyMap[privacyStatus] || privacyStatus || 'Pribadi')}</b>`,
  ];
  if (publishAt) {
    lines.push(`🗓️ Jadwal Tayang: <b>${escapeTgHtml(publishAt)}</b>`);
  }
  if (videoId) {
    lines.push(`🔗 Link: https://youtu.be/${encodeURIComponent(videoId)}`);
  }
  return lines.join('\n');
}

export function formatNewVideoDetectedHtml({ channelTitle, video }) {
  return [
    `🆕 <b>VIDEO BARU TERDETEKSI DI CHANNEL</b>`,
    `🕒 <i>${escapeTgHtml(getWibClock().label)}</i>`,
    ``,
    `📺 Channel: <b>${escapeTgHtml(channelTitle)}</b>`,
    `🎬 Judul: <b>${escapeTgHtml(video.title)}</b>`,
    `⏱️ Durasi: <b>${escapeTgHtml(video.duration || '-')}</b> • 👁️ Views: <b>${formatCompact(video.views || 0)}</b>`,
    `🔗 https://youtu.be/${encodeURIComponent(video.id)}`,
  ].join('\n');
}

export function formatMilestoneHtml({ channelTitle, milestoneSubs, currentSubs, viewGain }) {
  const lines = [
    `🚀 <b>UPDATE PERFORMA CHANNEL!</b>`,
    `🕒 <i>${escapeTgHtml(getWibClock().label)}</i>`,
    ``,
    `📺 Channel: <b>${escapeTgHtml(channelTitle)}</b>`,
  ];
  if (milestoneSubs) {
    lines.push(`🎉 Tembus Milestone: <b>${formatCompact(milestoneSubs)} Subscriber!</b> (Sekarang: ${formatCompact(currentSubs)})`);
  }
  if (viewGain) {
    lines.push(`🔥 Lonjakan Penonton: <b>+${formatCompact(viewGain)} views baru</b> sejak cek terakhir!`);
  }
  return lines.join('\n');
}

export function formatChannelConnectedHtml({ channel }) {
  const stats = channel.statistics || {};
  return [
    `🔗 <b>AKUN YOUTUBE BARU TERHUBUNG</b>`,
    `🕒 <i>${escapeTgHtml(getWibClock().label)}</i>`,
    ``,
    `📺 Channel: <b>${escapeTgHtml(channel.title)}</b>`,
    `👥 Subscriber: <b>${formatCompact(stats.subscriberCount || 0)}</b>`,
    `👁️ Total Views: <b>${formatCompact(stats.viewCount || 0)}</b>`,
    `🎞️ Total Video: <b>${formatCompact(stats.videoCount || 0)}</b>`,
  ].join('\n');
}

export function formatChannelErrorHtml({ channelTitle, errorMessage }) {
  return [
    `⚠️ <b>PERINGATAN KONEKSI CHANNEL YOUTUBE</b>`,
    `🕒 <i>${escapeTgHtml(getWibClock().label)}</i>`,
    ``,
    `📺 Channel: <b>${escapeTgHtml(channelTitle)}</b>`,
    `❌ Detail: <code>${escapeTgHtml(errorMessage)}</code>`,
    `💡 Silakan buka dashboard dan hubungkan ulang akun jika token kedaluwarsa.`,
  ].join('\n');
}
