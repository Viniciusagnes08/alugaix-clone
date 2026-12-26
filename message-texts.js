// Every automatic message: who gets it, where its button leads and the text in three languages.
// Portuguese is the text that the panel edits first; "essential" ones also go by WhatsApp by default.
const trips = '/viajante?aba=viagens',
  paid = '/viajante?aba=pagamentos',
  earnings = '/anfitriao?aba=ganhos';
const guest = (essential, path, title, body, days, en, es) => ({ audience: 'guest', essential, path, title, body, days, en, es });
const host = (essential, path, title, body, en, es) => ({ audience: 'host', essential, path, title, body, days: 0, en, es });
const team = (path, title, body) => ({ audience: 'admin', essential: false, path, title, body, days: 0 });

export const catalog = {
  confirmed: guest(true, trips, 'Reserva confirmada',
    'Sua estadia em {imovel} foi confirmada para {entrada} a {saida}. Total de {total}.', 0,
    ['Booking confirmed', 'Your stay at {imovel} is confirmed from {entrada} to {saida}. The total is {total}.'],
    ['Reserva confirmada', 'Tu estadía en {imovel} está confirmada del {entrada} al {saida}. Total de {total}.']),
  changed: guest(true, trips, 'Reserva atualizada',
    'Sua reserva em {imovel} mudou. Confira o período de {entrada} a {saida} e o total de {total}.', 0,
    ['Booking updated', 'Your booking at {imovel} has changed. Check the dates, from {entrada} to {saida}, and the total of {total}.'],
    ['Reserva actualizada', 'Tu reserva en {imovel} cambió. Revisa el período del {entrada} al {saida} y el total de {total}.']),
  cancelled: guest(true, trips, 'Reserva cancelada',
    'A reserva de {entrada} a {saida} em {imovel} foi cancelada. Valor a devolver: {devolucao}. Acompanhe em Minhas viagens.', 0,
    ['Booking cancelled', 'The booking from {entrada} to {saida} at {imovel} was cancelled. Amount to be refunded: {devolucao}. Follow it in My trips.'],
    ['Reserva cancelada', 'La reserva del {entrada} al {saida} en {imovel} fue cancelada. Valor a devolver: {devolucao}. Consúltalo en Mis viajes.']),
  reminder: guest(true, paid, 'Lembrete de pagamento',
    'Sua estadia em {imovel} começa em {entrada}. O saldo em aberto é {saldo}. Confira os pagamentos em Minhas viagens.', 3,
    ['Payment reminder', 'Your stay at {imovel} starts on {entrada}. The open balance is {saldo}. See your payments in My trips.'],
    ['Recordatorio de pago', 'Tu estadía en {imovel} empieza el {entrada}. El saldo pendiente es {saldo}. Consulta los pagos en Mis viajes.']),
  checkin: guest(true, trips, 'Prepare seu check-in',
    'Sua entrada em {imovel} está prevista para {entrada}, a partir das {checkin}. Consulte as orientações em Minhas viagens.', 1,
    ['Get ready for check-in', 'Your check-in at {imovel} is on {entrada}, from {checkin}. See the arrival instructions in My trips.'],
    ['Prepara tu check-in', 'Tu entrada en {imovel} es el {entrada}, a partir de las {checkin}. Consulta las indicaciones en Mis viajes.']),
  checkout: guest(false, trips, 'Lembrete de saída',
    'O check-out de {imovel} é até as {checkout} de {saida}. Confira seus pertences antes de sair.', 1,
    ['Check-out reminder', 'Check-out at {imovel} is by {checkout} on {saida}. Check your belongings before you leave.'],
    ['Recordatorio de salida', 'El check-out de {imovel} es hasta las {checkout} del {saida}. Revisa tus pertenencias antes de salir.']),
  survey: guest(false, trips, 'Como foi sua estadia?',
    'Avalie sua experiência em {imovel} de 1 a 5 em Minhas viagens. O que você escrever ajuda outros viajantes a escolher.', 0,
    ['How was your stay?', 'Rate your experience at {imovel} from 1 to 5 in My trips. What you write helps other travelers choose.'],
    ['¿Cómo fue tu estadía?', 'Califica tu experiencia en {imovel} de 1 a 5 en Mis viajes. Lo que escribas ayuda a otros viajeros a elegir.']),
  review_reply: guest(false, trips, 'O anfitrião respondeu sua avaliação',
    'O anfitrião de {imovel} respondeu ao que você escreveu. Leia a resposta em Minhas viagens, no Vemora Host.', 0,
    ['The host replied to your review', 'The host of {imovel} replied to what you wrote. Read the reply in My trips, on Vemora Host.'],
    ['El anfitrión respondió tu evaluación', 'El anfitrión de {imovel} respondió a lo que escribiste. Lee la respuesta en Mis viajes, en Vemora Host.']),
  payment: guest(true, paid, 'Pagamento recebido',
    'Registramos um pagamento de {valor} para {imovel}. Consulte o histórico em Minhas viagens.', 0,
    ['Payment received', 'We recorded a payment of {valor} for {imovel}. See the history in My trips.'],
    ['Pago recibido', 'Registramos un pago de {valor} para {imovel}. Consulta el historial en Mis viajes.']),
  refund: guest(true, paid, 'Devolução feita',
    'Devolvemos {valor} da sua reserva em {imovel}. O tempo para aparecer na conta depende do seu banco.', 0,
    ['Refund made', 'We refunded {valor} for your booking at {imovel}. How long it takes to show up depends on your bank.'],
    ['Reembolso hecho', 'Devolvimos {valor} de tu reserva en {imovel}. El tiempo para aparecer en la cuenta depende de tu banco.']),
  chat_guest: guest(true, '/viajante?aba=mensagens', 'Nova mensagem do anfitrião',
    'Você recebeu uma mensagem sobre {imovel}. Abra a conversa no Vemora Host para ler e responder.', 0,
    ['New message from the host', 'You received a message about {imovel}. Open the chat on Vemora Host to read and reply.'],
    ['Nuevo mensaje del anfitrión', 'Recibiste un mensaje sobre {imovel}. Abre la conversación en Vemora Host para leer y responder.']),

  host_confirmed: host(true, '/anfitriao?aba=reservas', 'Nova reserva',
    'Você tem uma nova reserva em {imovel}, de {entrada} a {saida}, em nome de {nome}. O valor da estadia é {total}.',
    ['New booking', 'You have a new booking at {imovel}, from {entrada} to {saida}, under the name {nome}. The stay is worth {total}.'],
    ['Nueva reserva', 'Tienes una nueva reserva en {imovel}, del {entrada} al {saida}, a nombre de {nome}. El valor de la estadía es {total}.']),
  host_changed: host(true, '/anfitriao?aba=reservas', 'Reserva alterada',
    'A reserva de {nome} em {imovel} mudou. O período agora é de {entrada} a {saida}, no valor de {total}.',
    ['Booking changed', 'The booking of {nome} at {imovel} has changed. It now runs from {entrada} to {saida}, for {total}.'],
    ['Reserva modificada', 'La reserva de {nome} en {imovel} cambió. Ahora es del {entrada} al {saida}, por {total}.']),
  host_cancelled: host(true, '/anfitriao?aba=reservas', 'Reserva cancelada',
    'A reserva de {nome} em {imovel}, de {entrada} a {saida}, foi cancelada. As datas voltaram a ficar livres.',
    ['Booking cancelled', 'The booking of {nome} at {imovel}, from {entrada} to {saida}, was cancelled. The dates are free again.'],
    ['Reserva cancelada', 'La reserva de {nome} en {imovel}, del {entrada} al {saida}, fue cancelada. Las fechas volvieron a quedar libres.']),
  chat_host: host(true, '/anfitriao?aba=mensagens', 'Nova mensagem de viajante',
    'Você recebeu uma mensagem de {nome} sobre {imovel}. Responda pela conversa no Vemora Host.',
    ['New message from a traveler', 'You received a message from {nome} about {imovel}. Reply in the chat on Vemora Host.'],
    ['Nuevo mensaje de un viajero', 'Recibiste un mensaje de {nome} sobre {imovel}. Responde en la conversación de Vemora Host.']),
  review_new: host(false, '/anfitriao?aba=avaliacoes', 'Nova avaliação',
    '{nome} avaliou a estadia em {imovel} com nota {nota}. Leia e responda em Avaliações, no seu painel.',
    ['New review', '{nome} rated the stay at {imovel} {nota}. Read it and reply under Reviews, in your dashboard.'],
    ['Nueva evaluación', '{nome} evaluó la estadía en {imovel} con {nota}. Léela y responde en Evaluaciones, en tu panel.']),
  listing_approved: host(false, '/anfitriao?aba=imoveis', 'Anúncio publicado',
    'O anúncio {imovel} foi aprovado e já aparece nas buscas. Confira os preços e o calendário para receber reservas.',
    ['Listing published', 'Your listing {imovel} was approved and already shows up in searches. Check prices and calendar to receive bookings.'],
    ['Anuncio publicado', 'Tu anuncio {imovel} fue aprobado y ya aparece en las búsquedas. Revisa los precios y el calendario para recibir reservas.']),

  listing_paused: host(false, '/anfitriao?aba=imoveis', 'Anúncio pausado para conferência',
    'O anúncio {imovel} saiu das buscas enquanto a equipe confere as informações. As reservas já feitas continuam valendo. Fale com a equipe pelo site.',
    ['Listing paused for a check', 'Your listing {imovel} left the search results while our team checks its information. Existing bookings are still valid. Talk to our team on the site.'],
    ['Anuncio pausado para revisión', 'El anuncio {imovel} salió de las búsquedas mientras el equipo revisa la información. Las reservas ya hechas siguen vigentes. Habla con el equipo en el sitio.']),
  identity_ok: host(false, '/anfitriao?aba=imoveis', 'Identidade verificada',
    'Olá, {nome}! Sua identidade foi conferida e as fotos do documento foram apagadas. Seus anúncios mostram o selo de anfitrião verificado.',
    ['Identity verified', 'Hi, {nome}! Your identity was checked and the photos of your document were deleted. Your listings now show the verified host badge.'],
    ['Identidad verificada', '¡Hola, {nome}! Tu identidad fue revisada y las fotos del documento se borraron. Tus anuncios muestran el sello de anfitrión verificado.']),
  identity_refused: host(false, '/anfitriao?aba=imoveis', 'Envie o documento de novo',
    'Olá, {nome}! Não foi possível confirmar sua identidade com as fotos enviadas, que já foram apagadas. Veja o motivo no painel e envie de novo.',
    ['Send your document again', 'Hi, {nome}! We could not confirm your identity with the photos you sent, which were already deleted. See the reason in your dashboard and send them again.'],
    ['Envía el documento de nuevo', '¡Hola, {nome}! No fue posible confirmar tu identidad con las fotos enviadas, que ya se borraron. Mira el motivo en el panel y envíalas de nuevo.']),

  system_alert: team('/admin?aba=saude', 'Algo parou no Vemora Host',
    '{aviso} Confira em Saúde do sistema, no painel.'),
  identity_new: team('/admin?aba=seguranca', 'Identidade para conferir',
    '{nome} enviou um documento para verificação. Confira em Segurança, no painel.'),
  report_new: team('/admin?aba=seguranca', 'Anúncio denunciado',
    'O anúncio {imovel} recebeu uma denúncia. Leia em Segurança, no painel, e decida.'),
  listing_review: team('/admin?aba=imoveis', 'Anúncio para analisar',
    'O anúncio {imovel}, de {nome}, aguarda a sua análise no painel.'),
  refund_due: team('/admin?aba=financeiro', 'Devolução a fazer',
    'A reserva {codigo} em {imovel}, de {nome}, foi cancelada. Devolva {valor} ao viajante e registre em Financeiro.'),
  contact_new: team('/admin?aba=contatos', 'Nova mensagem de contato',
    'Chegou uma mensagem de {nome}. Responda em Contatos, no painel.'),
};

const line = {
  pt: 'Reserva {codigo} · {imovel} · {metodo}. ',
  en: 'Booking {codigo} · {imovel} · {metodo}. ',
  es: 'Reserva {codigo} · {imovel} · {metodo}. ',
};
const money = {
  reported: [['Pagamento informado', 'O viajante informou um pagamento de {valor}. Confira o crédito no extrato antes de dar baixa.']],
  confirmed: [
    ['Pagamento aprovado', 'O pagamento de {valor} foi aprovado e aguarda liquidação.'],
    ['Payment approved', 'The payment of {valor} was approved and is being settled.'],
    ['Pago aprobado', 'El pago de {valor} fue aprobado y espera la liquidación.'],
  ],
  paid: [
    ['Pagamento recebido', 'O crédito de {valor} foi registrado. O repasse ao anfitrião é uma etapa separada.'],
    ['Payment received', 'The credit of {valor} was recorded. The payout to the host is a separate step.'],
    ['Pago recibido', 'El crédito de {valor} fue registrado. La transferencia al anfitrión es una etapa separada.'],
  ],
  refunding: [
    ['Devolução em andamento', 'A devolução de {valor} está em processamento.'],
    ['Refund in progress', 'The refund of {valor} is being processed.'],
    ['Reembolso en curso', 'El reembolso de {valor} está en proceso.'],
  ],
  refunded: [
    ['Devolução registrada', 'A devolução de {valor} ao viajante foi registrada.'],
    ['Refund recorded', 'The refund of {valor} was recorded.'],
    ['Reembolso registrado', 'El reembolso de {valor} fue registrado.'],
  ],
  review: [
    ['Pagamento em revisão', 'O lançamento de {valor} precisa de conferência. Aguarde a análise antes de pagar novamente.'],
    ['Payment under review', 'The entry of {valor} needs to be checked. Wait for the review before paying again.'],
    ['Pago en revisión', 'El registro de {valor} necesita verificación. Espera el análisis antes de pagar de nuevo.'],
  ],
  void: [
    ['Cobrança cancelada', 'A cobrança de {valor} foi cancelada. Não utilize o código dessa cobrança.'],
    ['Charge cancelled', 'The charge of {valor} was cancelled. Do not use the code of that charge.'],
    ['Cobro cancelado', 'El cobro de {valor} fue cancelado. No uses el código de ese cobro.'],
  ],
};
for (const [status, [pt, en, es]] of Object.entries(money))
  for (const audience of ['guest', 'host', 'admin']) {
    if (status === 'reported' && audience !== 'admin') continue;
    if (audience === 'guest' && ['paid', 'refunded'].includes(status)) continue; // "payment" and "refund" cover them
    catalog['notice_' + status + '_' + audience] = {
      audience,
      money: true,
      essential: false,
      path: { guest: paid, host: earnings, admin: '/admin?aba=financeiro' }[audience],
      title: pt[0],
      body: line.pt + pt[1],
      days: 0,
      ...(audience === 'admin' ? {} : { en: [en[0], line.en + en[1]], es: [es[0], line.es + es[1]] }),
    };
  }
catalog.payment.money = catalog.refund.money = catalog.refund_due.money = true;

// Standard texts of earlier versions. A panel that still has them moves on to the current ones.
export const formerTexts = {
  survey: ['Avalie sua experiência em {imovel} de 1 a 5 em Minhas viagens. Seu comentário será enviado à equipe.'],
  cancelled: ['A reserva de {entrada} a {saida} em {imovel} foi cancelada. Consulte o histórico financeiro em Minhas viagens.'],
  checkin: ['Sua entrada em {imovel} está prevista para {entrada}, a partir das 15h. Consulte as orientações em Minhas viagens.'],
  checkout: ['O check-out de {imovel} é até as 10h de {saida}. Confira seus pertences antes de sair.'],
  refund: ['O estorno de {valor} da sua reserva em {imovel} foi registrado.'],
};
for (const audience of ['guest', 'host', 'admin']) {
  formerTexts['notice_refunding_' + audience] = [line.pt + 'O estorno de {valor} está em processamento.'];
  if (audience !== 'guest') formerTexts['notice_refunded_' + audience] = [line.pt + 'O estorno de {valor} foi registrado.'];
}

export const languages = ['pt', 'en', 'es'];
export const audiences = { guest: 'Viajante', host: 'Anfitrião', admin: 'Equipe' };
export const isStayField = (kind) => !/^(notice_|chat_|listing_|contact_|refund_due|review_|identity_|report_|system_)/.test(kind);
export const fieldsFor = (kind) =>
  kind.startsWith('notice_') ? ['nome', 'imovel', 'codigo', 'valor', 'metodo']
    : kind === 'refund_due' ? ['nome', 'imovel', 'codigo', 'valor']
    : ['payment', 'refund'].includes(kind) ? ['nome', 'imovel', 'entrada', 'saida', 'codigo', 'valor', 'metodo', 'total', 'saldo']
    : kind === 'system_alert' ? ['aviso']
    : kind === 'review_new' ? ['nome', 'imovel', 'nota']
    : /^(contact_new|identity_)/.test(kind) ? ['nome']
    : ['listing_paused', 'report_new'].includes(kind) ? ['imovel']
    : isStayField(kind) ? ['nome', 'imovel', 'entrada', 'saida', 'checkin', 'checkout', 'codigo', 'total', 'saldo', ...(kind === 'cancelled' ? ['devolucao'] : [])]
    : ['nome', 'imovel'];
export const samples = {
  pt: { nome: 'Marina', imovel: 'Casa do Lago', entrada: '12/03/2027', saida: '15/03/2027', checkin: '15h', checkout: '10h', devolucao: 'R$ 420,00', codigo: 'a1b2c3d4', total: 'R$ 1.260,00', saldo: 'R$ 840,00', valor: 'R$ 420,00', metodo: 'Pix', nota: '5/5', aviso: 'A cópia diária dos dados não foi feita.' },
  en: { nome: 'Marina', imovel: 'Lake House', entrada: 'Mar 12, 2027', saida: 'Mar 15, 2027', checkin: '3 pm', checkout: '10 am', devolucao: 'R$420.00', codigo: 'a1b2c3d4', total: 'R$1,260.00', saldo: 'R$840.00', valor: 'R$420.00', metodo: 'Pix', nota: '5/5' },
  es: { nome: 'Marina', imovel: 'Casa del Lago', entrada: '12 mar 2027', saida: '15 mar 2027', checkin: '15 h', checkout: '10 h', devolucao: 'R$ 420,00', codigo: 'a1b2c3d4', total: 'R$ 1.260,00', saldo: 'R$ 840,00', valor: 'R$ 420,00', metodo: 'Pix', nota: '5/5' },
};
export const openLabel = { pt: 'Abrir no Vemora Host', en: 'Open Vemora Host', es: 'Abrir en Vemora Host' };

// The text in the reader's language. A Portuguese text changed in the panel has no translation of
// its own, so everyone reads it in Portuguese until the team writes the other versions.
export function textFor(kind, rule, lang) {
  const base = catalog[kind];
  if (lang !== 'pt' && base[lang]) {
    if (rule?.[lang]) return { lang, title: base[lang][0], body: rule[lang] };
    if (!rule || rule.body === base.body) return { lang, title: base[lang][0], body: base[lang][1] };
  }
  return { lang: 'pt', title: base.title, body: rule?.body || base.body };
}
export const fill = (text, values) => text.replace(/\{([a-z]+)\}/g, (_, key) => values[key] ?? '');
const locales = { pt: 'pt-BR', en: 'en-US', es: 'es' };
export const formats = {
  // Spanish writes 1.260,00 like Portuguese; the symbol stays R$ in every language.
  money: (cents, lang) =>
    (lang === 'en' ? 'R$' : 'R$ ') + (cents / 100).toLocaleString(lang === 'en' ? 'en-US' : 'pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
  date: (day, lang) =>
    lang === 'pt' ? day.split('-').reverse().join('/') : new Date(day + 'T12:00:00Z').toLocaleDateString(locales[lang], { timeZone: 'UTC', dateStyle: 'medium' }),
};
