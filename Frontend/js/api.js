/**
 * EduCore - Centralized API Service
 * Encapsulates all backend REST endpoints matching OpenAPI specification.
 */
import { CONFIG } from './config.js';
import { auth } from './auth.js';

const cloneData = (value) => {
  if (value === undefined) return value;
  if (typeof structuredClone === 'function') return structuredClone(value);
  return JSON.parse(JSON.stringify(value));
};

class ApiService {
  constructor() {
    this.baseUrl = CONFIG.API_BASE_URL;
    this.memoryCache = new Map();
    this.inflightGets = new Map();
    this.cacheEpoch = 0;
  }

  /**
   * Drop all cached GET responses. Called after successful mutations and
   * whenever the authentication session changes.
   */
  clearCache() {
    this.memoryCache.clear();
    this.inflightGets.clear();
    this.cacheEpoch += 1;
  }

  /**
   * Generic fetch wrapper with token injection, error normalization,
   * short-lived GET caching, and in-flight request deduplication.
   */
  async request(endpoint, options = {}) {
    const { cacheTtl = 0, ...requestOptions } = options;
    const method = (requestOptions.method || 'GET').toUpperCase();
    const isGet = method === 'GET';
    const url = `${this.baseUrl}${endpoint}`;
    const headers = { ...(requestOptions.headers || {}) };
    const token = auth.getToken();

    const cacheKey = isGet && cacheTtl > 0
      ? `${token ? token.slice(-16) : 'anon'}:${endpoint}`
      : null;

    if (cacheKey) {
      const cached = this.memoryCache.get(cacheKey);
      if (cached) {
        if (cached.expiresAt > Date.now()) {
          return cloneData(cached.data);
        }
        this.memoryCache.delete(cacheKey);
      }

      const inflight = this.inflightGets.get(cacheKey);
      if (inflight && inflight.epoch === this.cacheEpoch) {
        return cloneData(await inflight.promise);
      }
    }

    // Do not set Content-Type if sending FormData (browser sets boundary automatically)
    if (!(requestOptions.body instanceof FormData) && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }

    // Attach JWT Bearer token if available
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    const config = {
      ...requestOptions,
      headers
    };

    const epoch = this.cacheEpoch;

    const execute = async () => {
      try {
        const response = await fetch(url, config);
        const data = await response.json().catch(() => null);

        if (!response.ok) {
          // If 401 Unauthorized occurs on an authenticated route, clear stale token
          if (response.status === 401 && token) {
            auth.logout();
            this.clearCache();
            // Optionally trigger redirect if on an authenticated page
            if (window.location.pathname.includes('/student/') ||
                window.location.pathname.includes('/instructor/') ||
                window.location.pathname.includes('/admin/')) {
              window.location.replace('../login.html');
            }
          }

          const errorMessage = data?.message || `Request failed with status ${response.status}`;
          const error = new Error(errorMessage);
          error.status = response.status;
          error.data = data;
          throw error;
        }

        // Any successful mutation invalidates cached reads before callers
        // can issue their next request.
        if (!isGet) {
          this.clearCache();
        } else if (cacheKey && this.cacheEpoch === epoch) {
          this.memoryCache.set(cacheKey, {
            data: cloneData(data),
            expiresAt: Date.now() + cacheTtl
          });
        }

        return data;
      } catch (err) {
        // Re-throw normalized error
        throw err;
      }
    };

    if (!cacheKey) {
      return execute();
    }

    const entry = {
      epoch: this.cacheEpoch,
      promise: execute()
    };
    this.inflightGets.set(cacheKey, entry);

    try {
      return cloneData(await entry.promise);
    } finally {
      if (this.inflightGets.get(cacheKey) === entry) {
        this.inflightGets.delete(cacheKey);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // AUTHENTICATION APIs (/api/v1/auth)
  // ---------------------------------------------------------------------------
  auth = {
    register: (payload) => {
      return this.request('/auth/register', {
        method: 'POST',
        body: JSON.stringify(payload)
      });
    },

    login: (credentials) => {
      return this.request('/auth/login', {
        method: 'POST',
        body: JSON.stringify(credentials)
      });
    },

    getMe: () => {
      return this.request('/auth/me', { cacheTtl: 30_000 });
    },

    changePassword: ({ currentPassword, newPassword }) => {
      return this.request('/auth/change-password', {
        method: 'PATCH',
        body: JSON.stringify({ currentPassword, newPassword })
      });
    }
  };

  // ---------------------------------------------------------------------------
  // CATEGORIES APIs (/api/v1/categories)
  // ---------------------------------------------------------------------------
  categories = {
    getAll: () => {
      return this.request('/categories', { cacheTtl: 300_000 });
    },

    getById: (categoryId) => {
      return this.request(`/categories/${categoryId}`, { cacheTtl: 300_000 });
    }
  };

  // ---------------------------------------------------------------------------
  // COURSES APIs (/api/v1/courses)
  // ---------------------------------------------------------------------------
  courses = {
    getAll: (params = {}) => {
      const query = new URLSearchParams();
      if (params.page) query.append('page', params.page);
      if (params.limit) query.append('limit', params.limit);
      if (params.search) query.append('search', params.search);
      if (params.categoryId) query.append('categoryId', params.categoryId);
      if (params.difficulty) query.append('difficulty', params.difficulty);

      const qs = query.toString() ? `?${query.toString()}` : '';
      return this.request(`/courses${qs}`, { cacheTtl: 60_000 });
    },

    getById: (courseId) => {
      return this.request(`/courses/${courseId}`, { cacheTtl: 60_000 });
    },

    getCurriculum: (courseId) => {
      return this.request(`/courses/${courseId}/modules`, { cacheTtl: 60_000 });
    }
  };

  // ---------------------------------------------------------------------------
  // ENROLLMENTS APIs (/api/v1/courses/:id/enroll & /api/v1/enrollments)
  // ---------------------------------------------------------------------------
  enrollments = {
    enroll: (courseId) => {
      return this.request(`/courses/${courseId}/enroll`, {
        method: 'POST'
      });
    },

    cancel: (courseId) => {
      return this.request(`/courses/${courseId}/enroll`, {
        method: 'DELETE'
      });
    },

    getMyCourses: (params = {}) => {
      const query = new URLSearchParams();
      if (params.page) query.append('page', params.page);
      if (params.limit) query.append('limit', params.limit);
      if (params.status) query.append('status', params.status);

      const qs = query.toString() ? `?${query.toString()}` : '';
      return this.request(`/enrollments/my-courses${qs}`, { cacheTtl: 20_000 });
    },

    getStatus: (courseId) => {
      return this.request(`/courses/${courseId}/enrollment`, { cacheTtl: 20_000 });
    }
  };

  // ---------------------------------------------------------------------------
  // LEARNING APIs (/api/v1/lessons & /api/v1/courses/:id/progress)
  // ---------------------------------------------------------------------------
  learning = {
    getLesson: (lessonId) => {
      return this.request(`/lessons/${lessonId}`, { cacheTtl: 30_000 });
    },

    getLessonProgress: (lessonId) => {
      return this.request(`/lessons/${lessonId}/progress`, { cacheTtl: 30_000 });
    },

    updateLessonProgress: (lessonId, isCompleted) => {
      return this.request(`/lessons/${lessonId}/progress`, {
        method: 'PATCH',
        body: JSON.stringify({ isCompleted })
      });
    },

    getCourseProgress: (courseId) => {
      return this.request(`/courses/${courseId}/progress`, { cacheTtl: 20_000 });
    },

    getCourseContent: (courseId) => {
      return this.request(`/courses/${courseId}/learning`, { cacheTtl: 20_000 });
    }
  };

  // ---------------------------------------------------------------------------
  // DASHBOARD APIs (/api/v1/student/dashboard & /admin/dashboard & /instructor/dashboard)
  // ---------------------------------------------------------------------------
  dashboard = {
    getStudentDashboard: () => {
      return this.request('/student/dashboard', { cacheTtl: 20_000 });
    },

    getAdminDashboard: () => {
      return this.request('/admin/dashboard', { cacheTtl: 15_000 });
    },

    getInstructorDashboard: () => {
      return this.request('/instructor/dashboard', { cacheTtl: 15_000 });
    }
  };

  // ---------------------------------------------------------------------------
  // ADMIN APIs
  // ---------------------------------------------------------------------------
  admin = {
    getDashboard: () => {
      return this.request('/admin/dashboard', { cacheTtl: 15_000 });
    },

    getUsers: (params = {}) => {
      const query = new URLSearchParams();
      if (params.page) query.append('page', params.page);
      if (params.limit) query.append('limit', params.limit);
      if (params.role) query.append('role', params.role);
      const qs = query.toString() ? `?${query.toString()}` : '';
      return this.request(`/users${qs}`, { cacheTtl: 20_000 });
    },

    createInstructor: (data) => {
      return this.request('/users/instructors', {
        method: 'POST',
        body: JSON.stringify(data)
      });
    },

    updateUserStatus: (userId, isActive) => {
      return this.request(`/users/${userId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive })
      });
    },

    createCategory: (data) => {
      return this.request('/categories', {
        method: 'POST',
        body: JSON.stringify(data)
      });
    },

    deleteCategory: (categoryId) => {
      return this.request(`/categories/${categoryId}`, {
        method: 'DELETE'
      });
    },

    getRevisions: (params = {}) => {
      const query = new URLSearchParams();
      query.append('limit', params.limit || 100);
      if (params.status) query.append('status', params.status);
      return this.request(`/admin/revisions?${query.toString()}`, { cacheTtl: 15_000 });
    },

    reviewRevision: (revisionId, { status, reviewComment }) => {
      return this.request(`/admin/revisions/${revisionId}/review`, {
        method: 'PATCH',
        body: JSON.stringify({ status, reviewComment })
      });
    },

    publishCourse: (courseId) => {
      return this.request(`/admin/courses/${courseId}/publish`, {
        method: 'PATCH'
      });
    },

    getEnrollments: (params = {}) => {
      const query = new URLSearchParams();
      if (params.page) query.append('page', params.page);
      if (params.limit) query.append('limit', params.limit);
      if (params.status) query.append('status', params.status);
      const qs = query.toString() ? `?${query.toString()}` : '';
      return this.request(`/admin/enrollments${qs}`, { cacheTtl: 20_000 });
    }
  };

  // ---------------------------------------------------------------------------
  // INSTRUCTOR APIs
  // ---------------------------------------------------------------------------
  instructor = {
    getDashboard: () => {
      return this.request('/instructor/dashboard', { cacheTtl: 15_000 });
    },

    getCourses: (params = {}) => {
      const query = new URLSearchParams();
      query.append('limit', params.limit || 100);
      if (params.page) query.append('page', params.page);
      return this.request(`/instructor/courses?${query.toString()}`, { cacheTtl: 20_000 });
    },

    getCourseDetails: (courseId) => {
      return this.request(`/instructor/courses/${courseId}`, { cacheTtl: 20_000 });
    },

    createCourse: (data) => {
      return this.request('/courses', {
        method: 'POST',
        body: JSON.stringify(data)
      });
    },

    updateCourse: (courseId, data) => {
      return this.request(`/courses/${courseId}`, {
        method: 'PATCH',
        body: JSON.stringify(data)
      });
    },

    deleteCourse: (courseId) => {
      return this.request(`/courses/${courseId}`, {
        method: 'DELETE'
      });
    },

    getStudents: (params = {}) => {
      const query = new URLSearchParams();
      if (params.page) query.append('page', params.page);
      if (params.limit) query.append('limit', params.limit);
      const qs = query.toString() ? `?${query.toString()}` : '';
      return this.request(`/instructor/students${qs}`, { cacheTtl: 20_000 });
    },

    getRevisions: (courseId) => {
      return this.request(`/courses/${courseId}/revisions`, { cacheTtl: 20_000 });
    },

    createRevision: (courseId) => {
      return this.request(`/courses/${courseId}/revisions`, {
        method: 'POST'
      });
    },

    getRevisionById: (courseId, revisionId) => {
      return this.request(`/courses/${courseId}/revisions/${revisionId}`, { cacheTtl: 20_000 });
    },

    updateRevisionContent: (courseId, revisionId, contentSnapshot) => {
      // Send contentSnapshot directly matching OpenAPI CourseContentSnapshot schema
      const payload = contentSnapshot.contentSnapshot ? contentSnapshot.contentSnapshot : contentSnapshot;
      return this.request(`/courses/${courseId}/revisions/${revisionId}/content`, {
        method: 'PUT',
        body: JSON.stringify(payload)
      });
    },

    submitRevision: (courseId, revisionId) => {
      return this.request(`/courses/${courseId}/revisions/${revisionId}/submit`, {
        method: 'POST'
      });
    },

    uploadVideo: (file) => {
      const formData = new FormData();
      formData.append('file', file);
      return this.request('/uploads/videos', {
        method: 'POST',
        body: formData
      });
    },

    uploadMaterial: (file, title) => {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('title', title);
      return this.request('/uploads/materials', {
        method: 'POST',
        body: formData
      });
    }
  };

  // ---------------------------------------------------------------------------
  // PROFILE APIs (/api/v1/profile/me)
  // ---------------------------------------------------------------------------
  profile = {
    getProfile: () => {
      return this.request('/profile/me', { cacheTtl: 30_000 });
    },

    updateProfile: (data) => {
      return this.request('/profile/me', {
        method: 'PATCH',
        body: JSON.stringify(data)
      });
    }
  };

  // ---------------------------------------------------------------------------
  // UPLOADS APIs (/api/v1/uploads)
  // ---------------------------------------------------------------------------
  uploads = {
    uploadThumbnail: (file) => {
      const formData = new FormData();
      formData.append('file', file);
      return this.request('/uploads/thumbnails', {
        method: 'POST',
        body: formData
      });
    }
  };
}

export const api = new ApiService();
