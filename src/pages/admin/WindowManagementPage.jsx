import React, { useState, useEffect, useCallback, useMemo } from 'react';
import windowsApi from '../../api/windows';
import useToast from '../../hooks/useToast';
import { USTP_COURSE_GROUPS } from '../../components/admin/CourseSelectDropdown';

export default function WindowManagementPage() {
  const toast = useToast();
  const [windows, setWindows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Modal / Form state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingWindow, setEditingWindow] = useState(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [assignedCourses, setAssignedCourses] = useState([]);
  const [customCourse, setCustomCourse] = useState('');
  const [courseSearch, setCourseSearch] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [deleteTarget, setDeleteTarget] = useState(null);

  const loadWindows = useCallback(async () => {
    setLoading(true);
    try {
      const data = await windowsApi.list();
      setWindows(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error('Failed to load windows:', err);
      toast.error('Failed to load Registrar windows.');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadWindows();
  }, [loadWindows]);

  const filteredCourseGroups = useMemo(() => {
    const q = courseSearch.trim().toLowerCase();
    if (!q) return USTP_COURSE_GROUPS;
    return USTP_COURSE_GROUPS.map((g) => ({
      ...g,
      courses: g.courses.filter(
        (c) =>
          c.code.toLowerCase().includes(q) ||
          c.name.toLowerCase().includes(q)
      ),
    })).filter((g) => g.courses.length > 0);
  }, [courseSearch]);

  const openCreateModal = () => {
    setEditingWindow(null);
    setName('');
    setDescription('');
    setAssignedCourses([]);
    setCustomCourse('');
    setCourseSearch('');
    setIsActive(true);
    setIsModalOpen(true);
  };

  const openEditModal = (win) => {
    setEditingWindow(win);
    setName(win.name || '');
    setDescription(win.description || '');
    setAssignedCourses(Array.isArray(win.assigned_courses) ? win.assigned_courses : []);
    setCustomCourse('');
    setCourseSearch('');
    setIsActive(win.is_active ?? true);
    setIsModalOpen(true);
  };

  const toggleCourse = (code) => {
    setAssignedCourses((prev) => {
      const exists = prev.some((c) => c.toLowerCase() === code.toLowerCase());
      if (exists) {
        return prev.filter((c) => c.toLowerCase() !== code.toLowerCase());
      }
      return [...prev, code];
    });
  };

  const handleAddCustomCourse = (e) => {
    e?.preventDefault?.();
    const clean = customCourse.trim();
    if (!clean) return;
    if (!assignedCourses.some((c) => c.toLowerCase() === clean.toLowerCase())) {
      setAssignedCourses((prev) => [...prev, clean]);
    }
    setCustomCourse('');
  };

  const handleSave = async (e) => {
    e.preventDefault();
    const cleanName = name.trim();
    if (!cleanName) {
      toast.error('Window name is required.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        name: cleanName,
        description: description.trim(),
        assigned_courses: assignedCourses,
        is_active: isActive,
      };
      if (editingWindow) {
        await windowsApi.update(editingWindow.id, payload);
        toast.success(`Updated "${cleanName}".`);
      } else {
        await windowsApi.create(payload);
        toast.success(`Created "${cleanName}".`);
      }
      setIsModalOpen(false);
      await loadWindows();
    } catch (err) {
      const detail =
        err.response?.data?.name?.[0] ||
        err.response?.data?.detail ||
        'Failed to save window.';
      toast.error(String(detail));
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (win) => {
    try {
      await windowsApi.update(win.id, { is_active: !win.is_active });
      toast.success(
        `${win.name} marked as ${!win.is_active ? 'Active' : 'Inactive'}.`
      );
      await loadWindows();
    } catch (err) {
      console.error('Failed to toggle window status:', err);
      toast.error('Failed to update window status.');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await windowsApi.remove(deleteTarget.id);
      toast.success(`Deleted "${deleteTarget.name}".`);
      setDeleteTarget(null);
      await loadWindows();
    } catch (err) {
      console.error('Failed to delete window:', err);
      toast.error('Failed to delete window.');
    }
  };

  return (
    <div className="min-h-screen bg-slate-50/70 p-6 md:p-8">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-white rounded-2xl p-6 border border-slate-200/80 shadow-sm">
          <div>
            <h1 className="text-2xl font-bold text-[#0B0B36] tracking-tight">
              Window Management
            </h1>
            <p className="text-sm text-slate-500 mt-1">
              Configure Registrar service windows, assign academic courses, and
              manage active counter availability for Staff provisioning.
            </p>
          </div>
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#001FD1] hover:bg-[#0018a8] text-white text-sm font-semibold shadow-sm transition-colors cursor-pointer"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2.2} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
            </svg>
            Add Window
          </button>
        </div>

        {/* Window Cards / Table */}
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
          {loading ? (
            <div className="p-8 space-y-4">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-14 rounded-xl bg-slate-100 animate-pulse" />
              ))}
            </div>
          ) : windows.length === 0 ? (
            <div className="p-12 text-center">
              <p className="text-slate-600 font-medium">
                No Registrar windows configured yet.
              </p>
              <p className="text-xs text-slate-400 mt-1">
                Click &ldquo;Add Window&rdquo; to create your first service window and assign courses.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-100 bg-slate-50/80 text-xs font-semibold uppercase tracking-wider text-slate-500">
                    <th className="py-3.5 px-5">Window</th>
                    <th className="py-3.5 px-5">Assigned Courses</th>
                    <th className="py-3.5 px-5 text-center">Status</th>
                    <th className="py-3.5 px-5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {windows.map((win) => (
                    <tr key={win.id} className="hover:bg-slate-50/60 transition-colors">
                      <td className="py-4 px-5 align-top">
                        <div className="font-semibold text-slate-900">{win.name}</div>
                        {win.description && (
                          <div className="text-xs text-slate-500 mt-0.5 max-w-xs">
                            {win.description}
                          </div>
                        )}
                      </td>
                      <td className="py-4 px-5 align-top">
                        {Array.isArray(win.assigned_courses) && win.assigned_courses.length > 0 ? (
                          <div className="flex flex-wrap gap-1.5">
                            {win.assigned_courses.map((course) => (
                              <span
                                key={course}
                                className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-indigo-50 text-indigo-700 border border-indigo-200/70"
                              >
                                {course}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400 italic">
                            No courses assigned
                          </span>
                        )}
                      </td>
                      <td className="py-4 px-5 align-top text-center">
                        <button
                          type="button"
                          onClick={() => handleToggleActive(win)}
                          className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold cursor-pointer transition-colors ${
                            win.is_active
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100'
                              : 'bg-slate-100 text-slate-600 border border-slate-200 hover:bg-slate-200'
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              win.is_active ? 'bg-emerald-500' : 'bg-slate-400'
                            }`}
                          />
                          {win.is_active ? 'Active' : 'Inactive'}
                        </button>
                      </td>
                      <td className="py-4 px-5 align-top text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openEditModal(win)}
                            className="px-3 py-1.5 rounded-lg text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 transition-colors cursor-pointer"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(win)}
                            className="px-3 py-1.5 rounded-lg text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 transition-colors cursor-pointer"
                          >
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Create / Edit Window Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100">
              <h2 className="text-lg font-bold text-[#0B0B36]">
                {editingWindow ? `Edit ${editingWindow.name}` : 'Create Registrar Window'}
              </h2>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSave} className="flex-1 overflow-y-auto p-6 space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Window Name <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g., Window 1"
                    required
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <div className="flex items-end pb-1">
                  <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={isActive}
                      onChange={(e) => setIsActive(e.target.checked)}
                      className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                    />
                    <span className="text-sm font-medium text-slate-700">
                      Window is Active
                    </span>
                  </label>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Description (Optional)
                </label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="e.g., Ground Floor Counter - Engineering & IT"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              {/* Assigned Courses Selector */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-semibold text-slate-700">
                    Assigned Courses ({assignedCourses.length} selected)
                  </label>
                  {assignedCourses.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setAssignedCourses([])}
                      className="text-xs font-medium text-rose-600 hover:underline cursor-pointer"
                    >
                      Clear all
                    </button>
                  )}
                </div>

                {/* Selected chips */}
                {assignedCourses.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                    {assignedCourses.map((c) => (
                      <span
                        key={c}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-indigo-600 text-white"
                      >
                        {c}
                        <button
                          type="button"
                          onClick={() => toggleCourse(c)}
                          className="hover:text-indigo-200 cursor-pointer ml-0.5"
                          aria-label={`Remove ${c}`}
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                )}

                {/* Custom course input */}
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={customCourse}
                    onChange={(e) => setCustomCourse(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddCustomCourse();
                      }
                    }}
                    placeholder="Add custom course code (e.g., BSBA)..."
                    className="flex-1 px-3 py-2 rounded-xl border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  <button
                    type="button"
                    onClick={handleAddCustomCourse}
                    className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
                  >
                    + Add
                  </button>
                </div>

                {/* Search & pick from USTP courses */}
                <input
                  type="text"
                  value={courseSearch}
                  onChange={(e) => setCourseSearch(e.target.value)}
                  placeholder="Filter USTP courses..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />

                <div className="max-h-52 overflow-y-auto border border-slate-200 rounded-xl p-3 space-y-3">
                  {filteredCourseGroups.map((group) => (
                    <div key={group.id}>
                      <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                        {group.shortCategory}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {group.courses.map((course) => {
                          const selected = assignedCourses.some(
                            (c) => c.toLowerCase() === course.code.toLowerCase()
                          );
                          return (
                            <button
                              key={course.code}
                              type="button"
                              onClick={() => toggleCourse(course.code)}
                              title={course.name}
                              className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                                selected
                                  ? 'bg-indigo-50 border-indigo-400 text-indigo-700 font-semibold'
                                  : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                              }`}
                            >
                              {selected ? '✓ ' : ''}
                              {course.code}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  disabled={saving}
                  className="px-4 py-2 rounded-xl text-sm font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-xl text-sm font-semibold text-white bg-[#001FD1] hover:bg-[#0018a8] disabled:opacity-60 cursor-pointer"
                >
                  {saving ? 'Saving...' : editingWindow ? 'Save Changes' : 'Create Window'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-md p-6 space-y-4">
            <h3 className="text-lg font-bold text-slate-900">Delete Window</h3>
            <p className="text-sm text-slate-600">
              Are you sure you want to delete <strong>{deleteTarget.name}</strong>?
              Any Staff accounts currently assigned to this window will be unassigned.
            </p>
            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 rounded-xl text-sm font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="px-4 py-2 rounded-xl text-sm font-semibold text-white bg-rose-600 hover:bg-rose-700 cursor-pointer"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
