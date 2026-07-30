// ⚠️ NÃO OFICIAL. Isto NÃO é uma API do Nubank — é polling na SUA caixa de Gmail,
// procurando o email que o Nubank manda quando você recebe um PIX. Frágil por
// natureza: se o Nubank mudar o template do email, isso para de funcionar sem
// aviso. Ver README.md para os riscos completos antes de usar isso em produção.
//
// Técnica documentada como referência a partir do projeto de código aberto
// XDukeHD/nubank-api-pix (MIT) — engenharia reversa de terceiro, não afiliada
// ao Nubank.
import { google } from 'googleapis';
import { parseValorDoEmail } from './parse-payment-email';
import { casarComCobrancaPendente } from './match-and-notify';

const REMETENTE_NUBANK = 'todomundo@nubank.com.br'; // confirmado — não troque

function gmailClient() {
  const oauth2Client = new google.auth.OAuth2(
    process.env.GMAIL_CLIENT_ID,
    process.env.GMAIL_CLIENT_SECRET,
    'https://developers.google.com/oauthplayground',
  );
  oauth2Client.setCredentials({ refresh_token: process.env.GMAIL_REFRESH_TOKEN });
  return google.gmail({ version: 'v1', auth: oauth2Client });
}

function decodificarCorpo(email: any): string {
  const parts = email.payload.parts || [email.payload];
  for (const part of parts) {
    if (part.mimeType === 'text/html' && part.body?.data) {
      const html = Buffer.from(part.body.data, 'base64').toString('utf8');
      return html.replace(/=\r?\n/g, '').replace(/<[^>]*>?/gm, ' ').replace(/\s+/g, ' ').trim();
    }
  }
  for (const part of parts) {
    if (part.mimeType === 'text/plain' && part.body?.data) {
      return Buffer.from(part.body.data, 'base64').toString('utf8');
    }
  }
  return '';
}

async function checarEmails() {
  const gmail = gmailClient();

  const resposta = await gmail.users.messages.list({
    userId: 'me',
    // Filtro pelo remetente REAL do Nubank + assunto de PIX/transferência, só não lidos.
    q: `from:${REMETENTE_NUBANK} (subject:"transferência" OR subject:"Pix" OR subject:"pagamento") is:unread`,
  });

  const mensagens = resposta.data.messages ?? [];
  for (const msg of mensagens) {
    await processarEmail(gmail, msg.id!);
  }
}

async function processarEmail(gmail: ReturnType<typeof google.gmail>, messageId: string) {
  const { data: email } = await gmail.users.messages.get({ userId: 'me', id: messageId, format: 'full' });
  const corpo = decodificarCorpo(email);

  const valor = parseValorDoEmail(corpo);
  if (valor == null) {
    // Não conseguiu extrair valor — provavelmente o template mudou. Marca como lido
    // pra não reprocessar, mas LOGUE isso alto: é o sinal de que o parser quebrou.
    console.error('[nubank-pay] não consegui extrair valor do email — template pode ter mudado', { messageId });
    await gmail.users.messages.modify({ userId: 'me', id: messageId, requestBody: { removeLabelIds: ['UNREAD'] } });
    return;
  }

  const cobranca = await casarComCobrancaPendente(valor);
  if (!cobranca) {
    // Nenhuma cobrança pendente com esse valor (± tolerância) — pode ser um PIX
    // não relacionado a nenhuma cobrança sua. Deixa não-lido pra você conferir.
    console.warn('[nubank-pay] valor recebido sem cobrança pendente correspondente', { valor, messageId });
    return;
  }

  console.log(`[nubank-pay] pagamento casado: cobrança ${cobranca.id}, valor ${valor}`);
  await gmail.users.messages.modify({ userId: 'me', id: messageId, requestBody: { removeLabelIds: ['UNREAD'] } });
}

export function iniciarWatcher(intervaloMs = 30_000) {
  console.log(`[nubank-pay] watcher iniciado — checando a cada ${intervaloMs / 1000}s (não é webhook, é polling)`);
  return setInterval(() => {
    checarEmails().catch((e) => console.error('[nubank-pay] erro checando emails', e));
  }, intervaloMs);
}
