
// ══════════════════════════════════════════════════════
// FICHIER 3 : src/socket/gameSocket.js
// Actions en jeu : dé, déplacement, cartes, victoire
// ══════════════════════════════════════════════════════

// src/socket/gameSocket.js
const supabase = require('../config/db');
const {
  creerEtatPartie, deplacerPion,
  appliquerCarte,  tourSuivant,
  peutBouger,
} = require('../services/gameLogic');

// Convertit le dictionnaire pieces du backend en tableau frontend
function piecesToArray(pieces) {
  const arr = [];
  Object.entries(pieces).forEach(([couleur, pions]) => {
    pions.forEach(p => {
      arr.push({ id: `${couleur}_${p.id}`, player: couleur, relPos: p.enBase ? -1 : p.etape });
    });
  });
  return arr;
}

// États des parties actives en mémoire
const etatsParties = {};

module.exports = (io, salles) => {

  io.on('connection', (socket) => {

    // ════════════════════════════════════════
    // INITIALISER L'ÉTAT D'UNE PARTIE
    // ════════════════════════════════════════
    socket.on('init_partie', ({ salleId }) => {
      const salle = salles[salleId];
      if (!salle) return socket.emit('erreur', { message: 'Salle introuvable.' });

      if (!etatsParties[salleId]) {
        etatsParties[salleId] = creerEtatPartie(
          salle.joueurs.map(j => ({
            userId:   j.userId,
            username: j.username,
            avatar:   j.avatar,
            couleur:  j.couleur,
            cartes:   j.cartes || []
          })),
          salle.mise
        );
      }

      const etat = etatsParties[salleId];
      socket.emit('etat_partie', {
        pions:      piecesToArray(etat.pieces),
        tourActuel: etat.joueurs[etat.tourActuel].userId,
        joueurs:    etat.joueurs.map(j => ({
          id: j.userId, username: j.username, avatar: j.avatar, couleur: j.couleur
        })),
      });
    });

    // ════════════════════════════════════════
    // LANCER LE DÉ
    // ════════════════════════════════════════
    socket.on('lancer_des', ({ salleId }) => {
      const etat = etatsParties[salleId];
      if (!etat) return socket.emit('erreur', { message: 'Partie introuvable.' });

      // Vérifier que c'est bien le tour de ce joueur
      const joueurActuel = etat.joueurs[etat.tourActuel];
      if (joueurActuel.userId !== socket.userId)
        return socket.emit('erreur', { message: "Ce n'est pas ton tour." });

      // Lancer le dé côté serveur (anti-triche)
      const valeur = Math.ceil(Math.random() * 6);
      const couleurJoueur = joueurActuel.couleur;
      const pionsJouables = etat.pieces[couleurJoueur]
        .filter(p => peutBouger(p, valeur))
        .map(p => `${couleurJoueur}_${p.id}`);
      const hasMoves = pionsJouables.length > 0;

      // Diffuser le résultat à tous les joueurs de la salle
      io.to(salleId).emit('des_lances', {
        userId:        socket.userId,
        username:      socket.username,
        couleur:       couleurJoueur,
        valeur,
        pionsJouables,
        hasMoves,
        message:       hasMoves
          ? `${socket.username} a fait ${valeur}`
          : `${socket.username} a fait ${valeur} — aucun mouvement possible`
      });

      // Stocker le dé pour validation du mouvement
      etat._dernierDe = valeur;
      etat._deJoue    = true;

      // Si aucun mouvement possible → passer automatiquement
      if (!hasMoves) {
        setTimeout(() => {
          const nouvelEtat  = tourSuivant(etat);
          etatsParties[salleId] = nouvelEtat;
          const prochain    = nouvelEtat.joueurs[nouvelEtat.tourActuel];
          io.to(salleId).emit('tour_suivant', {
            tourActuel: prochain.userId,
            couleur:    prochain.couleur,
            username:   prochain.username,
            tourNum:    nouvelEtat.tourNum,
            message:    `Aucun mouvement — tour de ${prochain.username}`
          });
        }, 2000);
      }

      console.log(`🎲 ${socket.username} fait ${valeur} dans ${salleId}`);
    });

    // ════════════════════════════════════════
    // DÉPLACER UN PION
    // ════════════════════════════════════════
    socket.on('deplacer_pion', ({ salleId, pieceId }) => {
      const etat = etatsParties[salleId];
      if (!etat) return socket.emit('erreur', { message: 'Partie introuvable.' });

      const joueurActuel = etat.joueurs[etat.tourActuel];
      if (joueurActuel.userId !== socket.userId)
        return socket.emit('erreur', { message: "Ce n'est pas ton tour." });

      if (!etat._deJoue)
        return socket.emit('erreur', { message: 'Lance le dé d\'abord.' });

      const des    = etat._dernierDe;
      const couleur = joueurActuel.couleur;

      // Appliquer le mouvement (vérifié côté serveur)
      const { etat: nouvelEtat, logs, valide } = deplacerPion(etat, couleur, pieceId, des);

      if (!valide) {
        return socket.emit('erreur', { message: 'Mouvement invalide.' });
      }

      etatsParties[salleId] = nouvelEtat;
      etat._deJoue = false;

      // Diffuser le mouvement à tous
      io.to(salleId).emit('pion_deplace', {
        couleur,
        pieceId,
        pions:  piecesToArray(nouvelEtat.pieces),
        logs,
        valeur: des
      });

      // ── Vérifier victoire ──
      if (nouvelEtat.statut === 'terminée') {
        gererVictoire(io, salleId, nouvelEtat);
        return;
      }

      // ── Si dé = 6 → rejouer ──
      if (des === 6) {
        etat._deJoue = false;
        io.to(salleId).emit('rejouer', {
          message: `${socket.username} a fait 6 — rejoue !`,
          couleur
        });
        return;
      }

      // ── Passer au tour suivant ──
      const etatMaj = tourSuivant(nouvelEtat);
      etatsParties[salleId] = etatMaj;
      const prochainJoueur  = etatMaj.joueurs[etatMaj.tourActuel];

      io.to(salleId).emit('tour_suivant', {
        tourActuel: prochainJoueur.userId,
        couleur:    prochainJoueur.couleur,
        username:   prochainJoueur.username,
        tourNum:    etatMaj.tourNum,
        message:    `Tour de ${prochainJoueur.username}`
      });

      console.log(`♟️  ${socket.username} déplace pion ${pieceId} de ${des} dans ${salleId}`);
    });

    // ════════════════════════════════════════
    // UTILISER UNE CARTE SPÉCIALE
    // ════════════════════════════════════════
    socket.on('utiliser_carte', async ({ salleId, typeCarte }) => {
      const etat = etatsParties[salleId];
      if (!etat) return socket.emit('erreur', { message: 'Partie introuvable.' });

      const joueurActuel = etat.joueurs[etat.tourActuel];
      if (joueurActuel.userId !== socket.userId)
        return socket.emit('erreur', { message: "Ce n'est pas ton tour." });

      if (etat.cartesUtiliseesTour)
        return socket.emit('erreur', { message: '1 seule carte par tour.' });

      // Vérifier que le joueur possède la carte
      const { data: carteJoueur } = await supabase
        .from('user_cards')
        .select('id, quantity')
        .eq('user_id', socket.userId)
        .eq('card_type', typeCarte)
        .single();

      if (!carteJoueur || carteJoueur.quantity <= 0)
        return socket.emit('erreur', { message: 'Tu ne possèdes pas cette carte.' });

      // Appliquer la carte
      const { etat: nouvelEtat, logs } = appliquerCarte(
        etat, joueurActuel.couleur, typeCarte
      );
      etatsParties[salleId] = nouvelEtat;

      // Décrémenter la carte en base
      await supabase
        .from('user_cards')
        .update({ quantity: carteJoueur.quantity - 1 })
        .eq('id', carteJoueur.id);

      // Enregistrer l'achat/utilisation
      await supabase.from('transactions').insert([{
        user_id:    socket.userId,
        type:       'achat',
        amount:     0,
        net_amount: 0,
        status:     'success',
        reference:  `CARTE-${typeCarte}-${Date.now()}`
      }]);

      // Diffuser à tous
      io.to(salleId).emit('carte_utilisee', {
        userId:   socket.userId,
        username: socket.username,
        couleur:  joueurActuel.couleur,
        carte:    typeCarte,
        etat:     nouvelEtat.pieces,
        logs
      });

      console.log(`🃏 ${socket.username} utilise carte ${typeCarte} dans ${salleId}`);
    });

    // ════════════════════════════════════════
    // CHAT EN JEU
    // ════════════════════════════════════════
    socket.on('message_chat', ({ salleId, message }) => {
      if (!message || message.trim().length === 0) return;
      if (message.length > 200) return;

      io.to(salleId).emit('nouveau_message', {
        userId:    socket.userId,
        username:  socket.username,
        message:   message.trim(),
        time:      new Date().toLocaleTimeString('fr-FR', {
          hour: '2-digit', minute: '2-digit'
        })
      });
    });

    // ════════════════════════════════════════
    // ABANDONNER LA PARTIE
    // ════════════════════════════════════════
    socket.on('abandonner', ({ salleId }) => {
      const etat = salles?.[salleId];
      io.to(salleId).emit('joueur_abandonne', {
        username: socket.username,
        message:  `${socket.username} a abandonné la partie.`
      });
      console.log(`🚪 ${socket.username} abandonne ${salleId}`);
    });
  });

  // ── Gérer la victoire ─────────────────────────────
  async function gererVictoire(io, salleId, etat) {
    const gagnant = etat.joueurs.find(j => j.couleur === etat.gagnant);
    if (!gagnant) return;

    // Créditer le gagnant
    const { data: user } = await supabase
      .from('users')
      .select('balance, wins')
      .eq('id', gagnant.userId)
      .single();

    await supabase
      .from('users')
      .update({
        balance: (user?.balance || 0) + etat.cagnotteNette,
        wins:    (user?.wins    || 0) + 1
      })
      .eq('id', gagnant.userId);

    // Incrémenter les défaites des perdants
    for (const joueur of etat.joueurs) {
      if (joueur.userId === gagnant.userId) continue;
      const { data: perdant } = await supabase
        .from('users').select('losses').eq('id', joueur.userId).single();
      await supabase
        .from('users')
        .update({ losses: (perdant?.losses || 0) + 1 })
        .eq('id', joueur.userId);
    }

    // Enregistrer le gain
    await supabase.from('transactions').insert([{
      user_id:    gagnant.userId,
      type:       'gain',
      amount:     etat.cagnotteNette,
      commission: etat.cagnotteBrute - etat.cagnotteNette,
      net_amount: etat.cagnotteNette,
      status:     'success',
      reference:  `WIN-${salleId}-${Date.now()}`
    }]);

    // Mettre à jour la partie en base
    await supabase
      .from('games')
      .update({ status: 'finished', winner_id: gagnant.userId, finished_at: new Date() })
      .eq('id', salles[salleId]?.gameId);

    // Notifier la victoire
    io.to(salleId).emit('partie_terminee', {
      gagnant: {
        userId:   gagnant.userId,
        username: gagnant.username,
        avatar:   gagnant.avatar,
        couleur:  gagnant.couleur
      },
      gains: {
        brut:       etat.cagnotteNette,
        commission: etat.cagnotteNette - etat.cagnotteNette,
        net:        etat.cagnotteNette
      },
      message: `🏆 ${gagnant.username} remporte ${etat.cagnotteNette} jetons !`
    });

    // Nettoyer la mémoire
    delete etatsParties[salleId];
    delete salles[salleId];

    console.log(`🏆 Victoire de ${gagnant.username} dans ${salleId}`);
  }
};
