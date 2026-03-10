# 📚 Documentación — Solana Ecosystem Pro Hub

## Descripción General

Infraestructura de datos y analítica en tiempo real para el ecosistema **Solana**, con pipeline completo de **Pairs Trading** (clustering → cointegración → backtest).

---

## 🏗️ Arquitectura

```
┌─────────────────┐     ┌──────────────────┐     ┌─────────────────┐
│   Frontend      │     │   Backend        │     │   APIs Externas  │
│   Next.js      │────▶│   FastAPI        │────▶│   CoinGecko      │
│   React        │     │   Python         │     │   Binance        │
│   lightweight- │     │   statsmodels    │     │   DefiLlama      │
│   charts       │     │   scikit-learn   │     │   GeckoTerminal  │
└─────────────────┘     └──────────────────┘     └─────────────────┘
```

### Stack

- **Frontend:** Next.js 14, React, lightweight-charts (Bloomberg-style), Tailwind CSS
- **Backend:** FastAPI, httpx, statsmodels, scikit-learn, scipy
- **Contenedorización:** Docker Compose

---

## 📊 Pipeline de Análisis

```
0. Clustering (DBSCAN) → 1. Preprocessing → 2. ADF/KPSS → 3. Cointegration → 4. Half-Life → 5. Z-Score → 6. Backtest
```

| Paso | Descripción |
|------|-------------|
| **Clustering** | DBSCAN sobre MCap, Vol, TVL (CoinGecko + DefiLlama + GeckoTerminal) |
| **Preprocessing** | IQR outliers, alineación de series temporales |
| **Stationarity** | ADF y KPSS (α = 0.05) |
| **Cointegration** | Engle-Granger (α = 0.05) — si no cointegran → STOP |
| **Half-Life** | Modelo AR, impulso-respuesta |
| **Z-Score** | Señales de entrada/salida (entry 2.5σ, exit 0.5σ, stop 4σ) |
| **Backtest** | PnL, Sharpe, Max Drawdown, Win Rate, Profit Factor |

---

## 🔌 API Endpoints

### Datos de Mercado

| Método | Endpoint | Descripción |
|--------|----------|-------------|
| `GET` | `/api/v1/data/full` | Ecosistema completo (sectores, tokens, OHLCV Binance, sparklines CoinGecko) |
| `GET` | `/api/v1/data/ohlcv/{symbol}/{interval}?limit=N` | OHLCV desde Binance (interval: 1h, 4h, 1d) |

### Análisis

| Método | Endpoint | Descripción |
|--------|----------|-------------|
| `GET` | `/api/v1/analysis/cluster?force=1` | Clustering DBSCAN (MCap, Vol, TVL, Liquidez DEX). Sin `force` usa cache (10 min). |
| `GET` | `/api/v1/analysis/pair/{sym_a}/{sym_b}?interval=1d&limit=90` | Análisis completo: ADF → Cointegration → Half-life → Z-score → Backtest |

---

## 🖥️ Módulos del Frontend

### Dashboard (`/`)

- **SYNC:** Carga manual de sectores y tokens (CoinGecko + Binance).
- **SYNC OHLCV:** Carga gráficas candlestick/OHLC.
- **Fuentes:** Binance (1h, 4h, 1d) o CoinGecko 7D (sparkline).
- **Precio unificado:** Mismo dato para métricas y gráfico (último cierre OHLCV cuando Binance).
- **Persistencia:** Datos se mantienen al cambiar de pestaña o ruta (DashboardDataContext).

### Clustering (`/clusters`)

- **RUN CLUSTERING:** Ejecuta DBSCAN sobre fundamentos (o fuerza refresco si hay cache).
- **Pipeline:** Data Collection (CoinGecko + DefiLlama + GeckoTerminal) → Clustering (DBSCAN).
- **TVL:** DefiLlama (protocolos Solana) + mapeo slug→symbol (Jupiter→JUP, Raydium→RAY, etc.).
- **Liq DEX:** GeckoTerminal (20 tokens con dirección conocida: SOL, JUP, RAY, W, BONK, etc.).
- **Cache:** Backend guarda en `backend/data/clusters_cache.json` (TTL 10 min). Los datos se cargan una sola vez y persisten al navegar (ClusterDataContext).
- **Tiempo:** 30-60 s; timeout 3 min.

### Pairs Analysis (`/pairs`)

- **ANALYZE:** Análisis manual (solo al pulsar el botón).
- **Parámetros:** intervalo (1h, 4h, 1d), candles (30–365), fee %, slippage %.
- **Resultados:** Cointegración, half-life, señales, backtest con KPIs.

---

## 📐 Formato Numérico Unificado

Todo el dashboard usa **locale en-US** (coma miles, punto decimal):

- **Precio:** `$2,029.08` o `$0.000006` (memecoins)
- **MCap/Vol/FDV:** `$244.64B`, `$27.37M`, `$500.00K`
- **Volumen en gráficas:** `$948.87M`, `$1.20B`

Implementado en `frontend/lib/format.ts`:
- `fmtPrice(p)`
- `fmtCompact(n)`
- `fmtVolumeCompact(v)`

---

## 🌐 Localhost y Docker

### URLs por defecto

| Servicio  | URL                    | Uso                      |
|-----------|------------------------|--------------------------|
| Frontend  | http://localhost:3000  | Dashboard, login         |
| Backend   | http://localhost:8000  | API REST                 |
| Health    | http://localhost:8000/health | Estado del backend |

Alternativa con IP: `http://127.0.0.1:3000` y `http://127.0.0.1:8000` (si `localhost` falla).

### Configuración Docker

El `docker-compose.yml` expone:

- **Backend:** puerto `8000`
- **Frontend:** puerto `3000`
- **CORS:** `http://localhost:3000`, `http://127.0.0.1:3000`
- **NEXT_PUBLIC_API_URL:** `http://localhost:8000` (para el navegador)

### Variables de entorno

```env
# Frontend (.env.local o docker-compose)
NEXT_PUBLIC_API_URL=http://localhost:8000

# Backend (docker-compose)
CORS_ORIGINS=http://localhost:3000,http://127.0.0.1:3000
```

---

## 🚀 Despliegue

### Requisitos

- Docker y Docker Compose

### Desarrollo

```bash
docker-compose up
# Frontend: http://localhost:3000
# Backend:  http://localhost:8000
```

### Producción

```bash
docker-compose build
docker-compose up -d
```

### Credenciales Demo

- **Email:** demo@solana.hub
- **Password:** demo123

---

## 📁 Estructura del Proyecto

```
solana-ecosystem-pro-hub/
├── backend/
│   ├── main.py           # API FastAPI, rutas, fetch APIs
│   └── analysis/
│       ├── engine.py     # ADF, KPSS, cointegration, half-life, z-score
│       └── backtest.py   # Simulación de trades
├── frontend/
│   ├── app/
│   │   ├── page.tsx      # Dashboard
│   │   ├── clusters/     # Clustering
│   │   └── pairs/        # Pairs Analysis
│   ├── components/
│   │   ├── BloombergChart.tsx
│   │   └── ...
│   ├── context/
│   │   ├── AuthContext.tsx
│   │   └── DashboardDataContext.tsx
│   └── lib/
│       ├── api.ts
│       ├── format.ts
│       └── pipeline.ts
├── docs/
│   └── DOCUMENTACION.md  # Este archivo
└── docker-compose.yml
```

---

*Documentación del Solana Ecosystem Pro Hub v1.*
