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
                },"activity_hours": {
                  Row: {
                    "day": string,"hour": number,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "day": string,"hour": number,"user_id": string
                  }
                  Update: {
                    "day"?: string,"hour"?: number,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "activity_hours_user_id_fkey"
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
                },"agent_chats": {
                  Row: {
                    "answer_id": string | null,"answer_started_at": string | null,"created_at": string,"id": string,"last_message_at": string,"started_by": string | null,"title": string
                  }
                  ComputedFields: never
                  Insert: {
                    "answer_id"?: string | null,"answer_started_at"?: string | null,"created_at"?: string,"id"?: string,"last_message_at"?: string,"started_by"?: string | null,"title": string
                  }
                  Update: {
                    "answer_id"?: string | null,"answer_started_at"?: string | null,"created_at"?: string,"id"?: string,"last_message_at"?: string,"started_by"?: string | null,"title"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "agent_chats_started_by_fkey"
      columns: ["started_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"agent_messages": {
                  Row: {
                    "asked_by": string | null,"chat_id": string,"content": NonNullable<Json>,"created_at": string,"microdollars": number | null,"position": number,"role": string
                  }
                  ComputedFields: never
                  Insert: {
                    "asked_by"?: string | null,"chat_id": string,"content": NonNullable<Json>,"created_at"?: string,"microdollars"?: number | null,"position": number,"role": string
                  }
                  Update: {
                    "asked_by"?: string | null,"chat_id"?: string,"content"?: NonNullable<Json>,"created_at"?: string,"microdollars"?: number | null,"position"?: number,"role"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "agent_messages_asked_by_fkey"
      columns: ["asked_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "agent_messages_chat_id_fkey"
      columns: ["chat_id"]
isOneToOne: false
      referencedRelation: "agent_chats"
      referencedColumns: ["id"]
    }
                  ]
                },"agent_plans": {
                  Row: {
                    "asked_by": string | null,"chat_id": string | null,"created_at": string,"id": string,"plan": string,"title": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "asked_by"?: string | null,"chat_id"?: string | null,"created_at"?: string,"id"?: string,"plan": string,"title": string,"updated_at"?: string
                  }
                  Update: {
                    "asked_by"?: string | null,"chat_id"?: string | null,"created_at"?: string,"id"?: string,"plan"?: string,"title"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "agent_plans_asked_by_fkey"
      columns: ["asked_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "agent_plans_chat_id_fkey"
      columns: ["chat_id"]
isOneToOne: false
      referencedRelation: "agent_chats"
      referencedColumns: ["id"]
    }
                  ]
                },"agent_pull_requests": {
                  Row: {
                    "author": string,"description": string | null,"labels": (string)[],"merged_at": string | null,"number": number,"opened_at": string,"state": string,"title": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "author": string,"description"?: string | null,"labels"?: (string)[],"merged_at"?: string | null,"number": number,"opened_at": string,"state": string,"title": string,"updated_at": string
                  }
                  Update: {
                    "author"?: string,"description"?: string | null,"labels"?: (string)[],"merged_at"?: string | null,"number"?: number,"opened_at"?: string,"state"?: string,"title"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"agent_recommendations": {
                  Row: {
                    "area": string,"check_on": string,"confidence": string,"decided_at": string | null,"decided_by": string | null,"effort": string,"evidence": string,"id": string,"measure": string,"note": string | null,"place": number,"report_id": string,"status": string,"title": string,"what": string
                  }
                  ComputedFields: never
                  Insert: {
                    "area": string,"check_on": string,"confidence": string,"decided_at"?: string | null,"decided_by"?: string | null,"effort": string,"evidence": string,"id"?: string,"measure": string,"note"?: string | null,"place": number,"report_id": string,"status"?: string,"title": string,"what": string
                  }
                  Update: {
                    "area"?: string,"check_on"?: string,"confidence"?: string,"decided_at"?: string | null,"decided_by"?: string | null,"effort"?: string,"evidence"?: string,"id"?: string,"measure"?: string,"note"?: string | null,"place"?: number,"report_id"?: string,"status"?: string,"title"?: string,"what"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "agent_recommendations_decided_by_fkey"
      columns: ["decided_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "agent_recommendations_report_id_fkey"
      columns: ["report_id"]
isOneToOne: false
      referencedRelation: "agent_reports"
      referencedColumns: ["id"]
    }
                  ]
                },"agent_reports": {
                  Row: {
                    "created_at": string,"failed_tries": number,"figures": Json | null,"id": string,"messages": NonNullable<Json>,"microdollars": number,"origin": string,"problem": string | null,"published_at": string | null,"reveal_date": string,"run_id": string | null,"run_started_at": string | null,"status": string,"words": Json | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"failed_tries"?: number,"figures"?: Json | null,"id"?: string,"messages"?: NonNullable<Json>,"microdollars"?: number,"origin": string,"problem"?: string | null,"published_at"?: string | null,"reveal_date": string,"run_id"?: string | null,"run_started_at"?: string | null,"status"?: string,"words"?: Json | null
                  }
                  Update: {
                    "created_at"?: string,"failed_tries"?: number,"figures"?: Json | null,"id"?: string,"messages"?: NonNullable<Json>,"microdollars"?: number,"origin"?: string,"problem"?: string | null,"published_at"?: string | null,"reveal_date"?: string,"run_id"?: string | null,"run_started_at"?: string | null,"status"?: string,"words"?: Json | null
                  }
                  Relationships: [
                    
                  ]
                },"agent_spending": {
                  Row: {
                    "id": string,"microdollars": number,"model": string,"purpose": string,"set_aside_at": string,"settled_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: string,"microdollars": number,"model": string,"purpose": string,"set_aside_at"?: string,"settled_at"?: string | null
                  }
                  Update: {
                    "id"?: string,"microdollars"?: number,"model"?: string,"purpose"?: string,"set_aside_at"?: string,"settled_at"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"app_settings": {
                  Row: {
                    "auto_friend_owner": boolean,"id": boolean,"mix_tracking_started_at": string | null,"owner_id": string | null,"reveal_tracking_started_at": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "auto_friend_owner"?: boolean,"id"?: boolean,"mix_tracking_started_at"?: string | null,"owner_id"?: string | null,"reveal_tracking_started_at"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "auto_friend_owner"?: boolean,"id"?: boolean,"mix_tracking_started_at"?: string | null,"owner_id"?: string | null,"reveal_tracking_started_at"?: string | null,"updated_at"?: string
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
                },"comment_likes": {
                  Row: {
                    "comment_id": string,"created_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "comment_id": string,"created_at"?: string,"user_id"?: string
                  }
                  Update: {
                    "comment_id"?: string,"created_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "comment_likes_comment_id_fkey"
      columns: ["comment_id"]
isOneToOne: false
      referencedRelation: "comments"
      referencedColumns: ["id"]
    }
                  ]
                },"comments": {
                  Row: {
                    "body": string,"created_at": string,"gif_height": number | null,"gif_id": string | null,"gif_title": string | null,"gif_width": number | null,"id": string,"parent_id": string | null,"pick_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "body": string,"created_at"?: string,"gif_height"?: number | null,"gif_id"?: string | null,"gif_title"?: string | null,"gif_width"?: number | null,"id"?: string,"parent_id"?: string | null,"pick_id": string,"user_id"?: string
                  }
                  Update: {
                    "body"?: string,"created_at"?: string,"gif_height"?: number | null,"gif_id"?: string | null,"gif_title"?: string | null,"gif_width"?: number | null,"id"?: string,"parent_id"?: string | null,"pick_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "comments_parent_id_fkey"
      columns: ["parent_id"]
isOneToOne: false
      referencedRelation: "comments"
      referencedColumns: ["id"]
    },{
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
                },"feedback": {
                  Row: {
                    "ease": number | null,"enjoyment": number | null,"id": string,"improvement": string | null,"problem": string | null,"recommend": number | null,"sent_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "ease"?: number | null,"enjoyment"?: number | null,"id"?: string,"improvement"?: string | null,"problem"?: string | null,"recommend"?: number | null,"sent_at"?: string,"user_id": string
                  }
                  Update: {
                    "ease"?: number | null,"enjoyment"?: number | null,"id"?: string,"improvement"?: string | null,"problem"?: string | null,"recommend"?: number | null,"sent_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "feedback_user_id_fkey"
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
                },"golden_record_notifications": {
                  Row: {
                    "claimed_at": string,"giver_id": string,"pick_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "claimed_at"?: string,"giver_id": string,"pick_id": string
                  }
                  Update: {
                    "claimed_at"?: string,"giver_id"?: string,"pick_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "golden_record_notifications_giver_id_fkey"
      columns: ["giver_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "golden_record_notifications_pick_id_fkey"
      columns: ["pick_id"]
isOneToOne: false
      referencedRelation: "picks"
      referencedColumns: ["id"]
    }
                  ]
                },"golden_records": {
                  Row: {
                    "chosen_at": string,"first_given_at": string,"pick_id": string,"reveal_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "chosen_at"?: string,"first_given_at"?: string,"pick_id": string,"reveal_at": string,"user_id": string
                  }
                  Update: {
                    "chosen_at"?: string,"first_given_at"?: string,"pick_id"?: string,"reveal_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "golden_records_pick_id_fkey"
      columns: ["pick_id"]
isOneToOne: false
      referencedRelation: "picks"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "golden_records_user_id_fkey"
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
                },"mix_comment_likes": {
                  Row: {
                    "comment_id": string,"created_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "comment_id": string,"created_at"?: string,"user_id"?: string
                  }
                  Update: {
                    "comment_id"?: string,"created_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "mix_comment_likes_comment_id_fkey"
      columns: ["comment_id"]
isOneToOne: false
      referencedRelation: "mix_comments"
      referencedColumns: ["id"]
    }
                  ]
                },"mix_comments": {
                  Row: {
                    "answer_id": string,"body": string,"created_at": string,"gif_height": number | null,"gif_id": string | null,"gif_title": string | null,"gif_width": number | null,"id": string,"parent_id": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "answer_id": string,"body": string,"created_at"?: string,"gif_height"?: number | null,"gif_id"?: string | null,"gif_title"?: string | null,"gif_width"?: number | null,"id"?: string,"parent_id"?: string | null,"user_id"?: string
                  }
                  Update: {
                    "answer_id"?: string,"body"?: string,"created_at"?: string,"gif_height"?: number | null,"gif_id"?: string | null,"gif_title"?: string | null,"gif_width"?: number | null,"id"?: string,"parent_id"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "mix_comments_answer_id_fkey"
      columns: ["answer_id"]
isOneToOne: false
      referencedRelation: "mix_answers"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "mix_comments_parent_id_fkey"
      columns: ["parent_id"]
isOneToOne: false
      referencedRelation: "mix_comments"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "mix_comments_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"mix_likes": {
                  Row: {
                    "answer_id": string,"created_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "answer_id": string,"created_at"?: string,"user_id"?: string
                  }
                  Update: {
                    "answer_id"?: string,"created_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "mix_likes_answer_id_fkey"
      columns: ["answer_id"]
isOneToOne: false
      referencedRelation: "mix_answers"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "mix_likes_user_id_fkey"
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
                    "closes_at": string | null,"confirmed": boolean,"created_at": string,"id": string,"opens_at": string | null,"opens_on": string,"prompt": string
                  }
                  ComputedFields: never
                  Insert: {
                    "closes_at"?: string | null,"confirmed"?: boolean,"created_at"?: string,"id"?: string,"opens_at"?: string | null,"opens_on": string,"prompt": string
                  }
                  Update: {
                    "closes_at"?: string | null,"confirmed"?: boolean,"created_at"?: string,"id"?: string,"opens_at"?: string | null,"opens_on"?: string,"prompt"?: string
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
                    "comment": boolean,"friend_request": boolean,"golden_record": boolean,"group_add": boolean,"mix": boolean,"reminder": boolean,"request_accepted": boolean,"reveal": boolean,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "comment"?: boolean,"friend_request"?: boolean,"golden_record"?: boolean,"group_add"?: boolean,"mix"?: boolean,"reminder"?: boolean,"request_accepted"?: boolean,"reveal"?: boolean,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "comment"?: boolean,"friend_request"?: boolean,"golden_record"?: boolean,"group_add"?: boolean,"mix"?: boolean,"reminder"?: boolean,"request_accepted"?: boolean,"reveal"?: boolean,"updated_at"?: string,"user_id"?: string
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
                    "activity_score": number,"activity_score_updated_at": string | null,"avatar_url": string | null,"created_at": string,"display_name": string,"id": string,"name_confirmed": boolean,"preferences": NonNullable<Json>
                  }
                  ComputedFields: never
                  Insert: {
                    "activity_score"?: number,"activity_score_updated_at"?: string | null,"avatar_url"?: string | null,"created_at"?: string,"display_name": string,"id": string,"name_confirmed"?: boolean,"preferences"?: NonNullable<Json>
                  }
                  Update: {
                    "activity_score"?: number,"activity_score_updated_at"?: string | null,"avatar_url"?: string | null,"created_at"?: string,"display_name"?: string,"id"?: string,"name_confirmed"?: boolean,"preferences"?: NonNullable<Json>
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
                },"reveal_opens": {
                  Row: {
                    "opened_at": string,"reveal_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "opened_at"?: string,"reveal_at": string,"user_id": string
                  }
                  Update: {
                    "opened_at"?: string,"reveal_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "reveal_opens_user_id_fkey"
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
                },"unseen_group_adds": {
                  Row: {
                    "group_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "group_id": string,"user_id": string
                  }
                  Update: {
                    "group_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "unseen_group_adds_group_id_user_id_fkey"
      columns: ["group_id","user_id"]
isOneToOne: true
      referencedRelation: "group_members"
      referencedColumns: ["group_id","user_id"]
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
"add_friends_to_group":
{ Args: { "p_friend_ids": (string)[],"p_group_id": string }; Returns: {
              "added_id": string
            }[]
                           },
"admin_churn":
{ Args: { "p_reveal_at": string }; Returns: {
              "active": number,"at_risk": number,"came_back": number,"churned": number,"ever_picked": number,"watchers": number
            }[]
                           },
"admin_cohorts":
{ Args: { "p_latest": string,"p_weeks": number }; Returns: {
              "accounts": number,"first_reveal_at": string,"picked": number,"week": number
            }[]
                           },
"admin_confirm_mix_prompt":
{ Args: { "p_opens_on": string,"p_prompt": string }; Returns: undefined
                           },
"admin_daily_activity":
{ Args: { "p_from": string,"p_to": string }; Returns: {
              "active_users": number,"day": string,"visits": number
            }[]
                           },
"admin_daily_golden_records":
{ Args: { "p_from": string,"p_to": string }; Returns: {
              "day": string,"golden_records": number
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
"admin_feedback":
{ Args: Record<PropertyKey, never>; Returns: {
              "display_name": string,"ease": number,"enjoyment": number,"id": string,"improvement": string,"problem": string,"recommend": number,"sent_at": string,"user_id": string
            }[]
                           },
"admin_feedback_summary":
{ Args: Record<PropertyKey, never>; Returns: {
              "ease_average": number,"ease_count": number,"enjoyment_average": number,"enjoyment_count": number,"recommend_average": number,"recommend_count": number,"responses": number
            }[]
                           },
"admin_gif_comment_counts":
{ Args: { "p_from": string,"p_to": string }; Returns: {
              "day": string,"gif_comments": number
            }[]
                           },
"admin_gif_comment_total":
{ Args: Record<PropertyKey, never>; Returns: {
              "gif_comments": number
            }[]
                           },
"admin_golden_record_months":
{ Args: { "p_today": string }; Returns: {
              "last_month": number,"this_month": number
            }[]
                           },
"admin_golden_record_weeks":
{ Args: { "p_latest": string,"p_weeks": number }; Returns: {
              "eligible": number,"gave": number,"reveal_at": string
            }[]
                           },
"admin_mix_prompts":
{ Args: Record<PropertyKey, never>; Returns: {
              "answers": number,"answers_day_1": number,"answers_day_2": number,"answers_day_3": number,"answers_day_4": number,"answers_final_6h": number,"avg_reach_percent": number,"avg_views_per_answer": number,"closes_at": string,"commenters": number,"comments": number,"eligible": number,"listens": number,"opened": number,"opens_at": string,"opens_on": string,"prompt": string,"prompt_id": string,"spotify_opens": number,"tracking": string,"viewers_who_opened": number,"views": number
            }[]
                           },
"admin_mix_schedule":
{ Args: Record<PropertyKey, never>; Returns: {
              "closes_at": string,"confirmed": boolean,"opens_at": string,"opens_on": string,"prompt": string
            }[]
                           },
"admin_mix_timeline":
{ Args: { "p_prompt_id": string }; Returns: {
              "answers": number,"hour": string,"opens": number
            }[]
                           },
"admin_notification_stats":
{ Args: Record<PropertyKey, never>; Returns: {
              "confirmed": number,"declined": number,"devices_apple": number,"devices_google": number,"devices_other": number,"later": number,"lost": number,"no_answer": number,"off_comment": number,"off_friend_request": number,"off_mix": number,"off_reminder": number,"off_request_accepted": number,"off_reveal": number,"people": number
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
"admin_retention_weeks":
{ Args: { "p_latest": string,"p_weeks": number }; Returns: {
              "new_accounts": number,"new_picked": number,"opened": number,"picked": number,"picked_again": number,"previous_picked": number,"reveal_at": string,"tracked_since": string
            }[]
                           },
"admin_save_mix_draft":
{ Args: { "p_opens_on": string,"p_prompt": string }; Returns: undefined
                           },
"admin_spotify_open_months":
{ Args: { "p_today": string }; Returns: {
              "last_month": number,"this_month": number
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
"admin_unconfirm_mix_prompt":
{ Args: { "p_opens_on": string }; Returns: undefined
                           },
"admin_usage_heatmap":
{ Args: { "p_from": string,"p_to": string }; Returns: {
              "hour": number,"mix_answerers": number,"pickers": number,"visitors": number,"visits_since": string,"weekday": number
            }[]
                           },
"admin_user_totals":
{ Args: Record<PropertyKey, never>; Returns: {
              "new_users_30d": number,"new_users_7d": number,"total_users": number
            }[]
                           },
"admin_users":
{ Args: { "p_latest"?: string }; Returns: {
              "activity_score": number,"comments": number,"created_at": string,"display_name": string,"eligible_picked": number,"eligible_reveals": number,"first_reveal_picked": boolean,"friends": number,"golden_given": number,"golden_received": number,"groups": number,"last_seen_at": string,"likes": number,"mix_answers": number,"mix_listens": number,"picks": number,"playbacks": number,"recent_picked": number,"recent_reveals": number,"reveals_since_pick": number,"sign_up_method": string,"spotify_opens": number,"streak": number,"tracked_opened": number,"tracked_picks": number,"user_id": string,"visits_30d": number,"visits_7d": number
            }[]
                           },
"agent_add_messages":
{ Args: { "p_answer_id": string,"p_chat_id": string,"p_messages": Json }; Returns: undefined
                           },
"agent_delete_chat":
{ Args: { "p_chat_id": string }; Returns: undefined
                           },
"agent_delete_plan":
{ Args: { "p_plan_id": string }; Returns: undefined
                           },
"agent_finish_answer":
{ Args: { "p_answer_id": string,"p_chat_id": string }; Returns: undefined
                           },
"agent_import_report":
{ Args: { "p_figures": Json,"p_published_at": string,"p_recommendations": Json,"p_reveal_date": string,"p_words": Json }; Returns: undefined
                           },
"agent_join_days":
{ Args: Record<PropertyKey, never>; Returns: {
              "accounts": number,"day": string
            }[]
                           },
"agent_list_chats":
{ Args: Record<PropertyKey, never>; Returns: {
              "answering": boolean,"id": string,"last_message_at": string,"started_by": string,"started_by_name": string,"title": string
            }[]
                           },
"agent_list_plans":
{ Args: Record<PropertyKey, never>; Returns: {
              "asked_by": string,"asked_by_name": string,"chat_id": string,"id": string,"plan": string,"title": string,"updated_at": string
            }[]
                           },
"agent_list_recommendations":
{ Args: { "p_reveal_date": string }; Returns: {
              "area": string,"check_on": string,"confidence": string,"decided_at": string,"decided_by_name": string,"effort": string,"evidence": string,"id": string,"measure": string,"note": string,"place": number,"reveal_date": string,"status": string,"title": string,"what": string
            }[]
                           },
"agent_list_reports":
{ Args: Record<PropertyKey, never>; Returns: {
              "headline": string,"origin": string,"problem": string,"published_at": string,"reveal_date": string,"status": string
            }[]
                           },
"agent_mark_recommendation":
{ Args: { "p_id": string,"p_note": string,"p_status": string }; Returns: undefined
                           },
"agent_month_spending":
{ Args: Record<PropertyKey, never>; Returns: {
              "chat_microdollars": number,"report_microdollars": number
            }[]
                           },
"agent_publish_report":
{ Args: { "p_report_id": string,"p_run_id": string,"p_words": Json }; Returns: undefined
                           },
"agent_purge_chats":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"agent_query":
{ Args: { "p_sql": string }; Returns: {
              "problem": string,"rows": Json,"truncated": boolean
            }[]
                           },
"agent_read_chat":
{ Args: { "p_chat_id": string }; Returns: {
              "asked_by_name": string,"content": Json,"created_at": string,"microdollars": number,"position": number,"role": string
            }[]
                           },
"agent_read_pull_request":
{ Args: { "p_number": number }; Returns: {
              "author": string,"description": string,"labels": (string)[],"merged_at": string,"number": number,"opened_at": string,"state": string,"title": string
            }[]
                           },
"agent_read_report":
{ Args: { "p_reveal_date": string }; Returns: {
              "figures": Json,"microdollars": number,"origin": string,"problem": string,"published_at": string,"reveal_date": string,"status": string,"words": Json
            }[]
                           },
"agent_report_failed":
{ Args: { "p_problem": string,"p_report_id": string,"p_run_id": string }; Returns: undefined
                           },
"agent_save_plan":
{ Args: { "p_asked_by": string,"p_chat_id": string,"p_plan": string,"p_plan_id": string,"p_title": string }; Returns: string
                           },
"agent_save_report_step":
{ Args: { "p_figures": Json,"p_messages": Json,"p_microdollars": number,"p_report_id": string,"p_run_id": string }; Returns: undefined
                           },
"agent_save_sync":
{ Args: { "p_pull_requests": Json,"p_read_at"?: string,"p_remove": (number)[] }; Returns: undefined
                           },
"agent_search_pull_requests":
{ Args: { "p_from": string,"p_state": string,"p_to": string,"p_words": string }; Returns: {
              "author": string,"labels": (string)[],"merged_at": string,"number": number,"opened_at": string,"state": string,"title": string
            }[]
                           },
"agent_set_aside":
{ Args: { "p_max_microdollars": number,"p_model": string,"p_purpose": string }; Returns: string
                           },
"agent_settle":
{ Args: { "p_id": string,"p_microdollars": number }; Returns: undefined
                           },
"agent_start_answer":
{ Args: { "p_asked_by": string,"p_chat_id": string,"p_content": Json,"p_title": string }; Returns: {
              "answer_id": string,"chat_id": string
            }[]
                           },
"agent_start_report":
{ Args: { "p_again": boolean,"p_origin": string,"p_reveal_at": string }; Returns: {
              "figures": Json,"messages": Json,"microdollars": number,"report_id": string,"run_id": string
            }[]
                           },
"agent_sync_failed":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"agent_sync_status":
{ Args: Record<PropertyKey, never>; Returns: {
              "last_failed_at": string,"last_synced_at": string,"merged": number,"open": number
            }[]
                           },
"before_user_created":
{ Args: { "event": Json }; Returns: Json
                           },
"can_see_posts_of":
{ Args: { "p_owner": string,"p_viewer": string }; Returns: boolean
                           },
"cancel_friend_request":
{ Args: { "p_person_id": string }; Returns: string
                           },
"check_code":
{ Args: { "p_code": string }; Returns: {
              "kind": string,"member_count": number,"status": string,"target_id": string,"target_name": string
            }[]
                           },
"claim_golden_record_notifications":
{ Args: { "p_now": string }; Returns: {
              "giver_id": string,"giver_name": string,"owner_id": string,"pick_id": string
            }[]
                           },
"comment_like_counts":
{ Args: { "comment_ids": (string)[] }; Returns: {
              "comment_id": string,"liked_by_author": boolean,"liked_by_you": boolean,"likes": number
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
"friends_to_add":
{ Args: { "p_group_id": string }; Returns: {
              "can_add": boolean,"person_id": string,"person_name": string,"person_photo": string
            }[]
                           },
"give_golden_record":
{ Args: { "p_pick_id": string }; Returns: undefined
                           },
"golden_record_counts":
{ Args: { "pick_ids": (string)[] }; Returns: {
              "golden_records": number,"pick_id": string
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
"has_sent_feedback":
{ Args: Record<PropertyKey, never>; Returns: boolean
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
"mix_comment_like_counts":
{ Args: { "comment_ids": (string)[] }; Returns: {
              "comment_id": string,"liked_by_author": boolean,"liked_by_you": boolean,"likes": number
            }[]
                           },
"mutual_friends":
{ Args: { "p_person_id": string }; Returns: {
              "person_id": string,"person_name": string,"person_photo": string
            }[]
                           },
"my_friend_requests":
{ Args: Record<PropertyKey, never>; Returns: {
              "connected": boolean,"person_id": string,"person_name": string,"person_photo": string,"requested_at": string
            }[]
                           },
"my_group_streaks":
{ Args: { "latest": string,"step"?: string }; Returns: {
              "group_id": string,"streak": number
            }[]
                           },
"my_preferences":
{ Args: Record<PropertyKey, never>; Returns: Json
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
"people_cards":
{ Args: { "person_ids": (string)[] }; Returns: {
              "person_id": string,"person_name": string,"person_photo": string,"relation": string
            }[]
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
"record_reveal_open":
{ Args: { "p_reveal_at": string }; Returns: undefined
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
"release_golden_record_notifications":
{ Args: { "p_giver_ids": (string)[],"p_pick_ids": (string)[] }; Returns: undefined
                           },
"reminder_friends":
{ Args: { "p_people": (string)[],"p_reveal_at": string }; Returns: {
              "friends_picked": number,"names": (string)[],"user_id": string
            }[]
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
"send_feedback":
{ Args: { "p_ease"?: number,"p_enjoyment"?: number,"p_improvement"?: string,"p_problem"?: string,"p_recommend"?: number }; Returns: undefined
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
                           },
"take_back_golden_record":
{ Args: { "p_pick_id": string }; Returns: undefined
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
