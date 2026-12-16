import React, { useState, useEffect, useCallback } from 'react';
import toast from 'react-hot-toast';
import { resourceApi, academicApi, equipmentApi } from '../services/entityApi';
import Modal from '../components/common/Modal';
import ConfirmDialog from '../components/common/ConfirmDialog';
import { LoadingState, ErrorState, EmptyState } from '../components/common/PageState';

const INITIAL_FORM = {
  name: '',
  code: '',
  resourceTypeId: '',
  resourceCategory: 'ROOM',
  capacity: 60,
  departmentId: '',
  workstations: '',
  maxSimultaneousBatches: 1,
  equipmentIds: [],
  isActive: true,
};

const unwrap = (res) => (Array.isArray(res) ? res : res?.items || res?.data || []);

const ResourceManager = () => {
  const [resources, setResources] = useState([]);
  const [resourceTypes, setResourceTypes] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [equipmentList, setEquipmentList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [formData, setFormData] = useState(INITIAL_FORM);
  const [formErrors, setFormErrors] = useState({});
  const [isSaving, setIsSaving] = useState(false);

  const [confirmTarget, setConfirmTarget] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [resData, typeData, deptData, eqData] = await Promise.all([
        resourceApi.getResources(),
        resourceApi.getResourceTypes(),
        academicApi.getDepartments(),
        equipmentApi.getEquipment(),
      ]);
      setResources(unwrap(resData));
      setResourceTypes(unwrap(typeData));
      setDepartments(unwrap(deptData));
      setEquipmentList(unwrap(eqData));
    } catch (err) {
      setError(err.message || 'Failed to load resources.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const validateForm = () => {
    const errs = {};
    if (!formData.name.trim()) errs.name = 'Resource name is required';
    if (!formData.code.trim()) errs.code = 'Resource code is required';
    if (!formData.resourceTypeId) errs.resourceTypeId = 'Resource type is required';
    if (!formData.capacity || Number(formData.capacity) < 1) errs.capacity = 'Capacity must be at least 1';
    if (formData.resourceCategory === 'LAB' && formData.workstations !== '' && Number(formData.workstations) < 0) {
      errs.workstations = 'Workstations cannot be negative';
    }
    setFormErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const openCreateModal = () => {
    setEditingId(null);
    setFormErrors({});
    setFormData({
      ...INITIAL_FORM,
      resourceTypeId: resourceTypes[0]?._id || '',
    });
    setIsModalOpen(true);
  };

  const openEditModal = (res) => {
    setEditingId(res._id);
    setFormErrors({});
    setFormData({
      name: res.name || '',
      code: res.code || '',
      resourceTypeId: res.resourceTypeId?._id || res.resourceTypeId || '',
      resourceCategory: res.resourceCategory || 'ROOM',
      capacity: res.capacity ?? 60,
      departmentId: res.departmentId?._id || res.departmentId || '',
      workstations: res.workstations ?? '',
      maxSimultaneousBatches: res.maxSimultaneousBatches ?? 1,
      equipmentIds: Array.isArray(res.equipmentIds)
        ? res.equipmentIds.map((e) => (typeof e === 'string' ? e : e._id))
        : [],
      isActive: res.isActive !== false,
    });
    setIsModalOpen(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!validateForm()) return;

    setIsSaving(true);
    try {
      const payload = {
        name: formData.name.trim(),
        code: formData.code.trim(),
        resourceTypeId: formData.resourceTypeId,
        resourceCategory: formData.resourceCategory,
        capacity: Number(formData.capacity),
        maxSimultaneousBatches: Number(formData.maxSimultaneousBatches) || 1,
        equipmentIds: formData.equipmentIds,
        isActive: formData.isActive,
      };
      if (formData.departmentId) payload.departmentId = formData.departmentId;
      if (formData.workstations !== '') payload.workstations = Number(formData.workstations);

      if (editingId) {
        await resourceApi.updateResource(editingId, payload);
        toast.success('Resource updated successfully');
      } else {
        await resourceApi.createResource(payload);
        toast.success('Resource created successfully');
      }
      setIsModalOpen(false);
      await fetchData();
    } catch (err) {
      toast.error(err.message || 'Failed to save resource');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!confirmTarget) return;
    setIsDeleting(true);
    try {
      await resourceApi.deleteResource(confirmTarget._id);
      toast.success('Resource deactivated');
      setConfirmTarget(null);
      await fetchData();
    } catch (err) {
      toast.error(err.message || 'Failed to delete resource');
    } finally {
      setIsDeleting(false);
    }
  };

  const toggleEquipment = (id) => {
    setFormData((prev) => ({
      ...prev,
      equipmentIds: prev.equipmentIds.includes(id)
        ? prev.equipmentIds.filter((item) => item !== id)
        : [...prev.equipmentIds, id],
    }));
  };

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-4 mb-6">
        <div>
          <h1 className="text-3xl font-bold text-white">Rooms &amp; Labs</h1>
          <p className="text-slate-300 mt-1 text-sm">Manage classrooms, laboratories, workstations, and batch capacity.</p>
        </div>
        <button
          type="button"
          onClick={openCreateModal}
          className="bg-blue-600 hover:bg-blue-500 text-white font-medium px-4 py-2 rounded-lg transition-colors shadow-lg shadow-blue-500/20 self-start sm:self-auto"
        >
          + Add Resource
        </button>
      </div>

      {error && <ErrorState message={error} onRetry={fetchData} />}
      {loading && <LoadingState label="Loading rooms & laboratories..." />}
      {!loading && !error && resources.length === 0 && (
        <EmptyState
          title="No rooms or labs configured"
          description="Create classrooms and laboratories before generating a timetable."
          action={
            <button
              type="button"
              onClick={openCreateModal}
              className="bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium px-4 py-2 rounded-lg"
            >
              Add First Resource
            </button>
          }
        />
      )}

      {!loading && resources.length > 0 && (
        <div className="bg-gray-800 rounded-xl border border-gray-700 shadow-xl overflow-x-auto">
          <table className="w-full text-left text-sm text-gray-300">
            <thead className="bg-gray-900/50 text-gray-200 text-xs uppercase border-b border-gray-700">
              <tr>
                <th className="px-6 py-4 font-semibold">Name</th>
                <th className="px-6 py-4 font-semibold">Code</th>
                <th className="px-6 py-4 font-semibold">Category</th>
                <th className="px-6 py-4 font-semibold">Capacity</th>
                <th className="px-6 py-4 font-semibold">Workstations</th>
                <th className="px-6 py-4 font-semibold">Parallel Batches</th>
                <th className="px-6 py-4 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-700">
              {resources.map((res) => (
                <tr key={res._id} className="hover:bg-gray-700/30 transition-colors">
                  <td className="px-6 py-4 font-medium text-white">{res.name}</td>
                  <td className="px-6 py-4 font-mono text-xs text-slate-300">{res.code}</td>
                  <td className="px-6 py-4">
                    <span
                      className={`px-2 py-1 border rounded text-xs font-semibold ${
                        res.resourceCategory === 'ROOM'
                          ? 'bg-blue-900/40 text-blue-300 border-blue-700'
                          : 'bg-purple-900/40 text-purple-300 border-purple-700'
                      }`}
                    >
                      {res.resourceCategory}
                    </span>
                  </td>
                  <td className="px-6 py-4">{res.capacity}</td>
                  <td className="px-6 py-4">{res.workstations ?? '-'}</td>
                  <td className="px-6 py-4">{res.maxSimultaneousBatches ?? 1}</td>
                  <td className="px-6 py-4 text-right space-x-3">
                    <button
                      type="button"
                      onClick={() => openEditModal(res)}
                      className="text-blue-400 hover:text-blue-300 font-medium"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmTarget(res)}
                      className="text-red-400 hover:text-red-300 font-medium"
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} title={editingId ? 'Edit Resource' : 'Add Resource'}>
        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <div>
            <label htmlFor="res-name" className="block text-sm font-medium text-slate-300 mb-1">
              Name
            </label>
            <input
              id="res-name"
              type="text"
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              className="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-white"
              placeholder="e.g. Computer Lab 1"
            />
            {formErrors.name && <p className="text-xs text-red-400 mt-1">{formErrors.name}</p>}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="res-code" className="block text-sm font-medium text-slate-300 mb-1">
                Code
              </label>
              <input
                id="res-code"
                type="text"
                value={formData.code}
                onChange={(e) => setFormData({ ...formData, code: e.target.value })}
                className="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-white"
                placeholder="e.g. CS-LAB-1"
              />
              {formErrors.code && <p className="text-xs text-red-400 mt-1">{formErrors.code}</p>}
            </div>

            <div>
              <label htmlFor="res-category" className="block text-sm font-medium text-slate-300 mb-1">
                Category
              </label>
              <select
                id="res-category"
                value={formData.resourceCategory}
                onChange={(e) => setFormData({ ...formData, resourceCategory: e.target.value })}
                className="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-white"
              >
                <option value="ROOM">ROOM</option>
                <option value="LAB">LAB</option>
                <option value="OTHER">OTHER</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="res-type" className="block text-sm font-medium text-slate-300 mb-1">
                Resource Type
              </label>
              <select
                id="res-type"
                value={formData.resourceTypeId}
                onChange={(e) => setFormData({ ...formData, resourceTypeId: e.target.value })}
                className="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-white"
              >
                <option value="">Select Type</option>
                {resourceTypes.map((rt) => (
                  <option key={rt._id} value={rt._id}>
                    {rt.name}
                  </option>
                ))}
              </select>
              {formErrors.resourceTypeId && (
                <p className="text-xs text-red-400 mt-1">{formErrors.resourceTypeId}</p>
              )}
            </div>

            <div>
              <label htmlFor="res-dept" className="block text-sm font-medium text-slate-300 mb-1">
                Department (Optional)
              </label>
              <select
                id="res-dept"
                value={formData.departmentId}
                onChange={(e) => setFormData({ ...formData, departmentId: e.target.value })}
                className="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-white"
              >
                <option value="">Shared / Any</option>
                {departments.map((d) => (
                  <option key={d._id} value={d._id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label htmlFor="res-capacity" className="block text-sm font-medium text-slate-300 mb-1">
                Capacity
              </label>
              <input
                id="res-capacity"
                type="number"
                min="1"
                value={formData.capacity}
                onChange={(e) => setFormData({ ...formData, capacity: e.target.value })}
                className="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-white"
              />
              {formErrors.capacity && <p className="text-xs text-red-400 mt-1">{formErrors.capacity}</p>}
            </div>

            <div>
              <label htmlFor="res-workstations" className="block text-sm font-medium text-slate-300 mb-1">
                Workstations
              </label>
              <input
                id="res-workstations"
                type="number"
                min="0"
                value={formData.workstations}
                onChange={(e) => setFormData({ ...formData, workstations: e.target.value })}
                className="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-white"
                placeholder="Optional"
              />
              {formErrors.workstations && (
                <p className="text-xs text-red-400 mt-1">{formErrors.workstations}</p>
              )}
            </div>

            <div>
              <label htmlFor="res-batches" className="block text-sm font-medium text-slate-300 mb-1">
                Max Batches
              </label>
              <input
                id="res-batches"
                type="number"
                min="1"
                value={formData.maxSimultaneousBatches}
                onChange={(e) => setFormData({ ...formData, maxSimultaneousBatches: e.target.value })}
                className="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-white"
              />
            </div>
          </div>

          {equipmentList.length > 0 && (
            <div>
              <span className="block text-sm font-medium text-slate-300 mb-1">Equipment</span>
              <div className="flex flex-wrap gap-2">
                {equipmentList.map((eq) => {
                  const selected = formData.equipmentIds.includes(eq._id);
                  return (
                    <button
                      key={eq._id}
                      type="button"
                      onClick={() => toggleEquipment(eq._id)}
                      aria-pressed={selected}
                      className={`px-2.5 py-1 rounded text-xs border transition-colors ${
                        selected
                          ? 'bg-indigo-600/30 border-indigo-400 text-indigo-200'
                          : 'bg-gray-900 border-gray-700 text-slate-300 hover:border-slate-500'
                      }`}
                    >
                      {eq.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="pt-4 flex justify-end gap-3">
            <button
              type="button"
              onClick={() => setIsModalOpen(false)}
              className="px-4 py-2 text-slate-300 hover:text-white transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white px-5 py-2 rounded-lg transition-colors font-medium"
            >
              {isSaving ? 'Saving...' : editingId ? 'Save Changes' : 'Create Resource'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        isOpen={Boolean(confirmTarget)}
        title="Delete Resource"
        message={`Are you sure you want to deactivate "${confirmTarget?.name}"?`}
        confirmLabel="Deactivate"
        isLoading={isDeleting}
        onConfirm={handleDeleteConfirm}
        onCancel={() => setConfirmTarget(null)}
      />
    </div>
  );
};

export default ResourceManager;
