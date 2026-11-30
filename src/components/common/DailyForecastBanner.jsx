import React, { useState, useEffect, useCallback } from 'react';
import requestsApi from '../../api/requests';
import {
  HISTORICAL_BASELINE_FORECAST,
  getTodayManila,
  getNextOperatingDay,
  computeWorkloadTier,
  getWorkloadTierStyle,
} from '../../utils/forecastUtils';

export default function DailyForecastBanner() {
  const [loading, setLoading] = useState(true);
  const [retrying, setRetrying] = useState(false);
  const [dailyData, setDailyData] = useState(null);

  const fetchDailyForecast = useCallback(async (isRetry = false) => {
    if (isRetry) {
      setRetrying(true);
    } else {
      setLoading(true);
    }
    try {
      const res = await requestsApi.getDailyForecast({ operatingDays: 5 });
      if (res) {
        setDailyData(res);
      }
    } catch {
      // Fall back silently to historical baseline
    } finally {
      setLoading(false);
      setRetrying(false);
    }
  }, []);

  useEffect(() => {
    fetchDailyForecast(false);
  }, [fetchDailyForecast]);

  const isLive = Boolean(
    dailyData &&
    dailyData.status === 'success' &&
    Array.isArray(dailyData.forecast) &&
    dailyData.forecast.length > 0
  );

  const forecastList = isLive ? dailyData.forecast : HISTORICAL_BASELINE_FORECAST;
  const todayManila = getTodayManila();
  const isWeekend =
    todayManila.weekday === 'Saturday' || todayManila.weekday === 'Sunday';
  const targetWeekday = isWeekend
    ? getNextOperatingDay(todayManila.weekday)
    : todayManila.weekday;

  const matchedItem =
    forecastList.find((item) => item.date && item.date === todayManila.iso) ||
    forecastList.find((item) => item.weekday === targetWeekday) ||
    forecastList[0] ||
    { weekday: targetWeekday, predicted_requests: 28 };

  const predictedCount = Math.round(Number(matchedItem.predicted_requests) || 0);
  const displayWeekday = matchedItem.weekday || targetWeekday;
  const workloadTier = computeWorkloadTier(predictedCount, 1);
  const tierStyle = getWorkloadTierStyle(workloadTier);

  const operationalNote =
    workloadTier === 'Heavy'
      ? 'Heavy volume alert (71+/day) — prioritize urgent releases and batch processing.'
      : workloadTier === 'Moderate'
      ? 'Moderate volume expected (41–70/day) — keep verification and processing queues balanced.'
      : null;

  return (
    <div
      className={`w-full rounded-2xl px-4 py-3 border border-l-4 shadow-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 ${tierStyle.banner}`}
    >
      <div className="flex items-start sm:items-center gap-2.5 min-w-0">
        <div className="w-8 h-8 rounded-xl bg-white/80 border border-slate-200/80 flex items-center justify-center shrink-0 text-[#0B0B36]">
          <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6" />
          </svg>
        </div>
        <div className="min-w-0">
          {loading ? (
            <div className="h-4 w-64 bg-slate-200/80 rounded animate-pulse" />
          ) : (
            <>
              <p className="text-xs sm:text-sm font-semibold text-slate-800">
                Daily Request Forecast:{' '}
                <span className="font-bold text-slate-950">
                  ~{predictedCount} requests
                </span>{' '}
                expected {isWeekend ? `next operating day (${displayWeekday})` : `today (${displayWeekday})`}
              </p>
              {operationalNote && (
                <p className={`text-[11px] sm:text-xs font-medium mt-0.5 ${tierStyle.text}`}>
                  {operationalNote}
                </p>
              )}
            </>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 shrink-0">
        {!loading && (
          <>
            <span className={`text-xs font-semibold px-2.5 py-0.5 rounded-full border ${tierStyle.badge}`}>
              {workloadTier} Workload
            </span>
            {isLive ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 animate-pulse" />
                Live
              </span>
            ) : (
              <>
                <span
                  className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-0.5 rounded-full bg-[#FEC956]/25 text-amber-900 border border-[#FEC956]/70"
                  title="Predictive service warming up; displaying historical registrar averages"
                >
                  Historical Baseline
                </span>
                <button
                  type="button"
                  onClick={() => fetchDailyForecast(true)}
                  disabled={retrying}
                  className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-0.5 rounded-lg bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 shadow-2xs transition-colors cursor-pointer disabled:opacity-50"
                >
                  {retrying ? 'Retrying...' : 'Retry Live'}
                </button>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}

