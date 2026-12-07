CREATE TABLE public.audit_logs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    actor_id uuid NOT NULL,
    department_id uuid NOT NULL,
    action text NOT NULL,
    target_type text NOT NULL,
    target_id uuid NOT NULL,
    metadata_json jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.budget_proofs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    event_id uuid NOT NULL,
    department_id uuid NOT NULL,
    uploaded_by uuid NOT NULL,
    uploaded_at timestamp with time zone DEFAULT now() NOT NULL,
    type text NOT NULL,
    claimed_amount numeric(12,2) NOT NULL,
    proof_url text,
    ai_extracted_amount numeric(12,2),
    verification_status text DEFAULT 'pending'::text NOT NULL,
    resulting_budget_total numeric(12,2),
    CONSTRAINT budget_proofs_matched_has_total CHECK (((verification_status = 'matched'::text) OR (resulting_budget_total IS NULL))),
    CONSTRAINT budget_proofs_type_check CHECK ((type = ANY (ARRAY['initial'::text, 'increase'::text]))),
    CONSTRAINT budget_proofs_verification_status_check CHECK ((verification_status = ANY (ARRAY['pending'::text, 'matched'::text, 'mismatch'::text])))
);

CREATE TABLE public.department_report_counters (
    department_id uuid NOT NULL,
    year integer NOT NULL,
    last_sequence_number integer DEFAULT 0 NOT NULL
);

CREATE TABLE public.departments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    code text NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.entries (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    event_id uuid NOT NULL,
    created_by uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    type text NOT NULL,
    status text DEFAULT 'draft'::text NOT NULL,
    amount numeric(12,2) DEFAULT 0 NOT NULL,
    category text,
    image_url text,
    ocr_raw_json jsonb,
    document_type_raw text,
    document_type_category text,
    document_number text,
    issue_date date,
    issue_time time without time zone,
    supplier_name text,
    item_breakdown jsonb,
    form_payload_json jsonb,
    computed_breakdown_json jsonb,
    approved_by uuid,
    approved_at timestamp with time zone,
    rejection_reason text,
    voided_by uuid,
    voided_at timestamp with time zone,
    void_reason text,
    causes_overspend boolean DEFAULT false NOT NULL,
    overspend_explanation text,
    overspend_resolved_by uuid,
    overspend_resolved_at timestamp with time zone,
    resubmission_explanation text,
    CONSTRAINT entries_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'ai_parsed'::text, 'pending_ai_parse'::text, 'treasurer_reviewed'::text, 'pending_approval'::text, 'approved'::text, 'rejected'::text, 'resubmitted'::text, 'discarded'::text, 'voided'::text, 'deducted'::text]))),
    CONSTRAINT entries_type_check CHECK ((type = ANY (ARRAY['receipt'::text, 'manual'::text])))
);

CREATE TABLE public.entry_comments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    entry_id uuid NOT NULL,
    report_id uuid NOT NULL,
    comment text NOT NULL,
    created_by uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    department_id uuid NOT NULL,
    created_by uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    budget_total numeric(12,2) DEFAULT 0 NOT NULL,
    status text DEFAULT 'open'::text NOT NULL,
    archived_at timestamp with time zone,
    archived_by uuid,
    CONSTRAINT events_status_check CHECK ((status = ANY (ARRAY['open'::text, 'archived'::text])))
);

CREATE TABLE public.notifications (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    type text NOT NULL,
    payload_json jsonb,
    read boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.push_subscriptions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    endpoint text NOT NULL,
    keys_json jsonb NOT NULL
);

CREATE TABLE public.report_signatories (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    report_id uuid NOT NULL,
    "position" text NOT NULL,
    full_name text NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL
);

CREATE TABLE public.reports (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    event_id uuid NOT NULL,
    generated_by uuid NOT NULL,
    generated_at timestamp with time zone DEFAULT now() NOT NULL,
    fs_document_number text NOT NULL,
    status text DEFAULT 'pending_adviser_approval'::text NOT NULL,
    rejection_reason text,
    revision_count integer DEFAULT 1 NOT NULL,
    pdf_url text,
    signed_document_urls text[],
    signed_page_count integer,
    signing_confirmed_by uuid,
    signing_confirmed_at timestamp with time zone,
    polygon_tx_hash text,
    CONSTRAINT reports_status_check CHECK ((status = ANY (ARRAY['pending_adviser_approval'::text, 'approved'::text, 'rejected'::text, 'cancelled'::text])))
);

CREATE TABLE public.users (
    id uuid NOT NULL,
    first_name text NOT NULL,
    middle_name text,
    last_name text NOT NULL,
    email text NOT NULL,
    role text NOT NULL,
    department_id uuid,
    account_status text DEFAULT 'pending_approval'::text NOT NULL,
    approved_by uuid,
    approved_at timestamp with time zone,
    otp_verified_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    avatar_key text,
    CONSTRAINT users_account_status_check CHECK ((account_status = ANY (ARRAY['pending_approval'::text, 'active'::text, 'deactivated'::text, 'rejected'::text]))),
    CONSTRAINT users_role_check CHECK ((role = ANY (ARRAY['admin'::text, 'adviser'::text, 'treasurer'::text])))
);

ALTER TABLE ONLY public.audit_logs
    ADD CONSTRAINT audit_logs_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.budget_proofs
    ADD CONSTRAINT budget_proofs_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.department_report_counters
    ADD CONSTRAINT department_report_counters_pkey PRIMARY KEY (department_id, year);

ALTER TABLE ONLY public.departments
    ADD CONSTRAINT departments_code_key UNIQUE (code);

ALTER TABLE ONLY public.departments
    ADD CONSTRAINT departments_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.entries
    ADD CONSTRAINT entries_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.entry_comments
    ADD CONSTRAINT entry_comments_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.events
    ADD CONSTRAINT events_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.push_subscriptions
    ADD CONSTRAINT push_subscriptions_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.report_signatories
    ADD CONSTRAINT report_signatories_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.reports
    ADD CONSTRAINT reports_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);

CREATE INDEX idx_audit_logs_actor ON public.audit_logs USING btree (actor_id);

CREATE INDEX idx_audit_logs_department ON public.audit_logs USING btree (department_id);

CREATE INDEX idx_budget_proofs_event ON public.budget_proofs USING btree (event_id, uploaded_at DESC);

CREATE INDEX idx_entries_event ON public.entries USING btree (event_id);

CREATE INDEX idx_entries_status ON public.entries USING btree (status);

CREATE INDEX idx_entry_comments_entry ON public.entry_comments USING btree (entry_id);

CREATE INDEX idx_events_department ON public.events USING btree (department_id);

CREATE INDEX idx_notifications_user ON public.notifications USING btree (user_id);

CREATE INDEX idx_push_subscriptions_user ON public.push_subscriptions USING btree (user_id);

CREATE INDEX idx_report_signatories_report ON public.report_signatories USING btree (report_id);

CREATE INDEX idx_reports_event ON public.reports USING btree (event_id);

CREATE INDEX idx_reports_status ON public.reports USING btree (status);

CREATE UNIQUE INDEX idx_users_active_adviser ON public.users USING btree (department_id) WHERE ((role = 'adviser'::text) AND (account_status = 'active'::text));

CREATE UNIQUE INDEX idx_users_active_treasurer ON public.users USING btree (department_id) WHERE ((role = 'treasurer'::text) AND (account_status = 'active'::text));

CREATE INDEX idx_users_department ON public.users USING btree (department_id);

CREATE INDEX idx_users_role_status ON public.users USING btree (role, account_status);

ALTER TABLE ONLY public.budget_proofs
    ADD CONSTRAINT budget_proofs_department_id_fkey FOREIGN KEY (department_id) REFERENCES public.departments(id);

ALTER TABLE ONLY public.budget_proofs
    ADD CONSTRAINT budget_proofs_event_id_fkey FOREIGN KEY (event_id) REFERENCES public.events(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.budget_proofs
    ADD CONSTRAINT budget_proofs_uploaded_by_fkey FOREIGN KEY (uploaded_by) REFERENCES auth.users(id);

ALTER TABLE ONLY public.department_report_counters
    ADD CONSTRAINT department_report_counters_department_id_fkey FOREIGN KEY (department_id) REFERENCES public.departments(id);

ALTER TABLE ONLY public.entries
    ADD CONSTRAINT entries_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id);

ALTER TABLE ONLY public.entries
    ADD CONSTRAINT entries_event_id_fkey FOREIGN KEY (event_id) REFERENCES public.events(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.entry_comments
    ADD CONSTRAINT entry_comments_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id);

ALTER TABLE ONLY public.entry_comments
    ADD CONSTRAINT entry_comments_entry_id_fkey FOREIGN KEY (entry_id) REFERENCES public.entries(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.entry_comments
    ADD CONSTRAINT entry_comments_report_id_fkey FOREIGN KEY (report_id) REFERENCES public.reports(id);

ALTER TABLE ONLY public.events
    ADD CONSTRAINT events_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id);

ALTER TABLE ONLY public.events
    ADD CONSTRAINT events_department_id_fkey FOREIGN KEY (department_id) REFERENCES public.departments(id);

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id);

ALTER TABLE ONLY public.push_subscriptions
    ADD CONSTRAINT push_subscriptions_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id);

ALTER TABLE ONLY public.report_signatories
    ADD CONSTRAINT report_signatories_report_id_fkey FOREIGN KEY (report_id) REFERENCES public.reports(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.reports
    ADD CONSTRAINT reports_event_id_fkey FOREIGN KEY (event_id) REFERENCES public.events(id);

ALTER TABLE ONLY public.reports
    ADD CONSTRAINT reports_generated_by_fkey FOREIGN KEY (generated_by) REFERENCES auth.users(id);

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_department_id_fkey FOREIGN KEY (department_id) REFERENCES public.departments(id);

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_id_fkey FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.audit_logs FROM PUBLIC, anon, authenticated;

ALTER TABLE public.budget_proofs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.budget_proofs FROM PUBLIC, anon, authenticated;

ALTER TABLE public.department_report_counters ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.department_report_counters FROM PUBLIC, anon, authenticated;

ALTER TABLE public.departments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.departments FROM PUBLIC, anon, authenticated;

ALTER TABLE public.entries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.entries FROM PUBLIC, anon, authenticated;

ALTER TABLE public.entry_comments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.entry_comments FROM PUBLIC, anon, authenticated;

ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.events FROM PUBLIC, anon, authenticated;

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.notifications FROM PUBLIC, anon, authenticated;

ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.push_subscriptions FROM PUBLIC, anon, authenticated;

ALTER TABLE public.report_signatories ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.report_signatories FROM PUBLIC, anon, authenticated;

ALTER TABLE public.reports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.reports FROM PUBLIC, anon, authenticated;

ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.users FROM PUBLIC, anon, authenticated;
