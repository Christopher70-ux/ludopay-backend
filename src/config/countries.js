// src/config/countries.js

// ── Taux de conversion vers les jetons ───────────────
const TAUX_CONVERSION = {
  XOF:  10,    // FCFA — 1 FCFA = 10 jetons
  GNF:  1,     // Franc Guinéen
  GHS:  650,   // Cedi Ghanéen
  NGN:  4,     // Naira Nigérian
  KES:  60,    // Shilling Kényan
  TZS:  2,     // Shilling Tanzanien
  UGX:  1,     // Shilling Ougandais
  RWF:  5,     // Franc Rwandais
  EUR:  6500,  // Euro
  USD:  6000,  // Dollar US
  GBP:  7500,  // Livre Sterling
  USDT: 6000,  // Tether
  BTC:  300000000 // Bitcoin
};

// ── Symboles des devises ──────────────────────────────
const SYMBOLES = {
  XOF:  'FCFA', GNF: 'GNF',  GHS: 'GH₵',
  NGN:  '₦',    KES: 'KSh',  TZS: 'TSh',
  UGX:  'USh',  RWF: 'Fr',
  EUR:  '€',    USD: '$',    GBP: '£',
  USDT: 'USDT', BTC: 'BTC'
};

// ── Méthodes de paiement ─────────────────────────────
const METHODES_PAIEMENT = {
  WAVE:         { nom: 'Wave',              emoji: '🌊', type: 'mobile_money' },
  ORANGE_MONEY: { nom: 'Orange Money',      emoji: '🟠', type: 'mobile_money' },
  MTN:          { nom: 'MTN Mobile Money',  emoji: '🟡', type: 'mobile_money' },
  MOOV:         { nom: 'Moov Money',        emoji: '🔵', type: 'mobile_money' },
  USDT:         { nom: 'USDT (TRC20)',      emoji: '💚', type: 'crypto'       },
  BTC:          { nom: 'Bitcoin',           emoji: '₿',  type: 'crypto'       },
  PAYPAL:       { nom: 'PayPal',            emoji: '💙', type: 'digital'      },
  CARD:         { nom: 'Visa / Mastercard', emoji: '💳', type: 'card'         }
};

// ── Numéros de réception (tes numéros CI uniquement) ─
// Wave, Orange, MTN, Moov sont transfrontaliers en Afrique de l'Ouest
// USDT est valable partout dans le monde
const NUMEROS_RECEPTION = {
  WAVE:         process.env.NUM_WAVE     || '07XXXXXXXX',
  ORANGE_MONEY: process.env.NUM_ORANGE   || '07XXXXXXXX',
  MTN:          process.env.NUM_MTN      || '05XXXXXXXX',
  MOOV:         process.env.NUM_MOOV     || '01XXXXXXXX',
  USDT:         process.env.ADDR_USDT    || 'TRxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx',
  BTC:          process.env.ADDR_BTC     || '1xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx',
  PAYPAL:       process.env.EMAIL_PAYPAL || 'pay@ludopay.com',
  CARD:         process.env.LINK_CARD    || 'https://pay.ludopay.com/card'
};

// ── Configuration des pays ────────────────────────────
const PAYS = {

  // ════════════════════════════════════════
  // AFRIQUE FRANCOPHONE — Tes numéros CI
  // Wave et Orange sont transfrontaliers
  // ════════════════════════════════════════
  CI: {
    nom:       'Côte d\'Ivoire',
    drapeau:   '🇨🇮',
    indicatif: '+225',
    devise:    'XOF',
    langue:    'fr',
    methodes:  ['WAVE', 'ORANGE_MONEY', 'MTN', 'MOOV', 'USDT'],
    depotMin:  500,
    depotMax:  500000,
    retraitMin: 1000
  },
  SN: {
    nom:       'Sénégal',
    drapeau:   '🇸🇳',
    indicatif: '+221',
    devise:    'XOF',
    langue:    'fr',
    // Wave est très populaire au SN et transfrontalier avec CI
    methodes:  ['WAVE', 'ORANGE_MONEY', 'USDT'],
    depotMin:  500,
    depotMax:  500000,
    retraitMin: 1000
  },
  ML: {
    nom:       'Mali',
    drapeau:   '🇲🇱',
    indicatif: '+223',
    devise:    'XOF',
    langue:    'fr',
    methodes:  ['WAVE', 'ORANGE_MONEY', 'USDT'],
    depotMin:  500,
    depotMax:  200000,
    retraitMin: 1000
  },
  BF: {
    nom:       'Burkina Faso',
    drapeau:   '🇧🇫',
    indicatif: '+226',
    devise:    'XOF',
    langue:    'fr',
    methodes:  ['ORANGE_MONEY', 'MOOV', 'USDT'],
    depotMin:  500,
    depotMax:  200000,
    retraitMin: 1000
  },
  GN: {
    nom:       'Guinée',
    drapeau:   '🇬🇳',
    indicatif: '+224',
    devise:    'GNF',
    langue:    'fr',
    methodes:  ['ORANGE_MONEY', 'USDT'],
    depotMin:  5000,
    depotMax:  5000000,
    retraitMin: 10000
  },
  TG: {
    nom:       'Togo',
    drapeau:   '🇹🇬',
    indicatif: '+228',
    devise:    'XOF',
    langue:    'fr',
    methodes:  ['MOOV', 'USDT'],
    depotMin:  500,
    depotMax:  200000,
    retraitMin: 1000
  },
  BJ: {
    nom:       'Bénin',
    drapeau:   '🇧🇯',
    indicatif: '+229',
    devise:    'XOF',
    langue:    'fr',
    methodes:  ['MTN', 'MOOV', 'USDT'],
    depotMin:  500,
    depotMax:  200000,
    retraitMin: 1000
  },
  CM: {
    nom:       'Cameroun',
    drapeau:   '🇨🇲',
    indicatif: '+237',
    devise:    'XOF',
    langue:    'fr',
    methodes:  ['ORANGE_MONEY', 'MTN', 'USDT'],
    depotMin:  500,
    depotMax:  500000,
    retraitMin: 1000
  },
  CG: {
    nom:       'Congo',
    drapeau:   '🇨🇬',
    indicatif: '+242',
    devise:    'XOF',
    langue:    'fr',
    methodes:  ['USDT'],
    depotMin:  500,
    depotMax:  200000,
    retraitMin: 1000
  },
  GA: {
    nom:       'Gabon',
    drapeau:   '🇬🇦',
    indicatif: '+241',
    devise:    'XOF',
    langue:    'fr',
    methodes:  ['USDT'],
    depotMin:  500,
    depotMax:  200000,
    retraitMin: 1000
  },

  // ════════════════════════════════════════
  // AFRIQUE ANGLOPHONE — USDT uniquement
  // Pas de comptes locaux pour l'instant
  // ════════════════════════════════════════
  GH: {
    nom:       'Ghana',
    drapeau:   '🇬🇭',
    indicatif: '+233',
    devise:    'GHS',
    langue:    'en',
    methodes:  ['USDT'],
    depotMin:  5,
    depotMax:  5000,
    retraitMin: 10
  },
  NG: {
    nom:       'Nigeria',
    drapeau:   '🇳🇬',
    indicatif: '+234',
    devise:    'NGN',
    langue:    'en',
    methodes:  ['USDT'],
    depotMin:  500,
    depotMax:  500000,
    retraitMin: 1000
  },
  KE: {
    nom:       'Kenya',
    drapeau:   '🇰🇪',
    indicatif: '+254',
    devise:    'KES',
    langue:    'en',
    methodes:  ['USDT'],
    depotMin:  50,
    depotMax:  150000,
    retraitMin: 100
  },
  TZ: {
    nom:       'Tanzanie',
    drapeau:   '🇹🇿',
    indicatif: '+255',
    devise:    'TZS',
    langue:    'en',
    methodes:  ['USDT'],
    depotMin:  500,
    depotMax:  1000000,
    retraitMin: 1000
  },
  UG: {
    nom:       'Ouganda',
    drapeau:   '🇺🇬',
    indicatif: '+256',
    devise:    'UGX',
    langue:    'en',
    methodes:  ['USDT'],
    depotMin:  2000,
    depotMax:  5000000,
    retraitMin: 5000
  },
  RW: {
    nom:       'Rwanda',
    drapeau:   '🇷🇼',
    indicatif: '+250',
    devise:    'RWF',
    langue:    'fr',
    methodes:  ['USDT'],
    depotMin:  500,
    depotMax:  500000,
    retraitMin: 1000
  },

  // ════════════════════════════════════════
  // DIASPORA & INTERNATIONAL
  // USDT + PayPal
  // ════════════════════════════════════════
  FR: {
    nom:       'France',
    drapeau:   '🇫🇷',
    indicatif: '+33',
    devise:    'EUR',
    langue:    'fr',
    methodes:  ['USDT', 'PAYPAL', 'CARD'],
    depotMin:  5,
    depotMax:  1000,
    retraitMin: 10
  },
  BE: {
    nom:       'Belgique',
    drapeau:   '🇧🇪',
    indicatif: '+32',
    devise:    'EUR',
    langue:    'fr',
    methodes:  ['USDT', 'PAYPAL', 'CARD'],
    depotMin:  5,
    depotMax:  1000,
    retraitMin: 10
  },
  CH: {
    nom:       'Suisse',
    drapeau:   '🇨🇭',
    indicatif: '+41',
    devise:    'EUR',
    langue:    'fr',
    methodes:  ['USDT', 'PAYPAL', 'CARD'],
    depotMin:  5,
    depotMax:  1000,
    retraitMin: 10
  },
  CA: {
    nom:       'Canada',
    drapeau:   '🇨🇦',
    indicatif: '+1',
    devise:    'USD',
    langue:    'fr',
    methodes:  ['USDT', 'PAYPAL', 'CARD'],
    depotMin:  5,
    depotMax:  1000,
    retraitMin: 10
  },
  US: {
    nom:       'États-Unis',
    drapeau:   '🇺🇸',
    indicatif: '+1',
    devise:    'USD',
    langue:    'en',
    methodes:  ['USDT', 'PAYPAL', 'CARD'],
    depotMin:  5,
    depotMax:  1000,
    retraitMin: 10
  },
  GB: {
    nom:       'Royaume-Uni',
    drapeau:   '🇬🇧',
    indicatif: '+44',
    devise:    'GBP',
    langue:    'en',
    methodes:  ['USDT', 'PAYPAL', 'CARD'],
    depotMin:  5,
    depotMax:  1000,
    retraitMin: 10
  }
};

// ── Trouver un pays par son indicatif téléphonique ───
function getPaysByIndicatif(indicatif) {
  if (!indicatif) return 'CI';
  const found = Object.entries(PAYS)
    .find(([, p]) => p.indicatif === indicatif);
  return found ? found[0] : 'CI';
}

// ── Convertir un montant en jetons ───────────────────
function convertirEnJetons(montant, devise) {
  const taux = TAUX_CONVERSION[devise] || TAUX_CONVERSION.XOF;
  return Math.floor(montant * taux);
}

// ── Convertir des jetons en devise ───────────────────
function convertirEnDevise(jetons, devise) {
  const taux = TAUX_CONVERSION[devise] || TAUX_CONVERSION.XOF;
  return Math.floor(jetons / taux);
}

// ── Obtenir les méthodes disponibles d'un pays ───────
function getMethodesDuPays(codePays) {
  const pays = PAYS[codePays];
  if (!pays) return [];
  return pays.methodes.map(code => ({
    code,
    ...METHODES_PAIEMENT[code],
    numero: NUMEROS_RECEPTION[code] || 'N/A'
  }));
}

module.exports = {
  PAYS,
  METHODES_PAIEMENT,
  NUMEROS_RECEPTION,
  TAUX_CONVERSION,
  SYMBOLES,
  getPaysByIndicatif,
  convertirEnJetons,
  convertirEnDevise,
  getMethodesDuPays
};