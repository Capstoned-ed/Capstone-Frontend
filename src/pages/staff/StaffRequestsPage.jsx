import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import requestsApi, {
  updateStoredRequest,
  isValidRequest,
  logProcessedAction,
  getRequestTimestamp,
  getRequestActivityTimestamps,
  recordRequestActivityTimestamp,
  sortRequestsNewestFirst,
  resolveRequestDocType,
  getStaffAssignments,
  saveStaffAssignments,
  isRequestAssignedToUser,
  getStaffAssignmentTimestamps,
  recordStaffAssignmentTimestamp,
  getArchivedRequestsMap,
  setRequestArchived,
  isRequestArchived,
  ASSIGNMENTS_KEY,
  ASSIGNMENT_TIMESTAMPS_KEY,
  preserveDocTagInRemarks,
  mergeReleaseDateIntoRemarks,
  mergeStaffNoteIntoRemarks,
  formatCleanPurpose,
  extractStaffRemark,
  areRequestListsEqual,
} from '../../api/requests';
import useSilentSync from '../../hooks/useSilentSync';
import { useAuth } from '../../hooks/useAuth';
import clearancesApi, { getClearanceAttachment } from '../../api/clearances';
import useToast from '../../hooks/useToast';
import ProcessRequestModal from '../../components/admin/ProcessRequestModal';
import CourseSelectDropdown, { USTP_COURSE_GROUPS, USTP_COURSE_CODE_MAP } from '../../components/admin/CourseSelectDropdown';
import BatchUpdateModal from '../../components/common/BatchUpdateModal';
import DailyForecastBanner from '../../components/common/DailyForecastBanner';
import {
  StaffRequestsTable,
  StaffSearchFilter,
  StaffWindowBadge,
  isRequestInStaffWindow,
} from '../../components/staff';
import {
  REQUEST_STATUS,
  REQUEST_STATUSES,
  STAFF_REQUEST_STATUSES,
  BACKEND_STATUS_MAP,
  normalizeToBackendStatus,
  formatStatusDisplay,
  isClaimedStatus,
  isVerifiedStatus,
  isUnverifiedStatus,
} from '../../constants/workflowStatuses';
import '../../styles/staff/StaffRequestsPage.css';

function calculateReleaseDate(createdAt, processingDays = 5) {
  if (!createdAt) return 'N/A';
  const d = new Date(createdAt);
  if (isNaN(d.getTime())) return 'N/A';
  d.setDate(d.getDate() + (Number(processingDays) || 5));
  return d.toISOString().split('T')[0];
}

function getStatusBadge(status) {
  const norm = normalizeToBackendStatus(status);
  switch (norm) {
    case REQUEST_STATUS.PENDING:
      return <span className="status-badge pending">Pending</span>;
    case REQUEST_STATUS.PAYMENT_PENDING:
      return <span className="status-badge payment-pending">Pending Payment</span>;
    case REQUEST_STATUS.FOR_VERIFICATION:
      return <span className="status-badge for-verification bg-indigo-100 text-indigo-900 border border-indigo-200">For Verification</span>;
    case REQUEST_STATUS.PAYMENT_VERIFIED:
    case REQUEST_STATUS.PROCESSING:
      return <span className="status-badge processing">Processing</span>;
    case REQUEST_STATUS.READY_FOR_RELEASE:
      return <span className="status-badge releasing">For Release</span>;
    case REQUEST_STATUS.RELEASED:
      return <span className="status-badge for-release bg-sky-100 text-sky-900 border border-sky-200">Released</span>;
    case REQUEST_STATUS.REJECTED:
      return <span className="status-badge bg-rose-100 text-rose-700 border border-rose-200">Rejected</span>;
    case REQUEST_STATUS.CANCELLED:
      return <span className="status-badge bg-slate-100 text-slate-700 border border-slate-200">Cancelled</span>;
    case REQUEST_STATUS.REQUIREMENTS_VERIFICATION:
    default:
      return <span className="status-badge on-hold">{formatStatusDisplay(norm) || 'On Hold'}</span>;
  }
}

export default function StaffRequestsPage() {
  const toast = useToast();
  const { user } = useAuth();
  const myAssignedRef = useRef(null);

  const cachedInitialRequests = requestsApi.getCachedList();
  const cachedInitialCredTypes = requestsApi.getCachedCredentialTypes();
  const cachedInitialClearances = clearancesApi.getCachedList();
  const hasInitialCache = Boolean(cachedInitialRequests && cachedInitialRequests.length > 0);

  const [rawRequests, setRawRequests] = useState(() => cachedInitialRequests || []);
  const [users, setUsers] = useState([]);
  const [credentialTypes, setCredentialTypes] = useState(() => cachedInitialCredTypes || []);
  const [clearances, setClearances] = useState(() => cachedInitialClearances || []);
  const [assignments, setAssignments] = useState(getStaffAssignments);
  const [assignmentTimestamps, setAssignmentTimestamps] = useState(getStaffAssignmentTimestamps);
  const [activityTimestamps, setActivityTimestamps] = useState(getRequestActivityTimestamps);
  const [archivedMap, setArchivedMap] = useState(getArchivedRequestsMap);
  const [activeTab, setActiveTab] = useState('active'); // 'active' | 'history'

  const [loading, setLoading] = useState(() => !hasInitialCache);
  const [error, setError] = useState(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [docTypeFilter, setDocTypeFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [unassignedSearch, setUnassignedSearch] = useState('');
  const [unassignedDocType, setUnassignedDocType] = useState('');
  const [unassignedStatus, setUnassignedStatus] = useState('');
  const [unassignedCourseFilter, setUnassignedCourseFilter] = useState('');
  const [historySearch, setHistorySearch] = useState('');
  const [historyDocType, setHistoryDocType] = useState('');

  const [selectedRequest, setSelectedRequest] = useState(null);
  const [newStatus, setNewStatus] = useState('Pending');
  const [notes, setNotes] = useState('');
  const [updating, setUpdating] = useState(false);

  const [selectedIds, setSelectedIds] = useState(new Set());
  const [selectionModeTable, setSelectionModeTable] = useState(null); // 'assigned' | 'unassigned' | 'history' | null
  const [batchModalOpen, setBatchModalOpen] = useState(false);

  const handleToggleSelect = (rawOrId) => {
    const key = String(rawOrId);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  };

  const handleToggleSelectAll = (items) => {
    if (!items || items.length === 0) return;
    const allSelected = items.every((i) =>
      selectedIds.has(String(i.id)) ||
      selectedIds.has(String(i.rawId)) ||
      (i.tracking_number && selectedIds.has(String(i.tracking_number)))
    );
    setSelectedIds((prev) => {
      const next = new Set(prev);
      items.forEach((i) => {
        const key = String(i.rawId || i.id);
        const idKey = String(i.id);
        const trackKey = i.tracking_number ? String(i.tracking_number) : null;
        if (allSelected) {
          next.delete(key);
          next.delete(idKey);
          if (trackKey) next.delete(trackKey);
        } else {
          next.add(key);
        }
      });
      return next;
    });
  };

  const loadData = useCallback(async (isSilent = false) => {
    try {
      if (!isSilent && !requestsApi.getCachedList()?.length) {
        setLoading(true);
      }
      const [requestsRes, credTypesRes, clearancesRes] = await Promise.all([
        requestsApi.list().catch((err) => {
          console.error('Failed requestsApi.list:', err);
          return [];
        }),
        requestsApi.getCredentialTypes().catch((err) => {
          console.error('Failed getCredentialTypes:', err);
          return [];
        }),
        clearancesApi.list().catch((err) => {
          console.error('Failed clearancesApi.list:', err);
          return [];
        }),
      ]);

      const fresh = (Array.isArray(requestsRes) ? requestsRes : []).filter((r) =>
        isRequestInStaffWindow(r, user)
      );
      setRawRequests((prev) => (areRequestListsEqual(prev, fresh) ? prev : fresh));
      setCredentialTypes((prev) => (prev.length === credTypesRes.length ? prev : credTypesRes));
      setClearances((prev) => (prev.length === clearancesRes.length ? prev : clearancesRes));
    } catch (err) {
      console.error('Failed to load staff requests data:', err);
      setError('Unable to load document requests from server.');
    } finally {
      setLoading(false);
    }
  }, []);

  useSilentSync(loadData, { intervalMs: 12000 });

  useEffect(() => {
    loadData();

    const handleSync = () => {
      loadData();
    };
    const handleAssignmentsSync = () => {
      setAssignments(getStaffAssignments());
      setAssignmentTimestamps(getStaffAssignmentTimestamps());
    };
    const handleActivitySync = () => {
      setActivityTimestamps(getRequestActivityTimestamps());
    };
    const handleArchivedSync = () => {
      setArchivedMap(getArchivedRequestsMap());
    };

    window.addEventListener('regquest_requests_updated', handleSync);
    window.addEventListener('regquest_assignments_updated', handleAssignmentsSync);
    window.addEventListener('regquest_activity_updated', handleActivitySync);
    window.addEventListener('regquest_archived_updated', handleArchivedSync);
    window.addEventListener('storage', handleAssignmentsSync);
    window.addEventListener('storage', handleActivitySync);
    window.addEventListener('storage', handleArchivedSync);

    return () => {
      window.removeEventListener('regquest_requests_updated', handleSync);
      window.removeEventListener('regquest_assignments_updated', handleAssignmentsSync);
      window.removeEventListener('regquest_activity_updated', handleActivitySync);
      window.removeEventListener('regquest_archived_updated', handleArchivedSync);
      window.removeEventListener('storage', handleAssignmentsSync);
      window.removeEventListener('storage', handleActivitySync);
      window.removeEventListener('storage', handleArchivedSync);
    };
  }, [loadData]);

  const userMap = useMemo(() => {
    const map = new Map();
    users.forEach((u) => map.set(u.id, u));
    return map;
  }, [users]);

  const credTypeMap = useMemo(() => {
    const map = new Map();
    credentialTypes.forEach((c) => map.set(c.id, c));
    return map;
  }, [credentialTypes]);

  const clearanceMap = useMemo(() => {
    const map = new Map();
    clearances.forEach((c) => {
      const uId = typeof c.user === 'object' ? c.user?.id : c.user;
      if (uId) {
        map.set(uId, c);
        map.set(String(uId), c);
      }
      if (c.student_id) map.set(c.student_id, c);
      if (c.username) map.set(c.username, c);
      if (c.user_details?.username) map.set(c.user_details.username, c);
      if (c.user_details?.student_id) map.set(c.user_details.student_id, c);
      if (c.id) map.set(c.id, c);
    });
    return map;
  }, [clearances]);

  const requests = useMemo(() => {
    let built = rawRequests
      .filter(isValidRequest)
      .filter((r) => Boolean(String(r.tracking_number || '').trim()))
      .map((r, idx) => {
        const user = userMap.get(r.user);
        const cred = credTypeMap.get(r.credential_type);

        let cachedClearancePreview = null;
        let cachedClearanceFileName = null;
        let cachedClearanceIsPdf = false;
        let matchedStored = null;
        try {
          const storedList = JSON.parse(localStorage.getItem('regquest_stored_requests') || '[]');
          matchedStored = storedList.find(
            (s) =>
              String(s.id) === String(r.id) ||
              String(s.id) === String(r.rawId) ||
              String(s.id) === String(r.tracking_number) ||
              String(s.tracking_number) === String(r.tracking_number) ||
              String(s.tracking_number) === String(r.id) ||
              String(s.rawId) === String(r.id) ||
              String(s.rawId) === String(r.rawId)
          );
          if (matchedStored?.clearance_preview) {
            cachedClearancePreview = matchedStored.clearance_preview;
            cachedClearanceFileName = matchedStored.clearance_file_name;
            cachedClearanceIsPdf = matchedStored.clearance_is_pdf;
          }
        } catch { }

        const localClearance = getClearanceAttachment([
          r.tracking_number,
          r.id,
          r.rawId,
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

        let profileName = null;
        let profileStudentId = null;
        try {
          const profiles = JSON.parse(localStorage.getItem('regquest_student_profiles') || '{}');
          const p =
            profiles[r.user] ||
            profiles[r.student_id] ||
            (user ? profiles[user.id] : null) ||
            (user ? profiles[user.username] : null);
          if (p) {
            profileName = p.full_name || [p.first_name, p.last_name].filter(Boolean).join(' ');
            profileStudentId = p.student_id || p.username;
          }
        } catch { }

        const userFullName = user
          ? [user.first_name, user.last_name].filter(Boolean).join(' ')
          : '';

        const fallbackKnownName =
          (user?.username === '2023301564' || r.student_id === '2023301564' || r.student_name === '2023301564' || r.user === 11 || String(r.user) === '11')
            ? 'Daisy Traya'
            : (user?.username === 'Love' || r.student_name === 'Love' || r.user === 2 || String(r.user) === '2')
              ? 'Love'
              : null;

        const isStudentNameId =
          !r.student_name ||
          r.student_name === 'Student' ||
          /^\d{6,}$/.test(r.student_name) ||
          r.student_name === r.student_id ||
          (user && r.student_name === user.username);

        const studentName = !isStudentNameId
          ? r.student_name
          : (userFullName || profileName || fallbackKnownName || (user?.username && !/^\d{6,}$/.test(user.username) ? user.username : null) || r.student_name || (r.student_id ? `Student (${r.student_id})` : 'Student'));

        const studentId =
          (r.student_id && /^\d+$/.test(r.student_id))
            ? r.student_id
            : profileStudentId || user?.student_id || user?.username || (r.user === 11 || String(r.user) === '11' ? '2023301564' : null) || (r.user === 2 || String(r.user) === '2' ? '20231029' : null) || (r.user ? String(r.user) : 'N/A');

        const documentType = resolveRequestDocType(r, cred);

        const amount =
          matchedStored?.assessed_amount ||
          matchedStored?.amount ||
          r.assessed_amount ||
          r.amount ||
          (cred?.price ? `P${parseFloat(cred.price).toFixed(0)}` : 'P0');

        const isPrePayment = [
          'PENDING',
          'SUBMITTED',
          'PENDING_PAYMENT',
          'FOR_PAYMENT',
          'PAYMENT_PENDING',
          'REQUIREMENTS_VERIFICATION',
          'FOR_VERIFICATION',
          'FOR VERIFICATION',
        ].includes(String(r.status || '').toUpperCase());

        const requestDate = r.request_date || (r.created_at ? r.created_at.split('T')[0] : 'N/A');
        const releaseDate = isPrePayment
          ? 'Pending Payment'
          : (matchedStored?.date_of_release ||
             matchedStored?.release_date ||
             r.date_of_release ||
             r.release_date ||
             calculateReleaseDate(r.created_at, cred?.processing_days));

        let claimedMap = {};
        try {
          claimedMap = JSON.parse(localStorage.getItem('regquest_claimed_requests') || '{}');
        } catch { }

        const myIdKeys = [
          user?.username,
          user?.full_name,
          user?.id,
          user?.userId,
          [user?.first_name, user?.last_name].filter(Boolean).join(' '),
        ]
          .filter(Boolean)
          .map((v) => String(v).trim().toLowerCase());

        const rKeys = [
          r.id !== undefined && r.id !== null ? String(r.id) : null,
          r.rawId !== undefined && r.rawId !== null ? String(r.rawId) : null,
          r.tracking_number !== undefined && r.tracking_number !== null ? String(r.tracking_number) : null,
        ].filter(Boolean);

        const isClaimedByMe = isRequestAssignedToUser(r, user, assignments, users) || rKeys.some((k) => {
          const claimVal = claimedMap[k];
          if (claimVal) {
            const cStr = String(claimVal).trim().toLowerCase();
            if (cStr === 'true' || cStr === '1' || cStr === 'claimed' || myIdKeys.includes(cStr)) {
              return true;
            }
          }
          const assignVal = assignments[k];
          if (assignVal) {
            const aStr = String(assignVal).trim().toLowerCase();
            if (
              myIdKeys.includes(aStr) ||
              (aStr && myIdKeys.some((m) => m && m.length >= 4 && (aStr.includes(m) || m.includes(aStr))))
            ) {
              return true;
            }
          }
          return false;
        });

        const effectiveRawStatus =
          r.status ||
          matchedStored?.status ||
          'Pending';

        const rawCourse = (() => {
          const direct =
            user?.program ||
            user?.course ||
            r.program ||
            r.course ||
            r.student_program ||
            matchedStored?.program ||
            matchedStored?.course ||
            '';
          if (direct) return String(direct).trim();
          try {
            const profiles = JSON.parse(localStorage.getItem('regquest_student_profiles') || '{}');
            const prof =
              (user?.id && profiles[user.id]) ||
              (r.student_id && profiles[r.student_id]) ||
              (user?.username && profiles[user.username]) ||
              null;
            if (prof?.program || prof?.course) return String(prof.program || prof.course).trim();
          } catch {}
          return '';
        })();

        const resolvedCourseCode = (() => {
          const shortToFull = {
            IT: 'BSIT',
            CS: 'BSCS',
            TCM: 'BSTCM',
            DS: 'BSDS',
            CE: 'BSCE',
            CPE: 'BSCpE',
            EE: 'BSEE',
            GE: 'BSGE',
            ME: 'BSME',
            ARCH: 'BS Arch',
            AM: 'BSAM',
            AP: 'BSAP',
            CHEM: 'BSChem',
            ES: 'BSES',
            FT: 'BSFT',
          };
          const normalizeCode = (val) => {
            const clean = String(val || '').trim();
            if (!clean) return '';
            if (USTP_COURSE_CODE_MAP[clean]) return USTP_COURSE_CODE_MAP[clean];
            const upper = clean.toUpperCase();
            if (shortToFull[upper]) return shortToFull[upper];
            const lower = clean.toLowerCase();
            for (const grp of USTP_COURSE_GROUPS) {
              const found = grp.courses.find(
                (c) =>
                  c.code.toLowerCase() === lower ||
                  c.name.toLowerCase() === lower ||
                  lower.includes(`(${c.code.toLowerCase()})`)
              );
              if (found) return found.code;
            }
            return clean;
          };

          if (rawCourse) return normalizeCode(rawCourse);

          const tCode = String(r.tracking_number || r.id || '').trim();
          const prefixMatch = tCode.match(/^([A-Za-z][A-Za-z\s-]{0,12}?)-\d{2}-\d{2}-/);
          if (prefixMatch && prefixMatch[1]) {
            const p = prefixMatch[1].trim();
            if (!['REQ', 'RQ'].includes(p.toUpperCase())) return normalizeCode(p);
          }
          return '';
        })();

        return {
          rawId: r.rawId || r.id,
          id: r.tracking_number || r.id,
          tracking_number: r.tracking_number || r.id,
          user: r.user,
          student_name: studentName,
          student_id: studentId,
          student_course: rawCourse,
          student_course_code: resolvedCourseCode,
          document_type: documentType,
          copies: r.copies || '1 copy',
          status: formatStatusDisplay(effectiveRawStatus),
          rawStatus: effectiveRawStatus,
          created_at: r.created_at,
          request_date: requestDate,
          release_date: releaseDate,
          date_of_release: releaseDate,
          amount,
          assessed_amount: matchedStored?.assessed_amount || r.assessed_amount || amount,
          verified_by_name: matchedStored?.verified_by_name || r.verified_by_name || null,
          purpose: formatCleanPurpose(r.purpose || r.remarks),
          remarks: matchedStored?.remarks || r.remarks || '',
          notes: matchedStored?.notes || matchedStored?.staff_notes || r.notes || '',
          staff_notes: matchedStored?.staff_notes || matchedStored?.notes || r.staff_notes || '',
          clearance_preview: effectiveClearancePreview,
          clearance_id: r.clearance_id || userClearance?.id || null,
          clearance_status:
            r.clearance_status ||
            matchedStored?.clearance_status ||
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
          assigned_staff: (() => {
            const rawAssigned =
              assignments[r.id] ||
              assignments[String(r.id)] ||
              assignments[r.tracking_number] ||
              assignments[String(r.tracking_number)] ||
              assignments[r.rawId] ||
              assignments[String(r.rawId)] ||
              (isClaimedByMe ? (user?.full_name || user?.username || '') : '') ||
              matchedStored?.assigned_staff ||
              r.assigned_staff ||
              '';
            if (!rawAssigned) return '';
            const userObj = userMap.get(rawAssigned) || userMap.get(Number(rawAssigned));
            if (userObj) {
              const uName = [userObj.first_name, userObj.last_name].filter(Boolean).join(' ').trim();
              if (uName) return uName;
            }
            return rawAssigned;
          })(),
          assigned_at:
            assignmentTimestamps[String(r.id)] ||
            assignmentTimestamps[String(r.tracking_number)] ||
            assignmentTimestamps[String(r.rawId)] ||
            (typeof window !== 'undefined' && getStaffAssignmentTimestamps()[String(r.id)]) ||
            (typeof window !== 'undefined' && getStaffAssignmentTimestamps()[String(r.tracking_number)]) ||
            (typeof window !== 'undefined' && getStaffAssignmentTimestamps()[String(r.rawId)]) ||
            (r.assigned_at ? new Date(r.assigned_at).getTime() : 0) ||
            (matchedStored?.assigned_at ? new Date(matchedStored.assigned_at).getTime() : 0) ||
            (r.accepted_at ? new Date(r.accepted_at).getTime() : 0) ||
            (matchedStored?.accepted_at ? new Date(matchedStored.accepted_at).getTime() : 0) ||
            0,
          updated_at:
            matchedStored?.updated_at ||
            matchedStored?.updatedAt ||
            r.updated_at ||
            r.updatedAt ||
            null,
          is_approved: Boolean(
            matchedStored?.is_approved !== undefined
              ? matchedStored.is_approved
              : (r.is_approved !== undefined ? r.is_approved : false)
          ),
          is_auto_approved: Boolean(
            matchedStored?.is_auto_approved !== undefined
              ? matchedStored.is_auto_approved
              : (r.is_auto_approved !== undefined ? r.is_auto_approved : false)
          ),
          approved_by_name:
            matchedStored?.approved_by_name ||
            r.approved_by_name ||
            '',
          approved_at:
            matchedStored?.approved_at ||
            r.approved_at ||
            null,
          payments: r.payments || matchedStored?.payments || [],
          raw: r,
        };
      })
      .filter((r) => {
        const sName = String(r.student_name || '').toLowerCase();
        const sId = String(r.student_id || '').toLowerCase();
        if (/^student\s*#?\s*[1-4]$/i.test(sName) || /^student\s*#?\s*[1-4]$/i.test(sId)) {
          return false;
        }
        // Strict separation of duties: Staff queue only displays verified requests (Processing and onward)
        return isVerifiedStatus(r);
      });

    return built.sort(sortRequestsNewestFirst);
  }, [rawRequests, userMap, credTypeMap, clearanceMap, assignments, assignmentTimestamps]);

  const filterRequestsBySearch = (list, query, docType, status) => {
    const q = (query || '').toLowerCase().trim();
    const docLowFilter = (docType || '').toLowerCase();
    const statusLowFilter = (status || '').toLowerCase();
    return list.filter((r) => {
      if (q) {
        const matchesSearch =
          (r.id && r.id.toLowerCase().includes(q)) ||
          (r.student_name && r.student_name.toLowerCase().includes(q)) ||
          (r.student_id && r.student_id.toLowerCase().includes(q)) ||
          (r.document_type && r.document_type.toLowerCase().includes(q));
        if (!matchesSearch) return false;
      }

      if (docLowFilter) {
        const docLow = (r.document_type || '').toLowerCase();
        if (!docLow.includes(docLowFilter) && !docLowFilter.includes(docLow)) {
          return false;
        }
      }

      if (statusLowFilter && (r.status || '').toLowerCase() !== statusLowFilter) {
        return false;
      }

      return true;
    });
  };

  // Active requests (not yet moved to History, and strictly excluding Claimed / Released)
  const activeRequests = useMemo(() => {
    return requests.filter((r) => {
      const norm = normalizeToBackendStatus(r.rawStatus || r.status);
      if (norm === REQUEST_STATUS.RELEASED || isClaimedStatus(r) || isClaimedStatus(r.status) || isClaimedStatus(r.rawStatus)) {
        return false;
      }
      return !isRequestArchived(r, archivedMap);
    });
  }, [requests, archivedMap]);

  // Request History (documents claimed by students and archived)
  const historyRequests = useMemo(() => {
    const archived = requests.filter((r) => {
      const norm = normalizeToBackendStatus(r.rawStatus || r.status);
      return norm === REQUEST_STATUS.RELEASED || isClaimedStatus(r) || isClaimedStatus(r.status) || isClaimedStatus(r.rawStatus) || isRequestArchived(r, archivedMap);
    });
    return filterRequestsBySearch(archived, historySearch, historyDocType, '').sort((a, b) => {
      const timeA = archivedMap[a.id]?.archived_at || archivedMap[a.rawId]?.archived_at || a.created_at || 0;
      const timeB = archivedMap[b.id]?.archived_at || archivedMap[b.rawId]?.archived_at || b.created_at || 0;
      return new Date(timeB).getTime() - new Date(timeA).getTime();
    });
  }, [requests, archivedMap, historySearch, historyDocType]);

  // Card 1: Requests assigned to this staff member (from Active queue: Processing up to For Releasing)
  // Sorted by: MOST RECENTLY UPDATED / ACCEPTED / ASSIGNED AT THE VERY TOP!
  const assignedRequests = useMemo(() => {
    const assigned = activeRequests.filter((r) => {
      const norm = normalizeToBackendStatus(r.rawStatus || r.status);
      if (norm === REQUEST_STATUS.RELEASED || isClaimedStatus(r) || isClaimedStatus(r.status) || isClaimedStatus(r.rawStatus)) {
        return false;
      }
      return isRequestAssignedToUser(r, user, assignments, users);
    });
    return filterRequestsBySearch(assigned, searchQuery, docTypeFilter, statusFilter).sort(sortRequestsNewestFirst);
  }, [activeRequests, user, assignments, users, activityTimestamps, searchQuery, docTypeFilter, statusFilter]);

  // Card 2: All unassigned requests (from Active queue)
  const unassignedRequestsBase = useMemo(() => {
    return activeRequests
      .filter((r) => {
        const isAssigned = isRequestAssignedToUser(r, user, assignments, users);
        const hasStaff = Boolean(r.assigned_staff && r.assigned_staff.trim() !== '' && r.assigned_staff.toLowerCase() !== 'unassigned');
        return !isAssigned && !hasStaff;
      })
      .sort(sortRequestsNewestFirst);
  }, [activeRequests, user, assignments, users, activityTimestamps]);

  const unassignedRequests = useMemo(() => {
    let filtered = filterRequestsBySearch(unassignedRequestsBase, unassignedSearch, unassignedDocType, unassignedStatus);
    if (unassignedCourseFilter) {
      const selectedCode = (USTP_COURSE_CODE_MAP[unassignedCourseFilter] || unassignedCourseFilter).toLowerCase();
      const selectedName = unassignedCourseFilter.toLowerCase();
      filtered = filtered.filter((r) => {
        const rCode = String(r.student_course_code || '').toLowerCase();
        const rName = String(r.student_course || '').toLowerCase();
        return (
          rCode === selectedCode ||
          rName === selectedName ||
          rName.includes(selectedCode) ||
          rName.includes(selectedName)
        );
      });
    }
    return filtered;
  }, [unassignedRequestsBase, unassignedSearch, unassignedDocType, unassignedStatus, unassignedCourseFilter]);

  // Handlers for Archiving (Move to History) and Restoring
  const handleArchiveRequest = (item) => {
    if (!item) return;
    const reqId = item.id || item.rawId || item.tracking_number;
    setRequestArchived(reqId, true, user, { fallbackItem: item });
    setArchivedMap(getArchivedRequestsMap());

    logProcessedAction({
      actor: user?.username,
      actorName: user?.full_name || user?.username,
      actorId: user?.id,
      actorRole: user?.role || 'staff',
      targetName: item.student_name,
      targetId: item.student_id || reqId,
      trackingNumber: item.tracking_number || reqId,
      documentType: item.document_type,
      action: 'Document claimed by student: Moved to History',
      status: 'Claimed',
    });

    toast.success(`Request ${item.id || reqId} marked as Done and moved to Request History.`);
  };

  const handleRestoreRequest = async (item) => {
    if (!item) return;
    if (String(user?.role || '').toUpperCase() !== 'ADMIN') {
      toast.error('Only administrators can restore or reopen requests.');
      return;
    }
    const reqId = item.id || item.rawId || item.tracking_number;
    try {
      const restored = await requestsApi.restore(item.id || item.rawId);
      setRequestArchived(reqId, false, user, { fallbackItem: item });
      setArchivedMap(getArchivedRequestsMap());

      updateStoredRequest(reqId, {
        status: restored?.status || 'Pending',
        rawStatus: restored?.status || 'PENDING',
        is_archived: false,
        in_process_queue: true,
      });

      logProcessedAction({
        actor: user?.username,
        actorName: user?.full_name || user?.username,
        actorId: user?.id,
        actorRole: user?.role || 'admin',
        targetName: item.student_name,
        targetId: item.student_id || reqId,
        trackingNumber: item.tracking_number || reqId,
        documentType: item.document_type,
        action: `Restored request from History to Active Queue (${restored?.status || 'Active'})`,
        status: restored?.status || 'Pending',
      });

      await loadData();
      toast.success(`Request ${item.tracking_number || reqId} restored to Active Queue (${formatStatusDisplay(restored?.status)}).`);
    } catch (err) {
      console.error('Failed to restore request:', err);
      const msg = err.response?.data?.detail || 'Failed to restore request.';
      toast.error(msg);
    }
  };

  const selectedRequestsList = useMemo(() => {
    if (selectedIds.size === 0) return [];
    return requests.filter((r) =>
      selectedIds.has(String(r.id)) ||
      selectedIds.has(String(r.rawId)) ||
      (r.tracking_number && selectedIds.has(String(r.tracking_number)))
    );
  }, [requests, selectedIds]);

  const handleBatchUpdate = async ({ newStatus: statusToSet, releasingDate, note }) => {
    if (selectedRequestsList.length === 0) return;

    const nowTime = Date.now();
    const nowIso = new Date(nowTime).toISOString();

    for (const item of selectedRequestsList) {
      const targetId = item.rawId || item.id;
      const trackingNo = item.tracking_number || item.id;

      const patch = {
        updated_at: nowIso,
      };

      if (statusToSet) {
        patch.status = statusToSet;
        setAssignments((prev) => {
          const next = { ...prev };
          [targetId, item.id, item.rawId, trackingNo]
            .filter(Boolean)
            .forEach((key) => {
              next[`status_${key}`] = statusToSet;
              next[`status_${String(key)}`] = statusToSet;
            });
          saveStaffAssignments(next);
          return next;
        });
      }

      if (releasingDate) {
        patch.date_of_release = releasingDate;
        patch.release_date = releasingDate;
      }

      if (note && note.trim()) {
        const existingRemarks = item.remarks || '';
        patch.remarks = existingRemarks
          ? `${existingRemarks} | Note: ${note.trim()}`
          : note.trim();
        patch.notes = patch.remarks;
      }

      // Update in localStorage
      updateStoredRequest(trackingNo || item.id || targetId, patch, {
        fallbackItem: { ...item, ...patch },
      });

      // Record activity
      recordRequestActivityTimestamp(trackingNo || item.id || targetId, nowTime);

      // Log processed action
      logProcessedAction({
        actor: user?.username || 'staff',
        actorName: user?.full_name || user?.username || 'Staff',
        actorId: user?.id,
        actorRole: user?.role || 'staff',
        targetName: item.student_name,
        targetId: item.student_id || trackingNo,
        trackingNumber: trackingNo,
        documentType: item.document_type,
        action: `Batch updated: ${statusToSet ? `Status -> ${statusToSet}; ` : ''}${releasingDate ? `Release Date -> ${releasingDate}; ` : ''}${note ? `Note -> ${note}` : ''}`.trim(),
        status: statusToSet || item.status,
      });

      // Backend API transition if applicable
      if (targetId && !String(targetId).startsWith('fallback_')) {
        const effectiveStatusToSet = statusToSet || item.rawStatus || item.status || 'PROCESSING';
        const backendStatus = BACKEND_STATUS_MAP[effectiveStatusToSet] || normalizeToBackendStatus(effectiveStatusToSet);
        const batchRemarks = releasingDate
          ? mergeReleaseDateIntoRemarks(item, releasingDate, note || 'Batch updated by staff')
          : preserveDocTagInRemarks(item, note || 'Batch updated by staff');
        await requestsApi.transition(
          targetId,
          {
            status: backendStatus,
            remarks: batchRemarks,
            release_date: releasingDate || undefined,
            date_of_release: releasingDate || undefined,
          },
          { throwOnError: false }
        );
      }
    }

    // Update in-memory state
    setRawRequests((prev) =>
      prev.map((r) => {
        const isMatch =
          selectedIds.has(String(r.id)) ||
          selectedIds.has(String(r.rawId)) ||
          (r.tracking_number && selectedIds.has(String(r.tracking_number)));
        if (!isMatch) return r;

        const updated = {
          ...r,
          updated_at: nowIso,
        };
        if (statusToSet) updated.status = statusToSet;
        if (releasingDate) {
          updated.release_date = releasingDate;
          updated.date_of_release = releasingDate;
        }
        if (note && note.trim()) {
          updated.remarks = r.remarks ? `${r.remarks} | Note: ${note.trim()}` : note.trim();
          updated.notes = updated.remarks;
        }
        return updated;
      })
    );

    setActivityTimestamps(getRequestActivityTimestamps());
    window.dispatchEvent(new Event('regquest_requests_updated'));
    toast.success(`Successfully updated ${selectedRequestsList.length} requests!`);
    setSelectedIds(new Set());
    setSelectionModeTable(null);
    setBatchModalOpen(false);
    loadData();
  };

  const handleBatchClaimAndProcess = async () => {
    if (selectedRequestsList.length === 0) return;

    const staffName =
      user?.full_name ||
      [user?.first_name, user?.last_name].filter(Boolean).join(' ') ||
      user?.username ||
      'Staff';

    const now = Date.now();
    const nowIso = new Date(now).toISOString();

    const claimedMap = JSON.parse(localStorage.getItem('regquest_claimed_requests') || '{}');
    const tsMap = getStaffAssignmentTimestamps();
    const updatedAssignments = { ...assignments };

    for (const item of selectedRequestsList) {
      const reqId = item.id;
      const rawId = item.rawId || item.id;
      const trackingNo = item.tracking_number || item.id;

      if (rawId) claimedMap[String(rawId)] = user?.username || user?.full_name || 'claimed';
      if (reqId) claimedMap[String(reqId)] = user?.username || user?.full_name || 'claimed';
      if (trackingNo) claimedMap[String(trackingNo)] = user?.username || user?.full_name || 'claimed';

      if (reqId) tsMap[String(reqId)] = now;
      if (rawId) tsMap[String(rawId)] = now;
      if (trackingNo) tsMap[String(trackingNo)] = now;

      if (rawId) {
        updatedAssignments[rawId] = staffName;
        updatedAssignments[String(rawId)] = staffName;
      }
      if (reqId) {
        updatedAssignments[reqId] = staffName;
        updatedAssignments[String(reqId)] = staffName;
      }
      if (trackingNo) {
        updatedAssignments[trackingNo] = staffName;
        updatedAssignments[String(trackingNo)] = staffName;
      }

      const currentStatus = item.status || 'Pending';
      const updatedItem = {
        ...item,
        assigned_staff: staffName,
        assigned_at: nowIso,
        accepted_at: nowIso,
        updated_at: nowIso,
        status: currentStatus,
        rawStatus: currentStatus === 'Pending' ? 'PENDING' : (item.rawStatus || 'PENDING'),
      };

      updateStoredRequest(
        trackingNo || reqId || rawId,
        {
          assigned_staff: staffName,
          assigned_at: nowIso,
          accepted_at: nowIso,
          updated_at: nowIso,
          status: currentStatus,
        },
        { fallbackItem: updatedItem }
      );

      logProcessedAction({
        actor: user?.username || 'staff',
        actorName: staffName,
        actorId: user?.id,
        actorRole: user?.role || 'staff',
        targetName: item.student_name,
        targetId: item.student_id || trackingNo,
        trackingNumber: trackingNo,
        documentType: item.document_type,
        action: 'Claimed request for staff verification & processing',
        status: currentStatus,
      });

      // Persist staff claim/assignment to backend so it survives Incognito & fresh sessions
      try {
        const targetBackendId = rawId || item.raw?.id || item.id || trackingNo;
        const currentRemarks = item.remarks || item.purpose || '';
        const cleanRemarks = currentRemarks.replace(/\[Assigned(?:\s+to)?:\s*[^\]]+\]/gi, '').trim();
        const updatedRemarks = cleanRemarks
          ? `${cleanRemarks} | [Assigned to: ${staffName}]`
          : `[Assigned to: ${staffName}]`;
        await requestsApi.assign(targetBackendId, {
          assigned_staff: user?.username || staffName,
          in_process_queue: true,
          remarks: updatedRemarks,
        }).catch(async () => {
          return requestsApi.transition(targetBackendId, {
            status: item.rawStatus || 'PENDING',
            remarks: updatedRemarks,
            assigned_staff: user?.username || staffName,
            in_process_queue: true,
          }, { throwOnError: false });
        });
      } catch { }

      recordRequestActivityTimestamp(trackingNo || reqId || rawId, now);
    }

    localStorage.setItem('regquest_claimed_requests', JSON.stringify(claimedMap));
    localStorage.setItem(ASSIGNMENT_TIMESTAMPS_KEY, JSON.stringify(tsMap));
    setAssignmentTimestamps((prev) => ({
      ...prev,
      ...tsMap,
    }));
    setAssignments(updatedAssignments);
    saveStaffAssignments(updatedAssignments);

    const selectedKeys = new Set(
      selectedRequestsList.flatMap((r) => [
        String(r.id),
        String(r.rawId),
        String(r.tracking_number),
      ]).filter(Boolean)
    );

    setRawRequests((prev) =>
      prev.map((r) => {
        const matches =
          selectedKeys.has(String(r.id)) ||
          selectedKeys.has(String(r.rawId)) ||
          (r.tracking_number && selectedKeys.has(String(r.tracking_number)));
        return matches
          ? {
            ...r,
            assigned_staff: staffName,
            assigned_at: now,
            accepted_at: now,
            updated_at: nowIso,
          }
          : r;
      })
    );

    window.dispatchEvent(new Event('regquest_assignments_updated'));
    window.dispatchEvent(new Event('regquest_requests_updated'));

    toast.success(`Now processing ${selectedRequestsList.length} request(s)! Successfully assigned to you.`);
    setSelectedIds(new Set());
    setSelectionModeTable(null);
    await loadData();
    requestAnimationFrame(() => {
      myAssignedRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  const getStatusBadge = (status) => {
    const s = String(status || '').trim();
    switch (s) {
      case 'Pending':
      case 'PENDING':
      case 'Pendong':
        return <span className="status-pill pending">Pending</span>;
      case 'For Payment':
      case 'FOR PAYMENT':
      case 'FOR_PAYMENT':
      case 'Pending Payment':
      case 'PAYMENT_PENDING':
      case 'Payment Pending':
        return <span className="status-pill for-payment">Pending Payment</span>;
      case 'For Verification':
      case 'FOR VERIFICATION':
      case 'FOR_VERIFICATION':
        return <span className="status-pill for-verification bg-indigo-100 text-indigo-900 border border-indigo-200">For Verification</span>;
      case 'For Processing':
      case 'FOR_PROCESSING':
      case 'PAYMENT_VERIFIED':
      case 'Processing':
      case 'PROCESSING':
        return <span className="status-pill processing">Processing</span>;
      case 'For release':
      case 'For Release':
      case 'For Release':
      case 'For release':
      case 'FOR RELEASE':
      case 'Releasing':
      case 'RELEASING':
      case 'READY_FOR_RELEASE':
        return <span className="status-pill for-release">For release</span>;
      case 'Released':
      case 'RELEASED':
        return <span className="status-pill for-release">Released</span>;
      case 'Claimed':
      case 'CLAIMED':
      case 'Completed':
      case 'COMPLETED':
        return <span className="status-pill claimed">Claimed</span>;
      case 'On Hold':
      case 'on Hold':
      case 'ON_HOLD':
        return <span className="status-pill on-hold">On Hold</span>;
      default:
        return <span className="status-pill pending">{s}</span>;
    }
  };

  const handleOpenProcess = (req) => {
    setSelectedRequest(req);
    setNewStatus(formatStatusDisplay(req.status) || 'Pending');
    setNotes(extractStaffRemark(req));
  };

  const handleClaimAndProcess = async (item, options = {}) => {
    if (!item) return;

    const reqId = item.id;
    const rawId = item.rawId || item.id;
    const trackingNo = item.tracking_number || item.id;
    const displayId = trackingNo || reqId || rawId || 'Request';

    // 1. Fire toast immediately if not already fired by caller
    if (!options?.skipToast) {
      toast.success(`Now processing Request ${displayId}! Successfully assigned to you and ready for processing.`);
    }

    try {
      const staffName =
        user?.full_name ||
        [user?.first_name, user?.last_name].filter(Boolean).join(' ') ||
        user?.username ||
        'Staff';

      const now = Date.now();
      const nowIso = new Date(now).toISOString();

      // 2. Record in claimed map for robust assignment tracking
      const claimedMap = JSON.parse(localStorage.getItem('regquest_claimed_requests') || '{}');
      if (rawId) claimedMap[String(rawId)] = user?.username || user?.full_name || 'claimed';
      if (reqId) claimedMap[String(reqId)] = user?.username || user?.full_name || 'claimed';
      if (trackingNo) claimedMap[String(trackingNo)] = user?.username || user?.full_name || 'claimed';
      localStorage.setItem('regquest_claimed_requests', JSON.stringify(claimedMap));

      // 3. Record assignment & acceptance timestamp
      const tsMap = getStaffAssignmentTimestamps();
      if (reqId) tsMap[String(reqId)] = now;
      if (rawId) tsMap[String(rawId)] = now;
      if (trackingNo) tsMap[String(trackingNo)] = now;
      localStorage.setItem(ASSIGNMENT_TIMESTAMPS_KEY, JSON.stringify(tsMap));
      setAssignmentTimestamps((prev) => ({
        ...prev,
        [String(reqId)]: now,
        [String(rawId)]: now,
        [String(trackingNo)]: now,
      }));

      // 4. Update assignments map across all identifier keys
      const updated = { ...assignments };
      if (rawId) {
        updated[rawId] = staffName;
        updated[String(rawId)] = staffName;
      }
      if (reqId) {
        updated[reqId] = staffName;
        updated[String(reqId)] = staffName;
      }
      if (trackingNo) {
        updated[trackingNo] = staffName;
        updated[String(trackingNo)] = staffName;
      }
      setAssignments(updated);
      saveStaffAssignments(updated);

      // 5. Update status and stored request
      const currentStatus = item.status || 'Pending';
      const updatedItem = {
        ...item,
        assigned_staff: staffName,
        assigned_at: nowIso,
        accepted_at: nowIso,
        updated_at: nowIso,
        status: currentStatus,
        rawStatus: currentStatus === 'Pending' ? 'PENDING' : (item.rawStatus || 'PENDING'),
      };

      updateStoredRequest(
        trackingNo || reqId || rawId,
        {
          assigned_staff: staffName,
          assigned_at: nowIso,
          accepted_at: nowIso,
          updated_at: nowIso,
          status: currentStatus,
        },
        {
          fallbackItem: updatedItem,
        }
      );

      // Persist staff assignment to backend DB so it survives Incognito & fresh sessions
      try {
        const targetBackendId = rawId || item.raw?.id || item.id || trackingNo;
        const currentRemarks = item.remarks || item.purpose || '';
        const cleanRemarks = currentRemarks.replace(/\[Assigned(?:\s+to)?:\s*[^\]]+\]/gi, '').trim();
        const updatedRemarks = cleanRemarks
          ? `${cleanRemarks} | [Assigned to: ${staffName}]`
          : `[Assigned to: ${staffName}]`;
        await requestsApi.assign(targetBackendId, {
          assigned_staff: user?.username || staffName,
          in_process_queue: true,
          remarks: updatedRemarks,
        }).catch(async () => {
          return requestsApi.transition(targetBackendId, {
            status: item.rawStatus || 'PENDING',
            remarks: updatedRemarks,
            assigned_staff: user?.username || staffName,
            in_process_queue: true,
          }, { throwOnError: false });
        });
      } catch { }

      // 6. Update raw requests state immediately
      setRawRequests((prev) =>
        prev.map((r) => {
          const matches =
            String(r.id) === String(rawId) ||
            String(r.id) === String(reqId) ||
            String(r.rawId) === String(rawId) ||
            String(r.tracking_number) === String(trackingNo) ||
            String(r.tracking_number) === String(reqId);
          return matches
            ? {
              ...r,
              assigned_staff: staffName,
              assigned_at: now,
              accepted_at: now,
              updated_at: nowIso,
              status: currentStatus,
            }
            : r;
        })
      );

      // 7. Log audit action
      logProcessedAction({
        actor: user?.username || 'staff',
        actorName: staffName,
        actorId: user?.id,
        actorRole: user?.role || 'staff',
        targetName: item.student_name,
        targetId: item.student_id || trackingNo,
        trackingNumber: trackingNo,
        documentType: item.document_type,
        action: 'Claimed request for staff verification & processing',
        status: currentStatus,
      });

      // 8. Safely notify other listeners
      recordRequestActivityTimestamp(trackingNo || reqId || rawId, now);
      window.dispatchEvent(new Event('regquest_assignments_updated'));
      window.dispatchEvent(new Event('regquest_requests_updated'));

      await loadData();

      // 9. Scroll directly to My Assigned Requests
      requestAnimationFrame(() => {
        myAssignedRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    } catch (err) {
      console.warn('Error during claim processing:', err);
    }
  };

  const handleRequestUpdated = (updatedReq) => {
    const nowTime = Date.now();
    const nowIso = new Date(nowTime).toISOString();
    recordRequestActivityTimestamp(updatedReq, nowTime);
    setActivityTimestamps(getRequestActivityTimestamps());

    if (updatedReq?.status) {
      setAssignments((prev) => {
        const next = { ...prev };
        [updatedReq.id, updatedReq.rawId, updatedReq.tracking_number]
          .filter(Boolean)
          .forEach((key) => {
            next[`status_${key}`] = updatedReq.status;
            next[`status_${String(key)}`] = updatedReq.status;
          });
        saveStaffAssignments(next);
        return next;
      });
    }

    setRawRequests((prev) =>
      prev.map((r) =>
        String(r.id) === String(updatedReq.rawId) ||
          String(r.id) === String(updatedReq.id) ||
          String(r.rawId) === String(updatedReq.rawId) ||
          String(r.tracking_number) === String(updatedReq.id) ||
          String(r.tracking_number) === String(updatedReq.tracking_number)
          ? {
            ...r,
            ...updatedReq,
            updated_at: updatedReq.updated_at || nowIso,
            status: updatedReq.status || r.status,
            assigned_staff: updatedReq.assigned_staff || r.assigned_staff,
            assigned_at: updatedReq.assigned_at || r.assigned_at,
            accepted_at: updatedReq.accepted_at || r.accepted_at,
            remarks: updatedReq.remarks ?? r.remarks,
            payment_status: updatedReq.payment_status ?? r.payment_status,
            or_number: updatedReq.or_number ?? r.or_number,
            clearance_status: updatedReq.clearance_status ?? r.clearance_status,
            is_confirmed: updatedReq.is_confirmed ?? r.is_confirmed,
            confirmed_for_payment: updatedReq.confirmed_for_payment ?? r.confirmed_for_payment,
            assessed_amount: updatedReq.assessed_amount ?? r.assessed_amount,
            amount: updatedReq.amount ?? updatedReq.assessed_amount ?? r.amount,
            release_date: updatedReq.release_date ?? updatedReq.date_of_release ?? r.release_date,
            date_of_release: updatedReq.date_of_release ?? updatedReq.release_date ?? r.date_of_release,
            verified_by_name: updatedReq.verified_by_name ?? r.verified_by_name,
          }
          : r
      )
    );
  };

  const handleBackToList = () => {
    if (selectedRequest) {
      handleRequestUpdated(selectedRequest);
    }
    setSelectedRequest(null);
  };

  const handleUpdateStatus = async (e) => {
    if (e && typeof e.preventDefault === 'function') {
      e.preventDefault();
    }
    if (!selectedRequest) return;

    setUpdating(true);
    const targetId = selectedRequest.rawId || selectedRequest.id;
    const trackingNo = selectedRequest.tracking_number || selectedRequest.id;
    const effectiveStatus =
      selectedRequest.status &&
        String(selectedRequest.status).toLowerCase() !== 'pending' &&
        String(newStatus).toLowerCase() === 'pending'
        ? selectedRequest.status
        : newStatus;

    const staffName =
      selectedRequest.assigned_staff ||
      user?.full_name ||
      [user?.first_name, user?.last_name].filter(Boolean).join(' ') ||
      user?.username ||
      'Staff';

    const nowIso = new Date().toISOString();
    const trimmedNotes = String(notes || '').trim();
    const nextRemarks = mergeStaffNoteIntoRemarks(selectedRequest, trimmedNotes);

    const fullPatch = {
      status: effectiveStatus,
      assigned_staff: staffName,
      assigned_at: selectedRequest.assigned_at,
      accepted_at: selectedRequest.accepted_at,
      updated_at: nowIso,
      notes: trimmedNotes,
      staff_notes: trimmedNotes,
      remarks: nextRemarks,
      clearance_status: selectedRequest.clearance_status,
      assessed_amount: selectedRequest.assessed_amount,
      amount: selectedRequest.amount || selectedRequest.assessed_amount,
      date_of_release: selectedRequest.date_of_release || selectedRequest.release_date,
      release_date: selectedRequest.release_date || selectedRequest.date_of_release,
      verified_by_name: selectedRequest.verified_by_name,
      is_confirmed: selectedRequest.is_confirmed,
      confirmed_for_payment: selectedRequest.confirmed_for_payment,
      payment_status: selectedRequest.payment_status,
      or_number: selectedRequest.or_number,
    };

    try {
      const targetRawId = selectedRequest.rawId || selectedRequest.id;
      if (targetRawId && !String(targetRawId).startsWith('fallback_')) {
        const backendStatus = BACKEND_STATUS_MAP[effectiveStatus] || effectiveStatus;
        const targetReleaseDate =
          selectedRequest.release_date ||
          selectedRequest.date_of_release ||
          null;
        try {
          await requestsApi.transition(targetRawId, {
            status: backendStatus,
            remarks: nextRemarks,
            release_date: targetReleaseDate,
            date_of_release: targetReleaseDate,
          });
        } catch (apiErr) {
          console.warn('Backend transition notice:', apiErr);
          throw apiErr;
        }
      }

      // Sync assignment map as well
      const updatedAssignments = { ...assignments };
      if (staffName) {
        if (targetId) {
          updatedAssignments[targetId] = staffName;
          updatedAssignments[String(targetId)] = staffName;
        }
        if (trackingNo) {
          updatedAssignments[trackingNo] = staffName;
          updatedAssignments[String(trackingNo)] = staffName;
        }
      }
      if (effectiveStatus) {
        [targetId, selectedRequest.id, selectedRequest.rawId, trackingNo]
          .filter(Boolean)
          .forEach((key) => {
            updatedAssignments[`status_${key}`] = effectiveStatus;
            updatedAssignments[`status_${String(key)}`] = effectiveStatus;
          });
      }
      setAssignments(updatedAssignments);
      saveStaffAssignments(updatedAssignments);

      updateStoredRequest(trackingNo || selectedRequest.id || targetId, fullPatch, {
        fallbackItem: { ...selectedRequest, ...fullPatch, updated_at: nowIso },
      });

      logProcessedAction({
        actor: user?.username,
        actorName: user?.full_name || user?.username,
        actorId: user?.id,
        actorRole: user?.role || 'staff',
        targetName: selectedRequest.student_name,
        targetId: selectedRequest.student_id || selectedRequest.tracking_number,
        trackingNumber: trackingNo,
        documentType: selectedRequest.document_type,
        action: `Status updated to ${effectiveStatus}`,
        status: effectiveStatus,
      });

      toast.success(`Request ${trackingNo} updated to ${effectiveStatus}.`);

      setRawRequests((prev) =>
        prev.map((r) =>
          String(r.id) === String(targetId) ||
            String(r.rawId) === String(targetId) ||
            String(r.tracking_number) === String(trackingNo) ||
            String(r.id) === String(selectedRequest.id)
            ? { ...r, ...fullPatch, updated_at: nowIso }
            : r
        )
      );

      setSelectedRequest(null);
      loadData();
    } catch (err) {
      console.error('Failed to update status:', err);
      toast.error('Failed to update request status.');
    } finally {
      setUpdating(false);
    }
  };

  return (
    <div className="staff-req-container space-y-6">
      <DailyForecastBanner />

      <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200/80 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
            {activeTab === 'history' ? 'Request History' : 'Process Requests'}
          </h1>
          <p className="text-xs sm:text-sm text-slate-500">
            {activeTab === 'history'
              ? 'Review past completed and claimed credential requests'
              : 'Review, verify, and process credential requests in your queue'}
          </p>
          <div className="mt-2">
            <StaffWindowBadge user={user} variant="light" />
          </div>
        </div>

        {/* Upper Right: Active Requests vs Request History */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setActiveTab('active');
              setSelectionModeTable(null);
              setSelectedIds(new Set());
              loadData();
            }}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${activeTab === 'active'
                ? 'bg-[#0B0B36] text-white shadow-sm'
                : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
              }`}
          >
            <span>Active Requests</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('history');
              setSelectionModeTable(null);
              setSelectedIds(new Set());
              setStatusFilter('');
              loadData();
            }}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${activeTab === 'history'
                ? 'bg-[#0B0B36] text-white shadow-sm'
                : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
              }`}
          >
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            <span>Request History</span>
          </button>
        </div>
      </div>

      {activeTab === 'active' ? (
        <>
          {/* Card 1: My Assigned Requests */}
          <div ref={myAssignedRef} className="scroll-mt-6">
            <StaffRequestsTable
              title="My Assigned Requests"
              subtitle="Requests assigned to you that are ready for processing"
              badgeCount={assignedRequests.length}
              loading={loading}
              error={error}
              filteredRequests={assignedRequests}
              totalRequestsCount={assignedRequests.length}
              searchControls={
                <StaffSearchFilter
                  inline={true}
                  searchQuery={searchQuery}
                  setSearchQuery={setSearchQuery}
                  docTypeFilter={docTypeFilter}
                  setDocTypeFilter={setDocTypeFilter}
                  statusFilter={statusFilter}
                  setStatusFilter={setStatusFilter}
                  credentialTypes={credentialTypes}
                  requestStatuses={['Processing', 'For Release']}
                  showStatusFilter={true}
                />
              }
              getStatusBadge={getStatusBadge}
              onOpenProcess={handleOpenProcess}
              actionType="view"
              onArchive={handleArchiveRequest}
              emptyMessage="No requests currently assigned to you for processing."
              enableSelection={true}
              isSelectionMode={selectionModeTable === 'assigned'}
              onToggleSelectionMode={() => {
                if (selectionModeTable === 'assigned') {
                  setSelectionModeTable(null);
                  setSelectedIds(new Set());
                } else {
                  setSelectionModeTable('assigned');
                  setSelectedIds(new Set());
                }
              }}
              selectedIds={selectedIds}
              onToggleSelect={handleToggleSelect}
              onToggleSelectAll={() => handleToggleSelectAll(assignedRequests.slice(0, 10))}
            />
          </div>

          {/* Card 2: Unassigned Requests Queue */}
          <StaffRequestsTable
            title="Unassigned Requests Queue"
            subtitle="Incoming requests waiting to be claimed and processed"
            badgeCount={unassignedRequests.length}
            loading={loading}
            error={error}
            filteredRequests={unassignedRequests}
            totalRequestsCount={unassignedRequestsBase.length}
            searchControls={
              <div className="space-y-3">
                <StaffSearchFilter
                  inline={true}
                  searchQuery={unassignedSearch}
                  setSearchQuery={setUnassignedSearch}
                  docTypeFilter={unassignedDocType}
                  setDocTypeFilter={setUnassignedDocType}
                  statusFilter={unassignedStatus}
                  setStatusFilter={setUnassignedStatus}
                  credentialTypes={credentialTypes}
                  requestStatuses={['Processing', 'For Release']}
                  showStatusFilter={true}
                />
                <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3">
                  <span className="text-xs font-bold text-slate-600 uppercase tracking-wider shrink-0">
                    Filter by Course:
                  </span>
                  <div className="w-full sm:w-96">
                    <CourseSelectDropdown
                      value={unassignedCourseFilter}
                      onChange={setUnassignedCourseFilter}
                      allowClear={true}
                      placeholder={`All Courses (${unassignedRequestsBase.length})`}
                    />
                  </div>
                </div>
              </div>
            }
            getStatusBadge={getStatusBadge}
            onOpenProcess={handleOpenProcess}
            actionType="claim"
            onAction={handleClaimAndProcess}
            emptyMessage="No unassigned requests found in queue."
            enableSelection={true}
            isSelectionMode={selectionModeTable === 'unassigned'}
            onToggleSelectionMode={() => {
              if (selectionModeTable === 'unassigned') {
                setSelectionModeTable(null);
                setSelectedIds(new Set());
              } else {
                setSelectionModeTable('unassigned');
                setSelectedIds(new Set());
              }
            }}
            selectedIds={selectedIds}
            onToggleSelect={handleToggleSelect}
            onToggleSelectAll={() => handleToggleSelectAll(unassignedRequests.slice(0, 10))}
          />
        </>
      ) : (
        /* Card 3: Completed & Claimed Requests History */
        <StaffRequestsTable
          title="Completed & Claimed Requests History"
          subtitle="Document requests that have been claimed by students and archived from active queue"
          loading={loading}
          error={error}
          filteredRequests={historyRequests}
          totalRequestsCount={historyRequests.length}
          searchControls={
            <StaffSearchFilter
              inline={true}
              searchQuery={historySearch}
              setSearchQuery={setHistorySearch}
              docTypeFilter={historyDocType}
              setDocTypeFilter={setHistoryDocType}
              statusFilter=""
              setStatusFilter={() => {}}
              credentialTypes={credentialTypes}
              requestStatuses={['Claimed']}
              showStatusFilter={false}
            />
          }
          getStatusBadge={getStatusBadge}
          onOpenProcess={handleOpenProcess}
          actionType="history"
          onRestore={String(user?.role || '').toUpperCase() === 'ADMIN' ? handleRestoreRequest : null}
          showAssignedStaff={true}
          emptyMessage="No claimed document requests in history yet."
          enableSelection={true}
          isSelectionMode={selectionModeTable === 'history'}
          onToggleSelectionMode={() => {
            if (selectionModeTable === 'history') {
              setSelectionModeTable(null);
              setSelectedIds(new Set());
            } else {
              setSelectionModeTable('history');
              setSelectedIds(new Set());
            }
          }}
          selectedIds={selectedIds}
          onToggleSelect={handleToggleSelect}
          onToggleSelectAll={() => handleToggleSelectAll(historyRequests.slice(0, 10))}
        />
      )}

      {selectedRequest && (
        <ProcessRequestModal
          isOpen={Boolean(selectedRequest)}
          onClose={() => setSelectedRequest(null)}
          requestItem={selectedRequest}
          onUpdated={handleRequestUpdated}
        />
      )}

      {/* Floating Bulk Action Bar */}
      {selectedIds.size > 0 && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-40 bg-[#0B0B36] text-white px-5 py-3 rounded-2xl shadow-2xl border border-indigo-700/60 flex items-center gap-4 flex-wrap animate-in fade-in slide-in-from-bottom-4">
          <div className="flex items-center gap-2">
            <span className="w-6 h-6 rounded-full bg-white/20 text-white font-black text-xs flex items-center justify-center">
              {selectedRequestsList.length}
            </span>
            <span className="text-xs sm:text-sm font-bold tracking-tight">
              {selectedRequestsList.length === 1 ? '1 request selected' : `${selectedRequestsList.length} requests selected`}
            </span>
          </div>

          <div className="h-4 w-px bg-white/20 hidden sm:block" />

          <div className="flex items-center gap-2">
            {selectionModeTable === 'unassigned' ||
              selectedRequestsList.every(
                (r) =>
                  !r.assigned_staff ||
                  r.assigned_staff.trim() === '' ||
                  r.assigned_staff.toLowerCase() === 'unassigned'
              ) ? (
              <button
                type="button"
                onClick={handleBatchClaimAndProcess}
                className="flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm font-bold transition-all shadow-sm cursor-pointer"
                title="Assign selected requests to you and begin processing"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M14 5l7 7m0 0l-7 7m7-7H3" />
                </svg>
                <span>Process This</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setBatchModalOpen(true)}
                className="flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-[#1e3a8a] hover:bg-[#172554] text-white text-xs sm:text-sm font-bold transition-all shadow-sm cursor-pointer"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                </svg>
                <span>Update Status & Releasing Date</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setSelectedIds(new Set());
                setSelectionModeTable(null);
              }}
              className="px-3 py-1.5 text-xs text-white/70 hover:text-white transition-colors cursor-pointer"
            >
              Clear Selection
            </button>
          </div>
        </div>
      )}

      <BatchUpdateModal
        isOpen={batchModalOpen}
        onClose={() => setBatchModalOpen(false)}
        selectedRequests={selectedRequestsList}
        onConfirm={handleBatchUpdate}
        role="staff"
      />
    </div>
  );
}
