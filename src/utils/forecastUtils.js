export const HISTORICAL_BASELINE_FORECAST = [
  { date: '', weekday: 'Monday', predicted_requests: 35 },
  { date: '', weekday: 'Tuesday', predicted_requests: 28 },
  { date: '', weekday: 'Wednesday', predicted_requests: 24 },
  { date: '', weekday: 'Thursday', predicted_requests: 23 },
  { date: '', weekday: 'Friday', predicted_requests: 23 },
];

export function getTodayManila() {
  try {
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Manila',
      weekday: 'long',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const parts = formatter.formatToParts(new Date());
    const partMap = {};
    parts.forEach((p) => {
      partMap[p.type] = p.value;
    });
    return {
      weekday: partMap.weekday || 'Monday',
      iso: `${partMap.year}-${partMap.month}-${partMap.day}`,
    };
  } catch {
    const d = new Date();
    const weekdays = [
      'Sunday',
      'Monday',
      'Tuesday',
      'Wednesday',
      'Thursday',
      'Friday',
      'Saturday',
    ];
    return {
      weekday: weekdays[d.getDay()],
      iso: d.toISOString().split('T')[0],
    };
  }
}

export function getNextOperatingDay(todayWeekday) {
  switch (todayWeekday) {
    case 'Monday':
      return 'Tuesday';
    case 'Tuesday':
      return 'Wednesday';
    case 'Wednesday':
      return 'Thursday';
    case 'Thursday':
      return 'Friday';
    case 'Friday':
    case 'Saturday':
    case 'Sunday':
    default:
      return 'Monday';
  }
}

// Standardized Workload Severity Classification (Light: 1-40/day, Moderate: 41-70/day, Heavy: 71+/day)
export function computeWorkloadTier(totalRequests, opDays = 1) {
  const dailyRate = (Number(totalRequests) || 0) / Math.max(1, Number(opDays) || 1);
  if (dailyRate <= 40) return 'Light';
  if (dailyRate <= 70) return 'Moderate';
  return 'Heavy';
}

// Workload badge & banner color tokens (Light: Blue, Moderate: Amber/Yellow, Heavy: Red)
export function getWorkloadTierStyle(tier) {
  switch (String(tier || '').toLowerCase()) {
    case 'light':
      return {
        badge: 'bg-blue-50 text-blue-700 border-blue-200',
        banner: 'bg-blue-50/70 border-blue-200 border-l-blue-600',
        dot: 'bg-blue-500',
        text: 'text-blue-700',
      };
    case 'heavy':
    case 'very heavy':
      return {
        badge: 'bg-red-50 text-red-700 border-red-200',
        banner: 'bg-red-50/70 border-red-200 border-l-red-600',
        dot: 'bg-red-500',
        text: 'text-red-700',
      };
    case 'moderate':
    default:
      return {
        badge: 'bg-yellow-50 text-yellow-800 border-yellow-300',
        banner: 'bg-amber-50/70 border-amber-200 border-l-amber-500',
        dot: 'bg-yellow-400',
        text: 'text-yellow-800',
      };
  }
}

