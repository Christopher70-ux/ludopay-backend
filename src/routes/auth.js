// src/routes/auth.js
const express  = require('express');
const bcrypt   = require('bcryptjs');
const jwt      = require('jsonwebtoken');
const supabase = require('../config/db');
const authMW   = require('../middlewares/auth');
const {
  PAYS,
  getPaysByIndicatif
} = require('../config/countries');
const router = express.Router();

function generateToken(user) {
  return jwt.sign(
    { id: user.id, username: user.username, email: user.email },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES || '7d' }
  );
}
function success(res, data, code = 200) {
  return res.status(code).json({ success: true, ...data });
}
function fail(res, message, code = 400) {
  return res.status(code).json({ success: false, message });
}

// ════════════════════════════════════════════════════
// POST /api/auth/register — Inscription internationale
// ════════════════════════════════════════════════════
router.post('/register', async (req, res) => {
  try {
    const {
      username,
      email,
      password,
      phone,
      country_code,
      country,
      devise,
      langue,
      avatar,
      referral_code
    } = req.body;

    // ── Validations ──
    if (!username || username.trim().length < 3)
      return fail(res, 'Le pseudo doit avoir au moins 3 caractères.');
    if (/\s/.test(username))
      return fail(res, 'Le pseudo ne doit pas contenir d\'espaces.');
    if (!email || !email.includes('@'))
      return fail(res, 'Email invalide.');
    if (!password || password.length < 8)
      return fail(res, 'Le mot de passe doit avoir au moins 8 caractères.');
    if (!phone)
      return fail(res, 'Numéro de téléphone requis.');

    // ── Déterminer le pays ──
    const codePays = (country || getPaysByIndicatif(country_code) || 'CI').toUpperCase();
    const infoPays = PAYS[codePays] || PAYS['CI'];
    const deviseFinal = devise || infoPays.devise || 'XOF';
    const langueFinal = langue || infoPays.langue || 'fr';

    // ── Vérifier username déjà pris ──
    const { data: existUser } = await supabase
      .from('users')
      .select('id')
      .eq('username', username.trim())
      .maybeSingle();
    if (existUser) return fail(res, 'Ce pseudo est déjà utilisé.');

    // ── Vérifier email déjà pris ──
    const { data: existEmail } = await supabase
      .from('users')
      .select('id')
      .eq('email', email.toLowerCase())
      .maybeSingle();
    if (existEmail) return fail(res, 'Cet email est déjà utilisé.');

    // ── Hasher le mot de passe ──
    const password_hash = await bcrypt.hash(password, 12);

    // ── Gérer le parrainage ──
    let referrer_id = null;
    if (referral_code) {
      const { data: referrer } = await supabase
        .from('users')
        .select('id')
        .eq('referral_code', referral_code.toUpperCase())
        .maybeSingle();
      if (referrer) referrer_id = referrer.id;
    }

    // ── Générer code de parrainage unique ──
    const myReferralCode = username.toUpperCase().slice(0, 4)
      + Math.floor(1000 + Math.random() * 9000);

    // ── Créer le joueur ──
    const { data: newUser, error } = await supabase
      .from('users')
      .insert([{
        username:      username.trim(),
        email:         email.toLowerCase(),
        password_hash,
        phone:         (country_code || infoPays.indicatif) + phone.replace(/\s/g, ''),
        avatar:        avatar || '🦁',
        balance:       500,
        level:         1,
        wins:          0,
        losses:        0,
        referral_code: myReferralCode,
        referred_by:   referrer_id,
        is_banned:     false,
        country:       codePays,
        devise:        deviseFinal,
        langue:        langueFinal
      }])
      .select()
      .single();

    if (error) {
      console.error('Erreur Supabase register:', error);
      return fail(res, 'Erreur lors de la création du compte.', 500);
    }

    // ── Créditer le parrain ──
    if (referrer_id) {
      const { data: parrain } = await supabase
        .from('users')
        .select('balance')
        .eq('id', referrer_id)
        .maybeSingle();
      await supabase
        .from('users')
        .update({ balance: (parrain?.balance || 0) + 200 })
        .eq('id', referrer_id);
    }

    // ── Bonus de bienvenue ──
    await supabase.from('transactions').insert([{
      user_id:    newUser.id,
      type:       'bonus',
      amount:     500,
      net_amount: 500,
      status:     'success',
      reference:  'WELCOME-BONUS'
    }]);

    const token = generateToken(newUser);

    return success(res, {
      message: `Bienvenue ${newUser.username} ! 500 jetons offerts 🎉`,
      token,
      user: {
        id:            newUser.id,
        username:      newUser.username,
        email:         newUser.email,
        avatar:        newUser.avatar,
        balance:       newUser.balance,
        level:         newUser.level,
        country:       codePays,
        pays:          infoPays.nom,
        drapeau:       infoPays.drapeau,
        devise:        deviseFinal,
        langue:        langueFinal,
        referral_code: newUser.referral_code
      }
    }, 201);

  } catch (err) {
    console.error('Erreur register:', err.message);
    return fail(res, 'Erreur serveur.', 500);
  }
});

// ════════════════════════════════════════════════════
// POST /api/auth/login — Connexion
// ════════════════════════════════════════════════════
router.post('/login', async (req, res) => {
  try {
    const { identifier, password } = req.body;

    if (!identifier || !password)
      return fail(res, 'Email/pseudo et mot de passe requis.');

    // ── Chercher par email ou username ──
    const isEmail = identifier.includes('@');
    const { data: user } = await supabase
      .from('users')
      .select('*')
      .eq(
        isEmail ? 'email' : 'username',
        isEmail ? identifier.toLowerCase() : identifier
      )
      .maybeSingle();

    if (!user)
      return fail(res, 'Identifiant ou mot de passe incorrect.', 401);
    if (user.is_banned)
      return fail(res, 'Compte suspendu. Contacte le support.', 403);

    // ── Vérifier le mot de passe ──
    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid)
      return fail(res, 'Identifiant ou mot de passe incorrect.', 401);

    // ── Bonus quotidien ──
    const today     = new Date().toISOString().split('T')[0];
    const lastLogin = user.last_login
      ? new Date(user.last_login).toISOString().split('T')[0]
      : null;
    let dailyBonus = 0;

    if (lastLogin !== today) {
      dailyBonus = 50;
      await supabase
        .from('users')
        .update({
          balance:    user.balance + dailyBonus,
          last_login: new Date().toISOString()
        })
        .eq('id', user.id);

      await supabase.from('transactions').insert([{
        user_id:    user.id,
        type:       'bonus',
        amount:     dailyBonus,
        net_amount: dailyBonus,
        status:     'success',
        reference:  'DAILY-BONUS-' + today
      }]);
    } else {
      await supabase
        .from('users')
        .update({ last_login: new Date().toISOString() })
        .eq('id', user.id);
    }

    // ── Infos du pays ──
    const codePays = user.country || 'CI';
    const infoPays = PAYS[codePays] || PAYS['CI'];

    const token = generateToken(user);

    return success(res, {
      message: dailyBonus > 0
        ? `Bon retour ${user.username} ! +${dailyBonus} jetons 🎁`
        : `Bon retour ${user.username} !`,
      token,
      daily_bonus: dailyBonus,
      user: {
        id:       user.id,
        username: user.username,
        email:    user.email,
        avatar:   user.avatar,
        balance:  user.balance + dailyBonus,
        level:    user.level,
        wins:     user.wins,
        losses:   user.losses,
        country:  codePays,
        pays:     infoPays.nom,
        drapeau:  infoPays.drapeau,
        devise:   user.devise  || infoPays.devise,
        langue:   user.langue  || infoPays.langue
      }
    });

  } catch (err) {
    console.error('Erreur login:', err.message);
    return fail(res, 'Erreur serveur.', 500);
  }
});

// ════════════════════════════════════════════════════
// GET /api/auth/me — Profil du joueur connecté
// ════════════════════════════════════════════════════
router.get('/me', authMW, async (req, res) => {
  try {
    const { data: user, error } = await supabase
      .from('users')
      .select('id, username, email, avatar, balance, level, wins, losses, referral_code, phone, country, devise, langue, created_at')
      .eq('id', req.user.id)
      .maybeSingle();

    if (error || !user)
      return fail(res, 'Utilisateur introuvable.', 404);

    const total    = user.wins + user.losses;
    const win_rate = total > 0 ? Math.round((user.wins / total) * 100) : 0;
    const infoPays = PAYS[user.country || 'CI'] || PAYS['CI'];

    const { data: cards } = await supabase
      .from('user_cards')
      .select('card_type, quantity')
      .eq('user_id', user.id);

    return success(res, {
      user: {
        ...user,
        win_rate,
        pays:    infoPays.nom,
        drapeau: infoPays.drapeau,
        cards:   cards || []
      }
    });

  } catch (err) {
    console.error('Erreur /me:', err.message);
    return fail(res, 'Erreur serveur.', 500);
  }
});

// ════════════════════════════════════════════════════
// POST /api/auth/forgot-password
// ════════════════════════════════════════════════════
router.post('/forgot-password', async (req, res) => {
  try {
    const { identifier } = req.body;
    if (!identifier) return fail(res, 'Email ou téléphone requis.');
    // TODO: Envoyer email/SMS de réinitialisation
    return success(res, {
      message: 'Si ce compte existe, un lien de réinitialisation a été envoyé.'
    });
  } catch (err) {
    return fail(res, 'Erreur serveur.', 500);
  }
});

// ════════════════════════════════════════════════════
// POST /api/auth/change-password (protégé)
// ════════════════════════════════════════════════════
router.post('/change-password', authMW, async (req, res) => {
  try {
    const { current_password, new_password } = req.body;

    if (!current_password || !new_password)
      return fail(res, 'Mot de passe actuel et nouveau requis.');
    if (new_password.length < 8)
      return fail(res, 'Minimum 8 caractères.');

    const { data: user } = await supabase
      .from('users')
      .select('password_hash')
      .eq('id', req.user.id)
      .maybeSingle();

    const valid = await bcrypt.compare(current_password, user.password_hash);
    if (!valid) return fail(res, 'Mot de passe actuel incorrect.', 401);

    const password_hash = await bcrypt.hash(new_password, 12);
    await supabase
      .from('users')
      .update({ password_hash })
      .eq('id', req.user.id);

    return success(res, { message: 'Mot de passe modifié avec succès !' });

  } catch (err) {
    return fail(res, 'Erreur serveur.', 500);
  }
});

// ════════════════════════════════════════════════════
// PUT /api/auth/profile — Modifier profil (protégé)
// ════════════════════════════════════════════════════
router.put('/profile', authMW, async (req, res) => {
  try {
    const { avatar, phone, devise, langue } = req.body;
    const updates = {};
    if (avatar) updates.avatar = avatar;
    if (phone)  updates.phone  = phone;
    if (devise) updates.devise = devise;
    if (langue) updates.langue = langue;

    if (Object.keys(updates).length === 0)
      return fail(res, 'Aucune donnée à mettre à jour.');

    const { data: updated, error } = await supabase
      .from('users')
      .update(updates)
      .eq('id', req.user.id)
      .select('id, username, email, avatar, balance, country, devise, langue')
      .single();

    if (error) return fail(res, 'Erreur mise à jour.', 500);

    return success(res, { message: 'Profil mis à jour !', user: updated });

  } catch (err) {
    return fail(res, 'Erreur serveur.', 500);
  }
});

module.exports = router;