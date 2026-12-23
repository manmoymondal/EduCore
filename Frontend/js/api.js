/**
 * EduCore - Centralized API Service
 * Encapsulates all backend REST endpoints matching OpenAPI specification.
 */
import { CONFIG } from './config.js';
import { auth } from './auth.js';

class ApiService {
  constructor() {
    this.baseUrl = CONFIG.API_BASE_URL;
  }

  /**
   * Generic fetch wrapper with token injection and error normalization
   */
  async request(endpoint, options = {}) {
    const url = `${this.baseUrl}${endpoint}`;
    const headers = options.headers || {};

    // Do not set Content-Type if sending FormData (browser sets boundary automatically)
    if (!(options.body instanceof FormData) && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }

    // Attach JWT Bearer token if available
    const token = auth.getToken();
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    const config = {
      ...options,
      headers
    };

    try {
      const response = await fetch(url, config);
      const data = await response.json().catch(() => null);

      if (!response.ok) {
        // If 401 Unauthorized occurs on an authenticated route, clear stale token
        if (response.status === 401 && token) {
          auth.logout();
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

      return data;
    } catch (err) {
      // Re-throw normalized error
      throw err;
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
      return this.request('/auth/me');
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
      return this.request('/categories');
    },

    getById: (categoryId) => {
      return this.request(`/categories/${categoryId}`);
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
      return this.request(`/courses${qs}`);
    },

    getById: (courseId) => {
      return this.request(`/courses/${courseId}`);
    },

    getCurriculum: (courseId) => {
      return this.request(`/courses/${courseId}/modules`);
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
      return this.request(`/enrollments/my-courses${qs}`);
    },

    getStatus: (courseId) => {
      return this.request(`/courses/${courseId}/enrollment`);
    }
  };

  // ---------------------------------------------------------------------------
  // LEARNING APIs (/api/v1/lessons & /api/v1/courses/:id/progress)
  // ---------------------------------------------------------------------------
  learning = {
    getLesson: (lessonId) => {
      return this.request(`/lessons/${lessonId}`);
    },

    getLessonProgress: (lessonId) => {
      return this.request(`/lessons/${lessonId}/progress`);
    },

    updateLessonProgress: (lessonId, isCompleted) => {
      return this.request(`/lessons/${lessonId}/progress`, {
        method: 'PATCH',
        body: JSON.stringify({ isCompleted })
      });
    },

    getCourseProgress: (courseId) => {
      return this.request(`/courses/${courseId}/progress`);
    },

    getCourseContent: (courseId) => {
      return this.request(`/courses/${courseId}/learning`);
    }
  };

  // ---------------------------------------------------------------------------
  // DASHBOARD APIs (/api/v1/student/dashboard & /admin/dashboard & /instructor/dashboard)
  // ---------------------------------------------------------------------------
  dashboard = {
    getStudentDashboard: () => {
      return this.request('/student/dashboard');
    },

    getAdminDashboard: () => {
      return this.request('/admin/dashboard');
    },

    getInstructorDashboard: () => {
      return this.request('/instructor/dashboard');
    }
  };

  // ---------------------------------------------------------------------------
  // ADMIN APIs
  // ---------------------------------------------------------------------------
  admin = {
    getDashboard: () => {
      return this.request('/admin/dashboard');
    },

    getUsers: (params = {}) => {
      const query = new URLSearchParams();
      if (params.page) query.append('page', params.page);
      if (params.limit) query.append('limit', params.limit);
      if (params.role) query.append('role', params.role);
      const qs = query.toString() ? `?${query.toString()}` : '';
      return this.request(`/users${qs}`);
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
      return this.request(`/admin/revisions?${query.toString()}`);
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
      return this.request(`/admin/enrollments${qs}`);
    }
  };

  // ---------------------------------------------------------------------------
  // INSTRUCTOR APIs
  // ---------------------------------------------------------------------------
  instructor = {
    getDashboard: () => {
      return this.request('/instructor/dashboard');
    },

    getCourses: (params = {}) => {
      const query = new URLSearchParams();
      query.append('limit', params.limit || 100);
      if (params.page) query.append('page', params.page);
      return this.request(`/instructor/courses?${query.toString()}`);
    },

    getCourseDetails: (courseId) => {
      return this.request(`/instructor/courses/${courseId}`);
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
      return this.request(`/instructor/students${qs}`);
    },

    getRevisions: (courseId) => {
      return this.request(`/courses/${courseId}/revisions`);
    },

    createRevision: (courseId) => {
      return this.request(`/courses/${courseId}/revisions`, {
        method: 'POST'
      });
    },

    getRevisionById: (courseId, revisionId) => {
      return this.request(`/courses/${courseId}/revisions/${revisionId}`);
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
      return this.request('/profile/me');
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
