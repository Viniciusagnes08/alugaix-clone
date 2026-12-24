# Vemora Host 2.0 — acompanhamento técnico

## Fase 1
- Segurança HTTP, autenticação modular, sessões, tokens e recuperação de conta: código integrado; CI do commit 329c2b1 aprovado. Homologação real de e-mail e navegador pendente.
- Testes isolados de envio de e-mail: adicionados; CI pendente.
- 2FA: concluído; cadastro por QR Code, segredo cifrado, códigos de recuperação de uso único, limite por conta, proteção contra replay e o mesmo fator no login Google (tests/account.test.js).
- Vemora Host: código de produção trazido para o Git (v14 do servidor + pacote de e-mail e WhatsApp), unido à Fase 1.
- Proteções de marketplace: anúncio em análise, limites de reserva, prazo opcional para pagar, contato e LGPD (exportar e excluir conta): concluídos.
- PostgreSQL: pendente; inventariar SQL SQLite, migrar em ambiente isolado, reconciliar dados e ensaiar rollback antes de trocar produção.
- Redis/filas: pendente; definir idempotência, retries, locks e observabilidade.
- Imagens: pendente; armazenamento privado de origem, URLs autorizadas quando necessário, migração verificável.
- Financeiro: pendente; testar concorrência, idempotência, reconciliação e valores monetários sem pagamentos reais.
- Monitoramento e backups: pendente; testar restauração e alertas.

## Fases seguintes
2. Design system, acessibilidade, busca, detalhes e experiência mobile.
3. Marketplace, avaliações verificadas, comunicação e reservas.
4. Gestão profissional, calendário, operações e relatórios.
5. IA com privacidade, autorização e avaliação.
6. Escalabilidade, expansão e diferenciais.

## Critério de conclusão
Código na main, testes e build aprovados, homologação dos fluxos e documentação operacional. Credenciais e infraestrutura externas não devem ser inventadas; nenhuma migração real ou envio financeiro deve ser usado como teste.
