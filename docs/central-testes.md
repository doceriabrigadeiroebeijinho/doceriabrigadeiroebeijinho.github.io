# Central de encomendas em homologação

A página /central exibe uma demonstração no navegador quando CENTRAL_MODE não está configurado. Os quatro exemplos são fictícios e recarregar a página desfaz as alterações. Na demonstração, escolha Doceria para conferir uma entrada ou atribuir uma entrega. Em Entregador, inicie e conclua a rota. Confira a atualização ao voltar para Doceria. O perfil Cliente mostra um pedido de retirada.

## Testes sem rede

Use Node 24 e execute `node --test tests/central.test.mjs tests/whatsapp-webhook.test.mjs tests/whatsapp-pilot.test.mjs`. Os testes usam SQLite em memória, dados fictícios e serviços simulados. Não usar variáveis de produção.

## Próxima validação em ambiente isolado

1. Criar uma base de teste D1 vazia e executar central/schema.sql. Fornecer D1_ACCOUNT_ID, D1_DATABASE_ID e D1_API_TOKEN apenas no servidor de teste. Restringir a credencial a uma conta isolada e à permissão D1 necessária. A camada REST é provisória para a prévia Next.js. Verificar custos e compatibilidade da hospedagem antes de publicar.
2. Usar um projeto Firebase de testes sem faturamento, habilitar e-mail e senha, proteção contra enumeração e domínio autorizado. Definir FIREBASE_AUTH_API_KEY no servidor. A autenticação usa a API REST do Firebase. O cookie protegido vale no máximo 3500 segundos. A recuperação e a confirmação usam e-mail. A tabela people guarda apenas identidade, e-mail, perfil e data de criação. Não enviar e-mails reais durante testes sem autorização.
3. Definir CENTRAL_MODE=teste e NEXT_PUBLIC_CENTRAL_MODE=teste exclusivamente em homologação HTTPS e gerar nova prévia. Nunca compartilhar segredos ou bases entre os ambientes. Fazer login de teste com três contas distintas e atribuir na base, após conferir o UID, os papéis admin e entregador. Cadastro comum sempre começa como cliente. Confirmar acesso, encerramento de sessão, agenda de teste, valores, horários, duplicidades e atribuição com contas distintas. Manter credenciais de serviços externos reais ausentes da prévia.
4. A prévia não usa a consulta antiga por nome e telefone nem grava no Google Apps Script ou no ClickUp. A aprovação de valores, agenda e frete é manual. O servidor recalcula itens do catálogo regular e descontos. A coleção sazonal ainda precisa de validação própria. Revisar o cálculo de frete, personalizações, escolha de topo do cupcake e reservas concorrentes antes de liberar automação. A listagem administrativa é limitada a 500 pedidos.
5. O piloto anterior está nesta versão. Em CENTRAL_MODE=teste o consumidor recebe somente eventos assinados do número de teste autorizado, deduplica, registra exceções e interrompe as respostas. Não há envio pela Meta em homologação. Não apontar o webhook real a esta versão. A fila notices guarda eventos, sem disparos. Validar permissões, coexistência, titularidade do contato, modelos, consentimento e custos antes de ativar qualquer envio. Não há campanhas ou lembretes anuais.
6. A função stageTask em central/import.mjs testa descrições no formato gerado por createClickUpOrderTask. Ela conserva referências dos anexos, sem copiar arquivos nem assumir pagamento, e indica duplicidades ou divergências. Não executar com dados reais nesta fase. Exportar e verificar cópia de segurança, reconciliar totais, anexos, datas, históricos e titulares e testar reversão antes de qualquer migração. Manter a produção atual até revisão e autorização.

## Referências

- [Cloudflare D1](https://developers.cloudflare.com/d1/platform/pricing/) e [limites dos Workers](https://developers.cloudflare.com/workers/platform/limits/)
- [Firebase Authentication](https://firebase.google.com/docs/auth/limits?hl=pt-br) e [API REST](https://firebase.google.com/docs/reference/rest/auth)
- [Restrições de e-mail do Supabase](https://supabase.com/docs/guides/auth/auth-smtp)
