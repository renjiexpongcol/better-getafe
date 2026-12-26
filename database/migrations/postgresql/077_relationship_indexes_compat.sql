-- Indexes for relationships that are read on every request, payment, office and
-- category page. PostgreSQL does not index foreign keys by itself, so these
-- lookups (and deletes of the parent row) read the whole table as it grows.
--
-- Compatible migration: it only adds indexes. The previous release works with
-- it applied and this release works before it is applied, so it can be run
-- before or after deployment.
--
-- Rollback (optional): DROP INDEX IF EXISTS <name>; no data is involved.

SET LOCAL lock_timeout = '5s';

CREATE INDEX IF NOT EXISTS request_status_history_request_id_lookup_idx ON request_status_history (request_id);
CREATE INDEX IF NOT EXISTS request_notes_request_id_lookup_idx ON request_notes (request_id);
CREATE INDEX IF NOT EXISTS request_actions_request_id_lookup_idx ON request_actions (request_id);
CREATE INDEX IF NOT EXISTS request_assignments_request_id_lookup_idx ON request_assignments (request_id);
CREATE INDEX IF NOT EXISTS application_documents_application_id_lookup_idx ON application_documents (application_id);
CREATE INDEX IF NOT EXISTS application_documents_user_id_lookup_idx ON application_documents (user_id);
CREATE INDEX IF NOT EXISTS application_status_history_application_id_lookup_idx ON application_status_history (application_id);
CREATE INDEX IF NOT EXISTS payments_user_id_lookup_idx ON payments (user_id);
CREATE INDEX IF NOT EXISTS payments_application_id_lookup_idx ON payments (application_id);
CREATE INDEX IF NOT EXISTS payments_payment_order_id_lookup_idx ON payments (payment_order_id);
CREATE INDEX IF NOT EXISTS payment_order_items_payment_order_id_lookup_idx ON payment_order_items (payment_order_id);
CREATE INDEX IF NOT EXISTS payment_receipts_payment_id_lookup_idx ON payment_receipts (payment_id);
CREATE INDEX IF NOT EXISTS payment_gateway_checkouts_payment_id_lookup_idx ON payment_gateway_checkouts (payment_id);
CREATE INDEX IF NOT EXISTS payment_allocations_payment_order_id_lookup_idx ON payment_allocations (payment_order_id);
CREATE INDEX IF NOT EXISTS payment_attempts_user_id_lookup_idx ON payment_attempts (user_id);
CREATE INDEX IF NOT EXISTS billing_accounts_business_id_lookup_idx ON billing_accounts (business_id);
CREATE INDEX IF NOT EXISTS billing_statement_items_statement_id_lookup_idx ON billing_statement_items (statement_id);
CREATE INDEX IF NOT EXISTS business_owners_user_id_lookup_idx ON business_owners (user_id);
CREATE INDEX IF NOT EXISTS business_applications_business_id_lookup_idx ON business_applications (business_id);
CREATE INDEX IF NOT EXISTS services_department_id_lookup_idx ON services (department_id);
CREATE INDEX IF NOT EXISTS services_category_id_lookup_idx ON services (category_id);
CREATE INDEX IF NOT EXISTS news_category_id_lookup_idx ON news (category_id);
CREATE INDEX IF NOT EXISTS privacy_requests_user_id_lookup_idx ON privacy_requests (user_id);
CREATE INDEX IF NOT EXISTS privacy_request_events_request_id_lookup_idx ON privacy_request_events (request_id);
CREATE INDEX IF NOT EXISTS settlement_requests_user_id_lookup_idx ON settlement_requests (user_id);
CREATE INDEX IF NOT EXISTS newsletter_deliveries_subscription_id_lookup_idx ON newsletter_deliveries (subscription_id);
CREATE INDEX IF NOT EXISTS notification_deliveries_notification_id_lookup_idx ON notification_deliveries (notification_id);
CREATE INDEX IF NOT EXISTS eservice_notification_outbox_request_id_lookup_idx ON eservice_notification_outbox (request_id);
CREATE INDEX IF NOT EXISTS staff_notifications_request_id_lookup_idx ON staff_notifications (request_id);
CREATE INDEX IF NOT EXISTS school_learner_enrollments_section_id_lookup_idx ON school_learner_enrollments (section_id);
CREATE INDEX IF NOT EXISTS auth_user_groups_group_id_lookup_idx ON auth_user_groups (group_id);
