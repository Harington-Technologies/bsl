-- BSL Portage, contrôle des frais. Projet Supabase « ht-portage » (comptes partagés avec le pilotage Mecalux).
-- Accès : adresse présente dans bsl_equipe ET session validée par la double authentification (aal2).

create table if not exists public.bsl_equipe (
  email text primary key check (email = lower(email)),
  nom text,
  admin boolean not null default false,
  ajoute_le timestamptz not null default now()
);
create table if not exists public.bsl_donnees (
  cle text primary key check (cle in ('lignes','ca','regles','base','valides','imports')),
  data jsonb not null,
  version integer not null default 1,
  maj_le timestamptz not null default now(),
  maj_par text
);
alter table public.bsl_equipe enable row level security;
alter table public.bsl_donnees enable row level security;

create or replace function public.bsl_est_membre() returns boolean
language sql stable security definer set search_path to '' as $$
  select exists (select 1 from public.bsl_equipe where email = lower(coalesce(auth.jwt() ->> 'email', '')))
     and coalesce(auth.jwt() ->> 'aal', '') = 'aal2';
$$;

drop policy if exists bsl_equipe_lecture on public.bsl_equipe;
create policy bsl_equipe_lecture on public.bsl_equipe for select to authenticated using ((select public.bsl_est_membre()));
drop policy if exists bsl_donnees_lecture on public.bsl_donnees;
create policy bsl_donnees_lecture on public.bsl_donnees for select to authenticated using ((select public.bsl_est_membre()));

-- Écriture uniquement par cette fonction : tout ou rien, et refus si quelqu'un d'autre a modifié entre-temps
create or replace function public.bsl_enregistrer(p jsonb) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare x jsonb; v integer; r jsonb := '{}'::jsonb; moi text := lower(coalesce(auth.jwt() ->> 'email', ''));
begin
  if not public.bsl_est_membre() then raise exception 'ACCES_REFUSE'; end if;
  for x in select value from jsonb_array_elements(p) order by value ->> 'cle' loop
    if (x ->> 'version')::int = 0 then
      insert into public.bsl_donnees (cle, data, maj_par) values (x ->> 'cle', x -> 'data', moi) on conflict (cle) do nothing returning version into v;
    else
      update public.bsl_donnees set data = x -> 'data', version = version + 1, maj_le = now(), maj_par = moi
       where cle = x ->> 'cle' and version = (x ->> 'version')::int returning version into v;
    end if;
    if not found then raise exception 'CONFLIT'; end if;
    r := r || jsonb_build_object(x ->> 'cle', v);
  end loop;
  return r;
end $$;

revoke all on public.bsl_equipe, public.bsl_donnees from anon, authenticated;
grant select on public.bsl_equipe, public.bsl_donnees to authenticated;
revoke all on function public.bsl_est_membre(), public.bsl_enregistrer(jsonb) from public, anon;
grant execute on function public.bsl_est_membre(), public.bsl_enregistrer(jsonb) to authenticated;

-- Un compte BSL ne crée pas de profil de consultant HT Portage (une condition ajoutée à la fonction existante)
create or replace function public.creer_profil() returns trigger
language plpgsql security definer set search_path to 'public' as $function$
begin
  if coalesce(new.raw_app_meta_data ->> 'app', '') in ('chantiers', 'bsl') then
    return new;
  end if;
  if coalesce(new.raw_user_meta_data ->> 'app', '') in ('mecalux', 'bsl') then
    return new;
  end if;
  insert into public.profils (id, email, prenom, nom, parrain_code)
  values (
    new.id,
    new.email,
    nullif(left(new.raw_user_meta_data ->> 'prenom', 100), ''),
    nullif(left(new.raw_user_meta_data ->> 'nom', 100), ''),
    nullif(left(new.raw_user_meta_data ->> 'parrain', 20), '')
  )
  on conflict (id) do nothing;
  return new;
end;
$function$;

-- Demandes d'accès : créées par la fonction bsl-acces, lues par les administrateurs
create table if not exists public.bsl_demandes (
  email text primary key check (email = lower(email)),
  nom text not null,
  cree_le timestamptz not null default now()
);
alter table public.bsl_demandes enable row level security;
revoke all on public.bsl_demandes from anon, authenticated;
grant select on public.bsl_demandes to authenticated;
drop policy if exists bsl_demandes_lecture on public.bsl_demandes;
create policy bsl_demandes_lecture on public.bsl_demandes for select to authenticated using (
  (select public.bsl_est_membre()) and exists (select 1 from public.bsl_equipe e where e.email = lower(coalesce((select auth.jwt()) ->> 'email', '')) and e.admin));
