INSERT INTO storage.buckets (id, name, public)
VALUES
  ('avatars', 'avatars', true),
  ('receipts', 'receipts', false),
  ('signed-reports', 'signed-reports', false),
  ('budget-proofs', 'budget-proofs', false)
ON CONFLICT (id) DO UPDATE SET public = EXCLUDED.public;

-- Public avatar images; writes are limited to the owner's folder.
CREATE POLICY liquifi_avatars_read ON storage.objects
FOR SELECT TO public
USING (bucket_id = 'avatars');

CREATE POLICY liquifi_avatars_insert ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'avatars'
  AND (storage.foldername(name))[2] = (SELECT auth.uid())::text
);

CREATE POLICY liquifi_avatars_update ON storage.objects
FOR UPDATE TO authenticated
USING (
  bucket_id = 'avatars'
  AND (storage.foldername(name))[2] = (SELECT auth.uid())::text
)
WITH CHECK (
  bucket_id = 'avatars'
  AND (storage.foldername(name))[2] = (SELECT auth.uid())::text
);

CREATE POLICY liquifi_avatars_delete ON storage.objects
FOR DELETE TO authenticated
USING (
  bucket_id = 'avatars'
  AND (storage.foldername(name))[2] = (SELECT auth.uid())::text
);

-- Private department documents.
CREATE POLICY liquifi_documents_read ON storage.objects
FOR SELECT TO authenticated
USING (
  bucket_id IN ('receipts', 'signed-reports', 'budget-proofs')
  AND (
    liquifi_private.current_role() = 'admin'
    OR (
      liquifi_private.current_role() IN ('adviser', 'treasurer')
      AND (storage.foldername(name))[1] = liquifi_private.current_department()::text
    )
  )
);

CREATE POLICY liquifi_documents_insert ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (
  bucket_id IN ('receipts', 'signed-reports', 'budget-proofs')
  AND (
    liquifi_private.current_role() = 'admin'
    OR (
      liquifi_private.current_role() = 'treasurer'
      AND (storage.foldername(name))[1] = liquifi_private.current_department()::text
    )
  )
);

CREATE POLICY liquifi_documents_update ON storage.objects
FOR UPDATE TO authenticated
USING (
  bucket_id IN ('receipts', 'signed-reports', 'budget-proofs')
  AND (
    liquifi_private.current_role() = 'admin'
    OR (
      liquifi_private.current_role() = 'treasurer'
      AND (storage.foldername(name))[1] = liquifi_private.current_department()::text
    )
  )
)
WITH CHECK (
  bucket_id IN ('receipts', 'signed-reports', 'budget-proofs')
  AND (
    liquifi_private.current_role() = 'admin'
    OR (
      liquifi_private.current_role() = 'treasurer'
      AND (storage.foldername(name))[1] = liquifi_private.current_department()::text
    )
  )
);

CREATE POLICY liquifi_documents_delete ON storage.objects
FOR DELETE TO authenticated
USING (
  bucket_id IN ('receipts', 'signed-reports', 'budget-proofs')
  AND (
    liquifi_private.current_role() = 'admin'
    OR (
      liquifi_private.current_role() = 'treasurer'
      AND (storage.foldername(name))[1] = liquifi_private.current_department()::text
    )
  )
);
