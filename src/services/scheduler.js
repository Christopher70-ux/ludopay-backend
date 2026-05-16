
const supabase = require('../config/db');

// ── Créer un Flash Tournament automatiquement ─────────
async function creerFlashTournoi() {
  try {
    // Vérifier si un flash est déjà ouvert
    const { data: existing } = await supabase
      .from('tournaments')
      .select('id')
      .eq('type', 'flash')
      .eq('statut', 'ouvert')
      .maybeSingle();

    if (existing) return; // Un flash est déjà en attente

    // Calculer la prochaine heure
    const now    = new Date();
    const debut  = new Date(now);
    debut.setMinutes(0, 0, 0);
    debut.setHours(debut.getHours() + 1);

    const mise        = 500; // Mise par défaut admin peut changer
    const nbJoueurs   = 4;
    const commission  = 0.15;
    const brut        = mise * nbJoueurs;
    const net         = Math.round(brut * (1 - commission));

    await supabase.from('tournaments').insert([{
      nom:              `⚡ Flash ${debut.getHours()}h00`,
      type:             'flash',
      statut:           'ouvert',
      mise_entree:      mise,
      commission:       commission,
      max_joueurs:      nbJoueurs,
      joueurs_inscrits: 0,
      cagnotte_brute:   brut,
      cagnotte_nette:   net,
      gains_1er:        net,  // Le gagnant remporte tout
      gains_2eme:       0,
      repartition_1er:  1.0,
      repartition_2eme: 0.0,
      round_actuel:     0,
      nb_rounds:        2,
      debut_at:         debut.toISOString()
    }]);

    console.log(`⚡ Flash Tournament créé pour ${debut.getHours()}h00`);

  } catch (err) {
    console.error('Erreur création flash:', err.message);
  }
}

// ── Démarrer les tournois dont l'heure est venue ──────
async function verifierEtDemarrer() {
  try {
    const now = new Date().toISOString();

    const { data: aLancer } = await supabase
      .from('tournaments')
      .select('*')
      .eq('statut', 'ouvert')
      .lte('debut_at', now);

    for (const tournoi of (aLancer || [])) {
      if (tournoi.joueurs_inscrits >= 2) {
        // Assez de joueurs → démarrer
        const { demarrerTournoi } = require('../routes/tournaments');
        // Note: on appelle directement la fonction interne
        console.log(`⏰ Heure de lancement : ${tournoi.nom}`);
      } else {
        // Pas assez de joueurs → annuler et rembourser
        await annulerTournoi(tournoi.id);
      }
    }
  } catch (err) {
    console.error('Erreur vérification démarrage:', err.message);
  }
}

// ── Annuler un tournoi et rembourser ─────────────────
async function annulerTournoi(tournamentId) {
  const { data: joueurs } = await supabase
    .from('tournament_players')
    .select('user_id')
    .eq('tournament_id', tournamentId);

  // Rembourser chaque joueur
  const { data: tournoi } = await supabase
    .from('tournaments')
    .select('mise_entree, nom')
    .eq('id', tournamentId)
    .maybeSingle();

  for (const j of (joueurs || [])) {
    const { data: user } = await supabase
      .from('users').select('balance').eq('id', j.user_id).maybeSingle();
    await supabase.from('users')
      .update({ balance: (user?.balance || 0) + tournoi.mise_entree })
      .eq('id', j.user_id);
    await supabase.from('transactions').insert([{
      user_id: j.user_id, type: 'remboursement',
      amount: tournoi.mise_entree, net_amount: tournoi.mise_entree,
      status: 'success',
      reference: `CANCEL-${tournamentId.slice(0, 8)}`
    }]);
  }

  await supabase
    .from('tournaments')
    .update({ statut: 'annule' })
    .eq('id', tournamentId);

  console.log(`❌ Tournoi ${tournoi?.nom} annulé — joueurs remboursés`);
}

// ── Démarrer le scheduler ─────────────────────────────
function startScheduler() {
  console.log('⏰ Scheduler démarré');

  // Créer un flash toutes les heures
  creerFlashTournoi();
  setInterval(creerFlashTournoi, 60 * 60 * 1000);

  // Vérifier les tournois à lancer toutes les minutes
  setInterval(verifierEtDemarrer, 60 * 1000);
}

module.exports = { startScheduler, annulerTournoi };