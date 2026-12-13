SELECT cron.unschedule(jobid)
FROM cron.job
WHERE jobname = 'weekly-cleanup';

DROP FUNCTION IF EXISTS public.cleanup_old_data();
