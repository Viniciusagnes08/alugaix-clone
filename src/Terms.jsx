// Terms of use. The text comes from the server, already with the company data and the current version.
import React, { useEffect, useState } from 'react';
import { request } from './Store';
import { lang } from './i18n';
import './rules.css';

// "## " opens a section, "- " a list item and a blank line a new paragraph.
export function Prose({ text }) {
  return text.split(/\n{2,}/).map((block, i) => {
    if (block.startsWith('## ')) return <h2 key={i}>{block.slice(3)}</h2>;
    const lines = block.split('\n');
    return lines.every((l) => l.startsWith('- ')) ? (
      <ul key={i}>
        {lines.map((l) => (
          <li key={l}>{l.slice(2)}</li>
        ))}
      </ul>
    ) : (
      <p key={i}>{block}</p>
    );
  });
}

export default function Terms({ navigate, Link }) {
  const [data, setData] = useState(null),
    [error, setError] = useState('');
  const load = () => {
    setError('');
    request('terms?lang=' + lang)
      .then(setData)
      .catch((e) => setError(e.message));
  };
  useEffect(load, []);
  return (
    <main className="container simple-page terms-page">
      <h1>Termos de uso</h1>
      {error && (
        <p role="alert">
          {error}{' '}
          <button className="text-link" onClick={load}>
            Tentar novamente
          </button>
        </p>
      )}
      {!data && !error && <p>Carregando…</p>}
      {data && (
        <>
          <p className="terms-date">
            Versão {data.version}, de {new Date(data.published).toLocaleDateString('pt-BR', { dateStyle: 'long' })}
          </p>
          <Prose text={data.text} />
          <div className="owner-actions">
            <Link to="/privacidade" navigate={navigate} className="text-link">
              Privacidade e dados
            </Link>
            <Link to="/contato" navigate={navigate} className="text-link">
              Fale com a equipe
            </Link>
          </div>
        </>
      )}
    </main>
  );
}
