# nubank-pay

Guia de referência sobre como **receber PIX numa conta Nubank pessoa física** e ligar
isso a um sistema (liberar acesso, marcar pedido como pago, etc.) — junto com uma
análise honesta do que existe **oficialmente** vs. o que é **workaround de comunidade**.

## ⚠️ Leia isto antes de tudo: o Nubank NÃO tem API/webhook de pagamento

Pesquisei a documentação e os fóruns oficiais antes de escrever qualquer código. A
conclusão é direta:

- O Nubank **não publica** uma API de recebimento PIX com webhook, nem para conta
  pessoa física nem PJ, pro público geral. É um banco, não um gateway de pagamento.
- Isso é um pedido **recorrente da própria comunidade** — há tópicos abertos no
  fórum oficial (NuCommunity) pedindo exatamente "webhook de pagamentos recebidos
  por PIX" e "API PIX", sem uma solução oficial disponibilizada.
- O que existe de "Open Finance" no Nubank é o padrão regulatório do Banco Central
  (consentimento do cliente para agregação/leitura de dados em apps terceiros) —
  **não é** um mecanismo para um vendedor coletar pagamentos e ser notificado.
- Toda solução que "integra com Nubank" que você encontrar por aí (incluindo a que
  este repo documenta) é **engenharia reversa de e-mail de notificação**, feita por
  terceiros, não suportada nem endossada pelo Nubank. Pode quebrar a qualquer
  atualização do template de email deles, sem aviso.

**Se você precisa de algo confiável para produção/negócio real, use um gateway de
verdade** (Asaas, Mercado Pago, PagSeguro, Efí, Stripe...), que têm webhook oficial,
suporte, e ToS que permite uso comercial. Ver o repo irmão
[**saas-pay**](https://github.com/inematds/saas-pay) para isso — inclusive com
cartão parcelado, o que PIX pessoa física não faz.

## O que este repo documenta então

Duas coisas **tecnicamente distintas**, que as pessoas costumam confundir:

### 1) Gerar uma cobrança PIX válida (isso É público e documentado)

O "código PIX" (copia-e-cola / QR Code) segue o padrão **BR Code**, especificação
aberta do Banco Central (EMV/BR Code), a mesma usada por Nubank, Asaas, Mercado
Pago, etc. Qualquer um pode gerar um BR Code válido com a própria chave PIX, sem
depender de nenhum banco — ver `examples/pix-brcode.ts`. Isso funciona com
qualquer banco (Nubank incluso), 100% oficial/documentado, zero engenharia reversa.

### 2) Saber que aquele PIX específico foi pago (isso NÃO é oficial)

Aqui mora o problema: o BR Code por si só não avisa ninguém quando é pago — quem
recebe só vê o dinheiro cair na conta. Pra automatizar "email de acesso quando
pagar", a única forma sem gateway é o workaround descrito abaixo.

## O workaround de comunidade: ler o e-mail de notificação

Quando você recebe uma transferência PIX na conta Nubank, o Nubank manda um e-mail
de notificação, remetente **`todomundo@nubank.com.br`**. A técnica (documentada por
projetos de código aberto como referência, ex.: `XDukeHD/nubank-api-pix`) é:

1. Autenticar na **Gmail API** (OAuth2, não IMAP com senha) na caixa que recebe os
   avisos do Nubank.
2. Fazer polling periódico (ex.: a cada 20-60s) filtrando
   `from:todomundo@nubank.com.br subject:(Pix OR transferência OR pagamento) is:unread`.
3. Extrair o **valor** do corpo do email (HTML → texto, regex tipo `R$\s*(\d+[,.]\d+)`).
4. Casar esse valor com uma "cobrança pendente" no seu banco, **por valor com
   tolerância** (ex.: ±R$0,03) — porque o BR Code estático de conta pessoa não
   carrega nenhum identificador único de quem pagou nem txid dinâmico.
5. Marcar como pago, disparar seu próprio webhook interno, marcar o email como lido.

Ver `examples/gmail-payment-watcher.ts` (o polling + Gmail API) e
`examples/parse-payment-email.ts` (extração do valor do corpo do email).

## Por que isso é frágil — leia antes de usar em qualquer coisa séria

- **Casamento por valor, não por identidade.** Sem txid dinâmico, dois clientes
  pagando o mesmo valor no mesmo minuto colidem. Mitigação parcial: pedir um valor
  "quebrado" único por cobrança (ex.: R$ 42,07 em vez de R$ 42,00) — ainda assim
  não é robusto.
- **Acopla ao template de email do Nubank.** Eles podem mudar o HTML/assunto a
  qualquer momento sem aviso, e sua regex para de casar — sem erro visível, só
  silenciosamente para de funcionar.
- **Delay real.** Não é webhook — é polling. Latência mínima = intervalo de
  checagem (dezenas de segundos), não instantâneo.
- **Risco de ToS / bloqueio de conta.** Conta pessoa física recebendo PIX de forma
  recorrente e "comercial" (muitos remetentes distintos, valores padronizados,
  automação) é o padrão que bancos (não só Nubank) monitoram para suspeita de
  atividade comercial não declarada (que exigiria conta PJ) — pode gerar bloqueio
  preventivo da conta. **Isso não é hipotético**: é o motivo pelo qual gateways PJ
  existem.
- **Sem estorno/chargeback protegido, sem nota fiscal, sem parcelamento.** PIX
  pessoa física é isso: PIX. Cartão, parcelamento e emissão fiscal exigem um
  gateway/PJ de verdade.
- **OAuth do Gmail em produção precisa passar por verificação do Google** se for
  usar fora do seu próprio uso pessoal (escopo sensível de leitura de email).

**Uso legítimo disto**: projeto pessoal, side project de baixíssimo volume, teste,
prova de conceito, "vendo pra 5 amigos". Uso ilegítimo: qualquer coisa que pareça
"negócio" de verdade — aí é PJ + gateway, sem atalho.

## Arquivos deste repo

```
examples/
  pix-brcode.ts               gera um BR Code (copia-e-cola/QR) PIX válido — padrão público BACEN, funciona com qualquer banco
  gmail-payment-watcher.ts     polling na Gmail API filtrando o remetente do Nubank
  parse-payment-email.ts       extração de valor/data do corpo do email (regex)
  match-and-notify.ts          casa o valor extraído com uma cobrança pendente (tolerância) e dispara webhook interno
```

## Setup (se você decidir seguir mesmo assim)

1. **Chave PIX**: sua chave (CPF, telefone, email ou aleatória) cadastrada no Nubank.
   Não precisa de nada especial pra gerar o BR Code — é offline, só precisa da chave.
2. **Gmail API**: criar um projeto no [Google Cloud Console](https://console.cloud.google.com/),
   habilitar a Gmail API, criar credenciais OAuth2 (client id/secret), gerar um
   `refresh_token` pra caixa que recebe os avisos do Nubank (escopo
   `https://www.googleapis.com/auth/gmail.modify`).
3. Variáveis de ambiente — ver seção abaixo.
4. Rodar o watcher (`gmail-payment-watcher.ts`) como processo de fundo (cron/daemon).

## Variáveis de ambiente

```bash
PIX_KEY=                    # sua chave PIX (cpf/telefone/email/aleatória)
PIX_MERCHANT_NAME=          # nome do recebedor (máx. 25 chars, sem acento, BR Code)
PIX_MERCHANT_CITY=          # cidade do recebedor (máx. 15 chars, sem acento)

GMAIL_USER=                 # a caixa que recebe os avisos do Nubank
GMAIL_CLIENT_ID=
GMAIL_CLIENT_SECRET=
GMAIL_REFRESH_TOKEN=
NUBANK_EMAIL_SENDER=todomundo@nubank.com.br   # não mude — é o remetente real, confirmado

WEBHOOK_URL=                 # sua rota interna que recebe o "pagamento confirmado"
WEBHOOK_SECRET=
```

## Créditos / fontes

- Técnica de leitura de email documentada como referência a partir do projeto de
  código aberto `XDukeHD/nubank-api-pix` (MIT) — não é afiliado ao Nubank, é
  engenharia reversa de terceiro.
- Discussões da comunidade confirmando a ausência de webhook oficial: fórum
  NuCommunity, tópicos "API, webhook de pagamentos recebidos por Pix" e "Webhook pix".
- Padrão BR Code (PIX copia-e-cola/QR): especificação técnica pública do Banco
  Central do Brasil (Manual de Padrões para Iniciação do Pix / EMV QR Code).

Nenhum dado real de conta, chave ou credencial está neste repo.
