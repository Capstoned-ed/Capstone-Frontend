import React, { useState, useEffect, useMemo, useCallback } from 'react';
import requestsApi, {
  extractDocumentItems,
  formatRequestRemarks,
} from '../../api/requests';
import TablePagination from './TablePagination';
import { formatStatusDisplay } from '../../constants/workflowStatuses';

const PAGE_SIZE = 8;

const STATUS_FILTER_OPTIONS = [
  { value: 'ALL', label: 'All Statuses' },
  { value: 'PAYMENT_VERIFIED', label: 'Payment Verified' },
  { value: 'PROCESSING', label: 'Processing' },
  { value: 'READY_FOR_RELEASE', label: 'Ready for Release' },
  { value: 'RELEASED', label: 'Claimed' },
];

function getAuditStatusBadge(rawStatus) {
  const s = String(rawStatus || '').toUpperCase().trim();
  if (s === 'RELEASED' || s === 'CLAIMED' || s === 'COMPLETED') {
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
        Claimed
      </span>
    );
  }
  if (s === 'READY_FOR_RELEASE' || s === 'FOR_RELEASE' || s === 'FOR RELEASE') {
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
        Ready for Release
      </span>
    );
  }
  if (s === 'PROCESSING' || s === 'DOCUMENT_PREPARATION') {
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-blue-50 text-blue-700 border border-blue-200">
        Processing
      </span>
    );
  }
  if (s === 'PAYMENT_VERIFIED' || s === 'PAYMENT VERIFIED') {
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200">
        Payment Verified
      </span>
    );
  }
  return (
    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-700 border border-slate-200">
      {formatStatusDisplay(s) || s || 'Pending'}
    </span>
  );
}

function formatDateTimeShort(val) {
  if (!val) return '—';
  const d = new Date(val);
  if (isNaN(d.getTime())) return String(val);
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export default function StaffProcessManagementCard({
  staffMembers = [],
  selectedStaffId = 'ALL',
  onSelectStaff,
}) {
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);
  const [detailRequest, setDetailRequest] = useState(null);

  const loadAuditRequests = useCallback(async () => {
    setLoading(true);
    try {
      const params = {};
      if (selectedStaffId && selectedStaffId !== 'ALL') {
        params.staff_id = selectedStaffId;
      }
      const data = await requestsApi.list(params);
      setRequests(Array.isArray(data) ? data : data?.results || []);
    } catch (err) {
      console.warn('StaffProcessManagement load error:', err);
      setRequests([]);
    } finally {
      setLoading(false);
    }
  }, [selectedStaffId]);

  useEffect(() => {
    loadAuditRequests();
    setPage(1);
  }, [loadAuditRequests]);

  const selectedMemberObj = useMemo(
    () =>
      staffMembers.find((m) => String(m.id) === String(selectedStaffId)) || null,
    [staffMembers, selectedStaffId]
  );

  const filteredRequests = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return requests.filter((r) => {
      const rawSt = String(r.rawStatus || r.status || '').toUpperCase().trim();
      if (statusFilter !== 'ALL') {
        if (statusFilter === 'RELEASED') {
          if (
            rawSt !== 'RELEASED' &&
            rawSt !== 'CLAIMED' &&
            rawSt !== 'COMPLETED'
          ) {
            return false;
          }
        } else if (rawSt !== statusFilter) {
          return false;
        }
      }

      if (!q) return true;
      const docItems = extractDocumentItems(r, []);
      const docNames = docItems.map((it) => it.name).join(' ');
      const haystack = [
        r.tracking_number,
        r.id,
        r.student_name,
        r.student_id,
        r.course_code,
        r.course,
        r.credential_name,
        docNames,
        r.assigned_staff_name,
        r.assigned_staff,
        r.window_name,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [requests, statusFilter, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredRequests.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedRequests = filteredRequests.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE
  );

  return (
    <div className="space-y-4">
      {/* Toolbar: Staff Selector, Status Filter, Search */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div>
          <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
            Staff Member
          </label>
          <select
            value={selectedStaffId}
            onChange={(e) => {
              onSelectStaff?.(e.target.value);
              setPage(1);
            }}
            className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <option value="ALL">All Staff ({staffMembers.length})</option>
            {staffMembers.map((m) => (
              <option key={m.id || m.username} value={String(m.id)}>
                {m.name}
                {m.assignedWindowName ? ` (${m.assignedWindowName})` : ''}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
            Status
          </label>
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            {STATUS_FILTER_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
            Search Requests
          </label>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setPage(1);
            }}
            placeholder="Request ID, student, or document..."
            className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>
      </div>

      {/* Active Filter Summary */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
        <span>
          Showing <strong className="text-slate-800">{filteredRequests.length}</strong>{' '}
          {filteredRequests.length === 1 ? 'request' : 'requests'}
          {selectedMemberObj ? (
            <>
              {' '}
              handled by <strong className="text-indigo-700">{selectedMemberObj.name}</strong>
              {selectedMemberObj.assignedWindowName
                ? ` (${selectedMemberObj.assignedWindowName})`
                : ''}
            </>
          ) : null}
        </span>
        {selectedStaffId !== 'ALL' && (
          <button
            type="button"
            onClick={() => onSelectStaff?.('ALL')}
            className="text-xs font-semibold text-indigo-600 hover:underline cursor-pointer"
          >
            Clear staff filter
          </button>
        )}
      </div>

      {/* Audit Table */}
      {loading ? (
        <div className="space-y-3 py-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-12 rounded-xl bg-slate-100 animate-pulse" />
          ))}
        </div>
      ) : filteredRequests.length === 0 ? (
        <div className="py-10 text-center text-sm text-slate-500 bg-slate-50/70 rounded-xl border border-slate-200/70">
          No handled document requests match the selected filters.
        </div>
      ) : (
        <div className="overflow-x-auto border border-slate-200/80 rounded-xl">
          <table className="w-full text-left border-collapse text-xs sm:text-sm">
            <thead>
              <tr className="bg-slate-50/90 border-b border-slate-200/80 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <th className="py-3 px-4">Request ID</th>
                <th className="py-3 px-4">Student &amp; Course</th>
                <th className="py-3 px-4">Document Type(s)</th>
                <th className="py-3 px-4">Assigned Staff &amp; Window</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Updated / Release</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {paginatedRequests.map((req) => {
                const docItems = extractDocumentItems(req, []);
                const docSummary =
                  docItems.length > 0
                    ? docItems.map((it) => `${it.name} (×${it.copies || 1})`).join(', ')
                    : req.credential_name || req.document_type || 'Credential';
                const staffLabel =
                  req.assigned_staff_name ||
                  req.assigned_staff ||
                  selectedMemberObj?.name ||
                  'Window Auto-Routed';
                const winLabel =
                  req.window_name || selectedMemberObj?.assignedWindowName || null;
                const courseCode = req.course_code || req.course || req.student_course_code || '—';

                return (
                  <tr key={req.id || req.tracking_number} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3 px-4 font-mono text-xs font-semibold text-slate-900 whitespace-nowrap">
                      {req.tracking_number || req.id}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900">
                        {req.student_name || 'Student'}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {req.student_id || '—'} • <span className="font-semibold text-indigo-700">{courseCode}</span>
                      </div>
                    </td>
                    <td className="py-3 px-4 max-w-xs">
                      <div className="text-xs text-slate-700 line-clamp-2" title={docSummary}>
                        {docSummary}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="text-xs font-semibold text-slate-800">{staffLabel}</div>
                      {winLabel && (
                        <span className="inline-block mt-0.5 px-1.5 py-0.5 text-[10px] font-semibold bg-amber-50 text-amber-700 border border-amber-200 rounded">
                          {winLabel}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {getAuditStatusBadge(req.rawStatus || req.status)}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap">
                      <div>Upd: {formatDateTimeShort(req.updated_at)}</div>
                      <div className="text-[11px] text-slate-400">
                        Rel: {formatDateTimeShort(req.release_date)}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setDetailRequest(req)}
                        className="px-3 py-1.5 rounded-lg text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 transition-colors cursor-pointer"
                      >
                        View Details
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {!loading && filteredRequests.length > PAGE_SIZE && (
        <TablePagination
          currentPage={safePage}
          totalItems={filteredRequests.length}
          pageSize={PAGE_SIZE}
          onPageChange={setPage}
          accentColor="blue"
        />
      )}

      {/* Read-Only Request Details & Processing History Modal */}
      {detailRequest && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100">
              <div>
                <h3 className="text-base font-bold text-[#0B0B36]">
                  Request Audit Details
                </h3>
                <p className="text-xs font-mono text-slate-500">
                  {detailRequest.tracking_number || detailRequest.id}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailRequest(null)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-4 text-xs sm:text-sm">
              <div className="grid grid-cols-2 gap-3 bg-slate-50 p-3.5 rounded-xl border border-slate-200/70">
                <div>
                  <span className="text-[11px] text-slate-400 block">Student</span>
                  <span className="font-semibold text-slate-900">
                    {detailRequest.student_name || 'Student'}
                  </span>
                  <span className="block text-[11px] text-slate-500">
                    ID: {detailRequest.student_id || '—'}
                  </span>
                </div>
                <div>
                  <span className="text-[11px] text-slate-400 block">Course &amp; Status</span>
                  <span className="font-semibold text-indigo-700 block mb-1">
                    {detailRequest.course_code || detailRequest.course || '—'}
                  </span>
                  {getAuditStatusBadge(detailRequest.rawStatus || detailRequest.status)}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Requested Document(s)
                  </span>
                  {(() => {
                    const parsed = formatRequestRemarks(detailRequest.remarks);
                    if (parsed.totalFee !== null) {
                      return (
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                          Total Fee: ₱{parsed.totalFee.toFixed(2)}
                        </span>
                      );
                    }
                    return null;
                  })()}
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-3 space-y-1">
                  {extractDocumentItems(detailRequest, []).map((it, idx) => (
                    <div key={idx} className="flex justify-between text-xs">
                      <span className="font-medium text-slate-800">{it.name}</span>
                      <span className="text-slate-500">×{it.copies || 1}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <span className="text-[11px] text-slate-400 block">Assigned Staff &amp; Window</span>
                  <span className="font-semibold text-slate-800">
                    {detailRequest.assigned_staff_name || detailRequest.assigned_staff || 'Window Auto-Routed'}
                  </span>
                  {detailRequest.window_name && (
                    <span className="block text-[11px] text-amber-700 font-semibold">
                      {detailRequest.window_name}
                    </span>
                  )}
                </div>
                <div>
                  <span className="text-[11px] text-slate-400 block">Approved By</span>
                  <span className="font-semibold text-slate-800">
                    {detailRequest.approved_by_name || '—'}
                  </span>
                </div>
                <div>
                  <span className="text-[11px] text-slate-400 block">Last Updated</span>
                  <span className="font-medium text-slate-700">
                    {formatDateTimeShort(detailRequest.updated_at)}
                  </span>
                </div>
                <div>
                  <span className="text-[11px] text-slate-400 block">Expected / Release Date</span>
                  <span className="font-medium text-slate-700">
                    {formatDateTimeShort(detailRequest.release_date)}
                  </span>
                </div>
              </div>

              <div>
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 block mb-1">
                  Remarks / Processing Notes
                </span>
                {(() => {
                  const parsed = formatRequestRemarks(detailRequest.remarks);
                  if (!parsed.displayText) {
                    return (
                      <p className="text-xs italic text-slate-400 bg-slate-50 border border-slate-200 rounded-xl p-3">
                        No remarks or processing notes provided.
                      </p>
                    );
                  }
                  return (
                    <p className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-xl p-3 whitespace-pre-wrap">
                      {parsed.displayText}
                    </p>
                  );
                })()}
              </div>
            </div>

            <div className="px-6 py-3 border-t border-slate-100 flex justify-end">
              <button
                type="button"
                onClick={() => setDetailRequest(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

