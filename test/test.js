// node test/test.js
var A = require('assert'), M = require('../js/moteur.js'), I = require('../js/import.js'), X = require('../vendor/xlsx.full.min.js');
var n = 0; function t(nom, f) { f(); n++; }
var L = function (o) { return Object.assign({ id: String(Math.random()), qui: 'Paul MARTIN', cle: 'martin paul', mois: '2026-11', date: '2026-11-10', type: 'Restaurant', motif: 'Mission', ttc: 20, justificatif: true }, o); };
var codes = function (f) { return f.anomalies.map(function (a) { return a.code; }).sort().join(','); };
var C = [{ cle: 'martin paul', qui: 'Paul MARTIN' }, { cle: 'durand paul', qui: 'Paul DURAND' }];
var seul = function () { var o = {}; M.BASE.forEach(function (b) { o[b.code] = { actif: false }; }); return o; };
function regle(txt, lignes, ca) { var r = M.lireRegle(txt, C); A(r.ok, txt + ' : ' + r.erreur); r.id = 'x'; var z = M.controler(lignes, { base: seul(), regles: [r], ca: ca }); return lignes.map(function (f) { return f.anomalies.length ? 1 : 0; }).join('') + (z.alertes.length ? '+' + z.alertes.length : ''); }

t('montants', function () { var l = [L({ type: 'Divers', ttc: 149.99 }), L({ type: 'Divers', ttc: 150 }), L({ type: 'Hôtel', ttc: 499 }), L({ type: 'Hôtel', ttc: 500 })]; M.controler(l); A.deepEqual(l.map(codes), ['', 'montant', '', 'montant']); A.equal(l[3].anomalies[0].niveau, 'haute'); });
t('week-end et férié', function () { var l = [L({ date: '2026-11-14' }), L({ date: '2026-11-11' }), L({ date: '2026-04-06', mois: '2026-04' }), L({ date: '2026-11-14', type: 'Taxi' })]; M.controler(l); A.deepEqual(l.map(codes), ['weekend', 'weekend', 'weekend', '']); });
t('repas, doublon', function () { var l = [L({ ttc: 20 }), L({ ttc: 20 }), L({ ttc: 21, date: '2026-11-12' })]; M.controler(l); A.deepEqual(l.map(codes), ['doublon,repas_jour', 'doublon,repas_jour', '']); });
t('habituel', function () { var l = [3, 4, 5, 6].map(function (d, i) { return L({ date: '2026-11-0' + d, ttc: i === 3 ? 24 : 20 }); }); M.controler(l); A.deepEqual(l.map(codes), ['', '', '', 'habituel']); });
t('matériel', function () { var l = [L({ type: 'Divers', motif: 'Ordinateur portable', ttc: 1500, date: '2026-01-06' }), L({ type: 'Téléphone', motif: 'Achat iPhone', ttc: 100 }), L({ type: 'Téléphone', motif: 'Forfait mobile', ttc: 20 })]; M.controler(l); A.deepEqual(l.map(function (f) { return f.cat; }), ['materiel', 'materiel', 'telecom']); A(/materiel,materiel/.test(codes(l[0]))); A.equal(codes(l[1]), 'materiel'); });
t('justificatif, motif, ancien', function () { var l = [L({ justificatif: false }), L({ type: 'Taxi', justificatif: false }), L({ type: 'Taxi', justificatif: null, date: '2026-11-11' }), L({ type: 'Taxi', motif: ' ', date: '2026-07-31' }), L({ type: 'Frais / km', date: '2026-08-03' })]; M.controler(l); A.deepEqual(l.map(codes), ['', 'justificatif', '', 'ancien,motif', '']); });
t('part du CA et hausse', function () { var l = [L({ mois: '2026-09', ttc: 100, type: 'Taxi' }), L({ mois: '2026-10', ttc: 100, type: 'Taxi' }), L({ ttc: 151, type: 'Parking' })]; var r = M.controler(l, { ca: { 'martin paul|2026-11': 1000 } }); A.deepEqual(r.alertes.map(function (a) { return a.code; }), ['hausse', 'part_ca']); });
t('validation', function () { var l = [L({ type: 'Taxi', ttc: 600 })], v = {}; v[l[0].id] = { le: '2026-12-29' }; M.controler(l, { valides: v }); A.equal(l[0].anomalies.length, 0); A.equal(l[0].anomaliesValidees.length, 1); });

t('règles écrites', function () {
  A.equal(regle('Maximum 25 € par repas', [L({ ttc: 25 }), L({ ttc: 25.01 }), L({ ttc: 90, type: 'Taxi' })]), '010');
  A.equal(regle('Les repas doivent être inférieurs à 25 €', [L({ ttc: 24 }), L({ ttc: 25 })]), '01');
  A.equal(regle('Il faut signaler les repas à partir de 20 €', [L({ ttc: 19 }), L({ ttc: 20 })]), '01');
  A.equal(regle('Pas de taxi le week-end', [L({ type: 'Taxi', date: '2026-11-14' }), L({ type: 'Taxi' }), L({ date: '2026-11-14' })]), '100');
  A.equal(regle('Pas plus de 300 € de frais par mois', [L({ ttc: 200 }), L({ ttc: 101 }), L({ ttc: 300, cle: 'durand paul' })]), '000+1');
  A.equal(regle('Maximum 2 taxis par semaine', ['09', '10', '11', '16'].map(function (d) { return L({ type: 'Taxi', date: '2026-11-' + d }); })), '0000+1');
  A.equal(regle('Plus d\'un repas par jour', [L(), L(), L({ date: '2026-11-12' })]), '110');
  A.equal(regle('2 repas le même jour, c\'est interdit', [L(), L(), L({ date: '2026-11-12' })]), '110');
  A.equal(regle('Justificatif obligatoire au-dessus de 20 €, même pour les repas', [L({ justificatif: false, ttc: 21 }), L({ justificatif: false }), L({ ttc: 50 }), L({ justificatif: null, ttc: 50 })]), '1000');
  A.equal(regle('Interdire les amendes', [L({ type: 'Divers', motif: 'Amende stationnement' }), L()]), '10');
  A.equal(regle('Maximum 100 € par hôtel, sauf Paul Martin', [L({ type: 'Hôtel', ttc: 120 }), L({ type: 'Hôtel', ttc: 120, cle: 'durand paul' })]), '01');
  A.equal(regle('Signaler les frais supérieurs à 10 % du CA', [L({ ttc: 101 })], { 'martin paul|2026-11': 1000 }), '0+1');
  A.equal(regle('Dépenses de plus de 60 jours avant la note', [L({ date: '2026-09-01' }), L({ date: '2026-09-03' })]), '10');
  A.equal(regle('Pas plus de 2 écrans sur 12 mois', ['2026-01-10', '2026-05-10', '2026-11-10', '2027-06-10'].map(function (d) { return L({ type: 'Divers', motif: 'Écran', date: d, mois: d.slice(0, 7) }); })), '0010');
});
t('exemption', function () { var r = M.lireRegle('Ne pas signaler les repas le week-end pour Paul Durand', C); r.id = 'e'; var l = [L({ date: '2026-11-14' }), L({ date: '2026-11-14', cle: 'durand paul', ttc: 600 })]; M.controler(l, { regles: [r] }); A.deepEqual(l.map(codes), ['weekend', 'montant']); });
t('règles refusées plutôt que devinées', function () { ['Repas à 25 €', 'Plus de 3 taxis', 'N\'accepter que les trains', 'Pas de frais avant le 1er mars', 'Entre 20 € et 30 € par repas', 'Frais de plus de 10 %', 'Pas de repas avec les taxis'].forEach(function (x) { A(!M.lireRegle(x, C).ok, x); }); });

t('dates, mois, montants', function () {
  A.deepEqual(['03/11/2026', '3/11/26', '2026-11-03T00:00:00', 46329, '3 novembre 2026', '31/02/2026', 'x'].map(I.lireDate), ['2026-11-03', '2026-11-03', '2026-11-03', '2026-11-03', '2026-11-03', null, null]);
  A.deepEqual(['11/2026', '2026-11', 'Novembre 2026', 'juil. 2026', 'juin 2026', '03/11/2026', 'nov-26'].map(I.lireMois), ['2026-11', '2026-11', '2026-11', '2026-07', '2026-06', '2026-11', '2026-11']);
  A.deepEqual(['1 234,56 €', '1.234,56', '1,234.56', 12.345, '-5,00', 'abc', ''].map(I.lireMontant), [1234.56, 1234.56, 1234.56, 12.35, -5, null, null]);
});
t('fichier Excel et CSV', function () {
  var ws = X.utils.aoa_to_sheet([['Export VSP'], [], ['Nom', 'Prénom', 'Date', 'Mois', 'Type de frais', 'Motif', 'Montant HT', 'Montant TTC', 'Justificatif'], ['MARTIN', 'Paul', 46329, 'novembre 2026', 'Restaurant', 'Repas', 18, 20, 'Oui'], ['', '', 46330, 'novembre 2026', 'Taxi', '', 38, 42, ''], ['Total', '', '', '', '', '', 56, 62, ''], ['DURAND', 'Paul', '', '', 'Taxi', '', 1, 'x', '']]);
  var wb = X.utils.book_new(); X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet([['Lisez-moi']]), 'Info'); X.utils.book_append_sheet(wb, ws, 'Frais');
  var f = I.ouvrir(X.write(wb, { type: 'array', bookType: 'xlsx' }), 'a.xlsx')[1], a = I.analyser(f, 'frais'); A.equal(a.map.ttc, 7); A.equal(a.map.qui, 0); A.equal(a.map.prenom, 1); A.equal(a.map.mois, 3);
  var c = I.convertir(f, a.ligne, a.map, 'frais'); A.equal(c.lignes.length, 2); A.equal(c.repris, 1); A.equal(c.lignes[1].qui, 'Paul MARTIN'); A.equal(c.lignes[1].date, '2026-11-04'); A.equal(c.lignes[1].justificatif, false); A.equal(c.rejets.length, 1);
  var csv = I.ouvrir(Buffer.from('Salari\xe9;Date;Type;Montant TTC\nPaul MARTIN;03/11/2026;Restaurant;"1 020,50"\n', 'latin1'), 'a.csv')[0], b = I.analyser(csv, 'frais'), d = I.convertir(csv, b.ligne, b.map, 'frais').lignes[0]; A.equal(d.date, '2026-11-03'); A.equal(d.ttc, 1020.5); A.equal(d.justificatif, null);
  A.equal(I.fusionner(c.lignes, [d]).remplacees, 2);
});
console.log(n + ' tests réussis');
