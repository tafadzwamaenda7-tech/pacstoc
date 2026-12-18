import db from "../db/database.js";
import { getDemandForecast } from "./forecasting.js";
import { toISODate, addDays, round2 } from "../utils/date.js";

function makeRef(prefix) {
  const d = toISODate().replace(/-/g, "");
  const r = Math.floor(1000 + Math.random() * 9000);
  return `${prefix}-${d}-${r}`;
}

/**
 * Redistribution engine.
 * For each location-item line at risk (or with concrete pipeline shortage),
 * determine net shortage, find surplus at other locations (after protecting their own needs),
 * recommend transfers, and recommend procurement for any remainder.
 */
export function getRedistributionPlan({ months = 3, locationId = null, itemId = null } = {}) {
  // Fetch network-wide view for the selected item(s) so donor surplus is visible.
  const { items: forecastLines, summary: forecastSummary } = getDemandForecast({ months, locationId: null, itemId });

  // Group by item
  const byItem = new Map();
  for (const line of forecastLines) {
    if (!byItem.has(line.itemId)) byItem.set(line.itemId, []);
    byItem.get(line.itemId).push(line);
  }

  const recommendations = [];
  const transferRecommendations = [];
  const procurementRecommendations = [];

  for (const [itemId, lines] of byItem.entries()) {
    // Compute need and surplus for each location
    const enriched = lines.map(l => {
      // Requirement over next 30 days: max(forecast30, pipeline30) gives a conservative figure
      const required30 = Math.max(l.forecast30Days, l.pipelineDemand30);
      // Must retain: safety stock + reserved + min buffer for own demand over transfer lead time
      const leadTimeDemand = Math.ceil((l.forecast30Days / 30) * Math.max(l.transferLeadDays || 2, 1));
      const mustRetain = Math.max(l.safetyStock, l.minStock) + l.quantityReserved + leadTimeDemand;
      const available = l.quantityOnHand; // physical
      const freeForTransfer = Math.max(0, available - mustRetain);
      // Shortage: how much needed to cover required30 and restore to safety stock
      const targetLevel = Math.max(required30, l.reorderPoint) + l.safetyStock;
      const netPosition = available - l.quantityReserved + l.quantityIncoming;
      const shortage = Math.max(0, targetLevel - netPosition);
      // Also flag pipeline-driven shortage explicitly
      const pipelineShortage = Math.max(0, l.pipelineDemand30 - (available - l.quantityReserved + l.quantityIncoming));

      return {
        ...l,
        required30,
        mustRetain,
        freeForTransfer,
        shortage,
        pipelineShortage,
        netPosition,
        targetLevel
      };
    });

    const needy = enriched
      .filter(l => l.shortage > 0 || l.pipelineShortage > 0 || l.risk === "stockout" || l.risk === "low")
      .sort((a, b) => {
        // Prioritize: critical items, stockout, then biggest pipeline shortage
        const crit = (b.isCritical ? 1 : 0) - (a.isCritical ? 1 : 0);
        if (crit !== 0) return crit;
        const riskOrder = { stockout: 0, low: 1, watch: 2, ok: 3 };
        const rr = (riskOrder[a.risk] - riskOrder[b.risk]);
        if (rr !== 0) return rr;
        return b.pipelineShortage - a.pipelineShortage;
      });

    const donors = enriched
      .filter(l => l.freeForTransfer > 0 && l.risk === "ok")
      .sort((a, b) => b.freeForTransfer - a.freeForTransfer);

    for (const need of needy) {
      if (locationId && need.locationId !== Number(locationId)) continue;
      let remaining = Math.max(need.shortage, need.pipelineShortage);
      if (remaining <= 0) continue;

      const actions = [];
      // Try redistribution first
      for (const donor of donors) {
        if (remaining <= 0) break;
        if (donor.locationId === need.locationId) continue;
        if (donor.freeForTransfer <= 0) continue;

        // Don't drain donor below its own cover
        const donorMax = donor.freeForTransfer;
        const qty = Math.min(remaining, donorMax);
        if (qty <= 0) continue;

        // Estimate transfer time/cost
        const transferCost = round2(qty * (donor.transferLeadDays ? 1.0 : 1.0));
        // Use destination's inbound cost model approximation from location transfer_cost_per_unit
        const destLoc = db.prepare("SELECT transfer_cost_per_unit, lead_time_days FROM locations WHERE id = ?").get(need.locationId);
        const srcLoc = db.prepare("SELECT transfer_cost_per_unit, lead_time_days FROM locations WHERE id = ?").get(donor.locationId);
        const perUnit = Math.max(srcLoc.transfer_cost_per_unit, destLoc.transfer_cost_per_unit);
        const estCost = round2(qty * perUnit);
        const estDays = Math.max(srcLoc.lead_time_days, destLoc.lead_time_days);

        donor.freeForTransfer -= qty;
        remaining -= qty;

        const transfer = {
          transferNumber: makeRef("TRF"),
          itemId: need.itemId,
          sku: need.sku,
          itemName: need.itemName,
          brand: need.brand,
          fromLocationId: donor.locationId,
          fromLocationCode: donor.locationCode,
          fromLocationName: donor.locationName,
          toLocationId: need.locationId,
          toLocationCode: need.locationCode,
          toLocationName: need.locationName,
          quantity: qty,
          reason: need.pipelineShortage > 0
            ? `Pipeline demand cover: ${need.pipelineDemand30} units needed in next 30 days`
            : `Projected shortage: ${need.shortage} units below target stock level`,
          estimatedTransferCost: estCost,
          estimatedLeadDays: estDays,
          donorAvailableBefore: donor.quantityOnHand,
          donorAvailableAfter: donor.quantityOnHand - (donor.quantityOnHand - donor.freeForTransfer - qty) , // approximate
          recipientOnHand: need.quantityOnHand,
          recipientRequired30: need.required30,
          action: "transfer"
        };
        // Fix donorAvailableAfter to be clearer
        transfer.donorAvailableAfter = donor.quantityOnHand - qty - (donor.quantityReserved || 0);
        actions.push(transfer);
        transferRecommendations.push(transfer);
      }

      // If still short, recommend procurement
      let procurement = null;
      if (remaining > 0) {
        const item = db.prepare(`
          SELECT i.*, s.name as supplier_name, s.lead_time_days as supplier_lead_days, s.reliability_score
          FROM items i LEFT JOIN suppliers s ON s.id = i.supplier_id
          WHERE i.id = ?
        `).get(need.itemId);

        const supplierLead = item?.supplier_lead_days || 7;
        const qtyToOrder = Math.max(remaining, item?.reorder_point || remaining);
        // Round up to a sensible pack size
        const roundedQty = Math.ceil(qtyToOrder / 5) * 5;
        const estCost = round2(roundedQty * (item?.unit_cost || 0));
        const expectedDate = addDays(toISODate(), supplierLead);

        procurement = {
          poNumber: makeRef("PO"),
          itemId: need.itemId,
          sku: need.sku,
          itemName: need.itemName,
          brand: need.brand,
          supplierId: item?.supplier_id || null,
          supplierName: item?.supplier_name || "Unassigned supplier",
          supplierLeadDays: supplierLead,
          supplierReliability: item?.reliability_score || null,
          destinationLocationId: need.locationId,
          destinationLocationCode: need.locationCode,
          destinationLocationName: need.locationName,
          quantity: roundedQty,
          unitCost: item?.unit_cost || 0,
          estimatedCost: estCost,
          expectedDate,
          reason: remaining > 0 && actions.length > 0
            ? `Residual shortage of ${remaining} units after redistribution`
            : `No surplus available in network for ${remaining} required units`,
          action: "procure"
        };
        procurementRecommendations.push(procurement);
      }

      recommendations.push({
        itemId: need.itemId,
        sku: need.sku,
        itemName: need.itemName,
        brand: need.brand,
        category: need.category,
        isCritical: !!need.isCritical,
        locationId: need.locationId,
        locationCode: need.locationCode,
        locationName: need.locationName,
        city: need.city,
        quantityOnHand: need.quantityOnHand,
        quantityReserved: need.quantityReserved,
        quantityIncoming: need.quantityIncoming,
        available: need.available,
        forecast30Days: need.forecast30Days,
        pipelineDemand30: need.pipelineDemand30,
        required30: need.required30,
        shortage: Math.max(need.shortage, need.pipelineShortage),
        safetyStock: need.safetyStock,
        minStock: need.minStock,
        reorderPoint: need.reorderPoint,
        risk: need.risk,
        transfers: actions,
        procurement,
        resolution: actions.length > 0 && !procurement ? "redistribute"
          : actions.length > 0 && procurement ? "redistribute_and_procure"
          : "procure",
        canResolveByTransfer: remaining === 0 && actions.length > 0
      });
    }
  }

  // Sort: critical & stockout first
  const riskOrder = { stockout: 0, low: 1, watch: 2, ok: 3 };
  recommendations.sort((a, b) => {
    const crit = (b.isCritical ? 1 : 0) - (a.isCritical ? 1 : 0);
    if (crit !== 0) return crit;
    const rr = (riskOrder[a.risk] ?? 9) - (riskOrder[b.risk] ?? 9);
    if (rr !== 0) return rr;
    return b.shortage - a.shortage;
  });

  const summary = {
    generatedAt: new Date().toISOString(),
    totalRecommendations: recommendations.length,
    transferActions: transferRecommendations.length,
    procurementActions: procurementRecommendations.length,
    redistributionOnly: recommendations.filter(r => r.resolution === "redistribute").length,
    procurementOnly: recommendations.filter(r => r.resolution === "procure").length,
    mixed: recommendations.filter(r => r.resolution === "redistribute_and_procure").length,
    estimatedTransferCost: round2(transferRecommendations.reduce((s, t) => s + t.estimatedTransferCost, 0)),
    estimatedProcurementCost: round2(procurementRecommendations.reduce((s, p) => s + p.estimatedCost, 0)),
    unitsToTransfer: transferRecommendations.reduce((s, t) => s + t.quantity, 0),
    unitsToProcure: procurementRecommendations.reduce((s, p) => s + p.quantity, 0)
  };

  return { summary, recommendations, transferRecommendations, procurementRecommendations, forecastSummary };
}
