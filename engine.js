// Moteur de calcul de "Ma Boutique".
// Tout l'état est recalculé à partir du journal des saisies (événements).
(function (root) {
  'use strict';

  function r0(x) { return Math.round(x || 0); }

  function compute(events) {
    var annules = {};
    events.forEach(function (e) { if (e.type === 'annule') annules[e.ref] = e; });
    var evs = events.filter(function (e) { return e.type !== 'annule' && !annules[e.id]; })
      .slice().sort(function (a, b) { return a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0; });

    // Fusion de doublons : toutes les saisies de l'article « de » passent sur l'article « vers »
    var alias = {};
    evs.forEach(function (e) { if (e.type === 'fusion' && e.de !== e.vers) alias[e.de] = e.vers; });
    function R(id) { var n = 0; while (alias[id] && n++ < 20) id = alias[id]; return id; }
    if (Object.keys(alias).length) {
      evs = evs.map(function (e) {
        if (e.lignes) { var c = {}; for (var k in e) c[k] = e[k]; c.lignes = e.lignes.map(function (l) { var m = {}; for (var j in l) m[j] = l[j]; m.art = R(l.art); return m; }); return c; }
        if (e.type === 'comptageStock') {
          var c2 = {}; for (var k2 in e) c2[k2] = e[k2]; c2.comptes = {};
          Object.keys(e.comptes).forEach(function (id) { var t = R(id); c2.comptes[t] = (c2.comptes[t] || 0) + e.comptes[id]; });
          return c2;
        }
        return e;
      });
    }

    var S = {
      articles: {}, ordreArticles: [], personnes: {}, fournisseurs: {},
      taux: 0.10, base: 'marge',
      dimeDepart: 0, dimeVersee: 0, epargne: 0,
      caisse: { dernier: null, attendu: 0, depuis: { entrees: 0, sorties: 0, ventes: 0 } },
      ventes: [], depenses: [], pertes: [], dimes: [], caisses: [], flux: [], ecartsStock: [], details: {}, fusions: [], comptages: [], groupes: {},
      usage: {}, usagePers: {}, derniereDate: null, annules: annules
    };

    function art(id) { return S.articles[id]; }
    function cashIn(e, m, quoi) { S.caisse.attendu += m; S.flux.push({ ts: e.ts, jour: e.jour, montant: m, quoi: quoi, id: e.id, type: e.type, mode: e.type === 'comptageStock' ? null : (e.mode || 'Espèces'), par: e.par }); }
    function cashOut(e, m, quoi) { S.caisse.attendu -= m; S.flux.push({ ts: e.ts, jour: e.jour, montant: -m, quoi: quoi, id: e.id, type: e.type, mode: e.mode || 'Espèces', par: e.par }); }
    function pers(id) {
      if (!S.personnes[id]) S.personnes[id] = { id: id, nom: '?', solde: 0, histo: [] };
      return newP(S.personnes[id]);
    }
    function fourn(id) {
      if (!S.fournisseurs[id]) S.fournisseurs[id] = { id: id, nom: '?', dette: 0 };
      return S.fournisseurs[id];
    }
    function newP(p) { p.dettes = p.dettes || []; p.avoirs = p.avoirs || []; return p; }
    function recalc(p) {
      var a = 0, b = 0;
      p.dettes.forEach(function (x) { a += x.reste; }); p.avoirs.forEach(function (x) { b += x.reste; });
      p.solde = a - b;
    }
    // Règle les éléments les plus anciens d'abord, en notant sur chacun qui l'a réglé.
    // Renvoie { reste: ce qui dépasse, regle: [ce qui a été réglé] }
    function consume(list, montant, src) {
      var regle = [];
      for (var i = 0; i < list.length && montant > 0.0001; i++) {
        var t = Math.min(list[i].reste, montant); list[i].reste -= t; montant -= t;
        if (src) { list[i].regl = list[i].regl || []; list[i].regl.push({ jour: src.jour, kind: src.kind, mode: src.mode, montant: t, id: src.id, payeur: src.payeur }); }
        regle.push({ jour: list[i].jour, txt: list[i].txt, lignes: list[i].lignes, montant: t, total: list[i].montant });
      }
      for (var j = list.length - 1; j >= 0; j--) if (list[j].reste <= 0.0001) list.splice(j, 1);
      return { reste: montant, regle: regle };
    }
    // Quand la personne doit à la boutique ET que la boutique lui doit, on compense (plus anciens d'abord).
    function compenser(p, e) {
      while (p.dettes.length && p.avoirs.length) {
        var d = p.dettes[0], a = p.avoirs[0], t = Math.min(d.reste, a.reste);
        d.regl = d.regl || []; a.regl = a.regl || [];
        d.regl.push({ jour: e.jour, kind: 'compense', montant: t, avec: { txt: a.txt, jour: a.jour } });
        a.regl.push({ jour: e.jour, kind: 'compense', montant: t, avec: { txt: d.txt, jour: d.jour, lignes: d.lignes } });
        d.reste -= t; a.reste -= t;
        if (d.reste <= 0.0001) p.dettes.shift();
        if (a.reste <= 0.0001) p.avoirs.shift();
      }
    }
    function item(e, txt, m, extra) { var o = { jour: e.jour, ts: e.ts, txt: txt, montant: m, reste: m, id: e.id }; if (extra) for (var k in extra) o[k] = extra[k]; return o; }
    function use(id) { S.usage[id] = (S.usage[id] || 0) + 1; }
    function useP(id) { S.usagePers[id] = (S.usagePers[id] || 0) + 1; }

    // Les articles créés pendant l'utilisation existent dès le départ : une saisie datée
    // avant la création de l'article (saisie en retard) doit quand même le trouver.
    var idsDepart = {};
    evs.forEach(function (e) { if (e.type === 'init') (e.articles || []).forEach(function (a) { idsDepart[a.id] = 1; }); });
    evs.forEach(function (e) {
      if (e.type !== 'article' || idsDepart[e.art.id] || S.articles[e.art.id] || alias[e.art.id]) return;
      var a = S.articles[e.art.id] = { id: e.art.id, nom: e.art.nom || '', cat: e.art.cat || '', unite: e.art.unite || 'Pièce', prix: e.art.prix || 0, stock: 0, cmup: e.art.cmup || 0, seuil: e.art.seuil || 0, archive: false, creeLe: e.jour, creePar: e.par || '' };
      S.ordreArticles.push(a.id);
    });
    // coût saisi à la main pour un article sans achat connu
    evs.forEach(function (e) {
      if (e.type === 'article' && e.art.cmup && S.articles[e.art.id] && !S.articles[e.art.id].cmup) S.articles[e.art.id].cmup = e.art.cmup;
    });
    // coût de départ d'un article créé en cours de route = son premier prix d'achat connu
    evs.forEach(function (e) {
      if (e.type !== 'achat') return;
      e.lignes.forEach(function (l) { var a = S.articles[l.art]; if (a && !a.cmup && l.qte) a.cmup = l.montant / l.qte; });
    });
    evs.forEach(function (e) {
      S.derniereDate = e.jour;
      switch (e.type) {
        case 'init':
          S.taux = e.taux; S.base = e.base; S.dimeDepart = e.dimeDue || 0; S.epargne = e.epargne || 0;
          (e.articles || []).forEach(function (a) {
            if (alias[a.id]) return;
            if (S.ordreArticles.indexOf(a.id) < 0) S.ordreArticles.push(a.id);
            S.articles[a.id] = { id: a.id, nom: a.nom, cat: a.cat, unite: a.unite, prix: a.prix, stock: a.stock, cmup: a.cmup, seuil: a.seuil || 0, archive: false, compteLe: e.jour };
          });
          (e.articles || []).forEach(function (a) {
            var t = alias[a.id] ? S.articles[R(a.id)] : null; if (!t) return;
            var s1 = Math.max(t.stock, 0), s2 = Math.max(a.stock, 0);
            if (s1 + s2 > 0) t.cmup = (s1 * t.cmup + s2 * a.cmup) / (s1 + s2); else if (!t.cmup) t.cmup = a.cmup;
            t.stock += a.stock;
          });
          (e.personnes || []).forEach(function (p) {
            var np = newP({ id: p.id, nom: p.nom, solde: 0, histo: [] });
            var its = p.items && p.items.length ? p.items : (p.solde ? [{ jour: e.jour, txt: 'Report du fichier Excel', m: p.solde }] : []);
            its.forEach(function (x) {
              var o = { jour: x.jour, ts: e.ts, txt: x.txt, montant: Math.abs(x.m), reste: Math.abs(x.m), report: true };
              (x.m > 0 ? np.dettes : np.avoirs).push(o);
              np.histo.push({ ts: e.ts, jour: x.jour, txt: x.txt + ' (repris de l\'Excel)', m: x.m });
            });
            compenser(np, e); recalc(np); S.personnes[p.id] = np;
          });
          (e.fournisseurs || []).forEach(function (f) { S.fournisseurs[f.id] = { id: f.id, nom: f.nom, dette: f.dette || 0 }; });
          var c = e.caisse || { esp: 0, wave: 0, om: 0 };
          S.caisse.dernier = { ts: e.ts, jour: e.jour, esp: c.esp, wave: c.wave, om: c.om, total: c.esp + c.wave + c.om, init: true };
          S.caisse.attendu = S.caisse.dernier.total;
          break;

        case 'fusion':
          S.fusions.push(e);
          break;

        case 'dimeAjust':
          S.dimeDepart += e.montant;
          break;

        case 'reglages':
          if (e.taux != null) S.taux = e.taux;
          if (e.base) S.base = e.base;
          break;

        case 'article':
          if (alias[e.art.id]) break;
          var a0 = S.articles[e.art.id];
          if (!a0) {
            a0 = S.articles[e.art.id] = { id: e.art.id, nom: '', cat: '', unite: 'Pièce', prix: 0, stock: 0, cmup: 0, seuil: 0, archive: false };
            S.ordreArticles.push(e.art.id);
          }
          ['nom', 'cat', 'unite', 'prix', 'seuil', 'archive'].forEach(function (k) { if (e.art[k] !== undefined) a0[k] = e.art[k]; });
          if (e.art.cmup !== undefined && !a0.cmup) a0.cmup = e.art.cmup;
          break;

        case 'groupe':
          var g0 = S.groupes[e.g.id] || (S.groupes[e.g.id] = { id: e.g.id, nom: '', membres: [], archive: false });
          ['nom', 'membres', 'archive'].forEach(function (k) { if (e.g[k] !== undefined) g0[k] = e.g[k]; });
          break;

        case 'personne':
          var p0 = pers(e.p.id);
          ['nom', 'tel', 'archive'].forEach(function (k) { if (e.p[k] !== undefined) p0[k] = e.p[k]; });
          break;

        case 'fournisseur':
          var f0 = fourn(e.f.id);
          if (e.f.nom !== undefined) f0.nom = e.f.nom;
          break;

        case 'achat':
          var tot = 0;
          e.lignes.forEach(function (l) {
            var a = art(l.art); if (!a) return;
            var st = Math.max(a.stock, 0);
            a.cmup = (st + l.qte) > 0 ? (st * a.cmup + l.montant) / (st + l.qte) : a.cmup;
            a.stock += l.qte; a.dernierPA = l.qte ? l.montant / l.qte : a.dernierPA;
            tot += l.montant; use(l.art);
          });
          var paye = e.paye == null ? tot : e.paye;
          if (paye) cashOut(e, paye, 'Achat');
          if (tot - paye && e.fournisseur) fourn(e.fournisseur).dette += tot - paye;
          break;

        case 'credit':
          var p = pers(e.personne), totc = 0, noms = [];
          e.lignes.forEach(function (l) {
            var a = art(l.art); if (!a) return;
            var mt = l.qte * l.prix, cout = l.qte * a.cmup;
            a.stock -= l.qte; totc += mt; use(l.art);
            noms.push(l.qte + ' ' + a.nom);
            S.ventes.push({ ts: e.ts, jour: e.jour, art: l.art, qte: l.qte, montant: mt, cout: cout, marge: mt - cout, mode: 'credit', personne: e.personne });
          });
          useP(e.personne);
          if (totc > 0) p.dettes.push(item(e, 'A pris à crédit', totc, { lignes: e.lignes.map(function (l) { return { art: l.art, nom: (art(l.art) || {}).nom, qte: l.qte, prix: l.prix }; }) }));
          compenser(p, e); recalc(p);
          p.histo.push({ ts: e.ts, jour: e.jour, txt: 'A pris à crédit : ' + noms.join(', '), m: totc, id: e.id, lignes: e.lignes });
          break;

        case 'paiement':
          var pp = pers(e.personne); useP(e.personne);
          var payeurNom = e.payeur && e.payeur !== e.personne ? pers(e.payeur).nom : null;
          var rp = consume(pp.dettes, e.montant, { jour: e.jour, kind: 'paiement', mode: e.mode || 'Espèces', id: e.id, payeur: payeurNom });
          if (rp.reste > 0.0001) pp.avoirs.push(item(e, e.surplus === 'rendre' ? 'A payé en trop (à lui rendre)' : 'Avance (a payé en trop)', rp.reste, { avance: e.surplus !== 'rendre' }));
          S.details[e.id] = { regle: rp.regle, surplus: rp.reste, surplusType: e.surplus || 'avance' };
          compenser(pp, e); recalc(pp);
          pp.histo.push({ ts: e.ts, jour: e.jour, txt: (payeurNom ? 'Payé par ' + payeurNom : 'A payé') + ' (' + (e.mode || 'Espèces') + ')', m: -e.montant, id: e.id });
          cashIn(e, e.montant, 'Paiement de ' + pp.nom + (payeurNom ? ' (par ' + payeurNom + ')' : ''));
          break;

        case 'pret':
          var pr = pers(e.personne); useP(e.personne);
          pr.dettes.push(item(e, 'Prêt d\'argent' + (e.note ? ' — ' + e.note : ''), e.montant)); compenser(pr, e); recalc(pr);
          pr.histo.push({ ts: e.ts, jour: e.jour, txt: 'Prêt d\'argent de la boutique' + (e.note ? ' — ' + e.note : ''), m: e.montant, id: e.id });
          cashOut(e, e.montant, 'Prêt à ' + pr.nom);
          break;

        case 'garde':
          var pg = pers(e.personne); useP(e.personne);
          pg.avoirs.push(item(e, 'Argent remis à la boutique (à lui rendre)' + (e.note ? ' — ' + e.note : ''), e.montant)); compenser(pg, e); recalc(pg);
          pg.histo.push({ ts: e.ts, jour: e.jour, txt: 'A remis de l\'argent à la boutique (à lui rendre) (' + (e.mode || 'Espèces') + ')' + (e.note ? ' — ' + e.note : ''), m: -e.montant, id: e.id });
          cashIn(e, e.montant, 'Argent reçu de ' + pg.nom);
          break;

        case 'rendu':
          var prd = pers(e.personne); useP(e.personne);
          var rr = consume(prd.avoirs, e.montant, { jour: e.jour, kind: 'rendu', mode: e.mode || 'Espèces', id: e.id });
          if (rr.reste > 0.0001) prd.dettes.push(item(e, 'Argent donné en plus de ce qui lui était dû', rr.reste));
          S.details[e.id] = { regle: rr.regle, surplus: rr.reste };
          compenser(prd, e); recalc(prd);
          prd.histo.push({ ts: e.ts, jour: e.jour, txt: 'La boutique lui a rendu de l\'argent (' + (e.mode || 'Espèces') + ')' + (e.note ? ' — ' + e.note : ''), m: e.montant, id: e.id });
          cashOut(e, e.montant, 'Rendu à ' + prd.nom);
          break;

        case 'soldePersonne':
          var ps = pers(e.personne), diff = e.solde - ps.solde;
          ps.dettes = []; ps.avoirs = [];
          if (e.solde > 0) ps.dettes.push(item(e, 'Solde corrigé' + (e.note ? ' — ' + e.note : ''), e.solde));
          if (e.solde < 0) ps.avoirs.push(item(e, 'Solde corrigé' + (e.note ? ' — ' + e.note : ''), -e.solde));
          recalc(ps);
          ps.histo.push({ ts: e.ts, jour: e.jour, txt: 'Solde corrigé', m: diff, id: e.id });
          break;

        case 'paiementFournisseur':
          fourn(e.fournisseur).dette -= e.montant;
          cashOut(e, e.montant, 'Paiement fournisseur');
          break;

        case 'depense':
          S.depenses.push({ ts: e.ts, jour: e.jour, montant: e.montant, cat: e.cat, note: e.note });
          cashOut(e, e.montant, 'Dépense');
          break;

        case 'perte':
          e.lignes.forEach(function (l) {
            var a = art(l.art); if (!a) return;
            a.stock -= l.qte;
            S.pertes.push({ ts: e.ts, jour: e.jour, art: l.art, qte: l.qte, valeur: l.qte * a.cmup, raison: e.raison });
          });
          break;

        case 'prelevement': cashOut(e, e.montant, 'Pris pour moi'); break;
        case 'apport': cashIn(e, e.montant, 'Argent ajouté'); break;
        case 'epargne':
          S.epargne += e.sens * e.montant;
          if (e.sens > 0) cashOut(e, e.montant, 'Mis de côté'); else cashIn(e, e.montant, 'Repris de l\'épargne');
          break;

        case 'dime':
          S.dimeVersee += e.montant; S.dimes.push({ ts: e.ts, jour: e.jour, montant: e.montant });
          cashOut(e, e.montant, 'Dîme versée');
          break;

        case 'comptageStock':
          S.dernierStock = { ts: e.ts, jour: e.jour, n: Object.keys(e.comptes).length, depart: !!e.depart, par: e.par };
          var det = S.details[e.id] = [];
          var nonComptes = S.ordreArticles.filter(function (id) { var x = S.articles[id]; return x && !x.archive && x.stock > 0 && e.comptes[id] == null; });
          S.comptages.push({ id: e.id, ts: e.ts, jour: e.jour, par: e.par, depart: !!e.depart, det: det, nonComptes: nonComptes });
          Object.keys(e.comptes).forEach(function (id) {
            var a = art(id); if (!a) return;
            var compte = e.comptes[id], diff = a.stock - compte;
            det.push({ art: id, avant: a.stock, compte: compte, vendu: !e.depart && diff > 0 ? diff : 0, surplus: !e.depart && diff < 0 ? -diff : 0, montant: !e.depart && diff > 0 ? diff * a.prix : 0, marge: !e.depart && diff > 0 ? diff * (a.prix - a.cmup) : 0, prix: a.prix, depuis: a.compteLe || a.creeLe || null });
            if (!e.depart && diff > 0) {
              var mt = diff * a.prix, cout = diff * a.cmup;
              S.ventes.push({ ts: e.ts, jour: e.jour, art: id, qte: diff, montant: mt, cout: cout, marge: mt - cout, mode: 'comptant' });
              cashIn(e, mt, 'Vendu au comptant : ' + diff + ' ' + a.nom);
            } else if (!e.depart && diff < 0) {
              S.ecartsStock.push({ ts: e.ts, jour: e.jour, art: id, qte: -diff });
            }
            a.stock = compte; a.compteLe = e.jour;
          });
          break;

        case 'comptageCaisse':
          var tc = (e.esp || 0) + (e.wave || 0) + (e.om || 0);
          var ec = tc - S.caisse.attendu;
          S.caisses.push({ ts: e.ts, jour: e.jour, id: e.id, attendu: S.caisse.attendu, total: tc, ecart: ec, esp: e.esp, wave: e.wave, om: e.om, note: e.note });
          S.details[e.id] = S.caisses[S.caisses.length - 1];
          S.caisse.dernier = { ts: e.ts, jour: e.jour, esp: e.esp, wave: e.wave, om: e.om, total: tc, id: e.id, par: e.par, ecart: ec, note: e.note };
          S.caisse.attendu = tc;
          break;
      }
    });

    Object.keys(alias).forEach(function (id) { if (S.articles[R(id)]) S.articles[id] = S.articles[R(id)]; });
    S.alias = alias;

    // Dîme
    var margeTot = S.ventes.reduce(function (s, v) { return s + v.marge; }, 0);
    var depTot = S.depenses.reduce(function (s, v) { return s + v.montant; }, 0);
    var perteTot = S.pertes.reduce(function (s, v) { return s + v.valeur; }, 0);
    var baseTot = S.base === 'net' ? margeTot - depTot - perteTot : margeTot;
    S.dimeDue = r0(S.dimeDepart + Math.max(baseTot, 0) * S.taux - S.dimeVersee);
    S.aEncaisser = 0; S.aRendre = 0;
    Object.keys(S.personnes).forEach(function (k) {
      var p = S.personnes[k];
      if (p.solde > 0) S.aEncaisser += p.solde; else S.aRendre -= p.solde;
    });
    S.detteFourn = Object.keys(S.fournisseurs).reduce(function (s, k) { return s + Math.max(S.fournisseurs[k].dette, 0); }, 0);
    S.valeurStock = S.ordreArticles.reduce(function (s, id) { var a = S.articles[id]; return s + Math.max(a.stock, 0) * a.cmup; }, 0);
    S.ecartCaisseTotal = S.caisses.reduce(function (s, c) { return s + c.ecart; }, 0);
    return S;
  }

  // Bilan sur une période [du, au] (dates 'AAAA-MM-JJ' incluses) ou depuis un horodatage
  function bilan(S, du, au, depuisTs) {
    function dans(x) { return depuisTs ? x.ts > depuisTs : (x.jour >= du && x.jour <= au); }
    var B = { ventesComptant: 0, ventesCredit: 0, marge: 0, cout: 0, depenses: 0, pertes: 0, dimeVersee: 0, parArticle: {}, ecartCaisse: 0 };
    S.ventes.filter(dans).forEach(function (v) {
      if (v.mode === 'credit') B.ventesCredit += v.montant; else B.ventesComptant += v.montant;
      B.marge += v.marge; B.cout += v.cout;
      var pa = B.parArticle[v.art] || (B.parArticle[v.art] = { art: v.art, qte: 0, montant: 0, marge: 0 });
      pa.qte += v.qte; pa.montant += v.montant; pa.marge += v.marge;
    });
    S.depenses.filter(dans).forEach(function (d) { B.depenses += d.montant; });
    S.pertes.filter(dans).forEach(function (d) { B.pertes += d.valeur; });
    S.dimes.filter(dans).forEach(function (d) { B.dimeVersee += d.montant; });
    S.caisses.filter(dans).forEach(function (c) { B.ecartCaisse += c.ecart; });
    B.ventes = B.ventesComptant + B.ventesCredit;
    B.net = B.marge - B.depenses - B.pertes;
    B.baseDime = S.base === 'net' ? B.net : B.marge;
    B.dime = r0(Math.max(B.baseDime, 0) * S.taux);
    B.liste = Object.keys(B.parArticle).map(function (k) { return B.parArticle[k]; })
      .sort(function (a, b) { return b.marge - a.marge; });
    return B;
  }

  var api = { compute: compute, bilan: bilan };
  if (typeof module !== 'undefined') module.exports = api; else root.BM_ENGINE = api;
})(this);
