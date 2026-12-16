import React, { useState, useEffect } from 'react';
import toast from 'react-hot-toast';
import Modal from '../components/common/Modal';
import ConfirmDialog from '../components/common/ConfirmDialog';
import { subjectApi, academicApi, facultyApi, resourceApi } from '../services/entityApi';
import { useAuth } from '../context/AuthContext';

const unwrap = (res) => (Array.isArray(res) ? res : res?.data || []);

const INITIAL_FORM = {
  name: '',
  code: '',
  departmentId: '',
  semesterId: '',
  divisionId: '',
  batchId: '',
  year: '',
  type: 'THEORY',
  requiredPeriodsPerWeek: 4,
  periodsPerSession: 1,
  eligibleFacultyIds: [],
  requiredResourceTypeId: '',
  minimumCapacity: 60,
  laboratoryMandatory: false,
  minimumWorkstations: 0,
  isElective: false,
  electiveGroup: '',
  isShared: false,
  sharedDivisionIds: [],
  allowCrossDepartmentFaculty: false,
  allowCrossDepartmentResources: false,
};

const SubjectManager = () => {
  const { role } = useAuth();
  const canWrite = role === 'ADMIN';

  const [subjects, setSubjects] = useState([]);
  const [loading, setLoading] = useState(true);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [pendingDeleteId, setPendingDeleteId] = useState(null);

  const [departments, setDepartments] = useState([]);
  const [semesters, setSemesters] = useState([]);
  const [divisions, setDivisions] = useState([]);
  const [batches, setBatches] = useState([]);
  const [facultyList, setFacultyList] = useState([]);
  const [resourceTypes, setResourceTypes] = useState([]);

  const [formData, setFormData] = useState(INITIAL_FORM);

  const fetchData = async () => {
    try {
      setLoading(true);
      const [subsRes, deptsRes, semsRes, divsRes, batchesRes, facRes, rtRes] = await Promise.all([
        subjectApi.getSubjects(),
        academicApi.getDepartments(),
        academicApi.getSemesters(),
        academicApi.getDivisions(),
        academicApi.getBatches(),
        facultyApi.getFaculty(),
        resourceApi.getResourceTypes(),
      ]);
      setSubjects(unwrap(subsRes));
      setDepartments(unwrap(deptsRes));
      setSemesters(unwrap(semsRes));
      setDivisions(unwrap(divsRes));
      setBatches(unwrap(batchesRes));
      setFacultyList(unwrap(facRes));
      setResourceTypes(unwrap(rtRes));
    } catch (err) {
      toast.error(err?.message || 'Failed to fetch data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const handleInputChange = (e) => {
    const { name, value, type, checked } = e.target;
    setFormData((prev) => ({
      ...prev,
      [name]:
        type === 'checkbox'
          ? checked
          : ['requiredPeriodsPerWeek', 'periodsPerSession', 'minimumCapacity', 'minimumWorkstations'].includes(name)
            ? Number(value)
            : value,
    }));
  };

  const toggleIdInArray = (field, id) => {
    setFormData((prev) => {
      const current = prev[field] || [];
      const next = current.includes(id) ? current.filter((x) => x !== id) : [...current, id];
      return { ...prev, [field]: next };
    });
  };

  const handleAdd = () => {
    setEditingId(null);
    setFormData(INITIAL_FORM);
    setIsModalOpen(true);
  };

  const handleEdit = (sub) => {
    setEditingId(sub._id);
    setFormData({
      ...INITIAL_FORM,
      name: sub.name,
      code: sub.code,
      departmentId: sub.departmentId?._id || sub.departmentId || '',
      semesterId: sub.semesterId?._id || sub.semesterId || '',
      divisionId: sub.divisionId?._id || sub.divisionId || '',
      batchId: sub.batchId?._id || sub.batchId || '',
      year: sub.year || '',
      type: sub.type,
      requiredPeriodsPerWeek: sub.requiredPeriodsPerWeek,
      periodsPerSession: sub.periodsPerSession,
      eligibleFacultyIds: (sub.eligibleFacultyIds || []).map((f) => f._id || f),
      requiredResourceTypeId: sub.requiredResourceTypeId?._id || sub.requiredResourceTypeId || '',
      minimumCapacity: sub.minimumCapacity ?? 60,
      laboratoryMandatory: Boolean(sub.laboratoryMandatory),
      minimumWorkstations: sub.minimumWorkstations ?? 0,
      isElective: Boolean(sub.isElective),
      electiveGroup: sub.electiveGroup || '',
      isShared: Boolean(sub.isShared),
      sharedDivisionIds: (sub.sharedDivisionIds || []).map((d) => d._id || d),
      allowCrossDepartmentFaculty: Boolean(sub.allowCrossDepartmentFaculty),
      allowCrossDepartmentResources: Boolean(sub.allowCrossDepartmentResources),
    });
    setIsModalOpen(true);
  };

  const handleDelete = (id) => {
    setPendingDeleteId(id);
  };

  const confirmDelete = async () => {
    if (!pendingDeleteId) return;
    try {
      await subjectApi.deleteSubject(pendingDeleteId);
      toast.success('Subject deleted successfully');
      setPendingDeleteId(null);
      fetchData();
    } catch (err) {
      toast.error(err?.message || 'Failed to delete subject');
      setPendingDeleteId(null);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!formData.eligibleFacultyIds || formData.eligibleFacultyIds.length === 0) {
      toast.error('Please select at least one eligible faculty member.');
      return;
    }
    try {
      const payload = { ...formData };
      if (!payload.batchId) delete payload.batchId;
      if (!payload.requiredResourceTypeId) delete payload.requiredResourceTypeId;
      if (!payload.year) delete payload.year;
      if (!payload.electiveGroup) delete payload.electiveGroup;

      if (editingId) {
        await subjectApi.updateSubject(editingId, payload);
        toast.success('Subject updated successfully');
      } else {
        await subjectApi.createSubject(payload);
        toast.success('Subject created successfully');
      }
      setIsModalOpen(false);
      fetchData();
    } catch (error) {
      toast.error(error.message || 'Operation failed');
    }
  };

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <div className="flex flex-wrap justify-between items-center gap-4 mb-6">
        <div>
          <h2 className="text-3xl font-bold text-white">Subject & Session Manager</h2>
          <p className="text-gray-400 mt-1">
            Configure subject workload, lab block lengths, electives, shared classes, and eligible faculty.
          </p>
        </div>
        {canWrite ? (
          <button
            type="button"
            onClick={handleAdd}
            className="bg-blue-600 hover:bg-blue-500 text-white font-medium px-4 py-2 rounded-lg transition-colors shadow-lg shadow-blue-500/20"
          >
            + Add Subject
          </button>
        ) : (
          <span className="px-3 py-1 rounded-full text-xs font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/30">
            Read-Only View
          </span>
        )}
      </div>

      <div className="bg-gray-800 rounded-xl border border-gray-700 shadow-xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-gray-400">Loading subjects...</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm text-gray-400">
              <thead className="bg-gray-900/50 text-gray-300 text-xs uppercase border-b border-gray-700">
                <tr>
                  <th className="px-6 py-4 font-semibold">Subject</th>
                  <th className="px-6 py-4 font-semibold">Code</th>
                  <th className="px-6 py-4 font-semibold">Type / Flags</th>
                  <th className="px-6 py-4 font-semibold">Target</th>
                  <th className="px-6 py-4 font-semibold">Workload</th>
                  <th className="px-6 py-4 font-semibold">Faculty</th>
                  {canWrite && <th className="px-6 py-4 font-semibold text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-700">
                {subjects.map((sub) => (
                  <tr key={sub._id} className="hover:bg-gray-700/30 transition-colors">
                    <td className="px-6 py-4 font-medium text-white">{sub.name}</td>
                    <td className="px-6 py-4">{sub.code}</td>
                    <td className="px-6 py-4 space-y-1">
                      <span
                        className={`inline-block px-2 py-1 border rounded text-xs font-semibold ${
                          sub.type === 'THEORY'
                            ? 'bg-blue-900/30 text-blue-400 border-blue-800'
                            : sub.type === 'PRACTICAL'
                              ? 'bg-purple-900/30 text-purple-400 border-purple-800'
                              : 'bg-gray-800 text-gray-300 border-gray-700'
                        }`}
                      >
                        {sub.type}
                      </span>
                      <div className="flex flex-wrap gap-1">
                        {sub.isElective && (
                          <span className="px-1.5 py-0.5 text-[10px] rounded bg-amber-500/15 text-amber-300">
                            Elective
                          </span>
                        )}
                        {sub.isShared && (
                          <span className="px-1.5 py-0.5 text-[10px] rounded bg-cyan-500/15 text-cyan-300">
                            Shared
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-6 py-4">
                      <div className="text-white mb-0.5">
                        {sub.departmentId?.code || 'Dept'} / {sub.semesterId?.name || 'Sem'}
                        {sub.year ? ` / ${sub.year}` : ''}
                      </div>
                      <div className="text-xs text-gray-500">
                        {sub.divisionId?.name || 'Div'} {sub.batchId ? `(${sub.batchId?.name})` : ''}
                      </div>
                    </td>
                    <td className="px-6 py-4">
                      <div>{sub.requiredPeriodsPerWeek} periods/wk</div>
                      <div className="text-xs text-gray-500">{sub.periodsPerSession} periods/session</div>
                    </td>
                    <td className="px-6 py-4 text-xs text-gray-300">
                      {(sub.eligibleFacultyIds || []).map((f) => f.name || f).join(', ') || (
                        <span className="text-red-400">None assigned</span>
                      )}
                    </td>
                    {canWrite && (
                      <td className="px-6 py-4 text-right space-x-3">
                        <button
                          type="button"
                          onClick={() => handleEdit(sub)}
                          className="text-blue-400 hover:text-blue-300 font-medium"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(sub._id)}
                          className="text-red-400 hover:text-red-300 font-medium"
                        >
                          Delete
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
                {subjects.length === 0 && (
                  <tr>
                    <td colSpan={canWrite ? 7 : 6} className="px-6 py-8 text-center text-gray-500">
                      No subjects found. Click "Add Subject" to create one.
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
        title={editingId ? 'Edit Subject' : 'Add Subject'}
      >
        <form onSubmit={handleSubmit} className="space-y-4 max-h-[75vh] overflow-y-auto pr-1">
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1">
              <label className="text-sm text-gray-400">Name</label>
              <input
                required
                name="name"
                value={formData.name}
                onChange={handleInputChange}
                className="w-full bg-gray-900 border border-gray-700 rounded-lg px-4 py-2 text-white focus:outline-none focus:border-blue-500"
                placeholder="e.g. Database Management"
              />
            </div>
            <div className="space-y-1">
              <label className="text-sm text-gray-400">Code</label>
              <input
                required
                name="code"
                value={formData.code}
                onChange={handleInputChange}
                className="w-full bg-gray-900 border border-gray-700 rounded-lg px-4 py-2 text-white focus:outline-none focus:border-blue-500"
                placeholder="e.g. CS301"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1">
              <label className="text-sm text-gray-400">Department</label>
              <select
                required
                name="departmentId"
                value={formData.departmentId}
                onChange={handleInputChange}
                className="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-white text-sm"
              >
                <option value="">Select Dept</option>
                {departments.map((d) => (
                  <option key={d._id} value={d._id}>
                    {d.name} ({d.code})
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-sm text-gray-400">Semester</label>
              <select
                required
                name="semesterId"
                value={formData.semesterId}
                onChange={handleInputChange}
                className="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-white text-sm"
              >
                <option value="">Select Sem</option>
                {semesters.map((s) => (
                  <option key={s._id} value={s._id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-sm text-gray-400">Study Year</label>
              <input
                name="year"
                value={formData.year}
                onChange={handleInputChange}
                className="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-white text-sm"
                placeholder="e.g. 3rd Year"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1">
              <label className="text-sm text-gray-400">Division</label>
              <select
                required
                name="divisionId"
                value={formData.divisionId}
                onChange={handleInputChange}
                className="w-full bg-gray-900 border border-gray-700 rounded-lg px-4 py-2 text-white"
              >
                <option value="">Select Division</option>
                {divisions.map((d) => (
                  <option key={d._id} value={d._id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-sm text-gray-400">Batch (Optional)</label>
              <select
                name="batchId"
                value={formData.batchId}
                onChange={handleInputChange}
                className="w-full bg-gray-900 border border-gray-700 rounded-lg px-4 py-2 text-white"
              >
                <option value="">Whole Division</option>
                {batches.map((b) => (
                  <option key={b._id} value={b._id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1">
              <label className="text-sm text-gray-400">Session Type</label>
              <select
                required
                name="type"
                value={formData.type}
                onChange={handleInputChange}
                className="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-white text-sm"
              >
                <option value="THEORY">THEORY</option>
                <option value="PRACTICAL">PRACTICAL</option>
                <option value="TUTORIAL">TUTORIAL</option>
                <option value="SEMINAR">SEMINAR</option>
                <option value="PROJECT">PROJECT</option>
                <option value="ACTIVITY">ACTIVITY</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-sm text-gray-400">Periods / Week</label>
              <input
                required
                type="number"
                min="1"
                name="requiredPeriodsPerWeek"
                value={formData.requiredPeriodsPerWeek}
                onChange={handleInputChange}
                className="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-white text-sm"
              />
            </div>
            <div className="space-y-1">
              <label className="text-sm text-gray-400">Block Length (Periods)</label>
              <input
                required
                type="number"
                min="1"
                name="periodsPerSession"
                value={formData.periodsPerSession}
                onChange={handleInputChange}
                className="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-white text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1">
              <label className="text-sm text-gray-400">Resource Type</label>
              <select
                name="requiredResourceTypeId"
                value={formData.requiredResourceTypeId}
                onChange={handleInputChange}
                className="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-white text-sm"
              >
                <option value="">Any</option>
                {resourceTypes.map((rt) => (
                  <option key={rt._id} value={rt._id}>
                    {rt.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-sm text-gray-400">Min Capacity</label>
              <input
                type="number"
                min="1"
                name="minimumCapacity"
                value={formData.minimumCapacity}
                onChange={handleInputChange}
                className="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-white text-sm"
              />
            </div>
            <div className="space-y-1">
              <label className="text-sm text-gray-400">Min Workstations</label>
              <input
                type="number"
                min="0"
                name="minimumWorkstations"
                value={formData.minimumWorkstations}
                onChange={handleInputChange}
                className="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-white text-sm"
              />
            </div>
          </div>

          {/* Flags: Elective, Shared, Cross-dept */}
          <div className="grid grid-cols-2 gap-2 pt-1 text-xs text-gray-300">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                name="laboratoryMandatory"
                checked={formData.laboratoryMandatory}
                onChange={handleInputChange}
              />
              <span>Laboratory Mandatory</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                name="isElective"
                checked={formData.isElective}
                onChange={handleInputChange}
              />
              <span>Elective Subject</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                name="isShared"
                checked={formData.isShared}
                onChange={handleInputChange}
              />
              <span>Shared / Combined Class</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                name="allowCrossDepartmentFaculty"
                checked={formData.allowCrossDepartmentFaculty}
                onChange={handleInputChange}
              />
              <span>Cross-Dept Faculty Allowed</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                name="allowCrossDepartmentResources"
                checked={formData.allowCrossDepartmentResources}
                onChange={handleInputChange}
              />
              <span>Cross-Dept Rooms Allowed</span>
            </label>
          </div>

          {formData.isElective && (
            <div className="space-y-1">
              <label className="text-sm text-gray-400">Elective Group</label>
              <input
                name="electiveGroup"
                value={formData.electiveGroup}
                onChange={handleInputChange}
                className="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-white text-sm"
                placeholder="e.g. Open Elective 1"
              />
            </div>
          )}

          {/* Eligible Faculty multi-select */}
          <div className="space-y-1">
            <label className="text-sm text-gray-400 block">Eligible Faculty</label>
            <div className="max-h-32 overflow-y-auto bg-gray-900 border border-gray-700 rounded-lg p-2 space-y-1">
              {facultyList.map((f) => (
                <label key={f._id} className="flex items-center gap-2 text-xs text-gray-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={(formData.eligibleFacultyIds || []).includes(f._id)}
                    onChange={() => toggleIdInArray('eligibleFacultyIds', f._id)}
                  />
                  <span>
                    {f.name} ({f.employeeId})
                  </span>
                </label>
              ))}
              {facultyList.length === 0 && (
                <span className="text-xs text-gray-500">No faculty configured yet.</span>
              )}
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
              className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-lg transition-colors shadow-lg shadow-blue-500/20"
            >
              {editingId ? 'Save Changes' : 'Create Subject'}
            </button>
          </div>
        </form>
      </Modal>
      <ConfirmDialog
        isOpen={Boolean(pendingDeleteId)}
        title="Delete Subject"
        message="Are you sure you want to delete this subject?"
        onConfirm={confirmDelete}
        onCancel={() => setPendingDeleteId(null)}
      />
    </div>
  );
};

export default SubjectManager;
