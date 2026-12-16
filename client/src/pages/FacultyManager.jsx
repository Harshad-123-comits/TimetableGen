import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { facultyApi, academicApi, subjectApi } from '../services/entityApi';
import Modal from '../components/common/Modal';
import ConfirmDialog from '../components/common/ConfirmDialog';
import { toast } from 'react-hot-toast';
import { useAuth } from '../context/AuthContext';

const unwrap = (res) => (Array.isArray(res) ? res : res?.data || []);

const INITIAL_FORM = {
  name: '',
  employeeId: '',
  departmentId: '',
  maxHoursPerDay: 6,
  maxHoursPerWeek: 24,
  maxConsecutivePeriods: 3,
  requiresBreak: true,
  minBreaksPerDay: 1,
  minBreakDurationMinutes: 30,
};

const FacultyManager = () => {
  const [faculties, setFaculties] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [pendingDelete, setPendingDelete] = useState(null);

  const { role } = useAuth();
  const canWrite = role === 'ADMIN';
  const navigate = useNavigate();

  const [formData, setFormData] = useState(INITIAL_FORM);

  const fetchData = useCallback(async () => {
    setIsLoading(true);
    try {
      const [facRes, depRes, subRes] = await Promise.all([
        facultyApi.getFaculty(),
        academicApi.getDepartments(),
        subjectApi.getSubjects().catch(() => []),
      ]);
      setFaculties(unwrap(facRes));
      setDepartments(unwrap(depRes));
      setSubjects(unwrap(subRes));
    } catch (err) {
      toast.error(err.message || 'Failed to fetch data');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const subjectsByFaculty = useMemo(() => {
    const map = new Map();
    for (const sub of subjects) {
      for (const f of sub.eligibleFacultyIds || []) {
        const fid = f._id || f;
        if (!map.has(fid)) map.set(fid, []);
        map.get(fid).push(sub.code || sub.name);
      }
    }
    return map;
  }, [subjects]);

  const openAddModal = () => {
    setEditingId(null);
    setFormData({
      ...INITIAL_FORM,
      departmentId: departments[0]?._id || '',
    });
    setIsModalOpen(true);
  };

  const openEditModal = (faculty) => {
    setEditingId(faculty._id);
    setFormData({
      name: faculty.name || '',
      employeeId: faculty.employeeId || '',
      departmentId: faculty.departmentId?._id || faculty.departmentId || departments[0]?._id || '',
      maxHoursPerDay: faculty.maxHoursPerDay ?? 6,
      maxHoursPerWeek: faculty.maxHoursPerWeek ?? 24,
      maxConsecutivePeriods: faculty.maxConsecutivePeriods ?? 3,
      requiresBreak: faculty.requiresBreak ?? true,
      minBreaksPerDay: faculty.minBreaksPerDay ?? 1,
      minBreakDurationMinutes: faculty.minBreakDurationMinutes ?? 30,
    });
    setIsModalOpen(true);
  };

  const handleInputChange = (e) => {
    const { name, value, type, checked } = e.target;
    setFormData((prev) => ({
      ...prev,
      [name]:
        type === 'checkbox'
          ? checked
          : ['maxHoursPerDay', 'maxHoursPerWeek', 'maxConsecutivePeriods', 'minBreaksPerDay', 'minBreakDurationMinutes'].includes(name)
            ? Number(value)
            : value,
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      if (editingId) {
        await facultyApi.updateFaculty(editingId, formData);
        toast.success('Faculty updated successfully');
      } else {
        await facultyApi.createFaculty(formData);
        toast.success('Faculty added successfully');
      }
      setIsModalOpen(false);
      fetchData();
    } catch (err) {
      toast.error(err.message || 'Failed to save faculty');
    }
  };

  const handleDelete = (faculty) => {
    setPendingDelete(faculty);
  };

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    try {
      await facultyApi.deleteFaculty(pendingDelete._id);
      toast.success('Faculty deleted successfully');
      setPendingDelete(null);
      fetchData();
    } catch (err) {
      toast.error(err.message || 'Failed to delete faculty');
    }
  };

  const handleAvailability = (faculty) => {
    navigate(
      `/faculty/availability?id=${faculty._id}&name=${encodeURIComponent(faculty.name)}&empId=${encodeURIComponent(faculty.employeeId)}`
    );
  };

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <div className="flex flex-wrap justify-between items-center gap-4 mb-6">
        <h2 className="text-3xl font-bold text-white">Faculty Manager</h2>
        {canWrite ? (
          <button
            type="button"
            onClick={openAddModal}
            className="bg-blue-600 hover:bg-blue-500 text-white font-medium px-4 py-2 rounded-lg transition-colors shadow-lg shadow-blue-500/20"
          >
            + Add Faculty
          </button>
        ) : (
          <span className="px-3 py-1 rounded-full text-xs font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/30">
            Read-Only View
          </span>
        )}
      </div>

      <div className="bg-gray-800 rounded-xl border border-gray-700 shadow-xl overflow-hidden">
        {isLoading ? (
          <div className="p-8 text-center text-gray-400">Loading...</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm text-gray-400">
              <thead className="bg-gray-900/50 text-gray-300 text-xs uppercase border-b border-gray-700">
                <tr>
                  <th className="px-6 py-4 font-semibold">Name</th>
                  <th className="px-6 py-4 font-semibold">Emp ID</th>
                  <th className="px-6 py-4 font-semibold">Department</th>
                  <th className="px-6 py-4 font-semibold">Workload & Breaks</th>
                  <th className="px-6 py-4 font-semibold">Subjects</th>
                  <th className="px-6 py-4 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-700">
                {faculties.map((f) => {
                  const taught = subjectsByFaculty.get(f._id) || [];
                  return (
                    <tr key={f._id} className="hover:bg-gray-700/30 transition-colors">
                      <td className="px-6 py-4 font-medium text-white">{f.name}</td>
                      <td className="px-6 py-4">{f.employeeId}</td>
                      <td className="px-6 py-4">
                        <span className="px-2 py-1 bg-gray-900 border border-gray-600 rounded text-xs text-blue-400 font-semibold">
                          {f.departmentId?.name || 'Unknown'}
                        </span>
                      </td>
                      <td className="px-6 py-4 text-xs">
                        <div>
                          {f.maxHoursPerDay} hrs/day · {f.maxHoursPerWeek} hrs/wk
                        </div>
                        <div className="text-gray-500">
                          Max {f.maxConsecutivePeriods ?? 3} consec ·{' '}
                          {f.requiresBreak !== false ? `Min ${f.minBreaksPerDay ?? 1} break(s)` : 'No break req'}
                        </div>
                      </td>
                      <td className="px-6 py-4 text-xs text-gray-300">
                        {taught.length > 0 ? taught.join(', ') : <span className="text-gray-500">None</span>}
                      </td>
                      <td className="px-6 py-4 text-right space-x-3">
                        {canWrite && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditModal(f)}
                              className="text-blue-400 hover:text-blue-300 font-medium"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDelete(f)}
                              className="text-red-400 hover:text-red-300 font-medium"
                            >
                              Delete
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => handleAvailability(f)}
                          className="text-cyan-400 hover:text-cyan-300 font-medium"
                        >
                          Availability
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {faculties.length === 0 && (
                  <tr>
                    <td colSpan="6" className="px-6 py-8 text-center text-gray-500">
                      No faculty found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={editingId ? 'Edit Faculty' : 'Add New Faculty'}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium text-gray-400 mb-1">Name</label>
              <input
                required
                type="text"
                name="name"
                value={formData.name}
                onChange={handleInputChange}
                className="w-full bg-gray-900 border border-gray-700 rounded-lg px-4 py-2 text-white"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-400 mb-1">Employee ID</label>
              <input
                required
                type="text"
                name="employeeId"
                value={formData.employeeId}
                onChange={handleInputChange}
                className="w-full bg-gray-900 border border-gray-700 rounded-lg px-4 py-2 text-white"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-400 mb-1">Department</label>
            <select
              required
              name="departmentId"
              value={formData.departmentId}
              onChange={handleInputChange}
              className="w-full bg-gray-900 border border-gray-700 rounded-lg px-4 py-2 text-white"
            >
              <option value="">Select Department</option>
              {departments.map((d) => (
                <option key={d._id} value={d._id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-sm font-medium text-gray-400 mb-1">Max Hrs/Day</label>
              <input
                required
                type="number"
                name="maxHoursPerDay"
                min="1"
                max="12"
                value={formData.maxHoursPerDay}
                onChange={handleInputChange}
                className="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-white"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-400 mb-1">Max Hrs/Week</label>
              <input
                required
                type="number"
                name="maxHoursPerWeek"
                min="1"
                max="60"
                value={formData.maxHoursPerWeek}
                onChange={handleInputChange}
                className="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-white"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-400 mb-1">Max Consecutive</label>
              <input
                type="number"
                name="maxConsecutivePeriods"
                min="1"
                max="12"
                value={formData.maxConsecutivePeriods}
                onChange={handleInputChange}
                className="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3 items-center">
            <label className="flex items-center gap-2 text-xs text-gray-300 pt-4">
              <input
                type="checkbox"
                name="requiresBreak"
                checked={formData.requiresBreak}
                onChange={handleInputChange}
              />
              <span>Requires Break</span>
            </label>
            <div>
              <label className="block text-xs font-medium text-gray-400 mb-1">Min Breaks/Day</label>
              <input
                type="number"
                name="minBreaksPerDay"
                min="0"
                max="6"
                value={formData.minBreaksPerDay}
                onChange={handleInputChange}
                className="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-white text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-400 mb-1">Min Break (min)</label>
              <input
                type="number"
                name="minBreakDurationMinutes"
                min="0"
                max="180"
                value={formData.minBreakDurationMinutes}
                onChange={handleInputChange}
                className="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-white text-sm"
              />
            </div>
          </div>

          <div className="pt-4 flex justify-end space-x-3">
            <button
              type="button"
              onClick={() => setIsModalOpen(false)}
              className="px-4 py-2 text-gray-400 hover:text-white transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="bg-blue-600 hover:bg-blue-500 text-white px-6 py-2 rounded-lg transition-colors shadow-lg shadow-blue-500/20"
            >
              Save
            </button>
          </div>
        </form>
      </Modal>
      <ConfirmDialog
        isOpen={Boolean(pendingDelete)}
        title="Delete Faculty Member"
        message={`Delete faculty member "${pendingDelete?.name}"?`}
        onConfirm={confirmDelete}
        onCancel={() => setPendingDelete(null)}
      />
    </div>
  );
};

export default FacultyManager;
