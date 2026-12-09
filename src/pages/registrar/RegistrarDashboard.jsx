import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { ROUTES } from '../../constants/routes';
import ustpBuilding from '../../assets/USTP.png';
import PredictedInsightCard from '../../components/admin/PredictedInsightCard';
import RequestVolumeCard from '../../components/admin/RequestVolumeCard';
import TablePagination from '../../components/common/TablePagination';
import ExpandableDocList from '../../components/common/ExpandableDocList';
import ExpandableRequestId from '../../components/common/ExpandableRequestId';
import StaffPerformanceExportButtons from '../../components/common/StaffPerformanceExportButtons';
import StaffProcessManagementCard from '../../components/common/StaffProcessManagementCard';
import useDashboardData from '../../hooks/useDashboardData';
import { useAuth } from '../../hooks/useAuth';
import useToast from '../../hooks/useToast';
import requestsApi, {
  isValidRequest,
  sortRequestsNewestFirst,
  resolveRequestDocType,
  setRequestArchived,
  getArchivedRequestsMap,
  isRequestArchived,
  logProcessedAction,
  formatCleanPurpose,
} from '../../api/requests';
import usersApi from '../../api/users';
import clearancesApi, { getClearanceAttachment } from '../../api/clearances';
import ProcessRequestModal from '../../components/admin/ProcessRequestModal';
import {
  REQUEST_STATUS,
  normalizeToBackendStatus,
  formatStatusDisplay,
  isClaimedStatus,
} from '../../constants/workflowStatuses';
import '../../styles/admin/AdminDashboard.css';
import '../../styles/admin/AdminRequestsPage.css';
import '../../styles/staff/StaffRequestsPage.css';

function calculateReleaseDate(createdAt, processingDays = 5) {
  if (!createdAt) return 'N/A';
  const d = new Date(createdAt);
  if (isNaN(d.getTime())) return 'N/A';
  d.setDate(d.getDate() + (Number(processingDays) || 5));
  return d.toISOString().split('T')[0];
}

function formatCopies(rawCopies, fallback = 1) {
  if (!rawCopies) {
    const fb = Number(fallback) || 1;
    return `${fb} ${fb > 1 ? 'copies' : 'copy'}`;
  }
  const s = String(rawCopies).trim();
  if (/^\d+\s*cop(y|ies)$/i.test(s)) {
    return s;
  }
  const parsed = parseInt(s, 10);
  if (isNaN(parsed) || parsed <= 0) {
    return '1 copy';
  }
  return `${parsed} ${parsed > 1 ? 'copies' : 'copy'}`;
}

function getStatusBadge(status) {
  const norm = normalizeToBackendStatus(status);
  switch (norm) {
    case REQUEST_STATUS.PENDING:
      return <span className="status-pill pending">Pending</span>;
    case REQUEST_STATUS.PAYMENT_PENDING:
      return <span className="status-pill for-payment">Pending Payment</span>;
    case REQUEST_STATUS.FOR_VERIFICATION:
      return <span className="status-pill for-verification bg-indigo-100 text-indigo-900 border border-indigo-200">For Verification</span>;
    case REQUEST_STATUS.PAYMENT_VERIFIED:
    case REQUEST_STATUS.PROCESSING:
      return <span className="status-pill processing">Processing</span>;
    case REQUEST_STATUS.READY_FOR_RELEASE:
      return <span className="status-pill for-release">For release</span>;
    case REQUEST_STATUS.RELEASED:
      return <span className="status-pill for-release">Released</span>;
    case REQUEST_STATUS.REQUIREMENTS_VERIFICATION:
      return <span className="status-pill on-hold">On Hold</span>;
    case REQUEST_STATUS.REQUIREMENTS_REJECTED:
    case REQUEST_STATUS.REJECTED:
      return <span className="status-pill rejected">Rejected</span>;
    case REQUEST_STATUS.CANCELLED:
      return <span className="status-pill cancelled">Cancelled</span>;
    default:
      return <span className="status-pill pending">{formatStatusDisplay(norm) || 'Pending'}</span>;
  }
}

export default function RegistrarDashboard() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const toast = useToast();
  const {
    loading,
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

  const [requests, setRequests] = useState([]);
  const [requestsLoading, setRequestsLoading] = useState(true);
  const [selectedRequest, setSelectedRequest] = useState(null);
  const [processModalOpen, setProcessModalOpen] = useState(false);
  const [archivedMap, setArchivedMap] = useState(() => getArchivedRequestsMap());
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

  useEffect(() => {
    if (
      totalStaffMetricsPages > 1 &&
      paginatedStaffMetrics.length === STAFF_METRICS_PAGE_SIZE &&
      staffMetricsTableRef.current
    ) {
      setLockedStaffMetricsHeight(staffMetricsTableRef.current.offsetHeight);
    }
  }, [totalStaffMetricsPages, paginatedStaffMetrics.length]);

  useEffect(() => {
    const handleArchivedUpdate = () => {
      setArchivedMap(getArchivedRequestsMap());
    };
    window.addEventListener('regquest_archived_updated', handleArchivedUpdate);
    window.addEventListener('storage', handleArchivedUpdate);
    return () => {
      window.removeEventListener('regquest_archived_updated', handleArchivedUpdate);
      window.removeEventListener('storage', handleArchivedUpdate);
    };
  }, []);

  const loggedInRegistrarName = useMemo(() => {
    if (!user) return '';
    const isReg = String(user.role || '').trim().toLowerCase() === 'registrar';
    if (!isReg) return '';
    return (
      [user.first_name, user.last_name].filter(Boolean).join(' ').trim() ||
      user.full_name ||
      user.username ||
      ''
    );
  }, [user]);


  const handleArchiveRequest = (item) => {
    if (!item) return;
    const reqId = item.id || item.rawId || item.tracking_number;
    setRequestArchived(reqId, true, user, { fallbackItem: item });
    setArchivedMap(getArchivedRequestsMap());
    logProcessedAction({
      actor: user?.username,
      actorName: user?.full_name || user?.username,
      actorId: user?.id,
      actorRole: user?.role || 'registrar',
      targetName: item.student_name,
      targetId: item.student_id || reqId,
      trackingNumber: item.tracking_number || reqId,
      documentType: item.document_type,
      action: 'Document claimed by student: Moved to History',
      status: 'Claimed',
    });
    toast.success(`Request ${item.id || reqId} marked as Done and moved to Request History.`);
  };

  const activeRequests = useMemo(() => {
    return requests.filter((r) => !isClaimedStatus(r.status) && !isRequestArchived(r, archivedMap));
  }, [requests, archivedMap]);

  const handleOpenProcess = (req) => {
    setSelectedRequest(req);
    setProcessModalOpen(true);
  };

  const handleRequestUpdated = (updatedReq) => {
    setArchivedMap(getArchivedRequestsMap());
    setRequests((prev) =>
      prev.map((r) =>
        String(r.rawId || r.id) === String(updatedReq.rawId || updatedReq.id) ||
        String(r.tracking_number) === String(updatedReq.tracking_number || updatedReq.id)
          ? {
              ...r,
              ...updatedReq,
              status: formatStatusDisplay(updatedReq.status),
            }
          : r
      )
    );
  };

  useEffect(() => {
    let ignore = false;
    async function loadRequests() {
      try {
        const [requestsRes, credTypesRes, usersRes, clearancesRes] = await Promise.all([
          requestsApi.list().catch(() => []),
          requestsApi.getCredentialTypes().catch(() => []),
          usersApi.getStaffDirectory().catch(() => []),
          clearancesApi.list().catch(() => []),
        ]);

        if (ignore) return;

        const rawList = Array.isArray(requestsRes) ? requestsRes : requestsRes?.results || [];
        const credList = Array.isArray(credTypesRes) ? credTypesRes : credTypesRes?.results || [];
        const userList = Array.isArray(usersRes) ? usersRes : usersRes?.results || [];
        const clearanceList = Array.isArray(clearancesRes) ? clearancesRes : clearancesRes?.results || [];

        const userMap = new Map();
        userList.forEach((u) => userMap.set(u.id, u));

        const credMap = new Map();
        credList.forEach((c) => credMap.set(c.id, c));

        const clearanceMap = new Map();
        clearanceList.forEach((c) => {
          const uId = typeof c.user === 'object' ? c.user?.id : c.user;
          if (uId) {
            clearanceMap.set(uId, c);
            clearanceMap.set(String(uId), c);
          }
          if (c.student_id) clearanceMap.set(c.student_id, c);
          if (c.username) clearanceMap.set(c.username, c);
          if (c.id) clearanceMap.set(c.id, c);
        });

        const parsed = rawList
          .filter(isValidRequest)
          .map((r) => {
            const user = userMap.get(r.user);
            const studentUser = typeof r.student === 'object' && r.student !== null
              ? r.student
              : user;

            let cachedClearancePreview = null;
            let cachedClearanceFileName = null;
            let cachedClearanceIsPdf = false;
            let matchedStored = null;

            const localClearance = getClearanceAttachment([
              r.tracking_number,
              r.id,
              r.rawId,
              r.student_id,
              r.user,
              String(r.user),
            ]);

            const userClearance =
              clearanceMap.get(r.user) ||
              clearanceMap.get(String(r.user)) ||
              clearanceMap.get(r.student_id) ||
              (user ? clearanceMap.get(user.id) : null) ||
              (user ? clearanceMap.get(String(user.id)) : null) ||
              (user ? clearanceMap.get(user.student_id) : null) ||
              (user ? clearanceMap.get(user.username) : null);

            const effectiveClearancePreview =
              r.clearance_preview ||
              localClearance?.dataUrl ||
              cachedClearancePreview ||
              userClearance?.file ||
              null;

            const effectiveClearanceIsPdf =
              Boolean(r.clearance_is_pdf) ||
              Boolean(localClearance?.meta?.isPdf) ||
              Boolean(localClearance?.dataUrl?.startsWith('data:application/pdf')) ||
              Boolean(cachedClearanceIsPdf) ||
              Boolean(r.clearance_file_name?.toLowerCase().endsWith('.pdf'));

            const effectiveClearanceFileName =
              r.clearance_file_name ||
              localClearance?.meta?.fileName ||
              cachedClearanceFileName ||
              (userClearance?.file ? 'Clearance Document' : null);

            const studentName =
              r.student_name ||
              r.student_full_name ||
              studentUser?.full_name ||
              (studentUser?.first_name ? `${studentUser.first_name} ${studentUser.last_name || ''}`.trim() : null) ||
              'Student';

            const studentId =
              r.student_id ||
              r.student_id_number ||
              studentUser?.student_id ||
              studentUser?.id_number ||
              studentUser?.username ||
              'N/A';

            const credType =
              r.credential_type_details ||
              (r.credential_type ? credMap.get(r.credential_type) : null);

            const docName = resolveRequestDocType(r, credType);

            const copiesStr = formatCopies(r.copies || r.number_of_copies);
            const requestDate = r.request_date || (r.created_at ? r.created_at.split('T')[0] : 'N/A');
            const releaseDate =
              r.date_of_release ||
              r.release_date ||
              calculateReleaseDate(r.created_at, credType?.processing_days || 5);

            const effectiveRawStatus =
              matchedStored?.status && String(matchedStored.status).toUpperCase() !== 'PENDING'
                ? matchedStored.status
                : r.status;

            return {
              rawId: r.id,
              id: r.tracking_number || (r.id ? `REQ-${r.id}` : 'N/A'),
              tracking_number: r.tracking_number || (r.id ? `REQ-${r.id}` : 'N/A'),
              user: r.user,
              student_name: studentName,
              student_id: studentId,
              document_type: docName,
              copies: copiesStr,
              status: formatStatusDisplay(effectiveRawStatus),
              rawStatus: effectiveRawStatus,
              batch_status: formatStatusDisplay(effectiveRawStatus),
              request_date: requestDate,
              release_date: releaseDate,
              date_of_release: releaseDate,
              amount: r.amount || credType?.fee || '100.00',
              assessed_amount: matchedStored?.assessed_amount || r.assessed_amount || r.amount || '100.00',
              verified_by_name: matchedStored?.verified_by_name || r.verified_by_name || null,
              purpose: formatCleanPurpose(r.purpose || r.remarks),
              remarks: matchedStored?.remarks || r.remarks || '',
              clearance_preview: effectiveClearancePreview,
              clearance_id: r.clearance_id || userClearance?.id || null,
              clearance_status:
                matchedStored?.clearance_status ||
                r.clearance_status ||
                (effectiveClearancePreview ? 'PENDING' : null),
              clearance_file_name: effectiveClearanceFileName,
              clearance_is_pdf: effectiveClearanceIsPdf,
              photo_preview: r.photo_preview || null,
              payment_status: matchedStored?.payment_status || r.payment_status || null,
              payment_proof: matchedStored?.payment_proof || r.payment_proof || null,
              or_number: matchedStored?.or_number || r.or_number || '',
              receipt_image: matchedStored?.receipt_image || r.receipt_image || null,
              is_confirmed: Boolean(matchedStored?.is_confirmed || r.is_confirmed),
              confirmed_for_payment: Boolean(matchedStored?.confirmed_for_payment || r.confirmed_for_payment),
              created_at: r.created_at,
            };
          })
          .filter((r) => {
            const sName = String(r.student_name || '').toLowerCase();
            const sId = String(r.student_id || '').toLowerCase();
            if (/^student\s*#?\s*[1-4]$/i.test(sName) || /^student\s*#?\s*[1-4]$/i.test(sId)) {
              return false;
            }
            return true;
          })
          .sort(sortRequestsNewestFirst);

        setRequests(parsed);
      } catch (err) {
        console.error('Failed to load registrar dashboard requests:', err);
      } finally {
        if (!ignore) {
          setRequestsLoading(false);
        }
      }
    }

    loadRequests();

    const handleSync = () => {
      loadRequests();
    };
    window.addEventListener('regquest_requests_updated', handleSync);
    window.addEventListener('regquest_assignments_updated', handleSync);
    window.addEventListener('regquest_activity_updated', handleSync);
    window.addEventListener('storage', handleSync);

    return () => {
      ignore = true;
      window.removeEventListener('regquest_requests_updated', handleSync);
      window.removeEventListener('regquest_assignments_updated', handleSync);
      window.removeEventListener('regquest_activity_updated', handleSync);
      window.removeEventListener('storage', handleSync);
    };
  }, []);

  return (
    <div className="admin-dashboard-wrapper">
      {/* Top Banner with USTP Building & Gradient Overlay */}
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
            Registrar Frontdesk{' '}
            <span className="admin-banner-title-highlight">Dashboard</span>
          </h1>
          <p className="admin-banner-subtitle">
            Manage requests, approvals, and operations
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
            {/* Status Distribution Card */}
            <div className="admin-card">
              <div>
                <div className="admin-card-header">
                  <svg className="admin-card-header-icon" fill="none" stroke="currentColor" strokeWidth={2.2} viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6" />
                  </svg>
                  <h3 className="admin-card-title">
                    Status Distribution
                  </h3>
                </div>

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

            {/* Staff Performance Metrics Card */}
            <div className="admin-card" style={{ overflowAnchor: 'none' }}>
              <div>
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
            viewMoreRoute={ROUTES.REGISTRAR.ANALYTICS}
          />
        </section>
      </div>

      {/* Process/View Request Modal identical to requests view */}
      <ProcessRequestModal
        key={selectedRequest ? (selectedRequest.rawId || selectedRequest.id) : (processModalOpen ? 'open' : 'closed')}
        isOpen={processModalOpen}
        onClose={() => setProcessModalOpen(false)}
        requestItem={selectedRequest}
        onUpdated={handleRequestUpdated}
      />
    </div>
  );
}
