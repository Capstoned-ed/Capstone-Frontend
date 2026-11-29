import apiClient from './client';

export const windowsApi = {
  async list(params = {}) {
    const response = await apiClient.get('/api/windows/', { params });
    const data = Array.isArray(response.data)
      ? response.data
      : response.data?.results || [];
    return data;
  },

  async get(id) {
    const response = await apiClient.get(`/api/windows/${id}/`);
    return response.data;
  },

  async create(payload) {
    const response = await apiClient.post('/api/windows/', payload);
    return response.data;
  },

  async update(id, payload) {
    const response = await apiClient.patch(`/api/windows/${id}/`, payload);
    return response.data;
  },

  async remove(id) {
    const response = await apiClient.delete(`/api/windows/${id}/`);
    return response.data;
  },
};

export default windowsApi;
