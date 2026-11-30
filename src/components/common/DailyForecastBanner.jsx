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
    dailyData.is_fallback !== true &&
    Array.isArray(dailyData.forecast) &&
    dailyData.forecast.length > 0
  );

  const todayManila = getTodayManila();
  const isWeekend =
    todayManila.weekday === 'Saturday' || todayManila.weekday === 'Sunday';
  const targetWeekday = isWeekend
    ? getNextOperatingDay(todayManila.weekday)
    : todayManila.weekday;

  const forecastList = isLive ? dailyData.forecast : HISTORICAL_BASELINE_FORECAST;
  const matchedItem =
    forecastList.find((item) => item.date && item.date === todayManila.iso) ||
    forecastList.find((item) => item.weekday === targetWeekday) ||
    forecastList[0] ||
    { weekday: targetWeekday, predicted_requests: 28 };

  const expectedRequests =
    typeof dailyData?.expected_requests === 'number'
      ? dailyData.expected_requests
      : Math.round(Number(matchedItem.predicted_requests) || 0);

  const dailyCapacity =
    typeof dailyData?.daily_capacity === 'number'
      ? dailyData.daily_capacity
      : 40;

  const expectedProcessed =
    typeof dailyData?.expected_processed === 'number'
      ? dailyData.expected_processed
      : Math.min(expectedRequests, dailyCapacity);

  const projectedUnfinished =
    typeof dailyData?.projected_unfinished === 'number'
      ? dailyData.projected_unfinished
      : Math.max(0, expectedRequests - dailyCapacity);

  const isOverCapacity =
    typeof dailyData?.is_over_capacity === 'boolean'
      ? dailyData.is_over_capacity
      : projectedUnfinished > 0;

  const workloadTier =
    dailyData?.workload_classification ||
    computeWorkloadTier(expectedRequests, 1);
  const tierStyle = getWorkloadTierStyle(workloadTier);
  const displayWeekday =
    dailyData?.target_weekday || matchedItem.weekday || targetWeekday;

  return (
    <div className="w-full bg-white rounded-2xl p-4 sm:p-5 border border-slate-200 border-l-4 border-l-[#00007F] shadow-sm space-y-3.5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="w-8 h-8 rounded-xl bg-[#00007F]/10 text-[#00007F] flex items-center justify-center shrink-0">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6" />
            </svg>
          </div>
          <h2 className="text-sm sm:text-base font-bold text-slate-900 tracking-tight">
            Predicted Daily Workload
          </h2>
          <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
            Forecast • {displayWeekday}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {loading ? (
            <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200 animate-pulse">
              Forecasting...
            </span>
          ) : (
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

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 animate-pulse">
          <div className="h-16 bg-slate-100 rounded-xl" />
          <div className="h-16 bg-slate-100 rounded-xl" />
          <div className="h-16 bg-slate-100 rounded-xl" />
        </div>
      ) : (
        <>
          {/* Metrics + Highlighted Backlog Box */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {/* Metric 1: Expected requests */}
            <div className="rounded-xl bg-slate-50/90 border border-slate-200/80 px-4 py-3">
              <p className="text-xs font-medium text-slate-500">
                Expected requests
              </p>
              <p className="text-xl sm:text-2xl font-extrabold text-slate-900 mt-0.5">
                ~{expectedRequests}
              </p>
            </div>

            {/* Metric 2: Expected to be processed */}
            <div className="rounded-xl bg-slate-50/90 border border-slate-200/80 px-4 py-3">
              <p className="text-xs font-medium text-slate-500">
                Expected to be processed
              </p>
              <p className="text-xl sm:text-2xl font-extrabold text-slate-900 mt-0.5">
                ~{expectedProcessed}
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Daily capacity: {dailyCapacity}/day
              </p>
            </div>

            {/* Highlighted Backlog Box: Projected unfinished requests */}
            <div
              className={`rounded-xl px-4 py-3 border ${
                isOverCapacity
                  ? 'bg-amber-50/90 border-amber-300 text-amber-950'
                  : 'bg-emerald-50/80 border-emerald-200 text-emerald-950'
              }`}
            >
              <p
                className={`text-xs font-semibold ${
                  isOverCapacity ? 'text-amber-800' : 'text-emerald-800'
                }`}
              >
                Projected unfinished requests
              </p>
              <p className="text-xl sm:text-2xl font-extrabold mt-0.5">
                {projectedUnfinished}
              </p>
              <p
                className={`text-[11px] mt-0.5 ${
                  isOverCapacity ? 'text-amber-700' : 'text-emerald-700'
                }`}
              >
                Estimated requests remaining at the end of the day
              </p>
            </div>
          </div>

          {/* Conditional Forecast Alert Footer */}
          <div
            className={`rounded-xl px-3.5 py-2.5 text-xs font-medium flex items-center gap-2 border ${
              isOverCapacity
                ? 'bg-amber-50/70 border-amber-200 text-amber-900'
                : 'bg-blue-50/60 border-blue-200 text-blue-900'
            }`}
          >
            <svg
              className={`w-4 h-4 shrink-0 ${
                isOverCapacity ? 'text-amber-600' : 'text-blue-600'
              }`}
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              viewBox="0 0 24 24"
            >
              {isOverCapacity ? (
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z"
                />
              ) : (
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                />
              )}
            </svg>
            <span>
              {isOverCapacity
                ? 'The predicted workload may exceed the expected daily processing capacity. Staff should prepare for the remaining requests.'
                : 'Forecasted requests are within expected daily processing capacity.'}
            </span>
          </div>
        </>
      )}
    </div>
  );
}
