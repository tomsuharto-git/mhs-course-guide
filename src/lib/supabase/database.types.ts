export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  graphql_public: {
    Tables: {
      [_ in never]: never;
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      graphql: { Args: { extensions?: Json; operationName?: string; query?: string; variables?: Json }; Returns: Json };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
  public: {
    Tables: {
      children: {
        Row: {
          class_of: number;
          created_at: string;
          display_name: string;
          family_id: string;
          id: string;
          photo_path: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          class_of: number;
          created_at?: string;
          display_name: string;
          family_id: string;
          id?: string;
          photo_path?: string | null;
          updated_at?: string;
        };
        Update: {
          class_of?: number;
          created_at?: string;
          display_name?: string;
          family_id?: string;
          id?: string;
          photo_path?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "children_family_id_fkey";
            columns: ["family_id"];
            isOneToOne: false;
            referencedRelation: "families";
            referencedColumns: ["id"];
          },
        ];
      };
      enrollments: {
        Row: {
          child_id: string;
          confirmed: boolean;
          counts_in_gpa: boolean;
          course_id: string | null;
          created_at: string;
          credits: number;
          department: string;
          final_letter: string | null;
          final_override: number | null;
          finished: boolean;
          fulfills: string[];
          genesis_code: string | null;
          genesis_name: string | null;
          grade_level: number;
          id: string;
          level: string;
          level_override: string | null;
          name: string;
          position: number;
          quarter_period: string | null;
          term: string;
          updated_at: string;
          updated_by: string;
        };
        ComputedFields: never;
        Insert: {
          child_id: string;
          confirmed?: boolean;
          counts_in_gpa?: boolean;
          course_id?: string | null;
          created_at?: string;
          credits: number;
          department: string;
          final_letter?: string | null;
          final_override?: number | null;
          finished?: boolean;
          fulfills?: string[];
          genesis_code?: string | null;
          genesis_name?: string | null;
          grade_level: number;
          id: string;
          level: string;
          level_override?: string | null;
          name: string;
          position: number;
          quarter_period?: string | null;
          term?: string;
          updated_at?: string;
          updated_by?: string;
        };
        Update: {
          child_id?: string;
          confirmed?: boolean;
          counts_in_gpa?: boolean;
          course_id?: string | null;
          created_at?: string;
          credits?: number;
          department?: string;
          final_letter?: string | null;
          final_override?: number | null;
          finished?: boolean;
          fulfills?: string[];
          genesis_code?: string | null;
          genesis_name?: string | null;
          grade_level?: number;
          id?: string;
          level?: string;
          level_override?: string | null;
          name?: string;
          position?: number;
          quarter_period?: string | null;
          term?: string;
          updated_at?: string;
          updated_by?: string;
        };
        Relationships: [
          {
            foreignKeyName: "enrollments_child_id_fkey";
            columns: ["child_id"];
            isOneToOne: false;
            referencedRelation: "children";
            referencedColumns: ["id"];
          },
        ];
      };
      families: {
        Row: {
          created_at: string;
          id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
        };
        Update: {
          created_at?: string;
          id?: string;
        };
        Relationships: [];
      };
      family_invites: {
        Row: {
          child_id: string | null;
          created_at: string;
          created_by: string;
          expires_at: string;
          family_id: string;
          id: string;
          revoked_at: string | null;
          role: string;
          token_hash: string;
          used_at: string | null;
          used_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          child_id?: string | null;
          created_at?: string;
          created_by: string;
          expires_at: string;
          family_id: string;
          id?: string;
          revoked_at?: string | null;
          role: string;
          token_hash: string;
          used_at?: string | null;
          used_by?: string | null;
        };
        Update: {
          child_id?: string | null;
          created_at?: string;
          created_by?: string;
          expires_at?: string;
          family_id?: string;
          id?: string;
          revoked_at?: string | null;
          role?: string;
          token_hash?: string;
          used_at?: string | null;
          used_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "family_invites_child_same_family_fkey";
            columns: ["child_id", "family_id"];
            isOneToOne: false;
            referencedRelation: "children";
            referencedColumns: ["id", "family_id"];
          },
          {
            foreignKeyName: "family_invites_family_id_fkey";
            columns: ["family_id"];
            isOneToOne: false;
            referencedRelation: "families";
            referencedColumns: ["id"];
          },
        ];
      };
      family_members: {
        Row: {
          child_id: string | null;
          display_name: string | null;
          email: string | null;
          family_id: string;
          joined_at: string;
          role: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          child_id?: string | null;
          display_name?: string | null;
          email?: string | null;
          family_id: string;
          joined_at?: string;
          role: string;
          user_id: string;
        };
        Update: {
          child_id?: string | null;
          display_name?: string | null;
          email?: string | null;
          family_id?: string;
          joined_at?: string;
          role?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "family_members_child_id_fkey";
            columns: ["child_id"];
            isOneToOne: false;
            referencedRelation: "children";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "family_members_child_same_family_fkey";
            columns: ["child_id", "family_id"];
            isOneToOne: false;
            referencedRelation: "children";
            referencedColumns: ["id", "family_id"];
          },
          {
            foreignKeyName: "family_members_family_id_fkey";
            columns: ["family_id"];
            isOneToOne: false;
            referencedRelation: "families";
            referencedColumns: ["id"];
          },
        ];
      };
      grades: {
        Row: {
          enrollment_id: string;
          letter: string | null;
          percent: number | null;
          period: string;
          source: string;
          updated_at: string;
          updated_by: string;
        };
        ComputedFields: never;
        Insert: {
          enrollment_id: string;
          letter?: string | null;
          percent?: number | null;
          period: string;
          source?: string;
          updated_at?: string;
          updated_by?: string;
        };
        Update: {
          enrollment_id?: string;
          letter?: string | null;
          percent?: number | null;
          period?: string;
          source?: string;
          updated_at?: string;
          updated_by?: string;
        };
        Relationships: [
          {
            foreignKeyName: "grades_enrollment_id_fkey";
            columns: ["enrollment_id"];
            isOneToOne: false;
            referencedRelation: "enrollments";
            referencedColumns: ["id"];
          },
        ];
      };
      terms_acceptances: {
        Row: {
          accepted_at: string;
          terms_version: number;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          accepted_at?: string;
          terms_version: number;
          user_id: string;
        };
        Update: {
          accepted_at?: string;
          terms_version?: number;
          user_id?: string;
        };
        Relationships: [];
      };
      user_activity: {
        Row: {
          last_active_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          last_active_at: string;
          user_id: string;
        };
        Update: {
          last_active_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      accept_invite: { Args: { p_token: string }; Returns: Json };
      accept_terms: { Args: { p_version: number }; Returns: undefined };
      create_invite: { Args: { p_child_id?: string; p_role: string }; Returns: Json };
      delete_account: { Args: { p_child_ids: string[] }; Returns: undefined };
      delete_account_preview: { Args: Record<PropertyKey, never>; Returns: Json };
      ensure_family: { Args: Record<PropertyKey, never>; Returns: string };
      invite_preview: { Args: { p_token: string }; Returns: Json };
      keepalive: { Args: Record<PropertyKey, never>; Returns: number };
      leave_family: { Args: Record<PropertyKey, never>; Returns: string };
      remove_student: { Args: { p_user_id: string }; Returns: undefined };
      revoke_invite: { Args: { p_invite_id: string }; Returns: undefined };
      save_enrollments: {
        Args: { p_child: string; p_confirmed_removes?: string[]; p_moves?: Json; p_removes: string[]; p_upserts: Json };
        Returns: undefined;
      };
      try_uuid: { Args: { t: string }; Returns: string };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    keyof (DefaultSchema["Tables"] & DefaultSchema["Views"]) | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    keyof DefaultSchema["CompositeTypes"] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {},
  },
} as const;
