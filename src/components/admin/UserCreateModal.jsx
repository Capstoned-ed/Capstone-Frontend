import React, { useState, useEffect } from 'react';
import { ROLES } from '../../constants/roles';
import usersApi from '../../api/users';
import windowsApi from '../../api/windows';
import useToast from '../../hooks/useToast';
import CustomSelectDropdown from '../common/CustomSelectDropdown';

export default function UserCreateModal({ isOpen, onClose, onUserCreated }) {
  const toast = useToast();
  const [formData, setFormData] = useState({
    username: '',
    email: '',
    password: '',
    role: ROLES.STAFF,
    first_name: '',
    middle_name: '',
    last_name: '',
    name_extension: '',
    year_level: '1st year',
    assigned_window: '',
  });
  const [activeWindows, setActiveWindows] = useState([]);

  useEffect(() => {
    if (!isOpen) return;
    let ignore = false;
    windowsApi
      .list({ is_active: true })
      .then((list) => {
        if (!ignore) setActiveWindows(Array.isArray(list) ? list : []);
      })
      .catch(() => {});
    return () => {
      ignore = true;
    };
  }, [isOpen]);

  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState({});

  if (!isOpen) return null;

  const handleChange = (e) => {
    if (loading) return;
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
    if (errors[name]) {
      setErrors((prev) => ({ ...prev, [name]: null }));
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrors({});

    // Client-side quick checks
    const newErrors = {};
    if (!formData.username.trim()) newErrors.username = 'ID Number / Username is required.';
    if (!formData.email.trim()) newErrors.email = 'Email address is required.';
    const finalPassword = (formData.password || formData.username).trim();
    if (!finalPassword) newErrors.password = 'Password is required.';

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return;
    }

    setLoading(true);
    try {
      const payload = {
        username: formData.username.trim(),
        email: formData.email.trim(),
        password: finalPassword,
        role: formData.role,
      };

      if (formData.first_name.trim()) payload.first_name = formData.first_name.trim();
      if (formData.middle_name.trim()) payload.middle_name = formData.middle_name.trim();
      if (formData.last_name.trim()) payload.last_name = formData.last_name.trim();
      if (formData.name_extension.trim()) payload.name_extension = formData.name_extension.trim();
      if (formData.role === ROLES.STUDENT && formData.year_level) payload.year_level = formData.year_level;
      payload.assigned_window =
        formData.role === ROLES.STAFF && formData.assigned_window
          ? formData.assigned_window
          : null;

      const createdUser = await usersApi.create(payload);

      // Persist active email and profile data immediately
      try {
        const email = formData.email.trim().toLowerCase();
        const username = formData.username.trim();
        const nameParts = [formData.first_name.trim(), formData.middle_name.trim(), formData.last_name.trim()].filter(Boolean);
        let fullName = nameParts.join(' ').trim();
        if (formData.name_extension.trim()) {
          fullName = `${fullName} ${formData.name_extension.trim()}`.trim();
        }
        fullName = fullName || username;

        if (formData.role === ROLES.STUDENT) {
          const profiles = JSON.parse(localStorage.getItem('regquest_student_profiles') || '{}');
          const pData = {
            id: createdUser.id,
            username,
            student_id: username,
            first_name: formData.first_name.trim(),
            middle_name: formData.middle_name.trim(),
            last_name: formData.last_name.trim(),
            name_extension: formData.name_extension.trim(),
            full_name: fullName,
            email,
            program: 'B.S. in Information Technology',
            year_level: '1st year',
          };
          profiles[username] = { ...(profiles[username] || {}), ...pData };
          if (createdUser.id) profiles[String(createdUser.id)] = { ...(profiles[String(createdUser.id)] || {}), ...pData };
          localStorage.setItem('regquest_student_profiles', JSON.stringify(profiles));
        } else {
          const staffProfiles = JSON.parse(localStorage.getItem('regquest_staff_profiles') || '{}');
          const sData = {
            id: createdUser.id,
            username,
            employee_id: username,
            full_name: fullName,
            email,
            role: formData.role,
          };
          staffProfiles[username] = { ...(staffProfiles[username] || {}), ...sData };
          if (createdUser.id) staffProfiles[String(createdUser.id)] = { ...(staffProfiles[String(createdUser.id)] || {}), ...sData };
          localStorage.setItem('regquest_staff_profiles', JSON.stringify(staffProfiles));
        }

        // Notify app components of profile update
        window.dispatchEvent(new CustomEvent('regquest_profile_updated', {
          detail: { username, email, full_name: fullName }
        }));
      } catch (profileErr) {
        console.warn('Could not save user profile email:', profileErr);
      }

      toast.success(`User "${createdUser.username}" successfully provisioned with password: ${finalPassword}`);
      onUserCreated(createdUser);
      onClose();
    } catch (err) {
      const resData = err.response?.data;
      if (resData && typeof resData === 'object') {
        const fieldErrors = {};
        let nonFieldMsg = '';
        Object.entries(resData).forEach(([key, val]) => {
          const msg = Array.isArray(val) ? val.join(' ') : String(val);
          if (key === 'non_field_errors' || key === 'detail') {
            nonFieldMsg = msg;
          } else {
            fieldErrors[key] = msg;
          }
        });
        setErrors(fieldErrors);
        const allFieldErrors = Object.entries(fieldErrors)
          .map(([k, v]) => `${k}: ${v}`)
          .join(' | ');
        toast.error(
          nonFieldMsg ||
          allFieldErrors ||
          'Failed to provision user. Please fix the form errors.'
        );
      } else {
        toast.error('Network or server error provisioning user.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-fadeIn">
      <div
        className="bg-white rounded-2xl shadow-2xl max-w-lg w-full overflow-hidden border border-slate-200 transform transition-all"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="bg-[#0B0B36] text-white px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-white/10 flex items-center justify-center text-amber-400">
              <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M18 9v3m0 0v3m0-3h3m-3 0h-3m-2-5a4 4 0 11-8 0 4 4 0 018 0zM3 20a6 6 0 0112 0v1H3v-1z" />
              </svg>
            </div>
            <div>
              <h3 className="text-base font-bold text-white tracking-tight">Provision New User</h3>
              <p className="text-xs text-slate-300">Create an institutional user account</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={loading}
            className="text-slate-300 hover:text-white p-1 rounded-lg hover:bg-white/10 transition-colors"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Modal Form */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {/* First & Middle Name */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                First Name <span className="text-slate-400 font-normal">(Optional)</span>
              </label>
              <input
                type="text"
                name="first_name"
                value={formData.first_name}
                onChange={handleChange}
                disabled={loading}
                readOnly={loading}
                tabIndex={loading ? -1 : undefined}
                aria-disabled={loading ? 'true' : undefined}
                placeholder="e.g. Maria"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm text-slate-800 focus:outline-hidden focus:ring-2 focus:ring-[#0B0B36]/20 focus:border-[#0B0B36] disabled:bg-slate-100 disabled:cursor-not-allowed"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Middle Name <span className="text-slate-400 font-normal">(Optional)</span>
              </label>
              <input
                type="text"
                name="middle_name"
                value={formData.middle_name}
                onChange={handleChange}
                disabled={loading}
                readOnly={loading}
                tabIndex={loading ? -1 : undefined}
                aria-disabled={loading ? 'true' : undefined}
                placeholder="e.g. Dela Cruz"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm text-slate-800 focus:outline-hidden focus:ring-2 focus:ring-[#0B0B36]/20 focus:border-[#0B0B36] disabled:bg-slate-100 disabled:cursor-not-allowed"
              />
            </div>
          </div>

          {/* Last Name & Name Extension */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Last Name <span className="text-slate-400 font-normal">(Optional)</span>
              </label>
              <input
                type="text"
                name="last_name"
                value={formData.last_name}
                onChange={handleChange}
                disabled={loading}
                readOnly={loading}
                tabIndex={loading ? -1 : undefined}
                aria-disabled={loading ? 'true' : undefined}
                placeholder="e.g. Santos"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm text-slate-800 focus:outline-hidden focus:ring-2 focus:ring-[#0B0B36]/20 focus:border-[#0B0B36] disabled:bg-slate-100 disabled:cursor-not-allowed"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Name Extension <span className="text-slate-400 font-normal">(Optional)</span>
              </label>
              <select
                name="name_extension"
                value={formData.name_extension}
                onChange={handleChange}
                disabled={loading}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm text-slate-800 bg-white focus:outline-hidden focus:ring-2 focus:ring-[#0B0B36]/20 focus:border-[#0B0B36] disabled:bg-slate-100 disabled:cursor-not-allowed"
              >
                <option value="">None</option>
                <option value="Jr.">Jr.</option>
                <option value="Sr.">Sr.</option>
                <option value="II">II</option>
                <option value="III">III</option>
                <option value="IV">IV</option>
                <option value="V">V</option>
              </select>
            </div>
          </div>

          {/* ID Number / Username */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              ID Number / Username <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              name="username"
              value={formData.username}
              onChange={handleChange}
              disabled={loading}
              readOnly={loading}
              tabIndex={loading ? -1 : undefined}
              aria-disabled={loading ? 'true' : undefined}
              placeholder="e.g. 2024-001 or EMP-1029"
              className={`w-full px-3 py-2 border rounded-lg text-sm text-slate-800 focus:outline-hidden focus:ring-2 disabled:bg-slate-100 disabled:cursor-not-allowed ${
                errors.username
                  ? 'border-rose-400 focus:ring-rose-200'
                  : 'border-slate-300 focus:ring-[#0B0B36]/20 focus:border-[#0B0B36]'
              }`}
            />
            {errors.username && (
              <p className="text-xs text-rose-500 mt-1 font-medium">{errors.username}</p>
            )}
          </div>

          {/* Email */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Institutional Email <span className="text-rose-500">*</span>
            </label>
            <input
              type="email"
              name="email"
              value={formData.email}
              onChange={handleChange}
              disabled={loading}
              readOnly={loading}
              tabIndex={loading ? -1 : undefined}
              aria-disabled={loading ? 'true' : undefined}
              placeholder="e.g. maria.santos@ustp.edu.ph"
              className={`w-full px-3 py-2 border rounded-lg text-sm text-slate-800 focus:outline-hidden focus:ring-2 disabled:bg-slate-100 disabled:cursor-not-allowed ${
                errors.email
                  ? 'border-rose-400 focus:ring-rose-200'
                  : 'border-slate-300 focus:ring-[#0B0B36]/20 focus:border-[#0B0B36]'
              }`}
            />
            {errors.email && (
              <p className="text-xs text-rose-500 mt-1 font-medium">{errors.email}</p>
            )}
          </div>

          {/* Temporary Password */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Temporary Password <span className="text-slate-400 font-normal">(Defaults to ID Number)</span>
            </label>
            <input
              type="password"
              name="password"
              value={formData.password}
              onChange={handleChange}
              disabled={loading}
              readOnly={loading}
              tabIndex={loading ? -1 : undefined}
              aria-disabled={loading ? 'true' : undefined}
              placeholder="Leave blank to use ID Number"
              className={`w-full px-3 py-2 border rounded-lg text-sm text-slate-800 focus:outline-hidden focus:ring-2 disabled:bg-slate-100 disabled:cursor-not-allowed ${
                errors.password
                  ? 'border-rose-400 focus:ring-rose-200'
                  : 'border-slate-300 focus:ring-[#0B0B36]/20 focus:border-[#0B0B36]'
              }`}
            />
            {errors.password && (
              <p className="text-xs text-rose-500 mt-1 font-medium">{errors.password}</p>
            )}
            <p className="text-[11px] text-slate-500 mt-1">
              If left blank, the ID number will be used as their login password (same as student accounts).
            </p>
          </div>

          {/* System Role */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Assigned Role <span className="text-rose-500">*</span>
            </label>
            <CustomSelectDropdown
              value={formData.role}
              onChange={(val) => {
                if (loading) return;
                setFormData((prev) => ({
                  ...prev,
                  role: val,
                  assigned_window: val === ROLES.STAFF ? prev.assigned_window : '',
                }));
              }}
              disabled={loading}
              buttonClassName="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm text-slate-800 bg-white focus:outline-hidden focus:ring-2 focus:ring-[#0B0B36]/20 focus:border-[#0B0B36] disabled:bg-slate-100 disabled:cursor-not-allowed"
              options={[
                { value: ROLES.REGISTRAR, label: 'Registrar Frontdesk — Review clearance, verify payments, and approve requests' },
                { value: ROLES.STAFF, label: 'Staff — Process approved requests, prepare documents, and update statuses' },
                { value: ROLES.ADMIN, label: 'Admin — Manage user accounts, assign roles, system settings, reports & monitor activities' },
                { value: ROLES.STUDENT, label: 'Student — Request credentials and track status' },
              ]}
            />
          </div>

          {/* Assigned Window (Staff Only) */}
          {formData.role === ROLES.STAFF && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Assigned Window <span className="text-slate-400 font-normal">(Optional)</span>
              </label>
              <CustomSelectDropdown
                value={formData.assigned_window}
                onChange={(val) => {
                  if (loading) return;
                  setFormData((prev) => ({ ...prev, assigned_window: val }));
                }}
                disabled={loading}
                buttonClassName="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm text-slate-800 bg-white focus:outline-hidden focus:ring-2 focus:ring-[#0B0B36]/20 focus:border-[#0B0B36] disabled:bg-slate-100 disabled:cursor-not-allowed"
                options={[
                  { value: '', label: 'Unassigned (No specific window)' },
                  ...activeWindows.map((w) => ({
                    value: String(w.id),
                    label:
                      Array.isArray(w.assigned_courses) && w.assigned_courses.length > 0
                        ? `${w.name} — ${w.assigned_courses.join(', ')}`
                        : w.name,
                  })),
                ]}
              />
            </div>
          )}

          {/* Academic Status / Year Level (Students Only) */}
          {formData.role === ROLES.STUDENT && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Year Level / Academic Status
              </label>
              <select
                name="year_level"
                value={formData.year_level || '1st year'}
                onChange={handleChange}
                disabled={loading}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm text-slate-800 bg-white focus:outline-hidden focus:ring-2 focus:ring-[#0B0B36]/20 focus:border-[#0B0B36] disabled:bg-slate-100 disabled:cursor-not-allowed"
              >
                <option value="1st year">1st year</option>
                <option value="2nd year">2nd year</option>
                <option value="3rd year">3rd year</option>
                <option value="4th year">4th year</option>
                <option value="5th year">5th year</option>
                <option value="Alumnus">Alumnus</option>
              </select>
            </div>
          )}

          {/* Action Buttons */}
          <div className="pt-3 flex items-center justify-end gap-3 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              className="px-4 py-2 border border-slate-300 text-slate-700 rounded-lg text-xs font-semibold hover:bg-slate-50 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading}
              className="px-5 py-2 bg-[#1e3a8a] hover:bg-[#172554] text-white rounded-lg text-xs font-bold shadow-xs transition-colors flex items-center gap-2 disabled:opacity-60"
            >
              {loading && (
                <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
              )}
              <span>{loading ? 'Provisioning...' : 'Provision User'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
