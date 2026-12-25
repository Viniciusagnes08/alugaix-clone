import React from 'react';
import { Globe } from 'lucide-react';
import { chooseLanguage, lang, languages } from './i18n';

export default function LanguagePicker({ compact = false }) {
  return (
    <label className={'lang-picker ' + (compact ? 'compact' : '')}>
      <Globe size={17} aria-hidden="true" />
      {compact && <span aria-hidden="true">{lang.toUpperCase()}</span>}
      <select aria-label="Idioma" value={lang} onChange={(e) => chooseLanguage(e.target.value)}>
        {Object.entries(languages).map(([code, name]) => (
          <option key={code} value={code} lang={code}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
}
