import React, { useState, useEffect, useRef } from 'react';
import ustpBuilding from '../../assets/USTP.png';
import PredictedInsightCard from '../../components/admin/PredictedInsightCard';
import RequestVolumeCard from '../../components/admin/RequestVolumeCard';
import UserTable from '../../components/admin/UserTable';
import TablePagination from '../../components/common/TablePagination';
import StaffPerformanceExportButtons from '../../components/common/StaffPerformanceExportButtons';
import StaffProcessManagementCard from '../../components/common/StaffProcessManagementCard';
import useDashboardData from '../../hooks/useDashboardData';
import { useAuth } from '../../hooks/useAuth';
import { ROLES } from '../../constants/roles';
import { ROUTES } from '../../constants/routes';
import '../../styles/admin/AdminDashboard.css';

export default function AdminDashboard() {
  const { user } = useAuth();
  const isRegistrar = user?.role === ROLES.REGISTRAR;
  const {
    loading,
    error,
    statusDistribution,
    staffMetrics,
    weeklyStaffMetrics,
    monthlyStaffMetrics,
    weeklyStaffPeriodLabel,
    monthlyStaffPeriodLabel,
    weeklyStaffColumns,
    monthlyStaffColumns,
    dailyVolume,
    monthlyVolume,
    volumeSeries,
    refetch,
  } = useDashboardData();

  const [staffMetricsMode, setStaffMetricsMode] = useState('weekly');
  const [staffSectionTab, setStaffSectionTab] = useState('matrix');
  const [selectedProcessStaffId, setSelectedProcessStaffId] = useState('ALL');
  const activeStaffMetrics =
    staffMetricsMode === 'monthly' ? monthlyStaffMetrics : weeklyStaffMetrics;
  const activeStaffPeriodLabel =
    staffMetricsMode === 'monthly' ? monthlyStaffPeriodLabel : weeklyStaffPeriodLabel;
  const activeStaffColumns =
    staffMetricsMode === 'monthly' ? monthlyStaffColumns : weeklyStaffColumns;

  const [staffMetricsPage, setStaffMetricsPage] = useState(1);
  const STAFF_METRICS_PAGE_SIZE = 5;
  const staffMetricsTableRef = useRef(null);
  const [lockedStaffMetricsHeight, setLockedStaffMetricsHeight] = useState(null);

  const totalStaffMetricsPages = Math.max(1, Math.ceil(activeStaffMetrics.length / STAFF_METRICS_PAGE_SIZE));
  const safeStaffMetricsPage = Math.min(staffMetricsPage, totalStaffMetricsPages);
  const paginatedStaffMetrics = activeStaffMetrics.slice(
    (safeStaffMetricsPage - 1) * STAFF_METRICS_PAGE_SIZE,
    safeStaffMetricsPage * STAFF_METRICS_PAGE_SIZE
  );

  // Trigger live backend GET on mount and sync on updates
  useEffect(() => {
    refetch();
    const handleSync = () => {
      refetch();
    };
    window.addEventListener('regquest_requests_updated', handleSync);
    window.addEventListener('regquest_users_updated', handleSync);
    window.addEventListener('regquest_assignments_updated', handleSync);
    return () => {
      window.removeEventListener('regquest_requests_updated', handleSync);
      window.removeEventListener('regquest_users_updated', handleSync);
      window.removeEventListener('regquest_assignments_updated', handleSync);
    };
  }, [refetch]);

  useEffect(() => {
    if (
      totalStaffMetricsPages > 1 &&
      paginatedStaffMetrics.length === STAFF_METRICS_PAGE_SIZE &&
      staffMetricsTableRef.current
    ) {
      setLockedStaffMetricsHeight(staffMetricsTableRef.current.offsetHeight);
    }
  }, [totalStaffMetricsPages, paginatedStaffMetrics.length]);

  return (
    <div className="admin-dashboard-wrapper">
      {/* Top Banner with USTP Building & Gradient Overlay directly inlined */}
      <div className="admin-banner">
        {/* USTP Building architectural overlay on the right */}
        <div className="admin-banner-overlay">
          <img
            src={ustpBuilding}
            alt="USTP Architecture"
            className="admin-banner-img"
          />
          {/* Soft fading gradient over the image */}
          <div className="admin-banner-fade" />
        </div>

        {/* Banner Text Content */}
        <div className="admin-banner-content">
          <h1 className="admin-banner-title">
            {isRegistrar ? 'Registrar Frontdesk' : 'Admin'}{' '}
            <span className="admin-banner-title-highlight">Dashboard</span>
          </h1>
          <p className="admin-banner-subtitle">
            {isRegistrar
              ? 'Manage requests, approvals, and operations'
              : 'Manage users, system settings, and operations'}
          </p>
        </div>
      </div>

      {/* Main Dashboard Content Stream */}
      <div className="admin-dashboard-content">
        {/* Section 1: 5-Day Operating Outlook */}
        <PredictedInsightCard />

        {/* Section 2: Request Logs & Reports */}
        <section id="reports" className="admin-section">
          <div className="admin-section-header">
            <h2 className="admin-section-title">
              Request Logs &amp; Reports
            </h2>
            <p className="admin-section-subtitle">
              Transaction logs and historical analysis
            </p>
          </div>

          <div className="admin-reports-grid">
            {/* Status Distribution Card directly inlined */}
            <div className="admin-card">
              <div>
                {/* Header with Activity / Pulse Icon */}
                <div className="admin-card-header">
                  <svg className="admin-card-header-icon" fill="none" stroke="currentColor" strokeWidth={2.2} viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6" />
                  </svg>
                  <h3 className="admin-card-title">
                    Status Distribution
                  </h3>
                </div>

                {/* Loading State */}
                {loading ? (
                  <div className="space-y-4 py-2">
                    {[1, 2, 3, 4, 5, 6].map((i) => (
                      <div key={i} className="space-y-1.5">
                        <div className="flex justify-between items-center">
                          <div className="h-3.5 admin-skeleton-pulse w-32" />
                          <div className="h-3 admin-skeleton-pulse w-14" />
                        </div>
                        <div className="h-2 admin-skeleton-pulse w-full rounded-full" />
                      </div>
                    ))}
                  </div>
                ) : statusDistribution.length === 0 ? (
                  <div className="admin-card-empty">
                    No status distribution records available.
                  </div>
                ) : (
                  /* Dynamic Status Distribution Bars */
                  <div className="status-dist-list">
                    {statusDistribution.map((item) => (
                      <div key={item.label} className="status-dist-item">
                        <div className="status-dist-info">
                          <span>{item.label}</span>
                          <span className="status-dist-meta">
                            {item.count} ({item.percentage}%)
                          </span>
                        </div>
                        <div className="status-dist-track">
                          <div
                            className="status-dist-fill"
                            style={{ width: `${Math.min(100, Math.max(0, item.percentage))}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Staff Performance Metrics Card directly inlined */}
            <div className="admin-card" style={{ overflowAnchor: 'none' }}>
              <div>
                {/* Matrix vs Process Management Tab Switcher */}
                <div className="flex flex-wrap items-center gap-2 mb-3 pb-2.5 border-b border-slate-100">
                  <button
                    type="button"
                    onClick={() => setStaffSectionTab('matrix')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                      staffSectionTab === 'matrix'
                        ? 'bg-[#0B0B36] text-white shadow-xs'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    Performance Overview (Matrix)
                  </button>
                  <button
                    type="button"
                    onClick={() => setStaffSectionTab('process')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                      staffSectionTab === 'process'
                        ? 'bg-[#0B0B36] text-white shadow-xs'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    Staff Process Management
                  </button>
                </div>

                {/* Header */}
                <StaffPerformanceExportButtons
                  staffMetrics={activeStaffMetrics}
                  periodLabel={activeStaffPeriodLabel}
                  columns={activeStaffColumns}
                  mode={staffMetricsMode}
                  onModeChange={(nextMode) => {
                    setStaffMetricsMode(nextMode);
                    setStaffMetricsPage(1);
                  }}
                  showExport={!loading && activeStaffMetrics.length > 0}
                />

                {/* Loading State */}
                {loading ? (
                  <div className="space-y-3 py-2">
                    {[1, 2, 3].map((i) => (
                      <div key={i} className="admin-skeleton-row">
                        <div className="h-4 admin-skeleton-pulse w-28" />
                        <div className="h-4 admin-skeleton-pulse w-10" />
                        <div className="h-4 admin-skeleton-pulse w-10" />
                        <div className="h-4 admin-skeleton-pulse w-16" />
                      </div>
                    ))}
                  </div>
                ) : activeStaffMetrics.length === 0 ? (
                  <div className="admin-card-empty">
                    No active staff performance metrics found.
                  </div>
                ) : (
                  /* Dynamic Metrics Table */
                  <div
                    ref={staffMetricsTableRef}
                    className="staff-table-scroll"
                    style={
                      totalStaffMetricsPages > 1 && lockedStaffMetricsHeight
                        ? { minHeight: `${lockedStaffMetricsHeight}px` }
                        : undefined
                    }
                  >
                    <table className="staff-table">
                      <thead>
                        <tr className="staff-table-head-row">
                          <th className="staff-table-th left">Staff Members</th>
                          <th className="staff-table-th center">Assigned</th>
                          <th className="staff-table-th center">Processing</th>
                          <th className="staff-table-th center">Ready for Release</th>
                          <th className="staff-table-th center">Completed</th>
                          <th className="staff-table-th right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="staff-table-tbody">
                        {paginatedStaffMetrics.map((staff) => (
                          <tr
                            key={staff.id || staff.username || staff.name}
                            onClick={() => {
                              if (staff.id) {
                                setSelectedProcessStaffId(String(staff.id));
                                setStaffSectionTab('process');
                              }
                            }}
                            className="staff-table-row cursor-pointer hover:bg-indigo-50/40"
                            title="Click to inspect handled document requests"
                          >
                            <td className="staff-table-name">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span>{staff.name}</span>
                                <span
                                  className={`px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider rounded ${
                                    staff.role === ROLES.REGISTRAR
                                      ? 'bg-indigo-100 text-indigo-700'
                                      : 'bg-slate-100 text-slate-600'
                                  }`}
                                >
                                  {staff.role === ROLES.REGISTRAR ? 'Registrar' : 'Staff'}
                                </span>
                                {staff.assignedWindowName && (
                                  <span className="px-1.5 py-0.5 text-[10px] font-semibold bg-amber-50 text-amber-700 border border-amber-200 rounded">
                                    {staff.assignedWindowName}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="staff-table-avg text-center">
                              {staff.assigned ?? 0}
                            </td>
                            <td className="staff-table-pending">
                              {(staff.processing ?? 0) + (staff.forProcessing ?? 0)}
                            </td>
                            <td className="staff-table-pending">
                              {staff.readyForRelease ?? 0}
                            </td>
                            <td className="staff-table-completed">
                              {staff.completed ?? 0}
                            </td>
                            <td className="staff-table-avg text-right">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (staff.id) {
                                    setSelectedProcessStaffId(String(staff.id));
                                    setStaffSectionTab('process');
                                  }
                                }}
                                className="px-2.5 py-1 rounded-lg text-[11px] font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 transition-colors cursor-pointer"
                              >
                                View Requests
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
              {!loading && activeStaffMetrics.length > 0 && (
                <TablePagination
                  currentPage={safeStaffMetricsPage}
                  totalItems={activeStaffMetrics.length}
                  pageSize={STAFF_METRICS_PAGE_SIZE}
                  onPageChange={setStaffMetricsPage}
                  accentColor="blue"
                />
              )}
            </div>
          </div>

          {staffSectionTab === 'process' && (
            <div className="admin-card mt-5">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4 pb-3 border-b border-slate-100">
                <div>
                  <h3 className="text-base font-bold text-[#0B0B36]">
                    Staff Process Management
                  </h3>
                  <p className="text-xs text-slate-500">
                    Inspect individual document requests handled and routed per staff member
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setStaffSectionTab('matrix')}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                >
                  Back to Matrix
                </button>
              </div>
              <StaffProcessManagementCard
                staffMembers={staffMetrics}
                selectedStaffId={selectedProcessStaffId}
                onSelectStaff={setSelectedProcessStaffId}
              />
            </div>
          )}
        </section>

        {/* Section 3: Request Volume */}
        <section id="volume">
          <RequestVolumeCard
            dailyData={dailyVolume}
            monthlyData={monthlyVolume}
            seriesList={volumeSeries}
            loading={loading}
            viewMoreRoute={ROUTES.ADMIN.ANALYTICS}
          />
        </section>

        {/* Section 4: User Role Overview */}
        <section id="users">
          <UserTable
            overviewOnly
            onUserUpdated={() => refetch()}
            onUserDeactivated={() => refetch()}
          />
        </section>
      </div>
    </div>
  );
}
