// Generated from the database by the Supabase CLI. Do not edit by hand.
// Regenerate after each migration (see the database-migrations notes).

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: '17.1'
  }
  "public": {
          Tables: {
            "activity_days": {
                  Row: {
                    "day": string,"last_seen_at": string,"user_id": string,"visits": number
                  }
                  ComputedFields: never
                  Insert: {
                    "day": string,"last_seen_at"?: string,"user_id": string,"visits"?: number
                  }
                  Update: {
                    "day"?: string,"last_seen_at"?: string,"user_id"?: string,"visits"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "activity_days_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"admins": {
                  Row: {
                    "added_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "added_at"?: string,"user_id": string
                  }
                  Update: {
                    "added_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "admins_user_id_fkey"
      columns: ["user_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"app_settings": {
                  Row: {
                    "auto_friend_owner": boolean,"id": boolean,"mix_tracking_started_at": string | null,"owner_id": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "auto_friend_owner"?: boolean,"id"?: boolean,"mix_tracking_started_at"?: string | null,"owner_id"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "auto_friend_owner"?: boolean,"id"?: boolean,"mix_tracking_started_at"?: string | null,"owner_id"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "app_settings_owner_id_fkey"
      columns: ["owner_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"comments": {
                  Row: {
                    "body": string,"created_at": string,"id": string,"pick_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "body": string,"created_at"?: string,"id"?: string,"pick_id": string,"user_id"?: string
                  }
                  Update: {
                    "body"?: string,"created_at"?: string,"id"?: string,"pick_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "comments_pick_id_fkey"
      columns: ["pick_id"]
isOneToOne: false
      referencedRelation: "picks"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "comments_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"friend_requests": {
                  Row: {
                    "created_at": string,"from_id": string,"to_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"from_id": string,"to_id": string
                  }
                  Update: {
                    "created_at"?: string,"from_id"?: string,"to_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "friend_requests_from_id_fkey"
      columns: ["from_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "friend_requests_to_id_fkey"
      columns: ["to_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"friend_suggestion_dismissals": {
                  Row: {
                    "dismissed_at": string,"dismissed_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "dismissed_at"?: string,"dismissed_id": string,"user_id": string
                  }
                  Update: {
                    "dismissed_at"?: string,"dismissed_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "friend_suggestion_dismissals_dismissed_id_fkey"
      columns: ["dismissed_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "friend_suggestion_dismissals_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"friendships": {
                  Row: {
                    "created_at": string,"friend_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"friend_id": string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"friend_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "friendships_friend_id_fkey"
      columns: ["friend_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "friendships_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"group_members": {
                  Row: {
                    "group_id": string,"joined_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "group_id": string,"joined_at"?: string,"user_id": string
                  }
                  Update: {
                    "group_id"?: string,"joined_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "group_members_group_id_fkey"
      columns: ["group_id"]
isOneToOne: false
      referencedRelation: "groups"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "group_members_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"groups": {
                  Row: {
                    "colour": string,"created_at": string,"created_by": string | null,"id": string,"invite_code": string,"name": string
                  }
                  ComputedFields: never
                  Insert: {
                    "colour": string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"invite_code": string,"name": string
                  }
                  Update: {
                    "colour"?: string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"invite_code"?: string,"name"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "groups_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"likes": {
                  Row: {
                    "created_at": string,"pick_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"pick_id": string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"pick_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "likes_pick_id_fkey"
      columns: ["pick_id"]
isOneToOne: false
      referencedRelation: "picks"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "likes_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"mix_answers": {
                  Row: {
                    "album_art_url": string | null,"album_colour": string | null,"album_name": string,"artist_name": string,"caption": string | null,"created_at": string,"id": string,"music": Json | null,"preview_url": string | null,"prompt_id": string,"spotify_track_id": string,"spotify_url": string,"track_name": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "album_art_url"?: string | null,"album_colour"?: string | null,"album_name": string,"artist_name": string,"caption"?: string | null,"created_at"?: string,"id"?: string,"music"?: Json | null,"preview_url"?: string | null,"prompt_id": string,"spotify_track_id": string,"spotify_url": string,"track_name": string,"updated_at"?: string,"user_id"?: string
                  }
                  Update: {
                    "album_art_url"?: string | null,"album_colour"?: string | null,"album_name"?: string,"artist_name"?: string,"caption"?: string | null,"created_at"?: string,"id"?: string,"music"?: Json | null,"preview_url"?: string | null,"prompt_id"?: string,"spotify_track_id"?: string,"spotify_url"?: string,"track_name"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "mix_answers_prompt_id_fkey"
      columns: ["prompt_id"]
isOneToOne: false
      referencedRelation: "mix_prompts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "mix_answers_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"mix_comments": {
                  Row: {
                    "answer_id": string,"body": string,"created_at": string,"id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "answer_id": string,"body": string,"created_at"?: string,"id"?: string,"user_id"?: string
                  }
                  Update: {
                    "answer_id"?: string,"body"?: string,"created_at"?: string,"id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "mix_comments_answer_id_fkey"
      columns: ["answer_id"]
isOneToOne: false
      referencedRelation: "mix_answers"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "mix_comments_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"mix_listens": {
                  Row: {
                    "answer_id": string,"listened_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "answer_id": string,"listened_at"?: string,"user_id": string
                  }
                  Update: {
                    "answer_id"?: string,"listened_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "mix_listens_answer_id_fkey"
      columns: ["answer_id"]
isOneToOne: false
      referencedRelation: "mix_answers"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "mix_listens_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"mix_opens": {
                  Row: {
                    "opened_at": string,"prompt_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "opened_at"?: string,"prompt_id": string,"user_id": string
                  }
                  Update: {
                    "opened_at"?: string,"prompt_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "mix_opens_prompt_id_fkey"
      columns: ["prompt_id"]
isOneToOne: false
      referencedRelation: "mix_prompts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "mix_opens_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"mix_prompts": {
                  Row: {
                    "closes_at": string | null,"created_at": string,"id": string,"opens_at": string | null,"opens_on": string,"prompt": string
                  }
                  ComputedFields: never
                  Insert: {
                    "closes_at"?: string | null,"created_at"?: string,"id"?: string,"opens_at"?: string | null,"opens_on": string,"prompt": string
                  }
                  Update: {
                    "closes_at"?: string | null,"created_at"?: string,"id"?: string,"opens_at"?: string | null,"opens_on"?: string,"prompt"?: string
                  }
                  Relationships: [
                    
                  ]
                },"mix_spotify_open_days": {
                  Row: {
                    "day": string,"opens": number,"prompt_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "day": string,"opens"?: number,"prompt_id": string,"user_id": string
                  }
                  Update: {
                    "day"?: string,"opens"?: number,"prompt_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "mix_spotify_open_days_prompt_id_fkey"
      columns: ["prompt_id"]
isOneToOne: false
      referencedRelation: "mix_prompts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "mix_spotify_open_days_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"mix_views": {
                  Row: {
                    "answer_id": string,"user_id": string,"viewed_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "answer_id": string,"user_id"?: string,"viewed_at"?: string
                  }
                  Update: {
                    "answer_id"?: string,"user_id"?: string,"viewed_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "mix_views_answer_id_fkey"
      columns: ["answer_id"]
isOneToOne: false
      referencedRelation: "mix_answers"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "mix_views_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"notification_settings": {
                  Row: {
                    "comment": boolean,"friend_request": boolean,"reminder": boolean,"request_accepted": boolean,"reveal": boolean,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "comment"?: boolean,"friend_request"?: boolean,"reminder"?: boolean,"request_accepted"?: boolean,"reveal"?: boolean,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "comment"?: boolean,"friend_request"?: boolean,"reminder"?: boolean,"request_accepted"?: boolean,"reveal"?: boolean,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "notification_settings_user_id_fkey"
      columns: ["user_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"personal_codes": {
                  Row: {
                    "code": string,"created_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"created_at"?: string,"user_id": string
                  }
                  Update: {
                    "code"?: string,"created_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "personal_codes_user_id_fkey"
      columns: ["user_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"picks": {
                  Row: {
                    "album_art_url": string | null,"album_colour": string | null,"album_name": string,"artist_name": string,"caption": string | null,"created_at": string,"id": string,"music": Json | null,"preview_url": string | null,"reveal_at": string,"spotify_track_id": string,"spotify_url": string,"track_name": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "album_art_url"?: string | null,"album_colour"?: string | null,"album_name": string,"artist_name": string,"caption"?: string | null,"created_at"?: string,"id"?: string,"music"?: Json | null,"preview_url"?: string | null,"reveal_at": string,"spotify_track_id": string,"spotify_url": string,"track_name": string,"updated_at"?: string,"user_id"?: string
                  }
                  Update: {
                    "album_art_url"?: string | null,"album_colour"?: string | null,"album_name"?: string,"artist_name"?: string,"caption"?: string | null,"created_at"?: string,"id"?: string,"music"?: Json | null,"preview_url"?: string | null,"reveal_at"?: string,"spotify_track_id"?: string,"spotify_url"?: string,"track_name"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "picks_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"playback_days": {
                  Row: {
                    "day": string,"plays": number,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "day": string,"plays"?: number,"user_id": string
                  }
                  Update: {
                    "day"?: string,"plays"?: number,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "playback_days_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"post_listens": {
                  Row: {
                    "first_listened_at": string,"pick_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "first_listened_at"?: string,"pick_id": string,"user_id": string
                  }
                  Update: {
                    "first_listened_at"?: string,"pick_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "post_listens_pick_id_fkey"
      columns: ["pick_id"]
isOneToOne: false
      referencedRelation: "picks"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "post_listens_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "activity_score": number,"activity_score_updated_at": string | null,"avatar_url": string | null,"created_at": string,"display_name": string,"id": string,"name_confirmed": boolean,"preferences": NonNullable<Json>,"spotify_connected_at": string | null,"spotify_prompt_dismissed_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "activity_score"?: number,"activity_score_updated_at"?: string | null,"avatar_url"?: string | null,"created_at"?: string,"display_name": string,"id": string,"name_confirmed"?: boolean,"preferences"?: NonNullable<Json>,"spotify_connected_at"?: string | null,"spotify_prompt_dismissed_at"?: string | null
                  }
                  Update: {
                    "activity_score"?: number,"activity_score_updated_at"?: string | null,"avatar_url"?: string | null,"created_at"?: string,"display_name"?: string,"id"?: string,"name_confirmed"?: boolean,"preferences"?: NonNullable<Json>,"spotify_connected_at"?: string | null,"spotify_prompt_dismissed_at"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"push_subscriptions": {
                  Row: {
                    "auth": string,"created_at": string,"endpoint": string,"p256dh": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "auth": string,"created_at"?: string,"endpoint": string,"p256dh": string,"user_id": string
                  }
                  Update: {
                    "auth"?: string,"created_at"?: string,"endpoint"?: string,"p256dh"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "push_subscriptions_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"sent_announcements": {
                  Row: {
                    "announcement": string,"devices": number | null,"sent_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "announcement": string,"devices"?: number | null,"sent_at"?: string
                  }
                  Update: {
                    "announcement"?: string,"devices"?: number | null,"sent_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"sent_notifications": {
                  Row: {
                    "kind": string,"reveal_at": string,"sent_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "kind": string,"reveal_at": string,"sent_at"?: string
                  }
                  Update: {
                    "kind"?: string,"reveal_at"?: string,"sent_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"song_choices": {
                  Row: {
                    "chosen_at": string,"chosen_on": string,"mix_answer_id": string | null,"pick_id": string | null,"source": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "chosen_at"?: string,"chosen_on": string,"mix_answer_id"?: string | null,"pick_id"?: string | null,"source": string,"user_id": string
                  }
                  Update: {
                    "chosen_at"?: string,"chosen_on"?: string,"mix_answer_id"?: string | null,"pick_id"?: string | null,"source"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "song_choices_mix_answer_id_fkey"
      columns: ["mix_answer_id"]
isOneToOne: true
      referencedRelation: "mix_answers"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "song_choices_pick_id_fkey"
      columns: ["pick_id"]
isOneToOne: true
      referencedRelation: "picks"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "song_choices_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"spotify_connections": {
                  Row: {
                    "access_expires_at": string,"access_token": string,"authorised_at": string,"refresh_token": string,"scopes": (string)[],"spotify_display_name": string | null,"spotify_user_id": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "access_expires_at": string,"access_token": string,"authorised_at"?: string,"refresh_token": string,"scopes"?: (string)[],"spotify_display_name"?: string | null,"spotify_user_id": string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "access_expires_at"?: string,"access_token"?: string,"authorised_at"?: string,"refresh_token"?: string,"scopes"?: (string)[],"spotify_display_name"?: string | null,"spotify_user_id"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "spotify_connections_user_id_fkey"
      columns: ["user_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"spotify_open_days": {
                  Row: {
                    "day": string,"opens": number,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "day": string,"opens"?: number,"user_id": string
                  }
                  Update: {
                    "day"?: string,"opens"?: number,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "spotify_open_days_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"spotify_play_syncs": {
                  Row: {
                    "errors": number,"expired": number,"id": number,"people": number,"plays_saved": number,"quota": number,"ran_at": string,"rate_limited": number
                  }
                  ComputedFields: never
                  Insert: {
                    "errors"?: number,"expired"?: number,"id"?: never,"people": number,"plays_saved": number,"quota"?: number,"ran_at"?: string,"rate_limited"?: number
                  }
                  Update: {
                    "errors"?: number,"expired"?: number,"id"?: never,"people"?: number,"plays_saved"?: number,"quota"?: number,"ran_at"?: string,"rate_limited"?: number
                  }
                  Relationships: [
                    
                  ]
                },"spotify_plays": {
                  Row: {
                    "played_at": string,"spotify_track_id": string,"track": NonNullable<Json>,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "played_at": string,"spotify_track_id": string,"track": NonNullable<Json>,"user_id": string
                  }
                  Update: {
                    "played_at"?: string,"spotify_track_id"?: string,"track"?: NonNullable<Json>,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "spotify_plays_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"spotify_week_playlists": {
                  Row: {
                    "created_at": string,"group_id": string | null,"playlist_id": string,"reveal_at": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"group_id"?: string | null,"playlist_id": string,"reveal_at": string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"group_id"?: string | null,"playlist_id"?: string,"reveal_at"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "spotify_week_playlists_group_id_fkey"
      columns: ["group_id"]
isOneToOne: false
      referencedRelation: "groups"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "spotify_week_playlists_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"spotify_week_saves": {
                  Row: {
                    "created": boolean,"group_id": string | null,"id": number,"reveal_at": string,"saved_at": string,"target": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created": boolean,"group_id"?: string | null,"id"?: never,"reveal_at": string,"saved_at"?: string,"target": string,"user_id": string
                  }
                  Update: {
                    "created"?: boolean,"group_id"?: string | null,"id"?: never,"reveal_at"?: string,"saved_at"?: string,"target"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "spotify_week_saves_group_id_fkey"
      columns: ["group_id"]
isOneToOne: false
      referencedRelation: "groups"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "spotify_week_saves_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"suggestion_friend_requests": {
                  Row: {
                    "accepted_at": string | null,"requested_at": string,"suggested_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "accepted_at"?: string | null,"requested_at"?: string,"suggested_id": string,"user_id": string
                  }
                  Update: {
                    "accepted_at"?: string | null,"requested_at"?: string,"suggested_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "suggestion_friend_requests_suggested_id_fkey"
      columns: ["suggested_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "suggestion_friend_requests_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"timings": {
                  Row: {
                    "detail": string | null,"id": number,"kind": string,"ms": number,"ok": boolean,"recorded_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "detail"?: string | null,"id"?: never,"kind": string,"ms": number,"ok": boolean,"recorded_at"?: string,"user_id": string
                  }
                  Update: {
                    "detail"?: string | null,"id"?: never,"kind"?: string,"ms"?: number,"ok"?: boolean,"recorded_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "timings_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "accept_friend_request":
{ Args: { "p_person_id": string }; Returns: string
                           },
"add_friend":
{ Args: { "p_code": string }; Returns: {
              "status": string,"target_id": string,"target_name": string
            }[]
                           },
"admin_daily_activity":
{ Args: { "p_from": string,"p_to": string }; Returns: {
              "active_users": number,"day": string,"visits": number
            }[]
                           },
"admin_daily_playbacks":
{ Args: { "p_from": string,"p_to": string }; Returns: {
              "day": string,"plays": number
            }[]
                           },
"admin_daily_spotify_opens":
{ Args: { "p_from": string,"p_to": string }; Returns: {
              "day": string,"opens": number
            }[]
                           },
"admin_daily_suggestion_friends":
{ Args: { "p_from": string,"p_to": string }; Returns: {
              "accepted": number,"day": string,"requests": number
            }[]
                           },
"admin_mix_prompts":
{ Args: Record<PropertyKey, never>; Returns: {
              "answers": number,"answers_day_1": number,"answers_day_2": number,"answers_day_3": number,"answers_final_6h": number,"avg_reach_percent": number,"avg_views_per_answer": number,"closes_at": string,"commenters": number,"comments": number,"eligible": number,"listens": number,"opened": number,"opens_at": string,"opens_on": string,"prompt": string,"prompt_id": string,"spotify_opens": number,"tracking": string,"viewers_who_opened": number,"views": number
            }[]
                           },
"admin_mix_timeline":
{ Args: { "p_prompt_id": string }; Returns: {
              "answers": number,"hour": string,"opens": number
            }[]
                           },
"admin_pick_rate":
{ Args: { "p_reveal_at": string }; Returns: {
              "eligible": number,"picked": number
            }[]
                           },
"admin_playback_months":
{ Args: { "p_today": string }; Returns: {
              "last_month": number,"this_month": number
            }[]
                           },
"admin_song_choices":
{ Args: { "p_since": string }; Returns: {
              "choices": number,"day": string,"kind": string,"source": string
            }[]
                           },
"admin_spotify_connections":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"admin_spotify_lookups":
{ Args: { "p_since": string }; Returns: {
              "action": string,"day": string,"lookups": number,"outcome": string,"source": string
            }[]
                           },
"admin_spotify_open_months":
{ Args: { "p_today": string }; Returns: {
              "last_month": number,"this_month": number
            }[]
                           },
"admin_spotify_play_syncs":
{ Args: { "p_since": string }; Returns: {
              "day": string,"errors": number,"expired": number,"people": number,"plays_saved": number,"quota": number,"rate_limited": number,"runs": number
            }[]
                           },
"admin_spotify_week_saves":
{ Args: { "p_since": string }; Returns: {
              "connected": number,"feed_created": number,"feed_updated": number,"group_created": number,"group_updated": number,"reveal_at": string,"savers": number
            }[]
                           },
"admin_suggestion_friend_totals":
{ Args: Record<PropertyKey, never>; Returns: {
              "accepted": number,"requests": number
            }[]
                           },
"admin_timing_breakdown":
{ Args: { "p_kind": string,"p_since": string }; Returns: {
              "detail": string,"failures": number,"p50": number,"p90": number,"p95": number,"p99": number,"samples": number
            }[]
                           },
"admin_timing_daily":
{ Args: { "p_from": string,"p_kind": string,"p_to": string }; Returns: {
              "day": string,"failures": number,"p50": number,"p90": number,"p95": number,"p99": number,"samples": number
            }[]
                           },
"admin_timing_summary":
{ Args: { "p_since": string }; Returns: {
              "failures": number,"kind": string,"p50": number,"p90": number,"p95": number,"p99": number,"samples": number
            }[]
                           },
"admin_user_totals":
{ Args: Record<PropertyKey, never>; Returns: {
              "new_users_30d": number,"new_users_7d": number,"total_users": number
            }[]
                           },
"admin_users":
{ Args: Record<PropertyKey, never>; Returns: {
              "activity_score": number,"comments": number,"created_at": string,"display_name": string,"friends": number,"groups": number,"last_seen_at": string,"likes": number,"mix_answers": number,"mix_listens": number,"picks": number,"playbacks": number,"sign_up_method": string,"spotify_opens": number,"user_id": string,"visits_30d": number,"visits_7d": number
            }[]
                           },
"before_user_created":
{ Args: { "event": Json }; Returns: Json
                           },
"cancel_friend_request":
{ Args: { "p_person_id": string }; Returns: string
                           },
"check_code":
{ Args: { "p_code": string }; Returns: {
              "kind": string,"member_count": number,"status": string,"target_id": string,"target_name": string
            }[]
                           },
"confirm_my_name":
{ Args: { "p_name": string }; Returns: undefined
                           },
"connect_new_account":
{ Args: { "p_code": string,"p_user_id": string }; Returns: {
              "kind": string,"target_id": string,"target_name": string
            }[]
                           },
"create_group":
{ Args: { "p_name": string }; Returns: string
                           },
"decline_friend_request":
{ Args: { "p_person_id": string }; Returns: string
                           },
"dismiss_friend_suggestion":
{ Args: { "target": string }; Returns: undefined
                           },
"dismiss_my_spotify_prompt":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"display_name_taken":
{ Args: { "p_name": string }; Returns: boolean
                           },
"friend_lock_ins":
{ Args: { "reveal": string }; Returns: {
              "locked_in": boolean,"user_id": string
            }[]
                           },
"friend_suggestions":
{ Args: { "max_count"?: number }; Returns: {
              "avatar_url": string,"display_name": string,"mutual_count": number,"user_id": string
            }[]
                           },
"group_lock_ins":
{ Args: { "only_group"?: string,"reveal": string }; Returns: {
              "group_id": string,"locked_in": boolean,"user_id": string
            }[]
                           },
"group_streak":
{ Args: { "latest": string,"p_group": string,"step"?: string }; Returns: number
                           },
"is_admin":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"join_group":
{ Args: { "p_code": string }; Returns: {
              "status": string,"target_id": string,"target_name": string
            }[]
                           },
"leave_group":
{ Args: { "p_group_id": string }; Returns: undefined
                           },
"mix_answerers":
{ Args: { "p_prompt_id": string }; Returns: {
              "person_id": string,"person_name": string,"person_photo": string
            }[]
                           },
"my_friend_requests":
{ Args: Record<PropertyKey, never>; Returns: {
              "connected": boolean,"person_id": string,"person_name": string,"person_photo": string,"requested_at": string
            }[]
                           },
"my_preferences":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"my_spotify_status":
{ Args: Record<PropertyKey, never>; Returns: {
              "connected": boolean,"prompt_dismissed": boolean,"spotify_display_name": string
            }[]
                           },
"new_group_code":
{ Args: { "p_group_id": string }; Returns: string
                           },
"new_personal_code":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"notification_keys":
{ Args: Record<PropertyKey, never>; Returns: {
              "cron_secret": string,"vapid_private_key": string,"vapid_public_key": string
            }[]
                           },
"password_reset_allowed":
{ Args: { "p_email": string }; Returns: boolean
                           },
"pick_streaks":
{ Args: { "latest": string,"people": (string)[],"step"?: string }; Returns: {
              "streak": number,"user_id": string
            }[]
                           },
"post_counts":
{ Args: { "pick_ids": (string)[] }; Returns: {
              "comments": number,"likes": number,"listeners": number,"pick_id": string
            }[]
                           },
"post_listen_counts":
{ Args: { "pick_ids": (string)[] }; Returns: {
              "listeners": number,"pick_id": string
            }[]
                           },
"purge_old_spotify_plays":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"purge_old_timings":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"purge_unconfirmed_accounts":
{ Args: { "p_older_than"?: string }; Returns: number
                           },
"record_mix_listen":
{ Args: { "p_answer_id": string }; Returns: undefined
                           },
"record_mix_open":
{ Args: { "p_prompt_id": string }; Returns: undefined
                           },
"record_mix_spotify_open":
{ Args: { "p_answer_id": string }; Returns: undefined
                           },
"record_playback":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"record_post_listen":
{ Args: { "pick_id": string }; Returns: undefined
                           },
"record_spotify_open":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"record_timings":
{ Args: { "p_events": Json }; Returns: number
                           },
"record_visit":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"refresh_activity_scores":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"remove_friend":
{ Args: { "p_friend_id": string }; Returns: undefined
                           },
"remove_group_member":
{ Args: { "p_group_id": string,"p_member_id": string }; Returns: undefined
                           },
"remove_push_subscription":
{ Args: { "p_endpoint": string }; Returns: undefined
                           },
"request_friend_from_suggestion":
{ Args: { "p_person_id": string }; Returns: string
                           },
"save_push_subscription":
{ Args: { "p_auth": string,"p_endpoint": string,"p_p256dh": string }; Returns: undefined
                           },
"search_people":
{ Args: { "p_query": string }; Returns: {
              "connected": boolean,"person_id": string,"person_name": string,"person_photo": string,"relation": string
            }[]
                           },
"send_friend_request":
{ Args: { "p_person_id": string }; Returns: string
                           },
"set_my_preference":
{ Args: { "key": string,"value": Json }; Returns: Json
                           },
"set_notification_setting":
{ Args: { "p_kind": string,"p_on": boolean }; Returns: undefined
                           },
"setup_notifications":
{ Args: { "p_cron_secret": string,"p_site_url": string,"p_vapid_private_key": string,"p_vapid_public_key": string }; Returns: string
                           },
"song_pick_counts":
{ Args: { "pick_ids": (string)[] }; Returns: {
              "before": number,"pick_id": string,"this_week": number
            }[]
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Insert: infer I
    }
    ? I
    : never
  : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Update: infer U
    }
    ? U
    : never
  : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "public": {
          Enums: {
            
          }
        }
} as const
