-- Synthetic-only bootstrap for the loopback Keycloak realm.
-- Never apply this file to staging or production. The approval references below
-- are test sentinels, not municipal/legal approvals.
BEGIN;

INSERT INTO getafe_pass.departments(id,code,name,enabled)
VALUES('20000000-0000-4000-8000-000000000001','local-resident-services','Synthetic Local Resident Services',TRUE);

INSERT INTO getafe_pass.applications(id,department_id,oauth_client_id,name,description,environment,redirect_uris,logout_uris,enabled)
VALUES('20000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000001','better-getafe-local',
  'Better Getafe Local Development','Synthetic-only local integration client','development',
  ARRAY['http://localhost:5173/auth/callback'],ARRAY['http://localhost:5173/'],TRUE);

INSERT INTO getafe_pass.application_scopes(application_id,scope,fields,enabled,approved_by,approved_at)
VALUES
  ('20000000-0000-4000-8000-000000000002','resident:register',ARRAY['name','email','mobile'],TRUE,'synthetic-local-fixture',CURRENT_TIMESTAMP),
  ('20000000-0000-4000-8000-000000000002','resident:basic',ARRAY['getafePassId','name'],TRUE,'synthetic-local-fixture',CURRENT_TIMESTAMP),
  ('20000000-0000-4000-8000-000000000002','resident:verification',ARRAY['identityVerificationLevel','residencyVerificationStatus'],TRUE,'synthetic-local-fixture',CURRENT_TIMESTAMP),
  ('20000000-0000-4000-8000-000000000002','resident:consents',ARRAY['subject'],TRUE,'synthetic-local-fixture',CURRENT_TIMESTAMP),
  ('20000000-0000-4000-8000-000000000002','resident:profile:update',ARRAY['preferredName'],TRUE,'synthetic-local-fixture',CURRENT_TIMESTAMP),
  ('20000000-0000-4000-8000-000000000002','resident:contact:sync',ARRAY[]::text[],TRUE,'synthetic-local-fixture',CURRENT_TIMESTAMP),
  ('20000000-0000-4000-8000-000000000002','profile',ARRAY['name','preferredName'],TRUE,'synthetic-local-fixture',CURRENT_TIMESTAMP),
  ('20000000-0000-4000-8000-000000000002','email',ARRAY['email'],TRUE,'synthetic-local-fixture',CURRENT_TIMESTAMP),
  ('20000000-0000-4000-8000-000000000002','phone',ARRAY['mobile'],TRUE,'synthetic-local-fixture',CURRENT_TIMESTAMP);

INSERT INTO getafe_pass.processing_purposes
  (id,application_id,code,description,lawful_basis,lawful_basis_approved,approval_reference,fields,requires_resident_grant,active,approved_by,approved_at)
VALUES
  ('20000000-0000-4000-8000-000000000003','20000000-0000-4000-8000-000000000002','resident-registration',
   'Synthetic local account registration','public_function',TRUE,'SYNTHETIC-ONLY-NOT-LEGAL-APPROVAL',ARRAY['name','email','mobile'],FALSE,TRUE,'synthetic-local-fixture',CURRENT_TIMESTAMP),
  ('20000000-0000-4000-8000-000000000004','20000000-0000-4000-8000-000000000002','resident-self-service',
   'Synthetic local resident self-service access','public_function',TRUE,'SYNTHETIC-ONLY-NOT-LEGAL-APPROVAL',
   ARRAY['getafePassId','name','preferredName','email','mobile','identityVerificationLevel','residencyVerificationStatus'],FALSE,TRUE,'synthetic-local-fixture',CURRENT_TIMESTAMP),
  ('20000000-0000-4000-8000-000000000005','20000000-0000-4000-8000-000000000002','resident-contact-update',
   'Synthetic synchronization from identity-provider verified contacts','public_function',TRUE,'SYNTHETIC-ONLY-NOT-LEGAL-APPROVAL',ARRAY['email','mobile'],FALSE,TRUE,'synthetic-local-fixture',CURRENT_TIMESTAMP);

COMMIT;
