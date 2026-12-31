// TypeORM entities, as plain EntitySchema options. They are turned into
// EntitySchema objects in database/orm.js, so importing this file stays cheap.
//
// The SQL files in database/migrations/postgresql remain the only way to change
// the schema. When a migration adds a column, add it here in a release that
// ships after the migration is applied: TypeORM names every column it reads.

const timestamp = { type: 'timestamptz' };

export const Category = {
  name: 'Category', tableName: 'categories',
  columns: {
    id: { type: 'text', primary: true },
    name: { type: 'varchar', length: 120 },
    slug: { type: 'varchar', length: 140 },
    created_at: timestamp,
    updated_at: timestamp,
  },
};

export const PopularService = {
  name: 'PopularService', tableName: 'popular_services',
  columns: {
    id: { type: 'text', primary: true },
    label: { type: 'varchar', length: 160 },
    href: { type: 'varchar', length: 255 },
    popularity_score: { type: 'integer' },
    is_active: { type: 'boolean' },
    created_at: timestamp,
    updated_at: timestamp,
  },
};

export const Department = {
  name: 'Department', tableName: 'departments',
  columns: {
    id: { type: 'text', primary: true },
    slug: { type: 'varchar', length: 120 },
    name: { type: 'varchar', length: 200 },
    published: { type: 'boolean' },
    display_order: { type: 'integer' },
    content: { type: 'jsonb' },
    updated_at: timestamp,
  },
};

export const DepartmentService = {
  name: 'DepartmentService', tableName: 'department_services',
  columns: {
    service_id: { type: 'text', primary: true },
    department_id: { type: 'text' },
  },
};

export const Destination = {
  name: 'Destination', tableName: 'destinations',
  columns: {
    id: { type: 'text', primary: true },
    title: { type: 'text' },
    slug: { type: 'text' },
    shortDescription: { name: 'short_description', type: 'text' },
    fullDescription: { name: 'full_description', type: 'text' },
    featuredImage: { name: 'featured_image', type: 'text' },
    imageAlt: { name: 'image_alt', type: 'text' },
    location: { type: 'text' },
    category: { type: 'text' },
    latitude: { type: 'double precision', nullable: true },
    longitude: { type: 'double precision', nullable: true },
    elevationMeters: { name: 'elevation_meters', type: 'double precision', nullable: true },
    coordinateSource: { name: 'coordinate_source', type: 'text' },
    sources: { type: 'jsonb' },
    published: { type: 'boolean' },
    featured: { type: 'boolean' },
    displayOrder: { name: 'display_order', type: 'integer' },
    createdAt: { name: 'created_at', ...timestamp },
    updatedAt: { name: 'updated_at', ...timestamp },
  },
};

export const DestinationLegacyRoute = {
  name: 'DestinationLegacyRoute', tableName: 'destination_legacy_routes',
  columns: {
    legacy_key: { type: 'text', primary: true },
    destination_id: { type: 'text' },
  },
};

export const ManagedContent = {
  name: 'ManagedContent', tableName: 'managed_public_content',
  columns: {
    key: { type: 'text', primary: true },
    title: { type: 'text' },
    kind: { type: 'text' },
    content: { type: 'jsonb' },
    published: { type: 'boolean' },
    version: { type: 'integer' },
    updated_by: { type: 'text', nullable: true },
    updated_at: timestamp,
  },
};

export const ContactMessage = {
  name: 'ContactMessage', tableName: 'contact_messages',
  columns: {
    id: { type: 'text', primary: true },
    reference_number: { type: 'varchar', length: 32 },
    name: { type: 'varchar', length: 100 },
    email: { type: 'varchar', length: 254 },
    category: { type: 'varchar', length: 100 },
    subject: { type: 'varchar', length: 200 },
    message: { type: 'text' },
    status: { type: 'varchar', length: 24 },
    created_at: timestamp,
    updated_at: timestamp,
    acknowledgement_status: { type: 'varchar', length: 16 },
    acknowledgement_sent_at: { ...timestamp, nullable: true },
  },
};

export const ManagedContentAudit = {
  name: 'ManagedContentAudit', tableName: 'managed_public_content_audit',
  columns: {
    // Numbered by the database.
    id: { type: 'bigint', primary: true },
    content_key: { type: 'text' },
    actor_id: { type: 'text' },
    action: { type: 'text' },
    version: { type: 'integer' },
    previous_content: { type: 'jsonb', nullable: true },
    created_at: timestamp,
  },
};
