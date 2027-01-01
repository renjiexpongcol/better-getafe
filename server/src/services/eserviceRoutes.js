import { sqlIncrement, sqlNow, sqlNull, sqlText, tableRepository } from '../database/tableRepository.js';
import express from "express";
import crypto from "node:crypto";
import { EserviceEngine } from "./eserviceEngine.js";
import { publicService } from './eservicePresentation.js';
import { appointmentAvailability } from "./appointmentScheduling.js";
import {
  fail,
  uuid,
  text,
  inspectDocument,
  cents,
  decimal,
} from "./eserviceValidation.js";
import { writeEserviceFile, readCitizenFile, deleteCitizenFile } from "./storage.js";
import { requireAccess } from "./authorizationService.js";
import { actionThrottle } from "./authSecurity.js";
import {
  createInAppNotification,
  queueOptionalNotification,
} from "./notificationService.js";
import { getPostgresRuntime } from "../repositories/postgresRuntime.js";
import { getCmsUserById, searchDepartmentStaff } from "../repositories/cmsUserRepository.js";
import { PaymentProviderRegistry } from "./eservicePaymentProviders.js";
import { getCmsPool } from "./database.js";
import { getMediaByStoragePath } from "../repositories/mediaRepository.js";
import { createDownloadUrl } from "./storage.js";

// The amount billed and the confirmed payments of one statement (billing_statements s).
const statementTotal = sqlText`COALESCE((SELECT sum(i.amount) FROM billing_statement_items i WHERE i.statement_id=s.id),0)`;
const statementPaid = sqlText`COALESCE((SELECT sum(payment.amount) FROM payment_orders o JOIN payments payment ON payment.payment_order_id=o.id WHERE o.statement_id=s.id AND payment.status='CONFIRMED' AND NOT EXISTS(SELECT 1 FROM payment_adjustments a WHERE a.payment_id=payment.id)),0)`;

async function auditAiServicePublication(poolProvider, req, service, fallbackId = null) {
  const generationId = String(req.body?.ai_generation_id || '')
  const serviceId = String(service?.id || fallbackId || '')
  if (!serviceId) return
  const published = Boolean(service?.published)
  const pool = await poolProvider()
  let rows = []
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(generationId)) {
    rows = await tableRepository(pool, 'ai_content_generations').update({ id: generationId, user_id: req.admin?.id }, { published_article_id: `service:${serviceId}`, reviewed_at: sqlText`COALESCE(reviewed_at,CURRENT_TIMESTAMP)`, publication_status: sqlText`CASE WHEN ${published} THEN 'published' ELSE 'pending_review' END`, published_at: sqlText`CASE WHEN ${published} THEN CURRENT_TIMESTAMP ELSE NULL END` }, { returning: ['id'] })
  } else if (published) {
    rows = await tableRepository(pool, 'ai_content_generations').update([{ published_article_id: `service:${serviceId}` }, sqlText`publication_status<>'published'`], { publication_status: 'published', reviewed_at: sqlText`COALESCE(reviewed_at,CURRENT_TIMESTAMP)`, published_at: sqlNow }, { returning: ['id'] })
  }
  if (published && rows.length) await tableRepository(pool, 'ai_audit_logs').insert({ id: crypto.randomUUID(), user_id: req.admin.id, action: 'ai.content.published', module_key: null, details: JSON.stringify({ source: 'municipal_service', serviceId, generationId: generationId || rows[0].id }), ip_address: req.ip || '' })
}

export function installEserviceRoutes(
  app,
  {
    resident,
    admin,
    permission,
    engine = new EserviceEngine(),
    scan = null,
    providers = new PaymentProviderRegistry(),
    files = {
    write: writeEserviceFile,
      read: readCitizenFile,
      remove: deleteCitizenFile,
    },
    throttleUpload = actionThrottle,
    cmsPool = getCmsPool,
    findStaff = getCmsUserById,
    searchStaff = searchDepartmentStaff,
  },
) {
  const handle = (work) => async (req, res) => {
    res.set("Cache-Control", "no-store, private");
    try {
      await work(req, res);
    } catch (error) {
      const status =
        error.code === "23505"
          ? 409
          : [400, 403, 404, 409, 422, 429].includes(error.status)
            ? error.status
            : 503;
      if (status === 503)
        console.error(
          JSON.stringify({
            event: "eservices.failure",
            request_id: req.requestId,
            code: error.code || "UNAVAILABLE",
            route: req.route?.path,
          }),
        );
      res.status(status).json({
        request_id: req.requestId,
        error:
          status === 503
            ? "This service is temporarily unavailable. Your saved information is preserved. Please try again."
            : error.code === "23505"
              ? "This record or transaction reference already exists."
              : error.message,
      });
    }
  };
  const key = (req) => req.get("Idempotency-Key");
  const actor = (req) => ({ ...req.resident, kind: "resident" });
  const validateProvider = data => { if(data.settings?.payment_provider) { const provider=providers.getOnline(data.settings.payment_provider); if(typeof provider.checkout!=='function') fail('This provider does not support online checkout.'); } return data; };
  app.get('/api/staff/eservices/billing-parties',admin,permission('billing.manage'),handle(async(req,res)=>{
    const q=text(req.query.q || '',100);
    if (q.length<2) return res.json({items:[]});
    const match=`%${q}%`;
    const items=await tableRepository(engine, 'portal_users').find({
      as: 'u', distinct: true, select: ['id', 'name', 'email', sqlText`b.id AS business_id`, sqlText`b.business_name`, sqlText`b.business_reference`],
      join: [{ left: 'business_owners', as: 'owner', on: sqlText`owner.user_id=u.id AND owner.effective_until IS NULL` }, { left: 'businesses', as: 'b', on: sqlText`b.id=owner.business_id` }],
      where: [
        sqlText`(u.name ILIKE ${match} OR u.email ILIKE ${match} OR b.business_name ILIKE ${match} OR b.business_reference ILIKE ${match})`,
        sqlText`(EXISTS(SELECT 1 FROM business_applications ba JOIN service_requests r ON r.id=ba.request_id JOIN eservice_department_members m ON m.department_id=r.department_id WHERE ba.business_id=b.id AND m.user_id=${req.admin.id}) OR EXISTS(SELECT 1 FROM billing_accounts a JOIN eservice_department_members m ON m.department_id=a.department_id WHERE a.user_id=u.id AND m.user_id=${req.admin.id}))`,
      ],
      order: sqlText`u.name,b.business_name`, take: 20,
    });
    res.json({items});
  }));
  app.get('/api/requests/:id/business-billing',resident,handle(async(req,res)=>res.json(await engine.businessBilling(actor(req),req.params.id))));
  app.post('/api/requests/:id/select-assessment',resident,handle(async(req,res)=>res.json(await engine.selectBillingOrder(actor(req),req.params.id,req.body,key(req),req.requestId))));
  app.post('/api/requests/:id/review-assessment',resident,handle(async(req,res)=>res.json(await engine.reviewBillingOrder(actor(req),req.params.id,req.body,key(req),req.requestId))));
  app.post('/api/payment-orders/:id/payment-submissions',resident,handle(async(req,res)=>res.status(201).json(await engine.submitPaymentAttempt(actor(req),req.params.id,req.body,key(req),req.requestId))));
  app.post('/api/staff/eservices/payment-orders/:id/reject-submission',admin,permission('payments.verify'),handle(async(req,res)=>res.json(await engine.rejectPaymentAttempt(req.admin,req.params.id,req.body,key(req),req.requestId))));
  app.post('/api/staff/eservices/payment-orders/:id/receipt',admin,permission('payments.verify'),handle(async(req,res)=>res.status(201).json(await engine.issueOfficialReceipt(req.admin,req.params.id,req.body,key(req),req.requestId))));
  app.post(
    "/api/eservices/payment-webhooks/:provider",
    handle(async (req, res) => {
      const event = await providers.verify(
        req.params.provider,
        req.rawBody,
        req.headers,
      );
      const verifier = await getCmsUserById(event.verifierUserId);
      if (!verifier) fail("Payment verifier is unavailable.", 503);
      const result = await engine.confirmPayment(
        verifier,
        event.orderId,
        { amount: String(event.amount), reference: event.reference },
        `callback-${crypto.createHash("sha256").update(event.reference).digest("hex")}`,
        req.requestId,
        event.provider,
      );
      res.json(result);
    }),
  );
  app.get(
    "/api/services",
    handle(async (req, res) => res.json({ items: (await engine.catalog()).map(publicService) })),
  );
  app.get(
    "/api/services/:slug",
    handle(async (req, res) => {
      const service = await engine.configuration(req.params.slug);
      if (service.hero_image) {
        const media = await getMediaByStoragePath(service.hero_image);
        if (media?.status === "active")
          service.hero_url = await createDownloadUrl(
            media.storage_path,
            media.storage_bucket,
            undefined,
            { publicImage: true },
          );
      }
      const [department] = service.department_id ? await tableRepository(engine, 'departments').find({ select: ['name'], where: { id: service.department_id } }) : [];
      res.json(publicService({ ...service, department_name: department?.name }));
    }),
  );
  app.post(
    "/api/requests",
    resident,
    handle(async (req, res) =>
      res
        .status(201)
        .json(
          await engine.createDraft(
            actor(req),
            req.body,
            key(req),
            req.requestId,
          ),
        ),
    ),
  );
  app.get(
    "/api/requests",
    resident,
    handle(async (req, res) =>
      res.json(await engine.list(actor(req), req.query)),
    ),
  );
  app.get(
    "/api/requests/:id",
    resident,
    handle(async (req, res) =>
      res.json(
        await engine.detail(actor(req), req.params.id, false, req.requestId),
      ),
    ),
  );
  app.get(
    "/api/requests/:id/appointment-availability",
    resident,
    handle(async (req, res) => {
      const request = await engine.detail(actor(req), req.params.id);
      if (!request.settings_snapshot?.appointment_required || request.status !== 'DRAFT')
        fail('Appointment booking is unavailable for this application.', 409);
      res.json(await appointmentAvailability(engine.read.bind(engine), request.service_id));
    }),
  );
  app.patch(
    "/api/requests/:id/draft",
    resident,
    handle(async (req, res) =>
      res.json(
        await engine.saveDraft(
          actor(req),
          req.params.id,
          req.body,
          req.requestId,
        ),
      ),
    ),
  );
  for (const operation of ["submit", "respond"])
    app.post(
      `/api/requests/:id/${operation}`,
      resident,
      handle(async (req, res) =>
        res.json(
          await engine.submit(
            actor(req),
            req.params.id,
            req.body,
            key(req),
            req.requestId,
            operation === "respond",
          ),
        ),
      ),
    );
  app.post(
    "/api/requests/:id/documents",
    resident,
    express.raw({
      type: ["application/pdf", "image/png", "image/jpeg"],
      limit: "10mb",
    }),
    handle(async (req, res) => {
      const throttle = await throttleUpload(
        "eservices-upload",
        req.resident.id,
        20,
        3600000,
      );
      if (!throttle.allowed) {
        res.set("Retry-After", String(throttle.retryAfter));
        fail("Too many uploads. Please try again later.", 429);
      }
      const mime = req.get("Content-Type")?.split(";")[0],
        checksum = inspectDocument(req.body, mime),
        storageKey = `eservices/${uuid(req.params.id)}/${crypto.randomUUID()}`;
      // Binary objects are private and never registered as public Media Library assets.
      let stored = false;
      try {
        const result = await engine.idempotent(
          actor(req),
          `upload:${req.params.id}`,
          key(req),
          {
            checksum,
            requirement: req.get("X-Requirement-Id"),
            replaces: req.get("X-Replaces-Id") || null,
          },
          async (db) => {
            const request = await engine.owned(
              db,
              actor(req),
              req.params.id,
              true,
            );
            engine.stale(request, req.get("X-Request-Version"));
            if (!["DRAFT", "NEEDS_INFORMATION"].includes(request.status))
              fail("Documents cannot be changed at this stage.", 409);
            const [requirement] = await tableRepository(db, 'service_requirements').find({ select: '*', where: { id: uuid(req.get("X-Requirement-Id")), service_id: request.service_id, revision: request.configuration_revision } });
            if (!requirement) fail("Requirement not found.", 404);
            const [current] = await tableRepository(db, 'request_documents').find({ as: 'd', select: [sqlText`d.*`], where: [sqlText`d.request_id=${request.id}`, sqlText`d.requirement_id=${requirement.id}`, sqlText`NOT EXISTS(SELECT 1 FROM request_documents n WHERE n.replaces_id=d.id)`], order: sqlText`d.uploaded_at DESC`, take: 1, lock: true });
            const replacement = req.get("X-Replaces-Id") || null;
            if ((current?.id || null) !== replacement)
              fail("Refresh before replacing this document.", 409);
            if (scan && !(await scan(req.body, mime)))
              fail("The document did not pass the security scan.");
            await files.write(storageKey, req.body, mime);
            stored = true;
            const filename =
              text(
                decodeURIComponent(req.get("X-Filename") || "document"),
                200,
              ).replace(/[^a-zA-Z0-9._ -]/g, "_") || "document";
            const [document] = await tableRepository(db, 'request_documents').insert({ request_id: request.id, requirement_id: requirement.id, storage_key: storageKey, original_filename: filename, mime_type: mime, size_bytes: req.body.length, checksum, uploaded_by: req.resident.id, replaces_id: replacement, scan_status: scan ? "CLEAN" : "UNSCANNED" }, { returning: ['id'] });
            await tableRepository(db, 'service_requests').update({ id: request.id }, { version: sqlIncrement(1), updated_at: sqlNow });
            await engine.audit(
              db,
              actor(req),
              "document.uploaded",
              document.id,
              { request_id: request.id, checksum },
              req.requestId,
            );
            return document;
          },
        );
        res.status(201).json(result);
      } catch (error) {
        if (stored) {
          try {
            const committed = await tableRepository(engine, 'request_documents').find({ select: [sqlText`1`], where: { storage_key: storageKey } });
            if (!committed.length) await files.remove(storageKey);
          } catch {
            console.error("Private upload cleanup requires reconciliation.");
          }
        }
        throw error;
      }
    }),
  );
  const download = (staff) =>
    handle(async (req, res) => {
      const result = await engine.transaction(async (db) => {
        const request = staff
          ? await engine.staff(db, req.admin, req.params.id, "documents.view")
          : await engine.owned(db, actor(req), req.params.id);
        const [document] = await tableRepository(db, 'request_documents').find({ select: '*', where: { request_id: request.id, id: uuid(req.params.documentId) } });
        if (!document) fail("Document not found.", 404);
        await engine.audit(
          db,
          staff ? req.admin : actor(req),
          "document.downloaded",
          document.id,
          {},
          req.requestId,
        );
        const bytes = await files.read(document.storage_key);
        return { document, bytes };
      });
      res
        .set({
          "Content-Type": result.document.mime_type,
          "Content-Disposition": `attachment; filename="${result.document.original_filename.replace(/["\r\n]/g, "_")}"`,
          "X-Content-Type-Options": "nosniff",
        })
        .send(result.bytes);
    });
  app.get("/api/requests/:id/documents/:documentId", resident, download(false));
  app.get(
    "/api/staff/eservices/requests/:id/documents/:documentId",
    admin,
    download(true),
  );
  app.get(
    "/api/staff/eservices/requests",
    admin,
    handle(async (req, res) =>
      res.json(await engine.list(req.admin, req.query, true)),
    ),
  );
  app.get(
    "/api/staff/eservices/requests/:id",
    admin,
    handle(async (req, res) =>
      res.json(
        await engine.detail(req.admin, req.params.id, true, req.requestId),
      ),
    ),
  );
  for (const [path, operation] of Object.entries({
    assign: "assign",
    status: "status",
    "request-information": "information",
    notes: "note",
    documents: "document",
    assessment: "assessment",
    approve: "approve",
  }))
    app.post(
      `/api/staff/eservices/requests/:id/${path}`,
      admin,
      handle(async (req, res) =>
        res.json(
          await engine.process(
            req.admin,
            req.params.id,
            operation,
            req.body,
            key(req),
            req.requestId,
          ),
        ),
      ),
    );
  app.post('/api/businesses', resident, handle(async (req, res) => res.status(201).json(await engine.saveProfileBusiness(actor(req), null, req.body, key(req), req.requestId))));
  app.put('/api/businesses/:id', resident, handle(async (req, res) => res.json(await engine.saveProfileBusiness(actor(req), req.params.id, req.body, key(req), req.requestId))));
  app.get(
    "/api/businesses",
    resident,
    handle(async (req, res) =>
      res.json({
        items: await tableRepository(engine, 'businesses').find({ as: 'b', select: [sqlText`b.*`, sqlText`(b.status='UNVERIFIED' AND NOT EXISTS(SELECT 1 FROM service_requests r WHERE r.status NOT IN ('DRAFT','CANCELLED','REJECTED') AND (EXISTS(SELECT 1 FROM request_business_billing x WHERE x.request_id=r.id AND x.business_id=b.id) OR EXISTS(SELECT 1 FROM business_applications a WHERE a.request_id=r.id AND a.business_id=b.id)))) AS profile_editable`, sqlText`u.name AS owner_name`, sqlText`COALESCE((SELECT string_agg(a.account_number,', ') FROM billing_accounts a WHERE a.business_id=b.id AND a.user_id=o.user_id),'') AS account_numbers`], join: [{ inner: 'business_owners', as: 'o', on: sqlText`o.business_id=b.id` }, { inner: 'portal_users', as: 'u', on: sqlText`u.id=o.user_id` }], where: [sqlText`o.user_id=${req.resident.id}`, sqlText`o.effective_until IS NULL`] }),
      }),
    ),
  );
  app.post(
    "/api/staff/eservices/requests/:id/adjust-assessment",
    admin,
    handle(async (req, res) =>
      res.json(
        await engine.adjustAssessment(
          req.admin,
          req.params.id,
          req.body,
          key(req),
          req.requestId,
        ),
      ),
    ),
  );
  app.get(
    "/api/billing/accounts",
    resident,
    handle(async (req, res) =>
      res.json({
        items: await tableRepository(engine, 'billing_accounts').find({ select: '*', where: { user_id: req.resident.id }, order: { account_type: 'ASC', account_number: 'ASC' } }),
      }),
    ),
  );
  app.get(
    "/api/billing/accounts/:id/statements",
    resident,
    handle(async (req, res) => {
      if (
        !(
          await tableRepository(engine, 'billing_accounts').find({ select: [sqlText`1`], where: { id: uuid(req.params.id), user_id: req.resident.id } })
        ).length
      )
        fail("Account not found.", 404);
      res.json({
        items: await tableRepository(engine, 'billing_statements').find({
          as: 's', select: ['*', sqlText`${statementTotal}::text AS total`, sqlText`GREATEST(${statementTotal}-${statementPaid},0)::text AS balance`],
          where: { account_id: req.params.id }, order: { created_at: 'DESC' }, take: 100,
        }),
        orders: await tableRepository(engine, 'payment_orders').find({ as: 'o', select: [sqlText`o.*`], join: [{ inner: 'billing_statements', as: 's', on: sqlText`s.id=o.statement_id` }], where: sqlText`s.account_id=${req.params.id}`, order: sqlText`o.created_at DESC`, take: 100 }),
      });
    }),
  );
  app.get(
    "/api/payment-orders",
    resident,
    handle(async (req, res) =>
      res.json({
        items: await tableRepository(engine, 'payment_orders').find({ as: 'o', select: [sqlText`o.*`, sqlText`COALESCE(a.account_type,CASE WHEN EXISTS(SELECT 1 FROM business_applications b WHERE b.request_id=o.request_id) THEN 'BUSINESS' ELSE 'OTHER' END) AS account_type`], join: [{ left: 'billing_statements', as: 'statement', on: sqlText`statement.id=o.statement_id` }, { left: 'billing_accounts', as: 'a', on: sqlText`a.id=statement.account_id` }], where: sqlText`o.user_id=${req.resident.id}`, order: sqlText`o.created_at DESC`, take: 100 }),
      }),
    ),
  );
  app.get(
    "/api/payment-orders/:id",
    resident,
    handle(async (req, res) =>
      res.json(await engine.order(actor(req), req.params.id)),
    ),
  );
  app.post(
    "/api/payment-orders/:id/checkout",
    resident,
    handle(async (req, res) => {
      const owner=actor(req),orderId=uuid(req.params.id);
      const intent=await engine.idempotent(owner,`checkout:${orderId}`,key(req),{},async db=>{
        const [order]=await tableRepository(db, 'payment_orders').find({ select: '*', where: { id: orderId, user_id: owner.id }, lock: true });
        if(!order || !['UNPAID','ISSUED','PARTIALLY_PAID'].includes(order.status) || (order.expires_at && new Date(order.expires_at)<=new Date())) fail('Assessment unavailable for payment.',409);
        const [request]=await tableRepository(db, 'service_requests').find({ as: 'r', select: [sqlText`r.*`, sqlText`x.reviewed_order_id`, sqlText`x.business_id`], join: [{ inner: 'request_business_billing', as: 'x', on: sqlText`x.request_id=r.id` }], where: sqlText`r.id=${order.request_id} OR x.selected_order_id=${orderId}` });
        if(!request || request.status!=='AWAITING_PAYMENT' || request.reviewed_order_id!==orderId) fail('Review the current assessment before payment.',409);
        if (!(await tableRepository(db, 'business_owners').find({ select: [sqlText`1`], where: { business_id: request.business_id, user_id: owner.id, effective_until: sqlNull } })).length) fail('Business access required.',403);
        const provider=providers.getOnline(request.settings_snapshot?.payment_provider);
        if(typeof provider.checkout!=='function') fail('Online payment is currently unavailable.',409);
        if((await tableRepository(db, 'payment_attempts').find({ select: [sqlText`1`], where: { payment_order_id: orderId, status: 'PENDING' } })).length) fail('A manual payment is already awaiting verification.',409);
        const [existing]=await tableRepository(db, 'payment_gateway_checkouts').find({ select: '*', where: { payment_order_id: orderId, status: 'PENDING' } });
        if(existing) return existing;
        const [paid]=await tableRepository(db, 'payments').find({ as: 'p', select: [sqlText`COALESCE(sum(p.amount),0)::text AS total`], where: [sqlText`p.payment_order_id=${orderId}`, sqlText`p.status='CONFIRMED'`, sqlText`NOT EXISTS(SELECT 1 FROM payment_adjustments a WHERE a.payment_id=p.id)`] });
        const [checkout]=await tableRepository(db, 'payment_gateway_checkouts').insert({ payment_order_id: orderId, user_id: owner.id, provider: provider.id, amount: decimal(cents(order.amount)-cents(paid.total)) }, { returning: '*' });
        await engine.audit(db,owner,'payment.checkout.requested',request.id,{checkout_id:checkout.id,amount:checkout.amount},req.requestId);
        return checkout;
      });
      const [current]=await tableRepository(engine, 'payment_gateway_checkouts').find({ select: '*', where: { id: intent.id } });
      if(current.status!=='PENDING') return res.json({status:current.status});
      if(current.checkout_url) return res.json({url:current.checkout_url,status:'PENDING'});
      const provider=providers.getOnline(current.provider);
      // Adapter contract: retrying this key must return the same provider checkout.
      const result=await provider.checkout({orderId,amount:current.amount,currency:'PHP',idempotencyKey:current.id});
      let url; try {url=new URL(result?.url);} catch {fail('The payment provider did not return a checkout address.',503);}
      if(url.protocol!=='https:' || url.username || url.password || !provider.checkoutHosts?.includes(url.hostname)) fail('The payment provider returned an untrusted checkout address.',503);
      await engine.transaction(async db=>{await tableRepository(db, 'payment_gateway_checkouts').update({ id: current.id, checkout_url: sqlNull }, { checkout_url: url.href, provider_reference: text(result.reference,200) });});
      res.json({url:url.href,status:'PENDING'});
    }),
  );
  app.get(
    "/api/staff/eservices/payment-orders/:id",
    admin,
    handle(async (req, res) =>
      res.json(await engine.order(req.admin, req.params.id, true)),
    ),
  );
  app.post(
    "/api/staff/eservices/payment-orders/:id/confirm",
    admin,
    handle(async (req, res) =>
      res.json(
        await engine.confirmPayment(
          req.admin,
          req.params.id,
          req.body,
          key(req),
          req.requestId,
        ),
      ),
    ),
  );
  app.post(
    "/api/staff/eservices/payments/:id/reverse",
    admin,
    handle(async (req, res) =>
      res.json(
        await engine.reversePayment(
          req.admin,
          req.params.id,
          req.body,
          key(req),
          req.requestId,
        ),
      ),
    ),
  );
  app.get(
    "/api/staff/eservices/options",
    admin,
    permission("requests.department.view"),
    handle(async (req, res) => {
      const members = ['admin', 'super_admin'].includes(req.admin.role)
        ? await tableRepository(engine, 'users').find({ as: 'u', select: [sqlText`u.id AS user_id`, sqlText`d.id AS department_id`], join: [{ inner: 'employee_profiles', as: 'p', on: sqlText`p.user_id=u.id` }, { inner: 'departments', as: 'd', on: sqlText`TRUE` }], where: [sqlText`u.role IN ('staff','it_support','content_manager','admin','super_admin')`, sqlText`lower(p.employment_status)='active'`, sqlText`d.published=TRUE`] })
        : await tableRepository(engine, 'eservice_department_members').find({ select: ['user_id', 'department_id'], where: sqlText`department_id IN(SELECT department_id FROM eservice_department_members WHERE user_id=${req.admin.id})` });
      const identities = await engine.staffIdentities(members.map(member => member.user_id));
      res.json({
        departments: ['admin', 'super_admin'].includes(req.admin.role) ? await tableRepository(engine, 'departments').find({ select: ['id', 'name'], where: { published: true }, order: { name: 'ASC' } }) : await tableRepository(engine, 'departments').find({ as: 'd', select: [sqlText`d.id`, sqlText`d.name`], join: [{ inner: 'eservice_department_members', as: 'm', on: sqlText`m.department_id=d.id` }], where: sqlText`m.user_id=${req.admin.id}` }),
        services: ['admin', 'super_admin'].includes(req.admin.role) ? await tableRepository(engine, 'services').find({ select: ['id', 'name'], where: { published: true }, order: { name: 'ASC' } }) : await tableRepository(engine, 'services').find({ select: ['id', 'name'], where: sqlText`department_id IN(SELECT department_id FROM eservice_department_members WHERE user_id=${req.admin.id})` }),
        members: members.map(member => ({ ...member,staff_label:identities.get(member.user_id) || 'Staff member' })),
      });
    }),
  );
  app.get(
    "/api/staff/eservices/report",
    admin,
    permission("reports.view"),
    handle(async (req, res) =>
      res.json({
        items: await tableRepository(engine, 'service_requests').find({ as: 'r', select: [sqlText`r.department_id`, sqlText`r.status`, sqlText`count(*)::integer AS count`], where: sqlText`EXISTS(SELECT 1 FROM eservice_department_members m WHERE m.user_id=${req.admin.id} AND m.department_id=r.department_id)`, group: sqlText`r.department_id,r.status` }),
        outbox: await tableRepository(engine, 'eservice_notification_outbox').find({ as: 'o', select: [sqlText`count(*)::integer AS pending`], join: [{ inner: 'service_requests', as: 'r', on: sqlText`r.id=o.request_id` }], where: [sqlText`delivered_at IS NULL`, sqlText`EXISTS(SELECT 1 FROM eservice_department_members m WHERE m.user_id=${req.admin.id} AND m.department_id=r.department_id)`] }),
      }),
    ),
  );
  app.get(
    "/api/admin/services",
    admin,
    permission("services.catalog.view"),
    handle(async (req, res) => res.json(await engine.catalogPage(req.query))),
  );
  app.get(
    "/api/admin/services/options",
    admin,
    permission("services.catalog.view"),
    handle(async (req, res) =>
      res.json({
        payment_providers:[...providers.providers.values()].filter(p=>p.online && typeof p.checkout==='function' && typeof p.verifyWebhook==='function').map(p=>({id:p.id,name:p.name || p.id})),
        departments: (
          await tableRepository(await getCmsPool(), 'departments').find({ select: ['id', 'name', 'published'], order: { name: 'ASC' } })
        ),
        categories: await tableRepository(engine, 'service_categories').find({ select: '*', order: { name: 'ASC' } }),
      }),
    ),
  );
  app.get(
    "/api/admin/services/:id",
    admin,
    permission("services.catalog.view"),
    handle(async (req, res) =>
      res.json(await engine.configuration(uuid(req.params.id), true)),
    ),
  );
  app.post(
    "/api/admin/services",
    admin,
    handle(async (req, res) => {
      const saved = await engine.saveService(req.admin, validateProvider(req.body), null, req.requestId)
      await auditAiServicePublication(cmsPool, req, saved)
      res.status(201).json(saved)
    }),
  );
  app.put(
    "/api/admin/services/:id",
    admin,
    handle(async (req, res) => {
      const id = uuid(req.params.id)
      const saved = await engine.saveService(req.admin, validateProvider(req.body), id, req.requestId)
      await auditAiServicePublication(cmsPool, req, saved, id)
      res.json(saved)
    }),
  );
  app.get(
    "/api/admin/service-categories",
    admin,
    permission("services.catalog.view"),
    handle(async (req, res) =>
      res.json({
        items: await tableRepository(engine, 'service_categories').find({ select: '*', order: { name: 'ASC' } }),
      }),
    ),
  );
  app.post(
    "/api/admin/service-categories",
    admin,
    permission("services.catalog.manage"),
    handle(async (req, res) =>
      res.json(
        await engine.transaction(async (db) => {
          const slug = text(req.body.slug, 120);
          if (!text(req.body.name, 200)) fail("Enter a category name.");
          if (!/^[a-z0-9-]+$/.test(slug)) fail("Enter a valid category slug.");
          const [category] = await tableRepository(db, 'service_categories').insert({ name: text(req.body.name, 200), slug }, { returning: '*' });
          await engine.audit(
            db,
            req.admin,
            "category.created",
            category.id,
            {},
            req.requestId,
          );
          return category;
        }),
      ),
    ),
  );
  app.get(
    "/api/admin/eservices/staff-search",
    admin,
    permission("eservices.admin"),
    handle(async (req, res) => {
      const q = text(req.query.q || "", 100);
      const limit = Number(req.query.limit || 10), page = Number(req.query.page || 1);
      if (!Number.isInteger(limit) || limit < 1 || limit > 20 || !Number.isInteger(page) || page < 1 || page > 100) fail("Invalid search pagination.", 400);
      res.json(q ? { ...await searchStaff(q, limit, (page - 1) * limit), page } : { items: [], has_more: false, page });
    }),
  );
  app.get(
    "/api/admin/eservices/department-members",
    admin,
    permission("eservices.admin"),
    handle(async (req, res) => {
      const userId = text(req.query.user_id, 200);
      if (!userId) fail("Choose a staff member.", 400);
      res.json({
        items: await tableRepository(engine, 'eservice_department_members').find({ as: 'm', select: [sqlText`m.user_id`, sqlText`m.department_id`, sqlText`d.name AS department_name`], join: [{ inner: 'departments', as: 'd', on: sqlText`d.id=m.department_id` }], where: sqlText`m.user_id=${userId}`, order: sqlText`d.name` }),
      });
    }),
  );
  app.get(
    "/api/admin/eservices/audit",
    admin,
    permission("eservices.admin"),
    permission("audit.view"),
    handle(async (req, res) => {
      const page = Number(req.query.page ?? 1);
      if (!Number.isInteger(page) || page < 1 || page > 100000) fail("Invalid audit page.", 400);
      const rows = await tableRepository(engine, 'audit_logs').find({ select: ['id', 'user_id', 'action', 'setting_key', 'correlation_id', 'created_at'], where: { category: 'eservices' }, order: { created_at: 'DESC', id: 'DESC' }, take: 51, skip: (page - 1) * 50 });
      const items = rows.slice(0, 50);
      const identities = await engine.staffIdentities(items.flatMap(item => [item.user_id,item.setting_key]));
      res.json({ items: items.map(item => ({
        id: item.id, action: item.action, created_at: item.created_at, correlation_id: item.correlation_id,
        staff_label: identities.get(item.user_id) || (item.user_id ? 'Account unavailable' : 'System'),
        record_label: identities.get(item.setting_key) || item.setting_key,
      })), page, has_more: rows.length > 50 });
    }),
  );
  app.post(
    "/api/admin/eservices/department-members",
    admin,
    permission("eservices.admin"),
    handle(async (req, res) => {
      const staff = await findStaff(text(req.body.user_id, 200));
      if (
        !staff ||
        !["staff", "admin", "super_admin", "it_support"].includes(staff.role)
      )
        fail("Choose an active municipal staff account.");
      res.json(
        await engine.transaction(async (db) => {
          const departmentId = text(req.body.department_id, 200);
          if (!departmentId) fail("Choose a municipal office.", 400);
          const departments = await tableRepository(await cmsPool(), 'departments').find({ select: ['id'], where: { id: departmentId, published: true } });
          if (!departments.length) fail("Choose an active municipal office.");
          await engine.syncDepartment(db, departmentId);
          const added = await tableRepository(db, 'eservice_department_members').insert({ user_id: staff.id, department_id: departmentId }, { conflict: ['user_id', 'department_id'], returning: ['user_id'] });
          if (!added.length) return { ok: true };
          await engine.audit(
            db,
            req.admin,
            "department.access.granted",
            staff.id,
            { department_id: req.body.department_id },
            req.requestId,
          );
          return { ok: true };
        }),
      );
    }),
  );
  app.post(
    "/api/admin/eservices/department-members/revoke",
    admin,
    permission("eservices.admin"),
    handle(async (req, res) =>
      res.json(
        await engine.transaction(async (db) => {
          const removed = await tableRepository(db, 'eservice_department_members').delete({ user_id: text(req.body.user_id, 200), department_id: text(req.body.department_id, 200) }, { returning: ['user_id'] });
          if (!removed.length) fail("This access has already been removed.", 404);
          await engine.audit(
            db,
            req.admin,
            "department.access.revoked",
            req.body.user_id,
            { department_id: req.body.department_id },
            req.requestId,
          );
          return { ok: true };
        }),
      ),
    ),
  );
  // Import only authorized source records; the source reference prevents duplicates.
  app.post(
    "/api/staff/eservices/billing",
    admin,
    permission("billing.manage"),
    handle(async (req, res) =>
      res.json(
        await engine.idempotent(
          req.admin,
          "billing-import",
          key(req),
          req.body,
          async (db) => {
            const data = req.body;
            await requireAccess(req.admin, "billing.manage", {
              department_id: data.department_id,
            });
            if (
              !(
                await tableRepository(db, 'eservice_department_members').find({ select: [sqlText`1`], where: { user_id: req.admin.id, department_id: data.department_id } })
              ).length
            )
              fail("Department access required.", 403);
            if (
              !["BUSINESS", "REAL_PROPERTY", "WATER", "OTHER"].includes(
                data.account_type,
              )
            )
              fail("Choose a billing account type.");
            if (
              !Array.isArray(data.items) ||
              !data.items.length ||
              data.items.length > 100
            )
              fail("Enter statement items.");
            const total = decimal(
              data.items.reduce((sum, item) => sum + cents(item.amount), 0n),
            );
            if (cents(total) === 0n)
              fail("An imported payment order must have a positive amount.");
            if (
              !text(data.source_reference || "", 200) ||
              !text(data.account_number || "", 100) ||
              !text(data.period || "", 100)
            )
              fail(
                "Enter the account, billing period and authorized source reference.",
              );
            if (data.account_type === "BUSINESS") {
              if (
                !data.business_id ||
                !(
                  await tableRepository(db, 'business_owners').find({ select: [sqlText`1`], where: { business_id: uuid(data.business_id), user_id: data.user_id, effective_until: sqlNull } })
                ).length
              )
                fail(
                  "Business account ownership must match an existing owner.",
                );
            }
            const source = text(data.source, 500);
            if (!source) fail("Enter the authorized municipal data source.");
            const [account] = await tableRepository(db, 'billing_accounts').insert({ account_type: data.account_type, account_number: text(data.account_number, 100), property_identifier: data.property_identifier || null, business_id: data.business_id || null, user_id: text(data.user_id, 200), source, department_id: data.department_id }, { conflict: ['account_type', 'account_number'], overwrite: ['account_number'], returning: '*' });
            if (
              account.user_id !== data.user_id ||
              account.department_id !== data.department_id
            )
              fail("Account ownership does not match.", 409);
            const [statement] = await tableRepository(db, 'billing_statements').insert({ account_id: account.id, period: text(data.period, 100), due_at: data.due_at || null, source_reference: text(data.source_reference, 200) }, { returning: '*' });
            for (const item of data.items)
              await tableRepository(db, 'billing_statement_items').insert({ statement_id: statement.id, description: text(item.description, 500), amount: String(item.amount) });
            const [order] = await tableRepository(db, 'payment_orders').insert({ order_number: sqlText`'PO-'||to_char(now() AT TIME ZONE 'Asia/Manila','YYYY')||'-'||lpad(nextval('eservice_order_reference')::text,6,'0')`, statement_id: statement.id, user_id: account.user_id, department_id: account.department_id, amount: total, assessed_by: req.admin.id }, { returning: '*' });
            for (const [index, item] of data.items.entries())
              await tableRepository(db, 'payment_order_items').insert({ payment_order_id: order.id, fee_code: `SOURCE-${index}`, description: item.description, amount: String(item.amount), source });
            await engine.audit(
              db,
              req.admin,
              "billing.imported",
              statement.id,
              { source, order_id: order.id },
              req.requestId,
            );
            return { account, statement, order };
          },
        ),
      ),
    ),
  );
  return engine;
}

// PostgreSQL outbox preserves events through Redis outages. Existing notification
// preferences and Redis email jobs handle delivery; retries never block requests.
export async function drainEserviceOutbox(engine = new EserviceEngine(), {
  limit = 20, budgetMs = 15000, notify = createInAppNotification, queue = queueOptionalNotification,
  runtime = () => getPostgresRuntime('portal'),
  allowed = async () => (await import('../database/workerRecovery.js')).recoveryJobsAllowed(),
} = {}) {
  if (!await allowed()) return 0;
  const deadline = Date.now() + Math.min(30000, Math.max(1000, budgetMs));
  let processed = 0;
  while (processed < Math.min(20, limit) && Date.now() < deadline) {
    // Commit the lease before calling repositories or external queues. Holding
    // the only Fluid DB connection here deadlocks nested notification reads.
    const [event] = await tableRepository(engine, 'eservice_notification_outbox').update(sqlText`id=(SELECT id FROM eservice_notification_outbox WHERE delivered_at IS NULL AND available_at<=now() ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED)`, { available_at: sqlText`now()+interval '2 minutes'`, attempts: sqlIncrement(1) }, { returning: '*' });
    if (!event) break;
    try {
      const notificationDb = await runtime();
      await notify({ db: notificationDb, userId: event.user_id, title: event.title, message: event.message,
        type: event.event_type, eventKey: `eservices:${event.id}` });
      const delivery = await queue({ userId: event.user_id, type: event.event_type,
        data: { title: event.title, message: event.message, applicationId: event.request_id },
        eventId: `eservices:${event.id}`, retryFailed: true });
      if (delivery.status === 'failed') fail('Notification delivery requires retry.', 503);
      await tableRepository(engine, 'eservice_notification_outbox').update({ id: event.id, attempts: event.attempts }, { delivered_at: sqlNow });
    } catch {
      await tableRepository(engine, 'eservice_notification_outbox').update({ id: event.id, attempts: event.attempts }, { available_at: sqlText`now()+(LEAST(3600,30*power(2,LEAST(attempts,7)))::text||' seconds')::interval` });
      console.error(JSON.stringify({ event: 'eservices.notification.retry', correlation_id: event.id, attempts: event.attempts }));
    }
    processed++;
  }
  return processed;
}
