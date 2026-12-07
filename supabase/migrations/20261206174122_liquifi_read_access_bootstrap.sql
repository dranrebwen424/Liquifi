-- Start with reads only. Add mutation grants with their individual workflows.
CREATE SCHEMA liquifi_private;
REVOKE ALL ON SCHEMA liquifi_private FROM PUBLIC;
GRANT USAGE ON SCHEMA liquifi_private TO authenticated;

CREATE FUNCTION liquifi_private.can_read_event(event_department uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.users AS profile
    WHERE profile.id = (SELECT auth.uid())
      AND profile.account_status = 'active'
      AND (
        profile.role = 'admin'
        OR (profile.role IN ('adviser', 'treasurer') AND profile.department_id = event_department)
      )
  );
$$;

REVOKE ALL ON FUNCTION liquifi_private.can_read_event(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION liquifi_private.can_read_event(uuid) TO authenticated;

GRANT SELECT ON public.users, public.events TO authenticated;

CREATE POLICY liquifi_read_own_profile ON public.users
FOR SELECT TO authenticated
USING (id = (SELECT auth.uid()));

CREATE POLICY liquifi_read_scoped_events ON public.events
FOR SELECT TO authenticated
USING (liquifi_private.can_read_event(department_id));
