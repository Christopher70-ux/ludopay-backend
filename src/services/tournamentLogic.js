
const CONFIGS = {
  vendredi: {
    maxJoueurs:  32,
    nbRounds:    5,
    rounds: [
      { num: 1, label: '1/16',   type: '4j', nbMatchs: 8  },
      { num: 2, label: '1/8',    type: '1v1', nbMatchs: 8  },
      { num: 3, label: '1/4',    type: '1v1', nbMatchs: 4  },
      { num: 4, label: '1/2',    type: '1v1', nbMatchs: 2  },
      { num: 5, label: 'Finale', type: '1v1', nbMatchs: 1  }
    ]
  },
  mardi: {
    maxJoueurs:  16,
    nbRounds:    4,
    rounds: [
      { num: 1, label: '1/8',    type: '1v1', nbMatchs: 8 },
      { num: 2, label: '1/4',    type: '1v1', nbMatchs: 4 },
      { num: 3, label: '1/2',    type: '1v1', nbMatchs: 2 },
      { num: 4, label: 'Finale', type: '1v1', nbMatchs: 1 }
    ]
  },
  flash: {
    maxJoueurs:  4,
    nbRounds:    2,
    rounds: [
      { num: 1, label: '1/2',    type: '1v1', nbMatchs: 2 },
      { num: 2, label: 'Finale', type: '1v1', nbMatchs: 1 }
    ]
  }
};

// ── Mélanger un tableau (Fisher-Yates) ───────────────
function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ── Générer le bracket du Round 1 ────────────────────
function genererRound1(joueurs, type) {
  const shuffled = shuffle(joueurs);
  const matchs   = [];

  if (type === '4j') {
    // Groupes de 4 joueurs
    for (let i = 0; i < shuffled.length; i += 4) {
      matchs.push({
        match_num:  matchs.length + 1,
        type_match: '4j',
        joueur1_id: shuffled[i]?.id,
        joueur2_id: shuffled[i+1]?.id,
        joueur3_id: shuffled[i+2]?.id,
        joueur4_id: shuffled[i+3]?.id
      });
    }
  } else {
    // Duels 1v1
    for (let i = 0; i < shuffled.length; i += 2) {
      matchs.push({
        match_num:  matchs.length + 1,
        type_match: '1v1',
        joueur1_id: shuffled[i]?.id,
        joueur2_id: shuffled[i+1]?.id
      });
    }
  }

  return matchs;
}

// ── Générer le round suivant avec les gagnants ───────
function genererRoundSuivant(gagnants, roundNum) {
  const shuffled = shuffle(gagnants);
  const matchs   = [];

  for (let i = 0; i < shuffled.length; i += 2) {
    matchs.push({
      match_num:  matchs.length + 1,
      type_match: '1v1',
      joueur1_id: shuffled[i]?.id || shuffled[i],
      joueur2_id: shuffled[i+1]?.id || shuffled[i+1]
    });
  }

  return matchs;
}

// ── Calculer les gains ────────────────────────────────
function calculerGains(mise, nbJoueurs, repartition1er, repartition2eme) {
  const commission   = 0.15;
  const brut         = mise * nbJoueurs;
  const net          = Math.round(brut * (1 - commission));
  const gains1er     = Math.round(net * repartition1er);
  const gains2eme    = Math.round(net * repartition2eme);
  return { brut, net, gains1er, gains2eme, commission: brut - net };
}

// ── Obtenir le label du round actuel ─────────────────
function getRoundLabel(type, roundNum) {
  const config = CONFIGS[type];
  if (!config) return 'Round ' + roundNum;
  const round  = config.rounds.find(r => r.num === roundNum);
  return round ? round.label : 'Round ' + roundNum;
}

// ── Obtenir le type du prochain match ────────────────
function getTypeMatch(type, roundNum) {
  const config = CONFIGS[type];
  if (!config) return '1v1';
  const round  = config.rounds.find(r => r.num === roundNum);
  return round ? round.type : '1v1';
}

module.exports = {
  CONFIGS,
  genererRound1,
  genererRoundSuivant,
  calculerGains,
  getRoundLabel,
  getTypeMatch,
  shuffle
};