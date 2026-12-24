import type { MoveQuality, RecordedMove, Side } from '../contracts';

type PieceLetter = 'P' | 'N' | 'B' | 'R' | 'Q' | 'K';
type PromotionLetter = 'Q' | 'R' | 'B' | 'N';

interface PieceMeta {
  name: string;
  feminine: boolean;
}

const PIECE_META: Record<PieceLetter, PieceMeta> = {
  P: { name: 'Peón', feminine: false },
  N: { name: 'Caballo', feminine: false },
  B: { name: 'Alfil', feminine: false },
  R: { name: 'Torre', feminine: true },
  Q: { name: 'Dama', feminine: true },
  K: { name: 'Rey', feminine: false },
};

const PROMOTION_NAMES: Record<PromotionLetter, string> = {
  Q: 'Dama',
  R: 'Torre',
  B: 'Alfil',
  N: 'Caballo',
};

function getPieceLabel(piece: PieceLetter, side: Side): string {
  const meta = PIECE_META[piece];
  const color = side === 'w' ? (meta.feminine ? 'blanca' : 'blanco') : meta.feminine ? 'negra' : 'negro';
  return `${meta.name} ${color}`;
}

function getCheckSuffix(san: string): string {
  if (san.endsWith('#')) return ' (jaque mate)';
  if (san.endsWith('+')) return ' (jaque)';
  return '';
}

function parsePromotion(san: string, uci: string): PromotionLetter | null {
  const sanPromo = /=([QRBN])/i.exec(san);
  if (sanPromo) {
    return sanPromo[1].toUpperCase() as PromotionLetter;
  }
  if (uci.length >= 5) {
    const ch = uci[4].toUpperCase();
    if (ch === 'Q' || ch === 'R' || ch === 'B' || ch === 'N') {
      return ch;
    }
  }
  return null;
}

function parsePieceFromSan(cleanSan: string): PieceLetter {
  const first = cleanSan[0];
  if (first === 'N' || first === 'B' || first === 'R' || first === 'Q' || first === 'K') {
    return first;
  }
  return 'P';
}

function parseSquaresFromMove(move: RecordedMove): { from: string; to: string } {
  const normalizedUci = move.uci.trim().toLowerCase();
  if (/^[a-h][1-8][a-h][1-8]/.test(normalizedUci)) {
    return { from: normalizedUci.slice(0, 2), to: normalizedUci.slice(2, 4) };
  }
  const cleanSan = move.san.replace(/[+#!?]/g, '').replace(/=[QRBN]/gi, '');
  const toMatch = /([a-h][1-8])$/.exec(cleanSan);
  return { from: '', to: toMatch ? toMatch[1] : '' };
}

export function formatMoveHuman(move: RecordedMove): string {
  const rawSan = move.san.trim();
  const suffix = getCheckSuffix(rawSan);
  const cleanSan = rawSan.replace(/[+#!?]/g, '');
  const sideLabel = move.side === 'w' ? 'Blancas' : 'Negras';

  if (cleanSan === 'O-O-O' || cleanSan === '0-0-0') {
    return `${sideLabel} hacen enroque largo${suffix}`;
  }
  if (cleanSan === 'O-O' || cleanSan === '0-0') {
    return `${sideLabel} hacen enroque corto${suffix}`;
  }

  const piece = parsePieceFromSan(cleanSan);
  const pieceLabel = getPieceLabel(piece, move.side);
  const isCapture = cleanSan.includes('x');
  const promotion = parsePromotion(cleanSan, move.uci);
  const { from, to } = parseSquaresFromMove(move);
  const originPart = from ? ` de ${from}` : '';

  if (promotion) {
    const promoName = PROMOTION_NAMES[promotion];
    if (isCapture) {
      return `${pieceLabel}${originPart} captura en ${to} y corona en ${promoName}${suffix}`;
    }
    return `${pieceLabel}${originPart} corona en ${promoName} en ${to}${suffix}`;
  }

  if (isCapture) {
    return `${pieceLabel}${originPart} captura en ${to}${suffix}`;
  }

  return `${pieceLabel}${originPart} a ${to}${suffix}`;
}

export function formatMoveHumanShort(move: RecordedMove): string {
  const rawSan = move.san.trim();
  const suffix = getCheckSuffix(rawSan);
  const cleanSan = rawSan.replace(/[+#!?]/g, '');

  if (cleanSan === 'O-O-O' || cleanSan === '0-0-0') {
    return `Enroque largo${suffix}`;
  }
  if (cleanSan === 'O-O' || cleanSan === '0-0') {
    return `Enroque corto${suffix}`;
  }

  const piece = parsePieceFromSan(cleanSan);
  const pieceName = PIECE_META[piece].name;
  const isCapture = cleanSan.includes('x');
  const promotion = parsePromotion(cleanSan, move.uci);
  const { to } = parseSquaresFromMove(move);

  if (promotion) {
    const promoName = PROMOTION_NAMES[promotion];
    if (isCapture) {
      return `${pieceName} captura en ${to} y corona en ${promoName}${suffix}`;
    }
    return `${pieceName} corona en ${promoName} en ${to}${suffix}`;
  }

  if (isCapture) {
    return `${pieceName} captura en ${to}${suffix}`;
  }

  return `${pieceName} a ${to}${suffix}`;
}

export function stripCheckSymbols(san: string): string {
  return san.replace(/\+/g, '');
}

export function formatLossHuman(cpLoss: number, quality: MoveQuality): string {
  if (quality === 'best' || cpLoss <= 15) {
    return 'Jugada óptima';
  }
  if (quality === 'good') {
    return 'Buena opción';
  }
  if (cpLoss >= 5000) {
    return 'Oportunidad decisiva perdida';
  }
  return `Cediste ~${(cpLoss / 100).toFixed(1)} peones de ventaja`;
}
