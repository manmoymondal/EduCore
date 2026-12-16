/**
 * E-Learning Platform - Registration Page Controller
 */
import { api } from './api.js';
import { auth } from './auth.js';

document.addEventListener('DOMContentLoaded', () => {
  // If already logged in, redirect straight to portal
  if (auth.isAuthenticated()) {
    window.location.replace('./student/index.html');
    return;
  }

  // Initialize Lucide icons
  if (window.lucide) {
    window.lucide.createIcons();
  }

  const form = document.getElementById('register-form');
  const nameInput = document.getElementById('name');
  const emailInput = document.getElementById('email');
  const passwordInput = document.getElementById('password');
  const confirmPasswordInput = document.getElementById('confirm-password');
  const submitBtn = document.getElementById('submit-btn');
  const btnText = document.getElementById('btn-text');
  const errorAlert = document.getElementById('error-alert');
  const errorMessage = document.getElementById('error-message');
  const successAlert = document.getElementById('success-alert');
  const successMessage = document.getElementById('success-message');

  function showError(msg) {
    errorMessage.textContent = msg || 'An error occurred during registration.';
    errorAlert.classList.remove('hidden');
    successAlert.classList.add('hidden');
  }

  function showSuccess(msg) {
    successMessage.textContent = msg;
    successAlert.classList.remove('hidden');
    errorAlert.classList.add('hidden');
  }

  function hideAlerts() {
    errorAlert.classList.add('hidden');
    successAlert.classList.add('hidden');
  }

  function setLoading(loading) {
    submitBtn.disabled = loading;
    if (loading) {
      btnText.textContent = 'Creating account...';
      submitBtn.classList.add('opacity-75', 'cursor-not-allowed');
    } else {
      btnText.textContent = 'Create Student Account';
      submitBtn.classList.remove('opacity-75', 'cursor-not-allowed');
    }
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    hideAlerts();

    const name = nameInput.value.trim();
    const email = emailInput.value.trim();
    const password = passwordInput.value;
    const confirmPassword = confirmPasswordInput.value;

    if (!name || !email || !password) {
      showError('Please fill in all required fields.');
      return;
    }

    if (password.length < 8) {
      showError('Password must be at least 8 characters long.');
      return;
    }

    if (password !== confirmPassword) {
      showError('Passwords do not match. Please re-enter.');
      return;
    }

    setLoading(true);

    try {
      const response = await api.auth.register({ name, email, password });

      if (response?.success) {
        showSuccess('Registration successful! Signing you in...');

        // Automatically log in the user
        try {
          const loginRes = await api.auth.login({ email, password });
          if (loginRes?.data?.accessToken && loginRes?.data?.user) {
            auth.setToken(loginRes.data.accessToken);
            auth.setUser(loginRes.data.user);
            setTimeout(() => {
              window.location.replace('./student/index.html');
            }, 1000);
            return;
          }
        } catch {
          // If auto login fails, send them to login page
          setTimeout(() => {
            window.location.replace('./login.html');
          }, 1500);
        }
      } else {
        showError(response?.message || 'Registration failed.');
      }
    } catch (err) {
      showError(err.message || 'Could not register. Email may already be in use.');
    } finally {
      setLoading(false);
    }
  });
});
