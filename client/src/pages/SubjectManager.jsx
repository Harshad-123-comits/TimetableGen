import React, { useState, useEffect } from 'react';
import toast from 'react-hot-toast';
import Modal from '../components/common/Modal';
import ConfirmDialog from '../components/common/ConfirmDialog';
import { subjectApi, academicApi } from '../services/entityApi';

const SubjectManager = () => {
  const [subjects, setSubjects] = useState([]);
  const [loading, setLoading] = useState(true);
  
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [pendingDeleteId, setPendingDeleteId] = useState(null);
  
  // Data for dropdowns
  const [departments, setDepartments] = useState([]);
  const [semesters, setSemesters] = useState([]);
  const [divisions, setDivisions] = useState([]);
  const [batches, setBatches] = useState([]);

  const [formData, setFormData] = useState({
    name: '',
    code: '',
    departmentId: '',
    semesterId: '',
    divisionId: '',
    batchId: '',
    type: 'THEORY',
    requiredPeriodsPerWeek: 4,
    periodsPerSession: 1
  });

  const fetchData = async () => {
    try {
      setLoading(true);
      const [subsRes, deptsRes, semsRes, divsRes, batchesRes] = await Promise.all([
        subjectApi.getSubjects(),
        academicApi.getDepartments(),
        academicApi.getSemesters(),
        academicApi.getDivisions(),
        academicApi.getBatches()
      ]);
      // Assuming APIs return the array directly or in a `data` field
      setSubjects(subsRes?.data || subsRes || []);
      setDepartments(deptsRes?.data || deptsRes || []);
      setSemesters(semsRes?.data || semsRes || []);
      setDivisions(divsRes?.data || divsRes || []);
      setBatches(batchesRes?.data || batchesRes || []);
    } catch (error) {
      toast.error('Failed to fetch data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({
      ...prev,
      [name]: ['requiredPeriodsPerWeek', 'periodsPerSession'].includes(name) ? Number(value) : value
    }));
  };

  const handleAdd = () => {
    setEditingId(null);
    setFormData({
      name: '',
      code: '',
      departmentId: '',
      semesterId: '',
      divisionId: '',
      batchId: '',
      type: 'THEORY',
      requiredPeriodsPerWeek: 4,
      periodsPerSession: 1
    });
    setIsModalOpen(true);
  };

  const handleEdit = (sub) => {
    setEditingId(sub._id);
    setFormData({
      name: sub.name,
      code: sub.code,
      departmentId: sub.departmentId?._id || sub.departmentId || '',
      semesterId: sub.semesterId?._id || sub.semesterId || '',
      divisionId: sub.divisionId?._id || sub.divisionId || '',
      batchId: sub.batchId?._id || sub.batchId || '',
      type: sub.type,
      requiredPeriodsPerWeek: sub.requiredPeriodsPerWeek,
      periodsPerSession: sub.periodsPerSession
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
    } catch {
      toast.error('Failed to delete subject');
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      const payload = { ...formData };
      if (!payload.batchId) delete payload.batchId;
      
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
      <div className="flex justify-between items-center mb-8">
        <div>
          <h2 className="text-3xl font-bold text-white">Subject & Session Manager</h2>
          <p className="text-gray-400 mt-2">Configure subject workload and manage teaching sessions.</p>
        </div>
        <button 
          onClick={handleAdd}
          className="bg-blue-600 hover:bg-blue-500 text-white font-medium px-4 py-2 rounded-lg transition-colors shadow-lg shadow-blue-500/20"
        >
          + Add Subject
        </button>
      </div>

      <div className="bg-gray-800 rounded-xl border border-gray-700 shadow-xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-gray-400">Loading subjects...</div>
        ) : (
          <table className="w-full text-left text-sm text-gray-400">
            <thead className="bg-gray-900/50 text-gray-300 text-xs uppercase border-b border-gray-700">
              <tr>
                <th className="px-6 py-4 font-semibold">Subject</th>
                <th className="px-6 py-4 font-semibold">Code</th>
                <th className="px-6 py-4 font-semibold">Type</th>
                <th className="px-6 py-4 font-semibold">Target</th>
                <th className="px-6 py-4 font-semibold">Workload (per week)</th>
                <th className="px-6 py-4 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-700">
              {subjects.map((sub) => (
                <tr key={sub._id} className="hover:bg-gray-700/30 transition-colors">
                  <td className="px-6 py-4 font-medium text-white">{sub.name}</td>
                  <td className="px-6 py-4">{sub.code}</td>
                  <td className="px-6 py-4">
                    <span className={`px-2 py-1 border rounded text-xs font-semibold ${
                      sub.type === 'THEORY' ? 'bg-blue-900/30 text-blue-400 border-blue-800' : 
                      sub.type === 'PRACTICAL' ? 'bg-purple-900/30 text-purple-400 border-purple-800' :
                      'bg-gray-800 text-gray-300 border-gray-700'
                    }`}>
                      {sub.type}
                    </span>
                  </td>
                  <td className="px-6 py-4">
                    <div className="text-white mb-1">
                      {sub.departmentId?.code || 'Dept'} / {sub.semesterId?.name || 'Sem'}
                    </div>
                    <div className="text-xs text-gray-500">
                      {sub.divisionId?.name || 'Div'} {sub.batchId ? `(${sub.batchId?.name})` : ''}
                    </div>
                  </td>
                  <td className="px-6 py-4">
                    <div>Total: {sub.requiredPeriodsPerWeek} periods</div>
                    <div className="text-xs text-gray-500">{sub.periodsPerSession} periods / session</div>
                  </td>
                  <td className="px-6 py-4 text-right space-x-3">
                    <button onClick={() => handleEdit(sub)} className="text-blue-400 hover:text-blue-300 font-medium">Edit</button>
                    <button onClick={() => handleDelete(sub._id)} className="text-red-400 hover:text-red-300 font-medium">Delete</button>
                  </td>
                </tr>
              ))}
              {subjects.length === 0 && (
                <tr>
                  <td colSpan="6" className="px-6 py-8 text-center text-gray-500">
                    No subjects found. Click "Add Subject" to create one.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}
      </div>

      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={editingId ? 'Edit Subject' : 'Add Subject'}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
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

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1">
              <label className="text-sm text-gray-400">Department</label>
              <select
                required
                name="departmentId"
                value={formData.departmentId}
                onChange={handleInputChange}
                className="w-full bg-gray-900 border border-gray-700 rounded-lg px-4 py-2 text-white focus:outline-none focus:border-blue-500"
              >
                <option value="">Select Dept</option>
                {departments.map(d => <option key={d._id} value={d._id}>{d.name} ({d.code})</option>)}
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-sm text-gray-400">Semester</label>
              <select
                required
                name="semesterId"
                value={formData.semesterId}
                onChange={handleInputChange}
                className="w-full bg-gray-900 border border-gray-700 rounded-lg px-4 py-2 text-white focus:outline-none focus:border-blue-500"
              >
                <option value="">Select Sem</option>
                {semesters.map(s => <option key={s._id} value={s._id}>{s.name}</option>)}
              </select>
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
                className="w-full bg-gray-900 border border-gray-700 rounded-lg px-4 py-2 text-white focus:outline-none focus:border-blue-500"
              >
                <option value="">Select Division</option>
                {divisions.map(d => <option key={d._id} value={d._id}>{d.name}</option>)}
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-sm text-gray-400">Batch (Optional)</label>
              <select
                name="batchId"
                value={formData.batchId}
                onChange={handleInputChange}
                className="w-full bg-gray-900 border border-gray-700 rounded-lg px-4 py-2 text-white focus:outline-none focus:border-blue-500"
              >
                <option value="">Whole Division</option>
                {batches.map(b => <option key={b._id} value={b._id}>{b.name}</option>)}
              </select>
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-sm text-gray-400">Type</label>
            <select
              required
              name="type"
              value={formData.type}
              onChange={handleInputChange}
              className="w-full bg-gray-900 border border-gray-700 rounded-lg px-4 py-2 text-white focus:outline-none focus:border-blue-500"
            >
              <option value="THEORY">THEORY</option>
              <option value="PRACTICAL">PRACTICAL</option>
              <option value="TUTORIAL">TUTORIAL</option>
              <option value="SEMINAR">SEMINAR</option>
              <option value="PROJECT">PROJECT</option>
              <option value="ACTIVITY">ACTIVITY</option>
            </select>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1">
              <label className="text-sm text-gray-400">Periods / Week</label>
              <input
                required
                type="number"
                min="1"
                name="requiredPeriodsPerWeek"
                value={formData.requiredPeriodsPerWeek}
                onChange={handleInputChange}
                className="w-full bg-gray-900 border border-gray-700 rounded-lg px-4 py-2 text-white focus:outline-none focus:border-blue-500"
              />
            </div>
            <div className="space-y-1">
              <label className="text-sm text-gray-400">Periods / Session</label>
              <input
                required
                type="number"
                min="1"
                name="periodsPerSession"
                value={formData.periodsPerSession}
                onChange={handleInputChange}
                className="w-full bg-gray-900 border border-gray-700 rounded-lg px-4 py-2 text-white focus:outline-none focus:border-blue-500"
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
