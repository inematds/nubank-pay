// Casa um valor recebido (extraído do email) com uma "cobrança pendente" no seu
// banco, e dispara seu webhook interno quando casar. Adapte as funções de banco
// (`buscarCobrancasPendentes`, `marcarComoPaga`) pro seu schema/ORM.
import crypto from 'node:crypto';

export type Cobranca = {
  id: string;
  valor: number;
  status: 'pendente' | 'paga' | 'expirada';
  criadaEm: string;
};

// TOLERÂNCIA: sem txid dinâmico (BR Code estático não avisa quem pagou), o único
// jeito de casar é por valor. Uma tolerância pequena absorve diferença de
// centavos por arredondamento no app do pagador — mas é também a raiz da
// fragilidade: dois pagamentos com valores próximos no mesmo instante colidem.
// Mitigação recomendada: gere valores "quebrados" únicos por cobrança
// (R$ 42,07 em vez de R$ 42,00) — reduz a chance de colisão, não a elimina.
const TOLERANCIA = 0.03;

async function buscarCobrancasPendentes(valor: number): Promise<Cobranca[]> {
  // Exemplo — troque pela sua query real:
  // return db.cobrancas.findMany({
  //   where: { status: 'pendente', valor: { gte: valor - TOLERANCIA, lte: valor + TOLERANCIA } },
  //   orderBy: { criadaEm: 'asc' }, // a mais antiga primeiro — reduz falso-positivo com fila
  // });
  return [];
}

async function marcarComoPaga(cobrancaId: string): Promise<void> {
  // await db.cobrancas.update({ where: { id: cobrancaId }, data: { status: 'paga', pagaEm: new Date() } });
}

function assinarWebhook(payload: unknown, secret: string): string {
  return crypto.createHmac('sha256', secret).update(JSON.stringify(payload)).digest('hex');
}

async function dispararWebhookInterno(cobranca: Cobranca): Promise<void> {
  const url = process.env.WEBHOOK_URL;
  const secret = process.env.WEBHOOK_SECRET;
  if (!url || !secret) return;

  const payload = { event: 'payment.confirmed', cobranca_id: cobranca.id, valor: cobranca.valor };
  await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-webhook-signature': assinarWebhook(payload, secret) },
    body: JSON.stringify(payload),
  });
}

/** Retorna a cobrança casada (já marcada como paga) ou null se nenhuma bateu. */
export async function casarComCobrancaPendente(valor: number): Promise<Cobranca | null> {
  const candidatas = await buscarCobrancasPendentes(valor);
  if (candidatas.length === 0) return null;

  if (candidatas.length > 1) {
    // Mais de uma cobrança pendente no mesmo valor — exatamente o cenário de
    // colisão citado no README. Aqui, na dúvida, pega a mais antiga; log alto
    // pra você auditar manualmente (é sinal de que precisa de valores únicos).
    console.warn('[nubank-pay] colisão: múltiplas cobrancas pendentes pro mesmo valor', {
      valor,
      candidatas: candidatas.map((c) => c.id),
    });
  }

  const cobranca = candidatas[0];
  await marcarComoPaga(cobranca.id);
  await dispararWebhookInterno(cobranca);
  return cobranca;
}
