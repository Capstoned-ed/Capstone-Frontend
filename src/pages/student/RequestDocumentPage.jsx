import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import requestsApi, {
  saveStoredRequest,
  getStoredRequests,
  resolveDocCodes,
  generateTrackingNumberFallback,
} from '../../api/requests';
import credentialTypesApi from '../../api/credentialTypes';
import settingsApi from '../../api/settings';
import clearancesApi, { saveClearanceAttachment } from '../../api/clearances';
import usersApi from '../../api/users';
import { ROUTES } from '../../constants/routes';
import useToast from '../../hooks/useToast';
import { extractApiErrorMessage } from '../../utils/errorUtils';
import {
  dataURLtoFile,
  saveDraftFile,
  getDraftFile,
  clearDraftFiles,
  compressImageFile,
  clearDraftStorage,
} from '../../utils/draftStorage';
import DocumentPreviewModal from '../../components/common/DocumentPreviewModal';
import ustpLogo from '../../assets/USTP Logo against Light Background 1.png';
import '../../styles/student/RequestDocumentPage.css';

export default function RequestDocumentPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const docQuery = searchParams.get('doc') || searchParams.get('type') || searchParams.get('credential');

  const draftKey = `regquest_request_draft_${user?.id || user?.username || 'guest'}`;
  const readDraft = () => {
    try {
      const raw = sessionStorage.getItem(draftKey);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  };
  const initialDraft = useMemo(() => readDraft(), [draftKey]);

  const [currentStep, setCurrentStep] = useState(() =>
    initialDraft?.currentStep === 2 ? 2 : 1
  );
  const prevStepRef = useRef(currentStep);

  useEffect(() => {
    if (prevStepRef.current === currentStep) return;
    prevStepRef.current = currentStep;

    const scrollToTop = () => {
      window.scrollTo(0, 0);
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
    };

    // Wait for the new step's DOM to commit & layout to settle so shrinking
    // page height (e.g. Step 1 -> Step 2/3 on mobile) doesn't clamp scroll to the footer.
    scrollToTop();
    let nestedRafId = 0;
    const rafId = requestAnimationFrame(() => {
      scrollToTop();
      nestedRafId = requestAnimationFrame(scrollToTop);
    });
    return () => {
      cancelAnimationFrame(rafId);
      cancelAnimationFrame(nestedRafId);
    };
  }, [currentStep]);
  const [credentialTypes, setCredentialTypes] = useState([]);
  const [activeRegistrarName, setActiveRegistrarName] = useState('Jonalin T. Lagrada, MPSM');

  useEffect(() => {
    let active = true;
    settingsApi.getRegistrarApproval().then((data) => {
      if (active && data?.active_registrar_name) {
        setActiveRegistrarName(data.active_registrar_name);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const resolveStudentName = (u) => {
    if (u?.full_name) return u.full_name;
    if (u?.first_name) return `${u.first_name} ${u.last_name || ''}`.trim();
    try {
      const profiles = JSON.parse(localStorage.getItem('regquest_student_profiles') || '{}');
      const p = profiles[u?.username] || profiles[u?.userId] || profiles[u?.id];
      if (p?.full_name) return p.full_name;
      if (p?.first_name) return `${p.first_name} ${p.last_name || ''}`.trim();
    } catch {}
    if (u?.username === '2023301564') return 'Daisy Traya';
    if (u?.username && !/^\d{6,}$/.test(u.username)) return u.username;
    return 'Juan Dela Cruz';
  };

  const resolveStudentEmail = (u) => {
    if (u?.email) return u.email;
    try {
      const profiles = JSON.parse(localStorage.getItem('regquest_student_profiles') || '{}');
      const p = profiles[u?.username] || profiles[u?.userId] || profiles[u?.id];
      if (p?.email) return p.email;
      const usersCache = JSON.parse(localStorage.getItem('regquest_users_cache') || '[]');
      const match = usersCache.find((x) => x.username && x.username.toLowerCase() === (u?.username || '').toLowerCase());
      if (match?.email) return match.email;
    } catch {}
    if (u?.username === '2023301564') return 'daisy.traya@ustp.edu.ph';
    return '';
  };

  const splitFullName = (nameStr) => {
    const parts = String(nameStr || '').trim().split(/\s+/).filter(Boolean);
    if (parts.length <= 1) return { first: parts[0] || '', last: '' };
    return {
      first: parts.slice(0, -1).join(' '),
      last: parts[parts.length - 1],
    };
  };

  const resolveStudentNameParts = (u) => {
    if (u?.first_name) {
      return { first: u.first_name, last: u.last_name || '' };
    }
    try {
      const profiles = JSON.parse(localStorage.getItem('regquest_student_profiles') || '{}');
      const p = profiles[u?.username] || profiles[u?.userId] || profiles[u?.id];
      if (p?.first_name) {
        return { first: p.first_name, last: p.last_name || '' };
      }
    } catch {}
    return splitFullName(resolveStudentName(u));
  };

  // Form State (Step 1)
  const [fullName, setFullName] = useState(() => resolveStudentName(user));
  const [firstName, setFirstName] = useState(() => resolveStudentNameParts(user).first);
  const [lastName, setLastName] = useState(() => resolveStudentNameParts(user).last);
  const [course, setCourse] = useState(user?.program || 'BS in Information Technology');

  const [dateOfRequest, setDateOfRequest] = useState(() => new Date().toISOString().split('T')[0]);
  const [birthDate, setBirthDate] = useState(() => initialDraft?.birthDate || '2002-05-15');
  const [yearLevel, setYearLevel] = useState(user?.year_level || '4th year');

  const isAlumnusAccount = useMemo(() => {
    const raw = String(yearLevel || user?.year_level || '').trim().toLowerCase();
    return raw.includes('alumn') || raw.includes('grad');
  }, [yearLevel, user?.year_level]);

  const [userCategory, setUserCategory] = useState(() => {
    const raw = String(user?.year_level || '').trim().toLowerCase();
    if (raw.includes('alumn') || raw.includes('grad')) return 'alumnus';
    if (initialDraft?.userCategory) return initialDraft.userCategory;
    return 'student';
  });

  const isAlumnus = Boolean(isAlumnusAccount || userCategory === 'alumnus');
  const GRADUATE_ONLY_PURPOSES = useMemo(
    () => ['For Board Exam', 'For Advanced Studies', 'For Ranking'],
    []
  );

  useEffect(() => {
    if (isAlumnusAccount) {
      setUserCategory('alumnus');
    } else {
      setUserCategory('student');
    }
  }, [isAlumnusAccount]);

  const [contactNo, setContactNo] = useState(() => initialDraft?.contactNo || '09123456789');
  const [contactNoError, setContactNoError] = useState('');

  const getContactNoError = (value, { required = false } = {}) => {
    const raw = String(value ?? '');
    if (!raw.trim()) {
      return required ? 'Please enter your contact number.' : '';
    }
    if (/\D/.test(raw)) {
      return 'Contact No. must contain numbers only.';
    }
    return '';
  };

  const handleContactNoChange = (e) => {
    const val = e.target.value;
    setContactNo(val);
    setContactNoError(getContactNoError(val));
  };

  useEffect(() => {
    const resolved = resolveStudentName(user);
    if (resolved && resolved !== 'Juan Dela Cruz') {
      setFullName(resolved);
      const parts = resolveStudentNameParts(user);
      setFirstName(parts.first);
      setLastName(parts.last);
    }
    if (user?.program) {
      setCourse(user.program);
    }
    try {
      const profiles = JSON.parse(localStorage.getItem('regquest_student_profiles') || '{}');
      const p = profiles[user?.student_id] || profiles[user?.username] || profiles[user?.id] || {};
      const resolvedBirthDate = user?.birth_date || user?.birthdate || p?.birth_date || p?.birthdate;
      const resolvedContact = user?.contact_number || p?.contact_number;
      if (resolvedBirthDate && !initialDraft?.birthDate) setBirthDate(resolvedBirthDate);
      if (resolvedContact && resolvedContact.trim() && !initialDraft?.contactNo) setContactNo(resolvedContact.trim());
    } catch {}
  }, [user]);

  // Fetch live fresh user profile on mount to guarantee updated "My Information" details are reflected immediately
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const me = await usersApi.getMe();
        if (!active || !me) return;
        const nameParts = [me.first_name, me.middle_name, me.last_name].filter(Boolean);
        let full = nameParts.join(' ').trim();
        if (me.name_extension) full = `${full} ${me.name_extension}`.trim();
        if (full) {
          setFullName(full);
          setFirstName(me.first_name || '');
          setLastName(me.last_name || '');
        }
        if (me.course_name) setCourse(me.course_name);
        else if (me.program) setCourse(me.program);
        if (me.birth_date && !initialDraft?.birthDate) setBirthDate(me.birth_date);
        if (me.contact_number && me.contact_number.trim() && !initialDraft?.contactNo) {
          setContactNo(me.contact_number.trim());
        }
        if (me.year_level) setYearLevel(me.year_level);
        if (me.email) setEmail(me.email);
      } catch (err) {
        console.warn('Could not fetch fresh user profile on mount:', err);
      }
    })();

    const handleProfileUpdated = (evt) => {
      const updated = evt?.detail;
      if (!updated) return;
      if (updated.full_name) setFullName(updated.full_name);
      if (updated.first_name) setFirstName(updated.first_name);
      if (updated.last_name) setLastName(updated.last_name);
      if (updated.program || updated.course_name) setCourse(updated.program || updated.course_name);
      if (updated.birth_date || updated.birthdate) setBirthDate(updated.birth_date || updated.birthdate);
      if (updated.contact_number || updated.phone || updated.mobile_number) {
        setContactNo((updated.contact_number || updated.phone || updated.mobile_number).trim());
      }
      if (updated.year_level) setYearLevel(updated.year_level);
      if (updated.email) setEmail(updated.email);
    };

    window.addEventListener('regquest_profile_updated', handleProfileUpdated);
    return () => {
      active = false;
      window.removeEventListener('regquest_profile_updated', handleProfileUpdated);
    };
  }, []);

  const [dateOfGraduation, setDateOfGraduation] = useState(() => {
    const raw = String(user?.year_level || '').trim().toLowerCase();
    const isAlumnusInitial = raw.includes('alumn') || raw.includes('grad');
    return isAlumnusInitial ? (initialDraft?.dateOfGraduation || '') : '';
  });
  const [lastSemAttendance, setLastSemAttendance] = useState(() => initialDraft?.lastSemAttendance || '2nd Sem, AY 2025-2026');
  const [alreadyRequested, setAlreadyRequested] = useState(() => initialDraft?.alreadyRequested || 'no');
  const [prevDocRequested, setPrevDocRequested] = useState(() => initialDraft?.prevDocRequested || '');
  const [prevDateRequested, setPrevDateRequested] = useState(() => initialDraft?.prevDateRequested || '');
  const [isCleared, setIsCleared] = useState(() => initialDraft?.isCleared || 'yes');
  const [clearanceError, setClearanceError] = useState(false);

  // Selected Documents in Part 2 (multiple documents allowed)
  const [selectedDocs, setSelectedDocs] = useState(() =>
    Array.isArray(initialDraft?.selectedDocs) ? initialDraft.selectedDocs : []
  );
  const [selectedCredTypeId, setSelectedCredTypeId] = useState(() => initialDraft?.selectedCredTypeId || null);

  // Purpose in Part 3 (multiple purposes allowed)
  const [selectedPurposes, setSelectedPurposes] = useState(() => {
    const rawList = Array.isArray(initialDraft?.selectedPurposes) ? initialDraft.selectedPurposes : [];
    const raw = String(user?.year_level || '').trim().toLowerCase();
    const isAlumnusInitial = raw.includes('alumn') || raw.includes('grad');
    return isAlumnusInitial
      ? rawList
      : rawList.filter((p) => !['For Board Exam', 'For Advanced Studies', 'For Ranking'].includes(p));
  });
  const [otherPurpose, setOtherPurpose] = useState(() => initialDraft?.otherPurpose || '');

  // Photo Upload State (Part 3)
  const [photoFile, setPhotoFile] = useState(null);
  const [photoPreview, setPhotoPreview] = useState(null);

  // Clear graduation date and photo if user is an enrolled student (not alumnus)
  useEffect(() => {
    if (!isAlumnus && dateOfGraduation) {
      setDateOfGraduation('');
    }
    if (!isAlumnus && (photoFile || photoPreview)) {
      setPhotoFile(null);
      setPhotoPreview(null);
      const draftUserId = user?.id || user?.username || 'guest';
      clearDraftFiles(draftUserId, 'photo');
    }
  }, [isAlumnus, dateOfGraduation, photoFile, photoPreview, user]);

  // In-Page Document Preview Lightbox Modal State
  const [previewModal, setPreviewModal] = useState({
    isOpen: false,
    title: '',
    src: '',
    fileName: '',
    isPdf: false,
  });

  const handleOpenClearancePreview = () => {
    if (!clearancePreview) return;
    setPreviewModal({
      isOpen: true,
      title: 'Clearance Document Preview',
      src: clearancePreview,
      fileName: clearanceFile?.name || (clearanceIsPdf ? 'Clearance_Document.pdf' : 'Clearance_Photo.jpg'),
      isPdf: clearanceIsPdf || clearanceFile?.name?.toLowerCase().endsWith('.pdf'),
    });
  };

  const handleOpenPhotoPreview = () => {
    if (!photoPreview) return;
    setPreviewModal({
      isOpen: true,
      title: 'Passport / 2x2 Photo Preview',
      src: photoPreview,
      fileName: photoFile?.name || 'Passport_Photo.jpg',
      isPdf: false,
    });
  };

  const handleClosePreviewModal = () => {
    setPreviewModal((prev) => ({ ...prev, isOpen: false }));
  };

  const handlePhotoUpload = async (e) => {
    if (!isAlumnus) {
      toast.warning('Photo upload is only available for Alumni / Board Exam requests.');
      if (e?.target) e.target.value = '';
      return;
    }
    const rawFile = e.target.files?.[0];
    if (rawFile) {
      const allowedPhotoTypes = ['image/jpeg', 'image/png', 'image/webp'];
      if (!allowedPhotoTypes.includes(rawFile.type.toLowerCase())) {
        toast.warning('Please select a valid image file (PNG, JPG, JPEG, WEBP).');
        e.target.value = '';
        return;
      }
      if (rawFile.size > 10 * 1024 * 1024) {
        toast.warning('Photo file exceeds the 10MB size limit. Please upload a smaller image.');
        e.target.value = '';
        return;
      }

      try {
        // Downscale and compress image client-side to prevent mobile browser OOM crashes
        const file = await compressImageFile(rawFile, { maxDimension: 1600, quality: 0.82 });
        setPhotoFile(file);
        const reader = new FileReader();
        reader.onloadend = () => {
          const previewUrl = reader.result;
          setPhotoPreview(previewUrl);
          const draftUserId = user?.id || user?.username || 'guest';
          saveDraftFile(draftUserId, 'photo', {
            fileDataUrl: previewUrl,
            name: file.name,
            type: file.type,
            size: file.size,
          });
        };
        reader.readAsDataURL(file);
        toast.success('Photo attached successfully.');
      } catch (err) {
        console.warn('Could not compress photo, using original:', err);
        setPhotoFile(rawFile);
        const reader = new FileReader();
        reader.onloadend = () => {
          setPhotoPreview(reader.result);
        };
        reader.readAsDataURL(rawFile);
      }
      e.target.value = '';
    }
  };

  const handleRemovePhoto = () => {
    setPhotoFile(null);
    setPhotoPreview(null);
    const draftUserId = user?.id || user?.username || 'guest';
    clearDraftFiles(draftUserId, 'photo');
  };

  // Clearance Attachment State (Part 1 - Cleared?)
  const [clearanceFile, setClearanceFile] = useState(null);
  const [clearancePreview, setClearancePreview] = useState(null);
  const [clearanceIsPdf, setClearanceIsPdf] = useState(false);

  const handleClearanceUpload = async (e) => {
    const rawFile = e.target.files?.[0];
    if (rawFile) {
      const allowedClearanceTypes = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
      const fileMime = rawFile.type.toLowerCase();
      const isPdf = fileMime === 'application/pdf' || rawFile.name.toLowerCase().endsWith('.pdf');
      const isImg = fileMime.startsWith('image/') && ['image/jpeg', 'image/png', 'image/webp'].includes(fileMime);

      if (!isImg && !isPdf) {
        toast.warning('Please select a PDF document or image file (PNG, JPG, JPEG, WEBP).');
        e.target.value = '';
        return;
      }
      if (rawFile.size > 10 * 1024 * 1024) {
        toast.warning('Clearance document exceeds the 10MB size limit.');
        e.target.value = '';
        return;
      }

      try {
        // Downscale and compress image client-side to prevent mobile browser OOM crashes
        const file = isPdf
          ? rawFile
          : await compressImageFile(rawFile, { maxDimension: 1600, quality: 0.82 });

        setClearanceFile(file);
        setClearanceIsPdf(isPdf);
        setIsCleared('yes');
        setClearanceError(false);

        const reader = new FileReader();
        reader.onloadend = () => {
          const previewUrl = reader.result;
          setClearancePreview(previewUrl);
          const draftUserId = user?.id || user?.username || 'guest';
          saveDraftFile(draftUserId, 'clearance', {
            fileDataUrl: previewUrl,
            name: file.name,
            type: file.type,
            size: file.size,
            isPdf,
          });
          saveClearanceAttachment('current_student_preview', previewUrl, {
            isPdf,
            fileName: file.name,
          });
          if (studentId) {
            saveClearanceAttachment(studentId, previewUrl, {
              isPdf,
              fileName: file.name,
            });
          }
        };
        reader.readAsDataURL(file);
        toast.success(`Clearance ${isPdf ? 'PDF' : 'file'} attached successfully.`);
      } catch (err) {
        console.warn('Could not compress clearance file, using original:', err);
        setClearanceFile(rawFile);
        setClearanceIsPdf(isPdf);
        setIsCleared('yes');
        setClearanceError(false);
        const reader = new FileReader();
        reader.onloadend = () => {
          setClearancePreview(reader.result);
        };
        reader.readAsDataURL(rawFile);
      }
      e.target.value = '';
    }
  };

  const handleRemoveClearance = () => {
    setClearanceFile(null);
    setClearancePreview(null);
    setClearanceIsPdf(false);
    const draftUserId = user?.id || user?.username || 'guest';
    clearDraftFiles(draftUserId, 'clearance');
  };

  // Step 2 State: Per-document copies map { [docTitle]: number }
  const [docCopies, setDocCopies] = useState(() =>
    initialDraft?.docCopies && typeof initialDraft.docCopies === 'object' ? initialDraft.docCopies : {}
  );
  const [docPendingRemoval, setDocPendingRemoval] = useState(null);
  const [copies, setCopies] = useState(1);
  const [studentId, setStudentId] = useState(user?.student_id || user?.username || '2026202666');
  const [email, setEmail] = useState(() => resolveStudentEmail(user));

  useEffect(() => {
    const resolvedEmail = resolveStudentEmail(user);
    if (resolvedEmail) {
      setEmail(resolvedEmail);
    }
  }, [user]);
  const [purposeInput, setPurposeInput] = useState('');

  // Step 3 State
  const [generatedTrackingId, setGeneratedTrackingId] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Helper to accurately map selected document names to backend database CredentialType IDs
  const resolveCredentialTypeId = (docName, typesList = []) => {
    if (!docName || !Array.isArray(typesList) || typesList.length === 0) {
      return typesList?.[0]?.id || 'TOR';
    }
    const lower = docName.toLowerCase();

    // 1. Exact match by name or code if DB has it
    const exact = typesList.find(
      (t) => (t.name && t.name.toLowerCase() === lower) || (t.code && t.code.toLowerCase() === lower)
    );
    if (exact) return exact.id;

    // 2. Standard categories
    if (lower.includes('transcript') || lower.includes('tor')) {
      const tor = typesList.find((t) => t.code?.toUpperCase() === 'TOR' || t.name.toLowerCase().includes('transcript'));
      if (tor) return tor.id;
    }
    if (lower.includes('honorable') || lower.includes('dismissal') || lower.includes('hd')) {
      const hd = typesList.find((t) => t.code?.toUpperCase() === 'HD' || t.name.toLowerCase().includes('dismissal'));
      if (hd) return hd.id;
    }
    if (lower.includes('evaluation') || lower.includes('eval')) {
      const ev = typesList.find((t) => t.code?.toUpperCase() === 'EVAL' || t.name.toLowerCase().includes('evaluation'));
      if (ev) return ev.id;
    }
    if (lower === 'car' || lower === 'certification - car' || lower.includes('- car')) {
      const car = typesList.find((t) => t.code?.toUpperCase() === 'CAR' || t.name.toLowerCase().includes('car'));
      if (car) return car.id;
    }
    if (lower.includes('enrolled') || lower.includes('coe')) {
      const coe = typesList.find((t) => t.code?.toUpperCase() === 'COE' || t.name.toLowerCase().includes('enrolled'));
      if (coe) return coe.id;
    }

    if (lower.includes('authentication') || lower.includes('auth')) {
      const auth = typesList.find((t) => t.code?.toUpperCase() === 'AUTH' || t.name.toLowerCase().includes('authentication'));
      if (auth) return auth.id;
    }
    if (lower.includes('gpa')) {
      const gpa = typesList.find((t) => t.code?.toUpperCase() === 'GPA' || t.name.toLowerCase().includes('gpa'));
      if (gpa) return gpa.id;
    }
    if (lower.includes('earned') || lower.includes('unit')) {
      const units = typesList.find((t) => t.code?.toUpperCase() === 'UNITS' || t.name.toLowerCase().includes('earned unit'));
      if (units) return units.id;
    }
    if (lower.includes('endorsement') || lower.includes('endorse')) {
      const end = typesList.find((t) => t.code?.toUpperCase() === 'ENDORSE' || t.name.toLowerCase().includes('endorsement'));
      if (end) return end.id;
    }
    if (lower.includes('subject') || lower.includes('grade')) {
      const gr = typesList.find((t) => t.code?.toUpperCase() === 'GRADES' || t.name.toLowerCase().includes('grade'));
      if (gr) return gr.id;
    }

    // 3. Fallback for general Certification option
    if (lower.includes('cert')) {
      const certType = typesList.find((t) => t.code?.toUpperCase() === 'CAR' || t.code?.toUpperCase() === 'COE' || t.name.toLowerCase().includes('car') || t.name.toLowerCase().includes('enrolled'));
      if (certType) return certType.id;
    }

    const matched = typesList.find((t) => lower.includes(t.name.toLowerCase()) || t.name.toLowerCase().includes(lower));
    if (matched) return matched.id;

    return typesList[0]?.id || 'TOR';
  };

  // Helper to read live DB price by code or keyword for checkbox display
  const getLiveCredentialPrice = (codeKey, fallbackPrice) => {
    const match = credentialTypes.find(
      (t) => String(t.code || '').toUpperCase() === String(codeKey).toUpperCase()
    );
    if (match && match.price !== undefined && match.price !== null && !isNaN(parseFloat(match.price))) {
      const num = parseFloat(match.price);
      return Number.isInteger(num) ? String(num) : num.toFixed(2);
    }
    return String(fallbackPrice);
  };

  // Get document info, price, processing days, and database type ID (authoritative DB first)
  const getDocumentItemInfo = (docName, typesList = []) => {
    if (!docName) return { title: '', description: '', unitPrice: 80, processingDays: 3, docCode: '', typeId: 1 };
    let cleanTitle = docName;
    let desc = 'Official academic credential';
    let unitPrice = 80;
    let processingDays = 3;
    let docCode = '';
    const lower = docName.toLowerCase();

    if (lower.includes('transcript') || lower.includes('tor')) {
      cleanTitle = 'Transcript of Records (TOR)';
      desc = 'Official academic record of courses taken and grades earned.';
      unitPrice = 125;
      processingDays = 7;
    } else if (lower.includes('honorable') || lower.includes('dismissal') || lower.includes('hd')) {
      cleanTitle = 'Honorable Dismissal';
      desc = 'Certificate of honorable dismissal and transfer credentials.';
      unitPrice = 100;
      processingDays = 5;
    } else if (lower.includes('evaluation') || lower.includes('eval')) {
      cleanTitle = 'Evaluation';
      desc = 'Curriculum evaluation of academic credits and standing.';
      unitPrice = 50;
      processingDays = 3;
    } else if (lower.includes('authentication') || lower.includes('auth')) {
      cleanTitle = 'Authentication';
      desc = 'Official verification and certified authentication of university records.';
      unitPrice = 5;
      processingDays = 2;
    } else if (lower.includes('gpa')) {
      cleanTitle = 'Certification - GPA';
      desc = 'Official certification of your overall Grade Point Average and academic standing.';
      unitPrice = 80;
    } else if (lower.includes('earned') || lower.includes('unit')) {
      cleanTitle = 'Certification - Earned Units';
      desc = 'Official certification of academic units completed toward your degree.';
      unitPrice = 80;
    } else if (lower.includes('endorsement')) {
      cleanTitle = 'Certification - Endorsement';
      desc = 'Official university letter of endorsement for employment, OJT, or scholarships.';
      unitPrice = 80;
    } else if (lower.includes('subject') || lower.includes('grade')) {
      cleanTitle = 'Certification - Subjects w/ grades';
      desc = 'Official certification of enrolled courses and corresponding grades earned.';
      unitPrice = 80;
    } else if (lower.includes('enrolled') || lower.includes('coe')) {
      cleanTitle = 'Certification - Officially enrolled';
      desc = 'Certificate verifying active enrollment and academic load for the current semester.';
      unitPrice = 80;
    } else if (lower === 'car' || lower === 'certification - car' || lower.includes('- car')) {
      cleanTitle = 'Certification - CAR';
      desc = 'Cumulative Academic Record summarizing your complete academic history.';
      unitPrice = 80;
      processingDays = 5;
    } else if (lower.startsWith('cert')) {
      cleanTitle = 'Certification';
      desc = 'Official university certification for academic or professional use.';
      unitPrice = 80;
    }

    const typeId = resolveCredentialTypeId(docName, typesList);

    // Prioritize live database CredentialType fields (price, processing_days, doc_code, description)
    const matchedDb =
      typesList.find((t) => String(t.id) === String(typeId)) ||
      typesList.find((t) => t.name && t.name.toLowerCase() === docName.toLowerCase());

    if (matchedDb) {
      if (matchedDb.name) cleanTitle = matchedDb.name;
      if (matchedDb.description) desc = matchedDb.description;
      if (matchedDb.price !== undefined && matchedDb.price !== null && !isNaN(parseFloat(matchedDb.price))) {
        unitPrice = parseFloat(matchedDb.price);
      }
      if (matchedDb.processing_days !== undefined && matchedDb.processing_days !== null) {
        processingDays = Number(matchedDb.processing_days) || processingDays;
      }
      docCode = matchedDb.doc_code || matchedDb.code || '';
    }

    return {
      title: cleanTitle,
      description: desc,
      unitPrice,
      processingDays,
      docCode,
      typeId,
    };
  };

  useEffect(() => {
    let ignore = false;
    async function loadCredTypes() {
      try {
        const types = await credentialTypesApi.list();
        if (!ignore && Array.isArray(types) && types.length > 0) {
          setCredentialTypes(types.filter((t) => t.is_active !== false));
        }
      } catch {
        // Fallback gracefully
      }
    }
    loadCredTypes();
    return () => {
      ignore = true;
    };
  }, []);

  const getCredentialTypeRecord = (docName, typesList = credentialTypes) => {
    if (!docName || !Array.isArray(typesList) || typesList.length === 0) return null;
    const lower = docName.toLowerCase();
    const typeId = resolveCredentialTypeId(docName, typesList);
    return (
      typesList.find((t) => String(t.id) === String(typeId)) ||
      typesList.find((t) => t.name && t.name.toLowerCase() === lower) ||
      typesList.find((t) => t.code && t.code.toLowerCase() === lower) ||
      null
    );
  };

  const isCredentialActive = (docName, typesList = credentialTypes) => {
    if (!Array.isArray(typesList) || typesList.length === 0) return true;
    const record = getCredentialTypeRecord(docName, typesList);
    if (!record) return false;
    return record.is_active !== false;
  };

  const unavailableSelectedDocs = useMemo(() => {
    return selectedDocs.filter((docName) => !isCredentialActive(docName, credentialTypes));
  }, [selectedDocs, credentialTypes]);

  const handleRemoveDocument = (docName) => {
    if (!docName) return;
    const lower = docName.toLowerCase();
    setSelectedDocs((prev) =>
      prev.filter((d) => d !== docName && d.toLowerCase() !== lower)
    );
    setDocCopies((prev) => {
      const next = { ...prev };
      delete next[docName];
      return next;
    });
    toast.info(`Removed ${docName} from request.`);
  };

  useEffect(() => {
    if (selectedDocs.length > 0 && credentialTypes.length > 0) {
      const resolvedId = resolveCredentialTypeId(selectedDocs[0], credentialTypes);
      setSelectedCredTypeId(resolvedId);
    } else if (selectedDocs.length === 0) {
      setSelectedCredTypeId(null);
    }
  }, [selectedDocs, credentialTypes]);

  // Helper to get number of copies for a specific document
  const getCopiesForDoc = (docTitle) => {
    if (!docTitle) return 1;
    return docCopies[docTitle] || 1;
  };

  // Helper to update number of copies for a specific document
  const handleUpdateDocCopies = (docTitle, count, rawName = null) => {
    if (!docTitle) return;
    if (count < 1) {
      setDocPendingRemoval({
        rawName: rawName || docTitle,
        title: docTitle,
      });
      return;
    }
    const safeCount = Math.max(1, Math.min(10, count));
    setDocCopies((prev) => ({
      ...prev,
      [docTitle]: safeCount,
    }));
    setCopies(safeCount);
  };

  const handleConfirmRemoveDoc = () => {
    if (!docPendingRemoval) return;
    const { rawName, title } = docPendingRemoval;
    const nextDocs = selectedDocs.filter((d) => d !== rawName && d !== title);
    setSelectedDocs(nextDocs);
    setDocCopies((prev) => {
      const next = { ...prev };
      delete next[rawName];
      delete next[title];
      return next;
    });
    setDocPendingRemoval(null);
    if (nextDocs.length === 0) {
      toast.info('Document removed. Please select a document to request.');
      setCurrentStep(1);
    } else {
      toast.info(`${title} removed from your request.`);
    }
  };

  // Compute dynamic document info, description, and pricing for Review Data
  const currentDocDetails = useMemo(() => {
    if (selectedDocs.length === 0) {
      return {
        title: 'No document selected',
        description: 'Please select document/s in Part 2 below.',
        unitPrice: 0,
        totalPrice: 0,
        totalCopies: 0,
        items: [],
      };
    }

    const items = selectedDocs.map((name) => {
      const info = getDocumentItemInfo(name, credentialTypes);
      const itemCopies = docCopies[info.title] || docCopies[name] || 1;
      const itemTotal = info.unitPrice * itemCopies;
      return {
        ...info,
        rawName: name,
        copies: itemCopies,
        itemTotal,
      };
    });

    const totalUnitPrice = items.reduce((sum, item) => sum + item.unitPrice, 0);
    const totalPrice = items.reduce((sum, item) => sum + item.itemTotal, 0);
    const totalCopies = items.reduce((sum, item) => sum + item.copies, 0);
    const title = items.map((item) => item.title).join(', ');
    const description =
      items.length === 1
        ? items[0].description
        : items.map((item) => `${item.title} (${item.copies} ${item.copies > 1 ? 'copies' : 'copy'} @ ₱${item.unitPrice})`).join(' + ');

    return {
      title,
      description,
      unitPrice: totalUnitPrice,
      totalPrice,
      totalCopies,
      items,
    };
  }, [selectedDocs, credentialTypes, docCopies]);

  // Backward compatibility alias for single doc name
  const selectedDocName = selectedDocs[0] || '';

  // Check if any Certification (general or any sub-option) is selected
  const isCertActive = useMemo(() => {
    return selectedDocs.some((d) => {
      const l = d.toLowerCase();
      return (
        l.includes('cert') ||
        l === 'car' ||
        l.includes('- car') ||
        l.includes('enrolled') ||
        l === 'coe' ||
        l.includes('gpa') ||
        l.includes('unit') ||
        l.includes('endorsement') ||
        l.includes('subject') ||
        l.includes('grade')
      );
    });
  }, [selectedDocs]);

  // Check if specific certification sub-option is selected
  const isCertSubSelected = (certLabel) => {
    const target = certLabel.toLowerCase();
    return selectedDocs.some((d) => {
      const l = d.toLowerCase();
      if (d === `Certification - ${certLabel}` || d === certLabel) return true;
      if (target === 'car' && (l === 'car' || l.includes('- car'))) return true;
      if (target === 'officially enrolled' && (l.includes('enrolled') || l === 'coe')) return true;
      if (target === 'gpa' && l.includes('gpa')) return true;
      if (target === 'earned units' && (l.includes('earned') || l.includes('unit'))) return true;
      if (target === 'endorsement' && l.includes('endorsement')) return true;
      if (target === 'subjects w/ grades' && (l.includes('subject') || l.includes('grade'))) return true;
      return false;
    });
  };

  // Toggle specific certification sub-option (CAR, GPA, etc.)
  const handleToggleCertSub = (certLabel) => {
    const docKey = `Certification - ${certLabel}`;
    setSelectedDocs((prev) => {
      const target = certLabel.toLowerCase();
      const exists = prev.some((d) => {
        const l = d.toLowerCase();
        if (d === docKey || d === certLabel) return true;
        if (target === 'car' && (l === 'car' || l.includes('- car'))) return true;
        if (target === 'officially enrolled' && (l.includes('enrolled') || l === 'coe')) return true;
        if (target === 'gpa' && l.includes('gpa')) return true;
        if (target === 'earned units' && (l.includes('earned') || l.includes('unit'))) return true;
        if (target === 'endorsement' && l.includes('endorsement')) return true;
        if (target === 'subjects w/ grades' && (l.includes('subject') || l.includes('grade'))) return true;
        return false;
      });

      if (exists) {
        return prev.filter((d) => {
          const l = d.toLowerCase();
          if (d === docKey || d === certLabel) return false;
          if (target === 'car' && (l === 'car' || l.includes('- car'))) return false;
          if (target === 'officially enrolled' && (l.includes('enrolled') || l === 'coe')) return false;
          if (target === 'gpa' && l.includes('gpa')) return false;
          if (target === 'earned units' && (l.includes('earned') || l.includes('unit'))) return false;
          if (target === 'endorsement' && l.includes('endorsement')) return false;
          if (target === 'subjects w/ grades' && (l.includes('subject') || l.includes('grade'))) return false;
          return true;
        });
      } else {
        return [...prev, docKey];
      }
    });
  };

  // Toggle parent Certification (P80)
  const handleToggleCertGeneral = () => {
    if (isCertActive) {
      // De-select all certification items
      setSelectedDocs((prev) =>
        prev.filter((d) => {
          const l = d.toLowerCase();
          return !(
            l.includes('cert') ||
            l === 'car' ||
            l.includes('- car') ||
            l.includes('enrolled') ||
            l === 'coe' ||
            l.includes('gpa') ||
            l.includes('unit') ||
            l.includes('endorsement') ||
            l.includes('subject') ||
            l.includes('grade')
          );
        })
      );
    } else {
      // Select parent Certification (P80)
      setSelectedDocs((prev) => [...prev, 'Certification (P80)']);
    }
  };

  // Generic document toggle for non-certification items
  const handleToggleDocument = (docName) => {
    setSelectedDocs((prev) => {
      const exists = prev.includes(docName);
      if (exists) {
        return prev.filter((d) => d !== docName);
      } else {
        return [...prev, docName];
      }
    });
  };

  const handleToggleEvaluation = () => {
    setSelectedDocs((prev) => {
      const exists = prev.some((d) => {
        const l = d.toLowerCase();
        return l === 'evaluation (p50)' || l.includes('evaluation') || l === 'eval';
      });
      if (exists) {
        return prev.filter((d) => {
          const l = d.toLowerCase();
          return !(l === 'evaluation (p50)' || l.includes('evaluation') || l === 'eval');
        });
      }
      return [...prev, 'Evaluation (P50)'];
    });
  };

  const handleToggleHonorableDismissal = () => {
    setSelectedDocs((prev) => {
      const exists = prev.some((d) => {
        const l = d.toLowerCase();
        return l === 'honorable dismissal (p100)' || l.includes('honorable') || l.includes('dismissal') || l === 'hd';
      });
      if (exists) {
        return prev.filter((d) => {
          const l = d.toLowerCase();
          return !(l === 'honorable dismissal (p100)' || l.includes('honorable') || l.includes('dismissal') || l === 'hd');
        });
      }
      return [...prev, 'Honorable Dismissal (P100)'];
    });
  };

  const handleToggleTranscript = () => {
    setSelectedDocs((prev) => {
      const exists = prev.some((d) => {
        const l = d.toLowerCase();
        return l.includes('transcript') || l.includes('tor');
      });
      if (exists) {
        return prev.filter((d) => {
          const l = d.toLowerCase();
          return !(l.includes('transcript') || l.includes('tor'));
        });
      }
      return [...prev, 'Transcript of Records (P125/pg)'];
    });
  };

  const handleToggleAuthentication = () => {
    setSelectedDocs((prev) => {
      const exists = prev.some((d) => {
        const l = d.toLowerCase();
        return l.includes('authentication') || l.includes('auth');
      });
      if (exists) {
        return prev.filter((d) => {
          const l = d.toLowerCase();
          return !(l.includes('authentication') || l.includes('auth'));
        });
      }
      return [...prev, 'Authentication (P5/pg)'];
    });
  };

  // Helper for single selection or external clicks
  const handleDocumentSelect = (docName, typeId = null) => {
    setSelectedDocs((prev) => (prev.includes(docName) ? prev : [...prev, docName]));
    if (typeId) {
      setSelectedCredTypeId(typeId);
    }
  };

  useEffect(() => {
    try {
      if (currentStep === 3) {
        sessionStorage.removeItem(draftKey);
        clearDraftStorage(user?.id || user?.username || 'guest');
      } else {
        const sanitizedPurposes = isAlumnus
          ? selectedPurposes
          : selectedPurposes.filter((p) => !GRADUATE_ONLY_PURPOSES.includes(p));
        sessionStorage.setItem(
          draftKey,
          JSON.stringify({
            currentStep,
            selectedDocs,
            docCopies,
            selectedCredTypeId,
            selectedPurposes: sanitizedPurposes,
            otherPurpose,
            userCategory,
            contactNo,
            birthDate,
            dateOfGraduation: isAlumnus ? dateOfGraduation : '',
            lastSemAttendance,
            alreadyRequested,
            prevDocRequested,
            prevDateRequested,
            isCleared,
          })
        );
      }
    } catch {
      // Ignore storage quota errors
    }
  }, [
    draftKey,
    currentStep,
    selectedDocs,
    docCopies,
    selectedCredTypeId,
    selectedPurposes,
    otherPurpose,
    userCategory,
    isAlumnus,
    GRADUATE_ONLY_PURPOSES,
    contactNo,
    birthDate,
    dateOfGraduation,
    lastSemAttendance,
    alreadyRequested,
    prevDocRequested,
    prevDateRequested,
    isCleared,
    user?.id,
    user?.username,
  ]);

  // Restore uploaded clearance & photo files across page navigation & browser refresh
  useEffect(() => {
    let ignore = false;
    const draftUserId = user?.id || user?.username || 'guest';
    async function restoreDraftFiles() {
      try {
        const clearanceData = await getDraftFile(draftUserId, 'clearance');
        if (!ignore && clearanceData?.fileDataUrl) {
          const reconstructed = dataURLtoFile(clearanceData.fileDataUrl, clearanceData.name || 'clearance');
          if (reconstructed) {
            setClearanceFile(reconstructed);
            setClearancePreview(clearanceData.fileDataUrl);
            setClearanceIsPdf(Boolean(clearanceData.isPdf));
            setIsCleared('yes');
            setClearanceError(false);
          }
        }
        const photoData = await getDraftFile(draftUserId, 'photo');
        if (!ignore && photoData?.fileDataUrl) {
          const reconstructed = dataURLtoFile(photoData.fileDataUrl, photoData.name || 'photo.png');
          if (reconstructed) {
            setPhotoFile(reconstructed);
            setPhotoPreview(photoData.fileDataUrl);
          }
        }
      } catch (err) {
        console.warn('Failed to restore draft files from storage:', err);
      }
    }
    restoreDraftFiles();
    return () => {
      ignore = true;
    };
  }, [user?.id, user?.username]);

  const appliedDocQueryRef = useRef(null);

  // Automatically select document in Part 2 once when navigated from Available Credentials
  useEffect(() => {
    if (!docQuery || appliedDocQueryRef.current === docQuery) {
      return;
    }

    if (docQuery) {
      const lower = docQuery.toLowerCase().trim();
      let matchedDoc = null;
      let matchedTypeId = null;

      if (lower.includes('transcript') || lower === 'tor') {
        matchedDoc = 'Transcript of Records (P125/pg)';
      } else if (lower.includes('honorable') || lower.includes('dismissal') || lower === 'hd') {
        matchedDoc = 'Honorable Dismissal (P100)';
      } else if (lower.includes('authentication') || lower === 'auth') {
        matchedDoc = 'Authentication (P5/pg)';
      } else if (lower.includes('evaluation') || lower === 'eval') {
        matchedDoc = 'Evaluation (P50)';
      } else if (lower.includes('gpa')) {
        matchedDoc = 'Certification - GPA';
      } else if (lower.includes('endorsement')) {
        matchedDoc = 'Certification - Endorsement';
      } else if (lower.includes('enrolled') || lower === 'coe') {
        matchedDoc = 'Certification - Officially enrolled';
      } else if (lower.includes('earned') || lower.includes('unit')) {
        matchedDoc = 'Certification - Earned Units';
      } else if (lower.includes('subject') || lower.includes('grade')) {
        matchedDoc = 'Certification - Subjects w/ grades';
      } else if (lower.includes('car')) {
        matchedDoc = 'Certification - CAR';
      } else if (lower.startsWith('cert')) {
        matchedDoc = 'Certification (P80)';
      } else {
        if (credentialTypes.length === 0) {
          return;
        }
        const dyn = credentialTypes.find(
          (c) => String(c.id) === lower || c.name.toLowerCase().includes(lower) || c.code?.toLowerCase() === lower
        );
        if (dyn) {
          matchedDoc = dyn.name;
          matchedTypeId = dyn.id;
        } else {
          matchedDoc = docQuery;
        }
      }

      if (matchedDoc) {
        appliedDocQueryRef.current = docQuery;
        setSelectedDocs([matchedDoc]);
        setDocCopies({});
        if (matchedTypeId) {
          setSelectedCredTypeId(matchedTypeId);
        }
        setCurrentStep(1);
        setSearchParams({}, { replace: true });

        // Smoothly scroll down to Part 2 so the student sees their chosen document
        const scrollPart2 = () => {
          const part2El = document.getElementById('ustp-part-2-section');
          if (part2El) {
            part2El.scrollIntoView({ behavior: 'smooth', block: 'center' });
            part2El.classList.add('ustp-part2-highlight');
            setTimeout(() => {
              part2El.classList.remove('ustp-part2-highlight');
            }, 1800);
          }
        };

        const t1 = setTimeout(scrollPart2, 150);
        const t2 = setTimeout(scrollPart2, 450);
        return () => {
          clearTimeout(t1);
          clearTimeout(t2);
        };
      }
    }
  }, [docQuery, credentialTypes]);

  // Multiple Purpose Selection Handlers
  const syncPurposeInput = (purposes, otherVal) => {
    const list = purposes.map((p) => {
      if (p === 'Others') {
        const trimmed = (otherVal || '').trim();
        return trimmed ? `Others (${trimmed})` : 'Others';
      }
      return p;
    });
    setPurposeInput(list.length > 0 ? list.join(', ') : '');
  };

  const handleTogglePurpose = (p) => {
    if (!isAlumnus && GRADUATE_ONLY_PURPOSES.includes(p)) {
      toast.warning(`"${p}" is available for alumni and graduates only.`);
      return;
    }
    setSelectedPurposes((prev) => {
      const next = prev.includes(p) ? prev.filter((item) => item !== p) : [...prev, p];
      syncPurposeInput(next, otherPurpose);
      return next;
    });
  };

  const handleOtherPurposeChange = (val) => {
    setOtherPurpose(val);
    setSelectedPurposes((prev) => {
      const next = val.trim() ? (prev.includes('Others') ? prev : [...prev, 'Others']) : prev;
      syncPurposeInput(next, val);
      return next;
    });
  };

  // Auto-strip graduate-only purposes if user is an enrolled student
  useEffect(() => {
    if (!isAlumnus) {
      setSelectedPurposes((prev) => {
        const filtered = prev.filter((p) => !GRADUATE_ONLY_PURPOSES.includes(p));
        if (filtered.length !== prev.length) {
          syncPurposeInput(filtered, otherPurpose);
          return filtered;
        }
        return prev;
      });
    }
  }, [isAlumnus, GRADUATE_ONLY_PURPOSES, otherPurpose]);

  const handlePurposeSelect = (p) => {
    handleTogglePurpose(p);
  };

  // Step 1 -> Step 2
  const handleProceedToReview = (e) => {
    e.preventDefault();

    // Check 1: Must be Cleared ("Yes")
    if (isCleared !== 'yes') {
      setClearanceError(true);
      toast.warning(
        isCleared === 'no'
          ? 'You cannot proceed because you are not cleared. Please avail of the clearance form first.'
          : 'Please confirm that you are cleared and attach your clearance form photo to proceed.'
      );
      const el = document.getElementById('ustp-clearance-section');
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }

    // Check 2: Must attach clearance photo
    if (!clearanceFile && !clearancePreview) {
      setClearanceError(true);
      toast.warning('Please attach your clearance form photo before proceeding to the next step.');
      const el = document.getElementById('ustp-clearance-section');
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }

    const contactErr = getContactNoError(contactNo, { required: true });
    if (contactErr) {
      setContactNoError(contactErr);
      toast.warning(contactErr);
      const el = document.getElementById('ustp-contact-input');
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        el.focus();
      }
      return;
    }

    if (selectedDocs.length === 0) {
      toast.warning('Please check the document/s you need in Part 2 before proceeding.');
      const el = document.getElementById('ustp-part-2-section');
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }

    if (unavailableSelectedDocs.length > 0) {
      toast.error(
        `The following document(s) are currently unavailable: ${unavailableSelectedDocs.join(', ')}. Please uncheck or remove them before proceeding.`
      );
      const el = document.getElementById('ustp-part-2-section');
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }

    if (selectedPurposes.length === 0 && !purposeInput.trim()) {
      toast.warning('Please check the purpose of your request in Part 3 before proceeding.');
      return;
    }

    setClearanceError(false);
    const chosenPurpose =
      purposeInput.trim() ||
      selectedPurposes
        .map((p) => (p === 'Others' ? (otherPurpose.trim() ? `Others (${otherPurpose.trim()})` : 'Others') : p))
        .join(', ') ||
      '';
    setPurposeInput(chosenPurpose);
    setCurrentStep(2);
  };

  // Step 2 -> Step 3 (Submit Request)
  const handleSubmitRequest = async (e) => {
    e.preventDefault();
    if (submitting) return;

    if (selectedDocs.length === 0) {
      toast.warning('Please select at least one document to request.');
      setCurrentStep(1);
      return;
    }

    if (unavailableSelectedDocs.length > 0) {
      toast.error(
        `Cannot submit: The following document(s) are currently unavailable: ${unavailableSelectedDocs.join(', ')}. Please remove them first.`
      );
      setCurrentStep(1);
      return;
    }

    if (currentDocDetails.totalCopies < 1) {
      toast.warning('Document copies must be at least 1.');
      return;
    }

    if (isCleared !== 'yes') {
      toast.warning('You must be cleared to proceed with your credential request.');
      setCurrentStep(1);
      return;
    }

    const contactErr = getContactNoError(contactNo, { required: true });
    if (contactErr) {
      setContactNoError(contactErr);
      toast.error(contactErr);
      const el = document.getElementById('review-contact-input');
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        el.focus();
      }
      return;
    }

    if (!clearanceFile && !clearancePreview) {
      setClearanceError(true);
      toast.error('Please attach your clearance document before submitting your request.');
      const el = document.getElementById('review-clearance-card');
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      return;
    }

    setSubmitting(true);

    try {
      let createdItem = null;
      let backendClearanceId = null;

      // Submit clearance file to backend clearance API if available
      if (clearanceFile) {
        try {
          const clRes = await clearancesApi.submit(clearanceFile);
          if (clRes?.id) backendClearanceId = clRes.id;
        } catch (clErr) {
          console.warn('Backend clearance upload notice (may already be cleared):', clErr);
          try {
            const myClearances = await clearancesApi.list();
            if (Array.isArray(myClearances) && myClearances.length > 0) {
              backendClearanceId = myClearances[0]?.id;
            }
          } catch {}
        }
      } else {
        try {
          const myClearances = await clearancesApi.list();
          if (Array.isArray(myClearances) && myClearances.length > 0) {
            backendClearanceId = myClearances[0]?.id;
          }
        } catch {}
      }

      const primaryDoc = selectedDocs[0] || '';
      const targetCredTypeId = selectedCredTypeId || resolveCredentialTypeId(primaryDoc, credentialTypes);
      const exactDocTitle = currentDocDetails.title || primaryDoc || 'Document Request';
      const effectivePurposes = isAlumnus
        ? selectedPurposes
        : selectedPurposes.filter((p) => !GRADUATE_ONLY_PURPOSES.includes(p));
      const cleanPurpose = purposeInput || effectivePurposes.join(', ') || 'Official Academic Credential Request';
      const totalCopiesToSubmit = Math.max(1, Number(currentDocDetails.totalCopies) || 1);
      const structuredItems = (currentDocDetails.items || []).map((it) => {
        const matchedType = credentialTypes.find(
          (t) =>
            String(t.id) === String(it.typeId) ||
            (t.name && it.title && t.name.toLowerCase() === it.title.toLowerCase())
        );
        return {
          credential_type_id: matchedType?.id ?? it.typeId ?? targetCredTypeId,
          code: matchedType?.code || it.docCode || '',
          name: it.title,
          copies: Math.max(1, Number(it.copies) || 1),
          unit_price: Number(it.unitPrice || 0).toFixed(2),
        };
      });
      const totalAmountToSubmit = Number(
        structuredItems.reduce(
          (sum, it) => sum + parseFloat(it.unit_price) * it.copies,
          0
        ) || currentDocDetails.totalPrice || 0
      ).toFixed(2);
      const copiesTag =
        structuredItems.length > 1
          ? `[Copies: ${totalCopiesToSubmit} | ${structuredItems.map((it) => `${it.name}: ${it.copies}`).join(', ')}]`
          : `[Copies: ${totalCopiesToSubmit}]`;
      const gradTag = isAlumnus && dateOfGraduation ? ` [Graduation: ${dateOfGraduation}]` : '';
      const formattedRemarks = `[${exactDocTitle}] ${cleanPurpose} ${copiesTag}${gradTag}`.trim();
      const docCode = resolveDocCodes(selectedDocs, credentialTypes);

      // Submit directly to backend API so it persists in the database for Admin and Staff.
      // For single-document requests, let Django CredentialRequest.save() read CredentialType.doc_code directly from DB;
      // only pass custom_doc_code when combining multiple documents.
      if (targetCredTypeId) {
        try {
          const createPayload = {
            credential_type: targetCredTypeId,
            copies: totalCopiesToSubmit,
            document_items: structuredItems,
            total_amount: totalAmountToSubmit,
            remarks: formattedRemarks,
            ...(isAlumnus && dateOfGraduation ? { date_of_graduation: dateOfGraduation } : {}),
          };
          if (selectedDocs.length > 1 && docCode) {
            createPayload.custom_doc_code = docCode;
          }
          createdItem = await requestsApi.create(createPayload);
        } catch (apiErr) {
          console.warn('Backend create request returned validation response:', apiErr);
          if (apiErr.response) {
            const errorMsg = extractApiErrorMessage(apiErr, 'Failed to submit request to server.');
            toast.error(errorMsg);
            setSubmitting(false);
            return;
          }
        }
      }

      // Resolve tracking number: Prefer official backend tracking ID, fallback to structured formula
      let trackingCode = createdItem?.tracking_number;
      if (!trackingCode) {
        const existingStored = getStoredRequests();
        const userSeq = existingStored.filter((r) => r.student_id === studentId || r.user === (user?.userId || user?.id)).length + 1;
        trackingCode = generateTrackingNumberFallback({
          course: user?.course_code || course || 'IT',
          studentId: studentId || user?.username || 'STUDENT',
          docCode: docCode || '1',
          sequence: userSeq,
        });
      }
      setGeneratedTrackingId(trackingCode);

      // Build comprehensive request record that is immediately accessible to Admin, Staff, and Student
      const totalCopiesCount = currentDocDetails.totalCopies || 1;
      const copiesSummary = currentDocDetails.items.length > 1
        ? `${totalCopiesCount} copies (${currentDocDetails.items.map((it) => `${it.title}: ${it.copies}`).join(', ')})`
        : `${totalCopiesCount} ${totalCopiesCount > 1 ? 'copies' : 'copy'}`;

      const requestRecord = {
        id: createdItem?.id || trackingCode,
        rawId: createdItem?.id || trackingCode,
        tracking_number: trackingCode,
        trackingId: trackingCode,
        user: user?.userId || user?.id || null,
        student_name: fullName,
        student_id: studentId,
        course: course,
        email: email,
        credential_type: targetCredTypeId,
        credential_type_details: {
          name: exactDocTitle,
          price: currentDocDetails.unitPrice,
        },
        document_type: exactDocTitle,
        documents: currentDocDetails.items.map((it) => it.title),
        doc_details: currentDocDetails.items.map((it) => ({
          title: it.title,
          copies: it.copies,
          unitPrice: it.unitPrice,
          total: it.itemTotal,
        })),
        copies: copiesSummary,
        total_copies: totalCopiesCount,
        amount: `P${currentDocDetails.totalPrice}`,
        price: currentDocDetails.totalPrice,
        status: 'Pending',
        rawStatus: 'PENDING',
        batch_status: 'Pending',
        assigned_staff: '',
        purpose: cleanPurpose,
        remarks: formattedRemarks,
        created_at: new Date().toISOString(),
        request_date: new Date().toISOString().split('T')[0],
        date_of_graduation: isAlumnus ? dateOfGraduation : null,
        release_date: null,
        clearance_preview: clearancePreview || null,
        clearance_id: backendClearanceId || null,
        clearance_is_pdf: clearanceIsPdf || false,
        photo_preview: photoPreview || null,
        clearance_file_name: clearanceFile?.name || null,
        photo_file_name: photoFile?.name || null,
      };

      saveStoredRequest(requestRecord);

      if (clearancePreview) {
        const clMeta = {
          isPdf: clearanceIsPdf,
          fileName: clearanceFile?.name || (clearanceIsPdf ? 'Student_Clearance.pdf' : 'Student_Clearance.jpg'),
        };
        saveClearanceAttachment(trackingCode, clearancePreview, clMeta);
      }

      toast.success('Your credential request was successfully submitted!');
      try {
        sessionStorage.removeItem(draftKey);
        await clearDraftStorage(user?.id || user?.username || 'guest');
      } catch (storageErr) {
        console.warn('Could not clear draft storage:', storageErr);
      }

      // Reset all request-specific fields so creating another request starts with a fresh form
      setSelectedDocs([]);
      setDocCopies({});
      setSelectedCredTypeId(null);
      setCopies(1);
      setSelectedPurposes([]);
      setOtherPurpose('');
      setPurposeInput('');
      setPhotoFile(null);
      setPhotoPreview(null);
      setClearanceFile(null);
      setClearancePreview(null);
      setClearanceIsPdf(false);
      setClearanceError(false);
      setIsCleared('no');
      setDateOfGraduation('');
      setLastSemAttendance('');
      setAlreadyRequested('no');
      setPrevDocRequested('');
      setPrevDateRequested('');

      setCurrentStep(3);
    } catch (err) {
      console.error('Request submission failed:', err);
      toast.error('Failed to submit request. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="student-page-wrapper">
      <div className="student-page-container">
        <div className="student-step-nav">
          <div className="student-step-labels">
            <span className={`student-step-label ${currentStep >= 1 ? 'active-step' : ''}`}>
              Select Document
            </span>
            <span className={`student-step-label ${currentStep >= 2 ? 'active-step' : ''}`}>
              Review Data
            </span>
            <span className={`student-step-label ${currentStep >= 3 ? 'active-step' : ''}`}>
              Complete
            </span>
          </div>

          <div className="student-step-track">
            <div className={`student-step-fill step-${currentStep}`} />
          </div>
        </div>

        {/* STEP 1: Official USTP REQUEST FOR CREDENTIAL/S FORM (Image 1) */}
        {currentStep === 1 && (
          <div className="ustp-form-sheet">
            {/* Header with USTP Logo against Light Background & Campus Subtitle */}
            <div className="ustp-form-header">
              <div className="ustp-logo-wrap">
                <img
                  src={ustpLogo}
                  alt="USTP Logo against Light Background"
                  className="ustp-logo-img"
                />
              </div>
              <div className="ustp-header-text">
                <h1 className="ustp-univ-title">
                  UNIVERSITY OF SCIENCE AND TECHNOLOGY
                  <br className="ustp-univ-br" /> OF SOUTHERN PHILIPPINES
                </h1>
                <p className="ustp-univ-campuses">
                  Alubijid | Cagayan de Oro | Claveria | Jasaan | Oroquieta | Panaon
                </p>
              </div>
            </div>

            <h2 className="ustp-form-title">
              REQUEST FOR CREDENTIAL/S FORM
            </h2>

            {/* Outlined Form Container */}
            <form onSubmit={handleProceedToReview} className="ustp-outer-box">
              {/* Row 1: Signature over Printed Name, Course, Date of Request */}
              <div className="ustp-form-row-3">
                <div className="ustp-field-wrap">
                  <label className="ustp-field-label">Signature over Printed Name:</label>
                  <input
                    type="text"
                    value={fullName}
                    disabled={true}
                    readOnly={true}
                    tabIndex={-1}
                    aria-disabled="true"
                    onChange={() => {}}
                    className="ustp-underline-field ustp-flex-1 pointer-events-none select-none bg-slate-100 cursor-not-allowed text-slate-600 rounded px-2 py-0.5"
                  />
                </div>
                <div className="ustp-field-wrap">
                  <label className="ustp-field-label">Course:</label>
                  <input
                    type="text"
                    value={course}
                    disabled={true}
                    readOnly={true}
                    tabIndex={-1}
                    aria-disabled="true"
                    onChange={() => {}}
                    className="ustp-underline-field ustp-flex-1 pointer-events-none select-none bg-slate-100 cursor-not-allowed text-slate-600 rounded px-2 py-0.5"
                  />
                </div>
                <div className="ustp-field-wrap">
                  <label className="ustp-field-label">Date of Request:</label>
                  <input
                    type="date"
                    value={dateOfRequest}
                    disabled={true}
                    readOnly={true}
                    tabIndex={-1}
                    aria-disabled="true"
                    onChange={() => {}}
                    className="ustp-underline-field ustp-flex-1 pointer-events-none select-none bg-slate-100 cursor-not-allowed text-slate-600 rounded px-2 py-0.5"
                  />
                </div>
              </div>

              {/* Row 2: Birth date & Category checkboxes */}
              <div className="ustp-form-row-2-items">
                <div className="ustp-field-wrap">
                  <label className="ustp-field-label">Birth date:</label>
                  <input
                    type="date"
                    value={birthDate}
                    disabled={true}
                    readOnly={true}
                    tabIndex={-1}
                    aria-disabled="true"
                    onChange={() => {}}
                    className="ustp-underline-field ustp-flex-1 pointer-events-none select-none bg-slate-100 cursor-not-allowed text-slate-600 rounded px-2 py-0.5"
                  />
                </div>
                <div className="ustp-category-radios">
                  <label
                    className={`ustp-checkbox-row ${
                      isAlumnusAccount ? 'pointer-events-none opacity-60 cursor-not-allowed' : ''
                    }`}
                  >
                    <input
                      type="radio"
                      name="userCategory"
                      value="student"
                      checked={userCategory === 'student'}
                      disabled={isAlumnusAccount}
                      aria-disabled={isAlumnusAccount ? 'true' : undefined}
                      tabIndex={isAlumnusAccount ? -1 : undefined}
                      onChange={() => {
                        if (!isAlumnusAccount) setUserCategory('student');
                      }}
                      className="ustp-checkbox-input"
                    />
                    <span className="ustp-category-text">Student (Undergraduate/Graduate)</span>
                  </label>
                  <label
                    className={`ustp-checkbox-row ${
                      !isAlumnusAccount ? 'pointer-events-none opacity-60 cursor-not-allowed' : ''
                    }`}
                  >
                    <input
                      type="radio"
                      name="userCategory"
                      value="alumnus"
                      checked={userCategory === 'alumnus'}
                      disabled={!isAlumnusAccount}
                      aria-disabled={!isAlumnusAccount ? 'true' : undefined}
                      tabIndex={!isAlumnusAccount ? -1 : undefined}
                      onChange={() => {
                        if (isAlumnusAccount) setUserCategory('alumnus');
                      }}
                      className="ustp-checkbox-input"
                    />
                    <span className="ustp-category-text">Alumnus (High School/Undergrad/Graduate)</span>
                  </label>
                </div>
              </div>

              <div className="ustp-dashed-divider" />

              {/* Part 1 */}
              <div className="ustp-section-box">
                <div className="ustp-part-header">
                  <span className="ustp-section-title">Part 1: Please complete entries below.</span>
                  <div className="ustp-contact-wrap">
                    <span className="ustp-contact-label">CONTACT NO.:</span>
                    <div className="flex flex-col">
                      <input
                        id="ustp-contact-input"
                        type="text"
                        inputMode="numeric"
                        value={contactNo}
                        disabled={true}
                        readOnly={true}
                        tabIndex={-1}
                        aria-disabled="true"
                        onChange={() => {}}
                        className="ustp-underline-field ustp-contact-input pointer-events-none select-none bg-slate-100 cursor-not-allowed text-slate-600 rounded px-2 py-0.5"
                      />
                    </div>
                  </div>
                </div>

                <div className="ustp-part1-entries">
                  <div className="ustp-part1-row">
                    <span className="ustp-part1-text">If a graduate, state the <strong>Date of Graduation</strong>:</span>
                    <input
                      type="text"
                      placeholder={isAlumnus ? "e.g. June 2025" : "N/A (Enrolled Student)"}
                      value={isAlumnus ? dateOfGraduation : ''}
                      disabled={!isAlumnus}
                      readOnly={!isAlumnus}
                      tabIndex={!isAlumnus ? -1 : undefined}
                      aria-disabled={!isAlumnus ? 'true' : undefined}
                      onChange={(e) => {
                        if (!isAlumnus) return;
                        setDateOfGraduation(e.target.value);
                      }}
                      className={`ustp-underline-field ustp-flex-1 ${
                        !isAlumnus
                          ? 'opacity-60 cursor-not-allowed bg-gray-100 pointer-events-none'
                          : ''
                      }`}
                    />
                  </div>
                  <div className="ustp-part1-row">
                    <span className="ustp-part1-text">If not, state the <strong>Last Semester &amp; SY of Attendance in USTP</strong>:</span>
                    <input
                      type="text"
                      value={lastSemAttendance}
                      onChange={(e) => setLastSemAttendance(e.target.value)}
                      className="ustp-underline-field ustp-flex-1"
                    />
                  </div>
                </div>

                <div className="ustp-part1-prev-wrap">
                  <span className="ustp-part1-text">Already requested credential/s (as stated below) before:</span>
                  <label className="ustp-checkbox-row">
                    <input
                      type="radio"
                      name="alreadyRequested"
                      checked={alreadyRequested === 'yes'}
                      onChange={() => setAlreadyRequested('yes')}
                      className="ustp-checkbox-input"
                    />
                    <span>YES</span>
                  </label>
                  <label className="ustp-checkbox-row">
                    <input
                      type="radio"
                      name="alreadyRequested"
                      checked={alreadyRequested === 'no'}
                      onChange={() => setAlreadyRequested('no')}
                      className="ustp-checkbox-input"
                    />
                    <span>NO</span>
                  </label>
                </div>

                {alreadyRequested === 'yes' && (
                  <div className="ustp-part1-prev-details">
                    <div className="ustp-prev-item">
                      <span>If yes, specify document:</span>
                      <input
                        type="text"
                        value={prevDocRequested}
                        onChange={(e) => setPrevDocRequested(e.target.value)}
                        className="ustp-underline-field ustp-flex-1"
                      />
                    </div>
                    <div className="ustp-prev-item">
                      <span>Date requested:</span>
                      <input
                        type="text"
                        value={prevDateRequested}
                        onChange={(e) => setPrevDateRequested(e.target.value)}
                        className="ustp-underline-field ustp-flex-1"
                      />
                    </div>
                  </div>
                )}

                <div
                  id="ustp-clearance-section"
                  className={`ustp-clearance-section ${clearanceError ? 'has-error' : ''}`}
                >
                  <div className="ustp-clearance-header">
                    <span className="ustp-clearance-heading">Cleared?</span>
                    <span className="ustp-req-star">*</span>
                  </div>

                  <div className="ustp-clearance-radios">
                    <label className="ustp-checkbox-row">
                      <input
                        type="radio"
                        name="isCleared"
                        checked={isCleared === 'yes'}
                        onChange={() => {
                          setIsCleared('yes');
                          setClearanceError(false);
                        }}
                        className="ustp-checkbox-input"
                      />
                      <span>Yes. (If yes, attach clearance here.)</span>
                    </label>
                    <label className="ustp-checkbox-row">
                      <input
                        type="radio"
                        name="isCleared"
                        checked={isCleared === 'no'}
                        onChange={() => {
                          setIsCleared('no');
                          setClearanceFile(null);
                          setClearancePreview(null);
                          setClearanceIsPdf(false);
                        }}
                        className="ustp-checkbox-input"
                      />
                      <span>No. (If not, avail of the clearance form before you proceed with your request.)</span>
                    </label>
                  </div>

                  {isCleared === 'no' && (
                    <div className="ustp-alert-banner danger">
                      <span>⚠️ Cannot proceed: You must avail of the clearance form and obtain clearance first.</span>
                    </div>
                  )}

                  {clearanceError && isCleared === 'yes' && !clearanceFile && !clearancePreview && (
                    <div className="ustp-alert-banner warning">
                      <span>⚠️ Clearance document is required. Please click "Attach clearance here" below.</span>
                    </div>
                  )}

                  {/* "Attach clearance here" on the Cleared? question */}
                  {isCleared === 'yes' && (
                    <div className="ustp-clearance-attachment-box">
                      {clearanceFile || clearancePreview ? (
                        <div className="ustp-attached-card">
                          {/* Top: Attached Photo / Document Preview */}
                          <div className="ustp-attached-media">
                            {clearanceIsPdf || clearanceFile?.name?.toLowerCase().endsWith('.pdf') ? (
                              <button
                                type="button"
                                onClick={handleOpenClearancePreview}
                                className="ustp-pdf-badge bg-transparent border-0 cursor-pointer p-0"
                                title="Click to preview PDF document"
                              >
                                <span className="ustp-pdf-icon">📄</span>
                                <span>PDF</span>
                              </button>
                            ) : clearancePreview ? (
                              <img
                                src={clearancePreview}
                                alt="Clearance Preview"
                                className="ustp-img-preview cursor-pointer hover:opacity-90 active:scale-95 transition"
                                onClick={handleOpenClearancePreview}
                                title="Click to preview clearance document"
                              />
                            ) : (
                              <div className="ustp-pdf-badge">
                                <span>📄</span>
                              </div>
                            )}
                            <div className="ustp-attached-text">
                              <span className="ustp-attached-filename">
                                {clearanceFile?.name || 'Clearance Document'}
                              </span>
                              <span className="ustp-attached-status">
                                <span>✓ Attached Photo / Document</span>
                                {clearancePreview && (
                                  <button
                                    type="button"
                                    onClick={handleOpenClearancePreview}
                                    className="ustp-preview-link bg-transparent border-0 cursor-pointer p-0 text-indigo-600 hover:text-indigo-800 font-semibold underline text-xs ml-1"
                                    title="Open document preview"
                                  >
                                    (Preview)
                                  </button>
                                )}
                              </span>
                            </div>
                          </div>

                          {/* Action Buttons Row */}
                          <div className="ustp-attached-actions">
                            <label className="ustp-btn-change">
                              <span>Change Photo / File</span>
                              <input
                                type="file"
                                accept="application/pdf,image/png,image/jpeg,image/jpg"
                                onChange={handleClearanceUpload}
                                className="ustp-file-input-hidden"
                              />
                            </label>
                            <button
                              type="button"
                              onClick={handleRemoveClearance}
                              className="ustp-btn-remove"
                              title="Remove clearance document"
                            >
                              Remove
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="ustp-upload-trigger-wrap">
                          <label className="ustp-attach-clearance-btn">
                            <svg className="ustp-attach-icon" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M15.172 7l-6.586 6.586a2 2 0 102.828 2.828l6.414-6.586a4 4 0 00-5.656-5.656l-6.415 6.585a6 6 0 108.486 8.486L20.5 13" />
                            </svg>
                            <span>Attach clearance here</span>
                            <input
                              type="file"
                              accept="application/pdf,image/png,image/jpeg,image/jpg"
                              onChange={handleClearanceUpload}
                              className="ustp-file-input-hidden"
                            />
                          </label>
                          <span className={`ustp-attach-hint ${clearanceError ? 'error' : ''}`}>
                            * Attach clearance PDF or image here (Required)
                          </span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Part 2: Please check the document/s you need */}
              <div id="ustp-part-2-section" className="ustp-part2-box">
                <span className="ustp-section-title">Part 2: Please check the document/s you need.</span>
                <div className="ustp-part2-grid">
                  {/* Column 1 */}
                  <div className="ustp-doc-col">
                    {/* Evaluation */}
                    {(() => {
                      const isSelected = selectedDocs.some(
                        (d) => d === 'Evaluation (P50)' || d.toLowerCase().includes('evaluation') || d.toLowerCase() === 'eval'
                      );
                      const isActive = isCredentialActive('Evaluation');
                      return (
                        <label className={`ustp-doc-label ${isSelected ? 'selected' : ''} ${!isActive ? 'opacity-60 cursor-not-allowed bg-slate-50' : ''}`}>
                          <input
                            type="checkbox"
                            checked={isSelected}
                            disabled={!isActive}
                            readOnly={!isActive}
                            tabIndex={!isActive ? -1 : undefined}
                            aria-disabled={!isActive ? 'true' : undefined}
                            onChange={() => {
                              if (!isActive) return;
                              handleToggleEvaluation();
                            }}
                            className="ustp-checkbox-input"
                          />
                          <span className="flex items-center gap-1.5 flex-wrap">
                            <span>Evaluation (P{getLiveCredentialPrice('EVAL', 50)})</span>
                            {!isActive && (
                              <span className="px-1.5 py-0.5 text-[10px] font-bold uppercase rounded bg-rose-100 text-rose-700 border border-rose-200">
                                Unavailable
                              </span>
                            )}
                          </span>
                        </label>
                      );
                    })()}

                    {/* Honorable Dismissal */}
                    {(() => {
                      const isSelected = selectedDocs.some(
                        (d) => d === 'Honorable Dismissal (P100)' || d.toLowerCase().includes('honorable') || d.toLowerCase().includes('dismissal') || d.toLowerCase() === 'hd'
                      );
                      const isActive = isCredentialActive('Honorable Dismissal');
                      return (
                        <label className={`ustp-doc-label ${isSelected ? 'selected' : ''} ${!isActive ? 'opacity-60 cursor-not-allowed bg-slate-50' : ''}`}>
                          <input
                            type="checkbox"
                            checked={isSelected}
                            disabled={!isActive}
                            readOnly={!isActive}
                            tabIndex={!isActive ? -1 : undefined}
                            aria-disabled={!isActive ? 'true' : undefined}
                            onChange={() => {
                              if (!isActive) return;
                              handleToggleHonorableDismissal();
                            }}
                            className="ustp-checkbox-input"
                          />
                          <span className="flex items-center gap-1.5 flex-wrap">
                            <span>Honorable Dismissal (P{getLiveCredentialPrice('HD', 100)})</span>
                            {!isActive && (
                              <span className="px-1.5 py-0.5 text-[10px] font-bold uppercase rounded bg-rose-100 text-rose-700 border border-rose-200">
                                Unavailable
                              </span>
                            )}
                          </span>
                        </label>
                      );
                    })()}

                    {/* Transcript of Records */}
                    {(() => {
                      const isSelected = selectedDocs.some(
                        (d) => d.toLowerCase().includes('transcript') || d.toLowerCase().includes('tor')
                      );
                      const isActive = isCredentialActive('Transcript of Records');
                      return (
                        <label className={`ustp-doc-label ${isSelected ? 'selected' : ''} ${!isActive ? 'opacity-60 cursor-not-allowed bg-slate-50' : ''}`}>
                          <input
                            type="checkbox"
                            checked={isSelected}
                            disabled={!isActive}
                            readOnly={!isActive}
                            tabIndex={!isActive ? -1 : undefined}
                            aria-disabled={!isActive ? 'true' : undefined}
                            onChange={() => {
                              if (!isActive) return;
                              handleToggleTranscript();
                            }}
                            className="ustp-checkbox-input"
                          />
                          <span className="flex items-center gap-1.5 flex-wrap">
                            <span>Transcript of Records (P{getLiveCredentialPrice('TOR', 125)}/pg)</span>
                            {!isActive && (
                              <span className="px-1.5 py-0.5 text-[10px] font-bold uppercase rounded bg-rose-100 text-rose-700 border border-rose-200">
                                Unavailable
                              </span>
                            )}
                          </span>
                        </label>
                      );
                    })()}

                    {/* Authentication */}
                    {(() => {
                      const isSelected = selectedDocs.some(
                        (d) => d.toLowerCase().includes('authentication') || d.toLowerCase().includes('auth')
                      );
                      const isActive = isCredentialActive('Authentication');
                      return (
                        <label className={`ustp-doc-label ${isSelected ? 'selected' : ''} ${!isActive ? 'opacity-60 cursor-not-allowed bg-slate-50' : ''}`}>
                          <input
                            type="checkbox"
                            checked={isSelected}
                            disabled={!isActive}
                            readOnly={!isActive}
                            tabIndex={!isActive ? -1 : undefined}
                            aria-disabled={!isActive ? 'true' : undefined}
                            onChange={() => {
                              if (!isActive) return;
                              handleToggleAuthentication();
                            }}
                            className="ustp-checkbox-input"
                          />
                          <span className="flex items-center gap-1.5 flex-wrap">
                            <span>Authentication (P{getLiveCredentialPrice('AUTH', 5)}/pg)</span>
                            {!isActive && (
                              <span className="px-1.5 py-0.5 text-[10px] font-bold uppercase rounded bg-rose-100 text-rose-700 border border-rose-200">
                                Unavailable
                              </span>
                            )}
                          </span>
                        </label>
                      );
                    })()}

                    {/* Extra Dynamic Credentials from Database */}
                    {credentialTypes
                      .filter((ctype) => {
                        const n = (ctype.name || '').toLowerCase();
                        const c = (ctype.code || '').toLowerCase();
                        return (
                          !n.includes('transcript') &&
                          !n.includes('tor') &&
                          !n.includes('honorable') &&
                          !n.includes('dismissal') &&
                          !n.includes('evaluation') &&
                          !n.includes('authentication') &&
                          !n.includes('certification') &&
                          !n.includes('car') &&
                          !n.includes('enrolled') &&
                          !n.includes('gpa') &&
                          !n.includes('earned unit') &&
                          !n.includes('endorsement') &&
                          !n.includes('subjects w/ grades') &&
                          c !== 'tor' &&
                          c !== 'hd' &&
                          c !== 'eval' &&
                          c !== 'auth' &&
                          c !== 'cert' &&
                          c !== 'car' &&
                          c !== 'coe' &&
                          c !== 'gpa' &&
                          c !== 'units' &&
                          c !== 'endorse' &&
                          c !== 'grades' &&
                          ctype.is_active !== false
                        );
                      })
                      .map((ctype) => {
                        const isSelected = selectedDocs.some(
                          (d) => d === ctype.name || d.toLowerCase() === ctype.name.toLowerCase()
                        );
                        const isActive = ctype.is_active !== false;
                        return (
                          <label
                            key={ctype.id}
                            className={`ustp-doc-label ${isSelected ? 'selected' : ''} ${!isActive ? 'opacity-60 cursor-not-allowed bg-slate-50' : ''}`}
                          >
                            <input
                              type="checkbox"
                              checked={isSelected}
                              disabled={!isActive}
                              readOnly={!isActive}
                              tabIndex={!isActive ? -1 : undefined}
                              aria-disabled={!isActive ? 'true' : undefined}
                              onChange={() => {
                                if (!isActive) return;
                                handleToggleDocument(ctype.name);
                              }}
                              className="ustp-checkbox-input"
                            />
                            <span className="ustp-dynamic-cred-name flex items-center gap-1.5 flex-wrap font-normal text-slate-700">
                              <span className="font-normal text-slate-700">{ctype.name} (P{parseFloat(ctype.price).toFixed(0)})</span>
                              {!isActive && (
                                <span className="px-1.5 py-0.5 text-[10px] font-bold uppercase rounded bg-rose-100 text-rose-700 border border-rose-200">
                                  Unavailable
                                </span>
                              )}
                            </span>
                          </label>
                        );
                      })}
                  </div>

                  {/* Column 2: Certification and Sub-items */}
                  <div className="ustp-doc-col">
                    {/* General Certification - Header without box */}
                    <div className="ustp-doc-label cursor-default select-none pointer-events-none pl-0">
                      <span className="font-bold text-slate-800">Certification (P{getLiveCredentialPrice('CAR', 80)})</span>
                    </div>

                    {/* Specific Certification Sub-options */}
                    <div className="ustp-cert-subgrid">
                      {[
                        { label: 'CAR', key: 'CAR' },
                        { label: 'Officially enrolled', key: 'Officially enrolled' },
                        { label: 'GPA', key: 'GPA' },
                        { label: 'Earned Units', key: 'Earned Units' },
                        { label: 'Endorsement', key: 'Endorsement' },
                        { label: 'Subjects w/ grades', key: 'Subjects w/ grades' },
                      ].map((cert) => {
                        const isSubSelected = isCertSubSelected(cert.label);
                        const isActive = isCredentialActive(cert.label);

                        return (
                          <label
                            key={cert.key}
                            className={`ustp-cert-subitem ${isSubSelected ? 'selected' : ''} ${!isActive ? 'opacity-60 cursor-not-allowed bg-slate-50' : ''}`}
                          >
                            <input
                              type="checkbox"
                              checked={isSubSelected}
                              disabled={!isActive}
                              readOnly={!isActive}
                              tabIndex={!isActive ? -1 : undefined}
                              aria-disabled={!isActive ? 'true' : undefined}
                              onChange={() => {
                                if (!isActive) return;
                                handleToggleCertSub(cert.label);
                              }}
                              className="ustp-checkbox-input"
                            />
                            <span className="flex items-center gap-1 flex-wrap">
                              <span>{cert.label}</span>
                              {!isActive && (
                                <span className="px-1 py-0.2 text-[9px] font-bold uppercase rounded bg-rose-100 text-rose-700 border border-rose-200">
                                  Unavailable
                                </span>
                              )}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Real-time warning banner when any selected document is or becomes unavailable */}
                {unavailableSelectedDocs.length > 0 && (
                  <div className="mt-4 p-4 bg-amber-50 border border-amber-300 rounded-xl text-amber-900 flex items-start gap-3 animate-fadeIn">
                    <svg className="w-5 h-5 text-amber-600 mt-0.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                    </svg>
                    <div className="flex-1 text-sm">
                      <span className="font-bold text-amber-950">Unavailable Credential Warning:</span>
                      <p className="mt-0.5 text-xs text-amber-800">
                        The following selected document(s) are currently deactivated or unavailable:
                      </p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {unavailableSelectedDocs.map((docName) => (
                          <span key={docName} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-rose-100 text-rose-800 border border-rose-200">
                            <span>{docName}</span>
                            <button
                              type="button"
                              onClick={() => handleRemoveDocument(docName)}
                              className="text-rose-600 hover:text-rose-900 font-bold ml-1 cursor-pointer text-sm"
                              title={`Remove ${docName}`}
                            >
                              &times;
                            </button>
                          </span>
                        ))}
                      </div>
                      <p className="mt-2 text-xs font-medium text-rose-700">
                        Please remove or uncheck unavailable document(s) before proceeding to the next step.
                      </p>
                    </div>
                  </div>
                )}
              </div>

              {/* Part 3: Purpose of Request */}
              <div className="ustp-section-box">
                <span className="ustp-section-title">Part 3: Please check the purpose of your request.</span>
                
                {/* 2-Column layout matching the original form */}
                <div className="ustp-purpose-grid">
                  {/* Left Column */}
                  <div className="ustp-purpose-col">
                    {['For Evaluation', 'For Scholarship', 'For Passport', 'For Board Exam'].map((p) => {
                      const isLocked = !isAlumnus && GRADUATE_ONLY_PURPOSES.includes(p);
                      return (
                        <label
                          key={p}
                          className={`ustp-checkbox-row ${isLocked ? 'opacity-50 cursor-not-allowed' : ''}`}
                          title={isLocked ? 'Available for Alumni/Graduates only' : undefined}
                        >
                          <input
                            type="checkbox"
                            checked={!isLocked && selectedPurposes.includes(p)}
                            disabled={isLocked}
                            aria-disabled={isLocked ? 'true' : undefined}
                            tabIndex={isLocked ? -1 : undefined}
                            onChange={() => handleTogglePurpose(p)}
                            className={`ustp-checkbox-input ${isLocked ? 'cursor-not-allowed pointer-events-none' : ''}`}
                          />
                          <span className="flex items-center gap-1.5 flex-wrap">
                            <span>{p}</span>
                            {isLocked && (
                              <span className="text-[10px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 rounded px-1.5 py-0.5 whitespace-nowrap">
                                Alumni only
                              </span>
                            )}
                          </span>
                        </label>
                      );
                    })}
                  </div>

                  {/* Right Column */}
                  <div className="ustp-purpose-col">
                    {['For Employment', 'For Personal File', 'For Advanced Studies', 'For Ranking'].map((p) => {
                      const isLocked = !isAlumnus && GRADUATE_ONLY_PURPOSES.includes(p);
                      return (
                        <label
                          key={p}
                          className={`ustp-checkbox-row ${isLocked ? 'opacity-50 cursor-not-allowed' : ''}`}
                          title={isLocked ? 'Available for Alumni/Graduates only' : undefined}
                        >
                          <input
                            type="checkbox"
                            checked={!isLocked && selectedPurposes.includes(p)}
                            disabled={isLocked}
                            aria-disabled={isLocked ? 'true' : undefined}
                            tabIndex={isLocked ? -1 : undefined}
                            onChange={() => handleTogglePurpose(p)}
                            className={`ustp-checkbox-input ${isLocked ? 'cursor-not-allowed pointer-events-none' : ''}`}
                          />
                          <span className="flex items-center gap-1.5 flex-wrap">
                            <span>{p}</span>
                            {isLocked && (
                              <span className="text-[10px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 rounded px-1.5 py-0.5 whitespace-nowrap">
                                Alumni only
                              </span>
                            )}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>

                {/* Others (Specify) */}
                <div className="ustp-purpose-other-row">
                  <label className="ustp-checkbox-row">
                    <input
                      type="checkbox"
                      checked={selectedPurposes.includes('Others')}
                      onChange={() => handleTogglePurpose('Others')}
                      className="ustp-checkbox-input"
                    />
                    <span>Others (Specify):</span>
                  </label>
                  <input
                    type="text"
                    value={otherPurpose}
                    onChange={(e) => handleOtherPurposeChange(e.target.value)}
                    placeholder="Specify other purpose..."
                    className="ustp-underline-field ustp-flex-1"
                  />
                </div>

                {/* Note */}
                <p className="ustp-purpose-note">
                  <strong>Note:</strong> For board exam requests, please attach a passport sized picture (person in photo wears a blouse with collar/collared polo; with name tag and photo must be in white background)
                </p>

                {/* Photo Upload Section */}
                <div className="ustp-upload-section">
                  {photoFile ? (
                    <div className="ustp-photo-attached-card">
                      <div className="ustp-attached-media">
                        {photoPreview && (
                          <img
                            src={photoPreview}
                            alt="Uploaded Preview"
                            className="ustp-img-preview cursor-pointer hover:opacity-90 active:scale-95 transition"
                            onClick={handleOpenPhotoPreview}
                            title="Click to preview passport photo"
                          />
                        )}
                        <div className="ustp-attached-text">
                          <span className="ustp-attached-filename">
                            {photoFile.name}
                          </span>
                          <span className="ustp-attached-status">
                            <span>✓ Attached 2x2 / Passport Photo</span>
                            {photoPreview && (
                              <button
                                type="button"
                                onClick={handleOpenPhotoPreview}
                                className="ustp-preview-link bg-transparent border-0 cursor-pointer p-0 text-indigo-600 hover:text-indigo-800 font-semibold underline text-xs ml-1"
                                title="Open photo preview"
                              >
                                (Preview)
                              </button>
                            )}
                          </span>
                        </div>
                      </div>

                      <div className="ustp-attached-actions">
                        <label
                          className={`ustp-btn-change ${!isAlumnus ? 'opacity-50 cursor-not-allowed pointer-events-none' : ''}`}
                          title={!isAlumnus ? 'Photo upload is only available for Alumni (Board Exam requests)' : 'Change Photo'}
                        >
                          <span>Change Photo</span>
                          <input
                            type="file"
                            accept="image/*"
                            disabled={!isAlumnus}
                            onChange={handlePhotoUpload}
                            className="ustp-file-input-hidden"
                          />
                        </label>
                        <button
                          type="button"
                          onClick={handleRemovePhoto}
                          className="ustp-btn-remove"
                          title="Remove photo"
                        >
                          Remove Photo
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div
                      className="ustp-upload-trigger-wrap"
                      title={!isAlumnus ? 'Photo upload is only available for Alumni (Board Exam requests)' : undefined}
                    >
                      <label
                        className={`ustp-upload-btn ${
                          !isAlumnus
                            ? 'opacity-50 cursor-not-allowed pointer-events-none bg-slate-100 text-slate-400 border-slate-200'
                            : ''
                        }`}
                        title={!isAlumnus ? 'Photo upload is only available for Alumni (Board Exam requests)' : 'Upload 2x2 / Passport Photo'}
                      >
                        <svg className="ustp-upload-btn-icon" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                        </svg>
                        <span>Upload Photo</span>
                        <input
                          type="file"
                          accept="image/*"
                          disabled={!isAlumnus}
                          onChange={handlePhotoUpload}
                          className="ustp-file-input-hidden"
                        />
                      </label>
                      <span className="ustp-upload-hint">
                        {!isAlumnus
                          ? 'Only available for Alumni / Board Exam requests'
                          : 'No photo attached (Required for Board Exam requests)'}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {/* Front Desk / Administrative Sign-Off */}
              <div className="ustp-signoff-section">
                <div className="ustp-signoff-verified-row">
                  <span className="ustp-signoff-label">Verified:</span>
                  <span className="ustp-signoff-underline"></span>
                  <span className="ustp-signoff-subtext">Name &amp; Signature of Front Desk Personnel</span>
                </div>

                <div className="ustp-signoff-officials-grid">
                  <div className="hidden sm:block" aria-hidden="true" />
                  <div className="ustp-signoff-approved">
                    <span className="ustp-signoff-label ustp-approved-label">Approved:</span>
                    <div className="ustp-registrar-name">
                      <p className="ustp-registrar-title">Jonalin T. Lagrada, MPSM</p>
                      <p className="ustp-registrar-role">University Registrar</p>
                    </div>
                  </div>
                  <div className="ustp-signoff-cashier">
                    <div className="ustp-cashier-line"></div>
                    <span className="ustp-signoff-subtext">Cashier</span>
                  </div>
                </div>

                <div className="ustp-receipt-row">
                  <div className="ustp-receipt-field">
                    <span className="ustp-receipt-label">Amount:</span>
                    <span className="ustp-receipt-line"></span>
                  </div>
                  <div className="ustp-receipt-field">
                    <span className="ustp-receipt-label">O.R. No.:</span>
                    <span className="ustp-receipt-line"></span>
                  </div>
                  <div className="ustp-receipt-field">
                    <span className="ustp-receipt-label">Payment Date:</span>
                    <span className="ustp-receipt-line"></span>
                  </div>
                  <div className="ustp-receipt-field">
                    <span className="ustp-receipt-label">Date of Release:</span>
                    <span className="ustp-receipt-line"></span>
                  </div>
                </div>
              </div>

              {/* Step 1 Actions */}
              <div className="ustp-nav-actions">
                <button type="submit" className="btn-ustp-primary">
                  Next Step
                </button>
              </div>
            </form>
          </div>
        )}

        {/* STEP 2: Review Data (Image 3) */}
        {currentStep === 2 && (
          <div className="review-card">
            <h2 className="review-main-title">Review Data</h2>

            <form onSubmit={handleSubmitRequest}>
              <div className="review-gray-box">
                {/* Document Request */}
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <h3 className="review-sub-title mb-0">Document Request:</h3>
                    {currentDocDetails.items.length > 0 && (
                      <span className="text-xs font-semibold text-slate-500">
                        {currentDocDetails.items.length} {currentDocDetails.items.length === 1 ? 'document' : 'documents'} selected
                      </span>
                    )}
                  </div>

                  {currentDocDetails.items.length > 0 ? (
                    <div className="space-y-2.5">
                      {currentDocDetails.items.map((it) => {
                        const itemCopies = getCopiesForDoc(it.title);
                        const itemSubtotal = it.unitPrice * itemCopies;

                        return (
                          <div
                            key={it.title}
                            className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 bg-white rounded-lg border border-slate-200 shadow-2xs hover:border-amber-300 transition-colors"
                          >
                            <div className="flex-1 min-w-0">
                              <h4 className="review-doc-name text-sm">{it.title}</h4>
                              <div className="text-xs text-slate-700 mt-1 font-medium flex items-center gap-2">
                                <span>₱{it.unitPrice.toFixed(2)} per copy</span>
                                <span className="text-slate-300">•</span>
                                <span className="font-bold text-amber-700 font-mono">
                                  Subtotal: ₱{itemSubtotal.toFixed(2)}
                                </span>
                              </div>
                            </div>

                            <div className="flex items-center gap-2.5 shrink-0 self-end sm:self-center">
                              <div className="review-copies-control">
                                <span className="review-copies-label">Number of copies</span>
                                <div className="review-copies-stepper">
                                  <button
                                    type="button"
                                    onClick={() => handleUpdateDocCopies(it.title, itemCopies - 1, it.rawName)}
                                    className="review-stepper-btn"
                                    title={itemCopies <= 1 ? 'Remove document' : 'Decrease copies'}
                                  >
                                    -
                                  </button>
                                  <input
                                    type="number"
                                    value={itemCopies}
                                    min={1}
                                    max={10}
                                    disabled
                                    readOnly
                                    tabIndex={-1}
                                    aria-disabled="true"
                                    onChange={() => {}}
                                    className="select-none pointer-events-none"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => handleUpdateDocCopies(it.title, itemCopies + 1, it.rawName)}
                                    className="review-stepper-btn"
                                    title="Increase copies"
                                  >
                                    +
                                  </button>
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => setDocPendingRemoval({ rawName: it.rawName, title: it.title })}
                                className="p-2 rounded-lg text-rose-600 hover:bg-rose-50 border border-rose-200 transition-colors cursor-pointer"
                                title="Remove document"
                                aria-label={`Remove ${it.title}`}
                              >
                                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                </svg>
                              </button>
                            </div>
                          </div>
                        );
                      })}

                      {/* Summary breakdown row */}
                      <div className="flex items-center justify-between p-3 bg-amber-50/80 rounded-lg border border-amber-200">
                        <div className="text-xs font-semibold text-amber-900">
                          Total Copies: <span className="font-bold">{currentDocDetails.totalCopies}</span>
                        </div>
                        <div className="text-xs sm:text-sm font-extrabold text-slate-900">
                          Estimated Total: <span className="font-mono text-amber-800">₱{currentDocDetails.totalPrice.toFixed(2)}</span>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="review-doc-header">
                      <div>
                        <h4 className="review-doc-name">{currentDocDetails.title}</h4>
                        {currentDocDetails.unitPrice > 0 && (
                          <p className="review-doc-pricing">
                            ₱{currentDocDetails.unitPrice.toFixed(2)} per copy
                            {getCopiesForDoc(currentDocDetails.title) > 1 &&
                              ` • Estimated Total: ₱${currentDocDetails.totalPrice.toFixed(2)}`}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-2.5">
                        <div className="review-copies-control">
                          <span className="review-copies-label">Number of copies</span>
                          <div className="review-copies-stepper">
                            <button
                              type="button"
                              onClick={() =>
                                handleUpdateDocCopies(
                                  currentDocDetails.title,
                                  getCopiesForDoc(currentDocDetails.title) - 1,
                                  currentDocDetails.items[0]?.rawName
                                )
                              }
                              className="review-stepper-btn"
                              title={getCopiesForDoc(currentDocDetails.title) <= 1 ? 'Remove document' : 'Decrease copies'}
                            >
                              -
                            </button>
                            <input
                              type="number"
                              value={getCopiesForDoc(currentDocDetails.title)}
                              min={1}
                              max={10}
                              disabled
                              readOnly
                              tabIndex={-1}
                              aria-disabled="true"
                              onChange={() => {}}
                              className="select-none pointer-events-none"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                handleUpdateDocCopies(
                                  currentDocDetails.title,
                                  getCopiesForDoc(currentDocDetails.title) + 1,
                                  currentDocDetails.items[0]?.rawName
                                )
                              }
                              className="review-stepper-btn"
                              title="Increase copies"
                            >
                              +
                            </button>
                          </div>
                        </div>
                        {currentDocDetails.items.length === 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setDocPendingRemoval({
                                rawName: currentDocDetails.items[0]?.rawName || currentDocDetails.title,
                                title: currentDocDetails.title,
                              })
                            }
                            className="p-2 rounded-lg text-rose-600 hover:bg-rose-50 border border-rose-200 transition-colors cursor-pointer"
                            title="Remove document"
                            aria-label={`Remove ${currentDocDetails.title}`}
                          >
                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                            </svg>
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                <div className="review-divider" />

                {/* Personal Data */}
                <div>
                  <h3 className="review-sub-title">Personal Data:</h3>
                  <div className="review-fields-grid">
                    <div>
                      <label className="review-input-label">First Name</label>
                      <input
                        type="text"
                        value={firstName}
                        disabled={true}
                        readOnly={true}
                        tabIndex={-1}
                        aria-disabled="true"
                        onChange={() => {}}
                        className="review-pill-input pointer-events-none select-none bg-slate-100 cursor-not-allowed text-slate-600"
                      />
                    </div>

                    <div>
                      <label className="review-input-label">Last Name</label>
                      <input
                        type="text"
                        value={lastName}
                        disabled={true}
                        readOnly={true}
                        tabIndex={-1}
                        aria-disabled="true"
                        onChange={() => {}}
                        className="review-pill-input pointer-events-none select-none bg-slate-100 cursor-not-allowed text-slate-600"
                      />
                    </div>

                    <div>
                      <label className="review-input-label">Year Level</label>
                      <input
                        type="text"
                        value={yearLevel}
                        disabled={true}
                        readOnly={true}
                        tabIndex={-1}
                        aria-disabled="true"
                        onChange={() => {}}
                        placeholder="e.g. 4th Year"
                        className="review-pill-input pointer-events-none select-none bg-slate-100 cursor-not-allowed text-slate-600"
                      />
                    </div>

                    <div>
                      <label className="review-input-label">Student ID</label>
                      <input
                        type="text"
                        value={studentId}
                        disabled={true}
                        readOnly={true}
                        tabIndex={-1}
                        aria-disabled="true"
                        onChange={() => {}}
                        className="review-pill-input pointer-events-none select-none bg-slate-100 cursor-not-allowed text-slate-600"
                      />
                    </div>

                    <div>
                      <label className="review-input-label">Email</label>
                      <input
                        type="email"
                        value={email}
                        disabled={true}
                        readOnly={true}
                        tabIndex={-1}
                        aria-disabled="true"
                        onChange={() => {}}
                        className="review-pill-input pointer-events-none select-none bg-slate-100 cursor-not-allowed text-slate-600"
                      />
                    </div>

                    <div className="review-field-span-2">
                      <label className="review-input-label">Program / Course</label>
                      <input
                        type="text"
                        value={course}
                        disabled={true}
                        readOnly={true}
                        tabIndex={-1}
                        aria-disabled="true"
                        onChange={() => {}}
                        className="review-pill-input pointer-events-none select-none bg-slate-100 cursor-not-allowed text-slate-600"
                      />
                    </div>

                    <div>
                      <label className="review-input-label">Contact No.</label>
                      <input
                        id="review-contact-input"
                        type="text"
                        inputMode="numeric"
                        value={contactNo}
                        disabled={true}
                        readOnly={true}
                        tabIndex={-1}
                        aria-disabled="true"
                        onChange={() => {}}
                        className="review-pill-input pointer-events-none select-none bg-slate-100 cursor-not-allowed text-slate-600"
                      />
                    </div>

                    <div>
                      <label className="review-input-label">Birth Date</label>
                      <input
                        type="date"
                        value={birthDate}
                        disabled={true}
                        readOnly={true}
                        tabIndex={-1}
                        aria-disabled="true"
                        onChange={() => {}}
                        className="review-pill-input pointer-events-none select-none bg-slate-100 cursor-not-allowed text-slate-600"
                      />
                    </div>

                    <div>
                      <label className="review-input-label">Category</label>
                      <input
                        type="text"
                        value={userCategory === 'alumnus' ? 'Alumnus (High School/Undergraduate/Graduate)' : 'Student (Undergraduate/Graduate)'}
                        disabled={true}
                        readOnly={true}
                        tabIndex={-1}
                        aria-disabled="true"
                        onChange={() => {}}
                        className="review-pill-input pointer-events-none select-none bg-slate-100 cursor-not-allowed text-slate-600 select-text font-medium"
                      />
                    </div>

                    <div>
                      <label className="review-input-label">
                        {isAlumnus ? 'Date of Graduation' : 'Last Semester of Attendance'}
                      </label>
                      <input
                        type="text"
                        value={isAlumnus ? (dateOfGraduation || 'N/A') : (lastSemAttendance || '2nd Sem, AY 2025-2026')}
                        disabled={true}
                        readOnly={true}
                        tabIndex={-1}
                        aria-disabled="true"
                        onChange={() => {}}
                        className="review-pill-input pointer-events-none select-none bg-slate-100 cursor-not-allowed text-slate-600 select-text font-medium"
                      />
                    </div>
                  </div>
                </div>

                <div className="review-divider" />

                {/* Purpose of Request */}
                <div>
                  <h3 className="review-sub-title">Purpose of Request:</h3>
                  <div>
                    <label className="review-input-label">
                      Purpose of the request <span className="review-req-star">*</span>
                    </label>
                    <input
                      type="text"
                      value={purposeInput}
                      disabled={true}
                      readOnly={true}
                      tabIndex={-1}
                      aria-disabled="true"
                      onChange={() => {}}
                      required
                      placeholder="e.g. For Personal Files, Employment, Board Exam..."
                      className="review-pill-input pointer-events-none select-none bg-slate-100 cursor-not-allowed text-slate-600"
                    />
                  </div>
                </div>

                {/* Attached Clearance & Passport Photo Section */}
                {(() => {
                  const isBoardExamPurpose =
                    isAlumnus && (
                      selectedPurposes.some((p) => p.toLowerCase().includes('board exam')) ||
                      purposeInput.toLowerCase().includes('board exam')
                    );
                  const showPassportCard = isBoardExamPurpose || Boolean(photoPreview);

                  return (
                    <>
                      <div className="review-divider" />
                      <div className="review-attached-section">
                        <h3 className="review-sub-title">
                          {showPassportCard ? 'Attached Clearance & Photo:' : 'Attached Clearance:'}
                        </h3>
                        <div className={`review-attached-grid ${showPassportCard ? 'dual' : 'single'}`}>
                          {/* Clearance Form Card */}
                          <div
                            id="review-clearance-card"
                            className={`review-attached-card ${
                              clearanceError && !clearancePreview ? '!border-red-500 !ring-1 !ring-red-500 bg-red-50/30' : ''
                            }`}
                          >
                            {clearancePreview ? (
                              <>
                                <div className="review-attached-media">
                                  {clearanceIsPdf || clearanceFile?.name?.toLowerCase().endsWith('.pdf') ? (
                                    <button
                                      type="button"
                                      onClick={handleOpenClearancePreview}
                                      className="review-pdf-badge bg-transparent border-0 cursor-pointer p-0"
                                      title="Click to preview PDF document"
                                    >
                                      <span className="review-pdf-icon">📄</span>
                                      <span>PDF</span>
                                    </button>
                                  ) : (
                                    <img
                                      src={clearancePreview}
                                      alt="Clearance Form"
                                      className="review-attached-thumb cursor-pointer hover:opacity-90 active:scale-95 transition"
                                      onClick={handleOpenClearancePreview}
                                      title="Click to preview clearance document"
                                    />
                                  )}
                                  <div className="review-attached-info">
                                    <span className="review-attached-title">Clearance Document</span>
                                    <span className="review-attached-filename">
                                      {clearanceFile ? clearanceFile.name : 'Attached Clearance'}
                                    </span>
                                    <span className="review-attached-badge">
                                      <span>✓ Attached</span>
                                      <button
                                        type="button"
                                        onClick={handleOpenClearancePreview}
                                        className="text-indigo-600 hover:text-indigo-800 font-semibold underline text-xs ml-1 bg-transparent border-0 cursor-pointer p-0"
                                      >
                                        (Preview)
                                      </button>
                                    </span>
                                  </div>
                                </div>

                                <div className="review-attached-actions">
                                  <label className="review-attached-btn-change">
                                    Change
                                    <input
                                      type="file"
                                      accept="application/pdf,image/png,image/jpeg,image/jpg"
                                      onChange={handleClearanceUpload}
                                      className="ustp-file-input-hidden"
                                    />
                                  </label>
                                  <button
                                    type="button"
                                    onClick={handleRemoveClearance}
                                    className="review-attached-btn-remove"
                                  >
                                    Remove
                                  </button>
                                </div>
                              </>
                            ) : (
                              <>
                                <div className="review-attached-media">
                                  <div
                                    className={`w-12 h-12 rounded-lg border flex items-center justify-center shrink-0 ${
                                      clearanceError
                                        ? 'bg-red-50 border-red-200 text-red-600'
                                        : 'bg-amber-50 border-amber-200 text-amber-600'
                                    }`}
                                  >
                                    <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
                                    </svg>
                                  </div>
                                  <div className="review-attached-info">
                                    <span className="review-attached-title">
                                      Clearance Document <span className="text-red-500">*</span>
                                    </span>
                                    <span
                                      className={`review-attached-filename ${
                                        clearanceError ? 'text-red-600 font-semibold' : 'text-amber-700'
                                      }`}
                                    >
                                      {clearanceError
                                        ? 'Please attach your clearance document before submitting.'
                                        : 'No clearance attached'}
                                    </span>
                                  </div>
                                </div>

                                <div className="review-attached-actions">
                                  <label className="review-attached-btn-change">
                                    Add Clearance
                                    <input
                                      type="file"
                                      accept="application/pdf,image/png,image/jpeg,image/jpg"
                                      onChange={handleClearanceUpload}
                                      className="ustp-file-input-hidden"
                                    />
                                  </label>
                                </div>
                              </>
                            )}
                          </div>

                          {/* Passport / 2x2 Picture Card (only shown when Board Exam purpose or photo attached) */}
                          {showPassportCard && (
                            <div className="review-attached-card">
                              {photoPreview ? (
                                <>
                                  <div className="review-attached-media">
                                    <img
                                      src={photoPreview}
                                      alt="Passport Photo"
                                      className="review-attached-thumb cursor-pointer hover:opacity-90 active:scale-95 transition"
                                      onClick={handleOpenPhotoPreview}
                                      title="Click to preview passport photo"
                                    />
                                    <div className="review-attached-info">
                                      <span className="review-attached-title">Passport / 2x2 Photo</span>
                                      <span className="review-attached-filename">
                                        {photoFile ? photoFile.name : 'Passport Photo'}
                                      </span>
                                      <span className="review-attached-badge">
                                        <span>✓ Attached</span>
                                        <button
                                          type="button"
                                          onClick={handleOpenPhotoPreview}
                                          className="text-indigo-600 hover:text-indigo-800 font-semibold underline text-xs ml-1 bg-transparent border-0 cursor-pointer p-0"
                                        >
                                          (Preview)
                                        </button>
                                      </span>
                                    </div>
                                  </div>

                                  <div className="review-attached-actions">
                                    <label className="review-attached-btn-change">
                                      Change
                                      <input
                                        type="file"
                                        accept="image/*"
                                        onChange={handlePhotoUpload}
                                        className="ustp-file-input-hidden"
                                      />
                                    </label>
                                    <button
                                      type="button"
                                      onClick={handleRemovePhoto}
                                      className="review-attached-btn-remove"
                                    >
                                      Remove
                                    </button>
                                  </div>
                                </>
                              ) : (
                                <>
                                  <div className="review-attached-media">
                                    <div className="w-12 h-12 rounded-lg bg-slate-100 border border-slate-200 text-slate-500 flex items-center justify-center shrink-0">
                                      <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                                      </svg>
                                    </div>
                                    <div className="review-attached-info">
                                      <span className="review-attached-title">
                                        Passport / 2x2 Photo
                                      </span>
                                      <span className="review-attached-filename">
                                        Required for Board Exam requests
                                      </span>
                                    </div>
                                  </div>

                                  <div className="review-attached-actions">
                                    <label className="review-attached-btn-change">
                                      Add Photo
                                      <input
                                        type="file"
                                        accept="image/*"
                                        onChange={handlePhotoUpload}
                                        className="ustp-file-input-hidden"
                                      />
                                    </label>
                                  </div>
                                </>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    </>
                  );
                })()}
              </div>

              {/* Footer Note */}
              <p className="review-footer-note">
                Incorrect Information? Contact an Admin or Update your information{' '}
                <a href="#update" onClick={(e) => { e.preventDefault(); toast.info('Please update your profile details in Account Settings.'); }}>
                  here
                </a>
              </p>

              {/* Actions */}
              <div className="review-nav-actions">
                <button
                  type="button"
                  onClick={() => setCurrentStep(1)}
                  disabled={submitting}
                  className="btn-review-back"
                >
                  Back
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="btn-ustp-primary"
                >
                  {submitting ? 'Submitting...' : 'Next Step'}
                </button>
              </div>
            </form>
          </div>
        )}

        {/* STEP 3: Complete (Image 4) */}
        {currentStep === 3 && (
          <div className="complete-card">
            {/* Green Check Circle */}
            <div className="complete-icon-circle">
              <svg className="complete-icon-svg" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
              </svg>
            </div>

            <h2 className="complete-main-title">Request Submitted!</h2>
            <p className="complete-sub-text">
              Your request has been successfully processed. You can track the status of your documents using the ID below.
            </p>

            {/* Tracking ID Box */}
            <div className="complete-tracking-box">
              <span className="complete-tracking-label">Your Tracking ID</span>
              <div className="complete-tracking-code">{generatedTrackingId}</div>
            </div>

            {/* Buttons */}
            <div className="complete-btn-group">
              <button
                type="button"
                onClick={() => navigate(`${ROUTES.STUDENT.REQUESTS}?trackId=${generatedTrackingId}`)}
                className="btn-complete-track"
              >
                Track Status
              </button>
              <button
                type="button"
                onClick={() => {
                  setCurrentStep(1);
                }}
                className="btn-complete-track !bg-emerald-600 hover:!bg-emerald-700 !text-white"
              >
                New Request
              </button>
              <button
                type="button"
                onClick={() => navigate(ROUTES.STUDENT.DASHBOARD)}
                className="btn-complete-home"
              >
                Back to Home
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Confirm Remove Document Modal */}
      {docPendingRemoval && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-remove-doc-title"
        >
          <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-2xl p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                </svg>
              </div>
              <div>
                <h3 id="confirm-remove-doc-title" className="text-sm font-extrabold text-slate-900 tracking-wide">
                  ARE YOU SURE TO REMOVE/DELETE DOCUMENT?
                </h3>
                <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
                  You are about to remove{' '}
                  <span className="font-bold text-slate-900">{docPendingRemoval.title}</span> from your request.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setDocPendingRemoval(null)}
                className="px-4 py-2 rounded-lg text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmRemoveDoc}
                className="px-4 py-2 rounded-lg text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 transition-colors cursor-pointer"
              >
                Remove / Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Lightbox Document Preview Modal */}
      <DocumentPreviewModal
        isOpen={previewModal.isOpen}
        onClose={handleClosePreviewModal}
        title={previewModal.title}
        src={previewModal.src}
        fileName={previewModal.fileName}
        isPdf={previewModal.isPdf}
      />
    </div>
  );
}
