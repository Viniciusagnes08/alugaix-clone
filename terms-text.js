// The starting text of the terms of use, in three languages. The master edits it in the panel, and
// each change becomes a new version. {empresa} and {arrependimento} are whole sentences filled in
// with the saved company data and withdrawal period.
// Format: "## " opens a section, "- " a list item, and a blank line a new paragraph.
export const baseRevision = 1;

const pt = `## 1. Quem somos

{empresa}

O Vemora Host aproxima quem tem um imóvel para temporada de quem procura hospedagem. Publicamos anúncios, registramos reservas, recebemos os pagamentos em nome do anfitrião e oferecemos um canal de mensagens. O imóvel é do anfitrião, que responde pela hospedagem.

## 2. Sua conta

Você precisa ter 18 anos ou mais e informar dados verdadeiros. A conta é pessoal: guarde a senha e não a empreste. Podemos pedir a confirmação do e-mail e da identidade antes de liberar reservas ou anúncios.

## 3. Reservas

A reserva vale a partir da confirmação no site e cria um contrato de hospedagem por temporada entre o viajante e o anfitrião. Valem as datas, o preço, as regras da casa e a política de cancelamento mostrados no momento da reserva, mesmo que o anúncio mude depois.

Quando houver prazo para pagar, a reserva sem pagamento é cancelada ao fim do prazo e as datas voltam a ficar livres.

## 4. Preço e pagamento

O valor total aparece antes da confirmação, em reais. Valores em outras moedas são aproximados. Pague só pelas formas mostradas no site. Nunca pague por fora, mesmo que alguém peça por mensagem.

O Vemora Host desconta do valor recebido a comissão combinada com o anfitrião e as tarifas bancárias, e repassa o restante depois da estadia.

## 5. Cancelamento e devolução

Cada anúncio informa a sua política de cancelamento:

- Flexível: devolução total até 1 dia antes da entrada. No dia da entrada, fica retida a primeira noite.
- Moderada: devolução total até 5 dias antes da entrada. Depois disso, voltam 50% do valor das noites.
- Rígida: devolução total até 30 dias antes da entrada. De 29 a 7 dias antes, voltam 50% do valor das noites. Com menos de 7 dias, o valor das noites não volta.

A taxa de limpeza sempre volta quando o cancelamento é feito antes da entrada. {arrependimento}

Se o anfitrião cancelar, o viajante recebe de volta tudo o que pagou. Sempre que possível, a devolução é feita pelo mesmo meio do pagamento.

## 6. Durante a estadia

O viajante respeita as regras da casa, o número de hóspedes da reserva, os vizinhos e a lei do lugar, e responde pelos danos que causar. Avise pelo site qualquer problema com o imóvel assim que ele aparecer, para o anfitrião e a equipe resolverem.

## 7. Para quem anuncia

O anfitrião declara que pode alugar o imóvel, que as informações e as fotos são verdadeiras e que cumpre as leis, as regras do condomínio, as licenças e os impostos do lugar. Ele mantém preços e calendário atualizados e entrega o imóvel como anunciado.

A equipe analisa os anúncios antes de publicar e pode recusar ou pausar os que não seguirem estes termos.

## 8. Avaliações e mensagens

Só avalia quem concluiu a estadia. Avaliações e mensagens tratam da experiência real, com respeito. Podemos ocultar ofensas, dados pessoais, propaganda e conteúdo falso.

## 9. O que não é permitido

- Dar informações falsas ou usar a conta de outra pessoa.
- Combinar por fora o pagamento de uma reserva feita aqui.
- Discriminar alguém por raça, cor, religião, origem, gênero, orientação sexual, idade ou deficiência.
- Usar o imóvel para atividades ilegais, ou o site para copiar dados, enviar spam ou atrapalhar o serviço.

Contas e anúncios que descumprirem estas regras podem ser suspensos. As reservas em andamento são resolvidas caso a caso.

## 10. Responsabilidade

O anfitrião responde pelo imóvel e pela hospedagem. O Vemora Host responde pelos serviços que presta: o site, o registro das reservas, os pagamentos que recebe e o atendimento. Nada nestes termos reduz os direitos que a lei garante ao consumidor.

## 11. Dados pessoais

Usamos seus dados como explica a página Privacidade e dados.

## 12. Mudanças nos termos

Podemos atualizar estes termos. A nova versão vale para o que for feito depois da publicação e é indicada antes da próxima reserva ou do próximo anúncio. Reservas já feitas seguem a versão aceita na época.

## 13. Lei e foro

Estes termos seguem a lei brasileira. O consumidor pode levar qualquer questão à Justiça da cidade onde mora.`;

const en = `## 1. Who we are

{empresa}

Vemora Host connects people who have a vacation rental with people looking for a place to stay. We publish listings, record bookings, receive payments on behalf of the host and provide a messaging channel. The place belongs to the host, who is responsible for the stay.

## 2. Your account

You must be 18 or older and give true information. The account is personal: keep your password safe and do not lend it. We may ask you to confirm your e-mail and identity before allowing bookings or listings.

## 3. Bookings

A booking is valid once it is confirmed on the site and creates a vacation rental contract between the traveler and the host. The dates, price, house rules and cancellation policy shown at the time of booking apply, even if the listing changes later.

When there is a payment deadline, an unpaid booking is cancelled at the end of it and the dates become free again.

## 4. Price and payment

The total appears before you confirm, in Brazilian reais. Amounts in other currencies are approximate. Pay only through the methods shown on the site. Never pay elsewhere, even if someone asks by message.

Vemora Host deducts from the amount received the commission agreed with the host and the bank fees, and transfers the rest after the stay.

## 5. Cancellation and refunds

Each listing states its cancellation policy:

- Flexible: full refund up to 1 day before check-in. On check-in day, the first night is kept.
- Moderate: full refund up to 5 days before check-in. After that, 50% of the nights is refunded.
- Strict: full refund up to 30 days before check-in. From 29 to 7 days before, 50% of the nights is refunded. With less than 7 days to go, the nights are not refunded.

The cleaning fee is always refunded when you cancel before check-in. {arrependimento}

If the host cancels, the traveler gets back everything they paid. Whenever possible, refunds use the same method as the payment.

## 6. During the stay

Travelers respect the house rules, the number of guests in the booking, the neighbors and local law, and are responsible for any damage they cause. Report any problem with the place through the site as soon as it comes up, so the host and our team can solve it.

## 7. For hosts

Hosts declare that they may rent out the place, that the information and photos are true, and that they follow the laws, building rules, licenses and taxes that apply there. They keep prices and calendar up to date and hand over the place as advertised.

Our team reviews listings before publishing and may refuse or pause those that do not follow these terms.

## 8. Reviews and messages

Only people who completed a stay can review it. Reviews and messages are about the real experience, with respect. We may hide insults, personal data, advertising and false content.

## 9. What is not allowed

- Giving false information or using someone else's account.
- Arranging payment elsewhere for a booking made here.
- Discriminating against anyone because of race, color, religion, origin, gender, sexual orientation, age or disability.
- Using the place for illegal activities, or the site to copy data, send spam or disrupt the service.

Accounts and listings that break these rules may be suspended. Ongoing bookings are handled case by case.

## 10. Liability

The host is responsible for the place and the stay. Vemora Host is responsible for the services it provides: the site, the booking records, the payments it receives and support. Nothing in these terms reduces the rights that the law gives to consumers.

## 11. Personal data

We use your data as explained on the Privacy and data page.

## 12. Changes to the terms

We may update these terms. The new version applies to what is done after it is published and is indicated before your next booking or listing. Bookings already made follow the version accepted at the time.

## 13. Governing law

These terms follow Brazilian law. Consumers may bring any matter to the courts of the city where they live. The Portuguese version prevails if there is any difference between translations.`;

const es = `## 1. Quiénes somos

{empresa}

Vemora Host conecta a quienes tienen un alojamiento de temporada con quienes buscan dónde quedarse. Publicamos anuncios, registramos reservas, recibimos los pagos en nombre del anfitrión y ofrecemos un canal de mensajes. El alojamiento es del anfitrión, que responde por la estadía.

## 2. Tu cuenta

Debes tener 18 años o más y dar datos verdaderos. La cuenta es personal: guarda tu contraseña y no la prestes. Podemos pedirte que confirmes tu correo y tu identidad antes de permitir reservas o anuncios.

## 3. Reservas

La reserva vale desde que se confirma en el sitio y crea un contrato de alquiler de temporada entre el viajero y el anfitrión. Se aplican las fechas, el precio, las reglas de la casa y la política de cancelación mostrados al reservar, aunque el anuncio cambie después.

Cuando hay un plazo para pagar, la reserva sin pago se cancela al final del plazo y las fechas vuelven a quedar libres.

## 4. Precio y pago

El valor total aparece antes de confirmar, en reales brasileños. Los valores en otras monedas son aproximados. Paga solo con las formas mostradas en el sitio. Nunca pagues por fuera, aunque alguien te lo pida por mensaje.

Vemora Host descuenta del valor recibido la comisión acordada con el anfitrión y las tarifas bancarias, y transfiere el resto después de la estadía.

## 5. Cancelación y reembolso

Cada anuncio informa su política de cancelación:

- Flexible: reembolso total hasta 1 día antes de la entrada. El día de la entrada se retiene la primera noche.
- Moderada: reembolso total hasta 5 días antes de la entrada. Después, se devuelve el 50% del valor de las noches.
- Estricta: reembolso total hasta 30 días antes de la entrada. De 29 a 7 días antes, se devuelve el 50% del valor de las noches. Con menos de 7 días, el valor de las noches no se devuelve.

La tarifa de limpieza siempre se devuelve cuando la cancelación es antes de la entrada. {arrependimento}

Si el anfitrión cancela, el viajero recibe de vuelta todo lo que pagó. Siempre que sea posible, el reembolso usa el mismo medio del pago.

## 6. Durante la estadía

El viajero respeta las reglas de la casa, el número de huéspedes de la reserva, a los vecinos y la ley del lugar, y responde por los daños que cause. Avisa por el sitio cualquier problema con el alojamiento en cuanto aparezca, para que el anfitrión y el equipo lo resuelvan.

## 7. Para anfitriones

El anfitrión declara que puede alquilar el alojamiento, que la información y las fotos son verdaderas y que cumple las leyes, las reglas del edificio, las licencias y los impuestos del lugar. Mantiene precios y calendario actualizados y entrega el alojamiento como fue anunciado.

El equipo analiza los anuncios antes de publicarlos y puede rechazar o pausar los que no sigan estos términos.

## 8. Reseñas y mensajes

Solo puede opinar quien terminó la estadía. Las reseñas y los mensajes tratan de la experiencia real, con respeto. Podemos ocultar ofensas, datos personales, publicidad y contenido falso.

## 9. Lo que no está permitido

- Dar información falsa o usar la cuenta de otra persona.
- Acordar por fuera el pago de una reserva hecha aquí.
- Discriminar a alguien por raza, color, religión, origen, género, orientación sexual, edad o discapacidad.
- Usar el alojamiento para actividades ilegales, o el sitio para copiar datos, enviar spam o perjudicar el servicio.

Las cuentas y los anuncios que incumplan estas reglas pueden ser suspendidos. Las reservas en curso se resuelven caso por caso.

## 10. Responsabilidad

El anfitrión responde por el alojamiento y por la estadía. Vemora Host responde por los servicios que presta: el sitio, el registro de las reservas, los pagos que recibe y la atención. Nada en estos términos reduce los derechos que la ley garantiza al consumidor.

## 11. Datos personales

Usamos tus datos como explica la página Privacidad y datos.

## 12. Cambios en los términos

Podemos actualizar estos términos. La nueva versión vale para lo que se haga después de su publicación y se indica antes de tu próxima reserva o anuncio. Las reservas ya hechas siguen la versión aceptada en ese momento.

## 13. Ley aplicable

Estos términos siguen la ley brasileña. El consumidor puede llevar cualquier asunto a los tribunales de la ciudad donde vive. La versión en portugués prevalece si hay diferencias entre las traducciones.`;

export const baseTexts = { pt, en, es };

const people = {
  pt: (c) => `O Vemora Host é operado por ${c.name}, inscrita sob o número ${c.document}, com endereço em ${c.address}. Fale com a gente pelo e-mail ${c.email} ou pela página de contato.`,
  en: (c) => `Vemora Host is operated by ${c.name}, registered under number ${c.document}, located at ${c.address}. Reach us by e-mail at ${c.email} or through the contact page.`,
  es: (c) => `Vemora Host es operado por ${c.name}, con registro número ${c.document} y dirección en ${c.address}. Escríbenos a ${c.email} o por la página de contacto.`,
};
const nobody = {
  pt: 'O Vemora Host é a plataforma de aluguel por temporada deste site. Fale com a equipe pela página de contato.',
  en: 'Vemora Host is the vacation rental platform of this site. Reach our team through the contact page.',
  es: 'Vemora Host es la plataforma de alquiler de temporada de este sitio. Habla con el equipo por la página de contacto.',
};
const regret = {
  pt: (n) => `Além disso, quem desiste em até ${n === 1 ? '1 dia' : n + ' dias'} depois de reservar, antes da entrada, recebe tudo de volta, qualquer que seja a política do anúncio.`,
  en: (n) => `In addition, anyone who changes their mind within ${n === 1 ? '1 day' : n + ' days'} of booking, before check-in, gets everything back, whatever the policy of the listing.`,
  es: (n) => `Además, quien desiste hasta ${n === 1 ? '1 día' : n + ' días'} después de reservar, antes de la entrada, recibe todo de vuelta, sea cual sea la política del anuncio.`,
};
export const fillTerms = (text, lang, { company, withdrawal }) =>
  text
    .replaceAll('{empresa}', () => (company ? people[lang](company) : nobody[lang]))
    .replaceAll('{arrependimento}', () => (withdrawal ? regret[lang](withdrawal) : ''))
    .replace(/ +$/gm, '');
