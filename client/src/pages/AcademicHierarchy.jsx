import React, { useState, useEffect } from 'react';
import toast from 'react-hot-toast';
import Modal from '../components/common/Modal';
import ConfirmDialog from '../components/common/ConfirmDialog';
import { academicApi } from '../services/entityApi';

const unwrapList = (res) => (Array.isArray(res) ? res : res?.data || []);

const AcademicHierarchy = () => {
  const [loading, setLoading] = useState(true);
  const [hierarchy, setHierarchy] = useState([]);
  const [activeYear, setActiveYear] = useState(null);
  const [years, setYears] = useState([]);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalConfig, setModalConfig] = useState({ type: '', parent: null, editingNode: null });
  const [formData, setFormData] = useState({});
  const [pendingDeleteNode, setPendingDeleteNode] = useState(null);

  const fetchData = async (currentYearId = null) => {
    try {
      setLoading(true);
      const yearsRes = await academicApi.getYears();
      const allYears = unwrapList(yearsRes);
      setYears(allYears);

      let yearObj = currentYearId
        ? allYears.find((y) => y._id === currentYearId) || allYears[0]
        : allYears[0];
      setActiveYear(yearObj || null);

      if (!yearObj) {
        setHierarchy([]);
        setLoading(false);
        return;
      }

      const [deptRes, semRes, divRes, batchRes] = await Promise.all([
        academicApi.getDepartments(),
        academicApi.getSemesters(yearObj._id),
        academicApi.getDivisions(),
        academicApi.getBatches(),
      ]);

      const departments = unwrapList(deptRes);
      const semesters = unwrapList(semRes);
      const divisions = unwrapList(divRes);
      const batches = unwrapList(batchRes);

      const tree = departments.map((dept) => ({
        ...dept,
        id: dept._id,
        realId: dept._id,
        type: 'Department',
        children: semesters.map((sem) => ({
          ...sem,
          id: `${dept._id}-${sem._id}`,
          realId: sem._id,
          type: 'Semester',
          deptId: dept._id,
          children: divisions
            .filter((div) => {
              const dId = div.departmentId?._id || div.departmentId || div.department?._id || div.department;
              const sId = div.semesterId?._id || div.semesterId || div.semester?._id || div.semester;
              return dId === dept._id && sId === sem._id;
            })
            .map((div) => ({
              ...div,
              id: div._id,
              realId: div._id,
              type: 'Division',
              children: batches
                .filter((b) => {
                  const divId = b.divisionId?._id || b.divisionId || b.division?._id || b.division;
                  return divId === div._id;
                })
                .map((b) => ({
                  ...b,
                  id: b._id,
                  realId: b._id,
                  type: 'Batch',
                })),
            })),
        })),
      }));

      setHierarchy(tree);
    } catch (error) {
      toast.error(error.message || 'Failed to fetch hierarchy data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const openModal = (type, parent = null, editingNode = null) => {
    setModalConfig({ type, parent, editingNode });
    setFormData(
      editingNode
        ? { name: editingNode.name || '', code: editingNode.code || '', year: editingNode.year || '' }
        : {}
    );
    setIsModalOpen(true);
  };

  const handleInputChange = (e) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
  };

  const handleDeleteNode = (node) => {
    setPendingDeleteNode(node);
  };

  const confirmDeleteNode = async () => {
    const node = pendingDeleteNode;
    if (!node) return;
    try {
      const targetId = node.realId || node._id || node.id;
      if (node.type === 'AcademicYear') await academicApi.deleteYear(targetId);
      else if (node.type === 'Department') await academicApi.deleteDepartment(targetId);
      else if (node.type === 'Semester') await academicApi.deleteSemester(targetId);
      else if (node.type === 'Division') await academicApi.deleteDivision(targetId);
      else if (node.type === 'Batch') await academicApi.deleteBatch(targetId);
      toast.success(`${node.type} deleted`);
      setPendingDeleteNode(null);
      fetchData(node.type === 'AcademicYear' ? null : activeYear?._id);
    } catch (error) {
      toast.error(error.message || `Failed to delete ${node.type}`);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      const { type, parent, editingNode } = modalConfig;
      const payload = { ...formData };
      const editId = editingNode?.realId || editingNode?._id;

      if (type === 'AcademicYear') {
        if (!payload.name?.trim()) return toast.error('Name is required');
        if (editId) {
          await academicApi.updateYear(editId, payload);
          toast.success('Academic Year updated!');
          setIsModalOpen(false);
          fetchData(editId);
        } else {
          const res = await academicApi.createYear(payload);
          toast.success('Academic Year created!');
          setIsModalOpen(false);
          fetchData(res._id);
        }
        return;
      }

      if (type === 'Department') {
        if (!payload.name?.trim() || !payload.code?.trim()) return toast.error('Name and Code are required');
        if (editId) {
          await academicApi.updateDepartment(editId, payload);
          toast.success('Department updated!');
        } else {
          await academicApi.createDepartment(payload);
          toast.success('Department created!');
        }
      } else if (type === 'Semester') {
        if (!payload.name?.trim()) return toast.error('Name is required');
        if (!activeYear) return toast.error('No active Academic Year');
        if (editId) {
          await academicApi.updateSemester(editId, { name: payload.name });
          toast.success('Semester updated!');
        } else {
          await academicApi.createSemester({ ...payload, academicYearId: activeYear._id });
          toast.success('Semester created!');
        }
      } else if (type === 'Division') {
        if (!payload.name?.trim()) return toast.error('Name is required');
        if (editId) {
          await academicApi.updateDivision(editId, { name: payload.name, year: payload.year || undefined });
          toast.success('Division updated!');
        } else {
          await academicApi.createDivision({
            ...payload,
            departmentId: parent.deptId,
            semesterId: parent.realId,
          });
          toast.success('Division created!');
        }
      } else if (type === 'Batch') {
        if (!payload.name?.trim()) return toast.error('Name is required');
        if (editId) {
          await academicApi.updateBatch(editId, { name: payload.name });
          toast.success('Batch updated!');
        } else {
          await academicApi.createBatch({ ...payload, divisionId: parent.realId || parent.id });
          toast.success('Batch created!');
        }
      }

      setIsModalOpen(false);
      fetchData(activeYear?._id);
    } catch (error) {
      toast.error(error.message || `Failed to save ${modalConfig.type}`);
    }
  };

  const renderNode = (node) => (
    <div key={node.id} className="ml-6 mt-4 border-l-2 border-gray-700 pl-6">
      <div className="flex items-center justify-between bg-gray-800 p-3 rounded-lg border border-gray-700 max-w-xl hover:border-blue-500 transition-colors">
        <div className="flex items-center space-x-3">
          <span className="text-xs font-semibold px-2 py-1 rounded bg-gray-900 text-blue-400 border border-gray-700">
            {node.type}
          </span>
          <span className="text-gray-200 font-medium">
            {node.name} {node.code ? `(${node.code})` : ''} {node.year ? `· ${node.year}` : ''}
          </span>
        </div>
        <div className="flex items-center space-x-2 text-xs">
          <button
            type="button"
            onClick={() => openModal(node.type, null, node)}
            className="text-blue-400 hover:text-blue-300 px-2 py-1 rounded hover:bg-blue-500/10"
          >
            Edit
          </button>
          <button
            type="button"
            onClick={() => handleDeleteNode(node)}
            className="text-red-400 hover:text-red-300 px-2 py-1 rounded hover:bg-red-500/10"
          >
            Delete
          </button>
        </div>
      </div>
      {node.children && node.children.map(renderNode)}

      {node.type !== 'Batch' && (
        <button
          type="button"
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
      <div className="flex flex-wrap justify-between items-center gap-4 mb-8">
        <div>
          <h2 className="text-3xl font-bold text-white">Academic Hierarchy</h2>
          {years.length > 0 && (
            <div className="flex items-center space-x-2 mt-2">
              <label htmlFor="active-year-select" className="text-sm text-gray-400">Academic Year:</label>
              <select
                id="active-year-select"
                value={activeYear?._id || ''}
                onChange={(e) => fetchData(e.target.value)}
                className="bg-gray-800 border border-gray-700 text-white text-sm rounded-lg px-3 py-1"
              >
                {years.map((y) => (
                  <option key={y._id} value={y._id}>{y.name}</option>
                ))}
              </select>
              {activeYear && (
                <>
                  <button
                    type="button"
                    onClick={() => openModal('AcademicYear', null, { ...activeYear, type: 'AcademicYear', realId: activeYear._id })}
                    className="text-xs text-blue-400 hover:text-blue-300 px-2 py-1"
                  >
                    Edit Year
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteNode({ ...activeYear, type: 'AcademicYear', realId: activeYear._id })}
                    className="text-xs text-red-400 hover:text-red-300 px-2 py-1"
                  >
                    Delete Year
                  </button>
                </>
              )}
            </div>
          )}
        </div>
        <div className="space-x-4">
          <button
            type="button"
            onClick={() => openModal('AcademicYear')}
            className="bg-gray-700 hover:bg-gray-600 text-white font-medium px-4 py-2 rounded-lg transition-colors"
          >
            + New Year
          </button>
          <button
            type="button"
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
        ) : !activeYear ? (
          <div className="text-gray-400">No academic years configured yet. Click "+ New Year" to begin.</div>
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
        title={`${modalConfig.editingNode ? 'Edit' : 'Add'} ${modalConfig.type}`}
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

          {modalConfig.type === 'Division' && (
            <div>
              <label className="block text-sm font-medium text-gray-300 mb-1">
                Study Year (Optional)
              </label>
              <input
                type="text"
                name="year"
                value={formData.year || ''}
                onChange={handleInputChange}
                className="w-full bg-gray-800 border border-gray-700 rounded-lg px-4 py-2 text-white focus:outline-none focus:border-blue-500"
                placeholder="e.g. 3rd Year"
              />
            </div>
          )}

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
              {modalConfig.editingNode ? 'Save' : 'Create'}
            </button>
          </div>
        </form>
      </Modal>
      <ConfirmDialog
        isOpen={Boolean(pendingDeleteNode)}
        title={`Delete ${pendingDeleteNode?.type || 'Item'}`}
        message={`Delete ${pendingDeleteNode?.type} "${pendingDeleteNode?.name}"?`}
        onConfirm={confirmDeleteNode}
        onCancel={() => setPendingDeleteNode(null)}
      />
    </div>
  );
};

export default AcademicHierarchy;
