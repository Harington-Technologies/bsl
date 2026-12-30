// Session et base de données. La clé ci-dessous est publique par conception : la protection vient des règles de la base
// (adresse autorisée + double authentification), voir supabase/bsl.sql.
// Jamais de mot de passe sur une adresse non sécurisée : on repasse en https, et rien d'autre ne s'exécute.
if (location.protocol === 'http:' && !/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) {
  location.replace('https:' + location.href.slice(5));
  throw new Error('Passage en https');
}
window.BSL = (function () {
  'use strict';
  var URL_BASE = 'https://krcsbskmttgmzzqjfudo.supabase.co', CLE = 'sb_publishable_eOLYfFeFNzf-xzwGtcEP_g_SKCIRkqm', NOM = 'bsl-frais-session', INACTIF = 30 * 60000;
  var db = window.supabase.createClient(URL_BASE, CLE, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: NOM } });
  async function fonction(corps) {
    var s = (await db.auth.getSession()).data.session, h = { 'Content-Type': 'application/json', apikey: CLE };
    if (s) h.Authorization = 'Bearer ' + s.access_token;
    var r; try { r = await fetch(URL_BASE + '/functions/v1/bsl-acces', { method: 'POST', headers: h, body: JSON.stringify(corps) }); } catch (e) { throw new Error('Connexion impossible. Vérifiez votre accès à Internet.'); }
    var d = await r.json().catch(function () { return {}; });
    if (!r.ok || d.erreur) throw new Error(d.erreur || 'Le service n\'a pas répondu. Réessayez.');
    return d;
  }
  async function sortir(motif) {
    try { await db.auth.signOut({ scope: 'local' }); } catch (e) { /* la session locale est effacée juste après */ }
    try { Object.keys(localStorage).forEach(function (k) { if (k.indexOf('bsl-') === 0) localStorage.removeItem(k); }); } catch (e) { /* rien */ }
    location.replace('connexion.html' + (motif ? '?' + motif + '=1' : ''));
  }
  async function niveau() {
    var s = (await db.auth.getSession()).data.session; if (!s) return '';
    var n = await db.auth.mfa.getAuthenticatorAssuranceLevel(); return (n.data && n.data.currentLevel) || 'aal1';
  }
  function vu() { try { localStorage.setItem('bsl-vu', String(Date.now())); } catch (e) { /* rien */ } }
  function perime() { try { var t = Number(localStorage.getItem('bsl-vu')); return t > 0 && Date.now() - t > INACTIF; } catch (e) { return false; } }
  // peutSortir : renvoie false tant qu'un enregistrement est en cours
  function surveiller(peutSortir) {
    var der = 0; vu();
    ['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach(function (n) { addEventListener(n, function () { if (perime()) return; var t = Date.now(); if (t - der > 5000) { der = t; vu(); } }, { passive: true }); });
    var voir = function () { if (perime() && peutSortir()) sortir('expire'); };
    setInterval(voir, 20000); document.addEventListener('visibilitychange', voir);
  }
  return { db: db, fonction: fonction, sortir: sortir, niveau: niveau, vu: vu, perime: perime, surveiller: surveiller };
})();
