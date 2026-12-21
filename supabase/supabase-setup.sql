-- ============================================================================
-- VSTEP CLASS MANAGER — SUPABASE SETUP (AN TOÀN TRÊN DỰ ÁN SUPABASE CHUNG)
-- ============================================================================
-- Giữ nguyên toàn bộ bảng hiện có của VSTEP Speaking, VSTEP Writing và
-- VSTEP Reading & Listening (teachers, profiles, speaking_attempts,
-- writing_submissions, reading_submissions).
--
-- Cách chạy:
-- 1. Mở Supabase Dashboard -> SQL Editor -> New query
-- 2. Dán toàn bộ file này và bấm RUN
-- ============================================================================

-- 1. BẢNG NHẬT KÝ BUỔI DẠY (NỘI DUNG ĐÃ HỌC, BÀI TẬP, HẠN CHÓT, ĐIỂM DANH VẮNG)
create table if not exists public.class_sessions (
  id text primary key,
  class_code text not null,
  session_date date not null default current_date,
  learned_items jsonb not null default '[]'::jsonb,
  homework_items jsonb not null default '[]'::jsonb,
  deadline_at timestamptz,
  deadline_note text not null default '',
  absent_students jsonb not null default '[]'::jsonb,
  session_note text not null default '',
  manual_completions jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_class_sessions_class_date
  on public.class_sessions (class_code, session_date desc, created_at desc);

alter table public.class_sessions enable row level security;

drop policy if exists "Class sessions: teacher manage all" on public.class_sessions;
create policy "Class sessions: teacher manage all"
  on public.class_sessions for all
  using (public.is_teacher())
  with check (public.is_teacher());

-- 2. BẢNG CẤU HÌNH LỚP & HỌC VIÊN NGOÀI HỆ THỐNG (TÙY CHỌN)
create table if not exists public.class_meta (
  class_code text primary key,
  display_note text not null default '',
  extra_students jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.class_meta enable row level security;

drop policy if exists "Class meta: teacher manage all" on public.class_meta;
create policy "Class meta: teacher manage all"
  on public.class_meta for all
  using (public.is_teacher())
  with check (public.is_teacher());

-- 3. CẤP QUYỀN TRUY CẬP
grant usage on schema public to anon, authenticated, service_role;
grant select, insert, update, delete on table public.class_sessions to authenticated, service_role;
grant select, insert, update, delete on table public.class_meta to authenticated, service_role;

-- 4. BẬT REALTIME CHO CÁC BẢNG NỘP BÀI ĐỂ THEO DÕI TIẾN ĐỘ THEO THỜI GIAN THỰC
do $$
declare
  tbl text;
begin
  foreach tbl in array array['speaking_attempts', 'writing_submissions', 'reading_submissions']
  loop
    if exists (
      select 1 from information_schema.tables
      where table_schema = 'public' and table_name = tbl
    ) and not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = tbl
    ) then
      execute format('alter publication supabase_realtime add table public.%I', tbl);
    end if;
  end loop;
end $$;
