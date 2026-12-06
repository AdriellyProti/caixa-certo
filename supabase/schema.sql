-- =========================================
-- Caixa Certo - estrutura do banco de dados
-- =========================================

-- 1. Perfil do usuário (a senha fica no Supabase Auth, nunca aqui)
create table public.usuarios (
  id uuid primary key references auth.users(id) on delete cascade,
  nome text not null,
  nome_negocio text not null,
  email text not null unique,
  criado_em timestamptz not null default now()
);

-- 2. Lançamentos (entradas e saídas)
create table public.lancamentos (
  id uuid primary key default gen_random_uuid(),
  usuario_id uuid not null default auth.uid() references public.usuarios(id) on delete cascade,
  tipo text not null check (tipo in ('entrada', 'saida')),
  valor numeric(10,2) not null check (valor > 0),
  data date not null default current_date,
  forma_pagamento text not null check (forma_pagamento in ('debito', 'credito', 'pix', 'dinheiro')),
  categoria text,
  criado_em timestamptz not null default now()
);

-- 3. Contas fixas
create table public.contas_fixas (
  id uuid primary key default gen_random_uuid(),
  usuario_id uuid not null default auth.uid() references public.usuarios(id) on delete cascade,
  descricao text not null,
  valor numeric(10,2) not null check (valor > 0),
  dia_vencimento int not null check (dia_vencimento between 1 and 31),
  ativa boolean not null default true,
  criado_em timestamptz not null default now()
);

-- Índice para o resumo do período carregar rápido (RNF03)
create index idx_lancamentos_usuario_data on public.lancamentos (usuario_id, data);

-- 4. Segurança: RLS (RNF02) - cada usuário só acessa os próprios dados
alter table public.usuarios enable row level security;
alter table public.lancamentos enable row level security;
alter table public.contas_fixas enable row level security;

create policy "usuario acessa o proprio perfil" on public.usuarios
  for all using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

create policy "usuario acessa os proprios lancamentos" on public.lancamentos
  for all using ((select auth.uid()) = usuario_id) with check ((select auth.uid()) = usuario_id);

create policy "usuario acessa as proprias contas fixas" on public.contas_fixas
  for all using ((select auth.uid()) = usuario_id) with check ((select auth.uid()) = usuario_id);

-- 5. Ao se cadastrar, o perfil é criado automaticamente
create function public.criar_perfil_usuario()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
begin
  insert into public.usuarios (id, nome, nome_negocio, email)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'nome', ''),
    coalesce(new.raw_user_meta_data ->> 'nome_negocio', ''),
    new.email
  );
  return new;
end;
$$;

create trigger ao_criar_usuario
  after insert on auth.users
  for each row execute function public.criar_perfil_usuario();

-- =========================================
-- Versão 2: serviços, produtos e estoque
-- (mesmo conteúdo da migracao-002-melhorias.sql)
-- =========================================

-- 1. Serviços (corte, barba...) com preço
create table public.servicos (
  id uuid primary key default gen_random_uuid(),
  usuario_id uuid not null default auth.uid() references public.usuarios(id) on delete cascade,
  nome text not null check (length(trim(nome)) > 0),
  preco numeric(10,2) not null check (preco > 0),
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);

-- 2. Produtos (pomada, cerveja...) com custo, venda e estoque
create table public.produtos (
  id uuid primary key default gen_random_uuid(),
  usuario_id uuid not null default auth.uid() references public.usuarios(id) on delete cascade,
  nome text not null check (length(trim(nome)) > 0),
  preco_custo numeric(10,2) not null default 0 check (preco_custo >= 0),
  preco_venda numeric(10,2) not null check (preco_venda > 0),
  estoque int not null default 0,
  estoque_minimo int not null default 0 check (estoque_minimo >= 0),
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);

-- 3. Novos campos nos lançamentos
alter table public.lancamentos
  add column conta_fixa_id uuid references public.contas_fixas(id) on delete set null,
  add column servico_id uuid references public.servicos(id) on delete set null,
  add column produto_id uuid references public.produtos(id) on delete set null,
  add column quantidade int not null default 1 check (quantidade > 0),
  add column custo_unitario numeric(10,2) check (custo_unitario >= 0);

create index idx_lancamentos_produto on public.lancamentos (produto_id);
create index idx_lancamentos_conta_fixa on public.lancamentos (conta_fixa_id);

-- 4. Segurança (RLS) das tabelas novas
alter table public.servicos enable row level security;
alter table public.produtos enable row level security;

create policy "usuario acessa os proprios servicos" on public.servicos
  for all using ((select auth.uid()) = usuario_id) with check ((select auth.uid()) = usuario_id);

create policy "usuario acessa os proprios produtos" on public.produtos
  for all using ((select auth.uid()) = usuario_id) with check ((select auth.uid()) = usuario_id);

-- 5. Venda de produto: guarda o custo do dia da venda
-- Assim, se o custo mudar depois, o lucro das vendas antigas não muda.
create function public.guardar_custo_da_venda()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.produto_id is null or new.tipo <> 'entrada' then
    new.custo_unitario := null;
  elsif tg_op = 'INSERT' or new.produto_id is distinct from old.produto_id then
    select p.preco_custo into new.custo_unitario
    from public.produtos p
    where p.id = new.produto_id;
  end if;
  return new;
end;
$$;

create trigger antes_de_salvar_lancamento
  before insert or update on public.lancamentos
  for each row execute function public.guardar_custo_da_venda();

-- 6. Estoque automático
-- Venda (entrada) tira do estoque; compra (despesa) soma no estoque.
-- Ao editar ou excluir um lançamento, o movimento antigo é desfeito.
create function public.atualizar_estoque()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- Desfaz o movimento antigo (edição ou exclusão)
  if tg_op in ('UPDATE', 'DELETE') and old.produto_id is not null then
    update public.produtos
    set estoque = estoque + (case when old.tipo = 'entrada' then old.quantidade else -old.quantidade end)
    where id = old.produto_id;
  end if;

  -- Aplica o movimento novo (cadastro ou edição)
  if tg_op in ('INSERT', 'UPDATE') and new.produto_id is not null then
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

create trigger depois_de_salvar_lancamento
  after insert or update or delete on public.lancamentos
  for each row execute function public.atualizar_estoque();

-- =========================================
-- Versão 3: senha do dono (PIN), taxas da maquininha e comanda
-- (mesmo conteúdo da migracao-003-pin-e-taxas.sql)
-- =========================================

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

-- =========================================
-- Versão 3.1: nome do cliente (mesmo conteúdo da migracao-004-cliente.sql)
-- =========================================

alter table public.lancamentos
  add column if not exists cliente text check (cliente is null or length(cliente) <= 80);
