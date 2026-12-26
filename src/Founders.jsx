import React from 'react';
import { BadgePercent } from 'lucide-react';
import { lang } from './i18n';
import './growth.css';

const percent = (n) => n.toLocaleString({ pt: 'pt-BR', en: 'en-US', es: 'es' }[lang]) + '%';
const date = (iso) => new Date(iso + 'T12:00:00Z').toLocaleDateString({ pt: 'pt-BR', en: 'en-US', es: 'es' }[lang], { timeZone: 'UTC' });
const term = (n) => (n === 1 ? '1 mês' : `${n} meses`);

export function FounderLine({ offer }) {
  return (
    <p className="founder-line">
      <BadgePercent size={20} aria-hidden="true" />
      <span>
        Anfitriões fundadores pagam {percent(offer.commission)} de comissão, no lugar de {percent(offer.standard)}, por {term(offer.months)}.
      </span>
    </p>
  );
}
export function FounderOffer({ offer, navigate, Link }) {
  return (
    <section className="founder-offer">
      <div className="founder-number">
        <b>{percent(offer.commission)}</b>
        <s>{percent(offer.standard)}</s>
      </div>
      <div>
        <h2>Seja um anfitrião fundador</h2>
        <p>
          Quem envia o primeiro imóvel agora garante {percent(offer.commission)} de comissão por {term(offer.months)}, contados da publicação do
          anúncio. Depois vale a comissão padrão.
        </p>
        <p className="founder-left">{offer.left === 1 ? 'Resta 1 vaga' : `Restam ${offer.left} vagas`}</p>
        <Link to="/anunciar/novo" navigate={navigate} className="accent-button">
          Garantir minha vaga
        </Link>
      </div>
    </section>
  );
}
export function FounderBadge({ founder }) {
  if (!founder) return null;
  return (
    <p className="founder-badge">
      <BadgePercent size={20} aria-hidden="true" />
      <span>
        <b>Anfitrião fundador</b>{' '}
        {founder.until
          ? `Comissão de ${percent(founder.commission)} nas reservas feitas até ${date(founder.until)}.`
          : `Comissão de ${percent(founder.commission)} garantida. O prazo começa quando seu anúncio for publicado.`}
      </span>
    </p>
  );
}
