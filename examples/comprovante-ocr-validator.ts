// Fallback: a pessoa manda o comprovante (print/PDF) quando o watcher automático
// (gmail-payment-watcher.ts) não conseguiu casar o pagamento sozinho — parser não
// bateu, delay do polling, valor arredondado diferente no app dela, etc.
//
// REGRA DE OURO: o comprovante em si NÃO é prova — é só texto/imagem que se edita.
// Ele só vale alguma coisa quando cruzado contra o que você JÁ recebeu de fato
// (os emails que o watcher já capturou, mas que ficaram "em aberto" por não
// terem casado com nenhuma cobrança ainda). Nunca libere acesso só porque o OCR
// leu "PIX de R$ 42,07" na imagem — libere porque ESSE valor/endToEndId também
// aparece nos pagamentos que realmente entraram na conta.

export type DadosExtraidos = {
  valor: number | null;
  dataHora: string | null; // ISO, se conseguir parsear
  endToEndId: string | null; // ex.: "E00000000202601011200abcdef1234" — identificador único do BACEN
  nomePagador: string | null;
};

export type RecebidoEmAberto = {
  // Pagamento que o watcher JÁ confirmou ter caído na conta (via email do Nubank),
  // mas que ainda não foi vinculado a nenhuma cobrança/pedido específico.
  id: string;
  valor: number;
  dataHora: string;
  endToEndId: string | null; // o email de notificação do Nubank às vezes traz isso, às vezes não
  emailMessageId: string; // rastreabilidade até o email original
};

/**
 * Extrai os dados do comprovante via OCR/visão computacional. Troque o corpo
 * pela sua implementação real — as opções mais comuns:
 *   - Tesseract.js (OCR puro, roda local, mais barato, menos robusto com fotos tortas)
 *   - Google Cloud Vision / AWS Textract (OCR gerenciado, melhor com foto de celular)
 *   - Modelo de visão de um LLM (Claude/GPT-4V/Gemini) com um prompt estruturado
 *     pedindo JSON — mais robusto pra formatos variados de comprovante (Nubank,
 *     outros bancos), mas com custo por chamada e é quem este projeto usa hoje.
 */
export async function extrairDadosDoComprovante(imagem: Buffer): Promise<DadosExtraidos> {
  // Exemplo usando um modelo de visão via API (pseudo-código — troque pelo seu provider):
  //
  // const resposta = await visionClient.extrairJson(imagem, {
  //   prompt: `Leia este comprovante de PIX e devolva APENAS um JSON com os campos:
  //     valor (número, em reais), dataHora (ISO 8601), endToEndId (o código que
  //     começa com "E", também chamado "Id da transação"), nomePagador (string).
  //     Se algum campo não estiver legível, use null.`,
  // });
  // return JSON.parse(resposta);

  throw new Error('Implemente extrairDadosDoComprovante com seu OCR/vision de escolha');
}

const TOLERANCIA_VALOR = 0.03;
const TOLERANCIA_TEMPO_MS = 48 * 60 * 60 * 1000; // 48h — ajuste à sua janela de negócio

async function buscarRecebidosEmAberto(): Promise<RecebidoEmAberto[]> {
  // Troque pela sua query real — é o conjunto de pagamentos que o
  // gmail-payment-watcher.ts JÁ confirmou ter recebido (email real do Nubank),
  // mas que ainda não foram vinculados a nenhuma cobrança/pedido.
  // return db.recebidosEmAberto.findMany({ where: { vinculadoA: null } });
  return [];
}

async function marcarRecebidoComoUtilizado(recebidoId: string, cobrancaId: string): Promise<void> {
  // await db.recebidosEmAberto.update({ where: { id: recebidoId }, data: { vinculadoA: cobrancaId } });
}

export type ResultadoValidacao =
  | { ok: true; recebido: RecebidoEmAberto; metodo: 'endToEndId' | 'valor+data' }
  | { ok: false; motivo: 'sem-dados-legiveis' | 'nao-encontrado-nos-recebidos' };

/**
 * Valida um comprovante enviado pela pessoa contra o que JÁ foi recebido de
 * verdade. Prioriza o `endToEndId` (match exato, sem ambiguidade) e só cai pra
 * valor+data (mesma tolerância do fluxo principal) se o OCR não conseguiu ler o
 * endToEndId — o que é comum em fotos de celular de baixa qualidade.
 */
export async function validarComprovante(imagem: Buffer): Promise<ResultadoValidacao> {
  const dados = await extrairDadosDoComprovante(imagem);
  if (dados.valor == null) return { ok: false, motivo: 'sem-dados-legiveis' };

  const recebidos = await buscarRecebidosEmAberto();

  if (dados.endToEndId) {
    const porId = recebidos.find((r) => r.endToEndId === dados.endToEndId);
    if (porId) return { ok: true, recebido: porId, metodo: 'endToEndId' };
  }

  const dataHoraComprovante = dados.dataHora ? new Date(dados.dataHora).getTime() : null;
  const porValor = recebidos.find((r) => {
    const dentroDoValor = Math.abs(r.valor - dados.valor!) <= TOLERANCIA_VALOR;
    if (!dentroDoValor) return false;
    if (dataHoraComprovante == null) return true; // sem data legível, só o valor já é um sinal (fraco)
    return Math.abs(new Date(r.dataHora).getTime() - dataHoraComprovante) <= TOLERANCIA_TEMPO_MS;
  });

  if (porValor) return { ok: true, recebido: porValor, metodo: 'valor+data' };
  return { ok: false, motivo: 'nao-encontrado-nos-recebidos' };
}

/* Uso típico (rota que recebe o upload do comprovante):
 *
 * const resultado = await validarComprovante(imagemBuffer);
 * if (!resultado.ok) {
 *   // NÃO libera. Log pra revisão humana — pode ser fraude, pode ser só um PIX
 *   // que ainda não chegou no watcher (delay de polling).
 *   return responderErro(resultado.motivo);
 * }
 * await marcarRecebidoComoUtilizado(resultado.recebido.id, cobrancaId);
 * await liberarAcesso(email); // só agora, com o cruzamento feito
 */
