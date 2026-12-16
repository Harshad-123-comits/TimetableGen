import React, { useState, useEffect, useCallback } from 'react';
import toast from 'react-hot-toast';
import { resourceApi } from '../services/entityApi';
import Modal from '../components/common/Modal';
import ConfirmDialog from '../components/common/ConfirmDialog';
import { LoadingState, ErrorState, EmptyState } from '../components/common/PageState';

const unwrap = (res) => (Array.isArray(res) ? res : res?.items || res?.data || []);

const ResourceTypeManager = () => {
  const [types, setTypes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [formData, setFormData] = useState({ name: '', description: '' });
  const [formErrors, setFormErrors] = useState({});
  const [isSaving, setIsSaving] = useState(false);

  const [confirmTarget, setConfirmTarget] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await resourceApi.getResourceTypes();
      setTypes(unwrap(data));
    } catch (err) {
      setError(err.message || 'Failed to load resource types.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const openCreateModal = () => {
    setEditingId(null);
    setFormData({ name: '', description: '' });
    setFormErrors({});
    setIsModalOpen(true);
  };

  const openEditModal = (rt) => {
    setEditingId(rt._id);
    setFormData({ name: rt.name || '', description: rt.description || '' });
    setFormErrors({});
    setIsModalOpen(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const errs = {};
    if (!formData.name.trim()) errs.name = 'Resource type name is required';
    setFormErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setIsSaving(true);
    try {
      const payload = {
        name: formData.name.trim(),
        description: formData.description.trim(),
      };
      if (editingId) {
        await resourceApi.updateResourceType(editingId, payload);
        toast.success('Resource type updated');
      } else {
        await resourceApi.createResourceType(payload);
        toast.success('Resource type created');
      }
      setIsModalOpen(false);
      await fetchData();
    } catch (err) {
      toast.error(err.message || 'Failed to save resource type');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!confirmTarget) return;
    setIsDeleting(true);
    try {
      await resourceApi.deleteResourceType(confirmTarget._id);
      toast.success('Resource type deleted');
      setConfirmTarget(null);
      await fetchData();
    } catch (err) {
      toast.error(err.message || 'Failed to delete resource type');
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-4 mb-6">
        <div>
          <h1 className="text-3xl font-bold text-white">Resource Types</h1>
          <p className="text-slate-300 mt-1 text-sm">Manage dynamic categories for rooms and laboratories.</p>
        </div>
        <button
          type="button"
          onClick={openCreateModal}
          className="bg-blue-600 hover:bg-blue-500 text-white font-medium px-4 py-2 rounded-lg transition-colors shadow-lg shadow-blue-500/20 self-start sm:self-auto"
        >
          + Add Type
        </button>
      </div>

      {error && <ErrorState message={error} onRetry={fetchData} />}
      {loading && <LoadingState label="Loading resource types..." />}
      {!loading && !error && types.length === 0 && (
        <EmptyState
          title="No resource types defined"
          description="Define categories such as Lecture Hall, Computer Lab, or Seminar Hall."
          action={
            <button
              type="button"
              onClick={openCreateModal}
              className="bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium px-4 py-2 rounded-lg"
            >
              Add First Type
            </button>
          }
        />
      )}

      {!loading && types.length > 0 && (
        <div className="bg-gray-800 rounded-xl border border-gray-700 shadow-xl overflow-x-auto">
          <table className="w-full text-left text-sm text-gray-300">
            <thead className="bg-gray-900/50 text-gray-200 text-xs uppercase border-b border-gray-700">
              <tr>
                <th className="px-6 py-4 font-semibold">Type Name</th>
                <th className="px-6 py-4 font-semibold">Description</th>
                <th className="px-6 py-4 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-700">
              {types.map((type) => (
                <tr key={type._id} className="hover:bg-gray-700/30 transition-colors">
                  <td className="px-6 py-4 font-medium text-white">{type.name}</td>
                  <td className="px-6 py-4">{type.description || '-'}</td>
                  <td className="px-6 py-4 text-right space-x-3">
                    <button
                      type="button"
                      onClick={() => openEditModal(type)}
                      className="text-blue-400 hover:text-blue-300 font-medium"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmTarget(type)}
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

      <Modal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} title={editingId ? 'Edit Resource Type' : 'Add Resource Type'}>
        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <div>
            <label htmlFor="rt-name" className="block text-sm font-medium text-slate-300 mb-1">
              Type Name
            </label>
            <input
              id="rt-name"
              type="text"
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              className="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-white"
              placeholder="e.g. Computer Lab"
            />
            {formErrors.name && <p className="text-xs text-red-400 mt-1">{formErrors.name}</p>}
          </div>

          <div>
            <label htmlFor="rt-desc" className="block text-sm font-medium text-slate-300 mb-1">
              Description
            </label>
            <textarea
              id="rt-desc"
              rows={3}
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
              {isSaving ? 'Saving...' : editingId ? 'Save Changes' : 'Create Type'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        isOpen={Boolean(confirmTarget)}
        title="Delete Resource Type"
        message={`Delete resource type "${confirmTarget?.name}"?`}
        isLoading={isDeleting}
        onConfirm={handleDeleteConfirm}
        onCancel={() => setConfirmTarget(null)}
      />
    </div>
  );
};

export default ResourceTypeManager;
