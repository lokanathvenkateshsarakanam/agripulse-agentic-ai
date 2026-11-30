(function (ns) {
const { formatMoney } = ns.crops;

function renderClimateChart(container, days, optimalRange) {
  if (!days || days.length === 0) {
    container.innerHTML = '';
    return;
  }

  const width = 420;
  const height = 122;
  const padX = 28;
  const padTop = 18;
  const padBottom = 24;
  const plotW = width - padX * 2;
  const plotH = height - padTop - padBottom;

  const temps = days.flatMap((d) => [d.tMax, d.tMin]);
  const minT = Math.min(...temps, optimalRange[0]) - 2;
  const maxT = Math.max(...temps, optimalRange[1]) + 2;
  const maxRain = Math.max(10, ...days.map((d) => d.rainMm));

  const xAt = (i) => padX + (i / Math.max(1, days.length - 1)) * plotW;
  const yTemp = (t) => padTop + ((maxT - t) / Math.max(1, maxT - minT)) * plotH;

  const optTop = yTemp(optimalRange[1]);
  const optBot = yTemp(optimalRange[0]);

  const avgPoints = days.map((d, i) => `${xAt(i).toFixed(1)},${yTemp(d.tAvg).toFixed(1)}`).join(' ');

  const rainBars = days
    .map((d, i) => {
      const barH = (d.rainMm / maxRain) * (plotH * 0.55);
      const x = xAt(i) - 7;
      const y = padTop + plotH - barH;
      return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="14" height="${barH.toFixed(1)}" rx="3" fill="rgba(56,189,248,0.32)" />`;
    })
    .join('');

  const labels = days
    .map((d, i) => {
      const x = xAt(i);
      const yDot = yTemp(d.tAvg);
      return `
        <circle cx="${x.toFixed(1)}" cy="${yDot.toFixed(1)}" r="3.4" fill="#4ade80" />
        <text x="${x.toFixed(1)}" y="${(yDot - 7).toFixed(1)}" text-anchor="middle" font-size="9.5" fill="currentColor" opacity="0.85">${d.tAvg}°</text>
        <text x="${x.toFixed(1)}" y="${height - 6}" text-anchor="middle" font-size="9.5" fill="currentColor" opacity="0.6">${d.label}</text>
      `;
    })
    .join('');

  container.innerHTML = `
    <div style="display:flex;justify-content:space-between;font-size:0.72rem;opacity:0.78;margin-bottom:4px;">
      <span>7-Day Temp (°C) vs Ideal Band (${optimalRange[0]}–${optimalRange[1]}°C)</span>
      <span>Blue Bars: Rain (mm)</span>
    </div>
    <svg viewBox="0 0 ${width} ${height}" width="100%" height="118" role="img" aria-label="7-day temperature and rainfall chart">
      <rect x="${padX}" y="${optTop.toFixed(1)}" width="${plotW}" height="${Math.max(4, optBot - optTop).toFixed(1)}" fill="rgba(74,222,128,0.12)" rx="4" />
      ${rainBars}
      <polyline fill="none" stroke="#4ade80" stroke-width="2.2" points="${avgPoints}" />
      ${labels}
    </svg>
  `;
}

function renderMarketScenarioChart(container, scenarios, currency) {
  const items = [
    { key: 'Downside (-12% Yield / Low Price)', val: scenarios.downside.profitUsd, color: '#fb7185' },
    { key: 'Base Case (Expected)', val: scenarios.base.profitUsd, color: '#4ade80' },
    { key: 'Upside (Strong Mandi)', val: scenarios.upside.profitUsd, color: '#2dd4bf' },
  ];

  const maxAbs = Math.max(100, ...items.map((i) => Math.abs(i.val)));

  const rows = items
    .map((item) => {
      const pct = Math.min(100, Math.max(6, Math.round((Math.abs(item.val) / maxAbs) * 100)));
      const barColor = item.val < 0 ? '#fb7185' : item.color;
      return `
        <div style="display:flex;flex-direction:column;gap:4px;margin-bottom:8px;">
          <div style="display:flex;justify-content:space-between;font-size:0.76rem;">
            <span style="opacity:0.82;">${item.key}</span>
            <strong style="font-family:var(--font-mono);color:${barColor};">${formatMoney(item.val, currency)}</strong>
          </div>
          <div style="height:8px;border-radius:999px;background:rgba(255,255,255,0.06);overflow:hidden;">
            <div style="height:100%;width:${pct}%;border-radius:999px;background:${barColor};transition:width 0.35s ease;"></div>
          </div>
        </div>
      `;
    })
    .join('');

  container.innerHTML = `
    <div style="font-size:0.72rem;opacity:0.78;margin-bottom:8px;">Net Profit Stress-Test Scenarios (${currency})</div>
    ${rows}
  `;
}

ns.charts = {
  renderClimateChart,
  renderMarketScenarioChart,
};
})(window.AgriPulse = window.AgriPulse || {});
