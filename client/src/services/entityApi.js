import { api } from './apiClient';

export const academicApi = {
  getYears: () => api.get('/academic/years'),
  createYear: (data) => api.post('/academic/years', data),
  
  getSemesters: (yearId) => api.get(yearId ? `/academic/semesters?academicYear=${yearId}` : '/academic/semesters'),
  createSemester: (data) => api.post('/academic/semesters', data),
  
  getDepartments: () => api.get('/academic/departments'),
  createDepartment: (data) => api.post('/academic/departments', data),
  
  getDivisions: (deptId, semId) => {
    let url = '/academic/divisions?';
    if (deptId) url += `department=${deptId}&`;
    if (semId) url += `semester=${semId}`;
    return api.get(url);
  },
  createDivision: (data) => api.post('/academic/divisions', data),
  
  getBatches: (divId) => api.get(divId ? `/academic/batches?division=${divId}` : '/academic/batches'),
  createBatch: (data) => api.post('/academic/batches', data),
};

export const configApi = {
  getConfig: () => api.get('/config'),
  updateConfig: (data) => api.put('/config', data),
  initializeConfig: (data) => api.post('/config/initialize', data)
};

export const facultyApi = {
  getFaculty: () => api.get('/faculty'),
  createFaculty: (data) => api.post('/faculty', data),
  updateFaculty: (id, data) => api.put(`/faculty/${id}`, data),
  deleteFaculty: (id) => api.delete(`/faculty/${id}`),
  getAvailability: (id) => api.get(`/faculty/${id}/availability`),
  updateAvailability: (id, schedule) => api.patch(`/faculty/${id}/availability`, { schedule })
};

export const subjectApi = {
  getSubjects: () => api.get('/subject'),
  createSubject: (data) => api.post('/subject', data),
  updateSubject: (id, data) => api.put(`/subject/${id}`, data),
  deleteSubject: (id) => api.delete(`/subject/${id}`)
};
