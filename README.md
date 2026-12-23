# Nó Stay — protótipo de hospedagem

Frontend demonstrativo inspirado na **estrutura visual e nos fluxos públicos** de [alugaix.com.br](https://alugaix.com.br/), observado em 23/12/2026. A reprodução de marca, textos e fotografias do site de referência ficou fora do escopo autorizado. Os anúncios, preços, localizações aproximadas e disponibilidade deste repositório são fictícios.

## Executar

Requer Node.js 22+.

```bash
npm install
npm run dev
npm test
```

Abra o endereço indicado pelo Vite. Para gerar uma versão estática, use `npm run build`.

## O que funciona

- Busca por cidade, texto, capacidade e período; datas indisponíveis da demonstração são excluídas dos resultados.
- Listagem e mapa interativo com marcadores aproximados.
- Página do imóvel com galeria, calendário de disponibilidade demonstrativa, limite de hóspedes e cálculo de noites e preço.
- Simulação de estadia salva no navegador, consultável e removível em **Minhas viagens**.
- Páginas de assinatura, proprietários, viagens, área do hóspede e entrada.
- Layout responsivo para desktop e celular.

Reservas, pagamentos, autenticação, disponibilidade real e portal do proprietário **não estão conectados**. As simulações ficam apenas no `localStorage` do navegador usado e não são compartilhadas entre dispositivos.

## Fotografias

As fotografias foram obtidas no [Pexels](https://www.pexels.com/license/), em páginas marcadas como gratuitas para uso. Os identificadores de origem são `19650953`, `18470967`, `6764827`, `11296221`, `19277901`, `6186821`, `7147291` e `7534275`. Não são imagens do Alugaix e não representam os imóveis fictícios.

O mapa usa [OpenStreetMap](https://www.openstreetmap.org/copyright) via Leaflet e exige conexão com a internet para carregar os blocos de mapa.
