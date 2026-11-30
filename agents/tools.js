(function (ns) {
const { CROPS_DB, SOIL_PROFILES } = ns.crops;

const FALLBACK_LOCATIONS = [
  { match: 'nashik', name: 'Nashik, Maharashtra, India', lat: 19.9975, lon: 73.7898, baseTemp: 26, humidity: 64, rain: 14 },
  { match: 'ludhiana', name: 'Ludhiana, Punjab, India', lat: 30.901, lon: 75.8573, baseTemp: 21, humidity: 52, rain: 8 },
  { match: 'punjab', name: 'Ludhiana, Punjab, India', lat: 30.901, lon: 75.8573, baseTemp: 21, humidity: 52, rain: 8 },
  { match: 'guntur', name: 'Guntur, Andhra Pradesh, India', lat: 16.3067, lon: 80.4365, baseTemp: 29, humidity: 68, rain: 22 },
  { match: 'fresno', name: 'Fresno, California, USA', lat: 36.7378, lon: -119.7871, baseTemp: 22, humidity: 44, rain: 6 },
  { match: 'california', name: 'Fresno, California, USA', lat: 36.7378, lon: -119.7871, baseTemp: 22, humidity: 44, rain: 6 },
  { match: 'bengaluru', name: 'Bengaluru, Karnataka, India', lat: 12.9716, lon: 77.5946, baseTemp: 25, humidity: 66, rain: 24 },
  { match: 'pune', name: 'Pune, Maharashtra, India', lat: 18.5204, lon: 73.8567, baseTemp: 25, humidity: 60, rain: 16 },
  { match: 'iowa', name: 'Des Moines, Iowa, USA', lat: 41.5868, lon: -93.625, baseTemp: 17, humidity: 58, rain: 28 },
  { match: 'nairobi', name: 'Nairobi, Kenya', lat: -1.2921, lon: 36.8219, baseTemp: 23, humidity: 63, rain: 26 },
];

async function geocodeLocation(query, coordsOverride = null) {
  if (coordsOverride && typeof coordsOverride.lat === 'number') {
    return {
      name: query || `GPS (${coordsOverride.lat.toFixed(2)}, ${coordsOverride.lon.toFixed(2)})`,
      lat: coordsOverride.lat,
      lon: coordsOverride.lon,
      source: 'geolocation',
    };
  }

  const clean = (query || '').trim();
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(clean.split(',')[0])}&count=3&language=en&format=json`;
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (res.ok) {
      const data = await res.json();
      if (data.results && data.results.length > 0) {
        const hit = data.results[0];
        const parts = [hit.name, hit.admin1, hit.country].filter(Boolean);
        return {
          name: parts.join(', '),
          lat: hit.latitude,
          lon: hit.longitude,
          source: 'open-meteo-geocoding',
        };
      }
    }
  } catch {
    // Fallback below
  }

  const lower = clean.toLowerCase();
  const matched = FALLBACK_LOCATIONS.find((loc) => lower.includes(loc.match));
  if (matched) {
    return { ...matched, source: 'regional-climate-profile' };
  }

  return {
    name: clean || 'Central Agro-Region',
    lat: 21.15,
    lon: 79.09,
    baseTemp: 26,
    humidity: 60,
    rain: 18,
    source: 'regional-climate-profile',
  };
}

async function fetchLiveClimate(geo) {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${geo.lat}&longitude=${geo.lon}` +
      `&current=temperature_2m,relative_humidity_2m,precipitation` +
      `&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,relative_humidity_2m_mean` +
      `&timezone=auto&forecast_days=7`;
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);

    if (res.ok) {
      const data = await res.json();
      const daily = data.daily;
      const days = daily.time.map((dateStr, idx) => ({
        date: dateStr,
        label: new Date(dateStr + 'T00:00:00').toLocaleDateString('en-US', { weekday: 'short' }),
        tMax: Math.round(daily.temperature_2m_max[idx]),
        tMin: Math.round(daily.temperature_2m_min[idx]),
        tAvg: Math.round((daily.temperature_2m_max[idx] + daily.temperature_2m_min[idx]) / 2),
        rainMm: Number((daily.precipitation_sum[idx] || 0).toFixed(1)),
        humidity: Math.round(daily.relative_humidity_2m_mean?.[idx] ?? data.current?.relative_humidity_2m ?? 60),
      }));

      const totalRain7d = Number(days.reduce((s, d) => s + d.rainMm, 0).toFixed(1));
      const avgTemp = Number((days.reduce((s, d) => s + d.tAvg, 0) / days.length).toFixed(1));
      const avgHumidity = Math.round(days.reduce((s, d) => s + d.humidity, 0) / days.length);

      return {
        locationName: geo.name,
        source: 'Open-Meteo Live API',
        isLive: true,
        currentTemp: Math.round(data.current?.temperature_2m ?? avgTemp),
        currentHumidity: Math.round(data.current?.relative_humidity_2m ?? avgHumidity),
        avgTemp7d: avgTemp,
        avgHumidity7d: avgHumidity,
        totalRain7d,
        maxTemp7d: Math.max(...days.map((d) => d.tMax)),
        minTemp7d: Math.min(...days.map((d) => d.tMin)),
        days,
      };
    }
  } catch {
    // Fallback to modeled regional profile
  }

  const baseT = geo.baseTemp ?? 25;
  const baseH = geo.humidity ?? 60;
  const baseR = geo.rain ?? 18;
  const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const rainOffsets = [0.25, 0.05, 0.1, 0.35, 0.15, 0.05, 0.05];
  const tempOffsets = [0, 1, 2, -1, 0, 1, -1];

  const days = weekdays.map((label, idx) => {
    const tAvg = Math.round(baseT + tempOffsets[idx]);
    return {
      date: `Day ${idx + 1}`,
      label,
      tMax: tAvg + 5,
      tMin: tAvg - 5,
      tAvg,
      rainMm: Number((baseR * rainOffsets[idx]).toFixed(1)),
      humidity: Math.min(92, Math.max(28, baseH + (idx % 2 === 0 ? 3 : -3))),
    };
  });

  return {
    locationName: geo.name,
    source: 'Modeled Regional Climate Profile',
    isLive: false,
    currentTemp: baseT,
    currentHumidity: baseH,
    avgTemp7d: baseT,
    avgHumidity7d: baseH,
    totalRain7d: Number(days.reduce((s, d) => s + d.rainMm, 0).toFixed(1)),
    maxTemp7d: Math.max(...days.map((d) => d.tMax)),
    minTemp7d: Math.min(...days.map((d) => d.tMin)),
    days,
  };
}

function evaluateClimateFit(crop, climate, soilKey) {
  const c = crop.climate;
  const soil = SOIL_PROFILES[soilKey] || SOIL_PROFILES.loam;

  // Temperature fit (0..45 pts)
  let tempPenalty = 0;
  if (climate.avgTemp7d < c.tempMin) {
    tempPenalty = (c.tempMin - climate.avgTemp7d) * 3.8;
  } else if (climate.avgTemp7d > c.tempMax) {
    tempPenalty = (climate.avgTemp7d - c.tempMax) * 4.2;
  }
  const tempScore = Math.max(8, Math.round(45 - tempPenalty));

  // Humidity fit (0..25 pts)
  let humPenalty = 0;
  if (climate.avgHumidity7d < c.idealHumidityMin) {
    humPenalty = (c.idealHumidityMin - climate.avgHumidity7d) * 0.6;
  } else if (climate.avgHumidity7d > c.idealHumidityMax) {
    humPenalty = (climate.avgHumidity7d - c.idealHumidityMax) * 0.75;
  }
  const humScore = Math.max(5, Math.round(25 - humPenalty));

  // Rainfall fit (0..15 pts)
  const [rainLow, rainHigh] = c.rainWeeklyIdealMm;
  let rainPenalty = 0;
  if (climate.totalRain7d < rainLow) {
    rainPenalty = (rainLow - climate.totalRain7d) * 0.35;
  } else if (climate.totalRain7d > rainHigh) {
    rainPenalty = (climate.totalRain7d - rainHigh) * 0.45;
  }
  const rainScore = Math.max(4, Math.round(15 - rainPenalty));

  // Soil synergy (0..15 pts)
  const soilPreferred = c.preferredSoils.includes(soilKey);
  const soilScore = soilPreferred ? 15 : 9;

  const totalScore = Math.min(99, Math.max(18, tempScore + humScore + rainScore + soilScore));

  const advice = [];
  if (climate.avgTemp7d > c.tempMax) {
    advice.push(
      `Heat Stress Alert: 7-day average (${climate.avgTemp7d}°C) exceeds ${crop.name}'s optimal ceiling (${c.tempMax}°C). Use organic straw mulching and irrigate during early morning/dusk.`
    );
  } else if (climate.avgTemp7d < c.tempMin) {
    advice.push(
      `Cool Stress Alert: ${climate.avgTemp7d}°C is below optimal (${c.tempMin}°C). Delay transplanting by 10–14 days or use low-tunnel row covers.`
    );
  } else {
    advice.push(
      `Thermal Window Optimal: ${climate.avgTemp7d}°C sits squarely inside ${crop.name}'s ideal ${c.tempMin}–${c.tempMax}°C growth envelope.`
    );
  }

  if (climate.totalRain7d < rainLow) {
    advice.push(
      `Moisture Deficit (${climate.totalRain7d} mm/7d): Schedule ${crop.climate.waterNeed.toLowerCase()} supplemental irrigation.`
    );
  } else if (climate.totalRain7d > rainHigh) {
    if (soil.drainage === 'slow') {
      advice.push(
        `Waterlogging Risk: High rainfall (${climate.totalRain7d} mm) on ${soil.label} soil. Cut deep perimeter drainage channels immediately.`
      );
    } else {
      advice.push(
        `Excess Moisture (${climate.totalRain7d} mm/7d): Pause irrigation and monitor root aeration & fungal leaf wetness.`
      );
    }
  } else {
    advice.push(`Precipitation Balanced: ${climate.totalRain7d} mm forecast aligns well with vegetative demand.`);
  }

  advice.push(
    soilPreferred
      ? `Soil Synergy: ${soil.label} soil is well suited for ${crop.name}; expect ~${Math.round((soil.fertility - 1) * 100 + 5)}% yield efficiency.`
      : `Soil Adaptation: ${soil.label} is secondary for ${crop.name}; enrich with composted FYM (4–5 tons/acre) to buffer structure.`
  );

  return {
    score: totalScore,
    grade: totalScore >= 76 ? 'High Fit' : totalScore >= 55 ? 'Moderate Fit' : 'Challenging',
    advice,
    yieldMultiplier: Number((0.68 + (totalScore / 100) * 0.42).toFixed(2)),
  };
}

function simulateMarketRisk(crop, acreage, riskAppetite, climateFit) {
  const m = crop.market;
  const acres = Math.max(0.5, Number(acreage) || 1);
  const effectiveYieldPerAcre = m.avgYieldTonsPerAcre * climateFit.yieldMultiplier;
  const totalYield = Number((effectiveYieldPerAcre * acres).toFixed(1));
  const totalCost = Math.round(m.costPerAcreUsd * acres);

  const downsideRev = Math.round(totalYield * 0.88 * m.pricePerTonUsd.low);
  const baseRev = Math.round(totalYield * m.pricePerTonUsd.avg);
  const upsideRev = Math.round(totalYield * 1.08 * m.pricePerTonUsd.high);

  const downsideProfit = downsideRev - totalCost;
  const baseProfit = baseRev - totalCost;
  const upsideProfit = upsideRev - totalCost;

  const baseRoiPct = Math.round((baseProfit / Math.max(1, totalCost)) * 100);
  const breakEvenPerTon = Math.round(totalCost / Math.max(0.1, totalYield));

  // Adjust perceived risk by user's risk appetite
  const appetitePenalty =
    riskAppetite === 'conservative' && m.volatilityIndex > 60
      ? 10
      : riskAppetite === 'aggressive'
      ? -6
      : 0;
  const marketRiskScore = Math.min(98, Math.max(12, m.volatilityIndex + appetitePenalty));
  const riskTier = marketRiskScore >= 65 ? 'High Risk' : marketRiskScore >= 40 ? 'Moderate Risk' : 'Low Risk';

  // Safety score (inverse of risk + positive margin buffer)
  const safetyScore = Math.min(96, Math.max(15, Math.round(100 - marketRiskScore * 0.65 + Math.min(25, baseRoiPct * 0.2))));

  const advice = [
    `Scenario Range (${acres} ac): Downside ${downsideProfit >= 0 ? 'profit' : 'loss'} vs. Base ROI of ${baseRoiPct}%. Perishability: ${m.perishability}.`,
    ...m.hedgingAdvice,
  ];

  return {
    totalCostUsd: totalCost,
    totalYieldTons: totalYield,
    breakEvenPerTonUsd: breakEvenPerTon,
    scenarios: {
      downside: { revenueUsd: downsideRev, profitUsd: downsideProfit },
      base: { revenueUsd: baseRev, profitUsd: baseProfit },
      upside: { revenueUsd: upsideRev, profitUsd: upsideProfit },
    },
    baseRoiPct,
    marketRiskScore,
    riskTier,
    safetyScore,
    advice,
  };
}

function assessPestRisk(crop, climate, symptomQuery = '') {
  const highHumidity = climate.avgHumidity7d >= 68;
  const dryHeat = climate.avgHumidity7d <= 52 && climate.avgTemp7d >= 27;
  const warmTemp = climate.avgTemp7d >= 24;
  const coolTemp = climate.avgTemp7d <= 20;
  const rainHeavy = climate.totalRain7d >= 30;

  const cleanSym = (symptomQuery || '').trim().toLowerCase();
  const symptomTokens = cleanSym.split(/[\s,;]+/).filter((t) => t.length > 2);

  let matchedSymptomPest = null;
  let bestMatchHits = 0;

  const threats = crop.pests.map((pest) => {
    let prob = pest.baseRisk;
    const activeTriggers = [];

    if (pest.triggers.highHumidity && highHumidity) {
      prob += 24;
      activeTriggers.push(`High humidity (${climate.avgHumidity7d}%)`);
    }
    if (pest.triggers.dryHeat && dryHeat) {
      prob += 26;
      activeTriggers.push(`Dry heat (${climate.avgTemp7d}°C, ${climate.avgHumidity7d}% RH)`);
    }
    if (pest.triggers.warmTemp && warmTemp) {
      prob += 12;
      activeTriggers.push(`Warm temperatures (${climate.avgTemp7d}°C)`);
    }
    if (pest.triggers.coolTemp && coolTemp) {
      prob += 18;
      activeTriggers.push(`Cool canopy conditions (${climate.avgTemp7d}°C)`);
    }
    if (pest.triggers.rainHeavy && rainHeavy) {
      prob += 18;
      activeTriggers.push(`7-day rain (${climate.totalRain7d} mm)`);
    }

    let symptomHits = 0;
    if (cleanSym) {
      for (const s of pest.symptoms) {
        if (cleanSym.includes(s)) symptomHits += 2;
      }
      for (const tok of symptomTokens) {
        if (pest.symptoms.some((s) => s.includes(tok)) || pest.name.toLowerCase().includes(tok)) {
          symptomHits += 1;
        }
      }
      if (symptomHits > 0) {
        prob += Math.min(25, symptomHits * 10);
      }
      if (symptomHits > bestMatchHits) {
        bestMatchHits = symptomHits;
        matchedSymptomPest = pest;
      }
    }

    prob = Math.min(95, Math.max(12, prob));
    return {
      ...pest,
      probability: prob,
      activeTriggers: activeTriggers.length > 0 ? activeTriggers : ['Baseline seasonal pressure'],
      symptomMatched: symptomHits > 0,
    };
  });

  threats.sort((a, b) => b.probability - a.probability);
  const peakThreat = threats[0]?.probability ?? 25;
  const resilienceScore = Math.max(15, 100 - peakThreat);

  let diagnosis = null;
  if (cleanSym) {
    if (matchedSymptomPest) {
      diagnosis = {
        confidence: bestMatchHits >= 2 ? 'High Match' : 'Probable Match',
        pestName: matchedSymptomPest.name,
        summary: `Observed symptoms ("${symptomQuery}") strongly align with ${matchedSymptomPest.name} (${matchedSymptomPest.type}). Immediate priority: ${matchedSymptomPest.organic}`,
      };
    } else {
      diagnosis = {
        confidence: 'General Triage',
        pestName: 'Nutrient / Secondary Stress Check',
        summary: `Symptoms ("${symptomQuery}") did not match a single dominant pest signature on ${crop.name}. Inspect leaf undersides with a 10x lens for mites/whiteflies, check soil drainage, and apply preventive Neem + Trichoderma.`,
      };
    }
  }

  return {
    threats,
    peakThreat,
    threatLabel: peakThreat >= 70 ? 'High Alert' : peakThreat >= 45 ? 'Moderate Watch' : 'Low Pressure',
    resilienceScore,
    diagnosis,
  };
}

function rankAlternativeCrops(climate, soilKey, riskAppetite, acreage, selectedCropId) {
  const results = CROPS_DB.map((crop) => {
    const cFit = evaluateClimateFit(crop, climate, soilKey);
    const mSim = simulateMarketRisk(crop, acreage, riskAppetite, cFit);
    const pRisk = assessPestRisk(crop, climate, '');

    const composite = Math.round(
      cFit.score * 0.34 +
        Math.min(100, Math.max(10, 45 + mSim.baseRoiPct * 0.25)) * 0.26 +
        mSim.safetyScore * 0.24 +
        pRisk.resilienceScore * 0.16
    );

    let verdict = 'Balanced Fit';
    if (composite >= 76) verdict = 'Top AI Pick';
    else if (mSim.marketRiskScore >= 70 && cFit.score >= 70) verdict = 'High ROI / High Risk';
    else if (mSim.marketRiskScore <= 35 && cFit.score >= 68) verdict = 'Safe Hedge Crop';
    else if (cFit.score < 55) verdict = 'Climate Mismatch';

    return {
      id: crop.id,
      name: crop.name,
      category: crop.category,
      isSelected: crop.id === selectedCropId,
      climateScore: cFit.score,
      baseProfitUsd: mSim.scenarios.base.profitUsd,
      baseRoiPct: mSim.baseRoiPct,
      marketRiskScore: mSim.marketRiskScore,
      riskTier: mSim.riskTier,
      peakPestProb: pRisk.peakThreat,
      pestLabel: pRisk.threatLabel,
      composite,
      verdict,
    };
  });

  results.sort((a, b) => b.composite - a.composite);
  return results.slice(0, 7);
}

ns.tools = {
  geocodeLocation,
  fetchLiveClimate,
  evaluateClimateFit,
  simulateMarketRisk,
  assessPestRisk,
  rankAlternativeCrops,
};
})(window.AgriPulse = window.AgriPulse || {});
