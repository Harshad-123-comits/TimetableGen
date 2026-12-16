import React, { useState, useEffect } from 'react';
import toast from 'react-hot-toast';
import Modal from '../components/common/Modal';
import { academicApi } from '../services/entityApi';

const AcademicHierarchy = () => {
  const [loading, setLoading] = useState(true);
  const [hierarchy, setHierarchy] = useState([]);
  const [activeYear, setActiveYear] = useState(null);
  const [years, setYears] = useState([]);

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalConfig, setModalConfig] = useState({ type: '', parent: null });
  const [formData, setFormData] = useState({});

  const fetchData = async (currentYearId = null) => {
    try {
      setLoading(true);
      const yearsRes = await academicApi.getYears();
      const allYears = yearsRes.data || [];
      setYears(allYears);

      let yearId = currentYearId;
      if (!yearId && allYears.length > 0) {
        yearId = allYears[0]._id;
        setActiveYear(allYears[0]);
      }

      if (!yearId) {
        setLoading(false);
        // Prompt to create year if none exist
        openModal('AcademicYear');
        return;
      }

      const [deptRes, semRes, divRes, batchRes] = await Promise.all([
        academicApi.getDepartments(),
        academicApi.getSemesters(yearId),
        academicApi.getDivisions(),
        academicApi.getBatches()
      ]);

      const departments = deptRes.data || [];
      const semesters = semRes.data || [];
      const divisions = divRes.data || [];
      const batches = batchRes.data || [];

      // Build Tree
      const tree = departments.map(dept => ({
        ...dept,
        id: dept._id,
        type: 'Department',
        children: semesters.map(sem => ({
          ...sem,
          id: `${dept._id}-${sem._id}`,
          realId: sem._id,
          type: 'Semester',
          deptId: dept._id,
          children: divisions
            .filter(div => {
              const dId = div.department?._id || div.department;
              const sId = div.semester?._id || div.semester;
              return dId === dept._id && sId === sem._id;
            })
            .map(div => ({
              ...div,
              id: div._id,
              type: 'Division',
              children: batches
                .filter(b => {
                  const divId = b.division?._id || b.division;
                  return divId === div._id;
                })
                .map(b => ({
                  ...b,
                  id: b._id,
                  type: 'Batch'
                }))
            }))
        }))
      }));

      setHierarchy(tree);
    } catch (error) {
      toast.error('Failed to fetch hierarchy data');
      console.error(error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const openModal = (type, parent = null) => {
    setModalConfig({ type, parent });
    setFormData({});
    setIsModalOpen(true);
  };

  const handleInputChange = (e) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      const { type, parent } = modalConfig;
      let payload = { ...formData };

      if (type === 'AcademicYear') {
        if (!payload.name) return toast.error('Name is required');
        const res = await academicApi.createYear(payload);
        toast.success('Academic Year created!');
        setIsModalOpen(false);
        setActiveYear(res);
        fetchData(res._id);
        return;
      }

      if (type === 'Department') {
        if (!payload.name || !payload.code) return toast.error('Name and Code are required');
        await academicApi.createDepartment(payload);
        toast.success('Department created!');
      } else if (type === 'Semester') {
        if (!payload.name) return toast.error('Name is required');
        if (!activeYear) return toast.error('No active Academic Year');
        payload.academicYearId = activeYear._id;
        await academicApi.createSemester(payload);
        toast.success('Semester created!');
      } else if (type === 'Division') {
        if (!payload.name) return toast.error('Name is required');
        payload.departmentId = parent.deptId;
        payload.semesterId = parent.realId;
        await academicApi.createDivision(payload);
        toast.success('Division created!');
      } else if (type === 'Batch') {
        if (!payload.name) return toast.error('Name is required');
        payload.divisionId = parent.id; // parent is division
        await academicApi.createBatch(payload);
        toast.success('Batch created!');
      }

      setIsModalOpen(false);
      fetchData(activeYear?._id);
      } catch (error) {
        toast.error(error.message || `Failed to create ${modalConfig.type}`);
      }
  };

  const renderNode = (node) => (
    <div key={node.id} className="ml-6 mt-4 border-l-2 border-gray-700 pl-6">
      <div className="flex items-center space-x-3 bg-gray-800 p-3 rounded-lg border border-gray-700 w-96 hover:border-blue-500 transition-colors cursor-pointer">
        <span className="text-xs font-semibold px-2 py-1 rounded bg-gray-900 text-blue-400 border border-gray-700">
          {node.type}
        </span>
        <span className="text-gray-200 font-medium">
          {node.name} {node.code ? `(${node.code})` : ''}
        </span>
      </div>
      {node.children && node.children.map(renderNode)}
      
      {node.type !== 'Batch' && (
        <button 
          onClick={() => {
            const nextType = node.type === 'Department' ? 'Semester' : node.type === 'Semester' ? 'Division' : 'Batch';
            openModal(nextType, node);
          }}
          className="ml-6 mt-2 text-xs text-gray-500 hover:text-blue-400 flex items-center transition-colors"
        >
          + Add {node.type === 'Department' ? 'Semester' : node.type === 'Semester' ? 'Division' : 'Batch'}
        </button>
      )}
    </div>
  );

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div className="flex justify-between items-center mb-8">
        <div>
          <h2 className="text-3xl font-bold text-white">Academic Hierarchy</h2>
          {activeYear && (
            <p className="text-gray-400 mt-2">Active Year: {activeYear.name}</p>
          )}
        </div>
        <div className="space-x-4">
          <button 
            onClick={() => openModal('AcademicYear')}
            className="bg-gray-700 hover:bg-gray-600 text-white font-medium px-4 py-2 rounded-lg transition-colors"
          >
            + New Year
          </button>
          <button 
            onClick={() => openModal('Department')}
            className="bg-blue-600 hover:bg-blue-500 text-white font-medium px-4 py-2 rounded-lg transition-colors shadow-lg shadow-blue-500/20"
          >
            + Add Department
          </button>
        </div>
      </div>

      <div className="bg-gray-900 p-6 rounded-xl border border-gray-800">
        <h3 className="text-xl font-semibold text-gray-300 mb-6">
          Current Structure {activeYear ? `(${activeYear.name})` : ''}
        </h3>
        
        {loading ? (
          <div className="text-gray-400">Loading hierarchy...</div>
        ) : hierarchy.length === 0 ? (
          <div className="text-gray-500 italic">No departments found. Add one to get started.</div>
        ) : (
          <div className="-ml-6">
            {hierarchy.map(renderNode)}
          </div>
        )}
      </div>

      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={`Add ${modalConfig.type}`}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-300 mb-1">
              Name
            </label>
            <input
              type="text"
              name="name"
              value={formData.name || ''}
              onChange={handleInputChange}
              className="w-full bg-gray-800 border border-gray-700 rounded-lg px-4 py-2 text-white focus:outline-none focus:border-blue-500"
              placeholder={`Enter ${modalConfig.type} name`}
              required
            />
          </div>
          
          {modalConfig.type === 'Department' && (
            <div>
              <label className="block text-sm font-medium text-gray-300 mb-1">
                Code
              </label>
              <input
                type="text"
                name="code"
                value={formData.code || ''}
                onChange={handleInputChange}
                className="w-full bg-gray-800 border border-gray-700 rounded-lg px-4 py-2 text-white focus:outline-none focus:border-blue-500"
                placeholder="e.g. CSE"
                required
              />
            </div>
          )}

          <div className="flex justify-end space-x-3 pt-4">
            <button
              type="button"
              onClick={() => setIsModalOpen(false)}
              className="px-4 py-2 rounded-lg text-gray-400 hover:text-white transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="bg-blue-600 hover:bg-blue-500 text-white px-4 py-2 rounded-lg transition-colors"
            >
              Create
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export default AcademicHierarchy;
