-- SM CACAO · Avisos al celular (Web Push)
-- Crea: config_push (claves, solo servidor), push_suscripciones (celulares), avisos_app (cola de avisos)
-- y los triggers que avisan: nota nueva de SM Notas, venta registrada y cobro a cliente.
-- Cada aviso nuevo en avisos_app llama a la función push-avisos, que lo manda al celular.

create extension if not exists pg_net;

-- 1) Configuración (claves VAPID y secreto). Nadie la ve desde la app: solo el servidor.
create table if not exists public.config_push (
  id int primary key default 1 check (id = 1),
  vapid_publica text, vapid_privada text,
  secreto text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  contacto text default 'avisos@smcacao.app',
  url_funcion text not null default 'https://cdtzobqjdpjqgpxfxaof.supabase.co/functions/v1/push-avisos'
);
insert into public.config_push (id) values (1) on conflict (id) do nothing;
alter table public.config_push enable row level security;   -- sin políticas: la app no la puede leer
revoke all on public.config_push from anon, authenticated;

-- 2) Celulares suscritos (cada usuario maneja los suyos)
create table if not exists public.push_suscripciones (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  usuario_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null, auth text not null,
  dispositivo text,
  created_at timestamptz not null default now()
);
alter table public.push_suscripciones enable row level security;
drop policy if exists push_propias on public.push_suscripciones;
create policy push_propias on public.push_suscripciones for all to authenticated
  using (usuario_id = auth.uid()) with check (usuario_id = auth.uid() and empresa_id = public.mi_empresa());

-- 3) Cola de avisos. tipo: 'nota' | 'venta' | 'cobro' | 'agente'
--    Los agentes programados (cierre, auditor, resumen) insertan aquí su resumen con tipo 'agente'.
create table if not exists public.avisos_app (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  tipo text not null check (tipo in ('nota','venta','cobro','agente')),
  referencia_id uuid,
  titulo text, cuerpo text, url text,
  enviados int, enviado_en timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists avisos_app_empresa_idx on public.avisos_app (empresa_id, created_at desc);
alter table public.avisos_app enable row level security;
drop policy if exists avisos_ver on public.avisos_app;
create policy avisos_ver on public.avisos_app for select to authenticated using (empresa_id = public.mi_empresa());

-- 4) Al entrar un aviso, se llama a la función que lo manda al celular.
create or replace function public.avisos_app_enviar()
returns trigger language plpgsql security definer set search_path = public as $$
declare c record;
begin
  select url_funcion, secreto into c from config_push where id = 1;
  if c.url_funcion is not null then
    begin
      perform net.http_post(
        url := c.url_funcion,
        body := jsonb_build_object('aviso_id', new.id),
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secreto', c.secreto)
      );
    exception when others then null;   -- si falla el aviso, no se traba nada
    end;
  end if;
  return null;
end $$;
drop trigger if exists trg_avisos_app_enviar on public.avisos_app;
create trigger trg_avisos_app_enviar after insert on public.avisos_app
  for each row execute function public.avisos_app_enviar();

-- 5) Qué cosas generan aviso
create or replace function public.avisar_nota_nueva()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.estado = 'pendiente' then
    begin
      insert into avisos_app (empresa_id, tipo, referencia_id) values (new.empresa_id, 'nota', new.id);
    exception when others then null;   -- la nota se guarda aunque falle el aviso
    end;
  end if;
  return null;
end $$;
drop trigger if exists trg_avisar_nota_nueva on public.notas_compra;
create trigger trg_avisar_nota_nueva after insert on public.notas_compra
  for each row execute function public.avisar_nota_nueva();

-- La venta se crea con total 0 y luego se completa: se avisa cuando ya tiene total.
create or replace function public.avisar_venta()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.estado = 'confirmada' and coalesce(new.total, 0) > 0
     and (tg_op = 'INSERT' or coalesce(old.total, 0) = 0) then
    begin
      insert into avisos_app (empresa_id, tipo, referencia_id) values (new.empresa_id, 'venta', new.id);
    exception when others then null;   -- la venta se guarda aunque falle el aviso
    end;
  end if;
  return null;
end $$;
drop trigger if exists trg_avisar_venta on public.ventas;
create trigger trg_avisar_venta after insert or update of total on public.ventas
  for each row execute function public.avisar_venta();

create or replace function public.avisar_cobro()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.tipo = 'ingreso' and new.referencia_tipo = 'abono_cxc' then
    begin
      insert into avisos_app (empresa_id, tipo, referencia_id) values (new.empresa_id, 'cobro', new.id);
    exception when others then null;   -- el cobro se guarda aunque falle el aviso
    end;
  end if;
  return null;
end $$;
drop trigger if exists trg_avisar_cobro on public.movimientos_caja;
create trigger trg_avisar_cobro after insert on public.movimientos_caja
  for each row execute function public.avisar_cobro();

revoke execute on function public.avisos_app_enviar(), public.avisar_nota_nueva(), public.avisar_venta(), public.avisar_cobro() from public, anon, authenticated;
