# Vemora Host

Plataforma de aluguel por temporada em português, com React, Vite, Express e SQLite. Conecta viajantes e anfitriões: busca com mapa, reserva confirmada na hora, conversa direta, pagamentos com comissão, repasses, avisos por e-mail e WhatsApp e um painel administrativo completo. Os oito anúncios iniciais, notas e preços são exemplos e aparecem marcados como tal.

> Este repositório é a fonte do código publicado em produção. Publique a partir da `main`, depois dos testes e do build.

## Rodar localmente

Use Node.js 24 ou mais recente e npm.

```bash
npm ci
npm run dev        # desenvolvimento em http://localhost:4173
npm test           # testes da API, financeiro, automações e conta
npm run build && npm start   # versão compilada
```

O servidor Node atende a interface e a API na mesma origem. A pasta `dist` sozinha não oferece login, dados ou reservas. Use `PORT` e `HOSTNAME_BIND` para ajustar porta e endereço.

## O que o sistema oferece

- **Busca e imóveis**: cidade, bairro, datas, hóspedes, filtros por estrutura e comodidades, mapa carregado sob demanda e preço total do período já com a limpeza.
- **Conta única para viajar e anunciar**: e-mail e senha ou login Google, escolha do modo viajante ou anfitrião e troca pelo menu.
- **Painel do viajante** (`/viajante`): visão geral, reservas, viagens, pagamentos, favoritos salvos na conta e mensagens com anfitriões.
- **Painel do anfitrião** (`/anfitriao`): imóveis, reservas, calendário e diárias, ganhos, recebimento por Pix e mensagens.
- **Minha conta** (`/entrar`): perfil, confirmação de e-mail, verificação em duas etapas com QR Code e códigos de recuperação, sessões ativas, cópia dos dados e exclusão da conta.
- **Contato** (`/contato`): formulário com consentimento; as mensagens aparecem em **Admin → Contatos**.
- **Avaliações**: imóveis reais mostram a média das notas de quem concluiu a estadia; os exemplos exibem notas ilustrativas identificadas.

## Regras de proteção

| Regra | Como funciona | Ajuste |
| --- | --- | --- |
| Anúncio novo | Entra **em análise**, oculto das buscas, até a equipe aprovar em **Admin → Imóveis** (desmarcar "Pausar" e salvar). Contas com o módulo Imóveis publicam direto. | — |
| E-mail confirmado | Quando o envio de e-mail está ativo, é exigido para reservar e anunciar. | `NOSTAY_SEND`, `RESEND_API_KEY`, `NOSTAY_FROM`, `NOSTAY_PUBLIC_URL` |
| Noites por reserva | Reservas pelo site vão até 90 noites. Estadias maiores são criadas pela equipe. | `NOSTAY_MAX_NIGHTS` (1 a 730) |
| Reservas sem pagamento | Cada conta mantém até 3 reservas futuras sem pagamento confirmado. | `NOSTAY_MAX_OPEN_BOOKINGS` |
| Prazo para pagar | Definido pelo master em **Financeiro → Configuração**. Cancela reservas novas sem pagamento após o prazo, menos as que já informaram o pagamento. A variável só vale enquanto o painel não tiver um prazo salvo. | `NOSTAY_HOLD_HOURS` (ex.: 24) |
| Login | Limite por IP (30 em 10 min) e por conta (8 falhas em 15 min). Atrás de proxy, informe quantos saltos confiar. | `TRUST_PROXY=1` ou `NOSTAY_ONE_PROXY=1` |
| Duas etapas | Ativada pelo titular em Minha conta. Vale para senha, convite e Google. O segredo fica cifrado com AES-256-GCM. | `NOSTAY_MFA_KEY` (64 caracteres hexadecimais) |

Gere a chave do 2FA uma vez e guarde-a com os backups, porque sem ela os códigos cadastrados deixam de funcionar:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Em produção, o servidor envia CSP, HSTS (com `SECURE_COOKIE=1` ou HTTPS), `X-Frame-Options`, `Referrer-Policy` e `Permissions-Policy`. As fontes são servidas pelo próprio site.

## Login Google e administrador master

Defina `GOOGLE_CLIENT_ID` com o ID OAuth do tipo Web. Uma conta existente com o mesmo e-mail precisa confirmar a senha para vincular o Google.

O administrador master é definido por `NOSTAY_MASTER_ID` (ID da conta, que precisa ser administradora e ter Google vinculado). Só o master cria perfis de acesso, define módulos de outros administradores, altera a comissão padrão e configura a chave Pix da plataforma.

## Painel administrativo

Acesse `/admin`. Para a primeira configuração em uma instalação nova, execute `npm run admin:init` no servidor, usando o mesmo diretório de dados. O comando grava um código de uso único em `ativar-admin.txt`, ao lado de `stay.sqlite`. Abra `/admin`, entre com uma conta sua e cole o código em **Configurar o primeiro administrador**. Guarde o arquivo fora do repositório e apague-o depois.

Os módulos (Visão geral, Operação de hoje, Reservas, Ocupação, Imóveis, Hóspedes, Proprietários, Faturamento, Financeiro, Relatórios, Automações, Usuários e Atividade) são liberados por perfil de acesso. **Contatos** aparece para quem tem Usuários, Hóspedes ou Proprietários.

### Gerenciar a operação

- **Hóspedes e proprietários** permitem consultar contas, registrar telefone e notas internas, administrar acesso e criar cadastros. A equipe pode reservar em nome de um convidado antes do primeiro login. O convite é exibido uma vez e deve ser compartilhado em particular. Em **Entrar → Tenho um convite**, a pessoa informa o código, o e-mail cadastrado e a senha escolhida. O código vence em sete dias. Renovar um convite invalida o anterior. Não há envio automático.
- **Acessos** ficam protegidos na API. Administradores têm acesso integral. A mudança de permissão encerra as sessões da conta alterada. É necessário verificar a identidade da pessoa antes de promover uma conta, pois o cadastro aberto não valida o e-mail. O administrador não pode suspender a si próprio. Suspensões preservam os registros históricos.
- **Imóveis** usa o cadastro de anúncios existente e permite vincular um proprietário, editar dados e tarifas, definir bloqueios e pausar novas reservas. Uma conta aparece em Proprietários se marcada como tal ou vinculada a um anúncio. É o vínculo que permite gerenciar o calendário. O anúncio pausado continua acessível pelo endereço direto para consulta de estadias.
- **Reservas** permite criar, reagendar, cancelar com motivo e registrar check-in e check-out. Alterações recalculam o total pelo preço atual. A saída antecipada conserva o valor original e as noites contratadas. Em **Atividade**, a equipe consulta as últimas 300 movimentações registradas.
- **Relatórios** oferece impressão e CSV em UTF-8 com separador de ponto e vírgula para desempenho, valores, reservas ou ocupação diária. Os arquivos podem incluir dados pessoais. Guarde-os em local privado.

### Indicadores

Os filtros de data incluem os dois dias selecionados e aceitam até 366 dias. A saída da estadia não ocupa uma noite. A ocupação usa noites reservadas divididas pelo inventário do período menos as noites bloqueadas. A base usa os imóveis atualmente cadastrados, inclusive os pausados, sem reconstruir o histórico de publicação. Reservas que atravessam o período ocupam somente as noites dentro do intervalo.

Os valores contratados são atribuídos integralmente à data prevista de entrada, incluindo a limpeza. O ticket médio divide o valor pelas reservas válidas com entrada no intervalo. Cancelamentos aparecem separadamente, também pela data prevista de entrada. O relatório de reservas inclui todas as estadias que cruzam o intervalo e identifica as canceladas. A conciliação de pagamentos fica em **Financeiro**, com filtro por liquidação. Se houver imóveis cadastrados, o painel inicia com eles selecionados e separa os exemplos por filtro.

## Financeiro

- **Comissão**: 10% sobre o valor líquido (depois das taxas) para novas reservas, ajustável pelo master em **Financeiro → Configuração**, também por imóvel. Reservas existentes guardam as condições da época.
- **Pagamento próprio**: sem gateway. O master ativa em **Financeiro → Configuração** com a chave Pix (e, se quiser, os dados para transferência internacional por SWIFT). Com a verificação em duas etapas ligada, o sistema pede o código de novo.
- **Confirmação automática com PicPay** (`picpay.js`, `bank-link.js`): opcional. O master cola em **Financeiro → Configuração** o `client_id` e o `client_secret` da integração Checkout do Painel PicPay Empresas. O segredo fica cifrado com chave derivada de `NOSTAY_MFA_KEY` e nunca volta para a tela. Cada cobrança vira um código Pix da própria conta, válido por 30 minutos.
  - A confirmação vem de consulta ao PicPay (a cada 5 segundos com a página aberta, a cada minuto pelo servidor). Não há webhook para configurar, e nenhum aviso externo dá baixa.
  - O sistema só cria e consulta cobranças. Ele não pede estorno nem transfere dinheiro.
  - Pagamento feito em um código já trocado também entra. Valor diferente vai para revisão.
  - Se o PicPay não responder, a cobrança usa a chave Pix de reserva, com conferência pelo extrato.
- **Página de pagamento** (`/pagar/<reserva>`): o viajante escolhe total ou sinal, paga por QR Code ou Pix Copia e Cola com código próprio e avisa em **Já paguei**. Depois da baixa, o recibo fica em `/recibo/<pagamento>`.
- **Extrato** (`src/statement.js`): o OFX ou CSV do banco é lido no navegador. Linhas com o código da cobrança vêm marcadas; as que só combinam por nome ou valor precisam de conferência. Só as linhas confirmadas vão ao servidor, e cada crédito vale uma única vez.
- **Quem confere**: ninguém confirma o pagamento da própria viagem. Entre administradores, só o master confirma reservas de imóveis dele, porque é o dono da conta que recebe.
- **Repasses**: liberados após a saída e a liquidação integral, descontadas taxas e comissão. O anfitrião cadastra a chave Pix em **Ganhos** (guardada cifrada, com chave derivada de `NOSTAY_MFA_KEY`); o master confere a titularidade. Em **Financeiro → Repasses**, o painel mostra o QR Code com o valor exato para pagar no aplicativo do banco e registra o comprovante.
- **Avisos de pagamento**: aparecem na tela sem recarregar e ficam salvos na conta do viajante, do anfitrião e do financeiro.
- **Conciliação e relatórios**: importação de extrato CSV, vínculo manual de referências e exportação em CSV.
- O adaptador do Asaas (`asaas.js`) continua no código para uma integração futura, mas não é usado por padrão.

Valores são calculados em centavos. Antes de receber dinheiro real, confirme com seu contador como emitir notas e tratar a intermediação de pagamentos e repasses.

## Automações e integrações

No [painel de Automações](http://localhost:4173/admin?aba=automacoes), use **Regras** para escolher canais, editar os modelos e ajustar a antecedência dos lembretes de 0 a 30 dias. Confira o texto em **Mensagens → Detalhes**. Regras pausadas ignoram os avisos que vencem durante a pausa. O painel exibe até 1.500 registros e permite filtrar e exportar em CSV.

- **Reserva e financeiro** geram avisos de confirmação, alteração, cancelamento, pagamento liquidado e estorno. Ao mudar a reserva, os lembretes antigos perdem a validade. A atualização do sistema preserva os dados e não repete confirmações ou pagamentos históricos.
- **Lembretes** usam o horário de Brasília. O padrão para saldo pendente é três dias antes da entrada às 9h. A situação da reserva e o saldo são conferidos novamente antes do envio. O aviso de chegada sai na véspera às 10h e o de saída na véspera às 17h. Se escolher o dia da saída, o lembrete sai às 8h.
- **Check-in** permite salvar orientações por imóvel. O guia fica disponível para o titular em [Minhas viagens](http://localhost:4173/viagens) das 10h da véspera até o check-out registrado ou as 10h da data de saída. Mantenha senhas permanentes fora dos textos. O conteúdo do guia não é enviado aos provedores.
- **Pesquisas** recebe nota de 1 a 5 e comentário privado, com uma resposta por estadia. O convite sai na baixa da saída ou ao meio-dia da data final se a pessoa ainda não respondeu. Filtre as pendências, marque as análises concluídas e exporte o CSV.
- **Mensagens e Preferências** ficam em Minhas viagens. O hóspede recebe avisos internos e pode autorizar ou revogar e-mail e WhatsApp separadamente. Informe o telefone com código do país. Ative os canais antes de reservar para receber a confirmação externa.

### Configurar envios

A fila fica no SQLite. O servidor verifica pendências ao iniciar e a cada minuto enquanto estiver ligado. **Verificar fila** antecipa o processamento dos eventos vencidos. Por padrão, os envios externos ficam em simulação. Imóveis de exemplo nunca disparam mensagens externas. Itens criados em simulação continuam em simulação mesmo depois da ativação.

No servidor, preencha apenas as variáveis dos canais desejados em um arquivo privado `.env` e reinicie. Verifique **Integrações**. O status configurado indica presença dos parâmetros, sem validar credenciais com o provedor.

```dotenv
NOSTAY_SEND=offline
NOSTAY_PUBLIC_URL=
RESEND_API_KEY=
NOSTAY_FROM=
TWILIO_ACCOUNT_SID=
TWILIO_AUTH_TOKEN=
TWILIO_WHATSAPP_FROM=
TWILIO_CONTENT_SID=
NOSTAY_CRM_WEBHOOK=
NOSTAY_CRM_SECRET=
```

1. Informe a origem HTTPS pública do site em `NOSTAY_PUBLIC_URL` para os links de e-mail e WhatsApp. Use uma instância de teste com destinatários sob seu controle antes de ativar envios em produção. A aplicação não verifica a titularidade de telefone ou e-mail.
2. Para [Resend](https://resend.com/docs/api-reference/emails/send-email), configure a chave e um remetente autorizado em `NOSTAY_FROM`.
3. Para [WhatsApp via Twilio](https://www.twilio.com/docs/whatsapp/tutorial/send-whatsapp-notification-messages-templates), configure conta, token, número de envio com prefixo internacional sem `whatsapp:` e o Content SID do modelo aprovado. Os campos 1, 2 e 3 recebem respectivamente o título, o texto em uma linha e a URL completa de Minhas viagens. Confira se o modelo aprovado abrange os avisos selecionados.
4. Para o CRM, indique um webhook HTTPS e um segredo aleatório exclusivo de pelo menos 32 caracteres. O destino recebe POST JSON com `eventId`, `event`, `booking`, `listing`, `guest`, `name`, `email`, `arrival`, `departure`, `totalCents`, `balanceCents`, `cancelled` e, quando aplicável, `transaction`. Os eventos são `confirmed`, `changed`, `cancelled`, `payment`, `refund`, `reminder`, `checkin`, `checkout` e `survey`. Antes de processar, valide `X-Nostay-Signature` com HMAC-SHA256 sobre o corpo bruto, em hexadecimal. Descarte duplicatas por `eventId`, também enviado como `Idempotency-Key`. O CRM é uma integração operacional de saída configurada por regra, independente das preferências de mensagens. Revise esse compartilhamento antes da ativação.
5. Para habilitar os canais configurados, defina `NOSTAY_SEND=live` e reinicie. Esse controle é independente de `NOSTAY_PAYMENTS`. O aceite do serviço não comprova entrega. Falhas temporárias elegíveis têm até três novas tentativas após 1, 5 e 30 minutos. Em **Conferir envio**, verifique o histórico do serviço antes de solicitar outra tentativa, especialmente para WhatsApp.

### Avisos por e-mail e WhatsApp

Em **Admin → Automações → E-mail e WhatsApp**, escolha o público (viajante, anfitrião ou financeiro), confira as prévias e edite cada regra. A fila é processada a cada minuto. Cada pessoa autoriza ou revoga os canais nas preferências do painel. Os avisos são transacionais: não use essa autorização para campanhas promocionais.

Mantenha `NOSTAY_SEND=preview` até a homologação. Para e-mail, configure `RESEND_API_KEY` e `NOSTAY_FROM` com um remetente verificado. Para WhatsApp pela Meta, defina `VEMORA_WHATSAPP_PROVIDER=meta`, `META_GRAPH_VERSION`, `META_PHONE_NUMBER_ID`, `META_WHATSAPP_TOKEN` e `VEMORA_META_TEMPLATES`, um JSON que liga cada regra ao modelo aprovado em pt_BR, por exemplo `{"notice_reported_admin":"vemora_pix_em_conferencia"}`. O modelo recebe três parâmetros: título, mensagem e endereço do painel. Sem modelo, o canal fica em prévia para aquela regra. Antes de usar `live`, audite as regras, teste com destinatários autorizados e lembre que o aceite do provedor não comprova a entrega.

### Calendários iCal

Em **Automações → Calendários**, selecione um imóvel. Importe um arquivo iCal 2.0 ou conecte uma URL HTTPS privada. Arquivos precisam ser substituídos manualmente. Links são consultados ao importar e depois a cada 15 minutos com o servidor ligado, independentemente da configuração de mensagens. O outro serviço controla a frequência com que lê o calendário do Vemora Host.

- Os domínios aceitos por padrão são `www.airbnb.com,www.airbnb.com.br,ical.booking.com,admin.booking.com`. Para substituir a lista, defina `NOSTAY_ICAL_HOSTS` com nomes exatos separados por vírgula. Somente endereços públicos, sem redirecionamentos. Proteja o banco, os backups e os registros do proxy, pois os links privados dão acesso à disponibilidade.
- Até 1 MB e 2.500 eventos por fonte, com horizonte de 730 dias. Prefira eventos de dia inteiro. Para eventos com horário, vale a data escrita na origem. Uma saída em dia posterior libera a noite desse dia. Eventos no mesmo dia bloqueiam uma noite. Cancele ou remova eventos na origem para liberar datas. Eventos transparentes são ignorados. Exporte recorrências como eventos individuais.
- Bloqueios coincidentes contam uma só vez. Conflitos com reservas locais são sinalizados para análise. Em erro de importação, o último calendário válido fica ativo. Desconectar remove só os bloqueios daquela fonte.
- **Gerar link iCal** exibe uma única vez o endereço de exportação das reservas e bloqueios locais, sem nomes, valores ou eventos importados. Para que um serviço externo acesse o link, abra o painel pela origem HTTPS pública antes de gerar. Guarde o endereço em local privado. Gerar outro ou revogar desativa o anterior. A sincronização é periódica e pode haver conflitos entre atualizações.

## Dados e operação

O banco é criado automaticamente em `%LOCALAPPDATA%\NoStay\stay.sqlite` no Windows ou `~/.local/share/NoStay/stay.sqlite` nos demais sistemas. Defina `NOSTAY_DATA` para escolher outro diretório persistente fora de `dist` e `public`. Contas, sessões, anúncios, imagens enviadas, bloqueios e reservas ficam no banco. Os exemplos são inseridos uma vez. Para fazer uma cópia, encerre o servidor e preserve o diretório de dados completo.

O servidor inicia em loopback. Para hospedar externamente, use uma instância Node com armazenamento persistente, HTTPS, `SECURE_COOKIE=1` atrás de um proxy TLS que preserve o Host e backups do SQLite. O repositório não inclui dados dos usuários. Os testes usam um banco temporário independente.

## Publicar

Publique sempre a partir de um commit da `main` com `npm test` e `npm run build` aprovados. Em produção, defina `NOSTAY_DATA` num volume persistente, `SECURE_COOKIE=1`, `NOSTAY_PUBLIC_URL` com o domínio HTTPS, `TRUST_PROXY` conforme o proxy e `NOSTAY_MFA_KEY`. Faça cópia do diretório de dados antes de cada atualização: as migrações só acrescentam tabelas e colunas, mas a cópia permite voltar atrás.

## Fotografias

As fotografias foram obtidas no [Pexels](https://www.pexels.com/license/), em páginas marcadas como gratuitas para uso. Os identificadores de origem são `19650953`, `18470967`, `6764827`, `11296221`, `19277901`, `6186821`, `7147291` e `7534275`. Não são imagens do Alugaix e não representam os imóveis fictícios.

As fotos internas adicionais dos anúncios de exemplo vêm do [Unsplash](https://unsplash.com/license) (licença gratuita). Elas não ficam no Git: rode `npm run photos` antes de `npm run build` para baixá-las em `public/images/exemplos`. Sem elas, cada exemplo mostra só a foto de capa. A lista está em `sample-photos.js`; as páginas de origem são `https://unsplash.com/photos/<id>`, com os identificadores `98h8i2twi2U`, `xLEQEF3cC1s`, `f_mWO1Spf4w`, `x6JROi1m_a0`, `3VcUCMoIO7k`, `LbVRBeF8aRU`, `0jmXOqUhpTQ`, `Dk_o7KQyGkI`, `4LngtXlsjJs`, `Q4sZJNMKDuw`, `i9Lp1hd5M-c`, `q-LqibnwN8Y`, `9vvp_nuVaJk`, `ImHGMkJ_Mvg`, `mVLMZiILyxM`, `lXHnEe5AGVo`, `kUd6KkVfbCY`, `Wj6oZNCAzs4`, `IPyaYDuC39g`, `Sh22mtTd2GA`, `21xbUDIN8ao`, `SWSY0NEicIs`, `eydz_xlc8VY`, `MP0bgaS_d1c`, `7wEy-0AHgeQ`, `hYexJa2IrVo`, `qbhF5gOzhVU`, `dEuvqNbwRuw`, `9nOCQu7CqLk`.

O mapa usa [OpenStreetMap](https://www.openstreetmap.org/copyright) via Leaflet e exige conexão com a internet para carregar os blocos de mapa.

## Cadastro de imóveis

O anúncio é criado em seis etapas (`/anunciar/novo`) e editado por completo em `/anunciar/editar/<id>`, pelo dono ou pela equipe com o módulo Imóveis.

- São de 5 a 20 fotos. O navegador reduz cada uma antes do envio; o servidor converte para WebP.
- O rascunho, com as fotos, fica no navegador (IndexedDB) até a publicação.
- Mudar o endereço de um anúncio aprovado o devolve para análise. Outras edições entram direto e ficam registradas em Atividade.
- A busca de endereço (`geo.js`) consulta o Nominatim, do OpenStreetMap, no máximo uma vez por segundo e com cache. Se ele falhar, o ponto é marcado no mapa.

## Idiomas

O site público existe em português, inglês e espanhol. O código continua escrito em português: na montagem, `i18n-plugin.js` encontra cada texto visível e o liga aos dicionários em `src/locales/en.json` e `src/locales/es.json`.

- O idioma vem da escolha do visitante (seletor no topo e no rodapé), do endereço (`?lang=en`) ou do navegador. Navegadores em outros idiomas veem inglês.
- Ao criar ou mudar um texto, inclua a tradução nos dois dicionários. `npm test` aponta o que faltar.
- Textos vindos do servidor (erros e avisos) são traduzidos na exibição por `tr()`. Status e comodidades continuam gravados em português no banco.
- O painel administrativo, os e-mails e os anúncios escritos por anfitriões não são traduzidos.

## Moeda

Preços, reservas e cobranças são sempre em reais. Para quem é de fora, o site mostra ao lado um valor aproximado em dólar ou euro, marcado com ≈.

- `exchange.js` busca a cotação de referência em api.frankfurter.dev a cada 12 horas e guarda a última no banco. Cotação com mais de 7 dias não é exibida.
- A moeda inicial segue a região do navegador; o visitante troca no rodapé.

## Página do imóvel

`src/EnhancedDetail.jsx` cuida das datas, do preço e da reserva; `src/DetailParts.jsx` traz galeria, atalhos, destaques, comodidades, mapa e regras. Os destaques saem só do que o anúncio declara. O mapa mostra uma área, nunca o endereço exato.
