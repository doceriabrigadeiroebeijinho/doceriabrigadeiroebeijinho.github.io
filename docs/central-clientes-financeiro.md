# Central — clientes, pedidos manuais e financeiro (homologação)

Branch: teste/central-clientes-financeiro, derivada de teste/central-encomendas. A produção continua bloqueada por CENTRAL_MODE e VERCEL_ENV. Não houve mudança em arquivos da integração WhatsApp, no consumidor, no webhook, nas variáveis de ambiente ou na infraestrutura.

## Preparação
1. Faça backup da base D1 isolada de homologação. Nunca use a base de produção ou dados reais de clientes sem autorização.
2. Para uma base nova, use central/schema.sql. Para uma base de homologação existente, aplique apenas central/migrations/0002_admin.sql, aditiva e repetível. Não faça migração em produção.
3. Mantenha os parâmetros de autenticação e as contas autorizadas já definidos para o ambiente de testes. A API administrativa valida sessão, perfil admin e origem em cada escrita. Não use autenticação por WhatsApp.
4. Abra /central com a conta administrativa no ambiente de homologação. A demonstração antiga continua disponível; os novos módulos exigem sessão e banco de testes.

## Funcionalidades
- Cadastro de cliente (nome, WhatsApp, e-mail, endereço, nascimento opcional e observação interna). Edição versionada, identificação de duplicidade pelo nome/telefone. Não vincula o registro a contas Firebase por telefone.
- Pedidos manuais vinculados a um cadastro, com data/horário, atendimento, itens, personalização, frete e desconto explícitos. O servidor calcula total e entrada de 60% em centavos; valor manual deve ser conferido pela administração. Pedido nasce em análise. Prazo inferior a 72 h exige revisão.
- Edição de pedidos em análise, aguardando sinal sem pagamento ou confirmados ainda sem entregador, com confirmação explícita neste último caso. Preserva versões anteriores em order_revisions e não modifica pagamentos ou titularidade autenticada. Não é possível editar pedidos já em rota, concluídos ou cancelados.
- Financeiro: entradas parciais, complementos, quitação, saldo, movimentos a partir do histórico de alterações. Um pedido só é confirmado quando o sinal conferido alcança 60%. Não permite pagamento acima do total. Cancelamento do fluxo antigo é bloqueado se houver valores recebidos. Sem estorno nesta etapa. Resumo abrange encomendas não canceladas, inclusive orçamentos; não é contabilidade fiscal. Movimentos de entrada anteriores podem não possuir forma ou referência. A listagem mostra até 500 registros e 100 movimentos recentes.
- Todos os avisos continuam retidos; não há rotina de disparo criada. Nenhum serviço novo.

## Testes
Node 24, sem rede ou segredos:
node --test tests/central.test.mjs tests/central-admin.test.mjs tests/whatsapp-webhook.test.mjs tests/whatsapp-pilot.test.mjs

Depois, validar em prévia isolada com contas de administração, cliente e entregador, dados fictícios, reabertura de página e conferência do histórico. A execução automatizada não substitui teste real com D1/Firebase. O importador ClickUp permanece em homologação: migração, anexos, reconciliação financeira e desativação são fases posteriores.
