import React from 'react';

export function getStaffWindowInfo(user) {
  if (!user) return { hasWindow: false, name: null, courses: [] };
  const detail = user.assigned_window_detail;
  const name = detail?.name || user.assigned_window_name || null;
  const courses = Array.isArray(detail?.assigned_courses)
    ? detail.assigned_courses
    : Array.isArray(user.assigned_window_courses)
    ? user.assigned_window_courses
    : [];
  const isActive = detail ? detail.is_active !== false : true;
  return {
    hasWindow: Boolean(name) && isActive,
    name,
    courses,
  };
}

export function isRequestInStaffWindow(req, user) {
  if (!user || String(user.role || '').toLowerCase() !== 'staff') return true;
  const { hasWindow, courses } = getStaffWindowInfo(user);
  if (!hasWindow) return true;
  if (courses.length === 0) return false;

  const allowed = new Set(courses.map((c) => String(c).trim().toLowerCase()).filter(Boolean));
  const candidates = [
    req?.course,
    req?.course_code,
    req?.courseName,
    req?.course_name,
    req?.raw?.course,
    req?.raw?.course_code,
  ]
    .filter(Boolean)
    .map((v) => String(v).trim().toLowerCase());

  if (candidates.length === 0) return false;
  return candidates.some((c) => allowed.has(c));
}

export default function StaffWindowBadge({ user, variant = 'light' }) {
  const { hasWindow, name, courses } = getStaffWindowInfo(user);

  const isDarkHero = variant === 'dark';

  if (!hasWindow) {
    return (
      <div
        className={`inline-flex flex-wrap items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold ${
          isDarkHero
            ? 'bg-white/10 text-slate-200 border border-white/20'
            : 'bg-slate-100 text-slate-600 border border-slate-200'
        }`}
      >
        <span className="w-2 h-2 rounded-full bg-slate-400" />
        <span>No Window Assigned</span>
        <span className="opacity-75">• Showing all verified courses</span>
      </div>
    );
  }

  return (
    <div
      className={`inline-flex flex-wrap items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold ${
        isDarkHero
          ? 'bg-amber-400/20 text-amber-200 border border-amber-300/40'
          : 'bg-indigo-50 text-indigo-800 border border-indigo-200'
      }`}
    >
      <span className="w-2 h-2 rounded-full bg-emerald-400" />
      <span className="font-bold">{name}</span>
      <span className="opacity-70">•</span>
      {courses.length > 0 ? (
        <span>{courses.join(', ')}</span>
      ) : (
        <span className="italic opacity-85">No courses assigned yet</span>
      )}
    </div>
  );
}
