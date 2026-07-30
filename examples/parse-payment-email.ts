// Extração do valor recebido a partir do texto do email do Nubank.
// Frágil por natureza: depende do template atual do email deles. Se o Nubank
// mudar a redação, os patterns abaixo podem parar de casar — é por isso que o
// watcher loga alto quando isso acontece (ver gmail-payment-watcher.ts).

const PADROES_VALOR = [
  /R\$\s*(\d+(?:[,.]\d+)?)/i,
  /valor\s*(?:de|recebido|:)?\s*R?\$?\s*(\d+(?:[,.]\d+)?)/i,
  /R\$\D*?(\d+[,.]\d+)/i,
];

/** Retorna o valor em reais (float) ou null se não conseguir extrair. */
export function parseValorDoEmail(corpoDoEmail: string): number | null {
  for (const padrao of PADROES_VALOR) {
    const m = corpoDoEmail.match(padrao);
    if (m) {
      const valorStr = m[1].replace(',', '.');
      const valor = parseFloat(valorStr);
      if (!Number.isNaN(valor)) return valor;
    }
  }
  return null;
}

/* Teste manual rápido:
 *   parseValorDoEmail("Você recebeu uma transferência via Pix de R$ 42,07")  → 42.07
 *   parseValorDoEmail("Valor recebido: R$100.00")                            → 100
 *   parseValorDoEmail("assunto sem valor nenhum")                            → null
 */
