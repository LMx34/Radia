-- Radia, Stage 2: profile photos.
--
-- Photos live in a PRIVATE storage bucket, so only signed-in people can see
-- them (the app passes them on). Everyone can add, replace or remove photos
-- only in their own folder, named after their user id, and can only point
-- their profile at a photo in that folder.


-- The bucket: private, at most 2 MB per photo, images only. (The app shrinks
-- photos to 512 x 512 before uploading, so they're far smaller than this.)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', false, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy "Signed-in people can see profile photos"
  on storage.objects for select
  to authenticated
  using (bucket_id = 'avatars');

create policy "People can add photos to their own folder"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "People can replace photos in their own folder"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "People can remove photos from their own folder"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );


-- Profiles: avatar_url now holds the photo's place in the bucket, e.g.
-- "<your id>/<random id>.jpg", and only ever a file in your own folder.
alter table public.profiles
  add constraint profiles_avatar_url_own_folder
  check (
    avatar_url is null
    or avatar_url ~ ('^' || id::text || '/[0-9a-f-]{36}\.(jpg|png|webp)$')
  );

-- People may now change their own photo (the profile rules already limit
-- them to their own row).
grant update (avatar_url) on table public.profiles to authenticated;


notify pgrst, 'reload schema';
