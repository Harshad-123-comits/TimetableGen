import React, { useState, useEffect } from 'react';
import { academicApi, facultyApi } from '../../services/entityApi';

const SCOPE_TARGET_FIELD = {
  FACULTY: 'facultyId',
  DEPARTMENT: 'departmentId',
  DIVISION: 'divisionId',
  BATCH: 'batchId',
};

const unwrapList = (res) => (Array.isArray(res) ? res : res?.items || res?.data || []);

const ConstraintForm = ({ registry, initialData, onSubmit, onCancel, isLoading }) => {
  const initialCode = initialData?.code || Object.keys(registry)[0] || '';
  const [formData, setFormData] = useState({
    code: initialCode,
    name: initialData?.name || registry[initialCode]?.name || initialCode,
    type: initialData?.type || 'HARD',
    scope: initialData?.scope || 'FACULTY',
    target: initialData?.target || {},
    parameters: initialData?.parameters || {},
    priority: initialData?.priority || 1,
    weight: initialData?.weight || 1,
    status: initialData?.status || 'ACTIVE',
  });

  const [targetOptions, setTargetOptions] = useState([]);
  const [loadingTargets, setLoadingTargets] = useState(false);

  const selectedDef = registry[formData.code];

  // Reset parameters, default name, type & scope when selected code changes
  useEffect(() => {
    const def = registry[formData.code];
    if (!def) return;
    if (initialData && formData.code === initialData.code) {
      setFormData((prev) => ({
        ...prev,
        name: initialData.name || def.name || prev.code,
        parameters: initialData.parameters || {},
      }));
      return;
    }

    const defaultParams = {};
    if (def.parameters) {
      Object.keys(def.parameters).forEach((key) => {
        defaultParams[key] = '';
      });
    }
    setFormData((prev) => ({
      ...prev,
      name: def.name || prev.code,
      parameters: defaultParams,
      type: def.allowedTypes?.[0] || 'HARD',
      scope: def.allowedScopes?.[0] || 'FACULTY',
      target: def.allowedScopes?.[0] === 'COLLEGE' ? {} : prev.target,
    }));
  }, [formData.code, registry, initialData]);

  // Load scope target picker options when scope !== COLLEGE
  useEffect(() => {
    let active = true;
    const loadTargets = async () => {
      if (formData.scope === 'COLLEGE') {
        setTargetOptions([]);
        return;
      }
      setLoadingTargets(true);
      try {
        let res = [];
        if (formData.scope === 'FACULTY') res = await facultyApi.getFaculty();
        else if (formData.scope === 'DEPARTMENT') res = await academicApi.getDepartments();
        else if (formData.scope === 'DIVISION') res = await academicApi.getDivisions();
        else if (formData.scope === 'BATCH') res = await academicApi.getBatches();
        if (active) setTargetOptions(unwrapList(res));
      } catch {
        if (active) setTargetOptions([]);
      } finally {
        if (active) setLoadingTargets(false);
      }
    };
    loadTargets();
    return () => {
      active = false;
    };
  }, [formData.scope]);

  const handleChange = (field, value) => {
    if (field === 'scope') {
      setFormData((prev) => ({
        ...prev,
        scope: value,
        target: value === 'COLLEGE' ? {} : {},
      }));
      return;
    }
    setFormData((prev) => ({ ...prev, [field]: value }));
  };

  const handleParamChange = (key, value, type) => {
    let parsedValue = value;
    if (type === 'integer') {
      parsedValue = parseInt(value, 10);
      if (isNaN(parsedValue)) parsedValue = '';
    }

    setFormData((prev) => ({
      ...prev,
      parameters: {
        ...prev.parameters,
        [key]: parsedValue,
      },
    }));
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    onSubmit({
      ...formData,
      name: (formData.name || '').trim() || selectedDef?.name || formData.code,
      target: formData.scope === 'COLLEGE' ? {} : formData.target,
    });
  };

  if (!selectedDef) return null;

  const targetField = SCOPE_TARGET_FIELD[formData.scope] || 'targetId';
  const currentTargetValue = formData.target?.[targetField] || '';

  return (
    <div className="bg-gray-800 rounded-xl p-6 border border-gray-700 shadow-xl mb-8">
      <h3 className="text-xl font-bold text-white mb-4">
        {initialData ? 'Edit Constraint' : 'Create Manual Constraint'}
      </h3>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label htmlFor="constraint-code" className="block text-sm text-gray-400 mb-1">
              Constraint Type / Code
            </label>
            <select
              id="constraint-code"
              className="w-full bg-gray-900 text-white rounded-lg p-2 border border-gray-700"
              value={formData.code}
              onChange={(e) => handleChange('code', e.target.value)}
              disabled={!!initialData}
            >
              {Object.values(registry).map((def) => (
                <option key={def.code} value={def.code}>
                  {def.name}
                </option>
              ))}
            </select>
            <p className="text-xs text-gray-500 mt-1">{selectedDef.description}</p>
          </div>

          <div>
            <label htmlFor="constraint-type" className="block text-sm text-gray-400 mb-1">
              Type (Hard/Soft)
            </label>
            <select
              id="constraint-type"
              className="w-full bg-gray-900 text-white rounded-lg p-2 border border-gray-700"
              value={formData.type}
              onChange={(e) => handleChange('type', e.target.value)}
            >
              {selectedDef.allowedTypes.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="constraint-scope" className="block text-sm text-gray-400 mb-1">
              Scope
            </label>
            <select
              id="constraint-scope"
              className="w-full bg-gray-900 text-white rounded-lg p-2 border border-gray-700"
              value={formData.scope}
              onChange={(e) => handleChange('scope', e.target.value)}
            >
              {selectedDef.allowedScopes.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="constraint-target" className="block text-sm text-gray-400 mb-1">
              {formData.scope === 'COLLEGE' ? 'Target Scope' : `Target ${formData.scope}`}
            </label>
            {formData.scope === 'COLLEGE' ? (
              <div
                id="constraint-target"
                className="w-full bg-gray-900/60 text-emerald-300 text-sm rounded-lg p-2 border border-emerald-700/50"
              >
                Global across entire college (no Target ID required)
              </div>
            ) : targetOptions.length > 0 ? (
              <select
                id="constraint-target"
                className="w-full bg-gray-900 text-white rounded-lg p-2 border border-gray-700"
                value={currentTargetValue}
                onChange={(e) => handleChange('target', e.target.value ? { [targetField]: e.target.value } : {})}
                required
              >
                <option value="">-- Select {formData.scope} --</option>
                {targetOptions.map((opt) => (
                  <option key={opt._id} value={opt._id}>
                    {opt.name}
                    {opt.code ? ` (${opt.code})` : opt.employeeId ? ` (${opt.employeeId})` : ''}
                  </option>
                ))}
              </select>
            ) : (
              <input
                id="constraint-target"
                type="text"
                placeholder={loadingTargets ? 'Loading options...' : `Enter ${formData.scope} ID (e.g. 64b2c1...)`}
                className="w-full bg-gray-900 text-white rounded-lg p-2 border border-gray-700"
                value={currentTargetValue}
                onChange={(e) => handleChange('target', e.target.value ? { [targetField]: e.target.value } : {})}
              />
            )}
          </div>
        </div>

        {selectedDef.parameters && Object.keys(selectedDef.parameters).length > 0 && (
          <div className="pt-4 border-t border-gray-700">
            <h4 className="text-sm font-semibold text-gray-300 mb-3">Parameters</h4>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {Object.entries(selectedDef.parameters).map(([key, paramDef]) => (
                <div key={key}>
                  <label htmlFor={`param-${key}`} className="block text-sm text-gray-400 mb-1">
                    {key} {paramDef.required && <span className="text-red-500">*</span>}
                  </label>
                  <input
                    id={`param-${key}`}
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
