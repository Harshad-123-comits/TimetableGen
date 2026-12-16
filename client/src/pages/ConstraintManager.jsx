import React, { useState, useEffect } from 'react';
import { constraintApi } from '../services/constraintApi';
import ConstraintForm from '../components/constraints/ConstraintForm';
import ConfirmDialog from '../components/common/ConfirmDialog';

const ConstraintManager = () => {
  const [constraints, setConstraints] = useState([]);
  const [registry, setRegistry] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  
  const [showForm, setShowForm] = useState(false);
  const [editingConstraint, setEditingConstraint] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [pendingDeleteId, setPendingDeleteId] = useState(null);

  useEffect(() => {
    fetchData();
  }, []);

  const fetchData = async () => {
    setIsLoading(true);
    try {
      const [constraintsData, registryData] = await Promise.all([
        constraintApi.getConstraints(),
        constraintApi.getConstraintRegistry()
      ]);
      setConstraints(constraintsData);
      setRegistry(registryData);
      setError(null);
    } catch (err) {
      setError(err.message || 'Failed to load constraints data.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleCreateOrUpdate = async (formData) => {
    setIsSubmitting(true);
    setError(null);
    try {
      if (editingConstraint) {
        await constraintApi.updateConstraint(editingConstraint._id, formData);
      } else {
        await constraintApi.createConstraint(formData);
      }
      await fetchData();
      setShowForm(false);
      setEditingConstraint(null);
    } catch (err) {
      setError(err.message || 'Failed to save constraint.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDelete = (id) => {
    setPendingDeleteId(id);
  };

  const confirmDelete = async () => {
    if (!pendingDeleteId) return;
    try {
      await constraintApi.deleteConstraint(pendingDeleteId);
      setPendingDeleteId(null);
      await fetchData();
    } catch (err) {
      setError(err.message || 'Failed to delete constraint.');
    }
  };

  const handleToggleStatus = async (id, currentStatus) => {
    const newStatus = currentStatus === 'ACTIVE' ? 'ARCHIVED' : 'ACTIVE';
    try {
      await constraintApi.toggleConstraintStatus(id, newStatus);
      await fetchData();
    } catch (err) {
      setError(err.message || 'Failed to update status.');
    }
  };

  if (isLoading && !registry) {
    return <div className="text-white text-center py-10">Loading constraints...</div>;
  }

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <div className="flex justify-between items-center mb-8">
        <div>
          <h2 className="text-3xl font-bold text-white">Constraint Manager</h2>
          <p className="text-gray-400 mt-2">Manage deterministic scheduling rules and limitations.</p>
        </div>
        {!showForm && (
          <button 
            onClick={() => {
              setEditingConstraint(null);
              setShowForm(true);
            }}
            className="bg-blue-600 hover:bg-blue-500 text-white font-medium px-4 py-2 rounded-lg transition-colors"
          >
            + Add Manual Constraint
          </button>
        )}
      </div>

      {error && (
        <div className="bg-red-900/30 border border-red-800 rounded-xl p-4 mb-6">
          <p className="text-gray-300">{error}</p>
        </div>
      )}

      {showForm && registry && (
        <ConstraintForm
          registry={registry}
          initialData={editingConstraint}
          onSubmit={handleCreateOrUpdate}
          onCancel={() => {
            setShowForm(false);
            setEditingConstraint(null);
          }}
          isLoading={isSubmitting}
        />
      )}

      <div className="bg-gray-800 rounded-xl border border-gray-700 shadow-xl overflow-hidden">
        {constraints.length === 0 ? (
          <div className="p-10 text-center text-gray-400">
            No scheduling constraints configured yet.<br/>
            Create one manually or use the AI Constraint Assistant.
          </div>
        ) : (
          <table className="w-full text-left text-sm text-gray-400">
            <thead className="bg-gray-900/50 text-gray-300 text-xs uppercase border-b border-gray-700">
              <tr>
                <th className="px-6 py-4 font-semibold">Code / Name</th>
                <th className="px-6 py-4 font-semibold">Type</th>
                <th className="px-6 py-4 font-semibold">Scope</th>
                <th className="px-6 py-4 font-semibold">Parameters</th>
                <th className="px-6 py-4 font-semibold">Status</th>
                <th className="px-6 py-4 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-700">
              {constraints.map((c) => (
                <tr key={c._id} className="hover:bg-gray-700/30 transition-colors">
                  <td className="px-6 py-4">
                    <div className="text-white font-medium">{registry?.[c.code]?.name || c.code}</div>
                    <div className="text-xs text-gray-500">{c.code}</div>
                  </td>
                  <td className="px-6 py-4">
                    <span className={`px-2 py-1 rounded text-xs font-semibold ${
                      c.type === 'HARD' ? 'bg-red-900/30 text-red-400' : 'bg-yellow-900/30 text-yellow-400'
                    }`}>
                      {c.type}
                    </span>
                  </td>
                  <td className="px-6 py-4">{c.scope}</td>
                  <td className="px-6 py-4 font-mono text-xs text-blue-300 break-all">
                    {JSON.stringify(c.parameters)}
                  </td>
                  <td className="px-6 py-4">
                    <button 
                      onClick={() => handleToggleStatus(c._id, c.status)}
                      className={`px-2 py-1 rounded text-xs font-semibold hover:opacity-80 transition-opacity cursor-pointer ${
                      c.status === 'ACTIVE' ? 'bg-green-900/30 text-green-400' : 
                      c.status === 'PENDING_REVIEW' ? 'bg-orange-900/30 text-orange-400' : 
                      'bg-gray-700 text-gray-400'
                    }`}>
                      {c.status}
                    </button>
                  </td>
                  <td className="px-6 py-4 text-right space-x-3">
                    <button 
                      onClick={() => {
                        setEditingConstraint(c);
                        setShowForm(true);
                        window.scrollTo(0,0);
                      }}
                      className="text-blue-400 hover:text-blue-300"
                    >
                      Edit
                    </button>
                    <button 
                      onClick={() => handleDelete(c._id)}
                      className="text-red-400 hover:text-red-300"
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <ConfirmDialog
        isOpen={Boolean(pendingDeleteId)}
        title="Delete Constraint"
        message="Are you sure you want to delete this constraint?"
        onConfirm={confirmDelete}
        onCancel={() => setPendingDeleteId(null)}
      />
    </div>
  );
};

export default ConstraintManager;
