-- Profile writes are column-sensitive: RLS alone would let a user promote
-- themselves. These triggers keep self-service and approval updates safe.
CREATE OR REPLACE FUNCTION liquifi_private.guard_profile_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF current_user IN ('postgres', 'service_role', 'supabase_admin') THEN
    RETURN NEW;
  END IF;
  IF NEW.id IS DISTINCT FROM (SELECT auth.uid()) THEN
    RAISE EXCEPTION 'Profile id must match the authenticated user';
  END IF;
  IF NEW.role NOT IN ('adviser', 'treasurer') THEN
    RAISE EXCEPTION 'Self-service signup cannot choose this role';
  END IF;
  IF NEW.account_status <> 'pending_approval' THEN
    RAISE EXCEPTION 'Self-service signup must start pending approval';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION liquifi_private.guard_profile_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  actor_role text;
  actor_department uuid;
BEGIN
  IF current_user IN ('postgres', 'service_role', 'supabase_admin') THEN
    RETURN NEW;
  END IF;

  SELECT role, department_id INTO actor_role, actor_department
  FROM public.users
  WHERE id = (SELECT auth.uid())
  LIMIT 1;

  IF actor_role = 'admin' THEN
    RETURN NEW;
  END IF;

  IF actor_role = 'adviser'
     AND OLD.department_id = actor_department
     AND NEW.department_id = OLD.department_id
     AND NEW.role = OLD.role
     AND NEW.email = OLD.email
     AND NEW.account_status IN ('active', 'deactivated', 'rejected') THEN
    RETURN NEW;
  END IF;

  IF NEW.role IS DISTINCT FROM OLD.role
     OR NEW.department_id IS DISTINCT FROM OLD.department_id
     OR NEW.account_status IS DISTINCT FROM OLD.account_status
     OR NEW.email IS DISTINCT FROM OLD.email
     OR NEW.approved_by IS DISTINCT FROM OLD.approved_by
     OR NEW.approved_at IS DISTINCT FROM OLD.approved_at THEN
    RAISE EXCEPTION 'Protected profile fields cannot be changed';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION liquifi_private.guard_profile_insert() FROM PUBLIC;
REVOKE ALL ON FUNCTION liquifi_private.guard_profile_update() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION liquifi_private.guard_profile_insert() TO authenticated;
GRANT EXECUTE ON FUNCTION liquifi_private.guard_profile_update() TO authenticated;

CREATE TRIGGER liquifi_guard_profile_insert
BEFORE INSERT ON public.users
FOR EACH ROW EXECUTE FUNCTION liquifi_private.guard_profile_insert();

CREATE TRIGGER liquifi_guard_profile_update
BEFORE UPDATE ON public.users
FOR EACH ROW EXECUTE FUNCTION liquifi_private.guard_profile_update();

-- Advisers approve/reject treasurer applicants inside their own department.
CREATE POLICY liquifi_users_adviser_update ON public.users
FOR UPDATE TO authenticated
USING (
  liquifi_private.current_role() = 'adviser'
  AND department_id = liquifi_private.current_department()
)
WITH CHECK (
  liquifi_private.current_role() = 'adviser'
  AND department_id = liquifi_private.current_department()
);
