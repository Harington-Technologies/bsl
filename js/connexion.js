// Connexion : e-mail et mot de passe, puis code à usage unique (obligatoire).
(function () {
  'use strict';
  var db = BSL.db, F = {}, facteur = null, jeton = '', params = new URLSearchParams(location.search);
  document.querySelectorAll('form').forEach(function (f) { F[f.id.slice(2)] = f; });
  function montrer(v) { Object.keys(F).forEach(function (k) { F[k].hidden = k !== v; }); var i = F[v].querySelector('input'); if (i) i.focus(); if (v === 'connexion') robot.monter(); }
  function etat(f, msg, ko) { var p = f.querySelector('.etat'); p.textContent = msg || ''; p.className = 'etat ano' + (ko ? ' ano--haute' : ''); }
  function texte(e) {
    var m = (e && e.message) || '';
    if (/invalid login/i.test(m)) return 'E-mail ou mot de passe incorrect.';
    if (/captcha/i.test(m)) return 'La vérification anti-robot a échoué. Rechargez la page et réessayez.';
    if (/at least|weak|pwned/i.test(m)) return 'Ce mot de passe est trop court ou trop simple.';
    if (/different from the old|same/i.test(m)) return 'Choisissez un mot de passe différent de l\'ancien.';
    if (/rate limit|too many/i.test(m)) return 'Trop de tentatives. Réessayez dans quelques minutes.';
    if (/totp|code/i.test(m) && /invalid|expired/i.test(m)) return 'Code incorrect ou expiré. Saisissez le code affiché en ce moment, et vérifiez que l\'heure du téléphone est réglée automatiquement.';
    if (/fetch|network/i.test(m)) return 'Connexion impossible. Vérifiez votre accès à Internet.';
    return 'L\'opération n\'a pas abouti. Réessayez.';
  }
  function code(f) { var c = f.elements.code.value.replace(/\s/g, ''); if (!/^\d{6}$/.test(c)) { etat(f, 'Le code comporte 6 chiffres.', true); f.elements.code.focus(); return ''; } return c; }

  // Anti-robot Cloudflare Turnstile, exigé par la base à chaque connexion par mot de passe
  var robot = (function () {
    var id = null, val = '', err = '', attente = [], lance = false, case_ = false;
    function livrer(t) { val = t; attente.splice(0).forEach(function (f) { f(); }); }
    window.bslRobot = function () {
      // Toujours visible : si Cloudflare demande de cocher une case, on la voit avant de cliquer sur « Se connecter »
      id = turnstile.render('#robot', { sitekey: '0x4AAAAAAFl5GPmaNQA6Z1Ol', language: 'fr', appearance: 'always', size: 'flexible',
        callback: function (t) { err = ''; case_ = false; if (/Cochez/.test(F.connexion.querySelector('.etat').textContent)) etat(F.connexion, ''); livrer(t); },
        'before-interactive-callback': function () { case_ = true; etat(F.connexion, 'Cochez la case « Je suis humain » ci-dessus, puis connectez-vous.'); },
        'expired-callback': function () { val = ''; turnstile.reset(id); },
        'error-callback': function (c) { err = String(c) === '110200' ? 'L\'adresse ' + location.hostname + ' n\'est pas encore autorisée dans l\'anti-robot Cloudflare. Prévenez l\'administrateur.' : 'La vérification anti-robot a échoué (code ' + c + '). Rechargez la page. Si cela continue, désactivez le VPN ou le bloqueur de publicités.'; livrer(''); return false; } });
    };
    return {
      monter: function () {
        if (lance) return; lance = true;
        var s = document.createElement('script'); s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=bslRobot'; s.async = true;
        s.onerror = function () { err = 'L\'anti-robot ne répond pas. Vérifiez votre connexion ou votre bloqueur de publicités.'; livrer(''); }; document.head.appendChild(s);
      },
      jeton: async function () {
        if (!val && !err) await new Promise(function (ok) { attente.push(ok); setTimeout(ok, case_ ? 1000 : 30000); });
        if (!val) throw { lisible: err || (case_ ? 'Cochez la case « Je suis humain », puis connectez-vous.' : 'La vérification anti-robot n\'a pas abouti. Rechargez la page. Si cela continue, désactivez le VPN ou le bloqueur de publicités, ou essayez un autre navigateur.') };
        var t = val; val = ''; return t;
      },
      refaire: function () { val = ''; if (id !== null) turnstile.reset(id); }
    };
  })();

  async function facteurActif() { var r = await db.auth.mfa.listFactors(); if (r.error) throw r.error; return r.data; }
  async function suite() {
    if (await BSL.niveau() === 'aal2') { BSL.vu(); location.replace('./'); return; }
    var l = await facteurActif(), ok = l.totp.find(function (f) { return f.status === 'verified'; });
    if (ok) { facteur = ok.id; montrer('code'); return; }
    // Même QR code si la page est rechargée : en créer un nouveau rendrait faux celui qui vient d'être scanné
    var g = null; try { g = JSON.parse(sessionStorage.getItem('bsl-activation')); } catch (e) { /* rien */ }
    if (!g || !l.all.some(function (f) { return f.id === g.id && f.status !== 'verified'; })) {
      for (var i = 0; i < l.all.length; i++) if (l.all[i].status !== 'verified') await db.auth.mfa.unenroll({ factorId: l.all[i].id });
      var d = new Date(), ligne = 'Frais BSL ' + String(d.getHours()).padStart(2, '0') + 'h' + String(d.getMinutes()).padStart(2, '0');
      var e = await db.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'BSL ' + Date.now(), issuer: ligne });
      if (e.error) throw e.error;
      g = { id: e.data.id, qr: e.data.totp.qr_code, cle: e.data.totp.secret, uri: e.data.totp.uri, ligne: ligne };
      try { sessionStorage.setItem('bsl-activation', JSON.stringify(g)); } catch (x) { /* rien */ }
    }
    facteur = g.id; document.getElementById('qr').src = g.qr; document.getElementById('cle').textContent = g.cle; document.getElementById('ligne').textContent = '« ' + g.ligne + ' »';
    var a = document.getElementById('ouvrir-app'); a.href = /^otpauth:\/\//.test(g.uri) ? g.uri : '#'; a.hidden = !/Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
    montrer('activer');
  }
  async function verifier(f) {
    var c = code(f); if (!c) return;
    var r = await db.auth.mfa.challengeAndVerify({ factorId: facteur, code: c });
    if (r.error) { f.elements.code.value = ''; f.elements.code.focus(); throw r.error; }
    try { sessionStorage.removeItem('bsl-activation'); } catch (e) { /* rien */ }
    BSL.vu(); location.replace('./');
  }
  var actions = {
    connexion: async function (f) {
      if (!f.checkValidity()) return etat(f, 'Indiquez votre e-mail et votre mot de passe.', true);
      etat(f, 'Connexion…'); var t = await robot.jeton();
      var r = await db.auth.signInWithPassword({ email: f.elements.email.value.trim(), password: f.elements.password.value, options: { captchaToken: t } });
      robot.refaire(); if (r.error) throw r.error;
      f.elements.password.value = ''; await suite();
    },
    inscription: async function (f) {
      if (!f.checkValidity()) return etat(f, 'Indiquez votre nom et votre adresse e-mail.', true);
      etat(f, 'Envoi…'); try { await BSL.fonction({ action: 'demander', email: f.elements.email.value.trim(), nom: f.elements.nom.value.trim() }); } catch (e) { throw { lisible: e.message }; }
      f.reset(); etat(f, 'Demande envoyée. Vous recevrez un e-mail dès qu\'elle sera acceptée.');
    },
    lien: async function (f) {
      if (!f.checkValidity()) return etat(f, 'Indiquez votre adresse e-mail.', true);
      etat(f, 'Envoi…'); try { await BSL.fonction({ action: 'lien', email: f.elements.email.value.trim() }); } catch (e) { throw { lisible: e.message }; }
      etat(f, 'Si cette adresse est autorisée, un lien vient d\'être envoyé. Pensez à regarder les indésirables. Pas encore d\'accès ? Revenez à la connexion et cliquez sur « Créer mon accès ».');
    },
    ouvrir: async function (f) {
      etat(f, 'Vérification…'); var r = await db.auth.verifyOtp({ token_hash: jeton, type: 'recovery' });
      if (r.error) throw { lisible: 'Ce lien a expiré ou a déjà servi. Demandez-en un autre.' };
      jeton = ''; BSL.vu();
      document.getElementById('nouveau-code').hidden = !(await facteurActif()).totp.some(function (x) { return x.status === 'verified'; }); montrer('nouveau');
    },
    nouveau: async function (f) {
      if (!f.elements.password.checkValidity()) return etat(f, 'Le mot de passe doit faire au moins 10 caractères.', true);
      // Compte déjà protégé : le code est exigé avant de changer le mot de passe
      var v = (await facteurActif()).totp.find(function (x) { return x.status === 'verified'; });
      if (v && await BSL.niveau() !== 'aal2') { var c = code(f); if (!c) return; var m = await db.auth.mfa.challengeAndVerify({ factorId: v.id, code: c }); if (m.error) { f.elements.code.value = ''; throw m.error; } }
      var r = await db.auth.updateUser({ password: f.elements.password.value }); if (r.error) throw r.error;
      f.elements.password.value = ''; await suite();
    },
    code: verifier, activer: verifier
  };
  Object.keys(F).forEach(function (k) {
    F[k].addEventListener('submit', async function (e) {
      e.preventDefault(); var b = F[k].querySelector('.btn'); if (b.disabled) return; b.disabled = true; etat(F[k], '');
      try { await actions[k](F[k]); } catch (x) { etat(F[k], x.lisible || texte(x), true); } finally { b.disabled = false; }
    });
  });
  document.querySelectorAll('[data-vue]').forEach(function (b) { b.addEventListener('click', function () { montrer(b.dataset.vue); }); });
  document.getElementById('copier').addEventListener('click', function (e) { navigator.clipboard.writeText(document.getElementById('cle').textContent).then(function () { e.target.textContent = 'Copiée'; }, function () { /* la clé reste lisible à l'écran */ }); });
  document.querySelectorAll('[data-sortir]').forEach(function (b) { b.addEventListener('click', function () { BSL.sortir(); }); });

  // Lien reçu par e-mail ouvert alors que cette page l'était déjà
  addEventListener('hashchange', function () { if (/^#jeton=/.test(location.hash)) location.reload(); });
  (async function () {
    var h = location.hash.match(/^#jeton=([\w%-]+)$/);
    if (h) { jeton = decodeURIComponent(h[1]); history.replaceState(null, '', location.pathname); return montrer('ouvrir'); }
    try { if (!BSL.perime() && await BSL.niveau()) return await suite(); } catch (e) { /* session inutilisable : on repart de la connexion */ }
    montrer('connexion');
    if (params.get('expire')) etat(F.connexion, 'Vous avez été déconnecté après 30 minutes sans activité.');
  })();
})();
