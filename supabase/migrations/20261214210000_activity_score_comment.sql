-- The note on profiles.activity_score names admin_users() too, now that the
-- admin centre's Users table shows the score (admins only).
comment on column public.profiles.activity_score is
  'How active the person was over the 28 days before the last refresh (0-100). Written only by refresh_activity_scores() (daily Cron); never readable through the Data API. Used inside friend_suggestions() for ranking, and shown to admins only by admin_users().';
