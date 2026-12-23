# Nó Stay

Aplicação de hospedagem em português, com React, Vite, Express e SQLite. A estrutura visual e os fluxos públicos de [alugaix.com.br](https://alugaix.com.br/) serviram de referência. O projeto tem identidade e textos próprios. Os oito anúncios iniciais, avaliações, datas e preços são exemplos.

## Rodar localmente

Use Node.js 24 ou mais recente e npm. Na raiz do projeto, execute

```bash
npm ci
npm run dev
```

Abra [localhost:4173](http://localhost:4173). Para testar a versão compilada, encerre o servidor de desenvolvimento e execute

```bash
npm test
npm run build
npm start
```

O servidor Node atende a interface e a API na mesma origem. A pasta `dist` sozinha não oferece login, dados ou reservas. Use `PORT` e `HOSTNAME_BIND` para ajustar a porta e o endereço de escuta. Também é possível iniciar com `npm start -- --port 4180`.

## Usar o sistema

- **Buscar estadias** aceita cidade, bairro e nome do imóvel, datas e hóspedes. Os filtros incluem diária base, quartos, camas, banheiros e comodidades. O preço exibido para datas selecionadas inclui a limpeza e as tarifas especiais.
- **Entrar ou criar conta** usa e-mail e senha de 10 a 128 caracteres. A sessão dura até sete dias. Não há verificação de e-mail ou recuperação por e-mail nesta versão.
- **Meus imóveis** publica anúncios associados à conta. Selecione de 1 a 10 fotos JPG, PNG ou WebP, até 12 MB no total. A primeira foto é a capa. Marque uma localização aproximada pública. Em cada anúncio, abra **Disponibilidade e diárias** para bloquear noites, liberar bloqueios, aplicar ofertas e restaurar preços.
- **Revisar reserva** exibe o total antes da confirmação. O servidor confere preço, lotação e conflitos na transação de gravação. O calendário cobre 730 dias a partir de hoje, no horário de São Paulo. A noite da saída fica livre.
- **Minhas viagens** permite cancelar até o dia de entrada, inclusive. A **Área do hóspede** mostra as estadias atuais e futuras. Favoritos e simulações permanecem no navegador. Simulações anteriores continuam disponíveis na mesma origem e no mesmo perfil, sem bloquear o calendário compartilhado.

As reservas valem somente para esta instalação. Não há cobrança, sincronização com canais externos ou equipe de atendimento conectada. A página de assinatura permite selecionar períodos longos sem cobrança recorrente.

## Dados e operação

O banco é criado automaticamente em `%LOCALAPPDATA%\NoStay\stay.sqlite` no Windows ou `~/.local/share/NoStay/stay.sqlite` nos demais sistemas. Defina `NOSTAY_DATA` para escolher outro diretório persistente fora de `dist` e `public`. Contas, sessões, anúncios, imagens enviadas, bloqueios e reservas ficam no banco. Os exemplos são inseridos uma vez. Para fazer uma cópia, encerre o servidor e preserve o diretório de dados completo.

O servidor inicia em loopback. Para hospedar externamente, use uma instância Node com armazenamento persistente, HTTPS, `SECURE_COOKIE=1` atrás de um proxy TLS que preserve o Host e backups do SQLite. O repositório não inclui dados dos usuários. Os testes usam um banco temporário independente.

## Fotografias

As fotografias foram obtidas no [Pexels](https://www.pexels.com/license/), em páginas marcadas como gratuitas para uso. Os identificadores de origem são `19650953`, `18470967`, `6764827`, `11296221`, `19277901`, `6186821`, `7147291` e `7534275`. Não são imagens do Alugaix e não representam os imóveis fictícios.

O mapa usa [OpenStreetMap](https://www.openstreetmap.org/copyright) via Leaflet e exige conexão com a internet para carregar os blocos de mapa.
