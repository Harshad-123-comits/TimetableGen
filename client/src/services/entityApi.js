import { api } from './apiClient';

export const dashboardApi = {
  getSummary: () => api.get('/dashboard/summary'),
};

export const setupApi = {
  getStatus: () => api.get('/setup/status'),
};

export const academicApi = {
  getYears: () => api.get('/academic/years'),
  createYear: (data) => api.post('/academic/years', data),
  updateYear: (id, data) => api.put(`/academic/years/${id}`, data),
  deleteYear: (id) => api.delete(`/academic/years/${id}`),

  getSemesters: (yearId) =>
    api.get(yearId ? `/academic/semesters?academicYear=${yearId}` : '/academic/semesters'),
  createSemester: (data) => api.post('/academic/semesters', data),
  updateSemester: (id, data) => api.put(`/academic/semesters/${id}`, data),
  deleteSemester: (id) => api.delete(`/academic/semesters/${id}`),

  getDepartments: () => api.get('/academic/departments'),
  createDepartment: (data) => api.post('/academic/departments', data),
  updateDepartment: (id, data) => api.put(`/academic/departments/${id}`, data),
  deleteDepartment: (id) => api.delete(`/academic/departments/${id}`),

  getDivisions: (deptId, semId) => {
    const params = new URLSearchParams();
    if (deptId) params.set('department', deptId);
    if (semId) params.set('semester', semId);
    const qs = params.toString();
    return api.get(qs ? `/academic/divisions?${qs}` : '/academic/divisions');
  },
  createDivision: (data) => api.post('/academic/divisions', data),
  updateDivision: (id, data) => api.put(`/academic/divisions/${id}`, data),
  deleteDivision: (id) => api.delete(`/academic/divisions/${id}`),

  getBatches: (divId) =>
    api.get(divId ? `/academic/batches?division=${divId}` : '/academic/batches'),
  createBatch: (data) => api.post('/academic/batches', data),
  updateBatch: (id, data) => api.put(`/academic/batches/${id}`, data),
  deleteBatch: (id) => api.delete(`/academic/batches/${id}`),
};

export const configApi = {
  getConfig: () => api.get('/config'),
  updateConfig: (data) => api.put('/config', data),
  initializeConfig: (data) => api.post('/config/initialize', data),
};

export const facultyApi = {
  getFaculty: () => api.get('/faculty'),
  createFaculty: (data) => api.post('/faculty', data),
  updateFaculty: (id, data) => api.put(`/faculty/${id}`, data),
  deleteFaculty: (id) => api.delete(`/faculty/${id}`),
  getAvailability: (id) => api.get(`/faculty/${id}/availability`),
  updateAvailability: (id, schedule) => api.put(`/faculty/${id}/availability`, { schedule }),
  getLeaves: (id) => api.get(`/faculty/${id}/leave`),
  createLeave: (id, data) => api.post(`/faculty/${id}/leave`, data),
};

export const subjectApi = {
  getSubjects: (filters = {}) => {
    const params = new URLSearchParams();
    if (filters.department) params.set('department', filters.department);
    if (filters.semester) params.set('semester', filters.semester);
    if (filters.division) params.set('division', filters.division);
    const qs = params.toString();
    return api.get(qs ? `/subject?${qs}` : '/subject');
  },
  getSessions: (filters = {}) => {
    const params = new URLSearchParams();
    if (filters.subjectId) params.set('subjectId', filters.subjectId);
    if (filters.divisionId) params.set('divisionId', filters.divisionId);
    const qs = params.toString();
    return api.get(qs ? `/subject/sessions?${qs}` : '/subject/sessions');
  },
  createSubject: (data) => api.post('/subject', data),
  updateSubject: (id, data) => api.put(`/subject/${id}`, data),
  deleteSubject: (id) => api.delete(`/subject/${id}`),
};

export const resourceApi = {
  getResources: (filters = {}) => {
    const params = new URLSearchParams();
    if (filters.category) params.set('category', filters.category);
    if (filters.typeId) params.set('typeId', filters.typeId);
    const qs = params.toString();
    return api.get(qs ? `/resources?${qs}` : '/resources');
  },
  createResource: (data) => api.post('/resources', data),
  updateResource: (id, data) => api.put(`/resources/${id}`, data),
  deleteResource: (id) => api.delete(`/resources/${id}`),
  getResourceTypes: () => api.get('/resources/types'),
  createResourceType: (data) => api.post('/resources/types', data),
  updateResourceType: (id, data) => api.put(`/resources/types/${id}`, data),
  deleteResourceType: (id) => api.delete(`/resources/types/${id}`),
};

export const equipmentApi = {
  getEquipment: () => api.get('/equipment'),
  createEquipment: (data) => api.post('/equipment', data),
  updateEquipment: (id, data) => api.put(`/equipment/${id}`, data),
  deleteEquipment: (id) => api.delete(`/equipment/${id}`),
};
