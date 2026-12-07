DROP POLICY IF EXISTS liquifi_users_adviser_update ON public.users;

CREATE POLICY liquifi_users_adviser_update ON public.users
FOR UPDATE TO authenticated
USING (
  liquifi_private.current_role() = 'adviser'
  AND department_id = liquifi_private.current_department()
  AND role = 'treasurer'
)
WITH CHECK (
  liquifi_private.current_role() = 'adviser'
  AND department_id = liquifi_private.current_department()
  AND role = 'treasurer'
);
