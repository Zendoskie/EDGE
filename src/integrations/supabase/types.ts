export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18"
  }
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      academic_record_corrections: {
        Row: {
          applied_after: Json | null
          applied_at: string | null
          applied_before: Json | null
          applied_by: string | null
          correction_type: string
          created_at: string
          current_value: string
          evidence_notes: string | null
          id: string
          proposed_value: string
          record_reference: string
          review_notes: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          student_id: string
          subject_id: string | null
          target_attendance_id: string | null
          target_submission_id: string | null
          updated_at: string
        }
        Insert: {
          applied_after?: Json | null
          applied_at?: string | null
          applied_before?: Json | null
          applied_by?: string | null
          correction_type: string
          created_at?: string
          current_value: string
          evidence_notes?: string | null
          id?: string
          proposed_value: string
          record_reference: string
          review_notes?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          student_id: string
          subject_id?: string | null
          target_attendance_id?: string | null
          target_submission_id?: string | null
          updated_at?: string
        }
        Update: {
          applied_after?: Json | null
          applied_at?: string | null
          applied_before?: Json | null
          applied_by?: string | null
          correction_type?: string
          created_at?: string
          current_value?: string
          evidence_notes?: string | null
          id?: string
          proposed_value?: string
          record_reference?: string
          review_notes?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          student_id?: string
          subject_id?: string | null
          target_attendance_id?: string | null
          target_submission_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "academic_record_corrections_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subjects"
            referencedColumns: ["id"]
          },
        ]
      }
      activities: {
        Row: {
          created_at: string | null
          created_by: string | null
          due_date: string | null
          grades_published_at: string | null
          grades_published_by: string | null
          id: string
          max_score: number
          subject_id: string | null
          title: string
          type: string
          weight: number | null
        }
        Insert: {
          created_at?: string | null
          created_by?: string | null
          due_date?: string | null
          grades_published_at?: string | null
          grades_published_by?: string | null
          id?: string
          max_score?: number
          subject_id?: string | null
          title: string
          type: string
          weight?: number | null
        }
        Update: {
          created_at?: string | null
          created_by?: string | null
          due_date?: string | null
          grades_published_at?: string | null
          grades_published_by?: string | null
          id?: string
          max_score?: number
          subject_id?: string | null
          title?: string
          type?: string
          weight?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "activities_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subjects"
            referencedColumns: ["id"]
          },
        ]
      }
      announcement_views: {
        Row: {
          announcement_id: string
          id: string
          user_id: string
          viewed_at: string | null
        }
        Insert: {
          announcement_id: string
          id?: string
          user_id: string
          viewed_at?: string | null
        }
        Update: {
          announcement_id?: string
          id?: string
          user_id?: string
          viewed_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "announcement_views_announcement_id_fkey"
            columns: ["announcement_id"]
            isOneToOne: false
            referencedRelation: "announcements"
            referencedColumns: ["id"]
          },
        ]
      }
      announcements: {
        Row: {
          content: string
          created_at: string | null
          expires_at: string | null
          id: string
          instructor_id: string
          is_pinned: boolean | null
          is_published: boolean | null
          priority: string | null
          published_at: string | null
          subject_id: string
          title: string
          updated_at: string | null
        }
        Insert: {
          content: string
          created_at?: string | null
          expires_at?: string | null
          id?: string
          instructor_id: string
          is_pinned?: boolean | null
          is_published?: boolean | null
          priority?: string | null
          published_at?: string | null
          subject_id: string
          title: string
          updated_at?: string | null
        }
        Update: {
          content?: string
          created_at?: string | null
          expires_at?: string | null
          id?: string
          instructor_id?: string
          is_pinned?: boolean | null
          is_published?: boolean | null
          priority?: string | null
          published_at?: string | null
          subject_id?: string
          title?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "announcements_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subjects"
            referencedColumns: ["id"]
          },
        ]
      }
      attendance: {
        Row: {
          created_at: string | null
          date: string
          id: string
          recorded_by: string | null
          status: string
          student_id: string | null
          subject_id: string | null
        }
        Insert: {
          created_at?: string | null
          date: string
          id?: string
          recorded_by?: string | null
          status: string
          student_id?: string | null
          subject_id?: string | null
        }
        Update: {
          created_at?: string | null
          date?: string
          id?: string
          recorded_by?: string | null
          status?: string
          student_id?: string | null
          subject_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "attendance_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subjects"
            referencedColumns: ["id"]
          },
        ]
      }
      counseling_referrals: {
        Row: {
          counselor_remarks: string | null
          created_at: string
          enrollment_id: string | null
          id: string
          initiated_by: string
          instructor_id: string
          prediction_id: string | null
          recommendation_message: string | null
          referral_type: string
          reinstatement_requested_at: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          student_id: string
          subject_id: string
        }
        Insert: {
          counselor_remarks?: string | null
          created_at?: string
          enrollment_id?: string | null
          id?: string
          initiated_by?: string
          instructor_id: string
          prediction_id?: string | null
          recommendation_message?: string | null
          referral_type?: string
          reinstatement_requested_at?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          student_id: string
          subject_id: string
        }
        Update: {
          counselor_remarks?: string | null
          created_at?: string
          enrollment_id?: string | null
          id?: string
          initiated_by?: string
          instructor_id?: string
          prediction_id?: string | null
          recommendation_message?: string | null
          referral_type?: string
          reinstatement_requested_at?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          student_id?: string
          subject_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "counseling_referrals_enrollment_id_fkey"
            columns: ["enrollment_id"]
            isOneToOne: false
            referencedRelation: "enrollments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "counseling_referrals_prediction_id_fkey"
            columns: ["prediction_id"]
            isOneToOne: false
            referencedRelation: "predictions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "counseling_referrals_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subjects"
            referencedColumns: ["id"]
          },
        ]
      }
      discussion_replies: {
        Row: {
          author_id: string
          content: string
          created_at: string | null
          id: string
          is_deleted: boolean | null
          parent_reply_id: string | null
          thread_id: string
          updated_at: string | null
        }
        Insert: {
          author_id: string
          content: string
          created_at?: string | null
          id?: string
          is_deleted?: boolean | null
          parent_reply_id?: string | null
          thread_id: string
          updated_at?: string | null
        }
        Update: {
          author_id?: string
          content?: string
          created_at?: string | null
          id?: string
          is_deleted?: boolean | null
          parent_reply_id?: string | null
          thread_id?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "discussion_replies_parent_reply_id_fkey"
            columns: ["parent_reply_id"]
            isOneToOne: false
            referencedRelation: "discussion_replies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "discussion_replies_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "discussion_threads"
            referencedColumns: ["id"]
          },
        ]
      }
      discussion_threads: {
        Row: {
          author_id: string
          content: string
          created_at: string | null
          id: string
          is_locked: boolean | null
          is_pinned: boolean | null
          last_reply_at: string | null
          reply_count: number | null
          subject_id: string
          title: string
          updated_at: string | null
        }
        Insert: {
          author_id: string
          content: string
          created_at?: string | null
          id?: string
          is_locked?: boolean | null
          is_pinned?: boolean | null
          last_reply_at?: string | null
          reply_count?: number | null
          subject_id: string
          title: string
          updated_at?: string | null
        }
        Update: {
          author_id?: string
          content?: string
          created_at?: string | null
          id?: string
          is_locked?: boolean | null
          is_pinned?: boolean | null
          last_reply_at?: string | null
          reply_count?: number | null
          subject_id?: string
          title?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "discussion_threads_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subjects"
            referencedColumns: ["id"]
          },
        ]
      }
      email_notifications: {
        Row: {
          channel: string
          id: string
          risk_level: string
          sent_at: string
          student_id: string | null
          subject_id: string | null
        }
        Insert: {
          channel?: string
          id?: string
          risk_level: string
          sent_at?: string
          student_id?: string | null
          subject_id?: string | null
        }
        Update: {
          channel?: string
          id?: string
          risk_level?: string
          sent_at?: string
          student_id?: string | null
          subject_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "email_notifications_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subjects"
            referencedColumns: ["id"]
          },
        ]
      }
      engagement_alerts: {
        Row: {
          acknowledged_at: string | null
          acknowledged_by: string | null
          alert_type: string
          created_at: string
          dedupe_key: string
          from_level: string | null
          from_score: number | null
          id: string
          message: string
          status: string
          student_id: string
          title: string
          to_level: string | null
          to_score: number | null
          updated_at: string
        }
        Insert: {
          acknowledged_at?: string | null
          acknowledged_by?: string | null
          alert_type: string
          created_at?: string
          dedupe_key: string
          from_level?: string | null
          from_score?: number | null
          id?: string
          message: string
          status?: string
          student_id: string
          title: string
          to_level?: string | null
          to_score?: number | null
          updated_at?: string
        }
        Update: {
          acknowledged_at?: string | null
          acknowledged_by?: string | null
          alert_type?: string
          created_at?: string
          dedupe_key?: string
          from_level?: string | null
          from_score?: number | null
          id?: string
          message?: string
          status?: string
          student_id?: string
          title?: string
          to_level?: string | null
          to_score?: number | null
          updated_at?: string
        }
        Relationships: []
      }
      engagement_interventions: {
        Row: {
          action_type: string
          actor_role: string
          alert_id: string | null
          assignments_submitted_delta: number | null
          baseline_assignments_submitted: number | null
          baseline_engagement_level: string | null
          baseline_engagement_score: number | null
          baseline_login_count: number | null
          baseline_risk_level: string | null
          baseline_risk_score: number | null
          completed_at: string | null
          completed_by: string | null
          created_at: string
          engagement_score_delta: number | null
          follow_up_due_at: string | null
          follow_up_notified_at: string | null
          id: string
          instructor_id: string
          login_count_delta: number | null
          metadata: Json
          note: string | null
          outcome_assignments_submitted: number | null
          outcome_engagement_level: string | null
          outcome_engagement_score: number | null
          outcome_login_count: number | null
          outcome_rating: string | null
          outcome_risk_level: string | null
          outcome_risk_score: number | null
          referral_id: string | null
          risk_score_delta: number | null
          status: string
          student_id: string
          subject_id: string | null
          updated_at: string
        }
        Insert: {
          action_type: string
          actor_role?: string
          alert_id?: string | null
          assignments_submitted_delta?: number | null
          baseline_assignments_submitted?: number | null
          baseline_engagement_level?: string | null
          baseline_engagement_score?: number | null
          baseline_login_count?: number | null
          baseline_risk_level?: string | null
          baseline_risk_score?: number | null
          completed_at?: string | null
          completed_by?: string | null
          created_at?: string
          engagement_score_delta?: number | null
          follow_up_due_at?: string | null
          follow_up_notified_at?: string | null
          id?: string
          instructor_id: string
          login_count_delta?: number | null
          metadata?: Json
          note?: string | null
          outcome_assignments_submitted?: number | null
          outcome_engagement_level?: string | null
          outcome_engagement_score?: number | null
          outcome_login_count?: number | null
          outcome_rating?: string | null
          outcome_risk_level?: string | null
          outcome_risk_score?: number | null
          referral_id?: string | null
          risk_score_delta?: number | null
          status?: string
          student_id: string
          subject_id?: string | null
          updated_at?: string
        }
        Update: {
          action_type?: string
          actor_role?: string
          alert_id?: string | null
          assignments_submitted_delta?: number | null
          baseline_assignments_submitted?: number | null
          baseline_engagement_level?: string | null
          baseline_engagement_score?: number | null
          baseline_login_count?: number | null
          baseline_risk_level?: string | null
          baseline_risk_score?: number | null
          completed_at?: string | null
          completed_by?: string | null
          created_at?: string
          engagement_score_delta?: number | null
          follow_up_due_at?: string | null
          follow_up_notified_at?: string | null
          id?: string
          instructor_id?: string
          login_count_delta?: number | null
          metadata?: Json
          note?: string | null
          outcome_assignments_submitted?: number | null
          outcome_engagement_level?: string | null
          outcome_engagement_score?: number | null
          outcome_login_count?: number | null
          outcome_rating?: string | null
          outcome_risk_level?: string | null
          outcome_risk_score?: number | null
          referral_id?: string | null
          risk_score_delta?: number | null
          status?: string
          student_id?: string
          subject_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "engagement_interventions_alert_id_fkey"
            columns: ["alert_id"]
            isOneToOne: false
            referencedRelation: "engagement_alerts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "engagement_interventions_referral_id_fkey"
            columns: ["referral_id"]
            isOneToOne: false
            referencedRelation: "counseling_referrals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "engagement_interventions_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subjects"
            referencedColumns: ["id"]
          },
        ]
      }
      enrollments: {
        Row: {
          enrolled_at: string | null
          id: string
          status: string | null
          student_id: string | null
          subject_id: string | null
        }
        Insert: {
          enrolled_at?: string | null
          id?: string
          status?: string | null
          student_id?: string | null
          subject_id?: string | null
        }
        Update: {
          enrolled_at?: string | null
          id?: string
          status?: string | null
          student_id?: string | null
          subject_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "enrollments_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subjects"
            referencedColumns: ["id"]
          },
        ]
      }
      final_grade_input_versions: {
        Row: {
          last_txid: unknown
          subject_id: string
          version: number
        }
        Insert: {
          last_txid?: unknown
          subject_id: string
          version?: number
        }
        Update: {
          last_txid?: unknown
          subject_id?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "final_grade_input_versions_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: true
            referencedRelation: "subjects"
            referencedColumns: ["id"]
          },
        ]
      }
      final_grade_releases: {
        Row: {
          final_grade: number | null
          released_at: string
          released_by: string | null
          review_flagged_at: string | null
          review_reason: string | null
          status: string
          student_id: string
          subject_id: string
          weights: Json
        }
        Insert: {
          final_grade?: number | null
          released_at?: string
          released_by?: string | null
          review_flagged_at?: string | null
          review_reason?: string | null
          status: string
          student_id: string
          subject_id: string
          weights: Json
        }
        Update: {
          final_grade?: number | null
          released_at?: string
          released_by?: string | null
          review_flagged_at?: string | null
          review_reason?: string | null
          status?: string
          student_id?: string
          subject_id?: string
          weights?: Json
        }
        Relationships: [
          {
            foreignKeyName: "final_grade_releases_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subjects"
            referencedColumns: ["id"]
          },
        ]
      }
      generated_reports: {
        Row: {
          created_by: string
          expires_at: string | null
          file_size: number | null
          file_url: string | null
          generated_at: string | null
          id: string
          parameters: Json | null
          status: string | null
          template_id: string
        }
        Insert: {
          created_by: string
          expires_at?: string | null
          file_size?: number | null
          file_url?: string | null
          generated_at?: string | null
          id?: string
          parameters?: Json | null
          status?: string | null
          template_id: string
        }
        Update: {
          created_by?: string
          expires_at?: string | null
          file_size?: number | null
          file_url?: string | null
          generated_at?: string | null
          id?: string
          parameters?: Json | null
          status?: string | null
          template_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "generated_reports_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "report_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      grade_import_batches: {
        Row: {
          created_at: string
          file_name: string | null
          grades_count: number
          id: string
          imported_by: string | null
          max_scores_count: number
          subject_id: string
          undone_at: string | null
          undone_by: string | null
        }
        Insert: {
          created_at?: string
          file_name?: string | null
          grades_count?: number
          id?: string
          imported_by?: string | null
          max_scores_count?: number
          subject_id: string
          undone_at?: string | null
          undone_by?: string | null
        }
        Update: {
          created_at?: string
          file_name?: string | null
          grades_count?: number
          id?: string
          imported_by?: string | null
          max_scores_count?: number
          subject_id?: string
          undone_at?: string | null
          undone_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "grade_import_batches_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subjects"
            referencedColumns: ["id"]
          },
        ]
      }
      grade_import_changes: {
        Row: {
          activity_id: string
          batch_id: string
          created_at: string
          had_previous: boolean
          id: string
          new_assessment_type: string | null
          new_score: number
          previous_assessment_type: string | null
          previous_score: number | null
          student_id: string
        }
        Insert: {
          activity_id: string
          batch_id: string
          created_at?: string
          had_previous?: boolean
          id?: string
          new_assessment_type?: string | null
          new_score: number
          previous_assessment_type?: string | null
          previous_score?: number | null
          student_id: string
        }
        Update: {
          activity_id?: string
          batch_id?: string
          created_at?: string
          had_previous?: boolean
          id?: string
          new_assessment_type?: string | null
          new_score?: number
          previous_assessment_type?: string | null
          previous_score?: number | null
          student_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "grade_import_changes_activity_id_fkey"
            columns: ["activity_id"]
            isOneToOne: false
            referencedRelation: "activities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "grade_import_changes_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "grade_import_batches"
            referencedColumns: ["id"]
          },
        ]
      }
      grade_import_max_score_changes: {
        Row: {
          activity_id: string
          batch_id: string
          created_at: string
          id: string
          new_max_score: number
          previous_max_score: number
        }
        Insert: {
          activity_id: string
          batch_id: string
          created_at?: string
          id?: string
          new_max_score: number
          previous_max_score: number
        }
        Update: {
          activity_id?: string
          batch_id?: string
          created_at?: string
          id?: string
          new_max_score?: number
          previous_max_score?: number
        }
        Relationships: [
          {
            foreignKeyName: "grade_import_max_score_changes_activity_id_fkey"
            columns: ["activity_id"]
            isOneToOne: false
            referencedRelation: "activities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "grade_import_max_score_changes_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "grade_import_batches"
            referencedColumns: ["id"]
          },
        ]
      }
      intervention_staff_outcomes: {
        Row: {
          completed_by: string
          created_at: string
          intervention_id: string
          outcome_note: string | null
          updated_at: string
        }
        Insert: {
          completed_by: string
          created_at?: string
          intervention_id: string
          outcome_note?: string | null
          updated_at?: string
        }
        Update: {
          completed_by?: string
          created_at?: string
          intervention_id?: string
          outcome_note?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "intervention_staff_outcomes_intervention_id_fkey"
            columns: ["intervention_id"]
            isOneToOne: true
            referencedRelation: "engagement_interventions"
            referencedColumns: ["id"]
          },
        ]
      }
      interventions: {
        Row: {
          id: string
          message: string | null
          prediction_id: string | null
          sent_at: string | null
          status: string | null
          student_id: string | null
          subject_id: string | null
          type: string
        }
        Insert: {
          id?: string
          message?: string | null
          prediction_id?: string | null
          sent_at?: string | null
          status?: string | null
          student_id?: string | null
          subject_id?: string | null
          type: string
        }
        Update: {
          id?: string
          message?: string | null
          prediction_id?: string | null
          sent_at?: string | null
          status?: string | null
          student_id?: string | null
          subject_id?: string | null
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "interventions_prediction_id_fkey"
            columns: ["prediction_id"]
            isOneToOne: false
            referencedRelation: "predictions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "interventions_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subjects"
            referencedColumns: ["id"]
          },
        ]
      }
      learning_recommendations: {
        Row: {
          confidence_score: number | null
          created_at: string | null
          description: string
          expires_at: string | null
          id: string
          is_actioned: boolean | null
          priority: string | null
          recommendation_type: string
          student_id: string
          subject_id: string | null
          title: string
          updated_at: string | null
        }
        Insert: {
          confidence_score?: number | null
          created_at?: string | null
          description: string
          expires_at?: string | null
          id?: string
          is_actioned?: boolean | null
          priority?: string | null
          recommendation_type: string
          student_id: string
          subject_id?: string | null
          title: string
          updated_at?: string | null
        }
        Update: {
          confidence_score?: number | null
          created_at?: string | null
          description?: string
          expires_at?: string | null
          id?: string
          is_actioned?: boolean | null
          priority?: string | null
          recommendation_type?: string
          student_id?: string
          subject_id?: string | null
          title?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "learning_recommendations_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subjects"
            referencedColumns: ["id"]
          },
        ]
      }
      learning_resources: {
        Row: {
          created_at: string | null
          created_by: string | null
          description: string | null
          difficulty_level: number | null
          estimated_time_minutes: number | null
          id: string
          is_active: boolean | null
          resource_type: string
          subject_id: string | null
          tags: string[] | null
          title: string
          updated_at: string | null
          url: string | null
        }
        Insert: {
          created_at?: string | null
          created_by?: string | null
          description?: string | null
          difficulty_level?: number | null
          estimated_time_minutes?: number | null
          id?: string
          is_active?: boolean | null
          resource_type: string
          subject_id?: string | null
          tags?: string[] | null
          title: string
          updated_at?: string | null
          url?: string | null
        }
        Update: {
          created_at?: string | null
          created_by?: string | null
          description?: string | null
          difficulty_level?: number | null
          estimated_time_minutes?: number | null
          id?: string
          is_active?: boolean | null
          resource_type?: string
          subject_id?: string | null
          tags?: string[] | null
          title?: string
          updated_at?: string | null
          url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "learning_resources_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subjects"
            referencedColumns: ["id"]
          },
        ]
      }
      message_read_receipts: {
        Row: {
          id: string
          message_id: string
          read_at: string | null
          user_id: string
        }
        Insert: {
          id?: string
          message_id: string
          read_at?: string | null
          user_id: string
        }
        Update: {
          id?: string
          message_id?: string
          read_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "message_read_receipts_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
        ]
      }
      messages: {
        Row: {
          content: string
          created_at: string | null
          id: string
          is_deleted: boolean | null
          is_read: boolean | null
          message_type: string | null
          receiver_id: string
          reply_to: string | null
          sender_id: string
          subject_id: string | null
          updated_at: string | null
        }
        Insert: {
          content: string
          created_at?: string | null
          id?: string
          is_deleted?: boolean | null
          is_read?: boolean | null
          message_type?: string | null
          receiver_id: string
          reply_to?: string | null
          sender_id: string
          subject_id?: string | null
          updated_at?: string | null
        }
        Update: {
          content?: string
          created_at?: string | null
          id?: string
          is_deleted?: boolean | null
          is_read?: boolean | null
          message_type?: string | null
          receiver_id?: string
          reply_to?: string | null
          sender_id?: string
          subject_id?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "messages_reply_to_fkey"
            columns: ["reply_to"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subjects"
            referencedColumns: ["id"]
          },
        ]
      }
      parent_link_request_history: {
        Row: {
          created_at: string
          decided_at: string | null
          decided_by: string | null
          id: string
          link_id: string
          note: string | null
          parent_user_id: string
          requested_at: string
          status: string
          student_user_id: string
        }
        Insert: {
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          id?: string
          link_id: string
          note?: string | null
          parent_user_id: string
          requested_at?: string
          status: string
          student_user_id: string
        }
        Update: {
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          id?: string
          link_id?: string
          note?: string | null
          parent_user_id?: string
          requested_at?: string
          status?: string
          student_user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "parent_link_request_history_link_id_fkey"
            columns: ["link_id"]
            isOneToOne: false
            referencedRelation: "parent_student_links"
            referencedColumns: ["id"]
          },
        ]
      }
      parent_notification_preferences: {
        Row: {
          created_at: string
          digest_frequency: string
          id: string
          notify_on_attendance_low: boolean
          notify_on_engagement_drop: boolean
          notify_on_final_grade_released: boolean
          notify_on_grade_posted: boolean
          notify_on_referral_created: boolean
          notify_on_risk_change: boolean
          parent_link_id: string
          share_attendance: boolean
          share_engagement: boolean
          share_grades: boolean
          share_risk: boolean
          updated_at: string
        }
        Insert: {
          created_at?: string
          digest_frequency?: string
          id?: string
          notify_on_attendance_low?: boolean
          notify_on_engagement_drop?: boolean
          notify_on_final_grade_released?: boolean
          notify_on_grade_posted?: boolean
          notify_on_referral_created?: boolean
          notify_on_risk_change?: boolean
          parent_link_id: string
          share_attendance?: boolean
          share_engagement?: boolean
          share_grades?: boolean
          share_risk?: boolean
          updated_at?: string
        }
        Update: {
          created_at?: string
          digest_frequency?: string
          id?: string
          notify_on_attendance_low?: boolean
          notify_on_engagement_drop?: boolean
          notify_on_final_grade_released?: boolean
          notify_on_grade_posted?: boolean
          notify_on_referral_created?: boolean
          notify_on_risk_change?: boolean
          parent_link_id?: string
          share_attendance?: boolean
          share_engagement?: boolean
          share_grades?: boolean
          share_risk?: boolean
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "parent_notification_preferences_parent_link_id_fkey"
            columns: ["parent_link_id"]
            isOneToOne: true
            referencedRelation: "parent_student_links"
            referencedColumns: ["id"]
          },
        ]
      }
      parent_registration_requests: {
        Row: {
          completed_at: string | null
          email: string
          full_name: string
          id: string
          id_back_path: string | null
          id_front_path: string | null
          id_verified_at: string | null
          id_verified_by: string | null
          parent_user_id: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          student_decided_at: string | null
          student_decided_by: string | null
          student_id: string
          student_name: string | null
          student_user_id: string
          submitted_at: string
        }
        Insert: {
          completed_at?: string | null
          email: string
          full_name: string
          id?: string
          id_back_path?: string | null
          id_front_path?: string | null
          id_verified_at?: string | null
          id_verified_by?: string | null
          parent_user_id?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          student_decided_at?: string | null
          student_decided_by?: string | null
          student_id: string
          student_name?: string | null
          student_user_id: string
          submitted_at?: string
        }
        Update: {
          completed_at?: string | null
          email?: string
          full_name?: string
          id?: string
          id_back_path?: string | null
          id_front_path?: string | null
          id_verified_at?: string | null
          id_verified_by?: string | null
          parent_user_id?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          student_decided_at?: string | null
          student_decided_by?: string | null
          student_id?: string
          student_name?: string | null
          student_user_id?: string
          submitted_at?: string
        }
        Relationships: []
      }
      parent_student_links: {
        Row: {
          admin_decided_at: string | null
          admin_decided_by: string | null
          decided_at: string | null
          decided_by: string | null
          id: string
          parent_user_id: string
          requested_at: string
          status: string
          student_id_no: string
          student_user_id: string
        }
        Insert: {
          admin_decided_at?: string | null
          admin_decided_by?: string | null
          decided_at?: string | null
          decided_by?: string | null
          id?: string
          parent_user_id: string
          requested_at?: string
          status?: string
          student_id_no: string
          student_user_id: string
        }
        Update: {
          admin_decided_at?: string | null
          admin_decided_by?: string | null
          decided_at?: string | null
          decided_by?: string | null
          id?: string
          parent_user_id?: string
          requested_at?: string
          status?: string
          student_id_no?: string
          student_user_id?: string
        }
        Relationships: []
      }
      parent_student_views: {
        Row: {
          created_at: string
          id: string
          page: string | null
          parent_user_id: string
          student_user_id: string
          viewed_at: string
        }
        Insert: {
          created_at?: string
          id?: string
          page?: string | null
          parent_user_id: string
          student_user_id: string
          viewed_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          page?: string | null
          parent_user_id?: string
          student_user_id?: string
          viewed_at?: string
        }
        Relationships: []
      }
      peer_connections: {
        Row: {
          collaboration_history: string[] | null
          connection_strength: number | null
          created_at: string | null
          id: string
          peer_id: string
          recommended_by: string | null
          student_id: string
          subject_id: string | null
        }
        Insert: {
          collaboration_history?: string[] | null
          connection_strength?: number | null
          created_at?: string | null
          id?: string
          peer_id: string
          recommended_by?: string | null
          student_id: string
          subject_id?: string | null
        }
        Update: {
          collaboration_history?: string[] | null
          connection_strength?: number | null
          created_at?: string | null
          id?: string
          peer_id?: string
          recommended_by?: string | null
          student_id?: string
          subject_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "peer_connections_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subjects"
            referencedColumns: ["id"]
          },
        ]
      }
      predictions: {
        Row: {
          academic_performance: number | null
          activity_average: number | null
          activity_completion_rate: number | null
          assignment_average: number | null
          attendance_rate: number | null
          comprehension_rating: number | null
          confidence: number | null
          created_at: string | null
          exam_average: number | null
          final_exam_average: number | null
          id: string
          laboratory_exam_average: number | null
          midterm_exam_average: number | null
          prediction_type: string
          previous_attendance_rate: number | null
          previous_risk_level: string | null
          project_score: number | null
          quiz_average: number | null
          recommendation: string | null
          risk_level: string
          risk_score: number | null
          student_id: string | null
          subject_id: string | null
        }
        Insert: {
          academic_performance?: number | null
          activity_average?: number | null
          activity_completion_rate?: number | null
          assignment_average?: number | null
          attendance_rate?: number | null
          comprehension_rating?: number | null
          confidence?: number | null
          created_at?: string | null
          exam_average?: number | null
          final_exam_average?: number | null
          id?: string
          laboratory_exam_average?: number | null
          midterm_exam_average?: number | null
          prediction_type: string
          previous_attendance_rate?: number | null
          previous_risk_level?: string | null
          project_score?: number | null
          quiz_average?: number | null
          recommendation?: string | null
          risk_level: string
          risk_score?: number | null
          student_id?: string | null
          subject_id?: string | null
        }
        Update: {
          academic_performance?: number | null
          activity_average?: number | null
          activity_completion_rate?: number | null
          assignment_average?: number | null
          attendance_rate?: number | null
          comprehension_rating?: number | null
          confidence?: number | null
          created_at?: string | null
          exam_average?: number | null
          final_exam_average?: number | null
          id?: string
          laboratory_exam_average?: number | null
          midterm_exam_average?: number | null
          prediction_type?: string
          previous_attendance_rate?: number | null
          previous_risk_level?: string | null
          project_score?: number | null
          quiz_average?: number | null
          recommendation?: string | null
          risk_level?: string
          risk_score?: number | null
          student_id?: string | null
          subject_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "predictions_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subjects"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          account_status: string
          created_at: string | null
          email: string
          full_name: string
          id: string
          parent_email: string | null
          parent_gmail: string | null
          student_id: string | null
          updated_at: string | null
          user_id: string
        }
        Insert: {
          account_status?: string
          created_at?: string | null
          email: string
          full_name: string
          id?: string
          parent_email?: string | null
          parent_gmail?: string | null
          student_id?: string | null
          updated_at?: string | null
          user_id: string
        }
        Update: {
          account_status?: string
          created_at?: string | null
          email?: string
          full_name?: string
          id?: string
          parent_email?: string | null
          parent_gmail?: string | null
          student_id?: string | null
          updated_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      programs: {
        Row: {
          code: string
          created_at: string | null
          created_by: string | null
          description: string | null
          id: string
          name: string
        }
        Insert: {
          code: string
          created_at?: string | null
          created_by?: string | null
          description?: string | null
          id?: string
          name: string
        }
        Update: {
          code?: string
          created_at?: string | null
          created_by?: string | null
          description?: string | null
          id?: string
          name?: string
        }
        Relationships: []
      }
      registration_welcome_email_deliveries: {
        Row: {
          claimed_at: string
          dedupe_key: string
          delivery_status: string
          parent_registration_request_id: string
          sent_at: string | null
          student_id: string
          updated_at: string
        }
        Insert: {
          claimed_at?: string
          dedupe_key: string
          delivery_status: string
          parent_registration_request_id: string
          sent_at?: string | null
          student_id: string
          updated_at?: string
        }
        Update: {
          claimed_at?: string
          dedupe_key?: string
          delivery_status?: string
          parent_registration_request_id?: string
          sent_at?: string | null
          student_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "registration_welcome_email_de_parent_registration_request__fkey"
            columns: ["parent_registration_request_id"]
            isOneToOne: false
            referencedRelation: "parent_registration_requests"
            referencedColumns: ["id"]
          },
        ]
      }
      report_templates: {
        Row: {
          created_at: string | null
          created_by: string | null
          description: string | null
          id: string
          name: string
          template_config: Json | null
          type: string
          updated_at: string | null
        }
        Insert: {
          created_at?: string | null
          created_by?: string | null
          description?: string | null
          id?: string
          name: string
          template_config?: Json | null
          type: string
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          created_by?: string | null
          description?: string | null
          id?: string
          name?: string
          template_config?: Json | null
          type?: string
          updated_at?: string | null
        }
        Relationships: []
      }
      staff_invitations: {
        Row: {
          accepted_at: string | null
          created_at: string
          created_by: string
          department: string | null
          email: string
          expires_at: string
          id: string
          parent_request_id: string | null
          request_id: string | null
          role: Database["public"]["Enums"]["app_role"]
          status: string
          student_request_id: string | null
          token: string
        }
        Insert: {
          accepted_at?: string | null
          created_at?: string
          created_by: string
          department?: string | null
          email: string
          expires_at?: string
          id?: string
          parent_request_id?: string | null
          request_id?: string | null
          role: Database["public"]["Enums"]["app_role"]
          status?: string
          student_request_id?: string | null
          token?: string
        }
        Update: {
          accepted_at?: string | null
          created_at?: string
          created_by?: string
          department?: string | null
          email?: string
          expires_at?: string
          id?: string
          parent_request_id?: string | null
          request_id?: string | null
          role?: Database["public"]["Enums"]["app_role"]
          status?: string
          student_request_id?: string | null
          token?: string
        }
        Relationships: [
          {
            foreignKeyName: "staff_invitations_parent_request_id_fkey"
            columns: ["parent_request_id"]
            isOneToOne: false
            referencedRelation: "parent_registration_requests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_invitations_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "staff_registration_requests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_invitations_student_request_id_fkey"
            columns: ["student_request_id"]
            isOneToOne: false
            referencedRelation: "student_registration_requests"
            referencedColumns: ["id"]
          },
        ]
      }
      staff_registration_requests: {
        Row: {
          department: string | null
          email: string
          full_name: string
          id: string
          id_back_path: string | null
          id_front_path: string | null
          rejection_reason: string | null
          remarks: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          role: Database["public"]["Enums"]["app_role"]
          status: string
          submitted_at: string
        }
        Insert: {
          department?: string | null
          email: string
          full_name: string
          id?: string
          id_back_path?: string | null
          id_front_path?: string | null
          rejection_reason?: string | null
          remarks?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          role: Database["public"]["Enums"]["app_role"]
          status?: string
          submitted_at?: string
        }
        Update: {
          department?: string | null
          email?: string
          full_name?: string
          id?: string
          id_back_path?: string | null
          id_front_path?: string | null
          rejection_reason?: string | null
          remarks?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          role?: Database["public"]["Enums"]["app_role"]
          status?: string
          submitted_at?: string
        }
        Relationships: []
      }
      student_activity: {
        Row: {
          activity_description: string | null
          activity_type: string
          created_at: string | null
          id: string
          login_timestamp: string | null
          source_id: string | null
          student_id: string
          subject_id: string | null
        }
        Insert: {
          activity_description?: string | null
          activity_type: string
          created_at?: string | null
          id?: string
          login_timestamp?: string | null
          source_id?: string | null
          student_id: string
          subject_id?: string | null
        }
        Update: {
          activity_description?: string | null
          activity_type?: string
          created_at?: string | null
          id?: string
          login_timestamp?: string | null
          source_id?: string | null
          student_id?: string
          subject_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "student_activity_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subjects"
            referencedColumns: ["id"]
          },
        ]
      }
      student_daily_time: {
        Row: {
          active_seconds: number
          day: string
          student_id: string
          updated_at: string
        }
        Insert: {
          active_seconds?: number
          day: string
          student_id: string
          updated_at?: string
        }
        Update: {
          active_seconds?: number
          day?: string
          student_id?: string
          updated_at?: string
        }
        Relationships: []
      }
      student_engagement_feedback: {
        Row: {
          counselor_remarks: string | null
          created_at: string
          id: string
          instructor_response: string | null
          message: string
          status: string
          student_id: string
          subject: string | null
        }
        Insert: {
          counselor_remarks?: string | null
          created_at?: string
          id?: string
          instructor_response?: string | null
          message: string
          status?: string
          student_id: string
          subject?: string | null
        }
        Update: {
          counselor_remarks?: string | null
          created_at?: string
          id?: string
          instructor_response?: string | null
          message?: string
          status?: string
          student_id?: string
          subject?: string | null
        }
        Relationships: []
      }
      student_engagement_summary: {
        Row: {
          ai_sessions: number
          announcements_read: number
          assignments_submitted: number
          assignments_viewed: number
          engagement_level: string
          engagement_score: number
          feedback_count: number
          last_login_at: string | null
          modules_viewed: number
          participation_count: number
          previous_engagement_level: string | null
          previous_engagement_score: number | null
          quiz_attempts: number
          student_id: string
          total_login_count: number
          total_time_spent_seconds: number
          updated_at: string | null
        }
        Insert: {
          ai_sessions?: number
          announcements_read?: number
          assignments_submitted?: number
          assignments_viewed?: number
          engagement_level?: string
          engagement_score?: number
          feedback_count?: number
          last_login_at?: string | null
          modules_viewed?: number
          participation_count?: number
          previous_engagement_level?: string | null
          previous_engagement_score?: number | null
          quiz_attempts?: number
          student_id: string
          total_login_count?: number
          total_time_spent_seconds?: number
          updated_at?: string | null
        }
        Update: {
          ai_sessions?: number
          announcements_read?: number
          assignments_submitted?: number
          assignments_viewed?: number
          engagement_level?: string
          engagement_score?: number
          feedback_count?: number
          last_login_at?: string | null
          modules_viewed?: number
          participation_count?: number
          previous_engagement_level?: string | null
          previous_engagement_score?: number | null
          quiz_attempts?: number
          student_id?: string
          total_login_count?: number
          total_time_spent_seconds?: number
          updated_at?: string | null
        }
        Relationships: []
      }
      student_feedback: {
        Row: {
          created_at: string
          details: string | null
          id: string
          instructor_response: string | null
          prediction_id: string | null
          reasons: string[]
          risk_level: string
          student_id: string
          subject_id: string
        }
        Insert: {
          created_at?: string
          details?: string | null
          id?: string
          instructor_response?: string | null
          prediction_id?: string | null
          reasons?: string[]
          risk_level: string
          student_id: string
          subject_id: string
        }
        Update: {
          created_at?: string
          details?: string | null
          id?: string
          instructor_response?: string | null
          prediction_id?: string | null
          reasons?: string[]
          risk_level?: string
          student_id?: string
          subject_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "student_feedback_prediction_id_fkey"
            columns: ["prediction_id"]
            isOneToOne: false
            referencedRelation: "predictions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_feedback_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subjects"
            referencedColumns: ["id"]
          },
        ]
      }
      student_login_history: {
        Row: {
          active_seconds: number
          browser: string | null
          counts_as_login: boolean
          created_at: string | null
          device: string | null
          id: string
          ip_address: string | null
          last_heartbeat_at: string | null
          login_time: string
          logout_time: string | null
          session_duration: number | null
          student_id: string
        }
        Insert: {
          active_seconds?: number
          browser?: string | null
          counts_as_login?: boolean
          created_at?: string | null
          device?: string | null
          id?: string
          ip_address?: string | null
          last_heartbeat_at?: string | null
          login_time?: string
          logout_time?: string | null
          session_duration?: number | null
          student_id: string
        }
        Update: {
          active_seconds?: number
          browser?: string | null
          counts_as_login?: boolean
          created_at?: string | null
          device?: string | null
          id?: string
          ip_address?: string | null
          last_heartbeat_at?: string | null
          login_time?: string
          logout_time?: string | null
          session_duration?: number | null
          student_id?: string
        }
        Relationships: []
      }
      student_programs: {
        Row: {
          created_at: string | null
          id: string
          is_irregular: boolean | null
          program_id: string | null
          student_id: string
          updated_at: string | null
          year_level: number | null
        }
        Insert: {
          created_at?: string | null
          id?: string
          is_irregular?: boolean | null
          program_id?: string | null
          student_id: string
          updated_at?: string | null
          year_level?: number | null
        }
        Update: {
          created_at?: string | null
          id?: string
          is_irregular?: boolean | null
          program_id?: string | null
          student_id?: string
          updated_at?: string | null
          year_level?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "student_programs_program_id_fkey"
            columns: ["program_id"]
            isOneToOne: false
            referencedRelation: "programs"
            referencedColumns: ["id"]
          },
        ]
      }
      student_registration_requests: {
        Row: {
          course: string
          email: string
          full_name: string
          id: string
          is_irregular: boolean
          parent_email: string | null
          rejection_reason: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          student_id: string
          submitted_at: string
          year_level: string
        }
        Insert: {
          course: string
          email: string
          full_name: string
          id?: string
          is_irregular?: boolean
          parent_email?: string | null
          rejection_reason?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          student_id: string
          submitted_at?: string
          year_level: string
        }
        Update: {
          course?: string
          email?: string
          full_name?: string
          id?: string
          is_irregular?: boolean
          parent_email?: string | null
          rejection_reason?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          student_id?: string
          submitted_at?: string
          year_level?: string
        }
        Relationships: []
      }
      student_resource_interactions: {
        Row: {
          created_at: string | null
          feedback: string | null
          id: string
          interaction_type: string
          rating: number | null
          resource_id: string
          student_id: string
          time_spent_minutes: number | null
        }
        Insert: {
          created_at?: string | null
          feedback?: string | null
          id?: string
          interaction_type: string
          rating?: number | null
          resource_id: string
          student_id: string
          time_spent_minutes?: number | null
        }
        Update: {
          created_at?: string | null
          feedback?: string | null
          id?: string
          interaction_type?: string
          rating?: number | null
          resource_id?: string
          student_id?: string
          time_spent_minutes?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "student_resource_interactions_resource_id_fkey"
            columns: ["resource_id"]
            isOneToOne: false
            referencedRelation: "learning_resources"
            referencedColumns: ["id"]
          },
        ]
      }
      study_patterns: {
        Row: {
          activity_type: string
          completion_rate: number | null
          created_at: string | null
          difficulty_rating: number | null
          id: string
          student_id: string
          study_date: string
          study_duration_minutes: number
          subject_id: string | null
          time_of_day: string | null
        }
        Insert: {
          activity_type: string
          completion_rate?: number | null
          created_at?: string | null
          difficulty_rating?: number | null
          id?: string
          student_id: string
          study_date: string
          study_duration_minutes: number
          subject_id?: string | null
          time_of_day?: string | null
        }
        Update: {
          activity_type?: string
          completion_rate?: number | null
          created_at?: string | null
          difficulty_rating?: number | null
          id?: string
          student_id?: string
          study_date?: string
          study_duration_minutes?: number
          subject_id?: string | null
          time_of_day?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "study_patterns_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subjects"
            referencedColumns: ["id"]
          },
        ]
      }
      subject_grading_systems: {
        Row: {
          activity_weight: number
          attendance_weight: number
          created_at: string
          created_by: string
          exam_weight: number
          id: string
          project_weight: number
          subject_id: string
          updated_at: string
        }
        Insert: {
          activity_weight?: number
          attendance_weight?: number
          created_at?: string
          created_by?: string
          exam_weight?: number
          id?: string
          project_weight?: number
          subject_id: string
          updated_at?: string
        }
        Update: {
          activity_weight?: number
          attendance_weight?: number
          created_at?: string
          created_by?: string
          exam_weight?: number
          id?: string
          project_weight?: number
          subject_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "subject_grading_systems_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: true
            referencedRelation: "subjects"
            referencedColumns: ["id"]
          },
        ]
      }
      subjects: {
        Row: {
          academic_year: string | null
          code: string
          created_at: string | null
          id: string
          instructor_id: string | null
          name: string
          program_id: string | null
          semester: string | null
        }
        Insert: {
          academic_year?: string | null
          code: string
          created_at?: string | null
          id?: string
          instructor_id?: string | null
          name: string
          program_id?: string | null
          semester?: string | null
        }
        Update: {
          academic_year?: string | null
          code?: string
          created_at?: string | null
          id?: string
          instructor_id?: string | null
          name?: string
          program_id?: string | null
          semester?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "subjects_program_id_fkey"
            columns: ["program_id"]
            isOneToOne: false
            referencedRelation: "programs"
            referencedColumns: ["id"]
          },
        ]
      }
      submissions: {
        Row: {
          activity_id: string | null
          assessment_type: string | null
          graded_at: string | null
          graded_by: string | null
          id: string
          score: number | null
          student_id: string | null
          submitted_at: string | null
        }
        Insert: {
          activity_id?: string | null
          assessment_type?: string | null
          graded_at?: string | null
          graded_by?: string | null
          id?: string
          score?: number | null
          student_id?: string | null
          submitted_at?: string | null
        }
        Update: {
          activity_id?: string | null
          assessment_type?: string | null
          graded_at?: string | null
          graded_by?: string | null
          id?: string
          score?: number | null
          student_id?: string | null
          submitted_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "submissions_activity_id_fkey"
            columns: ["activity_id"]
            isOneToOne: false
            referencedRelation: "activities"
            referencedColumns: ["id"]
          },
        ]
      }
      user_inbox_notifications: {
        Row: {
          body: string
          created_at: string
          dedupe_key: string | null
          id: string
          read: boolean
          source_name: string
          title: string
          user_id: string
        }
        Insert: {
          body: string
          created_at?: string
          dedupe_key?: string | null
          id?: string
          read?: boolean
          source_name: string
          title: string
          user_id: string
        }
        Update: {
          body?: string
          created_at?: string
          dedupe_key?: string | null
          id?: string
          read?: boolean
          source_name?: string
          title?: string
          user_id?: string
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Insert: {
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      student_activity_logs: {
        Row: {
          activity_description: string | null
          activity_type: string | null
          created_at: string | null
          id: string | null
          login_timestamp: string | null
          source_id: string | null
          student_id: string | null
          subject_id: string | null
        }
        Insert: {
          activity_description?: string | null
          activity_type?: string | null
          created_at?: string | null
          id?: string | null
          login_timestamp?: string | null
          source_id?: string | null
          student_id?: string | null
          subject_id?: string | null
        }
        Update: {
          activity_description?: string | null
          activity_type?: string | null
          created_at?: string | null
          id?: string | null
          login_timestamp?: string | null
          source_id?: string | null
          student_id?: string | null
          subject_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "student_activity_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subjects"
            referencedColumns: ["id"]
          },
        ]
      }
      student_login_logs: {
        Row: {
          active_seconds: number | null
          browser: string | null
          counts_as_login: boolean | null
          created_at: string | null
          device: string | null
          id: string | null
          ip_address: string | null
          last_heartbeat_at: string | null
          login_time: string | null
          logout_time: string | null
          session_duration: number | null
          student_id: string | null
        }
        Insert: {
          active_seconds?: number | null
          browser?: string | null
          counts_as_login?: boolean | null
          created_at?: string | null
          device?: string | null
          id?: string | null
          ip_address?: string | null
          last_heartbeat_at?: string | null
          login_time?: string | null
          logout_time?: string | null
          session_duration?: number | null
          student_id?: string | null
        }
        Update: {
          active_seconds?: number | null
          browser?: string | null
          counts_as_login?: boolean | null
          created_at?: string | null
          device?: string | null
          id?: string | null
          ip_address?: string | null
          last_heartbeat_at?: string | null
          login_time?: string | null
          logout_time?: string | null
          session_duration?: number | null
          student_id?: string | null
        }
        Relationships: []
      }
    }
    Functions: {
      admin_decide_parent_request: {
        Args: { p_decision: string; p_link_id: string }
        Returns: string
      }
      admin_delete_user: {
        Args: { p_target_user_id: string }
        Returns: undefined
      }
      admin_review_parent_request: {
        Args: { p_decision: string; p_request_id: string }
        Returns: string
      }
      admin_review_staff_request: {
        Args: {
          p_rejection_reason?: string
          p_request_id: string
          p_status: string
        }
        Returns: string
      }
      admin_review_student_request: {
        Args: {
          p_rejection_reason?: string
          p_request_id: string
          p_status: string
        }
        Returns: string
      }
      admin_set_account_status: {
        Args: { p_status: string; p_target_user_id: string }
        Returns: undefined
      }
      admin_verify_parent_id: {
        Args: { p_decision: string; p_request_id: string }
        Returns: undefined
      }
      assert_registered_parent_email: {
        Args: { p_email: string; p_student_user_id: string }
        Returns: undefined
      }
      check_staff_request_status: {
        Args: { p_email: string }
        Returns: {
          email_is_registered: boolean
          has_pending_request: boolean
        }[]
      }
      commit_final_grade_releases: {
        Args: {
          p_expected_version: number
          p_released_by: string
          p_rows: Json
          p_subject_id: string
        }
        Returns: Json
      }
      complete_engagement_intervention: {
        Args: {
          p_intervention_id: string
          p_outcome_note?: string
          p_outcome_rating: string
        }
        Returns: string
      }
      complete_parent_invitation: {
        Args: {
          p_id_back_path?: string
          p_id_front_path?: string
          p_token: string
          p_user_id: string
        }
        Returns: undefined
      }
      complete_registration_welcome_email: {
        Args: { p_dedupe_key: string; p_request_id: string }
        Returns: boolean
      }
      complete_staff_invitation: {
        Args: { p_token: string; p_user_id: string }
        Returns: undefined
      }
      complete_student_invitation: {
        Args: { p_token: string; p_user_id: string }
        Returns: undefined
      }
      create_engagement_alert: {
        Args: {
          p_alert_type: string
          p_dedupe_key: string
          p_from_level?: string
          p_from_score?: number
          p_instructor_body?: string
          p_message: string
          p_student_body?: string
          p_student_id: string
          p_title: string
          p_to_level?: string
          p_to_score?: number
        }
        Returns: string
      }
      create_student_guidance_referral: {
        Args: { p_message: string; p_subject_id: string }
        Returns: string
      }
      engagement_actor_role_label: {
        Args: { p_actor_role: string }
        Returns: string
      }
      engagement_outcome_rating_label: {
        Args: { p_rating: string }
        Returns: string
      }
      enroll_self: { Args: { subject_id: string }; Returns: boolean }
      evaluate_engagement_alerts: {
        Args: { p_student_id: string }
        Returns: undefined
      }
      evaluate_engagement_alerts_impl: {
        Args: { p_student_id: string }
        Returns: undefined
      }
      fail_registration_welcome_email: {
        Args: { p_dedupe_key: string; p_request_id: string }
        Returns: boolean
      }
      final_grade_inputs_changed: {
        Args: {
          p_reason: string
          p_student_id: string
          p_subject_id: string
          p_weights?: Json
        }
        Returns: undefined
      }
      format_engagement_followup_notice: {
        Args: {
          p_actor_id: string
          p_actor_role: string
          p_completed?: boolean
          p_student_id: string
        }
        Returns: string
      }
      generate_learning_recommendations: {
        Args: { p_student_id: string; p_subject_id?: string }
        Returns: {
          confidence_score: number
          description: string
          id: string
          priority: string
          recommendation_type: string
          title: string
        }[]
      }
      get_parent_invitation_by_token: {
        Args: { p_token: string }
        Returns: {
          email: string
          expires_at: string
          full_name: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          status: string
          student_id: string
          student_name: string
        }[]
      }
      get_staff_invitation_by_token: {
        Args: { p_token: string }
        Returns: {
          department: string
          email: string
          expires_at: string
          full_name: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          status: string
        }[]
      }
      get_student_invitation_by_token: {
        Args: { p_token: string }
        Returns: {
          course: string
          email: string
          expires_at: string
          full_name: string
          id: string
          is_irregular: boolean
          role: Database["public"]["Enums"]["app_role"]
          status: string
          student_id: string
          year_level: string
        }[]
      }
      get_student_time_spent: {
        Args: { p_student_id: string }
        Returns: {
          month_seconds: number
          today_seconds: number
          total_seconds: number
          week_seconds: number
          yesterday_seconds: number
        }[]
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      import_gradebook: {
        Args: {
          p_file_name: string
          p_grades: Json
          p_max_scores?: Json
          p_subject_id: string
        }
        Returns: Json
      }
      instructor_can_view_student: {
        Args: { p_student_id: string }
        Returns: boolean
      }
      instructor_can_view_student_subject: {
        Args: { p_student_id: string; p_subject_id: string }
        Returns: boolean
      }
      instructor_owns_activity: {
        Args: { p_activity_id: string }
        Returns: boolean
      }
      instructor_owns_subject: {
        Args: { p_subject_id: string }
        Returns: boolean
      }
      instructor_reply_to_feedback: {
        Args: { p_feedback_id: string; p_kind: string; p_response: string }
        Returns: undefined
      }
      latest_student_predictions: {
        Args: { p_student_id: string }
        Returns: {
          activity_average: number
          activity_completion_rate: number
          attendance_rate: number
          comprehension_rating: number
          confidence: number
          created_at: string
          id: string
          laboratory_exam_average: number
          quiz_average: number
          recommendation: string
          risk_level: string
          risk_score: number
          subject_code: string
          subject_id: string
          subject_name: string
        }[]
      }
      log_engagement_intervention:
        | {
            Args: {
              p_action_type: string
              p_alert_id?: string
              p_metadata?: Json
              p_note?: string
              p_notify_student?: boolean
              p_student_id: string
            }
            Returns: string
          }
        | {
            Args: {
              p_action_type: string
              p_alert_id?: string
              p_follow_up_due_at?: string
              p_metadata?: Json
              p_note?: string
              p_notify_student?: boolean
              p_referral_id?: string
              p_student_id: string
              p_subject_id?: string
            }
            Returns: string
          }
      mark_staff_invitation_accepted: {
        Args: { p_token: string }
        Returns: undefined
      }
      notify_engagement_alert_recipients: {
        Args: {
          p_instructor_body: string
          p_student_body: string
          p_student_id: string
          p_title: string
        }
        Returns: undefined
      }
      notify_missing_activity_grades: {
        Args: { p_activity_id: string }
        Returns: {
          email: string
          notification_body: string
          student_id: string
          subject_code: string
          subject_name: string
        }[]
      }
      parent_can_view: {
        Args: { p_scope: string; p_student_id: string }
        Returns: boolean
      }
      parent_has_active_link: {
        Args: { p_student_id: string }
        Returns: boolean
      }
      parent_request_student_link: {
        Args: { p_student_id_no: string }
        Returns: string
      }
      profile_display_name: {
        Args: { p_fallback?: string; p_user_id: string }
        Returns: string
      }
      recompute_student_engagement: {
        Args: { p_student_id: string }
        Returns: undefined
      }
      recompute_student_engagement_internal: {
        Args: { p_student_id: string }
        Returns: undefined
      }
      record_attendance: {
        Args: {
          p_date: string
          p_status: string
          p_student_id: string
          p_subject_id: string
        }
        Returns: {
          created_at: string | null
          date: string
          id: string
          recorded_by: string | null
          status: string
          student_id: string | null
          subject_id: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "attendance"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      record_ai_coach_safety_event: {
        Args: { p_category: string; p_message: string }
        Returns: string
      }
      record_parent_student_view: {
        Args: { p_page?: string; p_student_user_id: string }
        Returns: boolean
      }
      referral_reviewer_names: {
        Args: { p_ids: string[] }
        Returns: {
          referral_id: string
          reviewer_name: string
        }[]
      }
      request_student_reinstatement: {
        Args: { p_enrollment_id: string }
        Returns: string
      }
      resend_staff_invitation: {
        Args: { p_invitation_id: string }
        Returns: {
          department: string
          email: string
          expires_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          token: string
        }[]
      }
      review_record_correction: {
        Args: {
          p_correction_id: string
          p_review_notes?: string
          p_status: string
        }
        Returns: string
      }
      scan_due_intervention_followups: { Args: never; Returns: number }
      scan_engagement_inactivity_alerts: { Args: never; Returns: number }
      start_student_session: { Args: never; Returns: string }
      student_decide_parent_registration: {
        Args: { p_decision: string; p_request_id: string }
        Returns: string
      }
      student_decide_parent_request: {
        Args: { p_decision: string; p_link_id: string }
        Returns: string
      }
      student_revoke_parent_link: {
        Args: { p_link_id: string }
        Returns: string
      }
      submit_parent_registration_request: {
        Args: {
          p_email: string
          p_full_name: string
          p_id_back_path?: string
          p_id_front_path?: string
          p_student_id: string
        }
        Returns: string
      }
      submit_student_registration_request: {
        Args: {
          p_course: string
          p_email: string
          p_full_name: string
          p_is_irregular: boolean
          p_parent_email: string
          p_student_id: string
          p_year_level: string
        }
        Returns: string
      }
      sync_learning_recommendations_for_student: {
        Args: { p_student_id: string }
        Returns: number
      }
      touch_student_session: {
        Args: { p_mode?: string; p_session_id: string }
        Returns: {
          active_seconds: number
          closed: boolean
          ok: boolean
          session_id: string
        }[]
      }
      try_claim_registration_welcome_email: {
        Args: {
          p_dedupe_key: string
          p_request_id: string
          p_student_id: string
        }
        Returns: string
      }
      undo_grade_import: { Args: { p_batch_id: string }; Returns: Json }
      validate_parent_signup: {
        Args: { p_parent_email: string; p_student_id_no: string }
        Returns: undefined
      }
      validate_student_signup: {
        Args: { p_parent_email?: string; p_student_id_no: string }
        Returns: undefined
      }
    }
    Enums: {
      app_role:
        | "student"
        | "instructor"
        | "admin"
        | "parent"
        | "guidance_counselor"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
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
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {
      app_role: [
        "student",
        "instructor",
        "admin",
        "parent",
        "guidance_counselor",
      ],
    },
  },
} as const
