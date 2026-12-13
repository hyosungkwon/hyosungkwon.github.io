// UI 공통 포맷·이스케이프·초상화 헬퍼.
import { GENERAL_PORTRAITS } from './portraits.js';

export function fmt(n) {
  return Math.floor(Number(n) || 0).toLocaleString('ko-KR');
}

export function el(id) {
  return document.getElementById(id);
}

export function escapeHtml(text) {
  return String(text == null ? '' : text)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

export function portraitHtml(generalId, className, name) {
  const src = GENERAL_PORTRAITS[generalId];
  if (!src) return '';
  return '<img class="general-portrait ' + (className || '') + '" src="' + src +
    '" alt="' + escapeHtml(name || '장수') + ' 초상화" loading="lazy">';
}

export function factorText(factor) {
  const pct = Math.round((factor || 0) * 1000) / 10;
  return (pct > 0 ? '+' : '') + pct + '%';
}

export function pctText(pct) {
  const rounded = Math.round((pct || 0) * 10) / 10;
  return '+' + (Number.isInteger(rounded) ? rounded : rounded.toFixed(1)) + '%';
}
