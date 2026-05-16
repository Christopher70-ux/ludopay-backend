// ══════════════════════════════════════════════════════
// FICHIER 1 : src/services/gameLogic.js
// Toutes les règles du Ludo vérifiées côté SERVEUR
// ══════════════════════════════════════════════════════


// ── Couleurs par nombre de joueurs ───────────────────
const COULEURS_PAR_MODE = {
  2: ['red', 'blue'],              // 1v1 : face à face
  3: ['red', 'green', 'blue'],     // 1v1v1
  4: ['red', 'green', 'yellow', 'blue'] // Classique / 2v2
};

// ── Équipes pour le mode 2v2 ─────────────────────────
const EQUIPES_2V2 = {
  A: ['red', 'yellow'],   // Équipe A
  B: ['green', 'blue']    // Équipe B
};

// ── Commission selon le mode ─────────────────────────
const COMMISSION = {
  '1v1':        0.05,  // 5%
  '1v1v1':      0.10,  // 10%
  'classique':  0.10,  // 10%
  '2v2':        0.10,  // 10%
  'tournoi':    0.15   // 15%
};

// ── Départ sur le chemin global ──────────────────────
const START_IDX = { red: 0, green: 13, blue: 26, yellow: 39 };

// ── Cases sûres ──────────────────────────────────────
const CASES_SURES = new Set([0, 8, 13, 21, 26, 34, 39, 47]);

// ── Longueur couloir coloré ──────────────────────────
const HOME_RUN = 6;

// ── Déterminer le mode selon le nombre de joueurs ────
function determinerMode(nbJoueurs, estEquipe = false) {
  if (nbJoueurs === 2) return '1v1';
  if (nbJoueurs === 3) return '1v1v1';
  if (nbJoueurs === 4 && estEquipe) return '2v2';
  return 'classique';
}

// ── Créer l'état initial d'une partie ────────────────
function creerEtatPartie(joueurs, mise, estEquipe = false) {
  const nbJoueurs  = joueurs.length;
  const mode       = determinerMode(nbJoueurs, estEquipe);
  const commission = COMMISSION[mode];
  const cagnotteBrute = mise * nbJoueurs;
  const cagnotteNette = Math.round(cagnotteBrute * (1 - commission));

  // Attribuer les couleurs selon le mode
  const couleurs = COULEURS_PAR_MODE[nbJoueurs];
  const joueursAvecCouleur = joueurs.map((j, i) => ({
    ...j,
    couleur: couleurs[i]
  }));

  // Créer les pions (seulement pour les couleurs actives)
  const pieces = {};
  couleurs.forEach(couleur => {
    pieces[couleur] = [0, 1, 2, 3].map(i => ({
      id:      i,
      couleur,
      enBase:  true,
      etape:   -1,   // -1=base, 0..51=chemin, 52..57=couloir, 58=arrivée
      protege: false,
      gele:    false
    }));
  });

  // Équipes pour le mode 2v2
  let equipes = null;
  if (mode === '2v2') {
    equipes = {
      A: { couleurs: ['red', 'yellow'],  gagnante: false },
      B: { couleurs: ['green', 'blue'],  gagnante: false }
    };
  }

  return {
    joueurs:   joueursAvecCouleur,
    pieces,
    mode,
    estEquipe,
    equipes,
    nbJoueurs,
    couleurs,
    tourActuel:  0,
    tourNum:     1,
    statut:      'en_cours',
    gagnant:     null,  // couleur ou équipe
    mise,
    commission,
    cagnotteBrute,
    cagnotteNette,
    cartesUtiliseesTour: false,
    deJoue:      false,
    dernierDe:   0,
    historique:  []
  };
}

// ── Vérifier si un pion peut bouger ──────────────────
function peutBouger(piece, des) {
  if (piece.gele)   return false;
  if (piece.enBase) return des === 6;
  if (piece.etape >= 52) return (piece.etape - 52 + des) <= HOME_RUN - 1;
  return (piece.etape + des) <= 57;
}

// ── Vérifier si un joueur a des mouvements possibles ─
function aMouvementsPossibles(etat, couleur, des) {
  return etat.pieces[couleur].some(p => peutBouger(p, des));
}

// ── Obtenir l'équipe d'une couleur (mode 2v2) ────────
function getEquipe(couleur) {
  if (EQUIPES_2V2.A.includes(couleur)) return 'A';
  if (EQUIPES_2V2.B.includes(couleur)) return 'B';
  return null;
}

// ── Sont-ils équipiers ? ─────────────────────────────
function sontEquipiers(couleur1, couleur2) {
  return getEquipe(couleur1) === getEquipe(couleur2);
}

// ── Déplacer un pion ─────────────────────────────────
function deplacerPion(etat, couleur, pieceId, des) {
  const piece = etat.pieces[couleur][pieceId];
  const logs  = [];

  if (!peutBouger(piece, des)) {
    return { etat, logs: ['Mouvement impossible'], valide: false };
  }

  const etaitEnBase = piece.enBase;

  // Sortir de la base avec un 6
  if (piece.enBase && des === 6) {
    piece.enBase = false;
    piece.etape  = 0;
    logs.push(`${couleur} pion ${pieceId + 1} sort de la base !`);

  } else if (!piece.enBase) {
    piece.etape += des;

    // Entrée dans le couloir coloré (étapes 52..57)
    if (piece.etape > 51) {
      piece.etape = 52 + (piece.etape - 52);
    }

    // Arrivée
    if (piece.etape >= 58) {
      piece.etape = 58;
      logs.push(`${couleur} pion ${pieceId + 1} est ARRIVÉ ! 🏠`);

      // ── Vérifier victoire selon le mode ──
      const victoire = verifierVictoire(etat, couleur);
      if (victoire) {
        etat.statut  = 'terminée';
        etat.gagnant = victoire;
        logs.push(`VICTOIRE de ${victoire} ! 🏆`);
      }
    }
  }

  // Retirer la protection après mouvement
  if (!etaitEnBase) piece.protege = false;

  // ── Captures (chemin global 0..51) ──
  if (!piece.enBase && piece.etape >= 0 && piece.etape < 52) {
    const gi = (START_IDX[couleur] + piece.etape) % 52;

    if (!CASES_SURES.has(gi)) {
      etat.couleurs.forEach(autreCol => {
        if (autreCol === couleur) return;
        // En mode 2v2 : pas de capture entre équipiers
        if (etat.mode === '2v2' && sontEquipiers(couleur, autreCol)) return;

        etat.pieces[autreCol].forEach(ap => {
          if (ap.enBase || ap.etape < 0 || ap.etape >= 52) return;
          const ag = (START_IDX[autreCol] + ap.etape) % 52;
          if (ag === gi && !ap.protege) {
            ap.enBase = true;
            ap.etape  = -1;
            logs.push(`💥 ${couleur} capture le pion ${ap.id + 1} de ${autreCol} !`);
          }
        });
      });
    }
  }

  if (!etaitEnBase) piece.protege = false;

  etat.historique.push({
    tour:    etat.tourNum,
    couleur, pieceId, des,
    action:  logs.join(' | '),
    time:    new Date().toISOString()
  });

  return { etat, logs, valide: true };
}

// ── Vérifier la victoire selon le mode ───────────────
function verifierVictoire(etat, couleurQuiVientDeJouer) {

  // Mode 1v1, 1v1v1, Classique : tous les 4 pions arrivés
  if (etat.mode !== '2v2') {
    const tousFinis = etat.pieces[couleurQuiVientDeJouer]
      .every(p => p.etape === 58);
    return tousFinis ? couleurQuiVientDeJouer : null;
  }

  // Mode 2v2 : UN des deux équipiers a ses 4 pions arrivés
  const equipe = getEquipe(couleurQuiVientDeJouer);
  if (!equipe) return null;

  const couleursEquipe = EQUIPES_2V2[equipe];
  const unEquipierFini = couleursEquipe.some(col =>
    etat.pieces[col] && etat.pieces[col].every(p => p.etape === 58)
  );

  return unEquipierFini ? `Équipe ${equipe}` : null;
}

// ── Appliquer une carte spéciale ─────────────────────
function appliquerCarte(etat, couleurJoueur, typeCarte) {
  const logs = [];

  switch (typeCarte) {

    case 'swap': {
      const miens = etat.pieces[couleurJoueur]
        .filter(p => !p.enBase && p.etape >= 0 && p.etape < 52);
      const adversaires = [];
      etat.couleurs.forEach(c => {
        if (c === couleurJoueur) return;
        // En 2v2 : pas de swap avec équipier
        if (etat.mode === '2v2' && sontEquipiers(couleurJoueur, c)) return;
        etat.pieces[c].forEach(p => {
          if (!p.enBase && p.etape >= 0 && p.etape < 52) adversaires.push(p);
        });
      });
      if (miens.length && adversaires.length) {
        const moi = miens[Math.floor(Math.random() * miens.length)];
        const adv = adversaires[Math.floor(Math.random() * adversaires.length)];
        const gMoi = (START_IDX[couleurJoueur] + moi.etape) % 52;
        const gAdv = (START_IDX[adv.couleur]   + adv.etape) % 52;
        moi.etape  = (gAdv - START_IDX[couleurJoueur] + 52) % 52;
        adv.etape  = (gMoi - START_IDX[adv.couleur]   + 52) % 52;
        logs.push(`🔄 Permutation : ${couleurJoueur} ↔ ${adv.couleur}`);
      } else {
        logs.push('Aucun pion disponible pour la permutation');
      }
      break;
    }

    case 'shield': {
      etat.pieces[couleurJoueur]
        .filter(p => !p.enBase)
        .forEach(p => { p.protege = true; });
      // En 2v2 : protéger aussi les pions de l'équipier
      if (etat.mode === '2v2') {
        const equipe  = getEquipe(couleurJoueur);
        const equipier = EQUIPES_2V2[equipe].find(c => c !== couleurJoueur);
        if (equipier && etat.pieces[equipier]) {
          etat.pieces[equipier]
            .filter(p => !p.enBase)
            .forEach(p => { p.protege = true; });
        }
      }
      logs.push(`🛡️ Protection activée pour ${couleurJoueur}`);
      break;
    }

    case 'revive': {
      const enBase = etat.pieces[couleurJoueur].find(p => p.enBase);
      if (enBase) {
        enBase.enBase = false;
        enBase.etape  = 0;
        logs.push(`✨ Résurrection : pion ${enBase.id + 1} sorti sans 6 !`);
      } else {
        logs.push('Aucun pion en base à ressusciter');
      }
      break;
    }

    case 'double': {
      // Géré au moment du lancer de dé dans gameSocket
      logs.push('🎲 Double Lancer activé — lance le dé !');
      break;
    }

    case 'freeze': {
      etat.couleurs.forEach(c => {
        if (c === couleurJoueur) return;
        // En 2v2 : ne pas geler son équipier
        if (etat.mode === '2v2' && sontEquipiers(couleurJoueur, c)) return;
        etat.pieces[c].forEach(p => { if (!p.enBase) p.gele = true; });
      });
      logs.push(`🧊 Tous les adversaires de ${couleurJoueur} sont gelés !`);
      break;
    }

    case 'return': {
      let meilleur = null, meilleureEtape = -1;
      etat.couleurs.forEach(c => {
        if (c === couleurJoueur) return;
        // En 2v2 : ne pas renvoyer son équipier
        if (etat.mode === '2v2' && sontEquipiers(couleurJoueur, c)) return;
        etat.pieces[c].forEach(p => {
          if (!p.enBase && p.etape > meilleureEtape) {
            meilleureEtape = p.etape;
            meilleur       = p;
          }
        });
      });
      if (meilleur) {
        meilleur.enBase = true;
        meilleur.etape  = -1;
        logs.push(`↩️ Pion de ${meilleur.couleur} renvoyé en base !`);
      } else {
        logs.push('Aucun pion adverse à renvoyer');
      }
      break;
    }

    default:
      logs.push('Carte inconnue');
  }

  etat.cartesUtiliseesTour = true;
  return { etat, logs };
}

// ── Passer au tour suivant ────────────────────────────
function tourSuivant(etat) {
  const prochainIdx     = (etat.tourActuel + 1) % etat.joueurs.length;
  const prochainCouleur = etat.joueurs[prochainIdx].couleur;
  // Dégeler les pions du prochain joueur
  etat.pieces[prochainCouleur].forEach(p => { p.gele = false; });
  etat.tourActuel          = prochainIdx;
  etat.tourNum            += 1;
  etat.cartesUtiliseesTour = false;
  etat.deJoue              = false;
  etat.dernierDe           = 0;
  return etat;
}

module.exports = {
  creerEtatPartie,
  deplacerPion,
  appliquerCarte,
  tourSuivant,
  peutBouger,
  aMouvementsPossibles,
  determinerMode,
  getEquipe,
  sontEquipiers,
  COULEURS_PAR_MODE,
  COMMISSION,
  EQUIPES_2V2
};