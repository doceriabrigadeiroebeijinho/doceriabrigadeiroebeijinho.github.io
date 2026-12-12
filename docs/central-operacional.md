# Central operacional da doceria — diretrizes para continuidade

## Decisões do projeto
- Priorizar infraestrutura sem novas mensalidades fixas. Avaliar os limites, termos comerciais e compatibilidade do Cloudflare Workers, D1, R2 e Cron antes de migrar; Supabase Free é alternativa se necessário. Não ativar serviços pagos sem autorização.
- Não implementar autenticação por código, OTP, link mágico ou senha enviada pelo WhatsApp. Não contratar intermediários de envio de OTP.
- Navegação pública livre, sem exigir nome ou telefone na entrada. Solicitar cadastro na finalização da primeira encomenda ou no acesso à conta.
- Área do cliente: e-mail e senha com sessão segura e recuperação por e-mail; avaliar serviço de autenticação e envio de e-mail com franquia gratuita. Usar implementação auditada, limitação de tentativas, verificação de e-mail e cookies seguros. Não usar o telefone informado sem verificação como prova de identidade nem unir históricos automaticamente sem comprovação de titularidade.
- WhatsApp exclusivamente para atendimento, solicitações, encomendas, pagamentos, confirmações, entregas e retiradas. Sem campanhas promocionais. Lembretes anuais de datas especiais somente mediante opção expressa, revogável; observar classificação e tarifas da Meta antes de ativar.

## Central própria
- Manter site e WhatsApp usando as mesmas regras e fonte de dados: catálogo, clientes, endereços, pedidos, pagamentos, agenda, produção, entregas e notificações.
- Preservar comanda e referências de produção. Validar preços, descontos, prazo de 72 horas e disponibilidade no servidor. Pedidos com prazo inferior a 72 horas exigem autorização humana; pedidos elegíveis e com disponibilidade seguem o fluxo automatizado.
- Confirmar encomenda somente após pagamento da entrada validado; comprovante não equivale a pagamento. Usar integração financeira oficial quando disponível, caso contrário validar manualmente.
- Entregador autenticado acessa somente entregas atribuídas. Atribuição gera aviso com link seguro para os dados necessários e localização. Retirada na doceria gera aviso de saída; confirmação de entrega gera aviso ao cliente. Registrar ocorrências e encaminhar exceções.
- Minimizar disparos tarifados, registrar consentimentos, evitar duplicidade por identificadores idempotentes e evitar conflito entre IA nativa e bot próprio. Encaminhar exceções a humano com resumo e pausar respostas automáticas durante o atendimento humano.
- Migrar dados e anexos do ClickUp e armazenamento atual com backup e conferência; desativar integrações antigas somente depois de testes e aprovação.

## Estado inicial observado
- Site usa Next.js/React, possui esquema D1 inicial e integração atual Google Apps Script/ClickUp.
- Webhook Meta já valida notificações; verificar implementação e configuração do consumidor interno antes de usar em produção.
- Busca no código atual não encontrou implementação de login por OTP de WhatsApp; portanto não há funcionalidade desse tipo a remover nesta etapa.
- Este documento registra requisitos, não implementa funcionalidades. Manter produção inalterada até revisão e testes. Não incluir dados de clientes, tokens ou credenciais no repositório público.

## Próximo passo no Work
Inspecionar o código e a hospedagem atuais, confirmar opção gratuita e autenticação segura por e-mail, desenvolver em branch de teste a base de dados e painel administrativo, testar migração e integrações sem disparos reais e apresentar validação antes da publicação.
