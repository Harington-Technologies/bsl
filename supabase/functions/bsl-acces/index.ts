// BSL Portage, contrôle des frais — comptes et accès. « Verify JWT » désactivé : les actions protégées vérifient la session.
//   { action: "lien", email }             première connexion ou mot de passe oublié : envoie un lien si l'adresse est autorisée
//   { action: "demander", email, nom }    demande d'accès, ouverte à tous : prévient les administrateurs, n'ouvre rien
//   { action: "accepter" | "refuser", email }                                          (administrateur, aal2)
//   { action: "ajouter", email, nom }     autorise une personne et lui envoie son lien      (administrateur, aal2)
//   { action: "retirer", email }          retire l'accès                                     (administrateur, aal2)
//   { action: "reinit_mfa", email }       téléphone perdu : efface la double authentification (administrateur, aal2)
// Secrets déjà présents dans le projet : RESEND_API_KEY, NOTIFY_FROM.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const SITE = "https://bsl.harrypilot.fr/";
const ORIGINE = "https://bsl.harrypilot.fr";
const RESEND = Deno.env.get("RESEND_API_KEY") ?? "";
const FROM = Deno.env.get("NOTIFY_FROM") ?? "";

function serverKey(): string {
  const k = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (k) return k;
  try {
    const o = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
    const v = (Array.isArray(o) ? o : Object.values(o)) as (string | { key?: string })[];
    return v.map((x) => typeof x === "string" ? x : x?.key).find(Boolean) ?? "";
  } catch { return ""; }
}
const db = createClient(Deno.env.get("SUPABASE_URL") ?? "", serverKey(), { auth: { persistSession: false } });

const CORS = { "Access-Control-Allow-Origin": ORIGINE, "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin" };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const EMAIL = /^[^@\s<>"',;]+@[^@\s<>"',;]+\.[^@\s<>"',;]+$/;

// En cas de panne du compteur, on refuse : sinon l'envoi d'e-mails serait sans limite
async function autorise(cle: string, max: number, secondes: number) {
  const { data, error } = await db.rpc("limiter", { p_cle: cle, p_max: max, p_fenetre: secondes });
  if (error) console.error("limiter", error.message);
  return !error && data === true;
}
async function idCompte(email: string): Promise<string | null> {
  const { data, error } = await db.rpc("mecalux_id_compte", { p_email: email });
  if (error) throw error;
  return data ?? null;
}
async function membre(email: string) {
  const { data, error } = await db.from("bsl_equipe").select("email,nom,admin").eq("email", email).maybeSingle();
  if (error) throw error;
  return data;
}
async function administrateur(req: Request): Promise<string> {
  const jwt = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!jwt) return "";
  const { data, error } = await db.auth.getUser(jwt); // vérifie la signature et la session
  const email = data?.user?.email?.toLowerCase();
  if (error || !email) return "";
  let aal = "";
  try { aal = JSON.parse(atob(jwt.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).aal ?? ""; } catch { /* illisible */ }
  return aal === "aal2" && (await membre(email))?.admin ? email : "";
}

async function envoyer(a: string[], sujet: string, paragraphes: string[], bouton: string, url: string, note: string) {
  const html = `<!doctype html><html lang="fr"><body style="margin:0;background:#f4f5f8;padding:32px 12px;font-family:Arial,sans-serif;font-size:15px;line-height:1.6;color:#21324e"><div style="max-width:560px;margin:auto;background:#fff;border-radius:12px;overflow:hidden"><div style="background:#21324e;color:#fff;padding:20px 30px;font-size:17px;font-weight:bold">Contrôle des frais BSL Portage</div><div style="padding:30px"><h1 style="font-size:20px;margin:0 0 16px">${esc(sujet)}</h1>${paragraphes.map((t) => `<p style="margin:0 0 14px">${esc(t)}</p>`).join("")}<p style="margin:24px 0"><a href="${esc(url)}" style="background:#21324e;color:#fff;text-decoration:none;font-weight:bold;padding:12px 24px;border-radius:8px;display:inline-block">${esc(bouton)}</a></p><p style="margin:0;color:#5a6579;font-size:13px">${esc(note)}</p></div></div></body></html>`;
  const de = (FROM.match(/<([^>]+)>/)?.[1] ?? FROM).trim();
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST", headers: { Authorization: `Bearer ${RESEND}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: `Frais BSL Portage <${de}>`, to: a, subject: sujet, html, text: [sujet, ...paragraphes, url, note].join("\n\n") }),
  });
  if (!r.ok) throw new Error(`Resend ${r.status} ${(await r.text()).slice(0, 200)}`);
}

async function envoyerLien(email: string, nom: string | null, invitation: boolean) {
  if (!(await idCompte(email))) {
    // Compte sans mot de passe : la personne le choisit elle-même après avoir ouvert le lien reçu
    const { error } = await db.auth.admin.createUser({ email, email_confirm: true, app_metadata: { app: "bsl" }, user_metadata: { app: "bsl" } });
    if (error) throw error;
  }
  const { data, error } = await db.auth.admin.generateLink({ type: "recovery", email });
  if (error || !data?.properties?.hashed_token) throw error ?? new Error("lien absent");
  // Le jeton est après « # » : il n'est jamais transmis au serveur qui héberge la page
  const url = `${SITE}connexion.html#jeton=${encodeURIComponent(data.properties.hashed_token)}`;
  const titre = invitation ? "Votre accès au contrôle des frais BSL" : "Choisissez votre mot de passe";
  const intro = invitation ? "Un accès au contrôle des frais BSL Portage vous est ouvert." : "Voici votre lien pour accéder au contrôle des frais BSL Portage.";
  await envoyer([email], titre, [`Bonjour${nom ? " " + nom : ""},`, intro + " Choisissez votre mot de passe, puis activez le code de sécurité sur votre téléphone."], "Continuer", url,
    "Ce lien ne sert qu'une fois et expire rapidement. S'il ne marche plus, demandez-en un autre sur la page de connexion. Si vous n'attendiez pas cet e-mail, ignorez-le.");
}

// Compte créé pour BSL et utilisé nulle part ailleurs : le seul que BSL peut effacer ou réinitialiser
async function compteBslSeul(email: string): Promise<{ uid: string | null; seul: boolean }> {
  const uid = await idCompte(email);
  if (!uid) return { uid, seul: false };
  const { data } = await db.auth.admin.getUserById(uid);
  const [mx, ad, pr] = await Promise.all([
    db.from("mecalux_equipe").select("email").ilike("email", email.replace(/[%_\\]/g, "\\$&")).limit(1),
    db.from("admins").select("user_id").eq("user_id", uid).limit(1),
    db.from("profils").select("id").eq("id", uid).limit(1),
  ]);
  if (mx.error || ad.error || pr.error) return { uid, seul: false };
  return { uid, seul: data?.user?.app_metadata?.app === "bsl" && !mx.data.length && !ad.data.length && !pr.data.length };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "POST") return json({ erreur: "Méthode non autorisée." }, 405);
  const b = await req.json().catch(() => ({}));
  const email = String(b?.email ?? "").trim().toLowerCase().slice(0, 200);
  try {
    if (!EMAIL.test(email)) return json({ erreur: "Indiquez une adresse e-mail valide." }, 400);
    if (b.action === "lien") {
      const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim();
      if (!(await autorise("bsl-lien-ip:" + ip, 10, 3600)) || !(await autorise("bsl-lien:" + email, 4, 3600))) return json({ erreur: "Trop de demandes. Réessayez dans une heure." }, 429);
      const m = await membre(email);
      // Même réponse dans tous les cas : la page ne révèle pas qui a un accès
      if (m) await envoyerLien(email, m.nom, false).catch((e) => console.error("lien", e));
      return json({ ok: true });
    }
    if (b.action === "demander") {
      const nom = String(b.nom ?? "").replace(/\s+/g, " ").trim().slice(0, 100);
      if (!nom) return json({ erreur: "Indiquez votre prénom et votre nom." }, 400);
      const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim();
      if (!(await autorise("bsl-dem-ip:" + ip, 5, 3600)) || !(await autorise("bsl-dem:" + email, 3, 86400)) || !(await autorise("bsl-dem-tous", 50, 86400))) return json({ erreur: "Trop de demandes. Réessayez plus tard." }, 429);
      const m = await membre(email);
      // Déjà autorisé : on renvoie son lien, sans le dire à l'écran
      if (m) { await envoyerLien(email, m.nom, false).catch((e) => console.error("lien", e)); return json({ ok: true }); }
      const { data: neuf, error } = await db.from("bsl_demandes").upsert({ email, nom }, { onConflict: "email", ignoreDuplicates: true }).select("email");
      if (error) throw error;
      if (neuf?.length) {
        const { data: ad } = await db.from("bsl_equipe").select("email").eq("admin", true);
        if (ad?.length) await envoyer(ad.map((x) => x.email), "Demande d'accès au contrôle des frais BSL", [`${nom} (${email}) demande un accès.`, "Une personne acceptée voit toutes les notes de frais."], "Accepter ou refuser", SITE + "#acces", "La décision se prend dans l'onglet « Accès », après connexion.").catch((e) => console.error("demande", e));
      }
      return json({ ok: true });
    }
    const par = await administrateur(req);
    if (!par) return json({ erreur: "Réservé à l'administrateur, connecté avec son code de sécurité." }, 403);
    if (b.action === "accepter" || b.action === "refuser") {
      const { data: d, error } = await db.from("bsl_demandes").select("nom").eq("email", email).maybeSingle();
      if (error) throw error;
      if (!d) return json({ erreur: "Cette demande a déjà été traitée." }, 404);
      let envoye = true;
      if (b.action === "accepter") {
        const { error: e1 } = await db.from("bsl_equipe").upsert({ email, nom: d.nom }, { onConflict: "email", ignoreDuplicates: true });
        if (e1) throw e1;
        envoye = await envoyerLien(email, d.nom, true).then(() => true, (e) => { console.error("invitation", e); return false; });
      }
      const { error: e2 } = await db.from("bsl_demandes").delete().eq("email", email);
      if (e2) throw e2;
      return json({ ok: true, envoye });
    }
    if (b.action === "ajouter") {
      const nom = String(b.nom ?? "").trim().slice(0, 100) || null;
      if (await membre(email)) return json({ erreur: "Cette personne a déjà un accès." }, 409);
      const { error } = await db.from("bsl_equipe").insert({ email, nom });
      if (error) throw error;
      const envoye = await envoyerLien(email, nom, true).then(() => true, (e) => { console.error("invitation", e); return false; });
      return json({ ok: true, envoye });
    }
    if (!(await membre(email))) return json({ erreur: "Cette adresse n'a pas d'accès." }, 404);
    if (b.action === "retirer") {
      if (email === par) return json({ erreur: "Vous ne pouvez pas retirer votre propre accès." }, 400);
      const { error } = await db.from("bsl_equipe").delete().eq("email", email);
      if (error) throw error;
      const c = await compteBslSeul(email);
      if (c.uid && c.seul) { const { error: e2 } = await db.auth.admin.deleteUser(c.uid); if (e2) console.error("suppression", e2); }
      return json({ ok: true });
    }
    if (b.action === "reinit_mfa") {
      const c = await compteBslSeul(email);
      if (!c.uid) return json({ erreur: "Cette personne n'a pas encore créé son compte." }, 404);
      if (!c.seul) return json({ erreur: "Ce compte sert aussi au pilotage Mecalux ou à HT Portage. Réinitialisez le code depuis ces outils." }, 409);
      const { data, error } = await db.auth.admin.mfa.listFactors({ userId: c.uid });
      if (error) throw error;
      for (const f of data?.factors ?? []) { const { error: e3 } = await db.auth.admin.mfa.deleteFactor({ userId: c.uid, id: f.id }); if (e3) throw e3; }
      return json({ ok: true });
    }
    return json({ erreur: "Action inconnue." }, 400);
  } catch (e) { console.error(e); return json({ erreur: "Le service n'a pas répondu correctement. Réessayez." }, 500); }
});
