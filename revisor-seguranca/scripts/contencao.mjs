// Conter: guarda as permissões públicas do banco e corta o acesso pela API.
// Restaurar: devolve exatamente o que estava guardado. Não impede quem tem a chave
// secreta (service_role): essa precisa ser trocada.
const PAPEIS = `(r.rolname in ('anon','authenticated') or a.grantee = 0)`;
const QUEM = `case when a.grantee = 0 then 'public' else quote_ident(r.rolname) end`;

export const sqlConter = `
create schema if not exists revisor_contencao;
revoke all on schema revisor_contencao from public, anon, authenticated;
create table if not exists revisor_contencao.copia (comando text not null, quando timestamptz not null default now());
do $$
begin
  if exists (select 1 from revisor_contencao.copia) then
    raise notice 'Já existe uma contenção ativa; nada foi mudado.';
    return;
  end if;
  insert into revisor_contencao.copia (comando)
  select format('grant %s on table %I.%I to %s', a.privilege_type, n.nspname, c.relname, ${QUEM})
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  cross join lateral aclexplode(c.relacl) a left join pg_roles r on r.oid = a.grantee
  where n.nspname = 'public' and c.relkind in ('r','v','m','p','f') and ${PAPEIS}
  union all
  select format('grant %s (%I) on table %I.%I to %s', a.privilege_type, att.attname, n.nspname, c.relname, ${QUEM})
  from pg_attribute att join pg_class c on c.oid = att.attrelid join pg_namespace n on n.oid = c.relnamespace
  cross join lateral aclexplode(att.attacl) a left join pg_roles r on r.oid = a.grantee
  where n.nspname = 'public' and att.attnum > 0 and not att.attisdropped and ${PAPEIS}
  union all
  select format('grant %s on sequence %I.%I to %s', a.privilege_type, n.nspname, c.relname, ${QUEM})
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  cross join lateral aclexplode(c.relacl) a left join pg_roles r on r.oid = a.grantee
  where n.nspname = 'public' and c.relkind = 'S' and ${PAPEIS}
  union all
  select format('grant execute on function %s to %s', p.oid::regprocedure, ${QUEM})
  from pg_proc p cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
  left join pg_roles r on r.oid = a.grantee
  where p.pronamespace = 'public'::regnamespace and ${PAPEIS};
  -- Marca a contenção mesmo se não havia nada para guardar.
  insert into revisor_contencao.copia (comando) values ('select 1');
  revoke all on all tables in schema public from anon, authenticated, public;
  revoke all on all sequences in schema public from anon, authenticated, public;
  revoke execute on all functions in schema public from anon, authenticated, public;
end $$;
notify pgrst, 'reload schema';`;

export const sqlRestaurar = `
do $$
declare linha record;
begin
  if to_regclass('revisor_contencao.copia') is null or not exists (select 1 from revisor_contencao.copia) then
    raise exception 'Não há contenção ativa para restaurar.';
  end if;
  for linha in select comando from revisor_contencao.copia loop execute linha.comando; end loop;
  drop schema revisor_contencao cascade;
end $$;
notify pgrst, 'reload schema';`;
