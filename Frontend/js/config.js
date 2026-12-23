/**
 * EduCore - Configuration
 */
const isSameOriginHost =
  typeof window !== 'undefined' &&
  (window.location.protocol === 'https:' || window.location.port === '5000');

export const CONFIG = {
  API_BASE_URL: isSameOriginHost
    ? `${window.location.origin}/api/v1`
    : 'http://localhost:5000/api/v1',
  UPLOADS_BASE_URL: isSameOriginHost
    ? window.location.origin
    : 'http://localhost:5000',
  DEFAULT_PAGE_SIZE: 10,
  STORAGE_KEYS: {
    TOKEN: 'elearning_token',
    USER: 'elearning_user',
    NOTES_PREFIX: 'elearning_notes_',
    ACTIVE_TAB: 'elearning_active_tab',
    ACTIVE_COURSE_ID: 'elearning_active_course_id',
    ACTIVE_LESSON_ID: 'elearning_active_lesson_id'
  }
};
