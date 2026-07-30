// Gerador de BR Code (PIX copia-e-cola / QR Code estático) — padrão público do
// Banco Central (EMV QR Code + Manual de Padrões para Iniciação do Pix).
// Funciona com QUALQUER banco/chave PIX (Nubank incluso) — não depende de
// nenhuma API de banco, é só montagem de payload + checksum, 100% offline.

export type PixInput = {
  chave: string; // CPF, CNPJ, email, telefone (+55DDDNUMERO) ou chave aleatória
  nomeRecebedor: string; // máx. 25 caracteres, SEM acento (normalize antes)
  cidadeRecebedor: string; // máx. 15 caracteres, SEM acento
  valor?: number; // opcional — se ausente, quem paga digita o valor (BR Code "aberto")
  txid?: string; // identificador da cobrança, máx. 25 chars alfanuméricos; "***" se ausente
  descricao?: string; // opcional, aparece pro pagador
};

// Campo EMV: ID (2 dígitos) + tamanho (2 dígitos) + valor
function campo(id: string, valor: string): string {
  const tamanho = String(valor.length).padStart(2, '0');
  return `${id}${tamanho}${valor}`;
}

function normalizar(s: string, max: number): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '') // remove acentos
    .replace(/[^A-Za-z0-9 ]/g, '')
    .toUpperCase()
    .slice(0, max);
}

/** CRC16-CCITT (polinômio 0x1021, inicial 0xFFFF) — exigido pelo padrão EMV QR Code. */
function crc16(payload: string): string {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i++) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      crc = (crc & 0x8000) !== 0 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

/** Gera o payload BR Code completo (o texto do "copia e cola" / conteúdo do QR). */
export function gerarPixBrCode(input: PixInput): string {
  const nome = normalizar(input.nomeRecebedor, 25);
  const cidade = normalizar(input.cidadeRecebedor, 15);
  const txid = (input.txid ?? '***').replace(/[^A-Za-z0-9*]/g, '').slice(0, 25) || '***';

  const merchantAccountInfo =
    campo('00', 'br.gov.bcb.pix') +
    campo('01', input.chave) +
    (input.descricao ? campo('02', input.descricao.slice(0, 72)) : '');

  const additionalData = campo('05', txid);

  let payload =
    campo('00', '01') + // Payload Format Indicator
    campo('26', merchantAccountInfo) + // Merchant Account Info — PIX
    campo('52', '0000') + // Merchant Category Code
    campo('53', '986') + // Moeda: BRL
    (input.valor != null ? campo('54', input.valor.toFixed(2)) : '') + // Valor (opcional)
    campo('58', 'BR') + // País
    campo('59', nome) + // Nome do recebedor
    campo('60', cidade) + // Cidade do recebedor
    campo('62', additionalData); // txid

  payload += '6304'; // ID + tamanho fixo do CRC, sem o valor ainda
  const crc = crc16(payload);
  return payload + crc;
}

/* Exemplo:
 *
 * const codigo = gerarPixBrCode({
 *   chave: 'seuemail@exemplo.com',
 *   nomeRecebedor: 'Fulano de Tal',
 *   cidadeRecebedor: 'Sao Paulo',
 *   valor: 42.07,          // valor "quebrado" ajuda a casar com o email depois (ver README)
 *   txid: 'PEDIDO123',
 *   descricao: 'Assinatura mensal',
 * });
 * // codigo = a string que vira o QR Code (ex.: com a lib `qrcode`) e também
 * // funciona colada direto no "Pix Copia e Cola" de qualquer banco.
 */
