# Piloto de atendimento pelo WhatsApp

Versão isolada para um remetente de teste. O atendimento é baseado em regras. Nenhum modelo de IA é chamado e nenhum pedido é gravado. O número no celular continua independente. Esta alteração não habilita coexistência na Meta.

## Validação sem acesso a clientes

Com Node 24, execute `node --test tests/whatsapp-webhook.test.mjs tests/whatsapp-pilot.test.mjs`. A suíte usa o catálogo do site, a entrada do webhook, a rota interna e o código do Apps Script, com chamadas externas, armazenamento e relógio simulados.

O piloto responde a “oi”, “teste”, “pedido”, “cardápio”, “bolos”, “doces” e “presentes”. Para um produto por vez use os exemplos abaixo, com uma data futura disponível.

- Bolo P | Branca | Brigadeiro com Ninho | 15/01/2027 | 15:00 | Retirada
- 25 Brigadeiro | 15/01/2027 | 16:00 | Entrega

O link não inclui os dados pessoais do comprador. Nome, telefone, CEP e endereço ficam para o checkout. O site calcula preços, taxa e disponibilidade. O piloto não confirma encomendas. Menos de 72 horas requer atendimento humano. Horários e data limite seguem a grade atual do site e devem acompanhar suas alterações.

## Antes de testar uma entrega real

1. Usar uma conta de teste e um destinatário autorizado, sem migrar o WhatsApp do celular. Validar identificadores, assinatura e inscrição de mensagens na Meta. Não misturar credenciais da conta de teste com as de produção.
2. Validar em uma cópia do Apps Script que a ação autenticada `reserve-whatsapp` está publicada. A reserva usa somente um HMAC do ID da mensagem, tem validade de 15 minutos, é limpa na reserva seguinte e limita o piloto a 80 IDs simultâneos. Não substituir a implantação de pedidos sem conferir eventuais diferenças.
3. Em ambiente isolado configurar as variáveis existentes da Meta, GOOGLE_APPS_SCRIPT_URL e GOOGLE_APPS_SCRIPT_SECRET. Definir WHATSAPP_BOT_PILOT_NUMBER com o identificador exato do remetente autorizado, só dígitos, incluindo país. Definir WHATSAPP_BOT_WEBHOOK_URL para a URL HTTPS da rota /api/whatsapp/bot no mesmo domínio do webhook. Não versionar valores secretos.
4. Verificar chegada de uma mensagem nova e recebimento pelo destinatário. Só mensagens de texto recentes do número autorizado podem gerar respostas. Outros remetentes são ignorados. Não ativar em produção durante o piloto.
5. Em caso de falha depois da reserva, verificar manualmente a entrega. Uma repetição automática do mesmo ID não faz nova tentativa de envio. Para parar o piloto, desativar o encaminhamento de teste e remover as variáveis do piloto. Não desconectar o número do aplicativo móvel.
