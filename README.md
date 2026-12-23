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

As reservas valem somente para esta instalação. A confirmação não faz débitos automáticos. Pagamentos e repasses seguem os modos descritos em Financeiro. A sincronização de calendários depende das fontes cadastradas em Automações. O canal de atendimento ao público ainda não está conectado. A página de assinatura permite selecionar períodos longos sem cobrança recorrente.

## Painel administrativo

Acesse [o painel local](http://localhost:4173/admin). Para a primeira configuração em uma instalação nova, execute `npm run admin:init` no servidor, usando o mesmo diretório de dados do aplicativo. O comando prepara o banco e grava um código aleatório no arquivo privado `ativar-admin.txt` ao lado de `stay.sqlite`. Guarde esse arquivo fora do repositório e das pastas públicas.

1. Abra `/admin`, escolha **Entrar ou criar conta** e use uma conta sob seu controle.
2. Confira o e-mail exibido e cole o código local em **Configurar o primeiro administrador**. O código expira em sete dias. Repetir o comando antes da ativação invalida o anterior.
3. Após ativar, entre pelo menu **Painel administrativo**. O código usado perde a validade e o comando recusa gerar outro enquanto houver administrador. A primeira pessoa a se cadastrar não recebe permissões automáticas.

As migrações acrescentam campos e tabelas ao banco atual. Antes de atualizar uma instalação com dados próprios, faça uma cópia consistente do SQLite e mantenha-a fora da aplicação.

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

Abra [Financeiro](http://localhost:4173/admin?aba=financeiro) com uma conta administrativa. Para testar localmente, crie uma reserva de exemplo no site. Em **Minhas viagens**, escolha **Simular pagamento**, selecione sinal ou total, Pix ou cartão e confirme a simulação. O saldo pode ser pago em uma segunda operação. Apenas reservas do servidor têm lançamentos. As simulações antigas do navegador permanecem separadas.

- **Cobranças** apresenta reservas pela data prevista de entrada. Selecione **Gerenciar** para consultar lançamentos, baixar um recebimento externo pelo valor e comprovante, cancelar cobranças pendentes ou solicitar o estorno integral de um pagamento. Registros manuais representam apenas operações realizadas fora da plataforma. O estorno de um registro manual também exige uma devolução externa.
- **Condições** define o sinal opcional (inicialmente 30%) e a comissão (inicialmente 0%). Um sinal de 0% ou 100% oferece apenas pagamento integral. As reservas guardam o responsável e as condições do imóvel no momento da criação. Na migração, as reservas existentes usam o vínculo disponível naquele momento. A mudança de imóvel aplica os termos do novo imóvel e requer cobranças encerradas. Valores são calculados em centavos.
- **Repasses** libera o valor após checkout registrado ou chegada da data de saída, com proprietário vinculado, liquidação integral e sem pendências. O repasse corresponde ao recebido menos taxas de cobrança e comissão sobre o líquido. Tarifas de transferência informadas pelo Asaas entram no débito do extrato. A equipe pode registrar uma transferência já realizada ou iniciar um Pix se habilitado. O proprietário acompanha seus valores em **Meus imóveis**.
- **Conciliação** acompanha créditos e débitos pela data de liquidação ou de devolução registrada. Se a API não fornecer a data de liquidação, vale o dia da confirmação local. Associe uma referência bancária única manualmente ou importe CSV UTF-8 de até 500 linhas com cabeçalho `data;referencia;valor;id`. Use a data AAAA-MM-DD, referência única, valor líquido com sinal (negativo para repasses e estornos) e identificador do movimento ou do provedor. A prévia compara ID e valor, sem exigir coincidência entre datas. Confirme só as correspondências. É possível desfazer um vínculo sem apagar o lançamento.
- **Faturamento** continua medindo contratos. Em **Financeiro**, confirmado significa que o pagamento ainda aguarda liquidação. Cancelar a reserva libera o calendário, sem executar reembolsos automáticos. Em **Revisar**, confira as cobranças restantes e os valores a devolver. Depois de um repasse, trate divergências com o proprietário antes de qualquer devolução externa. Estornos parciais e disputas exigem análise manual.

### Configuração do Asaas

O servidor aceita variáveis do ambiente ou um arquivo local `.env` na raiz, ignorado pelo Git. Os testes automatizados usam SQLite temporário e respostas controladas, sem movimentar dinheiro. Não coloque credenciais no frontend, no Git ou no chat.

```dotenv
NOSTAY_PAYMENTS=offline
ASAAS_API_KEY=
ASAAS_WEBHOOK_TOKEN=
NOSTAY_ENABLE_TRANSFERS=no
```

| Modo | Imóveis de exemplo | Imóveis cadastrados |
| --- | --- | --- |
| `offline` (padrão) | Simulador local | Registros externos manuais |
| `sandbox` | Asaas Sandbox para novas operações de teste | Registros externos manuais |
| `live` | Simulador local | Cobranças Asaas e lançamentos manuais |

1. Comece em uma instalação de teste com `NOSTAY_PAYMENTS=sandbox`, uma [chave do ambiente de testes](https://docs.asaas.com/docs/sandbox) e um token de webhook aleatório de pelo menos 32 caracteres, diferente da chave. Use dados de teste. Para evitar mistura, abra uma nova reserva de exemplo, sem lançamentos anteriores.
2. Reinicie o servidor. Cadastre uma URL HTTPS pública terminada em `/api/webhooks/asaas` com o mesmo token de autenticação. Assine [eventos de cobrança](https://docs.asaas.com/docs/webhook-para-cobrancas) e [transferência](https://docs.asaas.com/docs/webhook-para-transferencias). O sistema valida o cabeçalho `asaas-access-token`, consulta o recurso no Asaas e verifica referência e valor antes de alterar o saldo. A consulta manual também está disponível em **Gerenciar**.
3. O checkout envia nome, e-mail e CPF ou CNPJ ao Asaas para criação do pagador. O documento não é gravado no banco local. [Pix](https://docs.asaas.com/docs/cobrancas-via-pix) usa QR Code e Pix Copia e Cola. Para [cartão](https://docs.asaas.com/reference/criar-cobranca-com-cartao-de-credito), o usuário finaliza na página hospedada do Asaas. Nunca informe cartão no cadastro da hospedagem.
4. Antes de produção, valide o ciclo completo no Sandbox, incluindo notificações, estornos e conciliação. Configure uma instalação separada em HTTPS e credenciais de produção com as permissões necessárias para usar `live`. Evite alternar ambientes com operações em aberto. As [transferências Pix](https://docs.asaas.com/reference/transferir-para-conta-de-outra-instituicao-ou-chave-pix) dependem de habilitação explícita com `NOSTAY_ENABLE_TRANSFERS=yes`. Confira a titularidade da chave fora do sistema antes de enviar. Não há repasse automático.
5. Em falhas de rede, consulte a referência externa antes de repetir qualquer ação. Um retorno inconclusivo mantém o movimento bloqueado para revisão. Quando faltar o ID de transferência, recupere-o no painel do Asaas e use **Consultar**. A operação só é aceita se o provedor confirmar a referência e o valor do lançamento.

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

### Calendários iCal

Em **Automações → Calendários**, selecione um imóvel. Importe um arquivo iCal 2.0 ou conecte uma URL HTTPS privada. Arquivos precisam ser substituídos manualmente. Links são consultados ao importar e depois a cada 15 minutos com o servidor ligado, independentemente da configuração de mensagens. O outro serviço controla a frequência com que lê o calendário do Nó Stay.

- Os domínios aceitos por padrão são `www.airbnb.com,www.airbnb.com.br,ical.booking.com,admin.booking.com`. Para substituir a lista, defina `NOSTAY_ICAL_HOSTS` com nomes exatos separados por vírgula. Somente endereços públicos, sem redirecionamentos. Proteja o banco, os backups e os registros do proxy, pois os links privados dão acesso à disponibilidade.
- Até 1 MB e 2.500 eventos por fonte, com horizonte de 730 dias. Prefira eventos de dia inteiro. Para eventos com horário, vale a data escrita na origem. Uma saída em dia posterior libera a noite desse dia. Eventos no mesmo dia bloqueiam uma noite. Cancele ou remova eventos na origem para liberar datas. Eventos transparentes são ignorados. Exporte recorrências como eventos individuais.
- Bloqueios coincidentes contam uma só vez. Conflitos com reservas locais são sinalizados para análise. Em erro de importação, o último calendário válido fica ativo. Desconectar remove só os bloqueios daquela fonte.
- **Gerar link iCal** exibe uma única vez o endereço de exportação das reservas e bloqueios locais, sem nomes, valores ou eventos importados. Para que um serviço externo acesse o link, abra o painel pela origem HTTPS pública antes de gerar. Guarde o endereço em local privado. Gerar outro ou revogar desativa o anterior. A sincronização é periódica e pode haver conflitos entre atualizações.

## Dados e operação

O banco é criado automaticamente em `%LOCALAPPDATA%\NoStay\stay.sqlite` no Windows ou `~/.local/share/NoStay/stay.sqlite` nos demais sistemas. Defina `NOSTAY_DATA` para escolher outro diretório persistente fora de `dist` e `public`. Contas, sessões, anúncios, imagens enviadas, bloqueios e reservas ficam no banco. Os exemplos são inseridos uma vez. Para fazer uma cópia, encerre o servidor e preserve o diretório de dados completo.

O servidor inicia em loopback. Para hospedar externamente, use uma instância Node com armazenamento persistente, HTTPS, `SECURE_COOKIE=1` atrás de um proxy TLS que preserve o Host e backups do SQLite. O repositório não inclui dados dos usuários. Os testes usam um banco temporário independente.

## Fotografias

As fotografias foram obtidas no [Pexels](https://www.pexels.com/license/), em páginas marcadas como gratuitas para uso. Os identificadores de origem são `19650953`, `18470967`, `6764827`, `11296221`, `19277901`, `6186821`, `7147291` e `7534275`. Não são imagens do Alugaix e não representam os imóveis fictícios.

O mapa usa [OpenStreetMap](https://www.openstreetmap.org/copyright) via Leaflet e exige conexão com a internet para carregar os blocos de mapa.
