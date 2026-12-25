import React from 'react';
import { hourText } from './policies.js';

// Languages of the public site. Portuguese is the source language: it needs no dictionary.
export const languages = { pt: 'Português', en: 'English', es: 'Español' };
const locales = { pt: 'pt-BR', en: 'en', es: 'es' };
const saved = 'vemora-lang';
const isInternal = (path) => /^\/admin(\/|\?|$)/.test(path);

function detect() {
  if (typeof window === 'undefined' || isInternal(window.location.pathname)) return 'pt';
  const asked = new URLSearchParams(window.location.search).get('lang');
  try {
    if (languages[asked]) localStorage.setItem(saved, asked);
    const choice = languages[asked] ? asked : localStorage.getItem(saved);
    if (languages[choice]) return choice;
  } catch {
    if (languages[asked]) return asked;
  }
  for (const code of navigator.languages || [navigator.language]) {
    const short = String(code).slice(0, 2).toLowerCase();
    if (languages[short]) return short;
  }
  return 'en';
}

export const lang = detect();
export const locale = locales[lang];
globalThis.__vemoraLocale = locale;
let dictionary = {};
let patterns;
export function load(entries) {
  dictionary = entries;
  patterns = undefined;
}

export function chooseLanguage(code) {
  try {
    localStorage.setItem(saved, code);
  } catch {}
  const url = new URL(window.location.href);
  url.searchParams.delete('lang');
  // Without storage the choice still travels in the address.
  try {
    if (localStorage.getItem(saved) !== code) throw 0;
  } catch {
    url.searchParams.set('lang', code);
  }
  if (url.href === window.location.href) window.location.reload();
  else window.location.replace(url);
}
export const crossesInternal = (to) =>
  lang !== 'pt' || isInternal(window.location.pathname)
    ? isInternal(to) !== isInternal(window.location.pathname)
    : false;

const fill = (text, values) => text.replace(/\{(\d+)\}/g, (_, i) => values[i] ?? '');
export function t(key, ...values) {
  if (typeof key !== 'string') return key;
  const text = key.trim();
  const found = dictionary[text];
  return fill(found === undefined ? key : key.replace(text, () => found), values);
}

// Dates and times inside a server text arrive in the Portuguese format.
const localize = (value) => {
  const hour = value.match(/^(\d{1,2})h(\d\d)?$/);
  return hour ? hourText(hour[1] + ':' + (hour[2] || '00'), lang) : date(value);
};
// Text that arrives from the server: exact entries first, then the ones with values inside.
export function tr(text) {
  if (typeof text !== 'string' || lang === 'pt') return text;
  if (dictionary[text] !== undefined) return dictionary[text];
  patterns ??= Object.entries(dictionary)
    .filter(([key]) => /\{[a-z]+\}/.test(key))
    .map(([key, value]) => {
      const names = [...key.matchAll(/\{([a-z]+)\}/g)].map((m) => m[1]);
      const source = key.split(/\{[a-z]+\}/).map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('(.+?)');
      return [new RegExp('^' + source + '$', 's'), names, value];
    });
  for (const [test, names, value] of patterns) {
    const match = text.match(test);
    if (match) return value.replace(/\{([a-z]+)\}/g, (_, name) => localize(match[names.indexOf(name) + 1] ?? ''));
  }
  return text;
}

// A sentence with elements inside: "Sinta-se {0}, do check-in ao check-out."
export function rich(key, ...slots) {
  const text = dictionary[key.trim()] ?? key;
  return React.createElement(
    React.Fragment,
    null,
    ...text.split(/(\{\d+\})/).map((part) => (/^\{\d+\}$/.test(part) ? slots[part.slice(1, -1)] : part)),
  );
}

export const date = (br) => {
  if (lang === 'pt' || !/^\d\d\/\d\d\/\d{4}$/.test(br)) return br;
  const [d, m, y] = br.split('/').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
};
