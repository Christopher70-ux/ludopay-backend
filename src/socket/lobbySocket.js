// ══════════════════════════════════════════════════════
// FICHIER 2 : src/socket/lobbySocket.js
// Gestion des salles : créer, rejoindre, quitter
// ══════════════════════════════════════════════════════


// src/socket/lobbySocket.js
const supabase = require('../config/db');
const jwt      = require('jsonwebtoken');
const { COMMISSION, determinerMode } = require('../services/gameLogic');

const salles = {};

function genererCode() {
  return Math.random().toString(36).substr(2, 6).toUpperCase();
}

function couleursPourMode(nbMax, estEquipe) {
  const map = {
    2: ['red', 'blue'],
    3: ['red', 'green', 'blue'],
    4: ['red', 'green', 'yellow', 'blue']
  };
  return map[nbMax] || map[4];
}

function attribuerCouleur(joueurs, nbMax, estEquipe) {
  const dispo = couleursPourMode(nbMax, estEquipe);
  const prises = joueurs.map(j => j.couleur);
  return dispo.find(c => !prises.includes(c));
}

module.exports = (io) => {

io.use((socket, next) => {
  const token = socket.handshake.auth?.token;
  if (!token) return next(new Error('Token manquant'));
  try {
    // Essayer d'abord le token joueur
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    socket.userId   = decoded.id;
    socket.username = decoded.username;
    socket.isAdmin  = false;
    next();
  } catch {
    try {
      // Sinon essayer le token admin
      const decoded = jwt.verify(token, process.env.JWT_ADMIN_SECRET);
      socket.userId   = decoded.id;
      socket.username = decoded.username || 'Admin';
      socket.isAdmin  = true;
      next();
    } catch {
      next(new Error('Token invalide'));
    }
  }
});

  io.on('connection', (socket) => {
    console.log(`✅ ${socket.username} connecté`);

    // ════════════════════════════════════════
    // CRÉER UNE SALLE
    // Paramètres : mise, nbMax (2/3/4),
    //              estPrivee, estEquipe, avatar
    // ════════════════════════════════════════
    socket.on('creer_salle', async ({ mise, nbMax, estPrivee, estEquipe, avatar }) => {
      try {
        // Validations
        if (![2, 3, 4].includes(nbMax))
          return socket.emit('erreur', { message: 'Nombre de joueurs invalide (2, 3 ou 4).' });
        if (estEquipe && nbMax !== 4)
          return socket.emit('erreur', { message: 'Le mode équipe nécessite 4 joueurs.' });
        if (!mise || mise < 100)
          return socket.emit('erreur', { message: 'Mise minimum : 100 jetons.' });

        // Vérifier le solde
        const { data: user } = await supabase
          .from('users').select('balance').eq('id', socket.userId).single();
        if (!user || user.balance < mise)
          return socket.emit('erreur', { message: 'Solde insuffisant.' });

        const salleId = `salle-${Date.now()}`;
        const couleur = couleursPourMode(nbMax, estEquipe)[0]; // rouge = créateur
        const code    = estPrivee ? genererCode() : null;
        const mode    = determinerMode(nbMax, estEquipe);
        const comm    = COMMISSION[mode];

        salles[salleId] = {
          id: salleId,
          mode,
          nbMax,
          estPrivee,
          estEquipe,
          mise,
          commission: comm,
          code,
          joueurs: [{
            socketId: socket.id,
            userId:   socket.userId,
            username: socket.username,
            avatar:   avatar || '🦁',
            couleur,
            pret:     false
          }],
          statut:        'attente',
          creePar:       socket.userId,
          gameId:        null
        };

        socket.join(salleId);
        socket.salleId = salleId;

        socket.emit('salle_creee', {
          salleId, code, couleur, mode,
          nbMax, mise, commission: comm,
          cagnotteBrute: mise * nbMax,
          cagnotteNette: Math.round(mise * nbMax * (1 - comm)),
          joueurs: [{
            id:       socket.userId,
            username: socket.username,
            avatar:   avatar || '🦁',
            couleur,
          }],
          message: estPrivee
            ? `Salle privée créée ! Code : ${code}`
            : `Salle publique créée ! En attente de joueurs...`
        });

        if (!estPrivee) {
          io.emit('lobby_update', {
            action: 'ajout',
            salle:  { id: salleId, mode, mise, joueurs: 1, max: nbMax }
          });
        }

        console.log(`🏠 Salle ${salleId} créée par ${socket.username} — Mode: ${mode}`);

      } catch (err) {
        console.error('Erreur creer_salle:', err);
        socket.emit('erreur', { message: 'Erreur lors de la création.' });
      }
    });

    // ════════════════════════════════════════
    // REJOINDRE UNE SALLE
    // Accepte : salleId direct, code privé,
    //           ou auto-join public par mode/mise
    // ════════════════════════════════════════
    socket.on('rejoindre_salle', async ({ salleId, code, mode, mise, avatar }) => {
      try {
        // Résolution de la salle
        let id = salleId;
        if (!id && code) {
          const entry = Object.entries(salles).find(([, s]) =>
            s.code === code.toUpperCase() && s.statut === 'attente'
          );
          if (entry) id = entry[0];
        } else if (!id) {
          const entry = Object.entries(salles).find(([, s]) =>
            !s.estPrivee && s.statut === 'attente' &&
            s.mode === mode && s.mise === mise && s.joueurs.length < s.nbMax
          );
          if (entry) id = entry[0];
        }
        salleId = id;

        const salle = salles[salleId];
        if (!salle)
          return socket.emit('erreur', { message: 'Salle introuvable.' });
        if (salle.statut !== 'attente')
          return socket.emit('erreur', { message: 'La partie a déjà commencé.' });
        if (salle.joueurs.length >= salle.nbMax)
          return socket.emit('erreur', { message: `Salle complète (${salle.nbMax}/${salle.nbMax}).` });
        if (salle.estPrivee && salle.code !== code?.toUpperCase())
          return socket.emit('erreur', { message: 'Code invalide.' });
        if (salle.joueurs.find(j => j.userId === socket.userId))
          return socket.emit('erreur', { message: 'Tu es déjà dans cette salle.' });

        // Vérifier le solde
        const { data: user } = await supabase
          .from('users').select('balance').eq('id', socket.userId).single();
        if (!user || user.balance < salle.mise)
          return socket.emit('erreur', { message: `Solde insuffisant. Mise : ${salle.mise} jetons.` });

        const couleur = attribuerCouleur(salle.joueurs, salle.nbMax, salle.estEquipe);
        salle.joueurs.push({
          socketId: socket.id,
          userId:   socket.userId,
          username: socket.username,
          avatar:   avatar || '🦁',
          couleur,
          pret:     false
        });

        socket.join(salleId);
        socket.salleId = salleId;

        io.to(salleId).emit('joueur_rejoint', {
          joueurs: salle.joueurs.map(j => ({
            id:       j.userId,
            username: j.username,
            avatar:   j.avatar,
            couleur:  j.couleur,
          })),
          nouveau: socket.username,
          couleur,
          total:   salle.joueurs.length,
          max:     salle.nbMax
        });

        socket.emit('salle_rejointe', {
          salleId, couleur,
          mise:    salle.mise,
          mode:    salle.mode,
          nbMax:   salle.nbMax
        });

        if (!salle.estPrivee) {
          io.emit('lobby_update', {
            action: 'update',
            salle:  { id: salleId, mode: salle.mode, mise: salle.mise, joueurs: salle.joueurs.length, max: salle.nbMax }
          });
        }

        // Démarrage automatique si salle pleine
        if (salle.joueurs.length === salle.nbMax) {
          setTimeout(() => demarrerPartie(io, salleId), 2000);
        }

        console.log(`➕ ${socket.username} rejoint ${salleId} (${salle.joueurs.length}/${salle.nbMax})`);

      } catch (err) {
        console.error('Erreur rejoindre_salle:', err);
        socket.emit('erreur', { message: 'Erreur de connexion à la salle.' });
      }
    });

    // ════════════════════════════════════════
    // LANCEMENT MANUEL PAR LE CRÉATEUR
    // (si la salle n'est pas encore pleine)
    // ════════════════════════════════════════
    socket.on('lancer_manuellement', ({ salleId }) => {
      const salle = salles[salleId];
      if (!salle)
        return socket.emit('erreur', { message: 'Salle introuvable.' });
      if (salle.creePar !== socket.userId)
        return socket.emit('erreur', { message: 'Seul le créateur peut lancer la partie.' });
      if (salle.joueurs.length < 2)
        return socket.emit('erreur', { message: 'Il faut au moins 2 joueurs pour démarrer.' });
      if (salle.statut !== 'attente')
        return socket.emit('erreur', { message: 'La partie a déjà commencé.' });

      // Ajuster le nbMax au nombre réel de joueurs
      salle.nbMax = salle.joueurs.length;
      demarrerPartie(io, salleId);
    });

    // ════════════════════════════════════════
    // REJOINDRE LA ROOM SOCKET (sans logique de jeu)
    // Utilisé par l'hôte après navigation vers l'écran de jeu
    // ════════════════════════════════════════
    socket.on('rejoindre_room', ({ salleId }) => {
      const salle = salles[salleId];
      if (!salle) return;
      const estJoueur = salle.joueurs.some(j => j.userId === socket.userId);
      if (!estJoueur) return;
      socket.join(salleId);
      socket.salleId = salleId;
      console.log(`🔄 ${socket.username} a rejoint la room ${salleId}`);
    });

    // ════════════════════════════════════════
    // LISTE DES SALLES PUBLIQUES
    // ════════════════════════════════════════
    socket.on('get_salles', ({ mode } = {}) => {
      let sallesPubliques = Object.values(salles)
        .filter(s => !s.estPrivee && s.statut === 'attente');
      if (mode) sallesPubliques = sallesPubliques.filter(s => s.mode === mode);

      socket.emit('liste_salles', {
        salles: sallesPubliques.map(s => ({
          id:      s.id,
          mode:    s.mode,
          mise:    s.mise,
          joueurs: s.joueurs.length,
          max:     s.nbMax
        }))
      });
    });

    // ════════════════════════════════════════
    // QUITTER LA SALLE
    // ════════════════════════════════════════
    socket.on('quitter_salle', () => quitterSalle(socket, io));
    socket.on('disconnect',    () => {
      console.log(`❌ ${socket.username} déconnecté`);
      quitterSalle(socket, io);
    });
  });

  function quitterSalle(socket, io) {
    const salleId = socket.salleId;
    if (!salleId || !salles[salleId]) return;
    const salle = salles[salleId];
    salle.joueurs = salle.joueurs.filter(j => j.socketId !== socket.id);
    socket.leave(salleId);
    if (salle.joueurs.length === 0) {
      delete salles[salleId];
      io.emit('lobby_update', { action: 'suppression', salleId });
    } else {
      io.to(salleId).emit('joueur_quitte', {
        username: socket.username,
        joueurs:  salle.joueurs.length
      });
    }
  }

  // ── Démarrer la partie ────────────────────────────
  async function demarrerPartie(io, salleId) {
    const salle = salles[salleId];
    if (!salle || salle.statut !== 'attente') return;
    salle.statut = 'en_cours';

    // Débiter les mises
    for (const joueur of salle.joueurs) {
      const { data: u } = await supabase
        .from('users').select('balance').eq('id', joueur.userId).single();
      await supabase
        .from('users')
        .update({ balance: (u?.balance || 0) - salle.mise })
        .eq('id', joueur.userId);
      await supabase.from('transactions').insert([{
        user_id: joueur.userId, type: 'mise',
        amount: salle.mise, net_amount: salle.mise,
        status: 'success',
        reference: `MISE-${salleId}-${joueur.userId.slice(0, 8)}`
      }]);
    }

    // Créer la partie en base
    const nbJoueurs     = salle.joueurs.length;
    const cagnotteBrute = salle.mise * nbJoueurs;
    const cagnotteNette = Math.round(cagnotteBrute * (1 - salle.commission));

    const { data: partie } = await supabase.from('games').insert([{
      type:            salle.mode,
      status:          'active',
      bet_amount:      salle.mise,
      pot_gross:       cagnotteBrute,
      pot_net:         cagnotteNette,
      commission_rate: salle.commission,
      is_private:      salle.estPrivee,
      room_code:       salle.code
    }]).select().single();

    salle.gameId = partie?.id;

    io.to(salleId).emit('partie_demarree', {
      salleId,
      gameId:   salle.gameId,
      mode:     salle.mode,
      estEquipe: salle.estEquipe,
      joueurs:  salle.joueurs.map(j => ({
        id:       j.userId,
        username: j.username,
        avatar:   j.avatar,
        couleur:  j.couleur,
      })),
      equipes: salle.estEquipe ? {
        A: salle.joueurs.filter(j => ['red','yellow'].includes(j.couleur)).map(j => j.username),
        B: salle.joueurs.filter(j => ['green','blue'].includes(j.couleur)).map(j => j.username)
      } : null,
      cagnotte:   { brute: cagnotteBrute, nette: cagnotteNette },
      commission: `${salle.commission * 100}%`,
      tourActuel: salle.joueurs[0].userId,
      message:    `La partie ${salle.mode} commence ! À ${salle.joueurs[0].username} de jouer.`
    });

    console.log(`🎮 Partie ${salle.mode} démarrée: ${salleId} (${nbJoueurs} joueurs)`);
  }

  return salles;
};