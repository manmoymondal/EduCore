/**
 * E-Learning Platform - Authentication Helpers & Route Guards
 */
import { CONFIG } from './config.js';

export const auth = {
  /**
   * Get the saved JWT access token
   */
  getToken() {
    return localStorage.getItem(CONFIG.STORAGE_KEYS.TOKEN);
  },

  /**
   * Save the JWT access token
   */
  setToken(token) {
    if (token) {
      localStorage.setItem(CONFIG.STORAGE_KEYS.TOKEN, token);
    } else {
      localStorage.removeItem(CONFIG.STORAGE_KEYS.TOKEN);
    }
  },

  /**
   * Get current stored user object
   */
  getUser() {
    const raw = localStorage.getItem(CONFIG.STORAGE_KEYS.USER);
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  },

  /**
   * Save current user object
   */
  setUser(user) {
    if (user) {
      localStorage.setItem(CONFIG.STORAGE_KEYS.USER, JSON.stringify(user));
    } else {
      localStorage.removeItem(CONFIG.STORAGE_KEYS.USER);
    }
  },

  /**
   * Check if user is authenticated
   */
  isAuthenticated() {
    return !!this.getToken() && !!this.getUser();
  },

  /**
   * Get user role (STUDENT, INSTRUCTOR, ADMIN)
   */
  getRole() {
    const user = this.getUser();
    return user?.role || null;
  },

  /**
   * Clear all auth session data
   */
  logout() {
    localStorage.removeItem(CONFIG.STORAGE_KEYS.TOKEN);
    localStorage.removeItem(CONFIG.STORAGE_KEYS.USER);
  },

  /**
   * Guard a page: ensures user is authenticated and matches required role.
   * If not logged in, redirects to login page.
   * If wrong role, redirects to the user's appropriate portal.
   */
  requireAuth(requiredRole = 'STUDENT', loginPath = '../login.html') {
    if (!this.isAuthenticated()) {
      sessionStorage.setItem('redirect_after_login', window.location.href);
      window.location.replace(loginPath);
      return false;
    }

    const currentRole = this.getRole();
    if (requiredRole && currentRole !== requiredRole) {
      if (currentRole === 'ADMIN') {
        window.location.replace('../admin/dashboard.html');
      } else if (currentRole === 'INSTRUCTOR') {
        window.location.replace('../instructor/dashboard.html');
      } else {
        window.location.replace('../student/index.html');
      }
      return false;
    }

    return true;
  }
};
