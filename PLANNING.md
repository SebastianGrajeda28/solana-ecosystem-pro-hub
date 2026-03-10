# 🚀 Planning: Correcciones + Potenciación Startup

**Proyecto:** Solana Ecosystem Pro Hub — Pairs Trading Engine  
**Objetivo:** Corregir gaps vs DOCUMENTO GUIA + llevar el producto a nivel startup (MVP escalable, monetizable, producción-ready)

---

## 📋 Resumen Ejecutivo

| Fase | Foco | Duración sugerida |
|------|------|-------------------|
| **Fase 1** | Correcciones (complianza DOCUMENTO GUIA) | 2–3 semanas |
| **Fase 2** | Potenciación MVP (producto usable) | 2–3 semanas |
| **Fase 3** | Escalabilidad & Monetización | 3–4 semanas |
| **Fase 4** | Producción & Go-to-Market | 2–3 semanas |

---

## 🔧 FASE 1: Correcciones (Complianza DOCUMENTO GUIA)

### 1.1 Backtesting Engine con KPIs
**Prioridad: CRÍTICA**

| Tarea | Descripción | Esfuerzo |
|-------|-------------|----------|
| Simulación PnL | Simular trades con las señales existentes (LONG/SHORT spread, EXIT) | 3–4 días |
| Equity Curve | Array de equity por timestamp para gráfico en frontend | 1 día |
| KPIs | Sharpe ratio, Max Drawdown, Win Rate, Total Return, Profit Factor | 2 días |
| Integración API | Nuevo endpoint `/api/v1/analysis/pair/{a}/{b}/backtest` | 0.5 días |
| UI | Gráfico equity curve + card con KPIs en página Pairs | 1–2 días |

**Deliverable:** Usuario puede ver si un par cointegrado es rentable en backtest.

---

### 1.2 Costos de Transacción y Slippage
**Prioridad: ALTA**

| Tarea | Descripción | Esfuerzo |
|-------|-------------|----------|
| Parámetros config | `fee_pct`, `slippage_pct` en backtest (default 0.1% cada uno) | 0.5 días |
| Aplicación en simulación | Descontar en cada entrada/salida | 0.5 días |
| UI | Inputs opcionales en formulario de análisis | 0.5 días |

**Deliverable:** Backtest considera costos realistas.

---

### 1.3 Test Ljung-Box sobre Residuos AR
**Prioridad: MEDIA**

| Tarea | Descripción | Esfuerzo |
|-------|-------------|----------|
| Implementación | `acorr_ljungbox` en `compute_half_life` (statsmodels ya instalado) | 0.5 días |
| Inclusión en response | `ljungbox_pvalues`, `residuals_white_noise: bool` | 0.5 días |
| UI | Badge/indicador "Residuos ruido blanco" en Half-Life card | 0.5 días |

**Deliverable:** Validación estadística del modelo AR según documento.

---

### 1.4 Alineación Explícita por Timestamp
**Prioridad: MEDIA**

| Tarea | Descripción | Esfuerzo |
|-------|-------------|----------|
| Merge por timestamp | En `run_pair_analysis`: crear DataFrame con índice datetime, merge outer, ffill | 1 día |
| Fallback | Si Binance devuelve series diferentes, alinear correctamente | 0.5 días |

**Deliverable:** Alineación explícita y robusta entre series.

---

### 1.5 Filtros de Ruido (Validación de Señales)
**Prioridad: BAJA**

| Tarea | Descripción | Esfuerzo |
|-------|-------------|----------|
| Filtro volumen | Opción: excluir señales en velas con volumen &lt; X% del promedio | 1 día |
| Filtro volatilidad | Opción: excluir en días con volatilidad anormal | 1 día |
| Config en API | Query params `min_volume_ratio`, `max_volatility_mult` | 0.5 días |

**Deliverable:** Menos señales falsas en condiciones extremas.

---

## 💎 FASE 2: Potenciación MVP (Producto Usable)

### 2.1 UX y Onboarding
**Prioridad: ALTA**

| Tarea | Descripción | Esfuerzo |
|-------|-------------|----------|
| Landing / Value prop | Página inicial clara: "Encuentra pares cointegrados en Solana" | 1–2 días |
| Empty states | Mensajes guía cuando no hay datos | 0.5 días |
| Loading skeletons | Skeletons en lugar de spinners genéricos | 1 día |
| Error handling | Mensajes amigables (rate limit, red, etc.) | 0.5 días |
| Responsive | Ajustes mobile para gráficos y tabs | 1–2 días |

---

### 2.2 Escaneo Automático de Pares
**Prioridad: ALTA**

| Tarea | Descripción | Esfuerzo |
|-------|-------------|----------|
| Job/endpoint | `POST /api/v1/analysis/scan` — analizar N pares en paralelo | 2 días |
| Estrategia | Combinar tokens de mismo cluster + sectores relacionados | 1 día |
| Resultado | Lista ordenada por "score" (coint p-value, half-life, Sharpe) | 1 día |
| UI | Página "Pares Recomendados" con tabla rankeada | 2 días |

**Deliverable:** Usuario obtiene pares candidatos sin elegir manualmente.

---

### 2.3 Export y Compartir
**Prioridad: MEDIA**

| Tarea | Descripción | Esfuerzo |
|-------|-------------|----------|
| Export CSV | Exportar análisis (spread, z-score, señales, KPIs) | 1 día |
| Share link | URL con params (a, b, interval) ya funcional; mejorar copy | 0.5 días |
| PDF/Report | Opcional: generar reporte descargable | 2 días |

---

### 2.4 Documentación y Developer Experience
**Prioridad: MEDIA**

| Tarea | Descripción | Esfuerzo |
|-------|-------------|----------|
| OpenAPI/Swagger | Ya existe en FastAPI; asegurar `/docs` accesible | 0.5 días |
| README API | Tabla de endpoints con ejemplos curl | 1 día |
| Ejemplos | Scripts de ejemplo (Python/JS) para consumir API | 1 día |

---

## 📈 FASE 3: Escalabilidad y Monetización

### 3.1 Infraestructura y Caché
**Prioridad: ALTA**

| Tarea | Descripción | Esfuerzo |
|-------|-------------|----------|
| Redis cache | Cachear resultados de Binance/CoinGecko (TTL 5–15 min) | 2 días |
| Rate limiting | Proteger API de abuso (por IP / por API key) | 1 día |
| Background jobs | Celery o similar para escaneo masivo sin bloquear API | 2 días |

---

### 3.2 API Keys y Tiered Access
**Prioridad: MEDIA (para monetización)**

| Tarea | Descripción | Esfuerzo |
|-------|-------------|----------|
| Auth API | API key en header `X-API-Key` | 1–2 días |
| Tiers | Free (N req/h), Pro (más req, backtest), Enterprise (custom) | 2 días |
| DB de keys | Tabla `api_keys` + límites | 1 día |

---

### 3.3 Datos Históricos Mejorados
**Prioridad: MEDIA**

| Tarea | Descripción | Esfuerzo |
|-------|-------------|----------|
| Más datos | Aumentar límite Binance (hasta 1000 velas) para backtests largos | 0.5 días |
| Persistencia opcional | SQLite/PostgreSQL para guardar OHLCV y reducir llamadas externas | 2–3 días |

---

### 3.4 Alertas (Futuro)
**Prioridad: BAJA**

| Tarea | Descripción | Esfuerzo |
|-------|-------------|----------|
| Webhooks | Notificar cuando z-score cruce umbral en par monitoreado | 2–3 días |
| Email/Discord | Alertas configurables | 2 días |

---

## 🌐 FASE 4: Producción y Go-to-Market

### 4.1 Deploy y DevOps
**Prioridad: CRÍTICA**

| Tarea | Descripción | Esfuerzo |
|-------|-------------|----------|
| CI/CD | GitHub Actions: lint, test, build | 1 día |
| Deploy | Vercel (frontend) + Railway/Render/Fly (backend) | 1–2 días |
| Env variables | `.env.example` documentado | 0.5 días |
| Health checks | `/health` para monitoreo | 0.5 días |
| Logging | Structured logs (JSON) | 1 día |

---

### 4.2 Testing
**Prioridad: ALTA**

| Tarea | Descripción | Esfuerzo |
|-------|-------------|----------|
| Unit tests backend | Tests para `engine.py` (cointegración, half-life, backtest) | 2 días |
| Integration tests | Tests para endpoints principales | 1 día |
| E2E (opcional) | Playwright para flujo clave | 1–2 días |

---

### 4.3 Go-to-Market
**Prioridad: ALTA**

| Tarea | Descripción | Esfuerzo |
|-------|-------------|----------|
| Positioning | "Herramienta de pairs trading para el ecosistema Solana" | — |
| Landing page | Dominio propio, copy para traders/quant | 1–2 días |
| Content | Post en X/Twitter, blog técnico (como funciona la cointegración) | 1 día |
| Community | Discord/Telegram para early adopters | Ongoing |
| Partnerships | Integradores (dashboards, bots) que consuman la API | Ongoing |

---

### 4.4 Monetización
**Prioridad: MEDIA (post-MVP)**

| Modelo | Descripción |
|--------|-------------|
| **Freemium** | Free: 10 análisis/día, 1 escaneo/día. Pro: ilimitado, historial, alertas. |
| **API Subscription** | Pro: $29/mes, Enterprise: custom. |
| **Affiliate** | Links a exchanges/DEX para ejecutar trades (comisión). |

---

## 📅 Timeline Sugerido (10–12 semanas)

```
Semana 1-2:   Fase 1.1 (Backtesting) + 1.2 (Costos)
Semana 3:     Fase 1.3, 1.4, 1.5 (Ljung-Box, Align, Filtros)
Semana 4-5:   Fase 2.1 (UX) + 2.2 (Escaneo automático)
Semana 6:     Fase 2.3, 2.4 (Export, Docs)
Semana 7-8:   Fase 3.1, 3.2 (Cache, API Keys)
Semana 9:     Fase 3.3 (Datos históricos)
Semana 10:    Fase 4.1, 4.2 (Deploy, Tests)
Semana 11-12: Fase 4.3, 4.4 (GTM, Monetización)
```

---

## 🎯 Métricas de Éxito

| Métrica | Meta corto plazo |
|---------|------------------|
| Tiempo análisis par | < 5 s |
| Escaneo 50 pares | < 60 s |
| Uptime | > 99% |
| Usuarios activos | 100 en primer mes |
| API calls (free tier) | 1000/día |

---

## 📁 Estructura de Archivos Propuesta (Fase 1)

```
backend/
├── analysis/
│   ├── engine.py          # Existente (añadir backtest, Ljung-Box)
│   ├── backtest.py         # NUEVO: simulación PnL + KPIs
│   └── alignment.py       # NUEVO: merge por timestamp
├── main.py                # Nuevos endpoints
└── requirements.txt      # Sin cambios mayores

frontend/
├── app/
│   ├── pairs/
│   │   └── page.tsx       # Añadir equity chart, KPIs, costos
│   └── scan/              # NUEVO: página escaneo automático
└── components/            # NUEVO: EquityChart, KPICard, etc.
```

---

## ✅ Checklist MVP Startup-Ready

- [ ] Backtesting con equity curve y KPIs
- [ ] Costos y slippage en backtest
- [ ] Test Ljung-Box en residuos
- [ ] Escaneo automático de pares
- [ ] UX pulida (loading, errors, responsive)
- [ ] README y docs de API actualizadas
- [ ] Deploy en producción
- [ ] Tests automatizados
- [ ] Landing page con valor claro
- [ ] Modelo de monetización definido

---

*Documento generado como planning para Solana Ecosystem Pro Hub. Revisar y ajustar prioridades según recursos del equipo.*
