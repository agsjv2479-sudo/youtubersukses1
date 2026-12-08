function buildSmoothPath(points) {
  if (!points.length) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  let d = `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i === 0 ? i : i - 1];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2 < points.length ? i + 2 : i + 1];
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
  }
  return d;
}

export function renderSparkline(container, values, colorHex) {
  if (!container) return;
  const data = values && values.length >= 2 ? values : [10, 14, 12, 18, 16, 24, 22, 28];
  const w = 220;
  const h = 48;
  const padY = 6;
  const min = Math.min(...data);
  const max = Math.max(...data);
  const span = max - min || 1;

  const pts = data.map((v, i) => ({
    x: (i / (data.length - 1)) * w,
    y: h - padY - ((v - min) / span) * (h - padY * 2),
  }));

  const linePath = buildSmoothPath(pts);
  const areaPath = `${linePath} L ${w} ${h} L 0 ${h} Z`;
  const gid = `sp_${Math.random().toString(36).slice(2, 8)}`;

  container.innerHTML = `
    <svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" style="width:100%;height:100%;display:block;overflow:visible;">
      <defs>
        <linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${colorHex}" stop-opacity="0.38"/>
          <stop offset="100%" stop-color="${colorHex}" stop-opacity="0.0"/>
        </linearGradient>
        <filter id="${gid}_glow" x="-10%" y="-30%" width="120%" height="160%">
          <feGaussianBlur stdDeviation="2.5" result="blur"/>
          <feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge>
        </filter>
      </defs>
      <path d="${areaPath}" fill="url(#${gid})" />
      <path d="${linePath}" fill="none" stroke="${colorHex}" stroke-width="2.2" filter="url(#${gid}_glow)" />
    </svg>
  `;
}

export function renderPerformanceChart(container, dailyData, formatCompact) {
  if (!container) return;
  if (!dailyData || dailyData.length === 0) {
    container.innerHTML = `<div class="muted small" style="display:flex;align-items:center;justify-content:center;height:100%;">Data grafik belum tersedia. Klik Sinkron untuk mengambil data dari YouTube.</div>`;
    return;
  }

  const w = 640;
  const h = 245;
  const padL = 44;
  const padR = 44;
  const padT = 16;
  const padB = 28;
  const innerW = w - padL - padR;
  const innerH = h - padT - padB;

  const viewsArr = dailyData.map((d) => Number(d.views || 0));
  const subsArr = dailyData.map((d) => Number(d.netSubs ?? d.subsGained ?? 0));

  const maxViews = Math.max(...viewsArr, 10);
  const minSubs = Math.min(...subsArr, 0);
  const maxSubs = Math.max(...subsArr, 10);
  const subSpan = maxSubs - minSubs || 1;

  const viewPts = dailyData.map((d, i) => ({
    x: padL + (dailyData.length === 1 ? innerW / 2 : (i / (dailyData.length - 1)) * innerW),
    y: padT + innerH - (Number(d.views || 0) / maxViews) * innerH,
  }));

  const subPts = dailyData.map((d, i) => ({
    x: padL + (dailyData.length === 1 ? innerW / 2 : (i / (dailyData.length - 1)) * innerW),
    y: padT + innerH - ((Number(d.netSubs ?? d.subsGained ?? 0) - minSubs) / subSpan) * innerH,
  }));

  const viewLine = buildSmoothPath(viewPts);
  const viewArea = `${viewLine} L ${viewPts[viewPts.length - 1].x.toFixed(2)} ${padT + innerH} L ${viewPts[0].x.toFixed(2)} ${padT + innerH} Z`;
  const subLine = buildSmoothPath(subPts);

  const gridLines = [0, 0.25, 0.5, 0.75, 1].map((t) => {
    const y = padT + innerH - t * innerH;
    const vLabel = formatCompact(maxViews * t);
    const sLabel = formatCompact(minSubs + subSpan * t);
    return `
      <line x1="${padL}" y1="${y.toFixed(1)}" x2="${w - padR}" y2="${y.toFixed(1)}" stroke="rgba(148,163,184,0.12)" stroke-width="1" />
      <text x="${padL - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="#64748b" font-size="10">${vLabel}</text>
      <text x="${w - padR + 8}" y="${(y + 4).toFixed(1)}" text-anchor="start" fill="#64748b" font-size="10">${sLabel}</text>
    `;
  }).join('');

  const step = Math.max(1, Math.floor(dailyData.length / 6));
  const xLabels = dailyData
    .map((d, idx) => {
      if (idx % step !== 0 && idx !== dailyData.length - 1) return '';
      const x = viewPts[idx].x;
      return `<text x="${x.toFixed(1)}" y="${h - 7}" text-anchor="middle" fill="#64748b" font-size="10">${d.date.slice(5)}</text>`;
    })
    .join('');

  container.innerHTML = `
    <svg id="perf-svg" viewBox="0 0 ${w} ${h}" style="width:100%;height:100%;display:block;">
      <defs>
        <linearGradient id="perfCyanFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#22d3ee" stop-opacity="0.28"/>
          <stop offset="100%" stop-color="#22d3ee" stop-opacity="0.0"/>
        </linearGradient>
        <filter id="perfGlow" x="-10%" y="-10%" width="120%" height="120%">
          <feGaussianBlur stdDeviation="2.4" result="blur"/>
          <feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge>
        </filter>
      </defs>
      ${gridLines}
      ${xLabels}
      <path d="${viewArea}" fill="url(#perfCyanFill)" />
      <path d="${viewLine}" fill="none" stroke="#22d3ee" stroke-width="2.4" filter="url(#perfGlow)" />
      <path d="${subLine}" fill="none" stroke="#f43f5e" stroke-width="2.2" filter="url(#perfGlow)" />
      <line id="hover-line" x1="0" y1="${padT}" x2="0" y2="${padT + innerH}" stroke="rgba(148,163,184,0.4)" stroke-dasharray="4 4" visibility="hidden" />
      <circle id="hover-dot-view" r="4.5" fill="#22d3ee" stroke="#ffffff" stroke-width="1.5" visibility="hidden" />
      <circle id="hover-dot-sub" r="4.5" fill="#f43f5e" stroke="#ffffff" stroke-width="1.5" visibility="hidden" />
      <rect id="hover-zone" x="${padL}" y="${padT}" width="${innerW}" height="${innerH}" fill="transparent" style="cursor:crosshair;" />
    </svg>
    <div id="perf-tooltip" class="chart-tooltip hidden"></div>
  `;

  const svg = container.querySelector('#perf-svg');
  const zone = container.querySelector('#hover-zone');
  const hoverLine = container.querySelector('#hover-line');
  const dotV = container.querySelector('#hover-dot-view');
  const dotS = container.querySelector('#hover-dot-sub');
  const tip = container.querySelector('#perf-tooltip');

  zone.addEventListener('mousemove', (e) => {
    const rect = svg.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * w;
    const ratio = Math.min(1, Math.max(0, (relX - padL) / innerW));
    const idx = Math.round(ratio * (dailyData.length - 1));
    const item = dailyData[idx];
    const vp = viewPts[idx];
    const sp = subPts[idx];
    if (!item || !vp || !sp) return;

    hoverLine.setAttribute('x1', vp.x);
    hoverLine.setAttribute('x2', vp.x);
    hoverLine.setAttribute('visibility', 'visible');

    dotV.setAttribute('cx', vp.x);
    dotV.setAttribute('cy', vp.y);
    dotV.setAttribute('visibility', 'visible');

    dotS.setAttribute('cx', sp.x);
    dotS.setAttribute('cy', sp.y);
    dotS.setAttribute('visibility', 'visible');

    tip.innerHTML = `
      <div style="color:#94a3b8;font-size:10.5px;margin-bottom:4px;">${item.date}</div>
      <div style="color:#22d3ee;font-weight:600;">● Penonton: ${formatCompact(item.views)}</div>
      <div style="color:#fb7185;font-weight:600;">● Subscriber: ${item.netSubs >= 0 ? '+' : ''}${formatCompact(item.netSubs)}</div>
    `;
    tip.classList.remove('hidden');

    const pctLeft = (vp.x / w) * 100;
    tip.style.left = pctLeft > 68 ? `${pctLeft - 24}%` : `${pctLeft + 3}%`;
    tip.style.top = '18px';
  });

  zone.addEventListener('mouseleave', () => {
    hoverLine.setAttribute('visibility', 'hidden');
    dotV.setAttribute('visibility', 'hidden');
    dotS.setAttribute('visibility', 'hidden');
    tip.classList.add('hidden');
  });
}
