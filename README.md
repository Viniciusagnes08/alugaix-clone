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
| E-mail confirmado | Quando o envio de e-mail está ativo, é exigido para reservar e anunciar. Quem entra com o Google já chega confirmado. | Automações → Canais, `NOSTAY_PUBLIC_URL` |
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
- **Cartão de crédito** (`card-link.js`): opcional e desligado por padrão. O master cola uma chave de produção da Stripe em **Financeiro → Configuração**. O servidor cria a página de pagamento e consulta o resultado; o cartão é digitado na Stripe. O valor entra como aprovado e só conta como recebido no dia em que a Stripe libera o dinheiro. Valor diferente ou contestação vai para conferência. Precisa de `NOSTAY_PUBLIC_URL` e `NOSTAY_MFA_KEY`.
- **Avisos de pagamento**: aparecem na tela sem recarregar e ficam salvos na conta do viajante, do anfitrião e do financeiro.
- **Conciliação e relatórios**: importação de extrato CSV, vínculo manual de referências e exportação em CSV.
- O adaptador do Asaas (`asaas.js`) continua no código para uma integração futura, mas não é usado por padrão.

Valores são calculados em centavos. Antes de receber dinheiro real, confirme com seu contador como emitir notas e tratar a intermediação de pagamentos e repasses.

## Cancelamento, regras da casa e termos

- **Política por imóvel** (`src/policies.js`): flexível, moderada ou rígida. O mesmo cálculo roda no site e no servidor. A reserva guarda a política, as regras e o preço da hora em que foi feita (`booking_rules`), então mudar o anúncio não muda reservas antigas.
- **Quem cancela** (`cancellations.js`): o viajante vê o valor antes e segue a política; o anfitrião devolve tudo; a equipe escolhe quanto volta. A taxa de limpeza sempre volta antes da entrada.
- **Arrependimento**: por padrão, 7 dias depois da reserva e antes da entrada, com devolução total. O master muda em **Termos e empresa**.
- **Devoluções**: aparecem em **Financeiro → Cobranças** com o pagamento de origem e o valor de cada uma. O sistema não movimenta dinheiro: a equipe devolve pelo banco e registra. O que fica com a reserva paga a comissão e entra no repasse do anfitrião.
- **Regras da casa**: horários de entrada, saída e silêncio, pets, crianças, fumo, festas e um texto livre. Os horários entram nas mensagens automáticas e na operação do dia.
- **Termos de uso** (`/termos`, `terms-text.js`, `site-rules.js`): texto padrão em três idiomas, editável pelo master em **Admin → Termos e empresa**. Cada mudança cria uma versão. O aceite fica registrado com versão, data e contexto ao criar a conta, reservar e anunciar. O texto é um ponto de partida e precisa da revisão de um advogado.

## País e fuso de cada imóvel

- **País** (`src/places.js`): código ISO no anúncio, preenchido pela busca de endereço e ajustável pelo anfitrião. Aparece nos cartões, na página do imóvel, na busca (`?pais=PT`) e nos destinos. Imóveis antigos, sem o campo, são do Brasil.
- **Fuso**: calculado no servidor pelo ponto do mapa (`@photostructure/tz-lookup`) e guardado na reserva. O dia de hoje, os prazos de cancelamento, a entrada, a saída, os lembretes e o guia seguem o relógio do lugar. O financeiro e os relatórios seguem Brasília.

## Preços, mínimo de noites e cupons

- **Preço de cada noite** (`src/rules.js`): vale o valor definido para o dia no calendário; sem ele, o de fim de semana (sexta e sábado); sem os dois, a diária. O mesmo cálculo roda no site e no servidor, em centavos.
- **Descontos por estadia longa**: a partir de 7 e de 28 noites, sobre as noites. Não se somam entre si. O de 28 noites nunca é menor que o de 7.
- **Hóspede extra**: valor por pessoa e noite acima do número incluído na diária.
- **Mínimo de noites**: de 1 a 60. Estadias menores não aparecem na busca por datas nem podem ser reservadas.
- **Cupons** (`coupons.js`): em porcentagem ou valor, com desconto máximo, validade, mínimo de noites, imóvel, limite total e por pessoa. Uma reserva cancelada devolve o uso.
  - Cupons da Vemora (**Admin → Cupons**, módulo Financeiro) saem da comissão, até o limite dela, e o anfitrião recebe o mesmo.
  - Cupons do anfitrião (**Painel do anfitrião → Cupons**) valem só nos imóveis dele e saem do valor da reserva.
- **Link com cupom**: `?cupom=CODIGO` em qualquer página do site guarda o código durante a visita. As campanhas de e-mail e WhatsApp montam esse link e aceitam `{cupom}` no texto. Uma campanha não sai se o cupom deixou de valer.

## Avaliações

- Só avalia quem concluiu a estadia. A nota entra na média; o texto é opcional e aparece no anúncio com o primeiro nome e o mês (`reviews.js`).
- O recado para a equipe é um campo separado e nunca sai do painel.
- Telefone, e-mail, perfis e links são recusados no texto e na resposta.
- O anfitrião responde em **Painel do anfitrião → Avaliações**. O viajante pode retirar o próprio texto.
- A equipe oculta em **Automações → Avaliações**, sempre com motivo. A nota continua valendo e o motivo aparece para o viajante e para o anfitrião.

## Google, links e aplicativo

- `pages.js` entrega cada página já com título, descrição, endereço oficial, versões por idioma e foto de 1200 × 630 para WhatsApp e redes. `NOSTAY_PUBLIC_URL` define o endereço.
- `/sitemap.xml` e `/robots.txt` saem prontos. Exemplos, áreas da conta e anúncios em análise ficam fora das buscas.
- Anúncios com oito fotos ou mais levam os dados `VacationRental` que o Google lê, com notas e textos reais.
- **Aplicativo**: `/aplicativo` explica a instalação. `public/sw.js` cuida das notificações e da página sem conexão e não guarda dados da conta.
- **Notificações** (`push.js`): cada pessoa liga no próprio aparelho. Usam o padrão Web Push, sem conta em serviço externo. A chave privada fica cifrada com `NOSTAY_MFA_KEY`. O master desliga para todos em **Automações → Canais**.

## Identidade do anfitrião e denúncias

- **Identidade** (`safety.js`): antes de um anúncio novo ser publicado, o anfitrião envia documento e foto. Só o master vê, em **Admin → Segurança**, e cada consulta fica em Atividade.
  - As imagens são cifradas com uma chave derivada de `NOSTAY_MFA_KEY` e apagadas na decisão ou em 30 dias. Anúncios da equipe não passam por isso, e os já publicados continuam no ar.
  - Quem é confirmado ganha o selo "Anfitrião verificado". Sem `NOSTAY_MFA_KEY`, a exigência fica desligada.
- **Denúncias**: qualquer visitante pode denunciar um anúncio. A equipe (módulo Imóveis) decide em **Admin → Segurança**: pausar devolve o anúncio para análise, e só a equipe publica de novo. O anfitrião não vê quem denunciou.
- Ao copiar o banco por conta própria, limpe as colunas `front`, `back` e `selfie` de `host_identity` na cópia. A cópia diária já faz isso.

## Divulgação, visitas e lista de espera

- **Admin → Divulgação** (master): perfil do Instagram no rodapé e oferta de **anfitriões fundadores** (`growth.js`). A comissão reduzida é garantida no envio do primeiro imóvel e os meses contam da publicação. Contratos já feitos não mudam. A página pública é `/proprietarios`.
- **Admin → Visitas e procura** (módulo Relatórios): etapas da visita, origem, imóveis vistos e cidades pedidas. Só somas por dia são guardadas, sem cookie nem endereço. Visitas da equipe, robôs e navegadores com Global Privacy Control ficam de fora. Para marcar a origem de um link, use `?utm_source=instagram`.
- **Lista de espera**: quem procura uma cidade sem estadias reais deixa o e-mail. O aviso sai uma vez, com o canal de e-mail ativo, e o endereço é apagado depois do envio ou em um ano.
- **Exemplos** aparecem depois dos imóveis reais e somem da vitrine quando há três reais publicados.

## Automações e integrações

No [painel de Automações](http://localhost:4173/admin?aba=automacoes), use **Regras** para escolher canais, editar os modelos e ajustar a antecedência dos lembretes de 0 a 30 dias. Confira o texto em **Mensagens → Detalhes**. Regras pausadas ignoram os avisos que vencem durante a pausa. O painel exibe até 1.500 registros e permite filtrar e exportar em CSV.

- **Reserva e financeiro** geram avisos de confirmação, alteração, cancelamento, pagamento liquidado e devolução. Ao mudar a reserva, os lembretes antigos perdem a validade. A atualização do sistema preserva os dados e não repete confirmações ou pagamentos históricos.
- **Lembretes** usam o horário do lugar do imóvel. O padrão para saldo pendente é três dias antes da entrada às 9h. A situação da reserva e o saldo são conferidos novamente antes do envio. O aviso de chegada sai na véspera às 10h e o de saída na véspera às 17h. Se escolher o dia da saída, o lembrete sai às 8h.
- **Check-in** permite salvar orientações por imóvel. O guia fica disponível para o titular em [Minhas viagens](http://localhost:4173/viagens) das 10h da véspera até o check-out registrado ou o horário de saída do imóvel. Mantenha senhas permanentes fora dos textos. O conteúdo do guia não é enviado aos provedores.
- **Pesquisas** recebe nota de 1 a 5 e comentário privado, com uma resposta por estadia. O convite sai na baixa da saída ou duas horas depois do horário de saída se a pessoa ainda não respondeu. Filtre as pendências, marque as análises concluídas e exporte o CSV.
- **Mensagens e Preferências** ficam em Minhas viagens. O hóspede recebe avisos internos e pode autorizar ou revogar e-mail e WhatsApp separadamente. Informe o telefone com código do país. Ative os canais antes de reservar para receber a confirmação externa.

### Canais de e-mail e WhatsApp

Tudo é feito em **Automações → Canais**, só pelo administrador master (com o código do autenticador, se ele estiver ligado). As credenciais ficam cifradas no banco com chave derivada de `NOSTAY_MFA_KEY` e nunca voltam para a tela.

| Parte | Como funciona | Arquivo |
| --- | --- | --- |
| E-mail | Caixa própria pela API da Hostinger (basta o token) ou por SMTP nas portas 465, 587 e 2525. | `mail-transport.js` |
| WhatsApp | API oficial da Meta. O painel cria os modelos a partir das regras, em português, inglês e espanhol, e acompanha a aprovação. | `whatsapp.js` |
| Textos | Todos os avisos, com público, botão e tradução. | `message-texts.js` |
| Modo, cota, recibos e descadastro | Simulação, teste com a equipe ou ativo. | `channels.js` |
| Campanhas | Ofertas para quem autorizou, no máximo duas por semana em cada canal. | `campaigns.js` |

- **Modos.** Em simulação nada sai. No teste, só administradores recebem. Ao ativar, o que aconteceu antes não é enviado.
- **Trava do servidor.** `NOSTAY_SEND=preview` ou `offline` mantém a simulação, qualquer que seja a escolha no painel. Com `NOSTAY_SEND=panel`, o painel decide.
- **Endereço público.** `NOSTAY_PUBLIC_URL` precisa ser a origem HTTPS do site. Dela saem os links, o logotipo dos e-mails e o endereço do webhook.
- **Quem recebe.** E-mails de reserva e pagamento vão para endereços confirmados, e cada pessoa pode desligar. WhatsApp e ofertas dependem de autorização em **Minha conta → Avisos**. O idioma é o último usado no site.
- **Sem repetição.** Só há nova tentativa quando o servidor garante que não aceitou a mensagem (1, 5 e 30 minutos). Resposta incerta vira **Conferir envio**. Se a credencial for recusada, as mensagens esperam por até dois dias.
- **Cota diária.** Avisos usam até 90% do limite e campanhas até 60%, para sobrar espaço para a troca de senha.
- **Webhook da Meta.** `GET` e `POST /api/hooks/whatsapp`, com assinatura HMAC-SHA256 conferida. Assine `messages`, `message_template_status_update` e `user_preferences`. PARAR, STOP e SALIR desligam o canal. As outras respostas aparecem em **Contatos**.
- **Descadastro.** Cada e-mail leva um link assinado (`/api/avisos/...`). Abrir o link não muda nada; a escolha vale ao tocar no botão.

Imóveis de exemplo nunca disparam mensagens externas. O aceite do servidor de e-mail não comprova leitura.

### Calendários iCal

Em **Automações → Calendários**, selecione um imóvel. Importe um arquivo iCal 2.0 ou conecte uma URL HTTPS privada. Arquivos precisam ser substituídos manualmente. Links são consultados ao importar e depois a cada 15 minutos com o servidor ligado, independentemente da configuração de mensagens. O outro serviço controla a frequência com que lê o calendário do Vemora Host.

- Os domínios aceitos por padrão são `www.airbnb.com,www.airbnb.com.br,ical.booking.com,admin.booking.com`. Para substituir a lista, defina `NOSTAY_ICAL_HOSTS` com nomes exatos separados por vírgula. Somente endereços públicos, sem redirecionamentos. Proteja o banco, os backups e os registros do proxy, pois os links privados dão acesso à disponibilidade.
- Até 1 MB e 2.500 eventos por fonte, com horizonte de 730 dias. Prefira eventos de dia inteiro. Para eventos com horário, vale a data escrita na origem. Uma saída em dia posterior libera a noite desse dia. Eventos no mesmo dia bloqueiam uma noite. Cancele ou remova eventos na origem para liberar datas. Eventos transparentes são ignorados. Exporte recorrências como eventos individuais.
- Bloqueios coincidentes contam uma só vez. Conflitos com reservas locais são sinalizados para análise. Em erro de importação, o último calendário válido fica ativo. Desconectar remove só os bloqueios daquela fonte.
- **Gerar link iCal** exibe uma única vez o endereço de exportação das reservas e bloqueios locais, sem nomes, valores ou eventos importados. Para que um serviço externo acesse o link, abra o painel pela origem HTTPS pública antes de gerar. Guarde o endereço em local privado. Gerar outro ou revogar desativa o anterior. A sincronização é periódica e pode haver conflitos entre atualizações.

## Dados e operação

O banco é criado automaticamente em `%LOCALAPPDATA%\NoStay\stay.sqlite` no Windows ou `~/.local/share/NoStay/stay.sqlite` nos demais sistemas. Defina `NOSTAY_DATA` para escolher outro diretório persistente fora de `dist` e `public`. Contas, sessões, anúncios, imagens enviadas, bloqueios e reservas ficam no banco. Os exemplos são inseridos uma vez. 

### Cópia diária e avisos

Com `NOSTAY_COPIES` apontando para uma pasta persistente, `care.js` faz uma cópia por dia, depois das 3h (Brasília), confere a integridade e guarda as 14 mais recentes em `vemora-AAAA-MM-DD.sqlite.gz`. O master acompanha, baixa e pede cópias em **Admin → Saúde do sistema**. As cópias ficam no mesmo servidor: baixe uma periodicamente.

Para restaurar: pare o servidor, descompacte com `gunzip`, coloque o arquivo como `stay.sqlite` no diretório de dados, apague `stay.sqlite-wal` e `stay.sqlite-shm` e inicie. A chave `NOSTAY_MFA_KEY` precisa ser a mesma.

O master recebe um aviso quando a cópia falha, quando mensagens não são entregues ou quando uma rotina para por 30 minutos. A queda do site inteiro é verificada fora dele, pelo fluxo `.github/workflows/status.yml`: a cada meia hora o GitHub consulta o endereço público e envia e-mail a quem criou o fluxo se não houver resposta. O GitHub desliga fluxos agendados de repositórios públicos sem atividade por 60 dias; basta reativar em Actions.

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
