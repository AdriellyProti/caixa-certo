-- =========================================================
-- Caixa Certo - Migração 004: nome do cliente na comanda
-- Rode UMA vez no SQL Editor do Supabase. Só adiciona uma coluna.
-- =========================================================

alter table public.lancamentos
  add column if not exists cliente text check (cliente is null or length(cliente) <= 80);
