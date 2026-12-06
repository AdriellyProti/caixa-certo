-- =========================================================
-- Caixa Certo - Migração 003: senha do dono (PIN) e taxas da maquininha
-- Rode UMA vez no SQL Editor do Supabase, no banco que já existe.
-- Não altera nem apaga nada do que já existe: só adiciona.
-- =========================================================

-- 1. Taxas da maquininha (em %), guardadas no perfil
alter table public.usuarios
  add column if not exists taxa_debito numeric(5,2) not null default 0 check (taxa_debito between 0 and 100),
  add column if not exists taxa_credito numeric(5,2) not null default 0 check (taxa_credito between 0 and 100);

-- Taxa em R$ descontada de cada entrada (guardada no dia: mudar a taxa não muda o passado)
alter table public.lancamentos
  add column if not exists taxa numeric(10,2) not null default 0 check (taxa >= 0);

-- 2. Senha do dono (PIN): esconde o saldo, o resumo e os cadastros do funcionário
-- O PIN é guardado criptografado (bcrypt), nunca em texto puro
create extension if not exists pgcrypto with schema extensions;

alter table public.usuarios
  add column if not exists pin_hash text;

-- O app nunca lê o pin_hash: só pergunta "existe PIN?" e "este PIN está certo?"
-- Por isso o app só pode ler as outras colunas do perfil
revoke select on public.usuarios from anon, authenticated;
grant select (id, nome, nome_negocio, email, criado_em, taxa_debito, taxa_credito)
  on public.usuarios to authenticated;
revoke update on public.usuarios from anon, authenticated;
grant update (nome, nome_negocio, taxa_debito, taxa_credito)
  on public.usuarios to authenticated;

-- Existe PIN cadastrado?
create or replace function public.tem_pin()
returns boolean
language sql
stable
security definer set search_path = ''
as $$
  select exists (
    select 1 from public.usuarios where id = auth.uid() and pin_hash is not null
  );
$$;

-- O PIN digitado está certo?
create or replace function public.verificar_pin(pin text)
returns boolean
language sql
stable
security definer set search_path = ''
as $$
  select coalesce(
    (select pin_hash = extensions.crypt(pin, pin_hash)
     from public.usuarios where id = auth.uid()),
    false
  );
$$;

-- Criar ou trocar o PIN. Para trocar, precisa informar o PIN atual
-- (assim o funcionário não consegue trocar a senha do dono).
create or replace function public.definir_pin(pin_atual text, pin_novo text)
returns void
language plpgsql
security definer set search_path = ''
as $$
declare
  hash_atual text;
begin
  if pin_novo !~ '^[0-9]{4,6}$' then
    raise exception 'O PIN deve ter de 4 a 6 números';
  end if;

  select pin_hash into hash_atual from public.usuarios where id = auth.uid();

  if hash_atual is not null and hash_atual <> extensions.crypt(coalesce(pin_atual, ''), hash_atual) then
    raise exception 'PIN atual incorreto';
  end if;

  update public.usuarios
  set pin_hash = extensions.crypt(pin_novo, extensions.gen_salt('bf'))
  where id = auth.uid();
end;
$$;

-- Só usuários logados podem chamar as funções
revoke execute on function public.tem_pin() from public, anon;
revoke execute on function public.verificar_pin(text) from public, anon;
revoke execute on function public.definir_pin(text, text) from public, anon;
grant execute on function public.tem_pin() to authenticated;
grant execute on function public.verificar_pin(text) to authenticated;
grant execute on function public.definir_pin(text, text) to authenticated;

-- 3. Comanda com pagamento dividido (ex.: parte no PIX, parte no cartão)
-- Cada item da comanda vira um lançamento. Quando o valor de um item é dividido
-- entre duas formas de pagamento, a segunda parte é marcada como pagamento_parcial:
-- ela soma no valor recebido, mas NÃO mexe no estoque nem conta de novo a quantidade.
alter table public.lancamentos
  add column if not exists comanda_id uuid,
  add column if not exists pagamento_parcial boolean not null default false;

create index if not exists idx_lancamentos_comanda on public.lancamentos (comanda_id);

-- Mesmas funções da migração 002, agora ignorando as partes de pagamento dividido
create or replace function public.guardar_custo_da_venda()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.produto_id is null or new.tipo <> 'entrada' or new.pagamento_parcial then
    new.custo_unitario := null;
  elsif tg_op = 'INSERT' or new.produto_id is distinct from old.produto_id then
    select p.preco_custo into new.custo_unitario
    from public.produtos p
    where p.id = new.produto_id;
  end if;
  return new;
end;
$$;

create or replace function public.atualizar_estoque()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- Desfaz o movimento antigo (edição ou exclusão)
  if tg_op in ('UPDATE', 'DELETE') and old.produto_id is not null and not old.pagamento_parcial then
    update public.produtos
    set estoque = estoque + (case when old.tipo = 'entrada' then old.quantidade else -old.quantidade end)
    where id = old.produto_id;
  end if;

  -- Aplica o movimento novo (cadastro ou edição)
  if tg_op in ('INSERT', 'UPDATE') and new.produto_id is not null and not new.pagamento_parcial then
    update public.produtos
    set estoque = estoque + (case when new.tipo = 'entrada' then -new.quantidade else new.quantidade end)
    where id = new.produto_id;

    -- Compra nova: atualiza o preço de custo com o valor pago por unidade
    if tg_op = 'INSERT' and new.tipo = 'saida' then
      update public.produtos
      set preco_custo = round(new.valor / new.quantidade, 2)
      where id = new.produto_id;
    end if;
  end if;

  return null;
end;
$$;
