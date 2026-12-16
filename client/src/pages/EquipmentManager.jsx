import React, { useState, useEffect, useCallback } from 'react';
import toast from 'react-hot-toast';
import { equipmentApi } from '../services/entityApi';
import Modal from '../components/common/Modal';
import ConfirmDialog from '../components/common/ConfirmDialog';
import { LoadingState, ErrorState, EmptyState } from '../components/common/PageState';

const unwrap = (res) => (Array.isArray(res) ? res : res?.items || res?.data || []);

const EquipmentManager = () => {
  const [equipment, setEquipment] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [formData, setFormData] = useState({ name: '', code: '', description: '', active: true });
  const [formErrors, setFormErrors] = useState({});
  const [isSaving, setIsSaving] = useState(false);

  const [confirmTarget, setConfirmTarget] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await equipmentApi.getEquipment();
      setEquipment(unwrap(data));
    } catch (err) {
      setError(err.message || 'Failed to load equipment.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const openCreateModal = () => {
    setEditingId(null);
    setFormData({ name: '', code: '', description: '', active: true });
    setFormErrors({});
    setIsModalOpen(true);
  };

  const openEditModal = (eq) => {
    setEditingId(eq._id);
    setFormData({
      name: eq.name || '',
      code: eq.code || '',
      description: eq.description || '',
      active: eq.active !== false,
    });
    setFormErrors({});
    setIsModalOpen(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const errs = {};
    if (!formData.name.trim()) errs.name = 'Equipment name is required';
    if (!formData.code.trim()) errs.code = 'Equipment code is required';
    setFormErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setIsSaving(true);
    try {
      const payload = {
        name: formData.name.trim(),
        code: formData.code.trim(),
        description: formData.description.trim(),
        active: formData.active,
      };
      if (editingId) {
        await equipmentApi.updateEquipment(editingId, payload);
        toast.success('Equipment updated');
      } else {
        await equipmentApi.createEquipment(payload);
        toast.success('Equipment created');
      }
      setIsModalOpen(false);
      await fetchData();
    } catch (err) {
      toast.error(err.message || 'Failed to save equipment');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!confirmTarget) return;
    setIsDeleting(true);
    try {
      await equipmentApi.deleteEquipment(confirmTarget._id);
      toast.success('Equipment deleted');
      setConfirmTarget(null);
      await fetchData();
    } catch (err) {
      toast.error(err.message || 'Failed to delete equipment');
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-4 mb-6">
        <div>
          <h1 className="text-3xl font-bold text-white">Equipment Manager</h1>
          <p className="text-slate-300 mt-1 text-sm">Manage projectors, workstations, and specialized lab facilities.</p>
        </div>
        <button
          type="button"
          onClick={openCreateModal}
          className="bg-blue-600 hover:bg-blue-500 text-white font-medium px-4 py-2 rounded-lg transition-colors shadow-lg shadow-blue-500/20 self-start sm:self-auto"
        >
          + Add Equipment
        </button>
      </div>

      {error && <ErrorState message={error} onRetry={fetchData} />}
      {loading && <LoadingState label="Loading equipment..." />}
      {!loading && !error && equipment.length === 0 && (
        <EmptyState
          title="No equipment configured"
          description="Add equipment tags so subjects and laboratories can match facility requirements."
          action={
            <button
              type="button"
              onClick={openCreateModal}
              className="bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium px-4 py-2 rounded-lg"
            >
              Add First Equipment
            </button>
          }
        />
      )}

      {!loading && equipment.length > 0 && (
        <div className="bg-gray-800 rounded-xl border border-gray-700 shadow-xl overflow-x-auto">
          <table className="w-full text-left text-sm text-gray-300">
            <thead className="bg-gray-900/50 text-gray-200 text-xs uppercase border-b border-gray-700">
              <tr>
                <th className="px-6 py-4 font-semibold">Name</th>
                <th className="px-6 py-4 font-semibold">Code</th>
                <th className="px-6 py-4 font-semibold">Description</th>
                <th className="px-6 py-4 font-semibold">Status</th>
                <th className="px-6 py-4 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-700">
              {equipment.map((eq) => (
                <tr key={eq._id} className="hover:bg-gray-700/30 transition-colors">
                  <td className="px-6 py-4 font-medium text-white">{eq.name}</td>
                  <td className="px-6 py-4 font-mono text-xs text-slate-300">{eq.code}</td>
                  <td className="px-6 py-4">{eq.description || '-'}</td>
                  <td className="px-6 py-4">
                    <span
                      className={`px-2 py-1 border rounded text-xs font-semibold ${
                        eq.active
                          ? 'bg-green-900/40 text-green-300 border-green-700'
                          : 'bg-red-900/40 text-red-300 border-red-700'
                      }`}
                    >
                      {eq.active ? 'Active' : 'Inactive'}
                    </span>
                  </td>
                  <td className="px-6 py-4 text-right space-x-3">
                    <button
                      type="button"
                      onClick={() => openEditModal(eq)}
                      className="text-blue-400 hover:text-blue-300 font-medium"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmTarget(eq)}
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

      <Modal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} title={editingId ? 'Edit Equipment' : 'Add Equipment'}>
        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <div>
            <label htmlFor="eq-name" className="block text-sm font-medium text-slate-300 mb-1">
              Equipment Name
            </label>
            <input
              id="eq-name"
              type="text"
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              className="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-white"
              placeholder="e.g. Desktop Workstation"
            />
            {formErrors.name && <p className="text-xs text-red-400 mt-1">{formErrors.name}</p>}
          </div>

          <div>
            <label htmlFor="eq-code" className="block text-sm font-medium text-slate-300 mb-1">
              Code
            </label>
            <input
              id="eq-code"
              type="text"
              value={formData.code}
              onChange={(e) => setFormData({ ...formData, code: e.target.value })}
              className="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-white"
              placeholder="e.g. COMP"
            />
            {formErrors.code && <p className="text-xs text-red-400 mt-1">{formErrors.code}</p>}
          </div>

          <div>
            <label htmlFor="eq-desc" className="block text-sm font-medium text-slate-300 mb-1">
              Description
            </label>
            <textarea
              id="eq-desc"
              rows={2}
              value={formData.description}
              onChange={(e) => setFormData({ ...formData, description: e.target.value })}
              className="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-white"
              placeholder="Optional description"
            />
          </div>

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
              {isSaving ? 'Saving...' : editingId ? 'Save Changes' : 'Create Equipment'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        isOpen={Boolean(confirmTarget)}
        title="Delete Equipment"
        message={`Are you sure you want to delete "${confirmTarget?.name}"?`}
        isLoading={isDeleting}
        onConfirm={handleDeleteConfirm}
        onCancel={() => setConfirmTarget(null)}
      />
    </div>
  );
};

export default EquipmentManager;
