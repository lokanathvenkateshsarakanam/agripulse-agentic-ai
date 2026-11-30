(function (ns) {
const { formatMoney, resolveCropProfile } = ns.crops;
const {
  assessPestRisk,
  evaluateClimateFit,
  fetchLiveClimate,
  geocodeLocation,
  rankAlternativeCrops,
  simulateMarketRisk,
} = ns.tools;

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class MultiAgentOrchestrator {
  constructor() {
    this.lastMissionState = null;
  }

  async runMission(input, onTrace) {
    const emit = async (agent, kind, message, pause = 160) => {
      if (onTrace) {
        onTrace({
          agent,
          kind,
          message,
          timestamp: new Date().toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' }),
        });
      }
      if (pause > 0) await delay(pause);
    };

    const crop = resolveCropProfile(input.crop);

    await emit(
      'orchestrator',
      'thought',
      `Mission received: Evaluate ${crop.name} (${input.acreage} acres, ${input.soil} soil, ${input.riskAppetite} risk) near "${input.location}". Dispatching 3 specialist agents.`
    );

    // Step 1: Climate Agent
    await emit('climate', 'tool_call', `Calling geocodeLocation("${input.location}") & fetchLiveClimate()...`, 120);
    const geo = await geocodeLocation(input.location, input.coordsOverride);
    const climate = await fetchLiveClimate(geo);

    await emit(
      'climate',
      'tool_call',
      `Fetched ${climate.source}: ${climate.currentTemp}°C, ${climate.avgHumidity7d}% RH, ${climate.totalRain7d} mm rain (7d). Running evaluateClimateFit(${crop.name})...`,
      150
    );
    const climateFit = evaluateClimateFit(crop, climate, input.soil);
    await emit(
      'climate',
      'reflection',
      `Climate Agent verdict: ${climateFit.score}/100 (${climateFit.grade}). Yield climate multiplier = ${climateFit.yieldMultiplier}x.`,
      130
    );

    // Step 2: Market & Profit Risk Agent
    await emit(
      'market',
      'tool_call',
      `Running simulateMarketRisk(${crop.name}, ${input.acreage} acres, appetite=${input.riskAppetite}) with downside/upside stress tests...`,
      160
    );
    const market = simulateMarketRisk(crop, input.acreage, input.riskAppetite, climateFit);
    await emit(
      'market',
      'reflection',
      `Market Agent verdict: Base profit ${formatMoney(market.scenarios.base.profitUsd, input.currency)} (${market.baseRoiPct}% ROI), Risk ${market.marketRiskScore}/100 (${market.riskTier}).`,
      140
    );

    // Step 3: Pest & Crop Health Agent
    await emit(
      'pest',
      'tool_call',
      `Querying assessPestRisk(${crop.name}) against ${climate.avgTemp7d}°C / ${climate.avgHumidity7d}% RH${input.symptoms ? ` + symptoms "${input.symptoms}"` : ''}...`,
      160
    );
    const pest = assessPestRisk(crop, climate, input.symptoms);
    const topPest = pest.threats[0];
    await emit(
      'pest',
      'reflection',
      `Pest Agent verdict: Top threat is ${topPest.name} at ${topPest.probability}% probability (${pest.threatLabel}).`,
      130
    );

    // Step 4: Portfolio Ranking & Conflict Resolution
    await emit(
      'orchestrator',
      'tool_call',
      `Running rankAlternativeCrops() across 12 crops to check diversification & hedge options...`,
      140
    );
    const alternatives = rankAlternativeCrops(climate, input.soil, input.riskAppetite, input.acreage, crop.id);

    const synthesis = this.synthesizeDecision({
      input,
      crop,
      climate,
      climateFit,
      market,
      pest,
      alternatives,
    });

    await emit('orchestrator', 'synthesis', `Synthesis complete: "${synthesis.headline}" (AgriPulse Index ${synthesis.overallIndex}/100).`, 60);

    this.lastMissionState = {
      input,
      crop,
      climate,
      climateFit,
      market,
      pest,
      alternatives,
      synthesis,
    };

    return this.lastMissionState;
  }

  synthesizeDecision({ input, crop, climate, climateFit, market, pest, alternatives }) {
    const overallIndex = Math.min(
      98,
      Math.max(
        20,
        Math.round(
          climateFit.score * 0.35 +
            Math.min(100, Math.max(15, 45 + market.baseRoiPct * 0.22)) * 0.25 +
            market.safetyScore * 0.22 +
            pest.resilienceScore * 0.18
        )
      )
    );

    const safeAlt = alternatives.find((a) => !a.isSelected && a.marketRiskScore <= 42 && a.climateScore >= 65) || alternatives.find((a) => !a.isSelected);
    const topAlt = alternatives[0];

    const conflicts = [];
    let headline = `Strong Go for ${crop.name} in ${climate.locationName.split(',')[0]}`;

    if (climateFit.score < 58) {
      headline = `Climate Caution for ${crop.name} — Consider ${topAlt.name}`;
      conflicts.push(
        `Climate mismatch (${climateFit.score}/100): ${crop.name} faces thermal/moisture stress this week. ${topAlt.name} scores ${topAlt.climateScore}/100 climate fit with ${formatMoney(topAlt.baseProfitUsd, input.currency)} projected net profit.`
      );
    }

    if (market.marketRiskScore >= 65 && input.riskAppetite !== 'aggressive') {
      if (climateFit.score >= 58) {
        headline = `Profitable but High Volatility — Hedge ${crop.name} Acreage`;
      }
      if (safeAlt) {
        const splitMain = input.riskAppetite === 'conservative' ? 50 : 65;
        const splitHedge = 100 - splitMain;
        conflicts.push(
          `Market Risk Trade-off (${market.riskTier}): Dedicate ${splitMain}% (${(input.acreage * splitMain / 100).toFixed(1)} ac) to ${crop.name} for high upside (${market.baseRoiPct}% ROI) and allocate ${splitHedge}% (${(input.acreage * splitHedge / 100).toFixed(1)} ac) to ${safeAlt.name} (Risk ${safeAlt.marketRiskScore}/100) to protect downside cash flow.`
        );
      }
    }

    if (pest.peakThreat >= 68) {
      conflicts.push(
        `Pest Escalation Triggered: ${pest.threats[0].name} probability reached ${pest.peakThreat}% due to current weather. Start preventive ${pest.threats[0].organic} before canopy closure.`
      );
    }

    if (conflicts.length === 0) {
      conflicts.push(
        `All 3 agents align positively: Climate fit (${climateFit.score}/100), ${market.baseRoiPct}% expected ROI, and manageable pest risk (${pest.peakThreat}%). Proceed with ${crop.name} using staggered sowing and preventive IPM traps.`
      );
    }

    const summary =
      `Climate Agent rates ${climate.locationName.split(',')[0]} at ${climateFit.score}/100 (${climate.avgTemp7d}°C avg, ${climate.totalRain7d} mm/7d rain). ` +
      `Market Risk Agent projects ${formatMoney(market.scenarios.base.profitUsd, input.currency)} net profit (${market.baseRoiPct}% ROI, ${market.riskTier}). ` +
      `Pest Agent flags ${pest.threats[0].name} (${pest.peakThreat}% risk) as the primary watch item.`;

    return {
      overallIndex,
      headline,
      summary,
      conflictResolution: conflicts.join(' '),
    };
  }

  async answerFollowUp(question, geminiApiKey = '') {
    if (!this.lastMissionState) {
      return {
        sender: 'AgriMind Orchestrator',
        agentsUsed: ['orchestrator'],
        text: 'Please run a Multi-Agent Analysis first so I have live climate, crop economics, and pest context for your farm.',
      };
    }

    const state = this.lastMissionState;
    const q = question.toLowerCase();
    const agentsUsed = [];

    if (/rain|temp|weather|climate|heat|frost|irrigat|sow|water/.test(q)) agentsUsed.push('climate');
    if (/profit|price|market|risk|cost|roi|drop|sell|hedge|split|acre/.test(q)) agentsUsed.push('market');
    if (/pest|bug|insect|blight|curl|spot|mold|fung|organic|neem|spray|disease|worm|fly/.test(q)) agentsUsed.push('pest');
    if (agentsUsed.length === 0) agentsUsed.push('orchestrator', 'climate', 'market', 'pest');

    // If user provided a Gemini API key, try generative synthesis grounded in live tool data
    if (geminiApiKey && geminiApiKey.trim().startsWith('AIza')) {
      try {
        const llmAnswer = await this.callGeminiGrounded(question, state, geminiApiKey.trim());
        if (llmAnswer) {
          return {
            sender: `Gemini Multi-Agent Copilot (${agentsUsed.join(' + ')})`,
            agentsUsed,
            text: llmAnswer,
          };
        }
      } catch {
        // Gracefully fall back to deterministic agentic tool response
      }
    }

    // Deterministic Multi-Agent Tool Reasoning
    const responses = [];
    const cur = state.input.currency;

    if (agentsUsed.includes('market')) {
      const m = state.market;
      const dropMatch = q.match(/(\d+)\s*%/);
      const dropPct = dropMatch ? Math.min(60, Math.max(5, Number(dropMatch[1]))) : 20;
      const shockedRev = Math.round(m.scenarios.base.revenueUsd * (1 - dropPct / 100));
      const shockedProfit = shockedRev - m.totalCostUsd;

      if (q.includes('drop') || q.includes('crash') || q.includes('what if')) {
        responses.push(
          `**Market Risk Agent (Stress Simulation):** If ${state.crop.name} prices drop by ${dropPct}%, revenue falls to ${formatMoney(shockedRev, cur)} against ${formatMoney(m.totalCostUsd, cur)} cost — leaving a net ${shockedProfit >= 0 ? 'profit' : 'loss'} of **${formatMoney(shockedProfit, cur)}**. Break-even price is ${formatMoney(m.breakEvenPerTonUsd, cur)}/ton. Hedge via: ${state.crop.market.hedgingAdvice[0]}`
        );
      } else {
        const safeAlt = state.alternatives.find((a) => !a.isSelected && a.marketRiskScore < m.marketRiskScore) || state.alternatives[1];
        responses.push(
          `**Market Risk Agent:** Base profit is ${formatMoney(m.scenarios.base.profitUsd, cur)} (${m.baseRoiPct}% ROI, Risk ${m.marketRiskScore}/100). To lower risk, split acreage 60/40 with **${safeAlt.name}** (Risk ${safeAlt.marketRiskScore}/100, Est. ${formatMoney(safeAlt.baseProfitUsd, cur)}) and stagger harvest batches.`
        );
      }
    }

    if (agentsUsed.includes('climate')) {
      const c = state.climate;
      responses.push(
        `**Climate Agent (${c.locationName.split(',')[0]}):** Forecast averages ${c.avgTemp7d}°C with ${c.avgHumidity7d}% humidity and ${c.totalRain7d} mm rain over 7 days (Suitability: ${state.climateFit.score}/100). Optimal window: ${state.crop.climate.sowingWindow}. Water plan: ${state.crop.climate.waterNeed}.`
      );
    }

    if (agentsUsed.includes('pest')) {
      const diag = assessPestRisk(state.crop, state.climate, question);
      const top = diag.threats[0];
      responses.push(
        `**Pest IPM Agent:** ${diag.diagnosis ? diag.diagnosis.summary : `Primary weather-driven risk is **${top.name}** (${top.probability}% probability).`} Organic step: ${top.organic} Preventive: ${top.preventive}`
      );
    }

    if (responses.length === 0) {
      responses.push(`**AgriMind Orchestrator:** ${state.synthesis.conflictResolution}`);
    }

    return {
      sender: `Multi-Agent Response (${agentsUsed.map((a) => a.toUpperCase()).join(' + ')})`,
      agentsUsed,
      text: responses.join('\n\n'),
    };
  }

  async callGeminiGrounded(question, state, apiKey) {
    const compactContext = {
      location: state.climate.locationName,
      weather7d: {
        avgTempC: state.climate.avgTemp7d,
        avgHumidityPct: state.climate.avgHumidity7d,
        totalRainMm: state.climate.totalRain7d,
      },
      crop: state.crop.name,
      acreage: state.input.acreage,
      soil: state.input.soil,
      climateFitScore: state.climateFit.score,
      market: {
        currency: state.input.currency,
        baseProfitUsd: state.market.scenarios.base.profitUsd,
        downsideProfitUsd: state.market.scenarios.downside.profitUsd,
        roiPct: state.market.baseRoiPct,
        riskScore: state.market.marketRiskScore,
      },
      topPests: state.pest.threats.map((p) => ({
        name: p.name,
        probabilityPct: p.probability,
        organic: p.organic,
        chemical: p.chemical,
      })),
      topAlternatives: state.alternatives.slice(0, 4).map((a) => ({
        name: a.name,
        climateScore: a.climateScore,
        marketRisk: a.marketRiskScore,
        roiPct: a.baseRoiPct,
      })),
    };

    const prompt =
      `You are AgriPulse Multi-Agent AI (Climate Agent, Market Risk Agent, Pest IPM Agent). ` +
      `Answer concisely in 3-5 bullet points grounded strictly in this live farm context:\n` +
      `${JSON.stringify(compactContext)}\n\nFarmer question: ${question}`;

    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.35, maxOutputTokens: 450 },
      }),
    });

    if (!res.ok) return null;
    const data = await res.json();
    return data?.candidates?.[0]?.content?.parts?.[0]?.text || null;
  }
}

ns.orchestrator = { MultiAgentOrchestrator };
})(window.AgriPulse = window.AgriPulse || {});
