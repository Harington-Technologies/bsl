// BSL Portage — écran de contrôle des frais. Les données sont dans la base, lisibles par les seules personnes autorisées.
(function () {
  'use strict';
  var M = MOTEUR, I = IMPORT, $ = function (s) { return document.querySelector(s); }, page = $('#page');
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var NOMS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  var libMois = function (m) { return NOMS[Number(m.slice(5)) - 1] + ' ' + m.slice(0, 4); };
  var eur = function (n) { return Number(n).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' }); };
  var pl = function (n, mot) { return n.toLocaleString('fr-FR') + ' ' + mot + (n > 1 ? 's' : ''); };
  var uniq = function (l) { return l.filter(function (v, i) { return l.indexOf(v) === i; }); };
  var vide = function () { return { v: 1, lignes: [], ca: {}, regles: [], base: {}, valides: {}, imports: [] }; };

  var E = vide(), demo = false, reel = null, R = { alertes: [] };
  var V = { onglet: 'controle', annee: '', mois: '', qui: '', seulement: true, max: 100, texte: '', lues: null, edite: null, imp: null, confirme: '', valider: '' };

  // ---------- Enregistrement ----------
  var CLES = ['lignes', 'ca', 'regles', 'base', 'valides', 'imports'], versions = {}, sauve = {}, enCours = false, encore = false, panne = '', conflit = false;
  var moi = { email: '', admin: false }, equipe = [], demandes = [], ancien = null;
  function propre() {
    var c = Object.assign({}, E);
    c.lignes = E.lignes.map(function (f) { return { id: f.id, qui: f.qui, cle: f.cle, mois: f.mois, date: f.date, type: f.type, motif: f.motif, ttc: f.ttc, justificatif: f.justificatif }; });
    return c;
  }
  async function charger() {
    var r = await BSL.db.from('bsl_donnees').select('cle, data, version'); if (r.error) throw r.error;
    E = vide(); r.data.forEach(function (x) { E[x.cle] = x.data; versions[x.cle] = x.version; });
    var p = propre(); CLES.forEach(function (k) { sauve[k] = JSON.stringify(p[k]); });
  }
  // N'envoie que ce qui a changé. La base refuse si quelqu'un d'autre a modifié la même partie entre-temps.
  async function enregistrer() {
    if (demo || conflit) return;
    if (enCours) { encore = true; return; }
    var p = propre(), txt = {}, l = CLES.filter(function (k) { txt[k] = JSON.stringify(p[k]); return txt[k] !== sauve[k]; });
    if (!l.length) return;
    enCours = true;
    var r; try { r = await BSL.db.rpc('bsl_enregistrer', { p: l.map(function (k) { return { cle: k, data: p[k], version: versions[k] || 0 }; }) }); } catch (e) { r = { error: e }; }
    enCours = false;
    if (r.error) {
      encore = false; conflit = /CONFLIT/.test(r.error.message || '');
      panne = conflit ? 'Quelqu\'un d\'autre vient de modifier ces données. Votre dernière action n\'est pas enregistrée.' : /ACCES_REFUSE|JWT/.test(r.error.message || '') ? 'Votre accès n\'est plus valable. Votre dernière action n\'est pas enregistrée.' : 'Enregistrement impossible. Vérifiez votre connexion, sans fermer la page.';
    } else { panne = ''; l.forEach(function (k) { sauve[k] = txt[k]; versions[k] = r.data[k]; }); }
    bandeau();
    if (encore) { encore = false; enregistrer(); }
  }
  // Première version de l'application : les données étaient dans le navigateur
  function lireAncien() {
    return new Promise(function (ok) {
      try {
        var q = indexedDB.open('bsl-frais', 1), neuf = false; q.onupgradeneeded = function () { neuf = true; q.result.createObjectStore('etat'); }; q.onerror = function () { ok(null); };
        q.onsuccess = function () { var d = q.result; if (neuf) { d.close(); indexedDB.deleteDatabase('bsl-frais'); return ok(null); } var g = d.transaction('etat').objectStore('etat').get('etat'); g.onsuccess = function () { d.close(); ok(g.result && (g.result.lignes.length || g.result.regles.length) ? g.result : null); }; g.onerror = function () { d.close(); ok(null); }; };
      } catch (e) { ok(null); }
    });
  }
  function recalculer() { R = M.controler(E.lignes, E); }
  function change() { recalculer(); enregistrer(); afficher(); }
  function consultants(l) { var o = {}; (l || E.lignes).forEach(function (f) { o[f.cle] = f.qui; }); return Object.keys(o).map(function (k) { return { cle: k, qui: o[k] }; }).sort(function (a, b) { return a.qui.localeCompare(b.qui, 'fr'); }); }
  function bandeau() {
    var b = $('#bandeau'); b.hidden = !(panne || demo); b.className = 'bandeau' + (panne ? ' bandeau--ko' : '');
    b.innerHTML = panne ? esc(panne) + (conflit || /accès n'est plus/.test(panne) ? ' <button class="lien" type="button" data-a="recharger">Recharger la page</button>' : ' <button class="lien" type="button" data-a="reessayer">Réessayer</button>') : 'Exemple avec des données inventées, rien n\'est enregistré. <button class="lien" type="button" data-a="fin-demo">Quitter l\'exemple</button>';
  }

  // ---------- Affichage ----------
  function afficher() {
    bandeau(); $('[data-onglet=acces]').textContent = 'Accès' + (demandes.length ? ' (' + demandes.length + ')' : '');
    document.querySelectorAll('[data-onglet]').forEach(function (b) { if (b.dataset.onglet === V.onglet) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
    page.innerHTML = V.onglet === 'regles' ? vueRegles() : V.onglet === 'donnees' ? vueDonnees() : V.onglet === 'acces' ? vueAcces() : vueControle();
  }
  function depot() {
    return '<section class="depot" data-depot><h2>Déposez ici l\'Excel des notes de frais</h2><p class="note">Une ligne par dépense : consultant, date, type, montant TTC, et si possible motif, mois de la note et justificatif.<br>Les frais sont enregistrés dans une base protégée, visible par les seules personnes autorisées.</p>' +
      (ancien ? '<p class="ano ano--moyenne">Des frais ou des règles saisis avant la mise en place de la connexion sont encore sur cet ordinateur. <button class="lien" type="button" data-a="reprendre-ancien">Les reprendre</button></p>' : '') +
      '<div class="actions"><button class="btn" type="button" data-a="choisir">Choisir un fichier</button>' + (E.lignes.length || demo ? '' : '<button class="btn btn--clair" type="button" data-a="demo">Essayer avec un exemple</button>') + '</div></section>';
  }
  var haute = function (l) { return l.some(function (a) { return a.niveau === 'haute'; }); };
  function anos(l) { return l.map(function (a) { return '<div class="ano ano--' + a.niveau + '">' + esc(a.texte) + '</div>'; }).join(''); }
  function puce(n, niv) { return n ? '<span class="puce puce--' + niv + '">' + n + '</span>' : '—'; }
  function chiffre(l, v, n, ko) { return '<div class="chiffre' + (ko ? ' chiffre--ko' : '') + '"><span class="note">' + esc(l) + '</span><b>' + esc(v) + '</b><p class="note">' + esc(n) + '</p></div>'; }
  function boutonsValider(id, v) {
    if (v) return '<div class="ok ano">Validé le ' + esc(M.dateFr(v.le)) + (v.note ? ' : « ' + esc(v.note) + ' »' : '') + ' <button class="lien" type="button" data-a="devalider" data-id="' + esc(id) + '">Annuler</button></div>';
    if (V.valider === id) return '<form class="actions" data-form="valider"><input type="text" id="note" maxlength="200" placeholder="Commentaire (facultatif)" aria-label="Commentaire"><button class="btn btn--mini">Valider</button><button class="lien" type="button" data-a="fermer-valider">Annuler</button></form>';
    return '<div class="actions"><button class="btn btn--clair btn--mini" type="button" data-a="valider" data-id="' + esc(id) + '">Valider</button></div>';
  }
  function select(id, lib, opts, val) { return '<label class="champ">' + lib + '<select id="' + id + '">' + opts.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (o[0] === val ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') + '</select></label>'; }
  function choix() {
    var an = uniq(E.lignes.map(function (f) { return f.mois.slice(0, 4); })).sort().reverse();
    if (an.indexOf(V.annee) < 0) V.annee = an[0] || '';
    var ms = uniq(E.lignes.map(function (f) { return f.mois; })).filter(function (m) { return m.slice(0, 4) === V.annee; }).sort().reverse();
    if (ms.indexOf(V.mois) < 0) V.mois = '';
    var dans = function (x) { return (V.mois ? x.mois === V.mois : x.mois.slice(0, 4) === V.annee) && (!V.qui || x.cle === V.qui); };
    return { an: an, ms: ms, l: E.lignes.filter(dans), al: R.alertes.filter(dans) };
  }
  function trierAVerifier(l) { return l.slice().sort(function (a, b) { return haute(b.anomalies) - haute(a.anomalies) || b.ttc - a.ttc; }); }

  function vueControle() {
    if (!E.lignes.length) return depot();
    var qs = consultants(); if (!qs.some(function (q) { return q.cle === V.qui; })) V.qui = '';
    var c = choix(), ko = c.l.filter(function (f) { return f.anomalies.length; }), gr = ko.filter(function (f) { return haute(f.anomalies); });
    var h = '<div class="barre">' + select('f-annee', 'Année', c.an.map(function (a) { return [a, a]; }), V.annee) +
      select('f-mois', 'Mois de la note', [['', 'Toute l\'année']].concat(c.ms.map(function (m) { return [m, libMois(m)]; })), V.mois) +
      select('f-qui', 'Consultant', [['', 'Tous']].concat(qs.map(function (q) { return [q.cle, q.qui]; })), V.qui) +
      '<label class="case"><input type="checkbox" id="f-seul"' + (V.seulement ? ' checked' : '') + '> Seulement les lignes à vérifier</label>' +
      '<button class="btn btn--clair pousse" type="button" data-a="exporter"' + (ko.length || c.al.length ? '' : ' disabled') + '>Exporter en Excel</button></div>';
    var nq = uniq(c.l.map(function (f) { return f.cle; })).length, valides = c.l.filter(function (f) { return f.validee; }).length;
    h += '<section class="chiffres" aria-label="Synthèse">' + chiffre('Frais déclarés', eur(M.somme(c.l)), pl(c.l.length, 'ligne') + ', ' + pl(nq, 'consultant')) +
      chiffre('Lignes à vérifier', String(ko.length), eur(M.somme(ko)) + (valides ? ', ' + pl(valides, 'ligne') + ' déjà validée' + (valides > 1 ? 's' : '') : ''), ko.length) +
      chiffre('Dont graves', String(gr.length), eur(M.somme(gr)), gr.length) + '</section>';
    if (c.al.length) h += '<section class="boite"><h2>Alertes par consultant (' + c.al.filter(function (a) { return !a.validee; }).length + ')</h2><p class="note">Elles portent sur un total ou un nombre, pas sur une ligne précise.</p><div class="tab"><table><thead><tr><th>Consultant</th><th>Mois</th><th>Alerte</th></tr></thead><tbody>' +
      c.al.slice().sort(function (a, b) { return (a.validee ? 1 : 0) - (b.validee ? 1 : 0) || (b.niveau === 'haute') - (a.niveau === 'haute') || b.mois.localeCompare(a.mois); }).map(function (a) { return '<tr><td><button class="lien" type="button" data-a="voir" data-id="' + esc(a.cle) + '">' + esc(a.qui) + '</button></td><td class="d">' + esc(libMois(a.mois)) + '</td><td>' + anos([a]) + boutonsValider(a.id, a.validee) + '</td></tr>'; }).join('') + '</tbody></table></div></section>';
    if (!V.qui) h += '<section class="boite"><h2>Par consultant</h2><div class="tab"><table><thead><tr><th>Consultant</th><th class="n">Lignes</th><th class="n">Total TTC</th><th class="n">Part du CA</th><th class="n">Graves</th><th class="n">À vérifier</th></tr></thead><tbody>' +
      qs.map(function (q) {
        var l = c.l.filter(function (f) { return f.cle === q.cle; }); if (!l.length) return '';
        var a = l.filter(function (f) { return f.anomalies.length; }), g = a.filter(function (f) { return haute(f.anomalies); }).length;
        return '<tr><td><button class="lien" type="button" data-a="voir" data-id="' + esc(q.cle) + '">' + esc(q.qui) + '</button></td><td class="n">' + l.length + '</td><td class="n">' + eur(M.somme(l)) + '</td><td class="n">' + partCa(l) + '</td><td class="n">' + puce(g, 'haute') + '</td><td class="n">' + puce(a.length - g, 'moyenne') + '</td></tr>';
      }).join('') + '</tbody></table></div></section>';
    else {
      var toutes = E.lignes.filter(function (f) { return f.cle === V.qui; });
      var hab = ['repas', 'km'].map(function (k) { var v = M.habituel(toutes.filter(function (f) { return f.cat === k && f.ttc > 0; })); return v == null ? '' : M.LIB[k] + ' : ' + eur(v); }).filter(Boolean);
      h += '<section class="boite"><h2>' + esc(toutes[0].qui) + '</h2><p class="note">Montants habituels : ' + esc(hab.join(', ') || 'pas encore assez de lignes') + '. Part du CA : ' + partCa(c.l) + '. <button class="lien" type="button" data-a="voir" data-id="">Voir tous les consultants</button></p></section>';
    }
    var liste = V.seulement ? trierAVerifier(ko) : c.l.slice().sort(function (a, b) { return String(b.date || b.mois).localeCompare(String(a.date || a.mois)); });
    h += '<section class="boite"><h2>' + (V.seulement ? 'Lignes à vérifier' : 'Toutes les lignes') + ' (' + liste.length + ')</h2>' + (V.seulement ? '<p class="note">Les plus graves d\'abord. Une anomalie n\'est pas une fraude : c\'est une ligne à regarder.</p>' : '') +
      (liste.length ? '<div class="tab"><table><thead><tr><th>Consultant</th><th>Date</th><th>Type et motif</th><th class="n">TTC</th><th>Contrôle</th></tr></thead><tbody>' + liste.slice(0, V.max).map(function (f) {
        var ctl = f.validee ? boutonsValider(f.id, f.validee) + '<small>Signalée pour : ' + esc(f.anomaliesValidees.map(function (a) { return a.texte; }).join(' ; ')) + '</small>' : f.anomalies.length ? anos(f.anomalies) + boutonsValider(f.id) : '<span class="ok">Rien à signaler</span>';
        return '<tr><td>' + esc(f.qui) + '<small>Note de ' + esc(libMois(f.mois)) + '</small></td><td class="d">' + esc(M.dateFr(f.date)) + '</td><td>' + esc(f.type || M.LIB[f.cat]) + '<small>' + esc(f.motif) + '</small></td><td class="n">' + eur(f.ttc) + '</td><td>' + ctl + '</td></tr>';
      }).join('') + '</tbody></table></div>' + (liste.length > V.max ? '<div class="actions"><button class="btn btn--clair" type="button" data-a="plus">Afficher la suite (' + (liste.length - V.max) + ')</button></div>' : '') : '<p class="ok">Rien à vérifier sur cette période.</p>') + '</section>';
    return h + manques();
  }
  function partCa(l) {
    var k = {}, f = 0, c = 0;
    l.forEach(function (x) { var i = x.cle + '|' + x.mois; if (E.ca[i] > 0) { f += x.ttc; if (!k[i]) { k[i] = 1; c += E.ca[i]; } } });
    return c ? (Math.round(1000 * f / c) / 10).toLocaleString('fr-FR') + ' %' : '—';
  }
  // Un contrôle qui ne peut pas tourner doit se voir : sinon « rien à signaler » serait trompeur
  function manques() {
    var m = [], b = M.reglagesBase(E.base), act = E.regles.filter(function (r) { return r.actif !== false; });
    var u = function (t) { return act.some(function (r) { return r.type === t; }); };
    var sj = E.lignes.filter(function (f) { return f.justificatif === null; }).length, sd = E.lignes.filter(function (f) { return !f.date; }).length;
    if (sj && (b.justificatif.actif || u('justificatif'))) m.push('Justificatifs : non contrôlés sur ' + pl(sj, 'ligne') + ', le fichier importé n\'a pas de colonne « justificatif ».');
    var sc = uniq(E.lignes.map(function (f) { return f.cle + '|' + f.mois; })).filter(function (k) { return !(E.ca[k] > 0); }).length;
    if (sc && (b.part_ca.actif || u('part_ca'))) m.push('Part du CA : non contrôlée pour ' + sc + ' note' + (sc > 1 ? 's mensuelles' : ' mensuelle') + ', faute de CA. Importez-le dans « Fichiers ».');
    if (sd) m.push('Contrôles par date : impossibles sur ' + pl(sd, 'ligne') + ' sans date lisible.');
    return m.length ? '<section class="boite"><h2>Contrôles incomplets</h2><ul>' + m.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></section>' : '';
  }

  // ---------- Règles ----------
  var EXEMPLES = ['Maximum 25 € par repas', 'Pas de taxi le week-end', 'Pas plus de 300 € de frais par mois', 'Maximum 2 taxis par semaine', 'Interdire les amendes', 'Les repas n\'ont pas besoin de justificatif'];
  function effet(r) {
    if (!E.lignes.length) return 'Importez un fichier pour voir son effet.';
    var copie = E.lignes.map(function (f) { return Object.assign({}, f); }), autres = E.regles.filter(function (x) { return x.id !== r.id; });
    if (r.type === 'exemption') {
      var n = function (g) { M.controler(copie, { base: E.base, ca: E.ca, regles: g }); return copie.reduce(function (t, f) { return t + f.anomalies.length; }, 0); };
      var d = n(autres) - n(autres.concat([r])); return d ? 'Sur vos données : ' + pl(d, 'signalement') + ' en moins.' : 'Sur vos données : aucun signalement concerné.';
    }
    var res = M.controler(copie, { base: E.base, ca: E.ca, regles: [r] }), k = 'r:' + r.id;
    var li = copie.filter(function (f) { return f.anomalies.some(function (a) { return a.code === k; }); }).length, al = res.alertes.filter(function (a) { return a.code === k; }).length;
    return 'Sur vos données : ' + (li || al ? [li ? pl(li, 'ligne') + ' signalée' + (li > 1 ? 's' : '') : '', al ? pl(al, 'alerte') + ' par consultant' : ''].filter(Boolean).join(', ') : 'rien à signaler') + '.';
  }
  function vueRegles() {
    var b = M.reglagesBase(E.base);
    var h = '<section class="boite"><h2>' + (V.edite ? 'Modifier la règle' : 'Ajouter une règle') + '</h2><p class="note">Écrivez-la en français, une règle par ligne. L\'application montre ce qu\'elle a compris avant de l\'appliquer.</p>' +
      '<form data-form="lire"><textarea id="texte" aria-label="Règle à ajouter" maxlength="2000" placeholder="Par exemple : maximum 25 € par repas, sauf le week-end">' + esc(V.texte) + '</textarea>' +
      '<div class="exemples" aria-label="Exemples">' + EXEMPLES.map(function (x) { return '<button type="button" data-a="exemple">' + esc(x) + '</button>'; }).join('') + '</div>' +
      '<button class="btn">Vérifier la règle</button>' + (V.edite ? ' <button class="btn btn--clair" type="button" data-a="fin-edition">Annuler</button>' : '') + '</form>';
    if (V.lues) {
      h += V.lues.map(function (r, i) {
        if (!r.ok) return '<div class="lu lu--ko"><h3>« ' + esc(r.texte) + ' »</h3><p class="ano ano--haute">Pas comprise, elle ne sera pas ajoutée.</p><p class="note">' + esc(r.erreur) + '</p></div>';
        return '<div class="lu"><h3>« ' + esc(r.texte) + ' »</h3><p>' + esc(r.compris) + '.</p>' + r.avertissements.map(function (a) { return '<p class="ano ano--moyenne">' + esc(a) + '</p>'; }).join('') + '<p class="note">' + esc(effet(r)) + '</p>' +
          (r.type === 'exemption' ? '' : '<label class="case"><input type="checkbox" data-grave="' + i + '"' + (r.niveau === 'haute' ? ' checked' : '') + '> Anomalie grave</label>') + '</div>';
      }).join('');
      var ok = V.lues.filter(function (r) { return r.ok; }).length;
      if (ok) h += '<div class="actions"><button class="btn" type="button" data-a="ajouter">' + (V.edite ? 'Enregistrer' : ok > 1 ? 'Ajouter les ' + ok + ' règles' : 'Ajouter cette règle') + '</button></div>';
    }
    h += '</section><section class="boite"><h2>Règles écrites (' + E.regles.length + ')</h2>' + (E.regles.length ? E.regles.map(function (r) {
      var on = r.actif !== false;
      return '<div class="regle' + (on ? '' : ' regle--off') + '"><input type="checkbox" data-regle="' + esc(r.id) + '" aria-label="Activer : ' + esc(r.texte) + '"' + (on ? ' checked' : '') + '><div><h3>' + esc(r.texte) + (r.niveau === 'haute' && r.type !== 'exemption' ? ' <span class="puce puce--haute">grave</span>' : '') + '</h3><p class="note">' + esc(r.compris) + '.</p>' +
        '<div class="actions"><button class="lien" type="button" data-a="editer" data-id="' + esc(r.id) + '">Modifier</button>' + (V.confirme === r.id ? '<span>Supprimer cette règle ?</span><button class="lien" type="button" data-a="supprimer" data-id="' + esc(r.id) + '">Oui, supprimer</button><button class="lien" type="button" data-a="confirme" data-id="">Non</button>' : '<button class="lien" type="button" data-a="confirme" data-id="' + esc(r.id) + '">Supprimer</button>') + '</div></div></div>';
    }).join('') : '<p class="note">Aucune pour l\'instant.</p>') + '</section>';
    h += '<section class="boite"><h2>Contrôles de base</h2><p class="note">Les mêmes que chez HT Portage. Les seuils se modifient ici.</p>' + M.BASE.map(function (x) {
      var s = b[x.code], t = esc(x.texte).replace(/\{(\w)\}/g, function (_, k) { return '<input type="number" min="0.1" step="any" data-base="' + x.code + '" data-p="' + k + '" value="' + s.p[k] + '" aria-label="Seuil : ' + esc(x.titre) + '">'; });
      return '<div class="regle' + (s.actif ? '' : ' regle--off') + '"><input type="checkbox" data-base-actif="' + x.code + '" aria-label="Activer : ' + esc(x.titre) + '"' + (s.actif ? ' checked' : '') + '><div><h3>' + esc(x.titre) + '</h3><p class="note">' + t + '</p></div></div>';
    }).join('') + '</section>';
    return h;
  }

  // ---------- Fichiers ----------
  function vueDonnees() {
    if (V.imp) return vueImport();
    var nca = Object.keys(E.ca).length;
    return depot() + (E.imports.length ? '<section class="boite"><h2>Fichiers importés</h2><div class="tab"><table><thead><tr><th>Fichier</th><th>Importé le</th><th>Contenu</th></tr></thead><tbody>' + E.imports.slice().reverse().map(function (i) { return '<tr><td>' + esc(i.nom) + '</td><td class="d">' + esc(M.dateFr(i.le)) + '</td><td>' + esc(i.quoi) + '</td></tr>'; }).join('') + '</tbody></table></div></section>' : '') +
      '<section class="boite"><h2>CA mensuel</h2><p class="note">Il sert au contrôle « part du CA ». Fichier attendu : consultant, mois, CA HT. ' + (nca ? 'CA connu pour ' + pl(nca, 'note') + ' mensuelle' + (nca > 1 ? 's' : '') + '.' : 'Aucun CA importé.') + '</p><button class="btn btn--clair" type="button" data-a="choisir-ca">Importer le CA</button></section>' +
      '<section class="boite"><h2>Sauvegarde</h2><p class="note">Tout est déjà enregistré dans la base. La sauvegarde est une copie de secours. Reprendre une sauvegarde remplace les données actuelles pour tout le monde. Elle contient des données de salariés : rangez-la en lieu sûr.</p><div class="actions"><button class="btn btn--clair" type="button" data-a="sauver">Télécharger une sauvegarde</button><button class="btn btn--clair" type="button" data-a="restaurer">Reprendre une sauvegarde</button>' +
      (V.confirme === 'effacer' ? '<span>Effacer les frais, les règles et les validations, pour tout le monde ?</span><button class="lien" type="button" data-a="effacer">Oui, tout effacer</button><button class="lien" type="button" data-a="confirme" data-id="">Non</button>' : '<button class="lien" type="button" data-a="confirme" data-id="effacer">Tout effacer</button>') + '</div>' + (V.message ? '<p class="ano ano--haute" role="alert">' + esc(V.message) + '</p>' : '') + '</section>';
  }
  function preparer(sorte) {
    var best = null; V.imp.feuilles.forEach(function (f, i) { var a = I.analyser(f, sorte); if (!best || a.n > best.a.n) best = { i: i, a: a }; });
    V.imp.sorte = sorte; V.imp.i = best.i; V.imp.entete = best.a.ligne; V.imp.map = best.a.map;
  }
  function vueImport() {
    var p = V.imp; if (p.erreur) return '<section class="boite"><h2>' + esc(p.nom) + '</h2><p class="ano ano--haute">' + esc(p.erreur) + '</p><div class="actions"><button class="btn btn--clair" type="button" data-a="fin-import">Retour</button></div></section>';
    var f = p.feuilles[p.i], titres = f.lignes[p.entete] || [], ch = I.CHAMPS[p.sorte];
    var manque = ch.filter(function (c) { return c[2] && p.map[c[0]] == null; });
    var h = '<section class="boite"><h2>' + esc(p.nom) + '</h2><p class="note">Vérifiez que chaque information vient de la bonne colonne.</p><div class="grille">' +
      select('i-sorte', 'Contenu', [['frais', 'Notes de frais'], ['ca', 'CA mensuel']], p.sorte) + (p.feuilles.length > 1 ? select('i-feuille', 'Feuille', p.feuilles.map(function (x, i) { return [String(i), x.nom]; }), String(p.i)) : '') +
      ch.map(function (c) { return select('i-' + c[0], c[1] + (c[2] ? ' (obligatoire)' : ''), [['', 'Aucune colonne']].concat(titres.map(function (t, i) { return [String(i), String(t).trim() || 'Colonne ' + (i + 1)]; })), p.map[c[0]] == null ? '' : String(p.map[c[0]])).replace('<select ', '<select data-col="' + c[0] + '" '); }).join('') + '</div>';
    if (manque.length) return h + '<p class="ano ano--haute">Colonne à indiquer : ' + esc(manque.map(function (c) { return c[1].toLowerCase(); }).join(', ')) + '.</p><div class="actions"><button class="btn" disabled>Importer</button><button class="btn btn--clair" type="button" data-a="fin-import">Annuler</button></div></section>';
    var c = p.res = I.convertir(f, p.entete, p.map, p.sorte), l = c.lignes, av = [];
    if (p.sorte === 'frais') {
      var rem = I.fusionner(E.lignes, l).remplacees;
      if (rem) av.push('Ce fichier remplace ' + pl(rem, 'ligne') + ' déjà importée' + (rem > 1 ? 's' : '') + ' : mêmes consultants, mêmes mois. Il doit donc contenir les notes complètes de ces mois.');
      if (p.map.mois == null) av.push('Pas de mois de la note : le mois de la dépense est utilisé, et les dépenses anciennes ne peuvent pas être repérées.');
      if (c.moisRepris) av.push(pl(c.moisRepris, 'ligne') + ' avec un mois de note illisible : le mois de la dépense est utilisé.');
      if (p.map.justificatif == null) av.push('Pas de colonne « justificatif » : ce contrôle ne pourra pas se faire.');
      if (c.sansDate) av.push(pl(c.sansDate, 'ligne') + ' sans date lisible : les contrôles par date ne s\'y appliqueront pas.');
    }
    if (c.repris) av.push(pl(c.repris, 'ligne') + ' sans nom : le consultant de la ligne au-dessus est repris.');
    if (c.rejets.length) av.push(pl(c.rejets.length, 'ligne') + ' du fichier non importée' + (c.rejets.length > 1 ? 's' : '') + ' : ' + c.rejets.slice(0, 8).map(function (r) { return 'ligne ' + r[0] + ' (' + r[1] + ')'; }).join(', ') + (c.rejets.length > 8 ? '…' : '') + '.');
    h += '<p><strong>' + pl(l.length, 'ligne') + (p.sorte === 'frais' ? ', ' + eur(M.somme(l)) + ' TTC' : ', ' + eur(l.reduce(function (t, x) { return t + x.ca; }, 0)) + ' HT') + ', ' + pl(uniq(l.map(function (x) { return x.cle; })).length, 'consultant') + '</strong></p>' + (av.length ? '<ul class="ano ano--moyenne">' + av.map(function (a) { return '<li>' + esc(a) + '</li>'; }).join('') + '</ul>' : '');
    h += '<div class="tab"><table><thead><tr>' + (p.sorte === 'frais' ? '<th>Consultant</th><th>Mois</th><th>Date</th><th>Type</th><th>Motif</th><th class="n">TTC</th>' : '<th>Consultant</th><th>Mois</th><th class="n">CA HT</th>') + '</tr></thead><tbody>' + l.slice(0, 5).map(function (x) { return p.sorte === 'frais' ? '<tr><td>' + esc(x.qui) + '</td><td>' + esc(libMois(x.mois)) + '</td><td>' + esc(M.dateFr(x.date)) + '</td><td>' + esc(x.type) + '</td><td>' + esc(x.motif) + '</td><td class="n">' + eur(x.ttc) + '</td></tr>' : '<tr><td>' + esc(x.qui) + '</td><td>' + esc(libMois(x.mois)) + '</td><td class="n">' + eur(x.ca) + '</td></tr>'; }).join('') + '</tbody></table></div>';
    return h + '<div class="actions"><button class="btn" type="button" data-a="importer"' + (l.length ? '' : ' disabled') + '>Importer</button><button class="btn btn--clair" type="button" data-a="fin-import">Annuler</button></div></section>';
  }
  function recevoir(fichier, sorte) {
    if (!fichier) return;
    if (demo) finDemo();
    V.onglet = 'donnees'; V.imp = { nom: fichier.name };
    fichier.arrayBuffer().then(function (b) {
      V.imp.feuilles = I.ouvrir(b, fichier.name);
      if (!V.imp.feuilles.length) throw new Error('vide');
      preparer(sorte || 'frais');
    }).catch(function () { V.imp = { nom: fichier.name, erreur: 'Ce fichier n\'a pas pu être lu. Enregistrez-le en .xlsx ou .csv, sans mot de passe, puis réessayez.' }; }).then(afficher);
  }
  function auj() { var d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function telecharger(contenu, nom, type) { var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([contenu], { type: type })); a.download = nom; a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000); }
  function finDemo() { demo = false; E = reel || vide(); reel = null; recalculer(); }
  function exporter() {
    var c = choix(), D = function (iso) { return iso ? new Date(iso + 'T00:00:00Z') : ''; }, t = function (l) { return l.map(function (a) { return a.texte; }).join(' ; '); };
    var a = [['Consultant', 'Mois de la note', 'Date', 'Type', 'Motif', 'Montant TTC', 'Gravité', 'À vérifier']].concat(trierAVerifier(c.l.filter(function (f) { return f.anomalies.length; })).map(function (f) { return [f.qui, libMois(f.mois), D(f.date), f.type, f.motif, f.ttc, haute(f.anomalies) ? 'Grave' : 'À vérifier', t(f.anomalies)]; }));
    var b = [['Consultant', 'Mois', 'Gravité', 'Alerte']].concat(c.al.filter(function (x) { return !x.validee; }).map(function (x) { return [x.qui, libMois(x.mois), x.niveau === 'haute' ? 'Grave' : 'À vérifier', x.texte]; }));
    var wb = XLSX.utils.book_new(), s1 = XLSX.utils.aoa_to_sheet(a, { UTC: true, dateNF: 'dd/mm/yyyy' }), s2 = XLSX.utils.aoa_to_sheet(b);
    s1['!cols'] = [24, 17, 12, 22, 34, 13, 12, 70].map(function (w) { return { wch: w }; }); s2['!cols'] = [24, 17, 12, 90].map(function (w) { return { wch: w }; }); s1['!autofilter'] = { ref: 'A1:H' + a.length };
    XLSX.utils.book_append_sheet(wb, s1, 'Lignes'); XLSX.utils.book_append_sheet(wb, s2, 'Alertes');
    telecharger(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }), 'Frais BSL a verifier ' + (V.mois || V.annee) + '.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  }

  // ---------- Accès (administrateur) ----------
  function vueAcces() {
    return (demandes.length ? '<section class="boite"><h2>Demandes à valider (' + demandes.length + ')</h2><p class="note">Une personne acceptée voit toutes les notes de frais.</p>' + demandes.map(function (d) {
      return '<div class="regle"><div><h3>' + esc(d.nom) + '</h3><p class="note">' + esc(d.email) + ', demande du ' + esc(M.dateFr(d.cree_le.slice(0, 10))) + '</p><div class="actions"><button class="btn btn--mini" type="button" data-a="acces-accepter" data-id="' + esc(d.email) + '">Accepter</button><button class="btn btn--clair btn--mini" type="button" data-a="acces-refuser" data-id="' + esc(d.email) + '">Refuser</button></div></div></div>'; }).join('') + '</section>' : '') +
      '<section class="boite"><h2>Donner un accès</h2><p class="note">La personne reçoit un e-mail pour choisir son mot de passe, puis elle active le code de sécurité sur son téléphone. Elle voit toutes les notes de frais.</p><form class="barre" data-form="acces"><label class="champ">Nom<input type="text" id="a-nom" maxlength="100"></label><label class="champ">E-mail<input type="email" id="a-email" required></label><button class="btn">Ajouter et envoyer l\'e-mail</button></form>' +
      (V.message ? '<p class="ano' + (V.messageKo ? ' ano--haute' : ' ok') + '" role="status">' + esc(V.message) + '</p>' : '') + '</section><section class="boite"><h2>Personnes autorisées (' + equipe.length + ')</h2>' + equipe.map(function (p) {
        var q = V.confirme.split('|'), c = q[1] === p.email ? q[0] : '';
        return '<div class="regle"><div><h3>' + esc(p.nom || p.email) + (p.admin ? ' <span class="puce puce--moyenne">administrateur</span>' : '') + '</h3><p class="note">' + esc(p.email) + '</p>' + (p.email === moi.email ? '' : '<div class="actions">' +
          (c ? '<span>' + (c === 'retirer' ? 'Retirer cet accès ?' : 'Effacer son code ? Il devra en activer un nouveau.') + '</span><button class="lien" type="button" data-a="acces-' + c + '" data-id="' + esc(p.email) + '">Oui</button><button class="lien" type="button" data-a="confirme" data-id="">Non</button>' :
            '<button class="lien" type="button" data-a="confirme" data-id="reinit|' + esc(p.email) + '">Téléphone perdu : réinitialiser le code</button><button class="lien" type="button" data-a="confirme" data-id="retirer|' + esc(p.email) + '">Retirer l\'accès</button>') + '</div>') + '</div></div>';
      }).join('') + '</section>';
  }
  async function lireEquipe() { var r = await BSL.db.from('bsl_equipe').select('email, nom, admin').order('nom'); if (r.error) throw r.error; equipe = r.data; var q = await BSL.db.from('bsl_demandes').select('email, nom, cree_le').order('cree_le'); demandes = q.data || []; }
  async function agirAcces(corps, ok) {
    V.message = 'En cours…'; V.messageKo = false; V.confirme = ''; afficher();
    try { var d = await BSL.fonction(corps); await lireEquipe(); V.message = d.envoye === false ? 'Accès ouvert, mais l\'e-mail n\'est pas parti. La personne peut demander son lien sur la page de connexion.' : ok; V.messageKo = d.envoye === false; } catch (e) { V.message = e.message; V.messageKo = true; }
    afficher();
  }

  // ---------- Actions ----------
  var sorteChoisie = 'frais';
  var A = {
    sortir: function () { if (enCours) return; BSL.sortir(); }, recharger: function () { location.reload(); }, reessayer: function () { enregistrer(); },
    'acces-accepter': function (e) { agirAcces({ action: 'accepter', email: e }, 'Accès ouvert. Un e-mail vient d\'être envoyé à ' + e + '.'); }, 'acces-refuser': function (e) { agirAcces({ action: 'refuser', email: e }, 'Demande refusée.'); },
    'acces-retirer': function (e) { agirAcces({ action: 'retirer', email: e }, 'Accès retiré.'); }, 'acces-reinit': function (e) { agirAcces({ action: 'reinit_mfa', email: e }, 'Code effacé. Un nouveau sera demandé à la prochaine connexion.'); },
    'reprendre-ancien': async function () { if (demo) finDemo(); E = Object.assign(vide(), ancien); change(); await enregistrer(); if (!panne) { ancien = null; indexedDB.deleteDatabase('bsl-frais'); } afficher(); },
    choisir: function () { sorteChoisie = 'frais'; $('#fichier').click(); }, 'choisir-ca': function () { sorteChoisie = 'ca'; $('#fichier').click(); },
    demo: function () { reel = E; demo = true; E = Object.assign(vide(), { lignes: EXEMPLE.lignes.map(function (f) { return Object.assign({}, f); }), ca: EXEMPLE.ca, regles: reel.regles.slice(), base: JSON.parse(JSON.stringify(reel.base)) }); V.onglet = 'controle'; recalculer(); afficher(); },
    'fin-demo': function () { finDemo(); V.onglet = 'controle'; V.qui = V.mois = ''; afficher(); },
    voir: function (id) { V.qui = id; V.max = 100; afficher(); scrollTo(0, 0); }, plus: function () { V.max += 200; afficher(); }, exporter: exporter,
    valider: function (id) { V.valider = id; afficher(); var n = $('#note'); if (n) n.focus(); }, 'fermer-valider': function () { V.valider = ''; afficher(); },
    devalider: function (id) { delete E.valides[id]; change(); },
    exemple: function (_, b) { var t = $('#texte').value.trim(); V.texte = (t ? t + '\n' : '') + b.textContent; V.lues = null; afficher(); $('#texte').focus(); },
    ajouter: function () {
      var ok = V.lues.filter(function (r) { return r.ok; }), i = V.edite ? E.regles.findIndex(function (r) { return r.id === V.edite; }) : -1;
      ok.forEach(function (r) { r.actif = true; r.le = auj(); });
      if (i >= 0) E.regles.splice.apply(E.regles, [i, 1].concat(ok)); else E.regles = E.regles.concat(ok);
      // Les règles non comprises restent dans la zone de saisie, à reformuler
      var reste = V.lues.filter(function (r) { return !r.ok; }); V.texte = reste.map(function (r) { return r.texte; }).join('\n'); V.lues = reste.length ? reste : null; V.edite = null; change();
    },
    editer: function (id) { V.edite = id; V.lues = null; V.texte = E.regles.find(function (r) { return r.id === id; }).texte; afficher(); scrollTo(0, 0); $('#texte').focus(); },
    'fin-edition': function () { V.edite = V.lues = null; V.texte = ''; afficher(); },
    confirme: function (id) { V.confirme = id; afficher(); },
    supprimer: function (id) { E.regles = E.regles.filter(function (r) { return r.id !== id; }); V.confirme = ''; if (V.edite === id) A['fin-edition'](); change(); },
    'fin-import': function () { V.imp = null; afficher(); },
    importer: function () {
      var p = V.imp, l = p.res.lignes, noms = pl(l.length, 'ligne');
      if (p.sorte === 'ca') { var vu = {}; l.forEach(function (x) { var k = x.cle + '|' + x.mois; E.ca[k] = (vu[k] ? E.ca[k] : 0) + x.ca; vu[k] = 1; }); E.imports.push({ nom: p.nom, le: auj(), quoi: 'CA mensuel, ' + noms }); }
      else { E.lignes = I.fusionner(E.lignes, l).lignes; E.imports.push({ nom: p.nom, le: auj(), quoi: 'Frais, ' + noms }); V.mois = l.map(function (f) { return f.mois; }).sort().pop(); V.annee = V.mois.slice(0, 4); V.qui = ''; V.onglet = 'controle'; }
      V.imp = null; change(); scrollTo(0, 0);
    },
    sauver: function () { telecharger(JSON.stringify(propre()), 'Sauvegarde frais BSL ' + auj() + '.json', 'application/json'); },
    restaurer: function () { $('#sauvegarde').click(); },
    effacer: function () { if (demo) finDemo(); E = vide(); V.confirme = ''; change(); }
  };
  document.addEventListener('click', function (e) {
    var o = e.target.closest('[data-onglet]'), b = e.target.closest('[data-a]');
    if (o) { V.onglet = o.dataset.onglet; if (V.onglet === 'acces') lireEquipe().then(afficher, function () { /* la liste déjà chargée reste affichée */ }); V.imp = null; V.confirme = V.message = ''; afficher(); scrollTo(0, 0); }
    else if (b) A[b.dataset.a](b.dataset.id || '', b);
  });
  document.addEventListener('submit', function (e) {
    e.preventDefault(); var f = e.target.dataset.form;
    if (f === 'valider') { E.valides[V.valider] = { le: auj(), note: $('#note').value.trim() }; V.valider = ''; change(); }
    if (f === 'acces') { var ma = $('#a-email').value.trim(); if (!$('#a-email').checkValidity()) { V.message = 'Indiquez une adresse e-mail valide.'; V.messageKo = true; afficher(); return; } agirAcces({ action: 'ajouter', email: ma, nom: $('#a-nom').value.trim() }, 'Accès ouvert. Un e-mail vient d\'être envoyé à ' + ma + '.'); }
    if (f === 'lire') { V.texte = $('#texte').value; V.lues = M.lireRegles(V.texte, consultants()); V.lues.forEach(function (r) { r.id = (self.crypto && crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2)); }); if (V.edite && V.lues.length === 1) V.lues[0].id = V.edite; if (!V.lues.length) V.lues = null; afficher(); }
  });
  document.addEventListener('input', function (e) { if (e.target.id === 'texte') V.texte = e.target.value; });
  document.addEventListener('change', function (e) {
    var t = e.target, d = t.dataset;
    if (t.id === 'fichier') { recevoir(t.files[0], sorteChoisie); t.value = ''; }
    else if (t.id === 'sauvegarde') {
      var fi = t.files[0]; t.value = ''; if (!fi) return;
      fi.text().then(function (x) {
        var s = JSON.parse(x), l = s && s.v === 1 && Array.isArray(s.lignes) && Array.isArray(s.regles) && s.lignes.every(function (f) { return typeof f.cle === 'string' && /^\d{4}-\d\d$/.test(f.mois) && typeof f.ttc === 'number'; });
        if (!l) throw 0; if (demo) finDemo();
        var avant = E; E = Object.assign(vide(), s); try { recalculer(); } catch (z) { E = avant; recalculer(); throw z; }
        V.message = ''; V.onglet = 'controle'; change();
      }).catch(function () { V.message = 'Ce fichier n\'est pas une sauvegarde de cette application. Rien n\'a été changé.'; afficher(); });
    }
    else if (t.id === 'f-annee') { V.annee = t.value; V.mois = ''; V.max = 100; afficher(); } else if (t.id === 'f-mois') { V.mois = t.value; V.max = 100; afficher(); }
    else if (t.id === 'f-qui') { V.qui = t.value; V.max = 100; afficher(); } else if (t.id === 'f-seul') { V.seulement = t.checked; V.max = 100; afficher(); }
    else if (t.id === 'i-sorte') { preparer(t.value); afficher(); }
    else if (t.id === 'i-feuille') { V.imp.i = Number(t.value); var a = I.analyser(V.imp.feuilles[V.imp.i], V.imp.sorte); V.imp.entete = a.ligne; V.imp.map = a.map; afficher(); }
    else if (d.col) { if (t.value === '') delete V.imp.map[d.col]; else V.imp.map[d.col] = Number(t.value); afficher(); }
    else if (d.grave) V.lues[Number(d.grave)].niveau = t.checked ? 'haute' : 'moyenne';
    else if (d.regle) { E.regles.find(function (r) { return r.id === d.regle; }).actif = t.checked; change(); }
    else if (d.baseActif || d.base) { E.base = M.reglagesBase(E.base); if (d.baseActif) E.base[d.baseActif].actif = t.checked; else if (Number(t.value) > 0) E.base[d.base].p[d.p] = Number(t.value); change(); }
  });
  ['dragover', 'dragleave', 'drop'].forEach(function (n) {
    document.addEventListener(n, function (e) { e.preventDefault(); var z = $('[data-depot]'); if (z) z.classList.toggle('depot--sur', n === 'dragover'); if (n === 'drop' && e.dataTransfer.files[0]) recevoir(e.dataTransfer.files[0], 'frais'); });
  });

  (async function () {
    try {
      if (BSL.perime()) return BSL.sortir('expire');
      if (await BSL.niveau() !== 'aal2') return location.replace('connexion.html');
      var m = await BSL.db.rpc('bsl_est_membre'); if (m.error) throw m.error;
      moi.email = (await BSL.db.auth.getSession()).data.session.user.email.toLowerCase();
      if (m.data !== true) { page.innerHTML = '<section class="boite"><h2>Accès non autorisé</h2><p>L\'adresse ' + esc(moi.email) + ' n\'a pas accès à cette application. Demandez-le à l\'administrateur.</p><button class="btn" type="button" data-a="sortir">Se déconnecter</button></section>'; return; }
      await Promise.all([charger(), lireEquipe()]);
    } catch (e) {
      // Ne jamais afficher une application vide quand la lecture a échoué
      page.innerHTML = '<section class="boite"><h2>Chargement impossible</h2><p>La base n\'a pas répondu. Vérifiez votre connexion.</p><div class="actions"><button class="btn" type="button" data-a="recharger">Réessayer</button><button class="lien" type="button" data-a="sortir">Se déconnecter</button></div></section>'; return;
    }
    moi.admin = equipe.some(function (p) { return p.email === moi.email && p.admin; });
    if (!E.lignes.length && !E.regles.length) ancien = await lireAncien();
    $('nav').hidden = false; $('[data-onglet=acces]').hidden = !moi.admin;
    if (moi.admin && location.hash === '#acces') V.onglet = 'acces';
    BSL.surveiller(function () { return !enCours && !panne; });
    addEventListener('beforeunload', function (e) { if (enCours || panne) e.preventDefault(); });
    recalculer(); afficher();
  })();
})();
