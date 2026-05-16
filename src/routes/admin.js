
// ══════════════════════════════════════════════════════
// FICHIER 2 : src/routes/admin.js
// Toutes les routes admin
// ══════════════════════════════════════════════════════

// src/routes/admin.js
const express   = require('express');
const bcrypt    = require('bcryptjs');
const jwt       = require('jsonwebtoken');
const supabase  = require('../config/db');
const adminAuth = require('../middlewares/adminAuth');
const router    = express.Router();

function success(res, data, code = 200) {
  return res.status(code).json({ success: true, ...data });
}
function fail(res, message, code = 400) {
  return res.status(code).json({ success: false, message });
}

function generateAdminToken(admin) {
  return jwt.sign(
    {
      id:       admin.id,
      username: admin.username,
      email:    admin.email,
      role:     admin.role,
      isAdmin:  true
    },
    process.env.JWT_ADMIN_SECRET,
    { expiresIn: '12h' }
  );
}

// ════════════════════════════════════════════════════
// POST /api/admin/setup — Créer le premier superadmin
// (Désactiver cette route après le premier lancement !)
// ════════════════════════════════════════════════════
router.post('/setup', async (req, res) => {
  try {
    // Vérifier qu'aucun admin n'existe encore
    const { data: existing } = await supabase
      .from('admins')
      .select('id')
      .limit(1);

    if (existing && existing.length > 0)
      return fail(res, 'Un administrateur existe déjà. Route désactivée.', 403);

    const { username, email, password } = req.body;

    if (!username || !email || !password)
      return fail(res, 'Username, email et mot de passe requis.');
    if (password.length < 12)
      return fail(res, 'Le mot de passe admin doit avoir au moins 12 caractères.');

    const password_hash = await bcrypt.hash(password, 14);

    const { data: admin, error } = await supabase
      .from('admins')
      .insert([{
        username,
        email:    email.toLowerCase(),
        password_hash,
        role:     'superadmin',
        is_active: true
      }])
      .select()
      .single();

    if (error) {
      console.error('Erreur création superadmin:', error);
      return fail(res, 'Erreur lors de la création.', 500);
    }

    const token = generateAdminToken(admin);

    return success(res, {
      message: '✅ Superadmin créé ! Conserve ce token en sécurité.',
      token,
      admin: {
        id:       admin.id,
        username: admin.username,
        email:    admin.email,
        role:     admin.role
      }
    }, 201);

  } catch (err) {
    console.error('Erreur setup admin:', err.message);
    return fail(res, 'Erreur serveur.', 500);
  }
});

// ════════════════════════════════════════════════════
// POST /api/admin/login — Connexion Admin
// ════════════════════════════════════════════════════
router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password)
      return fail(res, 'Email et mot de passe requis.');

    const { data: admin } = await supabase
      .from('admins')
      .select('*')
      .eq('email', email.toLowerCase())
      .maybeSingle();

    if (!admin)
      return fail(res, 'Identifiants incorrects.', 401);
    if (!admin.is_active)
      return fail(res, 'Compte admin désactivé.', 403);

    const valid = await bcrypt.compare(password, admin.password_hash);
    if (!valid)
      return fail(res, 'Identifiants incorrects.', 401);

    // Mettre à jour last_login
    await supabase
      .from('admins')
      .update({ last_login: new Date().toISOString() })
      .eq('id', admin.id);

    const token = generateAdminToken(admin);

    return success(res, {
      message: `Bon retour ${admin.username} !`,
      token,
      admin: {
        id:       admin.id,
        username: admin.username,
        email:    admin.email,
        role:     admin.role
      }
    });

  } catch (err) {
    console.error('Erreur login admin:', err.message);
    return fail(res, 'Erreur serveur.', 500);
  }
});

// ════════════════════════════════════════════════════
// GET /api/admin/stats — Statistiques globales
// ════════════════════════════════════════════════════
router.get('/stats', adminAuth, async (req, res) => {
  try {
    // Nombre total de joueurs
    const { count: totalJoueurs } = await supabase
      .from('users').select('*', { count: 'exact', head: true });

    // Joueurs actifs aujourd'hui
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const { count: actifsAujourdhui } = await supabase
      .from('users')
      .select('*', { count: 'exact', head: true })
      .gte('last_login', today.toISOString());

    // Parties en cours
    const { count: partiesEnCours } = await supabase
      .from('games')
      .select('*', { count: 'exact', head: true })
      .eq('status', 'active');

    // Tournois actifs
    const { count: tournoisActifs } = await supabase
      .from('tournaments')
      .select('*', { count: 'exact', head: true })
      .in('statut', ['ouvert', 'en_cours']);

    // Commissions du jour
    const { data: commissions } = await supabase
      .from('transactions')
      .select('commission')
      .gte('created_at', today.toISOString())
      .eq('status', 'success');

    const totalCommissions = (commissions || [])
      .reduce((s, t) => s + (t.commission || 0), 0);

    // Total dépôts du jour
    const { data: depots } = await supabase
      .from('transactions')
      .select('amount')
      .eq('type', 'depot')
      .eq('status', 'success')
      .gte('created_at', today.toISOString());

    const totalDepots = (depots || []).reduce((s, t) => s + t.amount, 0);

    // Retraits en attente
    const { count: retraitsEnAttente } = await supabase
      .from('transactions')
      .select('*', { count: 'exact', head: true })
      .eq('type', 'retrait')
      .eq('status', 'pending');

    return success(res, {
      stats: {
        joueurs: {
          total:          totalJoueurs || 0,
          actifs_aujd:    actifsAujourdhui || 0
        },
        parties: {
          en_cours:       partiesEnCours || 0
        },
        tournois: {
          actifs:         tournoisActifs || 0
        },
        finances: {
          commissions_jour: totalCommissions,
          depots_jour:      totalDepots,
          retraits_attente: retraitsEnAttente || 0
        }
      }
    });

  } catch (err) {
    console.error('Erreur stats admin:', err.message);
    return fail(res, 'Erreur serveur.', 500);
  }
});

// ════════════════════════════════════════════════════
// GET /api/admin/joueurs — Liste des joueurs
// ════════════════════════════════════════════════════
router.get('/joueurs', adminAuth, async (req, res) => {
  try {
    const page     = parseInt(req.query.page)  || 1;
    const limit    = parseInt(req.query.limit) || 20;
    const search   = req.query.search || '';
    const from     = (page - 1) * limit;
    const to       = from + limit - 1;

    let query = supabase
      .from('users')
      .select('id, username, email, avatar, balance, level, wins, losses, is_banned, created_at, last_login', { count: 'exact' })
      .order('created_at', { ascending: false })
      .range(from, to);

    if (search) {
      query = query.or(`username.ilike.%${search}%,email.ilike.%${search}%`);
    }

    const { data: joueurs, count, error } = await query;
    if (error) return fail(res, 'Erreur récupération joueurs.', 500);

    return success(res, {
      joueurs: joueurs || [],
      pagination: {
        page, limit,
        total:       count || 0,
        total_pages: Math.ceil((count || 0) / limit)
      }
    });

  } catch (err) {
    console.error('Erreur GET /admin/joueurs:', err.message);
    return fail(res, 'Erreur serveur.', 500);
  }
});

// ════════════════════════════════════════════════════
// GET /api/admin/joueurs/:id — Détails d'un joueur
// ════════════════════════════════════════════════════
router.get('/joueurs/:id', adminAuth, async (req, res) => {
  try {
    const { data: user } = await supabase
      .from('users')
      .select('*')
      .eq('id', req.params.id)
      .maybeSingle();

    if (!user) return fail(res, 'Joueur introuvable.', 404);

    // Historique transactions
    const { data: transactions } = await supabase
      .from('transactions')
      .select('*')
      .eq('user_id', req.params.id)
      .order('created_at', { ascending: false })
      .limit(10);

    // Cartes
    const { data: cartes } = await supabase
      .from('user_cards')
      .select('*')
      .eq('user_id', req.params.id);

    const total    = user.wins + user.losses;
    const win_rate = total > 0 ? Math.round((user.wins / total) * 100) : 0;

    return success(res, {
      joueur: { ...user, win_rate },
      transactions: transactions || [],
      cartes:        cartes || []
    });

  } catch (err) {
    console.error('Erreur GET /admin/joueurs/:id:', err.message);
    return fail(res, 'Erreur serveur.', 500);
  }
});

// ════════════════════════════════════════════════════
// POST /api/admin/joueurs/:id/bannir — Bannir
// ════════════════════════════════════════════════════
router.post('/joueurs/:id/bannir', adminAuth, async (req, res) => {
  try {
    const { raison } = req.body;

    await supabase
      .from('users')
      .update({ is_banned: true })
      .eq('id', req.params.id);

    console.log(`🔨 Admin ${req.admin.username} a banni le joueur ${req.params.id}. Raison: ${raison || 'Non précisée'}`);

    return success(res, { message: 'Joueur banni avec succès.' });

  } catch (err) {
    return fail(res, 'Erreur serveur.', 500);
  }
});

// ════════════════════════════════════════════════════
// POST /api/admin/joueurs/:id/debannir — Débannir
// ════════════════════════════════════════════════════
router.post('/joueurs/:id/debannir', adminAuth, async (req, res) => {
  try {
    await supabase
      .from('users')
      .update({ is_banned: false })
      .eq('id', req.params.id);

    return success(res, { message: 'Joueur débanni avec succès.' });

  } catch (err) {
    return fail(res, 'Erreur serveur.', 500);
  }
});

// ════════════════════════════════════════════════════
// POST /api/admin/joueurs/:id/crediter — Créditer
// ════════════════════════════════════════════════════
router.post('/joueurs/:id/crediter', adminAuth, async (req, res) => {
  try {
    const { montant, raison } = req.body;

    if (!montant || montant === 0)
      return fail(res, 'Montant requis.');

    const { data: user } = await supabase
      .from('users')
      .select('balance, username')
      .eq('id', req.params.id)
      .maybeSingle();

    if (!user) return fail(res, 'Joueur introuvable.', 404);

    const nouveauSolde = user.balance + montant;
    await supabase
      .from('users')
      .update({ balance: nouveauSolde })
      .eq('id', req.params.id);

    await supabase.from('transactions').insert([{
      user_id:    req.params.id,
      type:       montant > 0 ? 'credit_admin' : 'debit_admin',
      amount:     Math.abs(montant),
      net_amount: Math.abs(montant),
      status:     'success',
      reference:  `ADMIN-${req.admin.id.slice(0, 8)}-${Date.now()}`
    }]);

    console.log(`💰 Admin ${req.admin.username} a crédité ${montant} jetons à ${user.username}`);

    return success(res, {
      message: `${montant > 0 ? '+' : ''}${montant} jetons appliqués à ${user.username}`,
      nouveau_solde: nouveauSolde
    });

  } catch (err) {
    return fail(res, 'Erreur serveur.', 500);
  }
});

// ════════════════════════════════════════════════════
// GET /api/admin/transactions — Toutes les transactions
// ════════════════════════════════════════════════════
router.get('/transactions', adminAuth, async (req, res) => {
  try {
    const page   = parseInt(req.query.page)  || 1;
    const limit  = parseInt(req.query.limit) || 20;
    const type   = req.query.type;
    const statut = req.query.statut;
    const from   = (page - 1) * limit;
    const to     = from + limit - 1;

    let query = supabase
      .from('transactions')
      .select('*, users(username, avatar)', { count: 'exact' })
      .order('created_at', { ascending: false })
      .range(from, to);

    if (type)   query = query.eq('type', type);
    if (statut) query = query.eq('status', statut);

    const { data: transactions, count } = await query;

    return success(res, {
      transactions: transactions || [],
      pagination: {
        page, limit,
        total:       count || 0,
        total_pages: Math.ceil((count || 0) / limit)
      }
    });

  } catch (err) {
    return fail(res, 'Erreur serveur.', 500);
  }
});

// ════════════════════════════════════════════════════
// POST /api/admin/transactions/:id/valider — Valider retrait
// ════════════════════════════════════════════════════
router.post('/transactions/:id/valider', adminAuth, async (req, res) => {
  try {
    await supabase
      .from('transactions')
      .update({ status: 'success' })
      .eq('id', req.params.id)
      .eq('type', 'retrait');

    return success(res, { message: 'Retrait validé et envoyé.' });

  } catch (err) {
    return fail(res, 'Erreur serveur.', 500);
  }
});

// ════════════════════════════════════════════════════
// POST /api/admin/transactions/:id/rejeter — Rejeter retrait
// ════════════════════════════════════════════════════
router.post('/transactions/:id/rejeter', adminAuth, async (req, res) => {
  try {
    const { data: tx } = await supabase
      .from('transactions')
      .select('user_id, amount')
      .eq('id', req.params.id)
      .maybeSingle();

    if (!tx) return fail(res, 'Transaction introuvable.', 404);

    // Rembourser le joueur
    const { data: user } = await supabase
      .from('users').select('balance').eq('id', tx.user_id).maybeSingle();
    await supabase
      .from('users')
      .update({ balance: (user?.balance || 0) + tx.amount })
      .eq('id', tx.user_id);

    // Marquer rejetée
    await supabase
      .from('transactions')
      .update({ status: 'failed' })
      .eq('id', req.params.id);

    return success(res, { message: 'Retrait rejeté. Joueur remboursé.' });

  } catch (err) {
    return fail(res, 'Erreur serveur.', 500);
  }
});

// ════════════════════════════════════════════════════
// GET /api/admin/tournois — Gérer les tournois
// ════════════════════════════════════════════════════
router.get('/tournois', adminAuth, async (req, res) => {
  try {
    const { type } = req.query;
    let query = supabase
      .from('tournaments')
      .select('*')
      .order('created_at', { ascending: false });

    if (type) query = query.eq('type', type);

    const { data: tournois } = await query;

    return success(res, { tournois: tournois || [] });

  } catch (err) {
    return fail(res, 'Erreur serveur.', 500);
  }
});

// ════════════════════════════════════════════════════
// POST /api/admin/tournois/:id/annuler — Annuler tournoi
// ════════════════════════════════════════════════════
router.post('/tournois/:id/annuler', adminAuth, async (req, res) => {
  try {
    const { annulerTournoi } = require('../services/scheduler');
    await annulerTournoi(req.params.id);
    return success(res, { message: 'Tournoi annulé. Joueurs remboursés.' });
  } catch (err) {
    return fail(res, 'Erreur serveur.', 500);
  }
});

// ════════════════════════════════════════════════════
// GET /api/admin/boutique — Liste des cartes
// ════════════════════════════════════════════════════
router.get('/boutique', adminAuth, async (req, res) => {
  try {
    const { data: cartes } = await supabase
      .from('shop_cards')
      .select('*')
      .order('prix', { ascending: true });

    return success(res, { cartes: cartes || [] });

  } catch (err) {
    return fail(res, 'Erreur serveur.', 500);
  }
});

// ════════════════════════════════════════════════════
// PUT /api/admin/boutique/:type — Modifier une carte
// ════════════════════════════════════════════════════
router.put('/boutique/:type', adminAuth, async (req, res) => {
  try {
    const { prix, is_active, description } = req.body;
    const updates = {};
    if (prix !== undefined)        updates.prix      = prix;
    if (is_active !== undefined)   updates.is_active = is_active;
    if (description !== undefined) updates.description = description;

    await supabase
      .from('shop_cards')
      .update(updates)
      .eq('type', req.params.type);

    return success(res, { message: 'Carte mise à jour.' });

  } catch (err) {
    return fail(res, 'Erreur serveur.', 500);
  }
});

// ════════════════════════════════════════════════════
// POST /api/admin/creer-admin — Créer un nouvel admin
// (Superadmin seulement)
// ════════════════════════════════════════════════════
router.post('/creer-admin', adminAuth, async (req, res) => {
  try {
    if (req.admin.role !== 'superadmin')
      return fail(res, 'Seul le superadmin peut créer des admins.', 403);

    const { username, email, password } = req.body;
    if (!username || !email || !password)
      return fail(res, 'Username, email et mot de passe requis.');
    if (password.length < 12)
      return fail(res, 'Mot de passe minimum 12 caractères.');

    const password_hash = await bcrypt.hash(password, 14);

    const { data: admin, error } = await supabase
      .from('admins')
      .insert([{ username, email: email.toLowerCase(), password_hash, role: 'admin' }])
      .select()
      .single();

    if (error) return fail(res, 'Erreur création admin.', 500);

    return success(res, {
      message: `Admin ${username} créé avec succès.`,
      admin: { id: admin.id, username: admin.username, role: admin.role }
    }, 201);

  } catch (err) {
    return fail(res, 'Erreur serveur.', 500);
  }
});

// POST /api/admin/boutique/creer — Créer une nouvelle carte
router.post('/boutique/creer', adminAuth, async (req, res) => {
  try {
    const { type, emoji, nom, description, prix, is_active } = req.body;

    if (!type || !emoji || !nom || !description || !prix)
      return fail(res, 'Tous les champs sont requis.');

    // Vérifier si le type existe déjà
    const { data: existing } = await supabase
      .from('shop_cards')
      .select('id')
      .eq('type', type)
      .maybeSingle();

    if (existing)
      return fail(res, `Une carte avec le type "${type}" existe déjà.`);

    const { data: carte, error } = await supabase
      .from('shop_cards')
      .insert([{ type, emoji, nom, description, prix, is_active: is_active ?? true }])
      .select()
      .single();

    if (error) {
      console.error('Erreur création carte:', error);
      return fail(res, 'Erreur lors de la création.', 500);
    }

    return success(res, {
      message: `Carte "${nom}" créée avec succès !`,
      carte
    }, 201);

  } catch (err) {
    console.error('Erreur POST boutique/creer:', err.message);
    return fail(res, 'Erreur serveur.', 500);
  }
});

// ════════════════════════════════════════════════════
// GET /api/admin/depots — Liste des dépôts
// ════════════════════════════════════════════════════
router.get('/depots', adminAuth, async (req, res) => {
  try {
    const { statut = 'en_verification' } = req.query;

    const { data: depots } = await supabase
      .from('depots')
      .select('*, users(username, email, avatar)')
      .eq('statut', statut)
      .order('created_at', { ascending: true });

    return success(res, { depots: depots || [] });

  } catch (err) {
    console.error('Erreur GET /admin/depots:', err.message);
    return fail(res, 'Erreur serveur.', 500);
  }
});

// ════════════════════════════════════════════════════
// POST /api/admin/depots/:id/valider — Valider un dépôt
// ════════════════════════════════════════════════════
router.post('/depots/:id/valider', adminAuth, async (req, res) => {
  try {
    const { data: depot } = await supabase
      .from('depots')
      .select('*')
      .eq('id', req.params.id)
      .maybeSingle();

    if (!depot) return fail(res, 'Dépôt introuvable.', 404);
    if (depot.statut === 'valide') return fail(res, 'Dépôt déjà validé.');

    // Récupérer le solde actuel du joueur
    const { data: user } = await supabase
      .from('users')
      .select('balance')
      .eq('id', depot.user_id)
      .maybeSingle();

    // Créditer le joueur
    await supabase
      .from('users')
      .update({ balance: (user?.balance || 0) + depot.montant_jetons })
      .eq('id', depot.user_id);

    // Enregistrer la transaction
    await supabase.from('transactions').insert([{
      user_id:    depot.user_id,
      type:       'depot',
      amount:     depot.montant_jetons,
      net_amount: depot.montant_jetons,
      commission: 0,
      method:     depot.methode,
      status:     'success',
      reference:  `DEP-${depot.id.slice(0, 8)}`
    }]);

    // Marquer le dépôt comme validé
    await supabase
      .from('depots')
      .update({
        statut:    'valide',
        valide_par: req.admin.id,
        valide_at:  new Date().toISOString()
      })
      .eq('id', req.params.id);

    console.log(`✅ Dépôt validé: ${depot.montant_jetons} jetons → user ${depot.user_id}`);

    return success(res, {
      message: `Dépôt validé ! ${depot.montant_jetons} jetons crédités.`
    });

  } catch (err) {
    console.error('Erreur valider dépôt:', err.message);
    return fail(res, 'Erreur serveur.', 500);
  }
});

// ════════════════════════════════════════════════════
// POST /api/admin/depots/:id/rejeter — Rejeter un dépôt
// ════════════════════════════════════════════════════
router.post('/depots/:id/rejeter', adminAuth, async (req, res) => {
  try {
    const { note } = req.body;

    await supabase
      .from('depots')
      .update({
        statut:    'rejete',
        valide_par: req.admin.id,
        valide_at:  new Date().toISOString(),
        note_admin: note || 'Rejeté par admin'
      })
      .eq('id', req.params.id);

    return success(res, { message: 'Dépôt rejeté.' });

  } catch (err) {
    console.error('Erreur rejeter dépôt:', err.message);
    return fail(res, 'Erreur serveur.', 500);
  }
});

// ════════════════════════════════════════════════════
// GET /api/admin/retraits — Liste des retraits
// ════════════════════════════════════════════════════
router.get('/retraits', adminAuth, async (req, res) => {
  try {
    const { statut = 'en_attente' } = req.query;

    const { data: retraits } = await supabase
      .from('retraits')
      .select('*, users(username, email, avatar)')
      .eq('statut', statut)
      .order('created_at', { ascending: true });

    return success(res, { retraits: retraits || [] });

  } catch (err) {
    console.error('Erreur GET /admin/retraits:', err.message);
    return fail(res, 'Erreur serveur.', 500);
  }
});

// ════════════════════════════════════════════════════
// POST /api/admin/retraits/:id/valider — Valider retrait
// ════════════════════════════════════════════════════
router.post('/retraits/:id/valider', adminAuth, async (req, res) => {
  try {
    const { data: retrait } = await supabase
      .from('retraits')
      .select('*')
      .eq('id', req.params.id)
      .maybeSingle();

    if (!retrait) return fail(res, 'Retrait introuvable.', 404);
    if (retrait.statut === 'valide') return fail(res, 'Retrait déjà validé.');

    // Marquer le retrait comme validé
    await supabase
      .from('retraits')
      .update({
        statut:    'valide',
        valide_par: req.admin.id,
        valide_at:  new Date().toISOString()
      })
      .eq('id', req.params.id);

    // Mettre à jour la transaction associée
    await supabase
      .from('transactions')
      .update({ status: 'success' })
      .ilike('reference', `RET-${req.params.id.slice(0, 8)}%`);

    console.log(`✅ Retrait validé: ${retrait.montant_fcfa} FCFA → ${retrait.numero_reception}`);

    return success(res, {
      message: `Retrait validé ! Envoie ${retrait.montant_fcfa} FCFA sur ${retrait.numero_reception} via ${retrait.methode}.`
    });

  } catch (err) {
    console.error('Erreur valider retrait:', err.message);
    return fail(res, 'Erreur serveur.', 500);
  }
});

// ════════════════════════════════════════════════════
// POST /api/admin/retraits/:id/rejeter — Rejeter retrait
// ════════════════════════════════════════════════════
router.post('/retraits/:id/rejeter', adminAuth, async (req, res) => {
  try {
    const { data: retrait } = await supabase
      .from('retraits')
      .select('*')
      .eq('id', req.params.id)
      .maybeSingle();

    if (!retrait) return fail(res, 'Retrait introuvable.', 404);

    // Rembourser le joueur
    const { data: user } = await supabase
      .from('users')
      .select('balance')
      .eq('id', retrait.user_id)
      .maybeSingle();

    await supabase
      .from('users')
      .update({ balance: (user?.balance || 0) + retrait.montant_jetons })
      .eq('id', retrait.user_id);

    // Marquer le retrait comme rejeté
    await supabase
      .from('retraits')
      .update({
        statut:    'rejete',
        valide_par: req.admin.id,
        valide_at:  new Date().toISOString()
      })
      .eq('id', req.params.id);

    // Mettre à jour la transaction
    await supabase
      .from('transactions')
      .update({ status: 'failed' })
      .ilike('reference', `RET-${req.params.id.slice(0, 8)}%`);

    console.log(`❌ Retrait rejeté → remboursement: ${retrait.montant_jetons} jetons → user ${retrait.user_id}`);

    return success(res, { message: 'Retrait rejeté. Joueur remboursé.' });

  } catch (err) {
    console.error('Erreur rejeter retrait:', err.message);
    return fail(res, 'Erreur serveur.', 500);
  }
});

module.exports = router;