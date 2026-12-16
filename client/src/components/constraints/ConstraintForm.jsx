import React, { useState, useEffect } from 'react';

const ConstraintForm = ({ registry, initialData, onSubmit, onCancel, isLoading }) => {
  const [formData, setFormData] = useState({
    code: initialData?.code || Object.keys(registry)[0] || '',
    type: initialData?.type || 'HARD',
    scope: initialData?.scope || 'FACULTY',
    target: initialData?.target || {},
    parameters: initialData?.parameters || {},
    priority: initialData?.priority || 1,
    weight: initialData?.weight || 1,
    status: initialData?.status || 'ACTIVE'
  });

  const selectedDef = registry[formData.code];

  // Reset parameters when code changes
  useEffect(() => {
    if (initialData && formData.code === initialData.code) {
      setFormData(prev => ({ ...prev, parameters: initialData.parameters }));
    } else if (selectedDef) {
      const defaultParams = {};
      if (selectedDef.parameters) {
        Object.keys(selectedDef.parameters).forEach(key => {
          defaultParams[key] = ''; // Or empty string to start
        });
      }
      setFormData(prev => ({ ...prev, parameters: defaultParams, type: selectedDef.allowedTypes[0], scope: selectedDef.allowedScopes[0] }));
    }
  }, [formData.code, registry, initialData]);

  const handleChange = (field, value) => {
    setFormData(prev => ({ ...prev, [field]: value }));
  };

  const handleParamChange = (key, value, type) => {
    let parsedValue = value;
    if (type === 'integer') {
      parsedValue = parseInt(value, 10);
      if (isNaN(parsedValue)) parsedValue = '';
    }
    
    setFormData(prev => ({
      ...prev,
      parameters: {
        ...prev.parameters,
        [key]: parsedValue
      }
    }));
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    onSubmit(formData);
  };

  if (!selectedDef) return null;

  return (
    <div className="bg-gray-800 rounded-xl p-6 border border-gray-700 shadow-xl mb-8">
      <h3 className="text-xl font-bold text-white mb-4">
        {initialData ? 'Edit Constraint' : 'Create Manual Constraint'}
      </h3>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-sm text-gray-400 mb-1">Constraint Type / Code</label>
            <select
              className="w-full bg-gray-900 text-white rounded-lg p-2 border border-gray-700"
              value={formData.code}
              onChange={(e) => handleChange('code', e.target.value)}
              disabled={!!initialData} // Usually you don't change the code of an existing constraint
            >
              {Object.values(registry).map(def => (
                <option key={def.code} value={def.code}>{def.name}</option>
              ))}
            </select>
            <p className="text-xs text-gray-500 mt-1">{selectedDef.description}</p>
          </div>

          <div>
            <label className="block text-sm text-gray-400 mb-1">Type (Hard/Soft)</label>
            <select
              className="w-full bg-gray-900 text-white rounded-lg p-2 border border-gray-700"
              value={formData.type}
              onChange={(e) => handleChange('type', e.target.value)}
            >
              {selectedDef.allowedTypes.map(t => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-sm text-gray-400 mb-1">Scope</label>
            <select
              className="w-full bg-gray-900 text-white rounded-lg p-2 border border-gray-700"
              value={formData.scope}
              onChange={(e) => handleChange('scope', e.target.value)}
            >
              {selectedDef.allowedScopes.map(s => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-sm text-gray-400 mb-1">Target ID</label>
            <input
              type="text"
              placeholder="e.g. 64b2c1..."
              className="w-full bg-gray-900 text-white rounded-lg p-2 border border-gray-700"
              value={formData.target?.facultyId || formData.target?.departmentId || formData.target?.divisionId || ''}
              onChange={(e) => {
                // Simplistic target assignment for MVP - in reality this would use a picker
                const field = formData.scope === 'FACULTY' ? 'facultyId' : 
                              formData.scope === 'DEPARTMENT' ? 'departmentId' : 'divisionId';
                handleChange('target', { [field]: e.target.value });
              }}
            />
          </div>
        </div>

        {selectedDef.parameters && Object.keys(selectedDef.parameters).length > 0 && (
          <div className="pt-4 border-t border-gray-700">
            <h4 className="text-sm font-semibold text-gray-300 mb-3">Parameters</h4>
            <div className="grid grid-cols-2 gap-4">
              {Object.entries(selectedDef.parameters).map(([key, paramDef]) => (
                <div key={key}>
                  <label className="block text-sm text-gray-400 mb-1">
                    {key} {paramDef.required && <span className="text-red-500">*</span>}
                  </label>
                  <input
                    type={paramDef.type === 'integer' ? 'number' : 'text'}
                    required={paramDef.required}
                    min={paramDef.minimum}
                    className="w-full bg-gray-900 text-white rounded-lg p-2 border border-gray-700"
                    value={formData.parameters[key] ?? ''}
                    onChange={(e) => handleParamChange(key, e.target.value, paramDef.type)}
                  />
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="flex justify-end space-x-3 pt-6">
          <button
            type="button"
            onClick={onCancel}
            disabled={isLoading}
            className="px-4 py-2 text-gray-400 hover:text-white transition-colors"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isLoading}
            className="px-6 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-lg transition-colors shadow-lg disabled:opacity-50"
          >
            {isLoading ? 'Saving...' : 'Save Constraint'}
          </button>
        </div>
      </form>
    </div>
  );
};

export default ConstraintForm;
