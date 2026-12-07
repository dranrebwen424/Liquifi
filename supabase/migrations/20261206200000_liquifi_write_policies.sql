-- Write access for authenticated app workflows. State-machine guards remain in
-- application code; these policies only enforce role and department scope.
GRANT INSERT, UPDATE, DELETE ON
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

-- Departments: admin manages; active users already have read access.
CREATE POLICY liquifi_departments_admin_write ON public.departments
FOR ALL TO authenticated
USING (liquifi_private.current_role() = 'admin')
WITH CHECK (liquifi_private.current_role() = 'admin');

-- Profiles: users create/update their own row; admins manage all rows.
CREATE POLICY liquifi_users_own_insert ON public.users
FOR INSERT TO authenticated
WITH CHECK (id = (SELECT auth.uid()));

CREATE POLICY liquifi_users_own_update ON public.users
FOR UPDATE TO authenticated
USING (id = (SELECT auth.uid()))
WITH CHECK (id = (SELECT auth.uid()));

CREATE POLICY liquifi_users_admin_write ON public.users
FOR ALL TO authenticated
USING (liquifi_private.current_role() = 'admin')
WITH CHECK (liquifi_private.current_role() = 'admin');

-- Events: treasurers write within their department; admins unrestricted.
CREATE POLICY liquifi_events_write ON public.events
FOR ALL TO authenticated
USING (
  liquifi_private.current_role() = 'admin'
  OR (
    liquifi_private.current_role() = 'treasurer'
    AND department_id = liquifi_private.current_department()
  )
)
WITH CHECK (
  liquifi_private.current_role() = 'admin'
  OR (
    liquifi_private.current_role() = 'treasurer'
    AND department_id = liquifi_private.current_department()
  )
);

-- Entries: both department roles write through their events.
CREATE POLICY liquifi_entries_write ON public.entries
FOR ALL TO authenticated
USING (
  liquifi_private.current_role() = 'admin'
  OR (
    liquifi_private.current_role() IN ('adviser', 'treasurer')
    AND event_id IN (
      SELECT id FROM public.events
      WHERE department_id = liquifi_private.current_department()
    )
  )
)
WITH CHECK (
  liquifi_private.current_role() = 'admin'
  OR (
    liquifi_private.current_role() IN ('adviser', 'treasurer')
    AND event_id IN (
      SELECT id FROM public.events
      WHERE department_id = liquifi_private.current_department()
    )
  )
);

-- Reports: both department roles write through their events.
CREATE POLICY liquifi_reports_write ON public.reports
FOR ALL TO authenticated
USING (
  liquifi_private.current_role() = 'admin'
  OR (
    liquifi_private.current_role() IN ('adviser', 'treasurer')
    AND event_id IN (
      SELECT id FROM public.events
      WHERE department_id = liquifi_private.current_department()
    )
  )
)
WITH CHECK (
  liquifi_private.current_role() = 'admin'
  OR (
    liquifi_private.current_role() IN ('adviser', 'treasurer')
    AND event_id IN (
      SELECT id FROM public.events
      WHERE department_id = liquifi_private.current_department()
    )
  )
);

CREATE POLICY liquifi_signatories_write ON public.report_signatories
FOR ALL TO authenticated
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
)
WITH CHECK (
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

CREATE POLICY liquifi_comments_write ON public.entry_comments
FOR ALL TO authenticated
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
)
WITH CHECK (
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

CREATE POLICY liquifi_budget_proofs_write ON public.budget_proofs
FOR ALL TO authenticated
USING (
  liquifi_private.current_role() = 'admin'
  OR (
    liquifi_private.current_role() IN ('adviser', 'treasurer')
    AND department_id = liquifi_private.current_department()
  )
)
WITH CHECK (
  liquifi_private.current_role() = 'admin'
  OR (
    liquifi_private.current_role() IN ('adviser', 'treasurer')
    AND department_id = liquifi_private.current_department()
  )
);

CREATE POLICY liquifi_report_counters_write ON public.department_report_counters
FOR ALL TO authenticated
USING (
  liquifi_private.current_role() = 'admin'
  OR (
    liquifi_private.current_role() = 'treasurer'
    AND department_id = liquifi_private.current_department()
  )
)
WITH CHECK (
  liquifi_private.current_role() = 'admin'
  OR (
    liquifi_private.current_role() = 'treasurer'
    AND department_id = liquifi_private.current_department()
  )
);

-- Audit rows are written by authenticated server mutations.
CREATE POLICY liquifi_audit_insert ON public.audit_logs
FOR INSERT TO authenticated
WITH CHECK (true);

-- Notifications: own rows for read/update/delete; same-department inserts.
CREATE POLICY liquifi_notifications_insert ON public.notifications
FOR INSERT TO authenticated
WITH CHECK (
  EXISTS (
    SELECT 1
    FROM public.users actor
    JOIN public.users recipient ON recipient.id = notifications.user_id
    WHERE actor.id = (SELECT auth.uid())
      AND (
        actor.department_id IS NULL
        OR actor.department_id = recipient.department_id
        OR recipient.role = 'admin'
        OR recipient.id = actor.id
      )
  )
);

CREATE POLICY liquifi_notifications_write ON public.notifications
FOR UPDATE TO authenticated
USING (user_id = (SELECT auth.uid()))
WITH CHECK (user_id = (SELECT auth.uid()));

CREATE POLICY liquifi_notifications_delete ON public.notifications
FOR DELETE TO authenticated
USING (user_id = (SELECT auth.uid()));

CREATE POLICY liquifi_push_subscriptions_write ON public.push_subscriptions
FOR ALL TO authenticated
USING (user_id = (SELECT auth.uid()))
WITH CHECK (user_id = (SELECT auth.uid()));
