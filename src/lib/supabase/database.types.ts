/**
 * Supabase Database TypeScript definitions for Converge (Research Workspace).
 * Reflects migrations through:
 *   - 20261205000001_m0_core_schema.sql
 *   - 20261205000002_m0_rls_and_security.sql
 *   - 20261206000001_upvotes_and_private_saved_items.sql
 */

import type { SupabaseClient } from "@supabase/supabase-js";

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export const STARTER_SAVED_CATEGORY_NAMES = [
  "Research Gap",
  "Key Idea",
  "Methodology",
] as const;

export type StarterSavedCategoryName =
  (typeof STARTER_SAVED_CATEGORY_NAMES)[number];

export type GroupRoleDb = "owner" | "admin" | "member";
export type InvitationRoleDb = "admin" | "member";
export type InvitationStatusDb =
  | "pending"
  | "accepted"
  | "declined"
  | "revoked"
  | "expired";
export type ProjectStatusDb =
  | "exploring"
  | "literature_review"
  | "research_planning"
  | "experimentation"
  | "completed";
export type PaperVisibilityScopeDb = "public_cached" | "group_private";
export type PaperMetadataSourceDb =
  | "crossref"
  | "openalex"
  | "semantic_scholar"
  | "arxiv"
  | "manual";
export type MetadataVerificationStateDb =
  | "provider_verified"
  | "partial_unverified"
  | "manual_unverified"
  | "stale";
export type ReadingProgressStatusDb = "unread" | "reading" | "read" | "reviewed";
export type ContributionTypeDb =
  | "question"
  | "insight"
  | "observation"
  | "critique"
  | "limitation"
  | "research_gap_candidate"
  | "resource";
export type EpistemicRoleDb = "evidence" | "interpretation" | "hypothesis";
export type ActivityEventTypeDb =
  | "member_joined"
  | "paper_added"
  | "thread_created"
  | "contribution_posted"
  | "project_updated";
export type MetadataLookupCacheStatusDb = "hit" | "not_found" | "error";

export type Database = {
  public: {
    Tables: {
      users: {
        Row: {
          id: string;
          email: string;
          email_verified_at: string | null;
          display_name: string;
          avatar_url: string | null;
          short_bio: string | null;
          institution: string | null;
          academic_level: string | null;
          research_interests: string[];
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          email: string;
          email_verified_at?: string | null;
          display_name: string;
          avatar_url?: string | null;
          short_bio?: string | null;
          institution?: string | null;
          academic_level?: string | null;
          research_interests?: string[];
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          email?: string;
          email_verified_at?: string | null;
          display_name?: string;
          avatar_url?: string | null;
          short_bio?: string | null;
          institution?: string | null;
          academic_level?: string | null;
          research_interests?: string[];
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      groups: {
        Row: {
          id: string;
          name: string;
          description: string | null;
          owner_id: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          description?: string | null;
          owner_id: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          name?: string;
          description?: string | null;
          owner_id?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "groups_owner_id_fkey";
            columns: ["owner_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      group_members: {
        Row: {
          id: string;
          group_id: string;
          user_id: string;
          role: GroupRoleDb;
          joined_at: string;
        };
        Insert: {
          id?: string;
          group_id: string;
          user_id: string;
          role: GroupRoleDb;
          joined_at?: string;
        };
        Update: {
          id?: string;
          group_id?: string;
          user_id?: string;
          role?: GroupRoleDb;
          joined_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "group_members_group_id_fkey";
            columns: ["group_id"];
            isOneToOne: false;
            referencedRelation: "groups";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "group_members_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      group_invitations: {
        Row: {
          id: string;
          group_id: string;
          invited_by_user_id: string;
          invited_email: string | null;
          role: InvitationRoleDb;
          token_hash: string;
          status: InvitationStatusDb;
          expires_at: string;
          accepted_by_user_id: string | null;
          accepted_at: string | null;
          revoked_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          group_id: string;
          invited_by_user_id: string;
          invited_email?: string | null;
          role?: InvitationRoleDb;
          token_hash: string;
          status?: InvitationStatusDb;
          expires_at: string;
          accepted_by_user_id?: string | null;
          accepted_at?: string | null;
          revoked_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          group_id?: string;
          invited_by_user_id?: string;
          invited_email?: string | null;
          role?: InvitationRoleDb;
          token_hash?: string;
          status?: InvitationStatusDb;
          expires_at?: string;
          accepted_by_user_id?: string | null;
          accepted_at?: string | null;
          revoked_at?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "group_invitations_group_id_fkey";
            columns: ["group_id"];
            isOneToOne: false;
            referencedRelation: "groups";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "group_invitations_invited_by_user_id_fkey";
            columns: ["invited_by_user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "group_invitations_accepted_by_user_id_fkey";
            columns: ["accepted_by_user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      projects: {
        Row: {
          id: string;
          group_id: string;
          created_by_user_id: string;
          title: string;
          description: string | null;
          research_objectives: string | null;
          status: ProjectStatusDb;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          group_id: string;
          created_by_user_id: string;
          title: string;
          description?: string | null;
          research_objectives?: string | null;
          status?: ProjectStatusDb;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          group_id?: string;
          created_by_user_id?: string;
          title?: string;
          description?: string | null;
          research_objectives?: string | null;
          status?: ProjectStatusDb;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "projects_group_id_fkey";
            columns: ["group_id"];
            isOneToOne: false;
            referencedRelation: "groups";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "projects_created_by_user_id_fkey";
            columns: ["created_by_user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      papers: {
        Row: {
          id: string;
          visibility_scope: PaperVisibilityScopeDb;
          owner_group_id: string | null;
          doi: string | null;
          arxiv_id: string | null;
          canonical_url: string | null;
          title: string;
          authors: Json;
          authors_text: string;
          abstract: string | null;
          year: number | null;
          venue: string | null;
          keywords: string[];
          metadata_source: PaperMetadataSourceDb;
          provider_record_id: string | null;
          metadata_verification_state: MetadataVerificationStateDb;
          external_fetched_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          visibility_scope?: PaperVisibilityScopeDb;
          owner_group_id?: string | null;
          doi?: string | null;
          arxiv_id?: string | null;
          canonical_url?: string | null;
          title: string;
          authors?: Json;
          authors_text?: string;
          abstract?: string | null;
          year?: number | null;
          venue?: string | null;
          keywords?: string[];
          metadata_source: PaperMetadataSourceDb;
          provider_record_id?: string | null;
          metadata_verification_state?: MetadataVerificationStateDb;
          external_fetched_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          visibility_scope?: PaperVisibilityScopeDb;
          owner_group_id?: string | null;
          doi?: string | null;
          arxiv_id?: string | null;
          canonical_url?: string | null;
          title?: string;
          authors?: Json;
          authors_text?: string;
          abstract?: string | null;
          year?: number | null;
          venue?: string | null;
          keywords?: string[];
          metadata_source?: PaperMetadataSourceDb;
          provider_record_id?: string | null;
          metadata_verification_state?: MetadataVerificationStateDb;
          external_fetched_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "papers_owner_group_id_fkey";
            columns: ["owner_group_id"];
            isOneToOne: false;
            referencedRelation: "groups";
            referencedColumns: ["id"];
          },
        ];
      };
      project_papers: {
        Row: {
          id: string;
          project_id: string;
          paper_id: string;
          added_by_user_id: string;
          local_summary_note: string | null;
          local_tags: string[];
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          project_id: string;
          paper_id: string;
          added_by_user_id: string;
          local_summary_note?: string | null;
          local_tags?: string[];
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          project_id?: string;
          paper_id?: string;
          added_by_user_id?: string;
          local_summary_note?: string | null;
          local_tags?: string[];
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "project_papers_project_id_fkey";
            columns: ["project_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "project_papers_paper_id_fkey";
            columns: ["paper_id"];
            isOneToOne: false;
            referencedRelation: "papers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "project_papers_added_by_user_id_fkey";
            columns: ["added_by_user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      reading_progress: {
        Row: {
          id: string;
          project_paper_id: string;
          user_id: string;
          status: ReadingProgressStatusDb;
          updated_at: string;
        };
        Insert: {
          id?: string;
          project_paper_id: string;
          user_id: string;
          status?: ReadingProgressStatusDb;
          updated_at?: string;
        };
        Update: {
          id?: string;
          project_paper_id?: string;
          user_id?: string;
          status?: ReadingProgressStatusDb;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "reading_progress_project_paper_id_fkey";
            columns: ["project_paper_id"];
            isOneToOne: false;
            referencedRelation: "project_papers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reading_progress_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      discussion_threads: {
        Row: {
          id: string;
          project_id: string;
          project_paper_id: string;
          created_by_user_id: string;
          title: string;
          is_resolved: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          project_id: string;
          project_paper_id: string;
          created_by_user_id: string;
          title: string;
          is_resolved?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          project_id?: string;
          project_paper_id?: string;
          created_by_user_id?: string;
          title?: string;
          is_resolved?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "discussion_threads_project_id_fkey";
            columns: ["project_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "discussion_threads_project_paper_id_fkey";
            columns: ["project_paper_id"];
            isOneToOne: false;
            referencedRelation: "project_papers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "fk_discussion_threads_project_paper_project";
            columns: ["project_paper_id", "project_id"];
            isOneToOne: false;
            referencedRelation: "project_papers";
            referencedColumns: ["id", "project_id"];
          },
          {
            foreignKeyName: "discussion_threads_created_by_user_id_fkey";
            columns: ["created_by_user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      contributions: {
        Row: {
          id: string;
          thread_id: string;
          parent_id: string | null;
          author_id: string;
          contribution_type: ContributionTypeDb;
          epistemic_role: EpistemicRoleDb;
          body: string;
          page_number: number | null;
          section_label: string | null;
          figure_or_table_label: string | null;
          passage_quote: string | null;
          is_edited: boolean;
          edited_at: string | null;
          deleted_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          thread_id: string;
          parent_id?: string | null;
          author_id: string;
          contribution_type: ContributionTypeDb;
          epistemic_role?: EpistemicRoleDb;
          body: string;
          page_number?: number | null;
          section_label?: string | null;
          figure_or_table_label?: string | null;
          passage_quote?: string | null;
          is_edited?: boolean;
          edited_at?: string | null;
          deleted_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          thread_id?: string;
          parent_id?: string | null;
          author_id?: string;
          contribution_type?: ContributionTypeDb;
          epistemic_role?: EpistemicRoleDb;
          body?: string;
          page_number?: number | null;
          section_label?: string | null;
          figure_or_table_label?: string | null;
          passage_quote?: string | null;
          is_edited?: boolean;
          edited_at?: string | null;
          deleted_at?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "contributions_thread_id_fkey";
            columns: ["thread_id"];
            isOneToOne: false;
            referencedRelation: "discussion_threads";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "contributions_parent_id_fkey";
            columns: ["parent_id"];
            isOneToOne: false;
            referencedRelation: "contributions";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "contributions_author_id_fkey";
            columns: ["author_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      contribution_upvotes: {
        Row: {
          id: string;
          contribution_id: string;
          user_id: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          contribution_id: string;
          user_id: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          contribution_id?: string;
          user_id?: string;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "contribution_upvotes_contribution_id_fkey";
            columns: ["contribution_id"];
            isOneToOne: false;
            referencedRelation: "contributions";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "contribution_upvotes_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      user_saved_categories: {
        Row: {
          id: string;
          user_id: string;
          name: string;
          is_default: boolean;
          sort_order: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          name: string;
          is_default?: boolean;
          sort_order?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          name?: string;
          is_default?: boolean;
          sort_order?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "user_saved_categories_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      promoted_candidates: {
        Row: {
          id: string;
          project_id: string;
          source_contribution_id: string;
          user_id: string;
          category_id: string;
          title: string;
          summary: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          project_id: string;
          source_contribution_id: string;
          user_id: string;
          category_id: string;
          title: string;
          summary: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          project_id?: string;
          source_contribution_id?: string;
          user_id?: string;
          category_id?: string;
          title?: string;
          summary?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "promoted_candidates_project_id_fkey";
            columns: ["project_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "promoted_candidates_source_contribution_id_fkey";
            columns: ["source_contribution_id"];
            isOneToOne: false;
            referencedRelation: "contributions";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "promoted_candidates_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "fk_promoted_candidates_category_owner";
            columns: ["category_id", "user_id"];
            isOneToOne: false;
            referencedRelation: "user_saved_categories";
            referencedColumns: ["id", "user_id"];
          },
        ];
      };
      activity_events: {
        Row: {
          id: string;
          group_id: string;
          project_id: string | null;
          actor_user_id: string | null;
          event_type: ActivityEventTypeDb;
          entity_type: string;
          entity_id: string;
          metadata: Json;
          created_at: string;
        };
        Insert: {
          id?: string;
          group_id: string;
          project_id?: string | null;
          actor_user_id?: string | null;
          event_type: ActivityEventTypeDb;
          entity_type: string;
          entity_id: string;
          metadata?: Json;
          created_at?: string;
        };
        Update: {
          id?: string;
          group_id?: string;
          project_id?: string | null;
          actor_user_id?: string | null;
          event_type?: ActivityEventTypeDb;
          entity_type?: string;
          entity_id?: string;
          metadata?: Json;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "activity_events_group_id_fkey";
            columns: ["group_id"];
            isOneToOne: false;
            referencedRelation: "groups";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "activity_events_project_id_fkey";
            columns: ["project_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "activity_events_actor_user_id_fkey";
            columns: ["actor_user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      notifications: {
        Row: {
          id: string;
          user_id: string;
          group_id: string;
          activity_event_id: string;
          read_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          group_id: string;
          activity_event_id: string;
          read_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          group_id?: string;
          activity_event_id?: string;
          read_at?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "notifications_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "notifications_group_id_fkey";
            columns: ["group_id"];
            isOneToOne: false;
            referencedRelation: "groups";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "notifications_activity_event_id_fkey";
            columns: ["activity_event_id"];
            isOneToOne: false;
            referencedRelation: "activity_events";
            referencedColumns: ["id"];
          },
        ];
      };
      audit_logs: {
        Row: {
          id: string;
          group_id: string | null;
          actor_user_id: string | null;
          target_user_id: string | null;
          action: string;
          details: Json;
          created_at: string;
        };
        Insert: {
          id?: string;
          group_id?: string | null;
          actor_user_id?: string | null;
          target_user_id?: string | null;
          action: string;
          details?: Json;
          created_at?: string;
        };
        Update: {
          id?: string;
          group_id?: string | null;
          actor_user_id?: string | null;
          target_user_id?: string | null;
          action?: string;
          details?: Json;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "audit_logs_group_id_fkey";
            columns: ["group_id"];
            isOneToOne: false;
            referencedRelation: "groups";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "audit_logs_actor_user_id_fkey";
            columns: ["actor_user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "audit_logs_target_user_id_fkey";
            columns: ["target_user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      rate_limits: {
        Row: {
          key: string;
          count: number;
          reset_at: string;
        };
        Insert: {
          key: string;
          count: number;
          reset_at: string;
        };
        Update: {
          key?: string;
          count?: number;
          reset_at?: string;
        };
        Relationships: [];
      };
      metadata_lookup_cache: {
        Row: {
          lookup_key: string;
          status: MetadataLookupCacheStatusDb;
          paper_id: string | null;
          expires_at: string;
        };
        Insert: {
          lookup_key: string;
          status: MetadataLookupCacheStatusDb;
          paper_id?: string | null;
          expires_at: string;
        };
        Update: {
          lookup_key?: string;
          status?: MetadataLookupCacheStatusDb;
          paper_id?: string | null;
          expires_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "metadata_lookup_cache_paper_id_fkey";
            columns: ["paper_id"];
            isOneToOne: false;
            referencedRelation: "papers";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      is_group_member: {
        Args: { p_group_id: string };
        Returns: boolean;
      };
      has_group_role: {
        Args: { p_group_id: string; p_roles: string[] };
        Returns: boolean;
      };
      is_group_record_owner: {
        Args: { p_group_id: string };
        Returns: boolean;
      };
      project_group_id: {
        Args: { p_project_id: string };
        Returns: string | null;
      };
      is_project_member: {
        Args: { p_project_id: string };
        Returns: boolean;
      };
      is_project_paper_member: {
        Args: { p_project_paper_id: string };
        Returns: boolean;
      };
      thread_group_id: {
        Args: { p_thread_id: string };
        Returns: string | null;
      };
      is_thread_member: {
        Args: { p_thread_id: string };
        Returns: boolean;
      };
      is_contribution_member: {
        Args: { p_contribution_id: string };
        Returns: boolean;
      };
      can_upvote_contribution: {
        Args: { p_contribution_id: string };
        Returns: boolean;
      };
      list_group_peer_profiles: {
        Args: { p_group_id: string };
        Returns: {
          user_id: string;
          role: GroupRoleDb;
          joined_at: string;
          display_name: string;
          avatar_url: string | null;
          short_bio: string | null;
          institution: string | null;
          academic_level: string | null;
          research_interests: string[];
        }[];
      };
      seed_default_saved_categories: {
        Args: { p_user_id: string };
        Returns: undefined;
      };
      ensure_default_saved_categories: {
        Args: Record<PropertyKey, never>;
        Returns: Database["public"]["Tables"]["user_saved_categories"]["Row"][];
      };
      check_rate_limit: {
        Args: {
          p_key: string;
          p_limit: number;
          p_window_seconds: number;
        };
        Returns: {
          allowed: boolean;
          remaining: number;
          reset_at: string;
        }[];
      };
      remove_group_member_and_purge: {
        Args: {
          p_group_id: string;
          p_target_user_id: string;
          p_actor_user_id: string;
          p_reason?: string | null;
        };
        Returns: boolean;
      };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type PublicSchema = Database["public"];

export type TableName = keyof PublicSchema["Tables"];

export type Tables<T extends TableName> = PublicSchema["Tables"][T]["Row"];
export type TablesInsert<T extends TableName> = PublicSchema["Tables"][T]["Insert"];
export type TablesUpdate<T extends TableName> = PublicSchema["Tables"][T]["Update"];

export type TypedSupabaseClient = SupabaseClient<Database>;

export type ContributionRow = Tables<"contributions">;
export type ContributionUpvoteRow = Tables<"contribution_upvotes">;
export type ContributionUpvoteInsert = TablesInsert<"contribution_upvotes">;
export type UserSavedCategoryRow = Tables<"user_saved_categories">;
export type UserSavedCategoryInsert = TablesInsert<"user_saved_categories">;
export type UserSavedCategoryUpdate = TablesUpdate<"user_saved_categories">;
export type PromotedCandidateRow = Tables<"promoted_candidates">;
export type PromotedCandidateInsert = TablesInsert<"promoted_candidates">;
export type PromotedCandidateUpdate = TablesUpdate<"promoted_candidates">;
