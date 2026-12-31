import { sqlIncrement, sqlNotNull, sqlNow, sqlNull, sqlText, tableRepository } from '../database/tableRepository.js';
import { permissionQueryScope, eservicePolicyFields, validatedStaffQuery } from './staffQueryScope.js';
import { createStaffNotification } from './staffNotifications.js';
import { getCmsUserById } from '../repositories/cmsUserRepository.js';
import crypto from "node:crypto";
import { getBarangays } from '../repositories/barangaysRepository.js';
import { PUBLIC_STATUS, publicStatus, PROFILE_SOURCES, fieldProfileSource, profileValues } from '../../../src/data/serviceApplication.js';
import { businessBillingMethods } from './businessBilling.js';
import { BILLING_STEPS, WORKFLOW_TYPES, PAYMENT_METHODS } from '../../../src/data/businessBillingWorkflow.js';
import { APPLICATION_STEPS, WORKFLOW_PERMISSIONS } from "../../../src/data/eserviceWorkflow.js";
import { getPortalPool, getCmsPool } from "./database.js";
import { requireAccess } from "./authorizationService.js";
import { appointmentAvailability, appointmentSlotLockValues, isExactAppointmentMinute } from "./appointmentScheduling.js";
import {
  fail,
  uuid,
  text,
  cents,
  decimal,
  totalFees,
  validateValues,
  validateWorkflow,
} from "./eserviceValidation.js";

const hash = (value) =>
  crypto.createHash("sha256").update(JSON.stringify(value)).digest("hex");
export class EserviceEngine {
  constructor({ pool = getPortalPool, authorize = requireAccess, barangayRecords = getBarangays } = {}) {
    this.pool = pool;
    this.authorize = authorize;
    this.barangayRecords = barangayRecords;
  }
  async read(sql, values = []) {
    const [rows] = await (await this.pool()).execute(sql, values);
    return rows;
  }
  async saveProfileBusiness(actor, id, data, key, correlation) {
    if (actor.kind !== 'resident') fail('Resident access required.', 403);
    if (!data || typeof data !== 'object' || Array.isArray(data)) fail('Enter business information.');
    const allowed = ['business_name', 'trade_name', 'ownership_type', 'address'];
    if (Object.keys(data).some(name => !allowed.includes(name))) fail('Unknown business field.');
    const name = text(data.business_name, 160);
    if (!name) fail('Enter your business name.');
    const tradeName = text(data.trade_name || '', 160);
    const ownership = text(data.ownership_type || '', 80);
    if (!['Sole proprietorship', 'Partnership', 'Corporation', 'Cooperative'].includes(ownership)) fail('Choose a business ownership type.');
    const address = data.address;
    if (!address || typeof address !== 'object' || Array.isArray(address) || Object.keys(address).some(k => !['street', 'barangay'].includes(k))) fail('Enter a business address.');
    const cleanAddress = { street: text(address.street, 240), barangay: text(address.barangay, 120), municipality: 'Getafe', province: 'Bohol' };
    if (!cleanAddress.street || !(await this.barangayRecords()).some(item => item.name === cleanAddress.barangay)) fail('Enter the business address and choose a Getafe barangay.');
    if (id) uuid(id);
    return this.idempotent(actor, `profile-business:${id || 'new'}`, key, data, async db => {
      let business;
      if (id) {
        [business] = await tableRepository(db, 'businesses').find({ as: 'b', select: [sqlText`b.*`], join: [{ inner: 'business_owners', as: 'o', on: sqlText`o.business_id=b.id` }], where: [sqlText`b.id=${id}`, sqlText`o.user_id=${actor.id}`, sqlText`o.effective_until IS NULL`], lock: { of: 'b' } });
        if (!business) fail('Business not found.', 404);
        if (business.status !== 'UNVERIFIED') fail('Contact the business permits office to update a verified business record.', 409);
        const [submitted] = await tableRepository(db, 'service_requests').find({ as: 'r', select: [sqlText`1`], where: [sqlText`r.status NOT IN ('DRAFT','CANCELLED','REJECTED')`, sqlText`(EXISTS(SELECT 1 FROM request_business_billing x WHERE x.request_id=r.id AND x.business_id=${id}) OR EXISTS(SELECT 1 FROM business_applications a WHERE a.request_id=r.id AND a.business_id=${id}))`], take: 1 });
        if (submitted) fail('Contact the business permits office to update business information already used in a submitted application.', 409);
        [business] = await tableRepository(db, 'businesses').update({ id }, { business_name: name, trade_name: tradeName, ownership_type: ownership, address: JSON.stringify(cleanAddress), updated_at: sqlNow }, { returning: '*' });
      } else {
        [business] = await tableRepository(db, 'businesses').insert({ business_reference: `PROFILE-${crypto.randomUUID()}`, business_name: name, trade_name: tradeName, ownership_type: ownership, address: JSON.stringify(cleanAddress), status: 'UNVERIFIED' }, { returning: '*' });
        await tableRepository(db, 'business_owners').insert({ business_id: business.id, user_id: actor.id });
      }
      await this.audit(db, actor, id ? 'business.profile_updated' : 'business.profile_added', business.id, {}, correlation);
      return business;
    });
  }
  async staffIdentities(ids) {
    const rows = await tableRepository(await getCmsPool(), 'users').find({ as: 'u', select: [sqlText`u.id`, sqlText`u.name`, sqlText`p.eid`], join: [{ left: 'employee_profiles', as: 'p', on: sqlText`p.user_id=u.id` }], where: [sqlText`u.id=ANY(${[...new Set(ids.filter(Boolean))]}::text[])`, sqlText`u.role IN ('staff','admin','super_admin','it_support','content_manager','disabled')`] });
    return new Map(rows.map((user) => [user.id, `${user.name} · EID ${user.eid}`]));
  }
  async syncDepartment(db, id) {
    const rows = await tableRepository(await getCmsPool(), 'departments').find({ select: '*', where: { id } });
    const department = rows[0];
    if (!department) fail("Choose an existing municipal office.");
    await tableRepository(db, 'departments').insert({ id: department.id, slug: department.slug, name: department.name, published: department.published, display_order: department.display_order, content: JSON.stringify(department.content) }, { conflict: ['id'], overwrite: ['name', 'slug', 'published', 'content'] });
  }
  async transaction(work) {
    const client = await (await this.pool()).getConnection();
    const db = async (sql, values = []) =>
      (await client.execute(sql, values))[0];
    try {
      await client.beginTransaction();
      const result = await work(db);
      await client.commit();
      return result;
    } catch (error) {
      await client.rollback();
      throw error;
    } finally {
      client.release();
    }
  }
  async audit(
    db,
    actor,
    action,
    target,
    metadata = {},
    correlation = crypto.randomUUID(),
  ) {
    if (actor.kind !== 'resident' && actor.role) {
      const rows = await tableRepository(await getCmsPool(), 'employee_profiles').find({ select: ['eid'], where: { user_id: actor.id } });
      metadata = { ...metadata, actor_eid: rows[0]?.eid || actor.eid || null };
    }
    await tableRepository(db, 'audit_logs').insert({ id: crypto.randomUUID(), user_id: actor.id, action, category: "eservices", setting_key: String(target), new_value: JSON.stringify(metadata), correlation_id: correlation });
  }
  async notify(db, request, title, message, event = "request.status_changed") {
    const template=request.settings_snapshot?.notification_templates?.[event];
    if(template) {
      const render=value=>value.replace(/\{(reference|status)\}/g,(_,key)=>key==='reference'?request.request_number:publicStatus(request.status));
      if(template.title) title=render(template.title);
      if(template.message) message=render(template.message);
    }
    await tableRepository(db, 'eservice_notification_outbox').insert({ user_id: request.applicant_user_id, request_id: request.id, title, message, event_type: event });
  }
  async idempotent(actor, scope, key, payload, work) {
    if (!/^[\w-]{8,100}$/.test(String(key || "")))
      fail("A valid operation key is required.", 400);
    return this.transaction(async (db) => {
      await db("SELECT pg_advisory_xact_lock(hashtextextended(?,0))", [
        `${actor.id}:${scope}:${key}`,
      ]);
      const [previous] = await tableRepository(db, 'eservice_idempotency').find({ select: '*', where: { actor_id: actor.id, scope, key } });
      if (previous) {
        if (previous.payload_hash !== hash(payload))
          fail("This operation key has already been used.", 409);
        return previous.response;
      }
      const response = await work(db);
      await tableRepository(db, 'eservice_idempotency').insert({ actor_id: actor.id, scope, key, payload_hash: hash(payload), response: JSON.stringify(response) });
      return response;
    });
  }
  async catalog(includePrivate = false) {
    return this.read(
      `SELECT s.*,d.name AS department_name,c.name AS category_name,c.slug AS category_slug,
        (SELECT COALESCE(jsonb_agg(jsonb_build_object('id',r.id,'label',r.label,'required',r.required,'help_text',r.help_text) ORDER BY r.display_order),'[]'::jsonb) FROM service_requirements r WHERE r.service_id=s.id AND r.revision=s.version) AS requirements,
        (SELECT COALESCE(jsonb_agg(jsonb_build_object('code',f.code,'description',f.description,'amount',f.amount,'fee_type',f.fee_type) ORDER BY f.code),'[]'::jsonb) FROM service_fees f WHERE f.service_id=s.id AND f.revision=s.version) AS fees
        FROM services s LEFT JOIN departments d ON d.id=s.department_id LEFT JOIN service_categories c ON c.id=s.category_id ${includePrivate ? "" : "WHERE s.published AND (s.effective_from IS NULL OR s.effective_from<=now()) AND (s.effective_until IS NULL OR s.effective_until>now())"} ORDER BY s.display_order,s.name`,
    );
  }
  async catalogPage(query = {}) {
    const q = text(query.q || "", 100);
    const department = text(query.department || "", 200);
    const page = Number(query.page || 1), limit = Number(query.limit || 20);
    if (!Number.isInteger(page) || page < 1 || page > 100000 || !Number.isInteger(limit) || limit < 1 || limit > 100) fail("Invalid catalog pagination.", 400);
    if (query.published && !["true", "false"].includes(query.published)) fail("Invalid publishing filter.", 400);
    const filters = [], values = [];
    if (q) { filters.push("(strpos(lower(s.name),lower(?))>0 OR strpos(lower(s.slug),lower(?))>0 OR strpos(lower(s.description),lower(?))>0)"); values.push(q,q,q); }
    if (department) { filters.push("s.department_id=?"); values.push(department); }
    if (query.published) { filters.push("s.published=?"); values.push(query.published === "true"); }
    const where = filters.length ? `WHERE ${filters.join(" AND ")}` : "";
    const [count] = await this.read(`SELECT count(*)::integer AS total FROM services s ${where}`, values);
    const items = await this.read(`SELECT s.id,s.name,s.slug,s.department_id,s.published,s.online_available,s.display_order,d.name AS department_name,c.name AS category_name FROM services s LEFT JOIN departments d ON d.id=s.department_id LEFT JOIN service_categories c ON c.id=s.category_id ${where} ORDER BY s.display_order,s.name,s.id LIMIT ? OFFSET ?`, [...values,limit,(page - 1)*limit]);
    return { items, total: count.total, page, limit };
  }
  async configuration(
    idOrSlug,
    includePrivate = false,
    db = this.read.bind(this),
  ) {
    const [service] = await db(
      `SELECT * FROM services WHERE (id::text=? OR slug=?) ${includePrivate ? "" : "AND published AND (effective_from IS NULL OR effective_from<=now()) AND (effective_until IS NULL OR effective_until>now())"}`,
      [idOrSlug, idOrSlug],
    );
    if (!service) fail("Service not found.", 404);
    const revision = service.version;
    const [definition] = await tableRepository(db, 'service_form_definitions').find({ select: '*', where: { service_id: service.id, revision } });
    const [workflow] = await tableRepository(db, 'service_workflows').find({ select: '*', where: { service_id: service.id, revision } });
    return {
      ...service,
      definition: definition || null,
      requirements: await tableRepository(db, 'service_requirements').find({ select: '*', where: { service_id: service.id, revision }, order: { display_order: 'ASC' } }),
      fields: definition
        ? await tableRepository(db, 'service_form_fields').find({ select: '*', where: { definition_id: definition.id }, order: { display_order: 'ASC' } })
        : [],
      steps: workflow
        ? await tableRepository(db, 'service_workflow_steps').find({ select: '*', where: { workflow_id: workflow.id }, order: { display_order: 'ASC' } })
        : [],
      workflow: workflow || null,
      fees: await tableRepository(db, 'service_fees').find({ select: '*', where: { service_id: service.id, revision }, order: { code: 'ASC' } }),
    };
  }
  async saveService(actor, data, id, correlation) {
    await this.authorize(actor, "services.catalog.manage");
    const name = text(data.name, 200),
      slug = text(data.slug, 120);
    if (!name || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug))
      fail("Enter a name and URL slug.");
    if (data.department_id) text(data.department_id, 200);
    if (data.category_id) uuid(data.category_id);
    if (
      ![
        "APPLICATION",
        "BUSINESS_NEW",
        "BUSINESS_RENEWAL",
        "BUSINESS",
        "REAL_PROPERTY",
        "WATER",
        "PAYMENT_ORDER",
        "DIRECTORY",
      ].includes(data.kind || "APPLICATION")
    )
      fail("Choose a supported service type.");
    if (
      !Number.isInteger(Number(data.display_order || 0)) ||
      Number(data.display_order || 0) < 0 ||
      Number(data.display_order || 0) > 99999
    )
      fail("Enter a valid display order.");
    for (const key of [
      "published",
      "online_available",
      "payment_required",
      "appointment_required",
    ])
      if (data[key] !== undefined && typeof data[key] !== "boolean")
        fail("Use a valid setting value.");
    for (const key of ["effective_from", "effective_until"])
      if (data[key] && !Number.isFinite(Date.parse(data[key])))
        fail("Enter a valid effective date.");
    if (
      data.effective_from &&
      data.effective_until &&
      Date.parse(data.effective_until) <= Date.parse(data.effective_from)
    )
      fail("The end date must follow the start date.");
    const settings = {
      separation_of_duties: data.settings?.separation_of_duties !== false,
      workflow_type: data.settings?.workflow_type || (data.kind === 'BUSINESS' ? 'ASSESSMENT_PAYMENT' : data.kind === 'DIRECTORY' ? 'INFORMATION' : 'APPLICATION'),
      payment_methods: data.settings?.payment_methods || ['TREASURY'],
      payment_instructions: text(data.settings?.payment_instructions || '',4000),
      allow_partial_payment: data.settings?.allow_partial_payment === true,
      payment_provider: text(data.settings?.payment_provider || '',100),
      notification_templates: {},
      directory_category_id: data.settings?.directory_category_id ? uuid(data.settings.directory_category_id) : '',
    };
    for(const event of ['request.status_changed','payment.requires_attention']) {
      const template=data.settings?.notification_templates?.[event];
      if(template) settings.notification_templates[event]={title:text(template.title || '',160),message:text(template.message || '',2000)};
    }
    if (!WORKFLOW_TYPES.includes(settings.workflow_type)) fail('Choose a supported workflow type.');
    if (!Array.isArray(settings.payment_methods) || settings.payment_methods.some(method => !Object.hasOwn(PAYMENT_METHODS,method))) fail('Choose supported payment methods.');
    const billing = settings.workflow_type === 'ASSESSMENT_PAYMENT';
    if (settings.workflow_type === 'APPOINTMENT') data={...data,appointment_required:true};
    if (billing) data = { ...data, payment_required:true, declaration:data.declaration || 'I confirm that I am authorized to transact for this business and that the submitted information is correct.' };
    if (data.hero_image) {
      const media = await tableRepository(await getCmsPool(), 'media').find({ select: ['status', 'content_type'], where: { storage_path: text(data.hero_image, 1024) } });
      if (
        !media[0] ||
        media[0].status !== "active" ||
        !String(media[0].content_type).startsWith("image/")
      )
        fail("Choose an active image from the Media Library.");
    }
    const fields = data.fields || [],
      steps = data.steps?.length ? data.steps : billing ? BILLING_STEPS : APPLICATION_STEPS,
      requirements = data.requirements || [],
      fees = data.fees || [];
    const allowedPermissions = WORKFLOW_PERMISSIONS;
    if (steps.some((step) => !allowedPermissions.includes(step.permission)))
      fail("Choose a supported workflow permission.");
    if (
      data.published &&
      data.kind === "BUSINESS_NEW" &&
      !fields.some((field) => field.key === "business_name" && field.required)
    )
      fail("New business applications require a business_name field.");
    if (
      ![fields, steps, requirements, fees].every(
        (value) => Array.isArray(value) && value.length <= 100,
      )
    )
      fail("Too many configuration entries.");
    if (
      new Set(fields.map((f) => f.key)).size !== fields.length ||
      fields.some((f) => !/^[a-z][a-z0-9_]{0,63}$/.test(f.key))
    )
      fail("Use unique field keys.");
    const types = [
      "text",
      "textarea",
      "email",
      "telephone",
      "number",
      "currency",
      "date",
      "select",
      "radio",
      "checkbox",
      "address",
      "file",
    ];
    for (const field of fields) {
      if (field.profile_source && !PROFILE_SOURCES.includes(field.profile_source)) fail('Choose a supported profile source.');
      if (field.profile_readonly && !fieldProfileSource(field)) fail('Read-only fields require a profile source.');
      if (fieldProfileSource(field) === 'address' && field.type !== 'address') fail('Use an address field for the profile address.');
      text(field.section || '', 100);
      if (['Documents', 'Review', 'Appointment'].includes(field.section)) fail('Use a service-specific section name; Documents, Appointment and Review are reserved.');
      if (!types.includes(field.type)) fail("Choose a supported field type.");
      if (!text(field.label, 200)) fail("Enter a field label.");
      if (field.validation?.pattern)
        fail(
          "Use length and numeric limits instead of arbitrary regular expressions.",
        );
      for (const key of ["min", "max", "maxLength"])
        if (
          field.validation?.[key] !== undefined &&
          (!Number.isFinite(Number(field.validation[key])) ||
            (key === "maxLength" &&
              (Number(field.validation[key]) < 1 ||
                Number(field.validation[key]) > 4000)))
        )
          fail("Enter valid field validation limits.");
      if (
        !Array.isArray(field.options || []) ||
        (field.options || []).some(
          (option) => typeof option !== "string" || option.length > 200,
        )
      )
        fail("Enter valid field options.");
      if (
        field.visibility &&
        (!fields.some((f) => f.key === field.visibility.field) ||
          !["string", "boolean", "number"].includes(
            typeof field.visibility.equals,
          ))
      )
        fail("Choose a valid visibility rule.");
      if (field.type === "file")
        fail(
          "Configure uploads in Documents using a requirement, rather than a form field.",
        );
    }
    for (const requirement of requirements)
      if (!text(requirement.code, 100) || !text(requirement.label, 200))
        fail("Enter requirement codes and labels.");
    for (const fee of fees) {
      cents(fee.amount);
      if (fee.fee_type && !['CHARGE','TAX','REGULATORY','PENALTY','CREDIT','PROCESSING'].includes(fee.fee_type)) fail('Choose a supported charge type.');
      if (
        !text(fee.code, 100) ||
        !text(fee.description, 300) ||
        !text(fee.source, 300)
      )
        fail("Enter the fee code, description and authorized source.");
    }
    if (steps.length) validateWorkflow(steps, Boolean(data.payment_required));
    if (
      data.published &&
      (!data.department_id ||
        !steps.length ||
        (!fields.length && !billing) ||
        !text(data.declaration || "", 4000))
    ) {
      if (
        ["APPLICATION", "BUSINESS_NEW", "BUSINESS_RENEWAL", "BUSINESS"].includes(
          data.kind || "APPLICATION",
        )
      )
        fail(
          "Configure the department, form, declaration and workflow before publishing.",
        );
    }
    return this.transaction(async (db) => {
      if (data.department_id) await this.syncDepartment(db, data.department_id);
      if (data.category_id && !(await tableRepository(db, 'service_categories').find({ select: [sqlText`1`], where: { id: data.category_id } })).length) fail("Choose an existing service category.");
      if (data.published && data.department_id && !(await tableRepository(db, 'departments').find({ select: [sqlText`1`], where: { id: data.department_id, published: true } })).length) fail("Choose an active office before publishing.");
      let service;
      if (id) {
        [service] = await tableRepository(db, 'services').find({ select: '*', where: { id: uuid(id) }, lock: true });
        if (!service) fail("Service not found.", 404);
        if (Number(data.version) !== service.version)
          fail("This service changed. Reload before saving.", 409);
      }
      const revision = service ? service.version + 1 : 1;
      const values = [
        name,
        slug,
        data.category_id || null,
        data.department_id || null,
        data.kind || "APPLICATION",
        text(data.short_description || "", 500),
        text(data.description || "", 20000),
        text(data.eligibility || ""),
        text(data.instructions || ""),
        text(data.processing_time || "", 500),
        Boolean(data.published),
        Boolean(data.online_available),
        Boolean(data.payment_required),
        Boolean(data.appointment_required),
        Number(data.display_order || 0),
        data.effective_from || null,
        data.effective_until || null,
        JSON.stringify(data.contact || {}),
        JSON.stringify(settings),
        revision,
        text(data.icon || "FileText", 80),
        data.hero_image || null,
      ];
      if (service)
        [service] = await db(
          "UPDATE services SET name=?,slug=?,category_id=?,department_id=?,kind=?,short_description=?,description=?,eligibility=?,instructions=?,processing_time=?,published=?,online_available=?,payment_required=?,appointment_required=?,display_order=?,effective_from=?,effective_until=?,contact=?::jsonb,settings=?::jsonb,version=?,icon=?,hero_image=?,updated_at=now() WHERE id=? RETURNING *",
          [...values, id],
        );
      else
        [service] = await db(
          "INSERT INTO services(name,slug,category_id,department_id,kind,short_description,description,eligibility,instructions,processing_time,published,online_available,payment_required,appointment_required,display_order,effective_from,effective_until,contact,settings,version,icon,hero_image) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?::jsonb,?::jsonb,?,?,?) RETURNING *",
          values,
        );
      const [definition] = await tableRepository(db, 'service_form_definitions').insert({ service_id: service.id, revision, declaration: text(data.declaration || "") }, { returning: '*' });
      for (const [index, field] of fields.entries())
        await tableRepository(db, 'service_form_fields').insert({ definition_id: definition.id, key: field.key, label: field.label, type: field.type, required: Boolean(field.required), help_text: text(field.help_text || ""), validation: JSON.stringify(field.validation || {}), options: JSON.stringify(field.options || []), visibility: JSON.stringify(field.visibility || null), display_order: index, section: text(field.section || '', 100), profile_source: field.profile_source || '', profile_readonly: field.profile_readonly === true });
      const [workflow] = await tableRepository(db, 'service_workflows').insert({ service_id: service.id, revision }, { returning: '*' });
      for (const [index, step] of steps.entries())
        await tableRepository(db, 'service_workflow_steps').insert({ workflow_id: workflow.id, status: step.status, label: step.label, permission: step.permission, next_statuses: JSON.stringify(step.next_statuses), display_order: index });
      // Requirements are revision-specific: older requests retain the original IDs.
      for (const [index, requirement] of requirements.entries())
        await tableRepository(db, 'service_requirements').insert({ service_id: service.id, code: requirement.code, label: requirement.label, help_text: text(requirement.help_text || ""), required: Boolean(requirement.required), display_order: index, revision });
      for (const fee of fees)
        await tableRepository(db, 'service_fees').insert({ service_id: service.id, revision, code: fee.code, description: fee.description, amount: String(fee.amount), source: fee.source, fee_type: fee.fee_type || 'CHARGE' });
      await this.audit(
        db,
        actor,
        "service.configuration.changed",
        service.id,
        { revision, published: service.published },
        correlation,
      );
      return this.configuration(service.id, true, db);
    });
  }
  async owned(db, actor, id, lock = false) {
    const [request] = await db(
      `SELECT * FROM service_requests WHERE id=? AND applicant_user_id=? ${lock ? "FOR UPDATE" : ""}`,
      [uuid(id), actor.id],
    );
    if (!request) fail("Request not found.", 404);
    return request;
  }
  async staff(db, actor, id, permission, lock = false) {
    const [request] = await db(
      `SELECT * FROM service_requests WHERE id=? ${lock ? "FOR UPDATE" : ""}`,
      [uuid(id)],
    );
    if (!request) fail("Request not found.", 404);
    await this.authorize(actor, permission, request);
    if (!['admin', 'super_admin'].includes(actor.role)) {
      const [member] = await tableRepository(db, 'eservice_department_members').find({ select: [sqlText`1`], where: { user_id: actor.id, department_id: request.department_id } });
      if (!member) fail("This request belongs to another department.", 403);
    }
    if (!request.submitted_at || request.status === 'DRAFT') fail("This request has not been submitted.", 404);
    return request;
  }
  stale(request, version) {
    if (Number(version) !== request.version)
      fail(
        "This request was updated by another user. Refresh to view the latest version.",
        409,
      );
  }
  async values(db, request) {
    return Object.fromEntries(
      (
        await tableRepository(db, 'request_form_values').find({ as: 'v', select: [sqlText`f.key`, sqlText`v.value`], join: [{ inner: 'service_form_fields', as: 'f', on: sqlText`f.id=v.field_id` }], where: sqlText`request_id=${request.id}` })
      ).map((row) => [row.key, row.value]),
    );
  }
  async change(
    db,
    actor,
    request,
    target,
    reason,
    correlation,
    { payment = false } = {},
  ) {
    const [step] = await tableRepository(db, 'service_workflow_steps').find({ select: '*', where: { workflow_id: request.workflow_id, status: request.status } });
    const [next] = await tableRepository(db, 'service_workflow_steps').find({ select: '*', where: { workflow_id: request.workflow_id, status: target } });
    if (!next || !step?.next_statuses.includes(target))
      fail("That workflow transition is not allowed.", 409);
    if (["AWAITING_PAYMENT", "PAID"].includes(target) && !payment)
      fail("Use assessment or verified payment processing.", 409);
    if (['CANCELLED','REJECTED'].includes(target)) {
      const orders=await tableRepository(db, 'payment_orders').find({ select: '*', where: [sqlText`(request_id=${request.id} OR id IN (SELECT selected_order_id FROM request_business_billing WHERE request_id=${request.id}))`, sqlText`status NOT IN ('CANCELLED','EXPIRED')`], lock: true });
      for (const order of orders) {
        const [financial]=await db("SELECT 1 WHERE EXISTS(SELECT 1 FROM payments p WHERE p.payment_order_id=? AND p.status='CONFIRMED' AND NOT EXISTS(SELECT 1 FROM payment_adjustments a WHERE a.payment_id=p.id)) OR EXISTS(SELECT 1 FROM payment_attempts WHERE payment_order_id=? AND status='PENDING') OR EXISTS(SELECT 1 FROM payment_gateway_checkouts WHERE payment_order_id=? AND status='PENDING')",[order.id,order.id,order.id]);
        if (financial) fail('Reconcile recorded or pending payments before closing this transaction.',409);
        if (order.request_id) await tableRepository(db, 'payment_orders').update({ id: order.id }, { status: 'CANCELLED' });
        else {
          await tableRepository(db, 'request_actions').insert({ request_id: request.id, actor_user_id: actor.id, action: 'assessment.unlinked', metadata: JSON.stringify({order_number:order.order_number,reason:target}) });
          await tableRepository(db, 'request_business_billing').update({ request_id: request.id }, { selected_order_id: null, reviewed_order_id: null, reviewed_at: null });
        }
      }
    }
    if (["AWAITING_PAYMENT", "PAID"].includes(target)) {
      const [order] = await tableRepository(db, 'payment_orders').find({ select: ['status'], where: [sqlText`(request_id=${request.id} OR id IN (SELECT selected_order_id FROM request_business_billing WHERE request_id=${request.id}))`, sqlText`status NOT IN ('CANCELLED','EXPIRED')`] });
      if (!order || (target === "PAID" && order.status !== "PAID"))
        fail("A valid verified financial record is required.", 409);
    }
    if (["APPROVED", "FOR_RELEASE", "COMPLETED"].includes(target)) {
      const [order] = await tableRepository(db, 'payment_orders').find({ select: ['status'], where: [sqlText`(request_id=${request.id} OR id IN (SELECT selected_order_id FROM request_business_billing WHERE request_id=${request.id}))`, sqlText`status NOT IN ('CANCELLED','EXPIRED')`] });
      if (request.payment_required && order?.status !== "PAID")
        fail(
          "Verified payment is required before approval or completion.",
          409,
        );
      const [invalid] = await tableRepository(db, 'service_requirements').find({ as: 'r', select: [sqlText`1`], where: [sqlText`service_id=${request.service_id}`, sqlText`revision=${request.configuration_revision}`, sqlText`required`, sqlText`NOT EXISTS(SELECT 1 FROM request_documents d WHERE d.request_id=${request.id} AND d.requirement_id=r.id AND d.status='ACCEPTED' AND NOT EXISTS(SELECT 1 FROM request_documents replacement WHERE replacement.replaces_id=d.id))`], take: 1 });
      if (invalid) fail("Accept the required documents before approval.", 409);
      if (target === 'COMPLETED' && (await tableRepository(db, 'request_business_billing').find({ select: [sqlText`1`], where: { request_id: request.id } })).length) {
        const [missingReceipt] = await tableRepository(db, 'payments').find({ as: 'p', select: [sqlText`1`], join: [{ inner: 'payment_orders', as: 'o', on: sqlText`o.id=p.payment_order_id` }], where: [sqlText`(o.request_id=${request.id} OR o.id IN (SELECT selected_order_id FROM request_business_billing WHERE request_id=${request.id}))`, sqlText`p.status='CONFIRMED'`, sqlText`NOT EXISTS(SELECT 1 FROM payment_adjustments a WHERE a.payment_id=p.id)`, sqlText`NOT EXISTS(SELECT 1 FROM payment_receipts r WHERE r.payment_id=p.id AND r.kind='OFFICIAL')`] });
        if (missingReceipt) fail('Record the official receipt for each verified payment before completion.',409);
      }
    }
    if (actor.kind !== "resident")
      await this.authorize(actor, next.permission, request);
    const [updated] = await tableRepository(db, 'service_requests').update({ id: request.id }, { status: target, current_workflow_step_id: next.id, version: sqlIncrement(1), updated_at: sqlNow, submitted_at: sqlText`CASE WHEN ${target}='SUBMITTED' THEN COALESCE(submitted_at,now()) ELSE submitted_at END`, received_at: sqlText`CASE WHEN ${target}='RECEIVED' THEN now() ELSE received_at END`, completed_at: sqlText`CASE WHEN ${target}='COMPLETED' THEN now() ELSE completed_at END`, cancelled_at: sqlText`CASE WHEN ${target}='CANCELLED' THEN now() ELSE cancelled_at END` }, { returning: '*' });
    if (target === "APPROVED") {
      const [application] = await tableRepository(db, 'business_applications').find({ select: '*', where: { request_id: request.id } });
      if (application) {
        const values = await this.values(db, request);
        await tableRepository(db, 'businesses').update({ id: application.business_id }, { status: "ACTIVE", business_name: sqlText`COALESCE(${values.business_name || null},business_name)`, trade_name: sqlText`COALESCE(${values.trade_name || null},trade_name)`, ownership_type: sqlText`COALESCE(${values.ownership_type || null},ownership_type)`, address: sqlText`COALESCE(${values.business_address
              ? JSON.stringify(values.business_address)
              : null}::jsonb,address)`, updated_at: sqlNow });
      }
    }
    await tableRepository(db, 'request_status_history').insert({ request_id: request.id, from_status: request.status, to_status: target, actor_user_id: actor.id, reason: text(reason || "") });
    await this.audit(
      db,
      actor,
      "request.status.changed",
      request.id,
      { from: request.status, to: target },
      correlation,
    );
    await this.notify(
      db,
      updated,
      "Application update",
      `${request.request_number}: ${publicStatus(target)}`,
    );
    return updated;
  }
  async createDraft(actor, data, key, correlation) {
    actor = { ...actor, kind: "resident" };
    return this.idempotent(actor, "draft", key, data, async (db) => {
      const service = await this.configuration(
        uuid(data.service_id),
        false,
        db,
      );
      if (
        !service.online_available ||
        ['INFORMATION','PAYMENT'].includes(service.settings?.workflow_type) ||
        !service.department_id ||
        !service.definition ||
        !service.workflow ||
        !["APPLICATION", "BUSINESS_NEW", "BUSINESS_RENEWAL", "BUSINESS"].includes(
          service.kind,
        )
      )
        fail("Online applications are not available for this service.");
      const [request] = await tableRepository(db, 'service_requests').insert({ request_number: sqlText`'GET-'||to_char(now() AT TIME ZONE 'Asia/Manila','YYYY')||'-'||lpad(nextval('eservice_request_reference')::text,6,'0')`, service_id: service.id, applicant_user_id: actor.id, department_id: service.department_id, definition_id: service.definition.id, workflow_id: service.workflow.id, configuration_revision: service.version, current_workflow_step_id: service.steps.find((s) => s.status === "DRAFT")?.id || null, payment_required: service.payment_required, settings_snapshot: JSON.stringify({ ...service.settings, appointment_required: service.appointment_required }) }, { returning: '*' });
      const [user] = await tableRepository(db, 'portal_users').find({ select: ['id', 'name', 'email'], where: { id: actor.id } });
      const [profile] = await tableRepository(db, 'resident_profiles').find({ select: '*', where: { user_id: actor.id } });
      const applicant = profileValues(user, profile);
      await tableRepository(db, 'service_requests').update({ id: request.id }, { applicant_snapshot: JSON.stringify(applicant) });
      for (const field of service.fields) {
        const value = applicant[fieldProfileSource(field)];
        if (value !== undefined && value !== '') await tableRepository(db, 'request_form_values').insert({ request_id: request.id, field_id: field.id, value: JSON.stringify(value) });
      }
      if (service.settings?.workflow_type === 'ASSESSMENT_PAYMENT') {
        const [owned] = await tableRepository(db, 'business_owners').find({ select: [sqlText`1`], where: { business_id: uuid(data.business_id), user_id: actor.id, effective_until: sqlNull } });
        if (!owned) fail('Choose a business that you own.',404);
        await tableRepository(db, 'request_business_billing').insert({ request_id: request.id, business_id: data.business_id });
        const [reference] = await db("SELECT 'BILL-'||to_char(now() AT TIME ZONE 'Asia/Manila','YYYY')||'-'||lpad(nextval('eservice_bill_reference')::text,6,'0') AS value");
        await tableRepository(db, 'service_requests').update({ id: request.id }, { request_number: reference.value });
        request.request_number = reference.value;
      }
      if (service.kind === "BUSINESS_RENEWAL" || service.settings?.workflow_type === 'ASSESSMENT_PAYMENT') {
        const [business] = await tableRepository(db, 'businesses').find({ as: 'b', select: [sqlText`b.*`], join: [{ inner: 'business_owners', as: 'o', on: sqlText`o.business_id=b.id` }], where: [sqlText`b.id=${uuid(data.business_id)}`, sqlText`o.user_id=${actor.id}`, sqlText`o.effective_until IS NULL`] });
        if (!business) fail("Choose a business that you own.", 404);
        if (service.kind === 'BUSINESS_RENEWAL') await tableRepository(db, 'business_applications').insert({ request_id: request.id, business_id: business.id, application_type: 'RENEWAL' });
        const reusable = {
          business_name: business.business_name,
          trade_name: business.trade_name,
          ownership_type: business.ownership_type,
          business_address: business.address,
        };
        for (const field of service.fields)
          if (Object.hasOwn(reusable, field.key))
            await tableRepository(db, 'request_form_values').insert({ request_id: request.id, field_id: field.id, value: JSON.stringify(reusable[field.key]) }, { conflict: ['request_id', 'field_id'], overwrite: ['value'] });
      }
      await tableRepository(db, 'request_status_history').insert({ request_id: request.id, to_status: 'DRAFT', actor_user_id: actor.id });
      await this.audit(
        db,
        actor,
        "request.draft.created",
        request.id,
        {},
        correlation,
      );
      return request;
    });
  }
  async saveDraft(actor, id, data, correlation) {
    return this.transaction(async (db) => {
      const request = await this.owned(db, actor, id, true);
      this.stale(request, data.version);
      if (!["DRAFT", "NEEDS_INFORMATION"].includes(request.status))
        fail("This application cannot be edited.", 409);
      const fields = await tableRepository(db, 'service_form_fields').find({ select: '*', where: { definition_id: request.definition_id } });
      const submitted = { ...(data.values || {}) };
      for (const field of fields) {
        if (field.profile_readonly || fieldProfileSource(field) === 'user_id') {
          const source = request.applicant_snapshot?.[fieldProfileSource(field)];
          if (source !== undefined) submitted[field.key] = source;
        }
      }
      const values = validateValues(fields, submitted);
      if (data.appointment !== undefined) {
        if (!data.appointment || typeof data.appointment !== 'object' || Array.isArray(data.appointment)) fail('Enter valid appointment details.');
        const appointment = Object.fromEntries(['date', 'time', 'reason', 'contact'].map(key => [key, text(data.appointment[key] || '', key === 'reason' ? 1000 : 40)]));
        await tableRepository(db, 'service_requests').update({ id }, { draft_context: JSON.stringify({ appointment }) });
      }
      if (data.draft_step !== undefined) {
        if (!Number.isInteger(data.draft_step) || data.draft_step < 0 || data.draft_step > 102) fail('Invalid application step.');
        await tableRepository(db, 'service_requests').update({ id }, { draft_step: data.draft_step });
      }
      await tableRepository(db, 'request_form_values').delete({ request_id: id });
      for (const value of values)
        await tableRepository(db, 'request_form_values').insert({ request_id: id, field_id: value.field_id, value: JSON.stringify(value.value) });
      await this.audit(
        db,
        actor,
        "request.draft.updated",
        id,
        { fields: values.map((v) => v.field_id) },
        correlation,
      );
      return (
        await tableRepository(db, 'service_requests').update({ id }, { version: sqlIncrement(1), updated_at: sqlNow }, { returning: '*' })
      )[0];
    });
  }
  async submit(actor, id, data, key, correlation, response = false) {
    actor = { ...actor, kind: "resident" };
    return this.idempotent(
      actor,
      `${response ? "respond" : "submit"}:${id}`,
      key,
      data,
      async (db) => {
        const request = await this.owned(db, actor, id, true);
        this.stale(request, data.version);
        if (request.status !== (response ? "NEEDS_INFORMATION" : "DRAFT"))
          fail(
            "This application has already been submitted or cannot be submitted.",
            409,
          );
        if (data.declaration !== true)
          fail("Confirm the applicant declaration.");
        const fields = await tableRepository(db, 'service_form_fields').find({ select: '*', where: { definition_id: request.definition_id } });
        const values = await this.values(db, request);
        validateValues(fields, values, true);
        const [missing] = await tableRepository(db, 'service_requirements').find({ as: 'r', select: [sqlText`1`], where: [sqlText`r.service_id=${request.service_id}`, sqlText`r.revision=${request.configuration_revision}`, sqlText`r.required`, sqlText`NOT EXISTS(SELECT 1 FROM request_documents d WHERE d.request_id=${id} AND d.requirement_id=r.id AND d.status IN ('PENDING','ACCEPTED') AND NOT EXISTS(SELECT 1 FROM request_documents n WHERE n.replaces_id=d.id))`], take: 1 });
        if (missing) fail("Upload the required documents.");
        if (!response && request.settings_snapshot?.appointment_required) {
          const at = new Date(data.appointment_at);
          const contact = String(data.contact_number || "").replace(/\s+/g, "");
          if (!isExactAppointmentMinute(at)) fail("Choose an available appointment slot.");
          if (!/^09\d{9}$/.test(contact)) fail("Enter a valid Philippine mobile number.");
          if (!String(data.appointment_reason || "").trim() || String(data.appointment_reason).length > 1000) fail("Enter a reason of up to 1,000 characters.");
          const [profile] = await tableRepository(db, 'resident_profiles').find({ select: ['barangay'], where: { user_id: actor.id } });
          if (!profile?.barangay) fail("Add your barangay to your resident profile before booking.");
          await db("SELECT pg_advisory_xact_lock(hashtext(?), hashtext(?))", appointmentSlotLockValues(at));
          const availability = await appointmentAvailability(db, request.service_id);
          const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
          const time = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Manila', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(at);
          if (!availability.dates.find(item => item.date === day)?.slots.some(slot => slot.time === time)) fail("That slot is no longer available. Choose another time.", 409);
          const [department] = await tableRepository(db, 'departments').find({ select: ['name'], where: { id: request.department_id } });
          const [serviceName] = await tableRepository(db, 'services').find({ select: ['name'], where: { id: request.service_id } });
          await tableRepository(db, 'appointments').insert({ id: crypto.randomUUID(), user_id: actor.id, department: department.name, service: serviceName.name, service_id: request.service_id, appointment_at: at.toISOString(), reason: text(data.appointment_reason || '', 1000), contact_number: contact, barangay: profile.barangay, status: 'requested', created_at: sqlNow, service_request_id: id });
        }
        const [service] = await tableRepository(db, 'services').find({ select: '*', where: { id: request.service_id } });
        if (service.kind === "BUSINESS_NEW" && !response) {
          if (!values.business_name)
            fail("The business form must include a business_name field.");
          const [business] = await db(
            "INSERT INTO businesses(business_reference,business_name,trade_name,ownership_type,address) VALUES(?,?,?,?,?::jsonb) RETURNING *",
            [
              (await db("SELECT 'BUS-'||to_char(now() AT TIME ZONE 'Asia/Manila','YYYY')||'-'||lpad(nextval('eservice_business_reference')::text,6,'0') AS reference"))[0].reference,
              String(values.business_name),
              String(values.trade_name || ""),
              String(values.ownership_type || ""),
              JSON.stringify(values.business_address || {}),
            ],
          );
          await tableRepository(db, 'business_owners').insert({ business_id: business.id, user_id: actor.id });
          await tableRepository(db, 'business_applications').insert({ request_id: id, business_id: business.id, application_type: 'NEW' });
        }
        const updated = await this.change(
          db,
          actor,
          request,
          response ? request.resume_status : "SUBMITTED",
          response
            ? "Applicant provided corrections"
            : "Applicant declaration accepted",
          correlation,
          {
            payment:
              response &&
              ["AWAITING_PAYMENT", "PAID"].includes(request.resume_status),
          },
        );
        if (response)
          await tableRepository(db, 'service_requests').update({ id }, { resume_status: null, due_at: null });
        if(response&&request.assigned_user_id)await createStaffNotification(db,{userId:request.assigned_user_id,eventKey:`eservice:${id}:response:${request.version}`,title:'Resident response received',message:`${request.request_number} has new information ready to review.`,requestId:id});
        return updated;
      },
    );
  }
  async list(actor, query = {}, staff = false) {
    if (staff) query = { ...query, ...validatedStaffQuery({ ...query, sort: query.sort || (query.status === 'SUBMITTED' ? 'submitted_asc' : 'submitted_desc') }, Object.keys(PUBLIC_STATUS).filter(status => status !== 'DRAFT')) };
    const page = Math.max(1, Math.min(100000, Number(query.page) || 1)),
      limit = Math.max(1, Math.min(100, Number(query.limit) || 20));
    if (staff) await this.authorize(actor, "requests.department.view");
    const conditions = [
        staff
          ? "EXISTS(SELECT 1 FROM eservice_department_members m WHERE m.department_id=r.department_id AND m.user_id=?)"
          : "r.applicant_user_id=?",
      ],
      values = [actor.id];
    if (staff) {
      conditions.push("r.submitted_at IS NOT NULL", "r.status<>'DRAFT'");
      const scope = await permissionQueryScope(actor, 'requests.department.view', eservicePolicyFields);
      conditions.push(`(${scope.sql})`); values.push(...scope.values);
    }
    for (const [key, column] of Object.entries({
      status: "status",
      service_id: "service_id",
      department_id: "department_id",
    }))
      if (query[key]) {
        if (!staff && key === 'status' && Object.values(PUBLIC_STATUS).includes(query[key])) {
          conditions.push('r.status=ANY(?::text[])');
          values.push(Object.keys(PUBLIC_STATUS).filter(status => PUBLIC_STATUS[status] === query[key]));
        } else {
          conditions.push(`r.${column}=?`);
          values.push(query[key]);
        }
      }
    if (query.assigned === "me") {
      conditions.push("r.assigned_user_id=?");
      values.push(actor.id);
    }
    if (query.assigned === "unassigned")
      conditions.push("r.assigned_user_id IS NULL");
    if (query.business === 'true') conditions.push('EXISTS(SELECT 1 FROM request_business_billing x WHERE x.request_id=r.id)');
    if (query.business_id) {
      const businessId = uuid(query.business_id);
      conditions.push('(EXISTS(SELECT 1 FROM request_business_billing x WHERE x.request_id=r.id AND x.business_id=?) OR EXISTS(SELECT 1 FROM business_applications a WHERE a.request_id=r.id AND a.business_id=?))');
      values.push(businessId, businessId);
    }
    if (query.search) {
      let staffMatches = [];
      if (staff) { const matches = await tableRepository(await getCmsPool(), 'users').find({ as: 'u', select: [sqlText`u.id`], join: [{ inner: 'employee_profiles', as: 'p', on: sqlText`p.user_id=u.id` }], where: sqlText`p.eid=${text(query.search,100)} OR u.name ILIKE ${`%${query.search}%`} OR u.email ILIKE ${`%${query.search}%`}` }); staffMatches=matches.map(m=>m.id); }
      conditions.push("(r.request_number ILIKE ? OR s.name ILIKE ? OR u.name ILIKE ? OR u.email ILIKE ? OR EXISTS(SELECT 1 FROM request_business_billing x JOIN businesses b ON b.id=x.business_id LEFT JOIN billing_accounts a ON a.business_id=b.id WHERE x.request_id=r.id AND (b.business_name ILIKE ? OR b.business_reference ILIKE ? OR a.account_number ILIKE ?)) OR r.assigned_user_id=ANY(?::text[]))");
      values.push(...Array(7).fill(`%${text(query.search, 100)}%`));
      values.push(staffMatches);
    }
    if (query.from) { if (!Number.isFinite(Date.parse(query.from))) fail('Choose a valid date.'); conditions.push("r.submitted_at>=?::date::timestamp AT TIME ZONE 'Asia/Manila'"); values.push(query.from); }
    if (query.to) { if (!Number.isFinite(Date.parse(query.to))) fail('Choose a valid date.'); conditions.push("r.submitted_at<(?::date+1)::timestamp AT TIME ZONE 'Asia/Manila'"); values.push(query.to); }
    const sorts = { submitted_desc:'r.submitted_at DESC', submitted_asc:'r.submitted_at ASC',updated_desc:'r.updated_at DESC',updated_asc:'r.updated_at ASC',priority:"CASE WHEN r.due_at<now() THEN 0 WHEN r.status='FOR_APPROVAL' THEN 1 ELSE 2 END,r.submitted_at ASC" };
    const order = staff ? sorts[query.sort] : 'r.created_at DESC';
    const [count] = await this.read(`SELECT count(*)::integer AS total FROM service_requests r JOIN services s ON s.id=r.service_id JOIN portal_users u ON u.id=r.applicant_user_id WHERE ${conditions.join(' AND ')}`,values);
    const rows = await this.read(
      `SELECT r.*,s.name AS service_name,u.name AS applicant_name,
        COALESCE((SELECT x.business_id FROM request_business_billing x WHERE x.request_id=r.id),(SELECT a.business_id FROM business_applications a WHERE a.request_id=r.id)) AS business_id,
        (SELECT b.business_name FROM request_business_billing x JOIN businesses b ON b.id=x.business_id WHERE x.request_id=r.id) AS business_name,
        (SELECT o.amount FROM payment_orders o WHERE (o.request_id=r.id OR o.id IN (SELECT selected_order_id FROM request_business_billing WHERE request_id=r.id)) AND o.status NOT IN ('CANCELLED','EXPIRED') LIMIT 1) AS amount,
        EXISTS(SELECT 1 FROM payment_attempts p JOIN payment_orders o ON o.id=p.payment_order_id WHERE p.status='PENDING' AND (o.request_id=r.id OR o.id IN (SELECT selected_order_id FROM request_business_billing WHERE request_id=r.id))) AS payment_pending,
        count(*) OVER()::integer AS total FROM service_requests r JOIN services s ON s.id=r.service_id JOIN portal_users u ON u.id=r.applicant_user_id WHERE ${conditions.join(" AND ")} ORDER BY ${order},r.id ASC LIMIT ? OFFSET ?`,
      [...values, limit, (page - 1) * limit],
    );
    if (staff)
      for (const request of rows)
        await this.authorize(actor, "requests.department.view", request);
    if (staff) {
      const names = await this.staffIdentities(
        rows.map((row) => row.assigned_user_id),
      );
      rows.forEach((row) => {
        row.assigned_user_name = names.get(row.assigned_user_id) || null;
      });
    }
    const items = staff
      ? rows
      : rows.map((row) => {
          const {
            assigned_user_id,
            resume_status,
            settings_snapshot,
            workflow_id,
            current_workflow_step_id,
            department_id,
            ...safe
          } = row;
          return { ...safe, public_status: publicStatus(row.status) };
        });
    return { items, total: count.total, page, limit };
  }
  async detail(actor, id, staff = false, correlation) {
    return this.transaction(async (db) => {
      const request = staff
        ? await this.staff(db, actor, id, "requests.department.view")
        : await this.owned(db, actor, id);
      const [service] = await tableRepository(db, 'services').find({ select: ['name', 'kind', 'instructions', 'payment_required'], where: { id: request.service_id } });
      const [definition] = await tableRepository(db, 'service_form_definitions').find({ select: '*', where: { id: request.definition_id } });
      const result = {
        ...request,
        service,
        definition,
        fields: await tableRepository(db, 'service_form_fields').find({ select: '*', where: { definition_id: request.definition_id }, order: { display_order: 'ASC' } }),
        values: await this.values(db, request),
        requirements: await tableRepository(db, 'service_requirements').find({ select: '*', where: { service_id: request.service_id, revision: request.configuration_revision }, order: { display_order: 'ASC' } }),
        fees: await tableRepository(db, 'service_fees').find({ select: ['code', 'description', 'amount', 'fee_type'], where: { service_id: request.service_id, revision: request.configuration_revision }, order: { code: 'ASC' } }),
        documents: await tableRepository(db, 'request_documents').find({ select: ['id', 'requirement_id', 'original_filename', 'mime_type', 'size_bytes', 'status', 'uploaded_at', 'reviewed_at', 'review_reason', 'replaces_id', 'scan_status'], where: { request_id: id }, order: { uploaded_at: 'ASC' } }),
        history: await tableRepository(db, 'request_status_history').find({ select: '*', where: { request_id: id }, order: { created_at: 'ASC', id: 'ASC' } }),
        notes: await db(
          `SELECT * FROM request_notes WHERE request_id=? ${staff ? "" : "AND visibility='APPLICANT'"} ORDER BY created_at`,
          [id],
        ),
        orders: await tableRepository(db, 'payment_orders').find({ select: '*', where: sqlText`request_id=${id} OR id IN (SELECT selected_order_id FROM request_business_billing WHERE request_id=${id})`, order: { created_at: 'ASC' } }),
        business: (await tableRepository(db, 'businesses').find({ as: 'b', select: [sqlText`b.*`], join: [{ inner: 'request_business_billing', as: 'x', on: sqlText`x.business_id=b.id` }], where: sqlText`x.request_id=${id}` }))[0] || null,
        billing_actions: await tableRepository(db, 'request_actions').find({ select: ['id', 'action', 'metadata', 'created_at'], where: [{ request_id: id }, sqlText`action IN ('payment.submitted','receipt.issued')`], order: { created_at: 'ASC' } }),
        appointment: (await tableRepository(db, 'appointments').find({ select: ['id', 'appointment_at', 'status', 'reason', 'contact_number'], where: { service_request_id: id } }))[0] || null,
      };
      if (staff) {
        result.fees = await tableRepository(db, 'service_fees').find({ select: ['code', 'description', 'amount', 'source', 'fee_type'], where: { service_id: request.service_id, revision: request.configuration_revision }, order: { code: 'ASC' } });
        const names = await this.staffIdentities([request.assigned_user_id]);
        result.assigned_user_name = names.get(request.assigned_user_id) || null;
        const [applicant] = await tableRepository(db, 'portal_users').find({ select: ['name', 'email'], where: { id: request.applicant_user_id } });
        result.applicant = applicant;
        result.actions = await tableRepository(db, 'request_actions').find({ select: '*', where: { request_id: id }, order: { created_at: 'ASC' } });
        result.steps = await tableRepository(db, 'service_workflow_steps').find({ select: '*', where: { workflow_id: request.workflow_id }, order: { display_order: 'ASC' } });
        result.assignments = await tableRepository(db, 'request_assignments').find({ select: '*', where: { request_id: id }, order: { created_at: 'ASC' } });
        const actors=await this.staffIdentities([...result.history.map(event=>event.actor_user_id),...result.actions.map(event=>event.actor_user_id)]);
        result.history.forEach(event=>{event.staff_label=actors.get(event.actor_user_id) || 'Applicant';});
        result.actions.forEach(event=>{event.staff_label=actors.get(event.actor_user_id) || 'Applicant';});
        await this.audit(db, actor, "request.viewed", id, {}, correlation);
      } else {
        delete result.assigned_user_id;
        delete result.resume_status;
        result.settings_snapshot = { appointment_required: request.settings_snapshot?.appointment_required === true };
        result.public_status = publicStatus(request.status);
        delete result.current_workflow_step_id;
        delete result.workflow_id;
        delete result.department_id;
        result.definition = { declaration: definition.declaration };
        result.history = result.history.filter((event, index, events) => index === 0 || publicStatus(event.to_status) !== publicStatus(events[index - 1].to_status));
        result.notes = result.notes.map(({ actor_user_id, ...note }) => note);
        result.history = result.history.map(
          ({ id, from_status, to_status, created_at }) => ({
            id,
            from_status: from_status ? publicStatus(from_status) : null,
            to_status: publicStatus(to_status),
            created_at,
          }),
        );
      }
      return result;
    });
  }
  async process(actor, id, operation, data, key, correlation) {
    const permission = {
      assign: "requests.department.assign",
      status: "requests.department.process",
      information: "requests.department.process",
      note: "requests.department.process",
      document: "documents.process",
      assessment: "assessments.create",
      approve: "requests.department.approve",
    }[operation];
    return this.idempotent(
      actor,
      `${operation}:${id}`,
      key,
      data,
      async (db) => {
        const request = await this.staff(db, actor, id, permission, true);
        this.stale(request, data.version);
        if (operation === 'status' && data.status === 'NEEDS_INFORMATION') fail('Use Request information to send instructions to the applicant.');
        if (
          ["DRAFT", "COMPLETED", "CANCELLED", "REJECTED"].includes(
            request.status,
          )
        )
          fail("This request is not available for processing.", 409);
        if (operation === "status" || operation === "approve")
          return this.change(
            db,
            actor,
            request,
            operation === "approve" ? "APPROVED" : data.status,
            text(data.reason || ""),
            correlation,
          );
        if (operation === "assign") {
          let [member] = await tableRepository(db, 'eservice_department_members').find({ select: '*', where: { user_id: text(data.assigned_user_id, 200), department_id: request.department_id } });
          if (!member && ['admin', 'super_admin'].includes(actor.role)) {
            const candidate = await tableRepository(await getCmsPool(), 'users').find({ as: 'u', select: [sqlText`u.id`], join: [{ inner: 'employee_profiles', as: 'p', on: sqlText`p.user_id=u.id` }], where: [sqlText`u.id=${text(data.assigned_user_id, 200)}`, sqlText`u.role IN ('staff','it_support','content_manager','admin','super_admin')`, sqlText`lower(p.employment_status)='active'`] });
            if (candidate) {
              await tableRepository(db, 'eservice_department_members').insert({ user_id: candidate.id, department_id: request.department_id }, { conflict: ['user_id', 'department_id'] });
              [member] = await tableRepository(db, 'eservice_department_members').find({ select: '*', where: { user_id: candidate.id, department_id: request.department_id } });
            }
          }
          if (!member) fail("Choose a staff member in this department.");
          const assignee = await getCmsUserById(member.user_id);
          if (!assignee || !['staff','it_support','content_manager','admin','super_admin'].includes(assignee.role)) fail('Choose an active staff member.');
          await this.authorize({ ...assignee,kind:'cms' },'requests.department.view',request);
          if (request.assigned_user_id === member.user_id) fail('This request is already assigned to that staff member.',409);
          await createStaffNotification(db,{userId:member.user_id,eventKey:`eservice:${id}:assigned:${request.version}`,title:'Request assigned to you',message:`${request.request_number} is ready for your department to process.`,requestId:id});
          await tableRepository(db, 'request_assignments').insert({ request_id: id, assigned_user_id: data.assigned_user_id, assigned_by: actor.id });
          await tableRepository(db, 'service_requests').update({ id }, { assigned_user_id: data.assigned_user_id });
        }
        if (operation === "note" || operation === "information") {
          const message = text(data.message);
          if (!message) fail("Enter a message.");
          const visibility =
            operation === "information" ? "APPLICANT" : data.visibility;
          if (!["INTERNAL", "APPLICANT"].includes(visibility))
            fail("Choose note visibility.");
          await tableRepository(db, 'request_notes').insert({ request_id: id, actor_user_id: actor.id, visibility, message });
          if (operation === "information") {
            if (data.due_at && !Number.isFinite(Date.parse(data.due_at)))
              fail("Choose a valid due date.");
            await tableRepository(db, 'service_requests').update({ id }, { resume_status: request.status, due_at: data.due_at || null });
            const updated = await this.change(
              db,
              actor,
              request,
              "NEEDS_INFORMATION",
              "Corrections requested",
              correlation,
            );
            await this.notify(
              db,
              request,
              "Additional information requested",
              message,
            );
            return updated;
          }
          if (visibility === "APPLICANT")
            await this.notify(
              db,
              request,
              "Message from the municipal office",
              message,
            );
        }
        if (operation === "document") {
          if (
            !["ACCEPTED", "REJECTED", "REPLACEMENT_REQUIRED"].includes(
              data.status,
            )
          )
            fail("Choose a document review status.");
          const reason = text(data.reason || "");
          if (data.status !== "ACCEPTED" && !reason)
            fail("Enter the reason for replacement or rejection.");
          const [document] = await tableRepository(db, 'request_documents').update([{ id: uuid(data.document_id), request_id: id }, sqlText`NOT EXISTS(SELECT 1 FROM request_documents n WHERE n.replaces_id=request_documents.id)`], { status: data.status, reviewed_by: actor.id, reviewed_at: sqlNow, review_reason: reason }, { returning: ['id'] });
          if (!document) fail("Current document not found.", 404);
          await tableRepository(db, 'request_actions').insert({ request_id: id, actor_user_id: actor.id, action: "document.reviewed", metadata: JSON.stringify({
                document_id: document.id,
                status: data.status,
                reason,
              }) });
        }
        if (operation === "assessment") {
          if (request.status !== "FOR_ASSESSMENT")
            fail("Send the request for assessment first.", 409);
          let fees = await tableRepository(db, 'service_fees').find({ select: '*', where: { service_id: request.service_id, revision: request.configuration_revision } });
          if ((await tableRepository(db, 'request_business_billing').find({ select: [sqlText`1`], where: { request_id: id } })).length) {
            if (!Array.isArray(data.fee_codes) || !data.fee_codes.length || data.fee_codes.some(code=>!fees.some(fee=>fee.code===code))) fail('Select the configured charges that apply to this business.');
            fees=fees.filter(fee=>data.fee_codes.includes(fee.code));
          }
          if (!fees.length) fail("No authorized fees are configured.");
          const total = totalFees(fees);
          if (cents(total) === 0n)
            fail("A payment order must have a positive amount.");
          const [order] = await tableRepository(db, 'payment_orders').insert({ order_number: sqlText`'PO-'||to_char(now() AT TIME ZONE 'Asia/Manila','YYYY')||'-'||lpad(nextval('eservice_order_reference')::text,6,'0')`, request_id: id, user_id: request.applicant_user_id, department_id: request.department_id, amount: total, assessed_by: actor.id, expires_at: data.due_at ? (() => { if (!Number.isFinite(Date.parse(data.due_at)) || Date.parse(data.due_at)<=Date.now()) fail('Choose a future assessment due date.'); return data.due_at; })() : null, billing_period: text(data.billing_period || '',100) }, { returning: '*' });
          for (const fee of fees)
            await tableRepository(db, 'payment_order_items').insert({ payment_order_id: order.id, fee_code: fee.code, description: fee.description, amount: fee.amount, source: fee.source, fee_type: fee.fee_type });
          await this.audit(
            db,
            actor,
            "assessment.created",
            order.id,
            { amount: total },
            correlation,
          );
          return {
            request: await this.change(
              db,
              actor,
              request,
              "AWAITING_PAYMENT",
              "Assessment issued",
              correlation,
              { payment: true },
            ),
            order,
          };
        }
        await this.audit(
          db,
          actor,
          `request.${operation}`,
          id,
          {
            document_id: data.document_id || null,
            visibility: data.visibility || null,
          },
          correlation,
        );
        return (
          await tableRepository(db, 'service_requests').update({ id }, { version: sqlIncrement(1), updated_at: sqlNow }, { returning: '*' })
        )[0];
      },
    );
  }
  async order(actor, id, staff = false) {
    uuid(id);
    const [order] = await tableRepository(this, 'payment_orders').find({ as: 'o', select: [sqlText`o.*`, sqlText`COALESCE(NULLIF(o.billing_period,''),s.period) AS billing_period`, sqlText`COALESCE(o.expires_at,s.due_at) AS expires_at`], join: [{ left: 'billing_statements', as: 's', on: sqlText`s.id=o.statement_id` }], where: sqlText`o.id=${id}` });
    if (!order) fail("Payment order not found.", 404);
    if (staff) {
      await this.authorize(actor, "payments.view", order);
      if (!['admin', 'super_admin'].includes(actor.role) &&
        !(
          await tableRepository(this, 'eservice_department_members').find({ select: [sqlText`1`], where: { user_id: actor.id, department_id: order.department_id } })
        ).length
      )
        fail("This order belongs to another department.", 403);
    } else if (order.user_id !== actor.id)
      fail("Payment order not found.", 404);
    return {
      ...order,
      items: await tableRepository(this, 'payment_order_items').find({ select: '*', where: { payment_order_id: id } }),
      payments: await tableRepository(this, 'payments').find({ select: ['id', 'payment_reference', 'amount', 'method', 'status', 'provider_reference', 'paid_at', 'verified_at'], where: { payment_order_id: id } }),
      attempts: await tableRepository(this, 'payment_attempts').find({ select: ['id', 'reference', 'method', 'payer_reference', 'amount', 'status', 'payment_id', 'created_at', 'resolved_at', 'reason'], where: { payment_order_id: id }, order: { created_at: 'DESC' } }),
      gateway_pending: (await tableRepository(this, 'payment_gateway_checkouts').find({ select: [sqlText`1`], where: { payment_order_id: id, status: 'PENDING' } })).length>0,
      receipts: await tableRepository(this, 'payment_receipts').find({ as: 'r', select: [sqlText`r.*`], join: [{ inner: 'payments', as: 'p', on: sqlText`p.id=r.payment_id` }], where: sqlText`p.payment_order_id=${id}` }),
      adjustments: await tableRepository(this, 'payment_adjustments').find({ as: 'a', select: [sqlText`a.id`, sqlText`a.payment_id`, sqlText`a.kind`, sqlText`a.created_at`], join: [{ inner: 'payments', as: 'p', on: sqlText`p.id=a.payment_id` }], where: sqlText`p.payment_order_id=${id}` }),
      online_available: false,
    };
  }
  async confirmPayment(
    actor,
    id,
    data,
    key,
    correlation,
    verifiedProvider = null,
  ) {
    return this.idempotent(
      actor,
      `payment:${uuid(id)}`,
      key,
      data,
      async (db) => {
        const [order] = await tableRepository(db, 'payment_orders').find({ select: '*', where: { id }, lock: true });
        if (!order) fail("Payment order not found.", 404);
        await this.authorize(actor, "payments.verify", order);
        if (
          !(
            await tableRepository(db, 'eservice_department_members').find({ select: [sqlText`1`], where: { user_id: actor.id, department_id: order.department_id } })
          ).length
        )
          fail("Department access required.", 403);
        const [requestConfig] = await tableRepository(db, 'service_requests').find({ as: 'r', select: [sqlText`r.*`], join: [{ left: 'request_business_billing', as: 'x', on: sqlText`x.request_id=r.id` }], where: sqlText`r.id=${order.request_id} OR x.selected_order_id=${id}` });
        if (requestConfig && requestConfig.status!=='AWAITING_PAYMENT') fail('This transaction is not awaiting payment.',409);
        if (
          requestConfig?.settings_snapshot?.separation_of_duties !== false &&
          order.assessed_by === actor.id
        )
          fail(
            "A different authorized employee must verify this payment.",
            403,
          );
        if (
          !["UNPAID", "ISSUED", "PARTIALLY_PAID"].includes(order.status) ||
          (order.expires_at && new Date(order.expires_at) <= new Date())
        )
          fail("This order is not available for payment.", 409);
        const amount = cents(data.amount);
        if (amount <= 0n) fail("Enter a positive payment amount.");
        const [balance] = await tableRepository(db, 'payments').find({ as: 'p', select: [sqlText`COALESCE(sum(p.amount),0)::text AS paid`], where: [sqlText`p.payment_order_id=${id}`, sqlText`p.status=${"CONFIRMED"}`, sqlText`NOT EXISTS(SELECT 1 FROM payment_adjustments a WHERE a.payment_id=p.id)`] });
        const paid = cents(balance.paid) + amount;
        if (paid > cents(order.amount))
          fail("Payment exceeds the outstanding amount.");
        const reference = text(data.reference, 200);
        if (!reference)
          fail("Enter the authorized cashier transaction reference.");
        const paymentId = crypto.randomUUID();
        const [attempt] = await tableRepository(db, 'payment_attempts').find({ select: '*', where: { payment_order_id: id, status: 'PENDING' }, lock: true });
        const [checkout] = await tableRepository(db, 'payment_gateway_checkouts').find({ select: '*', where: { payment_order_id: id, status: 'PENDING' }, lock: true });
        if (checkout && (!verifiedProvider || checkout.provider!==verifiedProvider || cents(checkout.amount)!==amount)) fail('Reconcile the pending gateway checkout before recording a different payment.',409);
        if (verifiedProvider && requestConfig && (await tableRepository(db, 'request_business_billing').find({ select: [sqlText`1`], where: { request_id: requestConfig.id } })).length && !checkout) fail('A matching gateway checkout is required.',409);
        if (attempt && (!data.attempt_id || data.attempt_id !== attempt.id || cents(attempt.amount) !== amount || attempt.payer_reference !== reference)) fail('Verify the pending payment submission using its exact amount and reference.',409);
        if (data.attempt_id && !attempt) fail('Payment submission was already processed.',409);
        await tableRepository(db, 'payments').insert({ id: paymentId, user_id: order.user_id, payment_order_id: id, amount: decimal(amount), method: verifiedProvider ? "ONLINE" : attempt?.method || "CASH", status: 'CONFIRMED', provider: verifiedProvider || "MANUAL", provider_reference: reference, currency: 'PHP', paid_at: sqlNow, verified_at: sqlNow, verified_by: actor.id, created_at: sqlNow });
        if (attempt) await tableRepository(db, 'payment_attempts').update({ id: attempt.id }, { status: 'VERIFIED', payment_id: paymentId, resolved_at: sqlNow, resolved_by: actor.id });
        if (checkout) await tableRepository(db, 'payment_gateway_checkouts').update({ id: checkout.id }, { status: 'CONFIRMED', payment_id: paymentId });
        await tableRepository(db, 'payment_allocations').insert({ payment_id: paymentId, payment_order_id: id, amount: decimal(amount) });
        await tableRepository(db, 'payment_receipts').insert({ payment_id: paymentId, kind: 'CONFIRMATION' });
        const status = paid === cents(order.amount) ? "PAID" : "PARTIALLY_PAID";
        await tableRepository(db, 'payment_orders').update({ id }, { status });
        if (requestConfig && status === "PAID") {
          const [request] = await tableRepository(db, 'service_requests').find({ select: '*', where: { id: requestConfig.id }, lock: true });
          await this.change(
            db,
            actor,
            request,
            "PAID",
            "Payment verified by Treasury",
            correlation,
            { payment: true },
          );
        }
        await this.audit(
          db,
          actor,
          "payment.verified",
          paymentId,
          { order_id: id, amount: decimal(amount) },
          correlation,
        );
        return { id: paymentId, status, amount: decimal(amount) };
      },
    );
  }
  async reversePayment(actor, paymentId, data, key, correlation) {
    return this.idempotent(
      actor,
      `reverse:${paymentId}`,
      key,
      data,
      async (db) => {
        const [payment] = await tableRepository(db, 'payments').find({ select: '*', where: { id: paymentId, payment_order_id: sqlNotNull } });
        if (!payment) fail("Payment not found.", 404);
        const [order] = await tableRepository(db, 'payment_orders').find({ select: '*', where: { id: payment.payment_order_id }, lock: true });
        await this.authorize(actor, "payments.reverse", order);
        if (
          !(
            await tableRepository(db, 'eservice_department_members').find({ select: [sqlText`1`], where: { user_id: actor.id, department_id: order.department_id } })
          ).length
        )
          fail("Department access required.", 403);
        if (payment.verified_by === actor.id)
          fail(
            "A different authorized employee must reverse this payment.",
            403,
          );
        const reason = text(data.reason);
        if (!reason) fail("Enter a reversal reason.");
        const [linkedRequest] = await tableRepository(db, 'service_requests').find({ as: 'r', select: [sqlText`r.*`], join: [{ left: 'request_business_billing', as: 'x', on: sqlText`x.request_id=r.id` }], where: sqlText`r.id=${order.request_id} OR x.selected_order_id=${order.id}`, lock: { of: 'r' } });
        if (linkedRequest) {
          const request = linkedRequest;
          if (!["AWAITING_PAYMENT", "PAID"].includes(request.status))
            fail(
              "Resolve the approved application before reversing its payment.",
              409,
            );
          if (request.status === "PAID")
            await this.change(
              db,
              actor,
              request,
              "AWAITING_PAYMENT",
              "Verified payment reversed",
              correlation,
              { payment: true },
            );
        }
        await tableRepository(db, 'payment_adjustments').insert({ payment_id: payment.id, kind: 'REVERSAL', reason, actor_id: actor.id });
        const [sum] = await tableRepository(db, 'payments').find({ as: 'p', select: [sqlText`COALESCE(sum(p.amount),0)::text AS paid`], where: [sqlText`payment_order_id=${order.id}`, sqlText`status='CONFIRMED'`, sqlText`NOT EXISTS(SELECT 1 FROM payment_adjustments a WHERE a.payment_id=p.id)`] });
        const status = cents(sum.paid) > 0n ? "PARTIALLY_PAID" : "UNPAID";
        await tableRepository(db, 'payment_orders').update({ id: order.id }, { status });
        await this.audit(
          db,
          actor,
          "payment.reversed",
          payment.id,
          { order_id: order.id, reason },
          correlation,
        );
        return { payment_id: payment.id, order_id: order.id, status };
      },
    );
  }
  async adjustAssessment(actor, id, data, key, correlation) {
    return this.idempotent(
      actor,
      `adjust-assessment:${uuid(id)}`,
      key,
      data,
      async (db) => {
        const request = await this.staff(
          db,
          actor,
          id,
          "assessments.adjust",
          true,
        );
        this.stale(request, data.version);
        if (request.status !== "AWAITING_PAYMENT")
          fail("Only an unpaid assessment may be replaced.", 409);
        const reason = text(data.reason || "");
        if (!reason)
          fail(
            "Enter the reason for applying the current authorized fee schedule.",
          );
        const [old] = await tableRepository(db, 'payment_orders').find({ select: '*', where: [{ request_id: id }, sqlText`status NOT IN ('CANCELLED','EXPIRED')`], lock: true });
        if (old && (await tableRepository(db, 'payment_attempts').find({ select: [sqlText`1`], where: { payment_order_id: old.id, status: 'PENDING' } })).length) fail('Resolve pending payment verification before replacing the assessment.',409);
        if (old && (await tableRepository(db, 'payment_gateway_checkouts').find({ select: [sqlText`1`], where: { payment_order_id: old.id, status: 'PENDING' } })).length) fail('Reconcile the online checkout before replacing the assessment.',409);
        if (
          !old ||
          (
            await tableRepository(db, 'payments').find({ select: [sqlText`1`], where: { payment_order_id: old.id } })
          ).length
        )
          fail(
            "Resolve recorded payments before replacing the assessment.",
            409,
          );
        const [service] = await tableRepository(db, 'services').find({ select: ['version'], where: { id: request.service_id } });
        const fees = await tableRepository(db, 'service_fees').find({ select: '*', where: { service_id: request.service_id, revision: service.version } });
        if (!fees.length) fail("No current authorized fees are configured.");
        const total = totalFees(fees);
        if (cents(total) <= 0n) fail("Configure a positive assessment.");
        await tableRepository(db, 'payment_orders').update({ id: old.id }, { status: 'CANCELLED' });
        const [order] = await tableRepository(db, 'payment_orders').insert({ order_number: sqlText`'PO-'||to_char(now() AT TIME ZONE 'Asia/Manila','YYYY')||'-'||lpad(nextval('eservice_order_reference')::text,6,'0')`, request_id: id, user_id: request.applicant_user_id, department_id: request.department_id, amount: total, assessed_by: actor.id }, { returning: '*' });
        for (const fee of fees)
          await tableRepository(db, 'payment_order_items').insert({ payment_order_id: order.id, fee_code: fee.code, description: fee.description, amount: fee.amount, source: fee.source, fee_type: fee.fee_type });
        await tableRepository(db, 'request_actions').insert({ request_id: id, actor_user_id: actor.id, action: "assessment.adjusted", metadata: JSON.stringify({
              previous_order: old.id,
              order_id: order.id,
              fee_revision: service.version,
              reason,
            }) });
        await tableRepository(db, 'service_requests').update({ id }, { version: sqlIncrement(1), updated_at: sqlNow });
        await this.audit(
          db,
          actor,
          "assessment.adjusted",
          order.id,
          {
            previous_order: old.id,
            previous_amount: old.amount,
            amount: total,
            fee_revision: service.version,
            reason,
          },
          correlation,
        );
        await this.notify(
          db,
          request,
          "Updated assessment issued",
          `${request.request_number}: payment order ${order.order_number}`,
          "payment.requires_attention",
        );
        return { order };
      },
    );
  }
}
Object.assign(EserviceEngine.prototype, businessBillingMethods);
