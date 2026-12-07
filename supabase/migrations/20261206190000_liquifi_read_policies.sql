-- Read-only access for the Liquifi app. Mutations are granted per workflow later.
CREATE OR REPLACE FUNCTION liquifi_private.current_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT role
  FROM public.users
  WHERE id = (SELECT auth.uid())
    AND account_status = 'active'
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION liquifi_private.current_department()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT department_id
  FROM public.users
  WHERE id = (SELECT auth.uid())
    AND account_status = 'active'
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION liquifi_private.current_role() FROM PUBLIC;
REVOKE ALL ON FUNCTION liquifi_private.current_department() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION liquifi_private.current_role() TO authenticated;
GRANT EXECUTE ON FUNCTION liquifi_private.current_department() TO authenticated;

DROP POLICY IF EXISTS liquifi_read_own_profile ON public.users;
DROP POLICY IF EXISTS liquifi_read_scoped_events ON public.events;

GRANT SELECT ON
  public.departments,
  public.users,
  public.events,
  public.entries,
  public.reports,
  public.report_signatories,
  public.entry_comments,
  public.budget_proofs,
  public.department_report_counters,
  public.audit_logs,
  public.notifications,
  public.push_subscriptions
TO authenticated;

CREATE POLICY liquifi_departments_read ON public.departments
FOR SELECT TO authenticated
USING (is_active OR liquifi_private.current_role() = 'admin');

CREATE POLICY liquifi_users_read ON public.users
FOR SELECT TO authenticated
USING (
  id = (SELECT auth.uid())
  OR liquifi_private.current_role() = 'admin'
  OR (
    liquifi_private.current_role() IN ('adviser', 'treasurer')
    AND department_id = liquifi_private.current_department()
  )
);

CREATE POLICY liquifi_events_read ON public.events
FOR SELECT TO authenticated
USING (
  liquifi_private.current_role() = 'admin'
  OR (
    liquifi_private.current_role() IN ('adviser', 'treasurer')
    AND department_id = liquifi_private.current_department()
  )
);

CREATE POLICY liquifi_entries_read ON public.entries
FOR SELECT TO authenticated
USING (
  liquifi_private.current_role() = 'admin'
  OR (
    liquifi_private.current_role() IN ('adviser', 'treasurer')
    AND event_id IN (
      SELECT id FROM public.events
      WHERE department_id = liquifi_private.current_department()
    )
  )
);

CREATE POLICY liquifi_reports_read ON public.reports
FOR SELECT TO authenticated
USING (
  liquifi_private.current_role() = 'admin'
  OR (
    liquifi_private.current_role() IN ('adviser', 'treasurer')
    AND event_id IN (
      SELECT id FROM public.events
      WHERE department_id = liquifi_private.current_department()
    )
  )
);

CREATE POLICY liquifi_signatories_read ON public.report_signatories
FOR SELECT TO authenticated
USING (
  liquifi_private.current_role() = 'admin'
  OR (
    liquifi_private.current_role() IN ('adviser', 'treasurer')
    AND report_id IN (
      SELECT r.id
      FROM public.reports r
      JOIN public.events e ON e.id = r.event_id
      WHERE e.department_id = liquifi_private.current_department()
    )
  )
);

CREATE POLICY liquifi_comments_read ON public.entry_comments
FOR SELECT TO authenticated
USING (
  liquifi_private.current_role() = 'admin'
  OR (
    liquifi_private.current_role() IN ('adviser', 'treasurer')
    AND entry_id IN (
      SELECT en.id
      FROM public.entries en
      JOIN public.events e ON e.id = en.event_id
      WHERE e.department_id = liquifi_private.current_department()
    )
  )
);

CREATE POLICY liquifi_budget_proofs_read ON public.budget_proofs
FOR SELECT TO authenticated
USING (
  liquifi_private.current_role() = 'admin'
  OR (
    liquifi_private.current_role() IN ('adviser', 'treasurer')
    AND department_id = liquifi_private.current_department()
  )
);

CREATE POLICY liquifi_report_counters_read ON public.department_report_counters
FOR SELECT TO authenticated
USING (
  liquifi_private.current_role() = 'admin'
  OR (
    liquifi_private.current_role() IN ('adviser', 'treasurer')
    AND department_id = liquifi_private.current_department()
  )
);

CREATE POLICY liquifi_audit_read ON public.audit_logs
FOR SELECT TO authenticated
USING (
  liquifi_private.current_role() = 'admin'
  OR (
    liquifi_private.current_role() IN ('adviser', 'treasurer')
    AND department_id = liquifi_private.current_department()
  )
);

CREATE POLICY liquifi_notifications_read ON public.notifications
FOR SELECT TO authenticated
USING (user_id = (SELECT auth.uid()));

CREATE POLICY liquifi_push_subscriptions_read ON public.push_subscriptions
FOR SELECT TO authenticated
USING (user_id = (SELECT auth.uid()));
