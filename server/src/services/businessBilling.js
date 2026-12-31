import { sqlNow, sqlNull, sqlText, tableRepository } from '../database/tableRepository.js';
import { fail, uuid, text, cents, decimal } from "./eserviceValidation.js";
import { PAYMENT_METHODS } from "../../../src/data/businessBillingWorkflow.js";

export const businessBillingMethods = {
  async businessBilling(actor, requestId) {
    const request = await this.owned(this.read.bind(this), actor, requestId);
    const [business] = await this.read(
      `SELECT b.*,u.name AS owner_name FROM request_business_billing x
      JOIN businesses b ON b.id=x.business_id JOIN portal_users u ON u.id=?
      WHERE x.request_id=? AND EXISTS(SELECT 1 FROM business_owners o WHERE o.business_id=b.id AND o.user_id=? AND o.effective_until IS NULL)`,
      [actor.id, requestId, actor.id],
    );
    if (!business)
      fail(
        "Business access is no longer available. Contact the municipal office.",
        403,
      );
    const orders = await this.read(
      `SELECT o.*,s.period,s.due_at,s.source_reference,
      GREATEST(o.amount-COALESCE((SELECT sum(p.amount) FROM payments p WHERE p.payment_order_id=o.id AND p.status='CONFIRMED' AND NOT EXISTS(SELECT 1 FROM payment_adjustments a WHERE a.payment_id=p.id)),0),0)::text AS balance
      FROM payment_orders o LEFT JOIN billing_statements s ON s.id=o.statement_id LEFT JOIN billing_accounts a ON a.id=s.account_id
      WHERE o.user_id=? AND o.department_id=? AND (o.request_id=? OR (a.business_id=? AND a.account_type='BUSINESS'))
      AND o.status NOT IN ('CANCELLED','EXPIRED') AND NOT EXISTS(SELECT 1 FROM request_business_billing other WHERE other.selected_order_id=o.id AND other.request_id<>?) ORDER BY o.created_at DESC`,
      [actor.id, request.department_id, requestId, business.id, requestId],
    );
    const [link] = await tableRepository(this, 'request_business_billing').find({ select: '*', where: { request_id: requestId } });
    const active = orders.find(
      (o) => o.id === link.selected_order_id || o.request_id === requestId,
    );
    return {
      business,
      orders,
      selected_order_id: active?.id || null,
      reviewed: Boolean(active && link.reviewed_order_id === active.id),
      payment_provider: request.settings_snapshot?.payment_provider || "",
      payment_methods: request.settings_snapshot?.payment_methods || [
        "TREASURY",
      ],
      payment_instructions:
        request.settings_snapshot?.payment_instructions ||
        "Present your assessment to the Municipal Treasurer. Submit the cashier reference after payment.",
    };
  },
  async selectBillingOrder(actor, requestId, data, key, correlation) {
    return this.idempotent(
      actor,
      `billing-select:${uuid(requestId)}`,
      key,
      data,
      async (db) => {
        const request = await this.owned(db, actor, requestId, true);
        this.stale(request, data.version);
        if (request.status !== "SUBMITTED")
          fail("Submit the transaction before selecting an assessment.", 409);
        const [link] = await tableRepository(db, 'request_business_billing').find({ select: '*', where: { request_id: requestId }, lock: true });
        if (!link || link.selected_order_id)
          fail(
            "This transaction already has an assessment or is not a billing transaction.",
            409,
          );
        if (
          !(
            await tableRepository(db, 'business_owners').find({ select: [sqlText`1`], where: { business_id: link.business_id, user_id: actor.id, effective_until: sqlNull } })
          ).length
        )
          fail("Business access required.", 403);
        const [order] = await db(
          `SELECT o.* FROM payment_orders o JOIN billing_statements s ON s.id=o.statement_id JOIN billing_accounts a ON a.id=s.account_id
        WHERE o.id=? AND o.user_id=? AND a.business_id=? AND a.account_type='BUSINESS' AND o.department_id=? FOR UPDATE OF o`,
          [
            uuid(data.order_id),
            actor.id,
            link.business_id,
            request.department_id,
          ],
        );
        if (
          !order ||
          !["UNPAID", "ISSUED", "PARTIALLY_PAID"].includes(order.status) ||
          (order.expires_at && new Date(order.expires_at) <= new Date())
        )
          fail("Choose an eligible unpaid assessment.", 409);
        if (
          (
            await tableRepository(db, 'payment_orders').find({ select: [sqlText`1`], where: [{ request_id: requestId }, sqlText`status NOT IN ('CANCELLED','EXPIRED')`] })
          ).length
        )
          fail("An assessment has already been prepared.", 409);
        await tableRepository(db, 'request_business_billing').update({ request_id: requestId }, { selected_order_id: order.id });
        return this.change(
          db,
          { ...actor, kind: "resident" },
          request,
          "AWAITING_PAYMENT",
          "Existing municipal assessment retrieved",
          correlation,
          { payment: true },
        );
      },
    );
  },
  async reviewBillingOrder(actor, requestId, data, key, correlation) {
    return this.idempotent(
      actor,
      `billing-review:${uuid(requestId)}`,
      key,
      data,
      async (db) => {
        const request = await this.owned(db, actor, requestId, true);
        if (request.status !== "AWAITING_PAYMENT" || data.confirmed !== true)
          fail("Confirm that you have reviewed the assessment.", 409);
        const [link] = await tableRepository(db, 'request_business_billing').find({ select: '*', where: { request_id: requestId } });
        if (!link) fail("Billing transaction not found.", 404);
        if (
          !(
            await tableRepository(db, 'business_owners').find({ select: [sqlText`1`], where: { business_id: link.business_id, user_id: actor.id, effective_until: sqlNull } })
          ).length
        )
          fail("Business access required.", 403);
        const [order] = await tableRepository(db, 'payment_orders').find({ select: '*', where: [{ id: uuid(data.order_id), user_id: actor.id }, sqlText`(request_id=${requestId} OR id=${link.selected_order_id})`, sqlText`status IN ('UNPAID','ISSUED','PARTIALLY_PAID')`] });
        if (!order)
          fail(
            "Assessment changed. Refresh and review the latest assessment.",
            409,
          );
        await tableRepository(db, 'request_business_billing').update({ request_id: requestId }, { reviewed_order_id: order.id, reviewed_at: sqlNow });
        await this.audit(
          db,
          actor,
          "assessment.reviewed",
          requestId,
          { order_id: order.id, amount: order.amount },
          correlation,
        );
        return { reviewed: true };
      },
    );
  },
  async submitPaymentAttempt(actor, orderId, data, key, correlation) {
    return this.idempotent(
      actor,
      `payment-submit:${uuid(orderId)}`,
      key,
      data,
      async (db) => {
        const [order] = await tableRepository(db, 'payment_orders').find({ select: '*', where: { id: orderId, user_id: actor.id }, lock: true });
        if (
          !order ||
          !["UNPAID", "ISSUED", "PARTIALLY_PAID"].includes(order.status) ||
          (order.expires_at && new Date(order.expires_at) <= new Date())
        )
          fail("This assessment is not available for payment.", 409);
        if (
          (
            await tableRepository(db, 'payment_gateway_checkouts').find({ select: [sqlText`1`], where: { payment_order_id: orderId, status: 'PENDING' } })
          ).length
        )
          fail(
            "An online payment is pending. Contact Treasury if it needs reconciliation.",
            409,
          );
        const [request] = await db(
          "SELECT r.*,x.reviewed_order_id,x.business_id FROM service_requests r JOIN request_business_billing x ON x.request_id=r.id WHERE r.id=? OR x.selected_order_id=?",
          [order.request_id, orderId],
        );
        if (
          !request ||
          request.applicant_user_id !== actor.id ||
          request.status !== "AWAITING_PAYMENT" ||
          request.reviewed_order_id !== orderId
        )
          fail(
            "Review the assessment in your business transaction before submitting payment.",
            409,
          );
        if (
          !(
            await tableRepository(db, 'business_owners').find({ select: [sqlText`1`], where: { business_id: request.business_id, user_id: actor.id, effective_until: sqlNull } })
          ).length
        )
          fail("Business access required.", 403);
        const methods = request.settings_snapshot?.payment_methods || [
          "TREASURY",
        ];
        if (
          !Object.hasOwn(PAYMENT_METHODS, data.method) ||
          !methods.includes(data.method)
        )
          fail("Choose an enabled payment method.");
        const reference = text(data.reference || "", 200);
        if (!reference)
          fail("Enter the bank, wallet or cashier transaction reference.");
        const amount = cents(data.amount);
        const [paid] = await db(
          "SELECT COALESCE(sum(p.amount),0)::text AS total FROM payments p WHERE p.payment_order_id=? AND p.status='CONFIRMED' AND NOT EXISTS(SELECT 1 FROM payment_adjustments a WHERE a.payment_id=p.id)",
          [orderId],
        );
        if (amount <= 0n || amount > cents(order.amount) - cents(paid.total))
          fail("Enter an amount within the outstanding balance.");
        if (
          request.settings_snapshot?.allow_partial_payment !== true &&
          amount !== cents(order.amount) - cents(paid.total)
        )
          fail(
            "This service requires payment of the full outstanding balance.",
          );
        const [attempt] = await tableRepository(db, 'payment_attempts').insert({ payment_order_id: orderId, user_id: actor.id, method: data.method, payer_reference: reference, amount: decimal(amount) }, { returning: '*' });
        await tableRepository(db, 'request_actions').insert({ request_id: request.id, actor_user_id: actor.id, action: 'payment.submitted', metadata: JSON.stringify({
              reference: attempt.reference,
              amount: attempt.amount,
            }) });
        await this.audit(
          db,
          actor,
          "payment.submitted",
          request.id,
          {
            reference: attempt.reference,
            previous_status: request.status,
            new_status: "PAYMENT_VERIFICATION",
          },
          correlation,
        );
        await this.notify(
          db,
          request,
          "Payment pending verification",
          `${attempt.reference} was received for Treasury verification.`,
        );
        return attempt;
      },
    );
  },
  async rejectPaymentAttempt(actor, orderId, data, key, correlation) {
    return this.idempotent(
      actor,
      `payment-reject:${uuid(orderId)}`,
      key,
      data,
      async (db) => {
        const [order] = await tableRepository(db, 'payment_orders').find({ select: '*', where: { id: orderId }, lock: true });
        if (!order) fail("Payment order not found.", 404);
        await this.authorize(actor, "payments.verify", order);
        if (
          !(
            await tableRepository(db, 'eservice_department_members').find({ select: [sqlText`1`], where: { user_id: actor.id, department_id: order.department_id } })
          ).length
        )
          fail("Department access required.", 403);
        const reason = text(data.reason || "", 1000);
        if (!reason)
          fail("Enter a reason so the resident can correct the payment.");
        const [attempt] = await tableRepository(db, 'payment_attempts').update({ id: uuid(data.attempt_id), payment_order_id: orderId, status: 'PENDING' }, { status: 'REJECTED', reason, resolved_by: actor.id, resolved_at: sqlNow }, { returning: '*' });
        if (!attempt) fail("Payment submission was already processed.", 409);
        await this.audit(
          db,
          actor,
          "payment.rejected",
          orderId,
          { reference: attempt.reference, reason },
          correlation,
        );
        return attempt;
      },
    );
  },
  async issueOfficialReceipt(actor, orderId, data, key, correlation) {
    return this.idempotent(
      actor,
      `receipt:${uuid(orderId)}`,
      key,
      data,
      async (db) => {
        const [order] = await tableRepository(db, 'payment_orders').find({ select: '*', where: { id: orderId }, lock: true });
        if (!order) fail("Payment order not found.", 404);
        await this.authorize(actor, "payments.verify", order);
        if (
          !(
            await tableRepository(db, 'eservice_department_members').find({ select: [sqlText`1`], where: { user_id: actor.id, department_id: order.department_id } })
          ).length
        )
          fail("Department access required.", 403);
        const [payment] = await db(
          "SELECT * FROM payments p WHERE p.id=? AND p.payment_order_id=? AND p.status='CONFIRMED' AND NOT EXISTS(SELECT 1 FROM payment_adjustments a WHERE a.payment_id=p.id)",
          [text(data.payment_id, 200), orderId],
        );
        if (!payment) fail("Choose a verified payment.", 409);
        if (
          (
            await tableRepository(db, 'payment_receipts').find({ select: [sqlText`1`], where: { payment_id: payment.id, kind: 'OFFICIAL' } })
          ).length
        )
          fail("An official receipt is already recorded.", 409);
        const number = text(data.official_number || "", 100);
        if (!number)
          fail("Enter the official receipt number issued by Treasury.");
        const [receipt] = await tableRepository(db, 'payment_receipts').insert({ payment_id: payment.id, kind: 'OFFICIAL', official_number: number }, { returning: '*' });
        await this.audit(
          db,
          actor,
          "receipt.issued",
          orderId,
          { official_number: number, payment_id: payment.id },
          correlation,
        );
        const [request] = await db(
          "SELECT r.* FROM service_requests r LEFT JOIN request_business_billing x ON x.request_id=r.id WHERE r.id=? OR x.selected_order_id=?",
          [order.request_id, orderId],
        );
        if (request) {
          await tableRepository(db, 'request_actions').insert({ request_id: request.id, actor_user_id: actor.id, action: 'receipt.issued', metadata: JSON.stringify({ official_number: number }) });
          await this.notify(
            db,
            request,
            "Official receipt issued",
            `Treasury recorded official receipt ${number}.`,
          );
        }
        return receipt;
      },
    );
  },
};
