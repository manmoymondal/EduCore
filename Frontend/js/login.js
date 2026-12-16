/**
 * E-Learning Platform - Login Page Controller
 */
import { api } from './api.js';
import { auth } from './auth.js';

document.addEventListener('DOMContentLoaded', () => {
  // If already logged in, redirect straight to portal
  if (auth.isAuthenticated()) {
    const role = auth.getRole();
    if (role === 'ADMIN') {
      window.location.replace('./admin/dashboard.html');
    } else if (role === 'INSTRUCTOR') {
      window.location.replace('./instructor/dashboard.html');
    } else {
      window.location.replace('./student/index.html');
    }
    return;
  }

  // Initialize Lucide icons
  if (window.lucide) {
    window.lucide.createIcons();
  }

  const form = document.getElementById('login-form');
  const emailInput = document.getElementById('email');
  const passwordInput = document.getElementById('password');
  const submitBtn = document.getElementById('submit-btn');
  const btnText = document.getElementById('btn-text');
  const errorAlert = document.getElementById('error-alert');
  const errorMessage = document.getElementById('error-message');
  const togglePasswordBtn = document.getElementById('toggle-password');
  const passwordEyeIcon = document.getElementById('password-eye-icon');

  // Toggle Password Visibility
  if (togglePasswordBtn) {
    togglePasswordBtn.addEventListener('click', () => {
      const isPassword = passwordInput.type === 'password';
      passwordInput.type = isPassword ? 'text' : 'password';
      passwordEyeIcon.setAttribute('data-lucide', isPassword ? 'eye-off' : 'eye');
      if (window.lucide) window.lucide.createIcons();
    });
  }

  function showError(msg) {
    errorMessage.textContent = msg || 'An error occurred during sign in.';
    errorAlert.classList.remove('hidden');
  }

  function hideError() {
    errorAlert.classList.add('hidden');
  }

  function setLoading(loading) {
    submitBtn.disabled = loading;
    if (loading) {
      btnText.textContent = 'Signing in...';
      submitBtn.classList.add('opacity-75', 'cursor-not-allowed');
    } else {
      btnText.textContent = 'Sign In';
      submitBtn.classList.remove('opacity-75', 'cursor-not-allowed');
    }
  }

  // Handle Form Submission
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    hideError();

    const email = emailInput.value.trim();
    const password = passwordInput.value;

    if (!email || !password) {
      showError('Please enter both email and password.');
      return;
    }

    setLoading(true);

    try {
      const response = await api.auth.login({ email, password });
      
      if (response?.data?.accessToken && response?.data?.user) {
        auth.setToken(response.data.accessToken);
        auth.setUser(response.data.user);

        // Check if there was a saved redirect URL
        const redirectUrl = sessionStorage.getItem('redirect_after_login');
        sessionStorage.removeItem('redirect_after_login');

        const role = response.data.user.role;
        if (redirectUrl) {
          window.location.replace(redirectUrl);
        } else if (role === 'ADMIN') {
          window.location.replace('./admin/dashboard.html');
        } else if (role === 'INSTRUCTOR') {
          window.location.replace('./instructor/dashboard.html');
        } else {
          window.location.replace('./student/index.html');
        }
      } else {
        showError('Unexpected response from server.');
      }
    } catch (err) {
      showError(err.message || 'Invalid email or password.');
    } finally {
      setLoading(false);
    }
  });
});
