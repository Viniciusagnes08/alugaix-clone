import { lang, load, locale } from './i18n';

// The dictionary must be ready before the pages are evaluated; Portuguese downloads nothing extra.
const dictionaries = { en: () => import('./locales/en.json'), es: () => import('./locales/es.json') };
try {
  if (dictionaries[lang]) load((await dictionaries[lang]()).default);
} catch {
  console.error('Tradução indisponível; o site segue em português.');
}
document.documentElement.lang = locale;
await import('./main.jsx');
