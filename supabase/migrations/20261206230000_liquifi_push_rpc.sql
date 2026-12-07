CREATE OR REPLACE FUNCTION public.get_user_push_subscriptions(target_user uuid)
RETURNS TABLE (endpoint text, keys_json jsonb)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT ps.endpoint, ps.keys_json
  FROM public.push_subscriptions ps
  WHERE ps.user_id = target_user
    AND (
      target_user = (SELECT auth.uid())
      OR EXISTS (
        SELECT 1
        FROM public.users actor
        JOIN public.users recipient ON recipient.id = target_user
        WHERE actor.id = (SELECT auth.uid())
          AND actor.account_status = 'active'
          AND (
            actor.role = 'admin'
            OR actor.department_id = recipient.department_id
          )
      )
    );
$$;

REVOKE ALL ON FUNCTION public.get_user_push_subscriptions(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_user_push_subscriptions(uuid) TO authenticated;
