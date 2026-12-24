-- keep_warm() went live on 24 December 2026 at 00:23 UTC to keep the busy tables in memory: 147,000 page reads every thirty
-- seconds. The machine has half a gigabyte of memory, so what it reads pushes something else out to disk, over and over:
-- 0.6 seconds of work took 3.2 on average, all night, with nobody using the app. Nine hours later Supabase warned that
-- the disk budget was running out. Writing down each run also kept the write-ahead log going, which makes the database put
-- away a new 16 MB piece of it every two minutes. What helps is reading less per page, not reading everything all the time.
set local lock_timeout = '3s';

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname in ('keep-warm', 'keep-warm-tidy');
    delete from cron.job_run_details;
  end if;
end $$;
drop function if exists public.keep_warm();
