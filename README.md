# AgriPulse AI — Multi-Agent Agricultural Intelligence Platform

AgriPulse AI is a multi-agent web application that coordinates four specialized AI agents to deliver climate-aware crop planning, market profit & risk stress testing, and weather-driven pest & disease IPM recommendations.

## Multi-Agent Architecture

1. **AgriMind Orchestrator (`agents/orchestrator.js`)**: Decomposes the farmer's goal, dispatches specialist agents, resolves cross-agent trade-offs (e.g., high profit vs. high volatility or pest escalation), and recommends acreage splits.
2. **Climate & Agro-Meteorology Agent (`agents/tools.js`)**: Calls live Open-Meteo Geocoding & 7-Day Weather Forecast APIs (with regional fallback profiles), computes thermal/moisture/soil fit, and visualizes temperature & rain against crop optima.
3. **Market Profit & Risk Agent (`agents/tools.js`)**: Simulates input costs, climate-adjusted yields, break-even price, Downside/Base/Upside profit scenarios, and volatility hedging strategies.
4. **Pest & Crop Health Agent (`agents/tools.js`)**: Correlates temperature, humidity, and rainfall triggers with crop epidemiology, performs symptom triage, and outputs Preventive, Organic, and Targeted Chemical IPM actions.

## Running the Website

- **Zero-Install Mode**: Open `index.html` directly in any modern browser (Chrome, Edge, Firefox).
- **Optional Gemini LLM Copilot**: Click **AI Engine** in the top bar to optionally attach a Google Gemini API key (`localStorage` only) for generative follow-up reasoning grounded in live agent tool outputs.
