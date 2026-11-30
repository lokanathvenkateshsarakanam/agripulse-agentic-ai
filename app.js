(function (ns) {
const { CROPS_DB, formatMoney } = ns.crops;
const { MultiAgentOrchestrator } = ns.orchestrator;
const { renderClimateChart, renderMarketScenarioChart } = ns.charts;

const orchestrator = new MultiAgentOrchestrator();
const GEMINI_KEY_STORAGE = 'agripulse_gemini_api_key';

let coordsOverride = null;
let lastResult = null;

const $ = (id) => document.getElementById(id);

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatSimpleMarkdown(text) {
  const escaped = escapeHtml(text);
  return escaped
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\n\n/g, '<br><br>')
    .replace(/\n/g, '<br>');
}

function populateCropDatalist() {
  const list = $('crop-options');
  list.innerHTML = CROPS_DB.map((c) => `<option value="${escapeHtml(c.name)}"></option>`).join('');
}

function getMissionInput() {
  return {
    location: $('input-location').value.trim() || 'Nashik, India',
    crop: $('input-crop').value.trim() || 'Tomato',
    acreage: Math.max(0.5, Number($('input-acreage').value) || 5),
    currency: $('input-currency').value || 'INR',
    soil: $('input-soil').value || 'loam',
    riskAppetite: $('input-risk').value || 'balanced',
    symptoms: $('input-symptoms').value.trim(),
    coordsOverride,
  };
}

function resetAgentNodes() {
  document.querySelectorAll('.agent-node').forEach((node) => {
    node.classList.remove('active', 'done');
  });
}

function markAgentState(agentKey, state) {
  const node = document.querySelector(`.agent-node[data-agent="${agentKey}"]`);
  if (!node) return;
  if (state === 'active') {
    document.querySelectorAll('.agent-node.active').forEach((n) => {
      if (n !== node) {
        n.classList.remove('active');
        n.classList.add('done');
      }
    });
    node.classList.add('active');
    node.classList.remove('done');
  } else if (state === 'all-done') {
    document.querySelectorAll('.agent-node').forEach((n) => {
      n.classList.remove('active');
      n.classList.add('done');
    });
  }
}

function appendTraceEntry(evt) {
  const log = $('trace-log');
  if (log.querySelector('.trace-empty')) {
    log.innerHTML = '';
  }

  markAgentState(evt.agent, 'active');

  const div = document.createElement('div');
  div.className = `trace-entry ${evt.kind}`;
  div.innerHTML = `
    <div class="trace-meta">
      <span class="trace-agent-name">${escapeHtml(evt.agent.toUpperCase())} • ${escapeHtml(evt.kind.replace('_', ' '))}</span>
      <span>${escapeHtml(evt.timestamp)}</span>
    </div>
    <div>${escapeHtml(evt.message)}</div>
  `;
  log.appendChild(div);
  log.scrollTop = log.scrollHeight;
}

function setScorePill(el, label, tone) {
  el.textContent = label;
  el.className = `score-pill ${tone}`;
}

function renderDashboard(result) {
  lastResult = result;
  const { input, crop, climate, climateFit, market, pest, alternatives, synthesis } = result;
  const cur = input.currency;

  // Source pill
  $('weather-source-pill').innerHTML = `
    <span class="dot live"></span>
    <span>${escapeHtml(climate.source)}</span>
  `;

  // Synthesis Banner
  $('synthesis-headline').textContent = synthesis.headline;
  $('synthesis-summary').textContent = synthesis.summary;

  const ring = $('overall-score-ring');
  ring.style.setProperty('--pct', synthesis.overallIndex);
  ring.setAttribute('data-score', synthesis.overallIndex);

  $('kpi-climate').textContent = `${climateFit.score}/100`;
  $('kpi-climate-sub').textContent = `${climateFit.grade} • ${climate.avgTemp7d}°C avg`;

  $('kpi-profit').textContent = formatMoney(market.scenarios.base.profitUsd, cur);
  $('kpi-profit-sub').textContent = `${market.baseRoiPct}% ROI (${input.acreage} ac)`;

  $('kpi-risk').textContent = `${market.marketRiskScore}/100`;
  $('kpi-risk-sub').textContent = market.riskTier;

  $('kpi-pest').textContent = `${pest.peakThreat}%`;
  $('kpi-pest-sub').textContent = pest.threatLabel;

  const conflictBanner = $('conflict-banner');
  conflictBanner.hidden = false;
  $('conflict-text').textContent = synthesis.conflictResolution;

  // Climate Card
  setScorePill(
    $('climate-badge'),
    `${climateFit.score}/100`,
    climateFit.score >= 74 ? 'good' : climateFit.score >= 55 ? 'warn' : 'bad'
  );
  $('w-temp').textContent = `${climate.currentTemp}°C`;
  $('w-humidity').textContent = `${climate.avgHumidity7d}%`;
  $('w-rain').textContent = `${climate.totalRain7d} mm`;
  $('w-window').textContent = crop.climate.sowingWindow.split('(')[0].trim();

  renderClimateChart($('climate-chart-box'), climate.days, [crop.climate.tempMin, crop.climate.tempMax]);

  $('climate-advice').innerHTML = climateFit.advice
    .map((line) => `<li>${escapeHtml(line)}</li>`)
    .join('');

  // Market Card
  setScorePill(
    $('market-badge'),
    market.riskTier,
    market.marketRiskScore < 42 ? 'good' : market.marketRiskScore < 68 ? 'warn' : 'bad'
  );
  $('m-cost').textContent = formatMoney(market.totalCostUsd, cur);
  $('m-yield').textContent = `${market.totalYieldTons} t`;
  $('m-roi').textContent = `${market.baseRoiPct}%`;
  $('m-breakeven').textContent = `${formatMoney(market.breakEvenPerTonUsd, cur)}/t`;

  renderMarketScenarioChart($('market-chart-box'), market.scenarios, cur);

  $('market-advice').innerHTML = market.advice
    .map((line) => `<li>${escapeHtml(line)}</li>`)
    .join('');

  // Pest Card
  setScorePill(
    $('pest-badge'),
    `${pest.threatLabel} (${pest.peakThreat}%)`,
    pest.peakThreat < 45 ? 'good' : pest.peakThreat < 70 ? 'warn' : 'bad'
  );

  const diagBox = $('symptom-diagnosis-box');
  if (pest.diagnosis) {
    diagBox.hidden = false;
    $('diag-confidence').textContent = `${pest.diagnosis.confidence}: ${pest.diagnosis.pestName}`;
    $('diag-summary').textContent = pest.diagnosis.summary;
  } else {
    diagBox.hidden = true;
  }

  $('pest-grid').innerHTML = pest.threats
    .map((t) => {
      const color = t.probability >= 68 ? '#fb7185' : t.probability >= 45 ? '#fbbf24' : '#4ade80';
      return `
        <div class="pest-item">
          <div class="pest-top">
            <div>
              <h4>${escapeHtml(t.name)}</h4>
              <span class="pest-type">${escapeHtml(t.type)} • Severity: ${escapeHtml(t.severity)}</span>
            </div>
            <span class="score-pill ${t.probability >= 68 ? 'bad' : t.probability >= 45 ? 'warn' : 'good'}">${t.probability}%</span>
          </div>
          <div class="prob-bar">
            <div class="prob-fill" style="width:${t.probability}%;background:${color};"></div>
          </div>
          <div class="pest-meta">
            <strong>Climate Triggers:</strong> ${escapeHtml(t.activeTriggers.join(', '))}
          </div>
          <div class="ipm-list">
            <div><span class="ipm-badge prev">Prevent</span>${escapeHtml(t.preventive)}</div>
            <div><span class="ipm-badge org">Organic</span>${escapeHtml(t.organic)}</div>
            <div><span class="ipm-badge chem">Targeted</span>${escapeHtml(t.chemical)}</div>
          </div>
        </div>
      `;
    })
    .join('');

  // Comparison Table
  $('comparison-tbody').innerHTML = alternatives
    .map(
      (alt) => `
      <tr class="${alt.isSelected ? 'selected-row' : ''}" data-crop-name="${escapeHtml(alt.name)}">
        <td><strong>${escapeHtml(alt.name)}</strong><br><small style="color:var(--text-soft)">${escapeHtml(alt.category)}</small></td>
        <td><strong>${alt.climateScore}/100</strong></td>
        <td><strong>${formatMoney(alt.baseProfitUsd, cur)}</strong><br><small style="color:var(--text-soft)">${alt.baseRoiPct}% ROI</small></td>
        <td>${alt.marketRiskScore}/100 (${escapeHtml(alt.riskTier)})</td>
        <td>${alt.peakPestProb}% (${escapeHtml(alt.pestLabel)})</td>
        <td><span class="chip">${escapeHtml(alt.verdict)}</span></td>
      </tr>
    `
    )
    .join('');
}

async function launchAnalysis() {
  const btn = $('btn-run-agents');
  const chip = $('trace-status-chip');

  btn.disabled = true;
  btn.textContent = 'Agents Collaborating...';
  chip.textContent = 'Running';
  chip.classList.add('running');

  $('trace-log').innerHTML = '';
  resetAgentNodes();

  try {
    const input = getMissionInput();
    const result = await orchestrator.runMission(input, appendTraceEntry);
    markAgentState('orchestrator', 'all-done');
    renderDashboard(result);
    chip.textContent = 'Completed';
  } catch (err) {
    appendTraceEntry({
      agent: 'orchestrator',
      kind: 'reflection',
      message: `Error during agent execution: ${err.message}`,
      timestamp: new Date().toLocaleTimeString(),
    });
    chip.textContent = 'Error';
  } finally {
    chip.classList.remove('running');
    btn.disabled = false;
    btn.innerHTML = '<span class="spark">✦</span> Launch Multi-Agent Analysis';
  }
}

function appendChatMessage(role, sender, text) {
  const feed = $('chat-feed');
  const div = document.createElement('div');
  div.className = `chat-msg ${role}`;
  div.innerHTML = `
    <div class="chat-sender">${escapeHtml(sender)}</div>
    <div class="chat-body">${formatSimpleMarkdown(text)}</div>
  `;
  feed.appendChild(div);
  feed.scrollTop = feed.scrollHeight;
}

async function handleCopilotQuestion(question) {
  if (!question.trim()) return;
  appendChatMessage('user', 'Farmer', question);
  $('chat-input').value = '';

  const geminiKey = localStorage.getItem(GEMINI_KEY_STORAGE) || '';
  const reply = await orchestrator.answerFollowUp(question, geminiKey);
  appendChatMessage('assistant', reply.sender, reply.text);
}

function updateEngineChip() {
  const hasKey = Boolean((localStorage.getItem(GEMINI_KEY_STORAGE) || '').trim());
  $('llm-mode-chip').textContent = hasKey ? 'Gemini LLM + Tool Agents Active' : 'Autonomous Rule + Tool Engine';
}

function exportMarkdownReport() {
  if (!lastResult) return;
  const { input, crop, climate, climateFit, market, pest, synthesis } = lastResult;
  const cur = input.currency;

  const lines = [
    `# AgriPulse AI — Multi-Agent Farm Advisory Report`,
    `Generated: ${new Date().toLocaleString()}`,
    ``,
    `## Farm Mission`,
    `- **Location:** ${climate.locationName} (${climate.source})`,
    `- **Target Crop:** ${crop.name} (${input.acreage} acres, ${input.soil} soil)`,
    `- **Risk Appetite:** ${input.riskAppetite}`,
    ``,
    `## Orchestrator Verdict (AgriPulse Index: ${synthesis.overallIndex}/100)`,
    `### ${synthesis.headline}`,
    `${synthesis.summary}`,
    ``,
    `> **Trade-Off & Acreage Strategy:** ${synthesis.conflictResolution}`,
    ``,
    `## 1. Climate Agent (${climateFit.score}/100 - ${climateFit.grade})`,
    `- 7-Day Avg Temp: ${climate.avgTemp7d}°C | Avg Humidity: ${climate.avgHumidity7d}% | 7-Day Rain: ${climate.totalRain7d} mm`,
    ...climateFit.advice.map((a) => `- ${a}`),
    ``,
    `## 2. Market & Profit Risk Agent (${market.riskTier} - ${market.marketRiskScore}/100)`,
    `- Input Cost: ${formatMoney(market.totalCostUsd, cur)} | Expected Yield: ${market.totalYieldTons} tons`,
    `- Downside Profit: ${formatMoney(market.scenarios.downside.profitUsd, cur)}`,
    `- Base Profit: ${formatMoney(market.scenarios.base.profitUsd, cur)} (${market.baseRoiPct}% ROI)`,
    `- Upside Profit: ${formatMoney(market.scenarios.upside.profitUsd, cur)}`,
    ...market.advice.map((a) => `- ${a}`),
    ``,
    `## 3. Pest & IPM Agent (Peak Threat: ${pest.peakThreat}% - ${pest.threatLabel})`,
    ...pest.threats.map(
      (t) =>
        `### ${t.name} (${t.probability}%)\n- **Preventive:** ${t.preventive}\n- **Organic:** ${t.organic}\n- **Targeted:** ${t.chemical}`
    ),
  ];

  const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `agripulse-${crop.id}-advisory.md`;
  a.click();
  URL.revokeObjectURL(url);
}

// Event Bindings
function init() {
  populateCropDatalist();
  updateEngineChip();

  $('mission-form').addEventListener('submit', (e) => {
    e.preventDefault();
    launchAnalysis();
  });

  $('input-location').addEventListener('input', () => {
    coordsOverride = null;
  });

  $('btn-detect-geo').addEventListener('click', () => {
    if (!navigator.geolocation) {
      alert('Geolocation is not supported in this browser.');
      return;
    }
    const btn = $('btn-detect-geo');
    btn.textContent = 'Locating...';
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        coordsOverride = { lat: pos.coords.latitude, lon: pos.coords.longitude };
        $('input-location').value = `GPS (${pos.coords.latitude.toFixed(2)}, ${pos.coords.longitude.toFixed(2)})`;
        btn.textContent = 'Locate';
        launchAnalysis();
      },
      () => {
        btn.textContent = 'Locate';
        alert('Could not access GPS location. Please type your city or region manually.');
      }
    );
  });

  document.querySelectorAll('.preset-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      coordsOverride = null;
      $('input-location').value = chip.dataset.loc;
      $('input-crop').value = chip.dataset.crop;
      $('input-soil').value = chip.dataset.soil;
      $('input-risk').value = chip.dataset.risk;
      $('input-symptoms').value = chip.dataset.sym || '';
      launchAnalysis();
    });
  });

  $('comparison-tbody').addEventListener('click', (e) => {
    const row = e.target.closest('tr[data-crop-name]');
    if (!row) return;
    $('input-crop').value = row.dataset.cropName;
    launchAnalysis();
  });

  $('chat-form').addEventListener('submit', (e) => {
    e.preventDefault();
    handleCopilotQuestion($('chat-input').value);
  });

  document.querySelectorAll('.prompt-pill').forEach((pill) => {
    pill.addEventListener('click', () => {
      handleCopilotQuestion(pill.dataset.q);
    });
  });

  $('btn-theme-toggle').addEventListener('click', () => {
    const root = document.documentElement;
    const next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    root.setAttribute('data-theme', next);
    $('btn-theme-toggle').textContent = next === 'dark' ? '☀' : '☾';
  });

  $('btn-export-report').addEventListener('click', exportMarkdownReport);

  // Modal
  const modal = $('api-modal');
  $('btn-api-settings').addEventListener('click', () => {
    $('input-gemini-key').value = localStorage.getItem(GEMINI_KEY_STORAGE) || '';
    modal.showModal();
  });
  $('btn-close-modal').addEventListener('click', () => modal.close());
  $('btn-save-key').addEventListener('click', () => {
    localStorage.setItem(GEMINI_KEY_STORAGE, $('input-gemini-key').value.trim());
    updateEngineChip();
    modal.close();
  });
  $('btn-clear-key').addEventListener('click', () => {
    localStorage.removeItem(GEMINI_KEY_STORAGE);
    $('input-gemini-key').value = '';
    updateEngineChip();
    modal.close();
  });

  // Initial automatic mission run
  launchAnalysis();
}

init();
})(window.AgriPulse = window.AgriPulse || {});
