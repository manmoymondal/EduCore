/**
 * E-Learning Platform - Utility Functions
 */

/**
 * Format duration seconds into MM:SS or HH:MM:SS
 */
export function formatSeconds(sec) {
  if (!isFinite(sec) || sec < 0) return '00:00';
  const totalSec = Math.floor(sec);
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;

  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * Format minutes duration (e.g., from lesson duration int) into "XX mins" or "X.X hrs"
 */
export function formatDurationMinutes(mins) {
  if (!mins || mins <= 0) return '0 mins';
  if (mins < 60) return `${mins} mins`;
  const hrs = (mins / 60).toFixed(1);
  return `${hrs} hrs`;
}

/**
 * Format byte file size to human readable (KB, MB, GB)
 */
export function formatBytes(bytes) {
  if (bytes === null || bytes === undefined || isNaN(bytes)) return 'Unknown size';
  const num = Number(bytes);
  if (num === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(num) / Math.log(k));
  return `${(num / Math.pow(k, i)).toFixed(1)} ${sizes[i]}`;
}

/**
 * Format ISO date string to friendly display
 */
export function formatDate(dateStr) {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  });
}

/**
 * Extract 2-letter uppercase initials from full name
 */
export function getInitials(name) {
  if (!name || typeof name !== 'string') return 'ST';
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/**
 * Basic HTML escaping to prevent XSS
 */
export function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/**
 * Extract YouTube ID from various YouTube URL formats
 */
export function parseYouTubeId(url) {
  if (!url) return null;
  const regExp = /^.*(youtu\.be\/|v\/|u\/\w\/|embed\/|watch\?v=|\&v=)([^#\&\?]*).*/;
  const match = url.match(regExp);
  return match && match[2].length === 11 ? match[2] : null;
}

/**
 * Category & Accent Color Mappings
 */
export const accentClasses = {
  indigo: { bg: 'bg-indigo-50', text: 'text-indigo-600', bar: 'bg-indigo-600', badge: 'bg-indigo-100 text-indigo-700' },
  emerald: { bg: 'bg-emerald-50', text: 'text-emerald-600', bar: 'bg-emerald-600', badge: 'bg-emerald-100 text-emerald-700' },
  amber: { bg: 'bg-amber-50', text: 'text-amber-600', bar: 'bg-amber-500', badge: 'bg-amber-100 text-amber-800' },
  violet: { bg: 'bg-violet-50', text: 'text-violet-600', bar: 'bg-violet-600', badge: 'bg-violet-100 text-violet-700' },
  sky: { bg: 'bg-sky-50', text: 'text-sky-600', bar: 'bg-sky-600', badge: 'bg-sky-100 text-sky-700' },
  rose: { bg: 'bg-rose-50', text: 'text-rose-600', bar: 'bg-rose-600', badge: 'bg-rose-100 text-rose-700' }
};

/**
 * Pick an accent color based on category name
 */
export function getCategoryAccent(categoryName = '') {
  const lower = (categoryName || '').toLowerCase();
  if (lower.includes('develop') || lower.includes('web') || lower.includes('code')) return 'indigo';
  if (lower.includes('design') || lower.includes('ui') || lower.includes('ux')) return 'emerald';
  if (lower.includes('computer') || lower.includes('algo') || lower.includes('science')) return 'amber';
  if (lower.includes('data') || lower.includes('ai') || lower.includes('machine')) return 'violet';
  if (lower.includes('cloud') || lower.includes('devops')) return 'sky';
  return 'indigo';
}

/**
 * Global Toast Notification Controller
 */
let toastTimeout = null;
export function showToast(message, type = 'success') {
  const toast = document.getElementById('toast');
  const toastMsg = document.getElementById('toast-message');
  if (!toast || !toastMsg) {
    console.log(`[Toast ${type}]: ${message}`);
    return;
  }

  toastMsg.textContent = message;
  toast.classList.remove('hidden');
  toast.classList.add('flex');

  if (window.lucide) {
    window.lucide.createIcons();
  }

  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => {
    toast.classList.add('hidden');
    toast.classList.remove('flex');
  }, 3500);
}

/**
 * Client-side downloadable PDF generator (pure browser Blob)
 */
export function triggerPdfDownload(filename, title, subtitle, lines = []) {
  const contentLines = [
    title,
    subtitle,
    ...lines
  ];

  const escapedText = contentLines
    .map((line, idx) => `BT /F1 ${idx === 0 ? 14 : 11} Tf 50 ${750 - idx * 24} Td (${String(line).replace(/[()\\]/g, '')}) Tj ET`)
    .join('\n');

  const pdfContent = `%PDF-1.4
1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj
2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj
3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj
4 0 obj << /Length ${escapedText.length} >> stream
${escapedText}
endstream endobj
5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj
xref
0 6
0000000000 65535 f 
0000000009 00000 n 
0000000058 00000 n 
0000000115 00000 n 
0000000229 00000 n 
0000000330 00000 n 
trailer << /Size 6 /Root 1 0 R >>
startxref
398
%%EOF`;

  const blob = new Blob([pdfContent], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.pdf') ? filename : `${filename}.pdf`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
